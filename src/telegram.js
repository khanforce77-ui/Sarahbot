// Telegram side: Sarah adds properties here, gets lead alerts, and can reply to clients.
const TelegramBot = require('node-telegram-bot-api');
const fs = require('fs');
const path = require('path');

function parseCaption(caption) {
  // Line 1: "Area | Beds | Price | Type"
  // Then any of:  Pics: <link>   Location: <link>   3D: <link>
  // Everything else = description.
  const text = (caption || '').trim();
  const lines = text.split('\n');
  const first = (lines[0] || '').split('|').map((s) => s.trim());
  let pics = '', location = '', threeD = '';
  const descLines = [];
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) continue;
    const low = l.toLowerCase();
    const val = l.slice(l.indexOf(':') + 1).trim();
    if (low.startsWith('pics:') || low.startsWith('photos:') || low.startsWith('pic:') || low.startsWith('images:')) pics = val;
    else if (low.startsWith('location:') || low.startsWith('loc:') || low.startsWith('map:')) location = val;
    else if (low.startsWith('3d') || low.startsWith('tour:')) threeD = val;
    else descLines.push(l);
  }
  return {
    area: first[0] || '', beds: first[1] || '', price: first[2] || '', type: first[3] || '',
    desc: descLines.join('\n').trim(), pics, location, threeD,
  };
}

function propertySummary(p) {
  const bits = [p.area, p.beds, p.price, p.type].filter(Boolean).join(' | ');
  const links = [p.pics && '📷 ' + p.pics, p.location && '📍 ' + p.location, p.threeD && '🎥 ' + p.threeD].filter(Boolean).join('\n');
  return [bits, p.desc, links].filter(Boolean).join('\n');
}

