// Guided WhatsApp menu (Buy / Rent / Sell / Chat with Sarah).
// Clients tap numbers; the bot walks them from main menu -> listings ->
// basic detail -> full detail + photos. Reliable, no AI matching needed.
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
  return `Hello! 👋 Welcome to *${AGENT_NAME} Properties*.\n` +
    `How can we help you today?\n\n` +
    `1️⃣  Buy a property 🏠\n` +
    `2️⃣  Rent a property 🔑\n` +
    `3️⃣  Sell my property 💼\n` +
    `4️⃣  Chat with ${firstName()} 💬\n\n` +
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
  lines.push(`• *sarah* — talk to ${firstName()} 💬`);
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
    const reply = `We don't have a matching ${type} listing right now, but ${AGENT_NAME} will find the best options for you and get in touch shortly. 🙏`;
    return { actions: [{ kind: 'text', text: reply }], handoff: true, handoffReply: reply };
  }
  const ids = props.map((p) => String(p.id));
  store.setMenu(chatId, { stage: 'listings', type, listingIds: ids });
  const label = type === 'buy' ? '*Buy* 🏠' : type === 'rent' ? '*Rent* 🔑' : '';
  const lines = props.map((p, i) => listingLine(p, i));
  const text = `Here are our available properties for ${label}:\n\n${lines.join('\n')}\n\n` +
    `Reply with a *number* to see details.\n*0* — main menu   •   *sarah* — talk to ${firstName()}`;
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
  for (const img of p.images || []) actions.push({ kind: 'media', path: img });
  actions.push({ kind: 'text', text: `Interested? Reply *sarah* to talk to ${AGENT_NAME}, or *0* for the list.` });
  return { actions };
}

function handoff(store, chatId, reason) {
  store.clearMenu(chatId);
  let reply;
  if (reason === 'sell') {
    reply = `Great! Please share your property details (area, size, expected price) and ${AGENT_NAME} will help you sell it. She'll contact you shortly. 🙏`;
  } else {
    reply = `Sure! ${AGENT_NAME} will connect with you shortly to help you personally. 🙏`;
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
  if (t === 'sarah' || t === 'agent' || t === 'human' || t === 'call' || t === 'talk') return handoff(store, chatId, 'chat');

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
