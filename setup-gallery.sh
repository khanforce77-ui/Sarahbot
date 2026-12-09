#!/bin/bash
# One-time: set up HTTPS photo-gallery hosting at props.propforce.io
# Run this AFTER you've added the DNS A record:
#     props.propforce.io  ->  this server's IP
# Usage (as root, from /opt/sarah-bot):  bash setup-gallery.sh
set -e
DOMAIN="props.propforce.io"

echo "==> Installing Caddy (automatic-HTTPS web server)..."
if ! command -v caddy >/dev/null 2>&1; then
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  apt-get update
  apt-get install -y caddy
fi

echo "==> Writing Caddy config for ${DOMAIN}..."
cat > /etc/caddy/Caddyfile <<CADDY
${DOMAIN} {
    reverse_proxy 127.0.0.1:3000
}
CADDY

if command -v ufw >/dev/null 2>&1; then
  ufw allow 80/tcp  >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
fi

systemctl enable caddy >/dev/null 2>&1 || true
systemctl restart caddy

echo "==> Telling the bot its public gallery URL..."
sed -i '/^BASE_URL=/d' /opt/sarah-bot/.env 2>/dev/null || true
printf 'BASE_URL=https://%s\n' "${DOMAIN}" >> /opt/sarah-bot/.env

echo "==> Restarting the bot..."
systemctl restart sarah-bot

echo ""
echo "===================================================="
echo " DONE. Photo galleries will be served at:"
echo "   https://${DOMAIN}/p/<id>"
echo " The HTTPS certificate is fetched automatically (~1 min)."
echo " If it fails, the DNS A record for ${DOMAIN} is not"
echo " pointing to this server yet — fix DNS and re-run."
echo "===================================================="
systemctl is-active caddy    && echo "caddy: running"
systemctl is-active sarah-bot && echo "bot: running"
