#!/bin/bash
# One-time setup on the Hetzner server: enables GitHub auto-update.
# Run once as root from /opt/sarah-bot:  bash server-setup.sh
set -e
cd /opt/sarah-bot

echo "==> Installing dependencies (may take a minute)..."
npm install --omit=dev --no-audit --no-fund

chmod +x /opt/sarah-bot/autopull.sh

echo "==> Installing auto-update timer (checks GitHub every 2 min)..."
cat > /etc/systemd/system/sarah-update.service <<'UNIT'
[Unit]
Description=Pull Sarah bot updates from GitHub

[Service]
Type=oneshot
ExecStart=/bin/bash /opt/sarah-bot/autopull.sh
UNIT

cat > /etc/systemd/system/sarah-update.timer <<'UNIT'
[Unit]
Description=Check Sarah bot updates every 2 minutes

[Timer]
OnBootSec=1min
OnUnitActiveSec=2min

[Install]
WantedBy=timers.target
UNIT

systemctl daemon-reload
systemctl enable --now sarah-update.timer

echo "==> Restarting the bot with the latest code..."
systemctl restart sarah-bot

echo ""
echo "===================================================="
echo " DONE. Auto-update is ON (every 2 minutes)."
echo " From now on, new code pushed to GitHub reaches this"
echo " server by itself within ~2 minutes. No typing needed."
echo "===================================================="
systemctl is-active sarah-bot && echo "bot: running"
systemctl is-active sarah-update.timer && echo "auto-update: active"
