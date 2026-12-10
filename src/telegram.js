// Telegram side: Sarah adds properties here, gets lead alerts, and can reply to clients.
const TelegramBot = require('node-telegram-bot-api');

function parseCaption(caption) {
  // Line 1: "Area | Beds | Price | Type | Purpose(Buy/Rent/Sell)"
  // Then any of:  Pics: <link>   Location: <link>   3D: <link>
  // Everything else = description.
  const text = (caption || '').trim();
  const lines = text.split('\n');
  const first = (lines[0] || '').split('|').map((s) => s.trim());
  let pics = '', location = '', threeD = '', videoUrl = '', listingUrl = '';
  const descLines = [];
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) continue;
    const low = l.toLowerCase();
    const val = l.slice(l.indexOf(':') + 1).trim();
    if (low.startsWith('pics:') || low.startsWith('photos:') || low.startsWith('pic:') || low.startsWith('images:')) pics = val;
    else if (low.startsWith('location:') || low.startsWith('loc:') || low.startsWith('map:')) location = val;
    else if (low.startsWith('3d') || low.startsWith('tour:')) threeD = val;
    else if (low.startsWith('video:') || low.startsWith('vid:') || low.startsWith('youtube:')) videoUrl = val;
    else if (low.startsWith('bayut:') || low.startsWith('listing:') || low.startsWith('link:') || low.startsWith('propertyfinder:') || low.startsWith('pf:') || low.startsWith('dubizzle:')) listingUrl = val;
    else descLines.push(l);
  }
  return {
    area: first[0] || '', beds: first[1] || '', price: first[2] || '', type: first[3] || '', purpose: first[4] || '',
    desc: descLines.join('\n').trim(), pics, location, threeD, videoUrl, listingUrl,
  };
}

function propertySummary(p) {
  const bits = [p.area, p.beds, p.price, p.type, p.purpose].filter(Boolean).join(' | ');
  const links = [p.pics && '📷 ' + p.pics, p.location && '📍 ' + p.location, p.threeD && '🎥 ' + p.threeD, p.videoUrl && '📹 ' + p.videoUrl, p.listingUrl && '🔗 ' + p.listingUrl].filter(Boolean).join('\n');
  const media = [
    (p.images && p.images.length) ? `🖼️ ${p.images.length} photo(s)` : '',
    (p.videos && p.videos.length) ? `📹 ${p.videos.length} video(s)` : '',
  ].filter(Boolean).join('  ');
  return [bits, p.desc, links, media].filter(Boolean).join('\n');
}

// Does a caption/text actually carry property info (not just photos)?
function hasPropText(f) {
  return !!(f.area || f.beds || f.price || f.type || f.desc);
}

