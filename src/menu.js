// Guided WhatsApp menu (Buy / Rent / Sell / Connect with Sarah).
// The bot is Sarah's assistant: it helps automatically, and connects the
// client to Sarah (the human) when they want. Clean, attractive templates.
// If a client types free text instead of a number, we fall back to the AI.

const AGENT_NAME = process.env.AGENT_NAME || 'Sarah Khan';
const firstName = () => AGENT_NAME.split(/\s+/)[0] || AGENT_NAME;
const NUM = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
const DIV = '━━━━━━━━━━━━';

function normPurpose(p) {
  const x = (p || '').trim().toLowerCase();
  if (!x) return '';
  if (x.startsWith('buy') || x.startsWith('sale') || x.startsWith('for sale')) return 'buy';
  if (x.startsWith('rent') || x.startsWith('lease')) return 'rent';
  if (x.startsWith('sell')) return 'sell';
  return x;
}
// Untagged properties (no purpose) show under Buy and Rent, never under Sell.
function propMatchesType(p, type) {
  const pp = normPurpose(p.purpose);
  if (!pp) return type === 'buy' || type === 'rent';
  return pp === type;
}

// ---------- shared pieces ----------
function portalLabel(url) {
  const u = (url || '').toLowerCase();
  if (u.includes('bayut')) return 'Bayut';
  if (u.includes('propertyfinder')) return 'Property Finder';
  if (u.includes('dubizzle')) return 'Dubizzle';
  return 'full listing';
}

function headerBlock(p) {
  const lines = [`🏡 *${p.area || ('Property #' + p.id)}*`];
  const sub = [p.beds, p.type].filter(Boolean).join(' · ');
  if (sub) lines.push(`🛏️ ${sub}`);
  if (p.price) lines.push(`💰 *${p.price}*`);
  return lines.join('\n');
}

// ---------- message builders ----------
function mainMenu() {
  return `👋 *Welcome to ${AGENT_NAME}*\n` +
    `I'm here to help you find your perfect property 🏙️\n\n` +
    `How can I help you today?\n\n` +
    `1️⃣  Buy a property 🏠\n` +
    `2️⃣  Rent a property 🔑\n` +
    `3️⃣  Sell my property 💼\n` +
    `4️⃣  Connect with ${firstName()} 💬\n\n` +
    `👉 Just reply with a number *(1-4)*`;
}

function listingLine(p, i) {
  const n = NUM[i] || `${i + 1}.`;
  const sub = [p.beds, p.type].filter(Boolean).join(' · ');
  const price = p.price ? ` — *${p.price}*` : '';
  const tail = [sub, price].filter(Boolean).join('');
  return `${n}  *${p.area || ('Property #' + p.id)}*${tail ? '\n     ' + sub + price : ''}`;
}

function basicDetail(p) {
  const lines = [headerBlock(p)];
  if (p.desc) { lines.push(''); lines.push('📝 ' + p.desc.split('\n')[0]); } // short teaser
  lines.push('');
  lines.push(DIV);
  lines.push('▶️  *more*  — photos, video & full details');
  lines.push(`💬  *${firstName().toLowerCase()}*  — talk to ${firstName()}`);
  lines.push('🔙  *0*  — back to the list');
  return lines.join('\n');
}

function fullDetail(p) {
  const lines = [headerBlock(p)];
  if (p.desc) { lines.push(''); lines.push(p.desc); }
  const extra = [];
  if (p.location) extra.push(`📍 Location: ${p.location}`);
  if (p.threeD) extra.push(`🎥 3D Tour: ${p.threeD}`);
  if (p.pics) extra.push(`🖼️ Photos: ${p.pics}`);
  if (p.listingUrl) extra.push(`🔗 View on ${portalLabel(p.listingUrl)}: ${p.listingUrl}`);
  if (extra.length) { lines.push(''); lines.push(...extra); }
  return lines.join('\n');
}

// ---------- flow helpers ----------
function showMain(store, chatId) {
  store.setMenu(chatId, { stage: 'main' });
  return { actions: [{ kind: 'text', text: mainMenu() }] };
}

function showListings(store, chatId, type) {
  const props = store.listProps().filter((p) => propMatchesType(p, type));
  if (!props.length) {
    store.clearMenu(chatId);
    const reply = `I don't have a matching ${type} listing right now 😊\nBut ${firstName()} will find the best options for you and reach out shortly. 🙏`;
    return { actions: [{ kind: 'text', text: reply }], handoff: true, handoffReply: reply };
  }
  const ids = props.map((p) => String(p.id));
  store.setMenu(chatId, { stage: 'listings', type, listingIds: ids });
  const label = type === 'buy' ? 'Buy 🏠' : type === 'rent' ? 'Rent 🔑' : '';
  const lines = props.map((p, i) => listingLine(p, i));
  const text = `🏠 *Available for ${label}*\n\n${lines.join('\n\n')}\n\n${DIV}\n` +
    `👉 Reply with a *number* to see details\n0️⃣ Menu   •   💬 Type *${firstName().toLowerCase()}* for ${firstName()}`;
  return { actions: [{ kind: 'text', text }] };
}

