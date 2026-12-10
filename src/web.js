// Tiny web server that shows a photo gallery page per property.
// The bot sends clients a single clean link (e.g. https://props.propforce.io/p/123)
// instead of dumping many photos into their WhatsApp.
const express = require('express');
const path = require('path');
const store = require('./store');

const PORT = process.env.WEB_PORT || 3000;
const AGENT_NAME = process.env.AGENT_NAME || 'Sarah Khan';

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function toYouTubeEmbed(url) {
  if (!url) return '';
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|v\/))([A-Za-z0-9_-]{6,})/);
  return m ? 'https://www.youtube.com/embed/' + m[1] : '';
}

function portalLabel(url) {
  const u = (url || '').toLowerCase();
  if (u.includes('bayut')) return 'Bayut';
  if (u.includes('propertyfinder')) return 'Property Finder';
  if (u.includes('dubizzle')) return 'Dubizzle';
  return 'Full listing';
}

function galleryPage(p) {
  const title = [p.area, [p.beds, p.type].filter(Boolean).join(' ')].filter(Boolean).join(' — ') || 'Property';
  const imgs = (p.images || []).map((fp) => '/media/' + encodeURIComponent(path.basename(fp)));
  const price = p.price ? `<div class="price">${esc(p.price)}</div>` : '';
  const desc = p.desc ? `<p class="desc">${esc(p.desc).replace(/\n/g, '<br>')}</p>` : '';
  const extraLinks = [
    p.location && `<a class="lnk" href="${esc(p.location)}" target="_blank" rel="noopener">📍 Location</a>`,
    p.threeD && `<a class="lnk" href="${esc(p.threeD)}" target="_blank" rel="noopener">🎥 3D Tour</a>`,
    p.listingUrl && `<a class="lnk lnk-cta" href="${esc(p.listingUrl)}" target="_blank" rel="noopener">🔗 View on ${esc(portalLabel(p.listingUrl))}</a>`,
  ].filter(Boolean).join('');
  const grid = imgs.length
    ? imgs.map((u) => `<a href="${u}" target="_blank" rel="noopener"><img loading="lazy" src="${u}" alt=""></a>`).join('')
    : '';

  // Videos: local uploaded clips + an optional YouTube/Drive link.
  const vids = (p.videos || []).map((fp) => '/media/' + encodeURIComponent(path.basename(fp)));
  const yt = toYouTubeEmbed(p.videoUrl);
  const videoHtml = [
    ...vids.map((u) => `<video class="vid" controls preload="metadata" src="${u}"></video>`),
    yt ? `<div class="ytwrap"><iframe src="${yt}" allow="fullscreen" allowfullscreen></iframe></div>`
       : (p.videoUrl ? `<a class="lnk" href="${esc(p.videoUrl)}" target="_blank" rel="noopener">▶️ Watch video</a>` : ''),
  ].filter(Boolean).join('');
  const videoSection = videoHtml ? `<h2 class="sec">📹 Video</h2><div class="videos">${videoHtml}</div>` : '';
  const gridSection = grid ? `<h2 class="sec">📷 Photos</h2><div class="grid">${grid}</div>` : '';

  return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(AGENT_NAME)}</title>
<style>
  :root{--bg:#0f1115;--card:#171a21;--txt:#e8eaed;--mut:#9aa3af;--acc:#2e7d5b}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--txt);font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif}
  .wrap{max-width:900px;margin:0 auto;padding:18px}
  h1{font-size:20px;margin:0 0 4px}
  .price{color:#6ee7b7;font-weight:700;font-size:18px;margin:2px 0 10px}
  .desc{color:var(--mut);line-height:1.5;font-size:15px}
  .links{margin:10px 0 16px;display:flex;gap:10px;flex-wrap:wrap}
  .lnk{background:var(--card);color:var(--txt);text-decoration:none;padding:8px 12px;border-radius:10px;font-size:14px;border:1px solid #262b35}
  .lnk-cta{background:var(--acc);border-color:var(--acc);color:#fff;font-weight:600}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
  .grid img{width:100%;height:150px;object-fit:cover;border-radius:10px;display:block;background:var(--card)}
  .sec{font-size:15px;color:var(--mut);margin:18px 0 8px;font-weight:600}
  .videos{display:flex;flex-direction:column;gap:12px}
  .vid{width:100%;max-height:70vh;border-radius:12px;background:#000;display:block}
  .ytwrap{position:relative;width:100%;padding-top:56.25%;border-radius:12px;overflow:hidden;background:#000}
  .ytwrap iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
  footer{color:var(--mut);font-size:13px;margin-top:22px;text-align:center}
</style></head>
<body><div class="wrap">
  <h1>${esc(title)}</h1>
  ${price}
  ${desc}
  <div class="links">${extraLinks}</div>
  ${videoSection}
  ${gridSection}
  <footer>${esc(AGENT_NAME)} · tap a photo to enlarge</footer>
</div></body></html>`;
}

function startWeb() {
  const app = express();
  app.disable('x-powered-by');
  app.use('/media', express.static(store.MEDIA_DIR, { maxAge: '7d', index: false }));
  app.get('/p/:id', (req, res) => {
    const p = store.getProp(req.params.id);
    if (!p) return res.status(404).send('<h2 style="font-family:sans-serif">Property not found</h2>');
    res.set('Content-Type', 'text/html; charset=utf-8').send(galleryPage(p));
  });
  app.get('/', (req, res) => res.send(`<h2 style="font-family:sans-serif">${esc(AGENT_NAME)} — property galleries</h2>`));
  app.get('/health', (req, res) => res.json({ ok: true }));
  app.listen(PORT, '127.0.0.1', () => console.log('[Web] gallery server on http://127.0.0.1:' + PORT));
}

module.exports = { startWeb };
