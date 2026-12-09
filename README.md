# Sarah WhatsApp Bot

Sarah ke **existing WhatsApp** number pe AI auto-reply bot. Properties **Telegram** pe daali jaati hain, bot matching property ki photos + detail client ko WhatsApp pe bhej deta hai. Property na ho ya baat serious ho to **Sarah ko Telegram pe alert** aata hai aur Sarah usi se reply kar sakti hai.

- Languages: English, Arabic, Hindi, Urdu (client ki language mein jawab)
- AI: Google Gemini (free tier kaafi hai)
- WhatsApp: linked device (ek baar QR scan, number phone pe bhi chalta rahega)

> ⚠️ Ye WhatsApp Web (linked device) use karta hai — ek consultant ke normal use ke liye theek hai. Spam na karein; natural replies rakhein.

---

## Kya-kya chahiye (ek baar)

1. **Telegram bot token** — Telegram pe **@BotFather** kholo → `/newbot` → naam do → token mil jaayega.
2. **Apna Telegram chat id** — bot chalne ke baad use `/whoami` bhejo, wo id bata dega.
3. **Gemini API key** — https://aistudio.google.com/apikey se banao (free).

---

## VPS pe chalana (recommended, 24/7)

1. Hetzner/DigitalOcean pe **Ubuntu 24.04** VPS banao (2GB RAM).
2. VPS mein login karke ye project upload karo (ya `git`/`scp` se).
3. Chalao:
   ```bash
   bash setup-vps.sh
   ```
4. Jab bole, keys bharo:
   ```bash
   nano .env
   ```
   `TELEGRAM_TOKEN`, `GEMINI_API_KEY`, `OWNER_CHAT_ID` bhar kar save (Ctrl+O, Enter, Ctrl+X).
5. Start:
   ```bash
   pm2 start src/index.js --name sarah-bot
   pm2 logs sarah-bot
   ```
6. **QR scan**: terminal logs mein aur aapke **Telegram pe** QR aayega. Sarah ke phone se WhatsApp → Settings → **Linked devices** → **Link a device** → scan.

Bas! Ab bot chalu hai.

---

## Apne PC pe chalana (test ke liye)

```bash
# Node.js 18+ install hona chahiye
npm install
cp .env.example .env      # phir .env mein keys bharo
npm start
```
QR scan karo. PC band/sleep na ho, warna bot ruk jaayega (isi liye VPS behtar hai).

---

## Istemaal (Telegram pe)

**Property add karo** — photo(s) bhejo, caption aise:
```
Dubai Marina | 2 BHK | 1.8M AED | Apartment
Sea view, high floor, ready. 1,250 sqft.
```
(Pehli line = Area | Beds | Price | Type. Aage ki lines = details. Ek saath kai photos bhej sakte ho.)

**Commands:**
- `/list` – saari properties
- `/delete <id>` – ek property hatao
- `/on` / `/off` – auto-reply chaalu/band
- `/resume <whatsapp-id>` – kisi chat ko dobara AI ke hawale karo
- `/status` – connection + settings

**Lead aane par:** jab client ko Sarah chahiye, Telegram pe alert aayega. Us alert pe **reply** karo → aapka message client ko WhatsApp pe chala jaayega (us chat mein AI band ho jaata hai).

**Reply script** badalna ho (AI kaise baat kare) → file `src/script.js` edit karo.

---

## Notes

- Session save rehta hai — baar-baar QR scan nahi. Kabhi WhatsApp unlink kare to dobara scan.
- Property photos `data/media/` mein save hoti hain; sari settings `data/` mein.
- Gemini model badalna ho to `.env` mein `GEMINI_MODEL` change karo.
