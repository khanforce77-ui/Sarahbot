// Guided WhatsApp menu (Buy / Rent / Sell / Connect with Sarah).
// The bot is Sarah's assistant: it helps automatically, and connects the
// client to Sarah (the human) when they want. Clients tap numbers; the bot
// walks them main menu -> listings -> basic detail -> full detail + photos.
// If a client types free text instead of a number, we fall back to the AI.

const AGENT_NAME = process.env.AGENT_NAME || 'Sarah Khan';
const firstName = () => AGENT_NAME.split(/\s+/)[0] || AGENT_NAME;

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

// ---------- message builders ----------
function mainMenu() {
  return `Hi! 👋 I'm *${AGENT_NAME}*'s assistant.\n` +
    `How can I help you today?\n\n` +
    `1️⃣  Buy a property 🏠\n` +
    `2️⃣  Rent a property 🔑\n` +
    `3️⃣  Sell my property 💼\n` +
    `4️⃣  Connect with ${firstName()} 💬\n\n` +
    `Please reply with a number (1-4).`;
}

function listingLine(p, i) {
  const head = [p.area, [p.beds, p.type].filter(Boolean).join(' ')].filter(Boolean).join(' — ');
  const price = p.price ? ' — ' + p.price : '';
  return `${i + 1}. ${head || ('Property #' + p.id)}${price}`;
}

function basicDetail(p) {
  const head = [p.area, [p.beds, p.type].filter(Boolean).join(' ')].filter(Boolean).join(' — ');
  const lines = ['🏠 ' + (head || 'Property')];
  if (p.price) lines.push('💰 ' + p.price);
  if (p.desc) lines.push(p.desc.split('\n')[0]); // first line only = short
  lines.push('');
  lines.push('Reply:');
  lines.push('• *more* — full details & photos 📷');
  lines.push(`• *${firstName().toLowerCase()}* — connect with ${firstName()} 💬`);
  lines.push('• *0* — back to the list');
  return lines.join('\n');
}

function fullDetail(p) {
  const head = [p.area, [p.beds, p.type].filter(Boolean).join(' ')].filter(Boolean).join(' — ');
  const lines = ['🏠 ' + (head || 'Property')];
  if (p.price) lines.push('💰 ' + p.price);
  if (p.desc) lines.push(p.desc);
  const links = [];
  if (p.pics) links.push('📷 Photos: ' + p.pics);
  if (p.location) links.push('📍 Location: ' + p.location);
  if (p.threeD) links.push('🎥 3D Tour: ' + p.threeD);
  if (links.length) { lines.push(''); lines.push(...links); }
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
    const reply = `I don't have a matching ${type} listing right now. I'll let ${firstName()} know and she'll find the best options for you and get back to you shortly. 🙏`;
    return { actions: [{ kind: 'text', text: reply }], handoff: true, handoffReply: reply };
  }
  const ids = props.map((p) => String(p.id));
  store.setMenu(chatId, { stage: 'listings', type, listingIds: ids });
  const label = type === 'buy' ? '*Buy* 🏠' : type === 'rent' ? '*Rent* 🔑' : '';
  const lines = props.map((p, i) => listingLine(p, i));
  const text = `Here are the available properties for ${label}:\n\n${lines.join('\n')}\n\n` +
    `Reply with a *number* to see details.\n*0* — main menu   •   *${firstName().toLowerCase()}* — connect with ${firstName()}`;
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
    // Clean: 1 cover photo (if any) + ONE gallery link (photos + video). No spam.
    if (imgs.length) actions.push({ kind: 'media', path: imgs[0] });
    const bits = [];
    if (imgs.length) bits.push(`${imgs.length} photo${imgs.length > 1 ? 's' : ''}`);
    const vc = vids.length + (p.videoUrl ? 1 : 0);
    if (vc) bits.push(`${vc} video${vc > 1 ? 's' : ''}`);
    actions.push({ kind: 'text', text: `📷 See all (${bits.join(' + ')}): ${base}/p/${p.id}` });
  } else {
    // No gallery configured yet -> send the photos directly.
    for (const img of imgs) actions.push({ kind: 'media', path: img });
  }
  actions.push({ kind: 'text', text: `Interested? Reply *${firstName().toLowerCase()}* to connect with ${firstName()}, or *0* for the list.` });
  return { actions };
}

function handoff(store, chatId, reason) {
  store.clearMenu(chatId);
  let reply;
  if (reason === 'sell') {
    reply = `Great! Please share your property details (area, size, expected price) and I'll pass them to ${firstName()} — she'll get back to you shortly. 🙏`;
  } else {
    reply = `Sure! I'll connect you with ${firstName()} — she'll get back to you personally in a moment. 🙏`;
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
