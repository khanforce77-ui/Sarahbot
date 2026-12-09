#!/bin/bash
# Auto-update: pull latest bot code from GitHub and restart if it changed.
# Runs every 2 minutes via the sarah-update systemd timer.
cd /opt/sarah-bot || exit 0
git fetch --depth 1 origin main -q 2>/dev/null || exit 0
LOCAL=$(git rev-parse HEAD 2>/dev/null)
REMOTE=$(git rev-parse origin/main 2>/dev/null)
if [ -n "$REMOTE" ] && [ "$LOCAL" != "$REMOTE" ]; then
  echo "$(date -u) update $LOCAL -> $REMOTE" >> /opt/sarah-bot/autopull.log
  git reset --hard origin/main -q
  npm install --omit=dev --no-audit --no-fund --silent 2>>/opt/sarah-bot/autopull.log
  systemctl restart sarah-bot
fi