function initTelegram({ store, getWhatsApp }) {
  const token = process.env.TELEGRAM_TOKEN;
  const OWNERS = (process.env.OWNER_CHAT_ID || '').split(',').map((s) => s.trim()).filter(Boolean);
  const bot = new TelegramBot(token, { polling: true });

  // Maps a Telegram "new lead" message id -> the client's WhatsApp chat id,
  // so when Sarah replies to that message, we relay it to the client.
  const leadMap = {};
  // Album buffering (several photos arrive as separate messages with same media_group_id).
  const albums = {};

  function isOwner(msg) {
    if (OWNERS.length === 0) return true; // not set yet: allow
    return OWNERS.includes(String(msg.chat.id));
  }

  async function downloadPhoto(fileId) {
    const dest = await bot.downloadFile(fileId, store.MEDIA_DIR);
    return dest; // absolute path
  }

  async function flushAlbum(gid) {
    const a = albums[gid];
    if (!a) return;
    delete albums[gid];
    const images = [];
    for (const fid of a.photos) {
      try { images.push(await downloadPhoto(fid)); } catch (e) { console.error('photo dl', e.message); }
    }
    const fields = parseCaption(a.caption);
    const prop = store.saveProp({ ...fields, images });
    bot.sendMessage(a.chat, `✅ Property saved (#${prop.id})\n${propertySummary(prop)}\n\nRemove: /delete ${prop.id}`);
  }

  // ---- Photos = add property ----
  bot.on('photo', (msg) => {
    if (!isOwner(msg)) return;
    const gid = msg.media_group_id || ('single_' + msg.message_id);
    const photo = msg.photo[msg.photo.length - 1]; // largest size
    if (!albums[gid]) {
      albums[gid] = { photos: [], caption: '', chat: msg.chat.id };
      setTimeout(() => flushAlbum(gid), 2000);
    }
    albums[gid].photos.push(photo.file_id);
    if (msg.caption) albums[gid].caption = msg.caption;
  });

  // ---- Text messages: commands + replies to leads ----
  bot.on('message', async (msg) => {
    const text = (msg.text || '').trim();
    if (!text) return; // photos handled above

    // /whoami works for anyone, so Sarah can find her chat id for OWNER_CHAT_ID
    if (text === '/whoami') {
      bot.sendMessage(msg.chat.id, `Your Telegram chat id is: ${msg.chat.id}\nPut this in the .env file as OWNER_CHAT_ID.`);
      return;
    }
    if (!isOwner(msg)) return;

    // Sarah replied to a "new lead" alert -> relay her text to that client on WhatsApp
    if (msg.reply_to_message && leadMap[msg.reply_to_message.message_id]) {
      const chatId = leadMap[msg.reply_to_message.message_id];
      const wa = getWhatsApp();
      if (wa) {
        try {
          await wa.sendText(chatId, text);
          store.pauseChat(chatId, Number(process.env.HANDOFF_MINUTES || 0));
          bot.sendMessage(msg.chat.id, '✅ Sent to the client on WhatsApp. (AI stays off for this chat.)');
        } catch (e) {
          bot.sendMessage(msg.chat.id, '⚠️ Could not send: ' + e.message);
        }
      } else {
        bot.sendMessage(msg.chat.id, '⚠️ WhatsApp is not connected right now.');
      }
      return;
    }

    if (text === '/start' || text === '/help') {
      bot.sendMessage(msg.chat.id,
        '🏠 *Sarah Property Bot*\n\n' +
        '*Add a property:* send its photo(s) with a caption like:\n' +
        '`Dubai Marina | 2 BHK | 1.8M AED | Apartment`\n' +
        '`Sea view, high floor, ready. 1,250 sqft.`\n' +
        '(First line = Area | Beds | Price | Type. Next lines = details.)\n\n' +
        '*Commands:*\n' +
        '/list – show all properties\n' +
        '/delete <id> – remove a property\n' +
        '/on – turn auto-reply ON\n' +
        '/off – turn auto-reply OFF\n' +
        '/resume <whatsapp-id> – let AI handle a chat again\n' +
        '/personal add <number> – family/friend: bot stays quiet, you reply\n' +
        '/personal – show personal numbers\n' +
        '/code – get a fresh WhatsApp link code (phone-number linking)\n' +
        '/status – connection + settings\n\n' +
        'When a client needs you, I will alert you here. *Reply to that alert* and I will send your message to the client on WhatsApp.',
        { parse_mode: 'Markdown' });
      return;
    }

    if (text === '/list') {
      const props = store.listProps();
      if (!props.length) { bot.sendMessage(msg.chat.id, 'No properties yet. Send a photo with a caption to add one.'); return; }
      const lines = props.map(p => {
        const bits = [p.area, p.beds, p.price, p.type].filter(Boolean).join(' | ');
        return `#${p.id}  ${bits}  (${(p.images || []).length}📷)`;
      });
      bot.sendMessage(msg.chat.id, '🏠 Properties:\n' + lines.join('\n'));
      return;
    }

    if (text.startsWith('/delete')) {
      const id = text.split(/\s+/)[1];
      if (!id) { bot.sendMessage(msg.chat.id, 'Usage: /delete <id>'); return; }
      bot.sendMessage(msg.chat.id, store.deleteProp(id) ? `🗑️ Deleted #${id}.` : `Not found: #${id}`);
      return;
    }

    if (text === '/on') { store.setAutoReply(true); bot.sendMessage(msg.chat.id, '🟢 Auto-reply is ON.'); return; }
    if (text === '/off') { store.setAutoReply(false); bot.sendMessage(msg.chat.id, '🔴 Auto-reply is OFF. (Clients get no automatic reply.)'); return; }

    if (text.startsWith('/resume')) {
      const id = text.split(/\s+/)[1];
      if (!id) { bot.sendMessage(msg.chat.id, 'Usage: /resume <whatsapp-id>  (see the lead alert)'); return; }
      store.resumeChat(id);
      bot.sendMessage(msg.chat.id, `🤖 AI will handle ${id} again.`);
      return;
    }

    if (text.startsWith('/personal')) {
      const parts = text.split(/\s+/);
      const sub = (parts[1] || '').toLowerCase();
      if (sub === 'add' && parts[2]) {
        const n = store.addPersonal(parts[2]);
        bot.sendMessage(msg.chat.id, n ? `✅ Added ${n} to personal. Bot will NOT auto-reply to them — you reply yourself.` : 'Give a valid number, e.g. /personal add 971501234567');
        return;
      }
      if (sub === 'remove' && parts[2]) {
        bot.sendMessage(msg.chat.id, store.removePersonal(parts[2]) ? `🗑️ Removed ${parts[2]} from personal.` : `Not found: ${parts[2]}`);
        return;
      }
      const list = store.listPersonal();
      bot.sendMessage(msg.chat.id, list.length ? '👨‍👩‍👧 Personal numbers (no auto-reply):\n' + list.join('\n') : 'No personal numbers yet.\nAdd one: /personal add 971501234567');
      return;
    }

    if (text === '/code') {
      const wa = getWhatsApp();
      if (!wa || !wa.requestPairing) { bot.sendMessage(msg.chat.id, 'WhatsApp not ready yet, try again in a few seconds.'); return; }
      try {
        const code = await wa.requestPairing();
        bot.sendMessage(msg.chat.id, code
          ? ('🔗 New link code:\n\n      ' + code + '\n\nOn that phone: WhatsApp → Linked devices → Link a device → "Link with phone number instead" → enter this code now.')
          : 'No phone number is configured for code linking.');
      } catch (e) {
        bot.sendMessage(msg.chat.id, '⚠️ Could not get a code: ' + e.message + '\n(If WhatsApp is already connected, you do not need it.)');
      }
      return;
    }

    if (text === '/status') {
      const wa = getWhatsApp();
      bot.sendMessage(msg.chat.id,
        `WhatsApp: ${wa && wa.isReady() ? '🟢 connected' : '🔴 not connected'}\n` +
        `Auto-reply: ${store.isAutoReply() ? '🟢 ON' : '🔴 OFF'}\n` +
        `Properties: ${store.listProps().length}\n` +
        `Personal numbers: ${store.listPersonal().length}\n` +
        `Chats with Sarah: ${store.pausedChats().length}`);
      return;
    }

    // Property add via text: first line looks like "Area | Beds | Price | Type"
    if (text.split('\n')[0].includes('|')) {
      const prop = store.saveProp(parseCaption(text));
      bot.sendMessage(msg.chat.id, `✅ Property saved (#${prop.id})\n${propertySummary(prop)}\n\nRemove: /delete ${prop.id}`);
      return;
    }
  });

  // ---- Outbound helpers used by the WhatsApp side ----
  async function sendQR(pngBuffer) {
    for (const o of OWNERS) {
      try {
        await bot.sendPhoto(o, pngBuffer, { caption: '📲 Scan this in WhatsApp → Linked devices → Link a device' });
      } catch (e) { console.error('sendQR', e.message); }
    }
  }

  function notifyText(text) {
    for (const o of OWNERS) bot.sendMessage(o, text).catch(() => {});
  }

  async function notifyLead({ chatId, name, text, reply }) {
    const body =
      `🔔 *New lead needs you*\n` +
      `👤 ${name}\n` +
      `💬 ${text}\n\n` +
      (reply ? `🤖 I replied: ${reply}\n\n` : '') +
      `↩️ *Reply to this message* to answer them on WhatsApp.\n` +
      `AI is paused for this chat. /resume ${chatId} to let AI continue.`;
    for (const o of OWNERS) {
      try {
        const sent = await bot.sendMessage(o, body, { parse_mode: 'Markdown' });
        leadMap[sent.message_id] = chatId;
      } catch (e) { console.error('notifyLead', e.message); }
    }
  }

  console.log('[Telegram] bot started (owners: ' + (OWNERS.join(', ') || 'none set') + ')');
  return { sendQR, notifyText, notifyLead };
}

module.exports = { initTelegram };
