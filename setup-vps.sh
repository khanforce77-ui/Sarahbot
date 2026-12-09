#!/usr/bin/env bash
# One-shot setup for Ubuntu 22.04/24.04 (run as root on a fresh VPS).
# Installs Node.js 20, Chromium deps for WhatsApp, pm2, project deps, and starts the bot.
set -e

echo "==> Updating system"
apt-get update -y

echo "==> Installing Node.js 20"
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt-get install -y nodejs

echo "==> Installing Chromium runtime libraries (needed by WhatsApp)"
apt-get install -y \
  libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 \
  libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2 \
  libpango-1.0-0 libcairo2 libatspi2.0-0 fonts-liberation ca-certificates \
  || apt-get install -y libasound2t64 || true

echo "==> Installing project dependencies"
cd "$(dirname "$0")"
npm install

echo "==> Installing pm2 (keeps the bot running 24/7)"
npm install -g pm2

if [ ! -f .env ]; then
  cp .env.example .env
  echo ""
  echo "⚠️  Ek .env file ban gayi hai. Ab usme apni keys daalein:"
  echo "    nano .env"
  echo "   (TELEGRAM_TOKEN, GEMINI_API_KEY, OWNER_CHAT_ID bhar kar Ctrl+O, Enter, Ctrl+X)"
  echo ""
  echo "   Phir chalaayein:  pm2 start src/index.js --name sarah-bot && pm2 logs sarah-bot"
  exit 0
fi

echo "==> Starting the bot with pm2"
pm2 start src/index.js --name sarah-bot
pm2 save
pm2 startup systemd -u root --hp /root | tail -n 1 || true
echo ""
echo "✅ Done. Logs dekhne ke liye:  pm2 logs sarah-bot"
echo "   WhatsApp QR terminal logs mein aur aapke Telegram pe aayega — scan kar lein."
