// Entry point: wires Telegram + WhatsApp + AI together.
require('dotenv').config();

const store = require('./store');
const ai = require('./ai');
const { initTelegram } = require('./telegram');
const { initWhatsApp } = require('./whatsapp');
const { startWeb } = require('./web');

function requireEnv(name) {
  if (!process.env[name]) {
    console.error(`\n❌ Missing ${name} in your .env file. Copy .env.example to .env and fill it.\n`);
    process.exit(1);
  }
}
requireEnv('TELEGRAM_TOKEN');
requireEnv('GEMINI_API_KEY');

let whatsapp = null;
const telegram = initTelegram({ store, getWhatsApp: () => whatsapp });
whatsapp = initWhatsApp({ store, ai, telegram });
startWeb(); // photo gallery pages (served behind Caddy at BASE_URL)

console.log('Sarah bot starting… (Telegram up; WhatsApp will show a QR to scan)');

process.on('unhandledRejection', (e) => console.error('unhandledRejection', e));
process.on('uncaughtException', (e) => console.error('uncaughtException', e));