function showDetail(store, chatId, id, listingIds, type) {
  const p = store.getProp(id);
  if (!p) return { useAI: true };
  store.setMenu(chatId, { stage: 'detail', type, listingIds, listingId: String(id) });
  return { actions: [{ kind: 'text', text: basicDetail(p) }] };
}

function showFull(store, chatId, st) {
  const p = store.getProp(st.listingId);
  if (!p) return { useAI: true };
  const actions = [{ kind: 'text', text: fullDetail(p) }];
  const imgs = p.images || [];
  const vids = p.videos || [];
  const base = (process.env.BASE_URL || '').replace(/\/+$/, '');
  const hasGalleryMedia = imgs.length || vids.length || p.videoUrl;
  if (base && hasGalleryMedia) {
    // Just ONE gallery link (photos + video). No photo in the chat — the link's
    // own preview card shows a thumbnail automatically.
    const bits = [];
    if (imgs.length) bits.push(`${imgs.length} photo${imgs.length > 1 ? 's' : ''}`);
    const vc = vids.length + (p.videoUrl ? 1 : 0);
    if (vc) bits.push(`${vc} video${vc > 1 ? 's' : ''}`);
    actions.push({ kind: 'text', text: `📸 *View ${bits.join(' + ')}:*\n${base}/p/${p.id}` });
  } else {
    for (const img of imgs) actions.push({ kind: 'media', path: img });
  }
  actions.push({ kind: 'text', text: `${DIV}\n💬 *Interested?* Reply *${firstName().toLowerCase()}* to connect with ${firstName()}, or *0* for the list.` });
  return { actions };
}

function handoff(store, chatId, reason) {
  store.clearMenu(chatId);
  let reply;
  if (reason === 'sell') {
    reply = `💼 Great! Please share your property details (area, size, expected price) and ${firstName()} will personally help you sell it. She'll be in touch very soon. 🙏`;
  } else {
    reply = `💬 Sure! I'm connecting you with *${firstName()}* now — she'll reply to you personally in a moment. 🙏`;
  }
  return { actions: [{ kind: 'text', text: reply }], handoff: true, handoffReply: reply };
}

// ---------- main entry ----------
function handleMenu({ chatId, text, store }) {
  const raw = (text || '').trim();
  const t = raw.toLowerCase();
  const num = /^\d+$/.test(t) ? parseInt(t, 10) : null;
  let st = store.getMenu(chatId);

  // No state yet -> show the main menu (greeting).
  if (!st) return showMain(store, chatId);

  // Universal shortcuts (work at any stage).
  if (t === 'menu' || t === 'main' || t === 'start' || t === 'hi' || t === 'hello') return showMain(store, chatId);
  if (t === firstName().toLowerCase() || t === 'sarah' || t === 'agent' || t === 'human' || t === 'connect' || t === 'call' || t === 'talk') return handoff(store, chatId, 'chat');

  if (st.stage === 'main') {
    if (num === 1 || t === 'buy') return showListings(store, chatId, 'buy');
    if (num === 2 || t === 'rent') return showListings(store, chatId, 'rent');
    if (num === 3 || t === 'sell') return handoff(store, chatId, 'sell');
    if (num === 4) return handoff(store, chatId, 'chat');
    return { useAI: true }; // free text -> AI (any language)
  }

  if (st.stage === 'listings') {
    if (num === 0) return showMain(store, chatId);
    if (num && st.listingIds && num >= 1 && num <= st.listingIds.length) {
      return showDetail(store, chatId, st.listingIds[num - 1], st.listingIds, st.type);
    }
    return { useAI: true };
  }

  if (st.stage === 'detail') {
    if (['more', 'detail', 'details', 'photo', 'photos', 'pics', 'picture', 'pictures'].includes(t)) {
      return showFull(store, chatId, st);
    }
    if (num === 0 || t === 'back' || t === 'list') return showListings(store, chatId, st.type);
    if (num && st.listingIds && num >= 1 && num <= st.listingIds.length) {
      return showDetail(store, chatId, st.listingIds[num - 1], st.listingIds, st.type);
    }
    return { useAI: true };
  }

  return { useAI: true };
}

module.exports = { handleMenu, normPurpose, propMatchesType, mainMenu };
