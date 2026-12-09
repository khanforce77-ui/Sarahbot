// WhatsApp side: connects to Sarah's existing number via a linked device (QR scan once),
// reads incoming client messages, and replies using the AI + property catalog.
const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcodeTerminal = require('qrcode-terminal');
const QRCode = require('qrcode');
const { handleMenu } = require('./menu');
const { handoffMinutes } = require('./telegram');

function propCaption(p) {
  const bits = [p.area, p.beds, p.price, p.type].filter(Boolean).join(' | ');
  return [bits, p.desc].filter(Boolean).join('\n');
}

// One clean message for a client: full details + the 3 links (photos / location / 3D).
function propertyMessage(p) {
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

function initWhatsApp({ store, ai, telegram }) {
  let ready = false;

  const client = new Client({
    authStrategy: new LocalAuth({ dataPath: require('path').join(__dirname, '..', 'data', 'wa-session') }),
    puppeteer: {
      headless: true,
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    },
  });

  let pairingDone = false;
  client.on('qr', async (qr) => {
    // If a phone number is set, send an 8-digit link CODE instead of a QR (easier for remote).
    const pairNum = (process.env.PAIR_NUMBER || '').replace(/\D/g, '');
    if (pairNum && !pairingDone) {
      pairingDone = true;
      try {
        const code = await client.requestPairingCode(pairNum);
        console.log('[WhatsApp] pairing code:', code);
        telegram.notifyText('🔗 WhatsApp link code for +' + pairNum + ':\n\n      ' + code + '\n\nOn that phone: WhatsApp → Settings → Linked devices → Link a device → tap "Link with phone number instead" → enter this code.');
      } catch (e) {
        console.error('[WhatsApp] pairing failed', e.message);
        telegram.notifyText('⚠️ Link code failed (' + e.message + '). Sending QR instead.');
        pairingDone = false; // let the next event fall back to QR
      }
      return;
    }
    console.log('\n[WhatsApp] Scan this QR in WhatsApp → Settings → Linked devices → Link a device:\n');
    qrcodeTerminal.generate(qr, { small: true });
    try {
      const png = await QRCode.toBuffer(qr, { width: 480, margin: 1 });
      await telegram.sendQR(png);
    } catch (e) { console.error('qr->telegram', e.message); }
  });

  client.on('authenticated', () => console.log('[WhatsApp] authenticated'));
  client.on('auth_failure', (m) => console.error('[WhatsApp] auth failure', m));
  client.on('disconnected', (r) => { ready = false; console.log('[WhatsApp] disconnected', r); telegram.notifyText('🔴 WhatsApp disconnected. Restart / re-scan may be needed.'); });

  client.on('ready', () => {
    ready = true;
    console.log('[WhatsApp] connected and ready ✅');
    telegram.notifyText('🟢 WhatsApp connected and ready.');
  });

  client.on('message_create', async (msg) => {
    try {
      console.log('[WA-EVENT] from=' + (msg && msg.from) + ' fromMe=' + (msg && msg.fromMe) + ' body=' + ((msg && msg.body) || '').slice(0, 40));
      // Only handle direct 1:1 chats (skip groups, status, broadcasts).
      // WhatsApp uses @c.us (classic) and @lid (newer privacy ids) for people.
      if (!msg.from || (!msg.from.endsWith('@c.us') && !msg.from.endsWith('@lid'))) return;
      if (msg.isStatus) return;
      if (msg.fromMe) return;

      const chatId = msg.from;
      const text = (msg.body || '').trim();
      console.log('[WhatsApp] incoming from ' + chatId + ': ' + text.slice(0, 60));
      if (!text) return; // ignore media-only / stickers for now

      let name = chatId.replace('@c.us', '').replace('@lid', '');
      let number = '';
      try { const c = await msg.getContact(); name = c.pushname || c.name || c.number || name; number = c.number || ''; } catch (e) {}

      // Personal / family list: Sarah added these numbers, so the bot stays quiet and she replies.
      if (store.isPersonal(number)) {
        console.log('[WhatsApp] personal contact ' + name + ' — skipping (Sarah handles).');
        return;
      }

      // New conversation, or 24h+ since last message -> reset so the bot re-greets with the menu.
      if (store.isFreshSession(chatId)) { store.clearHistory(chatId); store.clearMenu(chatId); }

      store.addHistory(chatId, 'user', text);

      // If Sarah is handling this chat, just let her — don't auto-reply.
      if (store.isPaused(chatId)) {
        telegram.notifyText(`💬 (${name}) ${text}`);
        return;
      }
      // Global auto-reply off: forward so Sarah still sees it.
      if (!store.isAutoReply()) {
        telegram.notifyText(`💬 (auto-reply OFF) ${name}: ${text}`);
        return;
      }

      // ---- Guided menu first (Buy / Rent / Sell / Chat with Sarah) ----
      const m = handleMenu({ chatId, text, store });
      if (m && !m.useAI) {
        for (const act of m.actions || []) {
          if (act.kind === 'text') {
            await client.sendMessage(chatId, act.text);
            store.addHistory(chatId, 'assistant', act.text);
          } else if (act.kind === 'media') {
            try { await client.sendMessage(chatId, MessageMedia.fromFilePath(act.path)); } catch (e) { console.error('send media', e.message); }
          }
        }
        if (m.handoff) {
          store.pauseChat(chatId, handoffMinutes());
          await telegram.notifyLead({ chatId, name, text, reply: m.handoffReply || '' });
        }
        return;
      }

      // ---- AI fallback: client typed free text (any language) instead of a menu number ----
      // Show "typing…" so the client knows a reply is on the way (AI takes a couple seconds).
      let waChat = null;
      try { waChat = await msg.getChat(); await waChat.sendStateTyping(); } catch (e) {}

      const properties = store.listProps();
      const result = await ai.generateReply({ clientText: text, history: store.getHistory(chatId), properties });

      try { if (waChat) await waChat.clearState(); } catch (e) {}

      if (result.reply) {
        await client.sendMessage(chatId, result.reply);
        store.addHistory(chatId, 'assistant', result.reply);
      }

      // Send matched properties as one details-and-links message each (+ photos).
      for (const pid of result.propertyIds || []) {
        const p = store.getProp(pid);
        if (!p) continue;
        await client.sendMessage(chatId, propertyMessage(p));
        if (p.images && p.images.length) {
          for (let i = 0; i < p.images.length; i++) {
            try { await client.sendMessage(chatId, MessageMedia.fromFilePath(p.images[i])); } catch (e) { console.error('send media', e.message); }
          }
        }
      }

      // Hand off to Sarah when needed
      if (result.handoff) {
        store.pauseChat(chatId, handoffMinutes());
        await telegram.notifyLead({ chatId, name, text, reply: result.reply });
      }
    } catch (e) {
      console.error('[WhatsApp] message handler error', e);
    }
  });

  client.initialize();

  return {
    isReady: () => ready,
    sendText: async (chatId, text) => client.sendMessage(chatId, text),
    requestPairing: async () => {
      const num = (process.env.PAIR_NUMBER || '').replace(/\D/g, '');
      if (!num) return null;
      return await client.requestPairingCode(num);
    },
  };
}

module.exports = { initWhatsApp };