function initTelegram({ store, getWhatsApp }) {
  const token = process.env.TELEGRAM_TOKEN;
  const OWNERS = (process.env.OWNER_CHAT_ID || '').split(',').map((s) => s.trim()).filter(Boolean);
  const bot = new TelegramBot(token, { polling: true });

  // Maps a Telegram "new lead" message id -> the client's WhatsApp chat id.
  const leadMap = {};
  // Album buffering (several photos arrive as separate messages with same media_group_id).
  const albums = {};
  // Last photos-only property waiting for its details text (sent in a separate message).
  let pendingPhotoProp = null; // { id, at }
  const PENDING_MS = 30 * 60 * 1000; // 30 min window to attach details

  function isOwner(msg) {
    if (OWNERS.length === 0) return true; // not set yet: allow
    return OWNERS.includes(String(msg.chat.id));
  }

  async function downloadPhoto(fileId) {
    return await bot.downloadFile(fileId, store.MEDIA_DIR); // absolute path
  }

  async function flushAlbum(gid) {
    const a = albums[gid];
    if (!a) return;
    delete albums[gid];
    const images = [];
    for (const fid of (a.photos || [])) {
      try { images.push(await downloadPhoto(fid)); } catch (e) { console.error('photo dl', e.message); }
    }
    const videos = [];
    for (const fid of (a.videos || [])) {
      try { videos.push(await downloadPhoto(fid)); } catch (e) { console.error('video dl', e.message); }
    }
    const capt = (a.caption || '').trim();

    // "/edit <id>" as the caption -> replace that property's media (+text if given)
    const em = capt.match(/^\/edit\s+(\S+)/i);
    if (em) {
      const id = em[1];
      const rest = capt.split('\n').slice(1).join('\n').trim();
      const fields = rest ? parseCaption(rest) : {};
      if (images.length) fields.images = images;
      if (videos.length) fields.videos = videos;
      const p = store.updateProp(id, fields);
      const what = [images.length && 'photos', videos.length && 'video'].filter(Boolean).join(' + ') || 'details';
      bot.sendMessage(a.chat, p ? `✏️ Updated #${id} (${what} replaced)\n${propertySummary(p)}` : `Not found: #${id}`);
      return;
    }

    const fields = parseCaption(capt);
    const prop = store.saveProp({ ...fields, images, videos });
    const got = [images.length && `${images.length} photo(s)`, videos.length && `${videos.length} video(s)`].filter(Boolean).join(' + ') || 'media';
    if (hasPropText(fields)) {
      pendingPhotoProp = null;
      bot.sendMessage(a.chat, `✅ Property saved (#${prop.id})\n${propertySummary(prop)}\n\n✏️ Edit: /edit ${prop.id}    🗑️ Remove: /delete ${prop.id}`);
    } else {
      // media only -> wait for the details message
      pendingPhotoProp = { id: prop.id, at: Date.now() };
      bot.sendMessage(a.chat, `📷 ${got} saved (#${prop.id}).\n\nAb iski *details ek message mein* bhejo (pehli line):\n\`Area | Beds | Price | Type | Buy\`\n\nMain khud in ke saath jod dunga. (Ya /delete ${prop.id})`, { parse_mode: 'Markdown' });
    }
  }

  function ensureAlbum(gid, chatId) {
    if (!albums[gid]) {
      albums[gid] = { photos: [], videos: [], caption: '', chat: chatId };
      setTimeout(() => flushAlbum(gid), 2500);
    }
    if (!albums[gid].photos) albums[gid].photos = [];
    if (!albums[gid].videos) albums[gid].videos = [];
    return albums[gid];
  }

  // ---- Photos = add / edit property ----
  bot.on('photo', (msg) => {
    if (!isOwner(msg)) return;
    const gid = msg.media_group_id || ('single_' + msg.message_id);
    const photo = msg.photo[msg.photo.length - 1]; // largest size
    const al = ensureAlbum(gid, msg.chat.id);
    al.photos.push(photo.file_id);
    if (msg.caption) al.caption = msg.caption;
  });

  // ---- Videos = add / edit property (Telegram bot download limit: 20 MB) ----
  bot.on('video', (msg) => {
    if (!isOwner(msg)) return;
    const v = msg.video;
    if (v && v.file_size && v.file_size > 20 * 1024 * 1024) {
      bot.sendMessage(msg.chat.id,
        `⚠️ Ye video ${Math.round(v.file_size / 1048576)}MB ki hai — thodi badi hai. Please thodi *chhoti / short* video bhej do (20MB tak), main gallery mein daal dunga.`,
        { parse_mode: 'Markdown' });
      return;
    }
    const gid = msg.media_group_id || ('single_' + msg.message_id);
    const al = ensureAlbum(gid, msg.chat.id);
    al.videos.push(v.file_id);
    if (msg.caption) al.caption = msg.caption;
  });

  // ---- Text messages: commands + replies to leads + add/edit property ----
  bot.on('message', async (msg) => {
    const text = (msg.text || '').trim();
    if (!text) return; // photos handled above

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
          store.pauseChat(chatId, handoffMinutes());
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
        '*Add a property — 2 easy ways:*\n' +
        '1) Send the photo(s) *with* a caption, OR\n' +
        '2) Send the photo(s) first, then send the details in the *next* message.\n\n' +
        '*Details format (first line):*\n' +
        '`Area | Beds | Price | Type | Buy`\n' +
        'Example:\n' +
        '`Dubai Marina | 2 BHK | 1.8M AED | Apartment | Buy`\n' +
        '`Sea view, high floor, ready. 1,250 sqft.`\n' +
        '(Last part = Buy / Rent / Sell. Next lines = details.)\n\n' +
        '*Optional — add the Bayut / portal link:*\n' +
        '`Bayut: https://www.bayut.com/property/...`\n' +
        '(Also works: Location:, 3D:)\n\n' +
        '*Commands:*\n' +
        '/list – show all properties\n' +
        '/edit <id> – edit a property (then details on next lines)\n' +
        '/delete <id> – remove a property\n' +
        '/on – auto-reply ON   /off – auto-reply OFF\n' +
        '/resume <whatsapp-id> – let AI handle a chat again\n' +
        '/personal add <number> – family/friend: bot stays quiet\n' +
        '/personal – show personal numbers\n' +
        '/code – fresh WhatsApp link code\n' +
        '/status – connection + settings\n\n' +
        'When a client needs you, I alert you here. *Reply to that alert* and I send your message to the client.',
        { parse_mode: 'Markdown' });
      return;
    }

    if (text === '/list') {
      const props = store.listProps();
      if (!props.length) { bot.sendMessage(msg.chat.id, 'No properties yet. Send a photo (with or without caption) to add one.'); return; }
      const lines = props.map(p => {
        const bits = [p.area, p.beds, p.price, p.type, p.purpose].filter(Boolean).join(' | ') || '(no details yet)';
        return `#${p.id}  ${bits}  (${(p.images || []).length}📷)`;
      });
      bot.sendMessage(msg.chat.id, '🏠 Properties:\n' + lines.join('\n'));
      return;
    }

    // /edit <id> \n Area | Beds | Price | Type | Purpose \n details...
    if (text.startsWith('/edit')) {
      const lines = text.split('\n');
      const id = (lines[0].split(/\s+/)[1] || '').trim();
      if (!id) { bot.sendMessage(msg.chat.id, 'Usage:\n/edit <id>\nArea | Beds | Price | Type | Buy\nnew details...'); return; }
      const rest = lines.slice(1).join('\n').trim();
      if (!rest) {
        bot.sendMessage(msg.chat.id, `Send the new details under the command, e.g.:\n/edit ${id}\nDubai Marina | 2 BHK | 1.8M AED | Apartment | Buy\nUpdated details here...\n\n(To change only photos: send the new photos with caption "/edit ${id}".)`);
        return;
      }
      const fields = parseCaption(rest);
      const p = store.updateProp(id, fields);
      bot.sendMessage(msg.chat.id, p ? `✏️ Updated #${id}\n${propertySummary(p)}` : `Not found: #${id}`);
      return;
    }

    if (text.startsWith('/delete')) {
      const id = text.split(/\s+/)[1];
      if (!id) { bot.sendMessage(msg.chat.id, 'Usage: /delete <id>'); return; }
      if (pendingPhotoProp && String(pendingPhotoProp.id) === String(id)) pendingPhotoProp = null;
      bot.sendMessage(msg.chat.id, store.deleteProp(id) ? `🗑️ Deleted #${id}.` : `Not found: #${id}`);
      return;
    }

    if (text === '/on') { store.setAutoReply(true); bot.sendMessage(msg.chat.id, '🟢 Auto-reply is ON.'); return; }
    if (text === '/off') { store.setAutoReply(false); bot.sendMessage(msg.chat.id, '🔴 Auto-reply is OFF. (Clients get no automatic reply.)'); return; }

    if (text === '/resumeall') {
      const n = store.resumeAll();
      bot.sendMessage(msg.chat.id, `🤖 AI resumed for ALL chats (${n} were paused). Everyone gets auto-replies again.`);
      return;
    }

    if (text.startsWith('/resume')) {
      const id = text.split(/\s+/)[1];
      if (!id) { bot.sendMessage(msg.chat.id, 'Usage: /resume <whatsapp-id>  (see the lead alert)\nOr /resumeall to resume every chat.'); return; }
      const ok = store.resumeChat(id);
      bot.sendMessage(msg.chat.id, ok ? `🤖 AI will handle ${id} again.` : `No paused chat matched "${id}". Try /resumeall to resume everything.`);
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
        `Chats with Sarah: ${store.pausedChats().length}\n` +
        `Auto-resume after handoff: ${handoffMinutes()} min`);
      return;
    }

    // Property add via text: first line looks like "Area | Beds | Price | Type"
    if (text.split('\n')[0].includes('|')) {
      const fields = parseCaption(text);
      // If photos were just sent and are waiting for details, attach to them.
      if (pendingPhotoProp && (Date.now() - pendingPhotoProp.at) < PENDING_MS) {
        const p = store.updateProp(pendingPhotoProp.id, fields);
        if (p) {
          pendingPhotoProp = null;
          bot.sendMessage(msg.chat.id, `✅ Details attached to the photos (#${p.id})\n${propertySummary(p)}\n\n✏️ Edit: /edit ${p.id}    🗑️ Remove: /delete ${p.id}`);
          return;
        }
      }
      const prop = store.saveProp(fields);
      bot.sendMessage(msg.chat.id, `✅ Property saved (#${prop.id})\n${propertySummary(prop)}\n\n✏️ Edit: /edit ${prop.id}    🗑️ Remove: /delete ${prop.id}`);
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

// Minutes a chat stays with Sarah after hand-off before the AI may resume.
// Default 1440 = 24h (bot auto-takes the chat back after a day).
function handoffMinutes() {
  const v = Number(process.env.HANDOFF_MINUTES);
  return Number.isFinite(v) && v > 0 ? v : 1440;
}

module.exports = { initTelegram, handoffMinutes };
