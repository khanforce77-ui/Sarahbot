// Simple JSON file storage for properties and conversation state.
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const PROPS_FILE = path.join(DATA_DIR, 'properties.json');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(MEDIA_DIR)) fs.mkdirSync(MEDIA_DIR, { recursive: true });
}
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}
function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

ensureDirs();

let props = readJson(PROPS_FILE, []);
let state = readJson(STATE_FILE, { autoReply: true, paused: {}, history: {}, seen: {}, personal: [], menu: {} });
if (!state.paused) state.paused = {};
if (!state.history) state.history = {};
if (!state.seen) state.seen = {};
if (!Array.isArray(state.personal)) state.personal = [];
if (!state.menu) state.menu = {};

const normNum = (x) => ('' + (x || '')).replace(/\D/g, '');
if (typeof state.autoReply !== 'boolean') state.autoReply = true;

function saveProps() { writeJson(PROPS_FILE, props); }
function saveState() { writeJson(STATE_FILE, state); }

module.exports = {
  MEDIA_DIR,

  // ---- Properties ----
  listProps() { return props; },
  getProp(id) { return props.find(p => String(p.id) === String(id)); },
  saveProp(p) {
    const id = Date.now().toString().slice(-8);
    const prop = { id, area: '', beds: '', price: '', type: '', purpose: '', desc: '', pics: '', location: '', threeD: '', videoUrl: '', listingUrl: '', images: [], videos: [], createdAt: Date.now(), ...p };
    prop.id = id;
    props.push(prop);
    saveProps();
    return prop;
  },
  // Update an existing property's fields. Only overwrites the fields given.
  // Pass images to replace photos; omit images to keep existing ones.
  updateProp(id, fields) {
    const p = props.find(x => String(x.id) === String(id));
    if (!p) return null;
    for (const k of ['area', 'beds', 'price', 'type', 'purpose', 'desc', 'pics', 'location', 'threeD', 'videoUrl', 'listingUrl']) {
      if (fields[k] !== undefined && fields[k] !== '') p[k] = fields[k];
    }
    if (Array.isArray(fields.images) && fields.images.length) {
      // remove old image files, then set new ones
      for (const img of p.images || []) { try { fs.unlinkSync(img); } catch (e) {} }
      p.images = fields.images;
    }
    if (Array.isArray(fields.videos) && fields.videos.length) {
      for (const v of p.videos || []) { try { fs.unlinkSync(v); } catch (e) {} }
      p.videos = fields.videos;
    }
    saveProps();
    return p;
  },
  deleteProp(id) {
    const i = props.findIndex(p => String(p.id) === String(id));
    if (i < 0) return false;
    // remove image + video files
    for (const img of props[i].images || []) { try { fs.unlinkSync(img); } catch (e) {} }
    for (const v of props[i].videos || []) { try { fs.unlinkSync(v); } catch (e) {} }
    props.splice(i, 1);
    saveProps();
    return true;
  },

  // ---- Auto-reply master switch ----
  isAutoReply() { return state.autoReply; },
  setAutoReply(on) { state.autoReply = !!on; saveState(); },

  // ---- Per-chat pause (Sarah took over) ----
  pauseChat(chatId, minutes) {
    const until = (minutes && minutes > 0) ? Date.now() + minutes * 60000 : true;
    state.paused[chatId] = until;
    saveState();
  },
  // Forgiving resume: matches with or without the @lid / @c.us suffix.
  resumeChat(chatId) {
    const target = normNum(chatId);
    let removed = false;
    for (const k of Object.keys(state.paused)) {
      if (k === chatId || normNum(k) === target) { delete state.paused[k]; delete state.menu[k]; removed = true; }
    }
    saveState();
    return removed;
  },
  resumeAll() { const n = Object.keys(state.paused).length; state.paused = {}; state.menu = {}; saveState(); return n; },
  isPaused(chatId) {
    const v = state.paused[chatId];
    if (!v) return false;
    if (v === true) return true;
    if (Date.now() < v) return true;
    delete state.paused[chatId]; saveState();
    return false;
  },
  pausedChats() { return Object.keys(state.paused); },

  // ---- Conversation history (last few messages per chat) ----
  addHistory(chatId, role, text) {
    if (!state.history[chatId]) state.history[chatId] = [];
    state.history[chatId].push({ role, text });
    if (state.history[chatId].length > 12) state.history[chatId] = state.history[chatId].slice(-12);
    saveState();
  },
  getHistory(chatId) { return state.history[chatId] || []; },
  clearHistory(chatId) { delete state.history[chatId]; saveState(); },

  // ---- Personal / family numbers (bot stays quiet, Sarah replies) ----
  isPersonal(num) { const n = normNum(num); return !!n && state.personal.includes(n); },
  addPersonal(num) { const n = normNum(num); if (n && !state.personal.includes(n)) { state.personal.push(n); saveState(); } return n; },
  removePersonal(num) { const n = normNum(num); const i = state.personal.indexOf(n); if (i >= 0) { state.personal.splice(i, 1); saveState(); return true; } return false; },
  listPersonal() { return state.personal.slice(); },

  // ---- Menu state per chat (for the Buy/Rent/Sell guided menu) ----
  getMenu(chatId) { return state.menu[chatId] || null; },
  setMenu(chatId, obj) { state.menu[chatId] = obj; saveState(); },
  clearMenu(chatId) { delete state.menu[chatId]; saveState(); },

  // true if this is a new conversation: first ever contact, or >24h since last message.
  // Updates the last-seen time as a side effect.
  isFreshSession(chatId) {
    const now = Date.now();
    const last = state.seen[chatId] || 0;
    state.seen[chatId] = now;
    saveState();
    return (now - last) > 24 * 60 * 60 * 1000;
  },
};
