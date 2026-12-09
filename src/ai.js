// Gemini-powered reply generator. Uses the REST API (no SDK) so it stays simple.
const { buildSystemPrompt } = require('./script');

const API_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function mapHistory(history) {
  // our roles: 'user' (client) and 'assistant' (bot) -> Gemini roles 'user' / 'model'
  return (history || []).map((h) => ({
    role: h.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: h.text || '' }],
  }));
}

async function generateReply({ clientText, history, properties }) {
  const systemPrompt = buildSystemPrompt(properties);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${API_KEY}`;
  const body = {
    system_instruction: { parts: [{ text: systemPrompt }] },
    contents: [...mapHistory(history), { role: 'user', parts: [{ text: clientText }] }],
    generationConfig: { temperature: 0.4, responseMimeType: 'application/json' },
  };

  // Retry a few times on transient overload (503) or rate limit (429).
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25000); // safety net
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));

      if (res.status === 503 || res.status === 429) {
        console.error(`[AI] model busy (${res.status}), attempt ${attempt}/3`);
        if (attempt < 3) { await sleep(700 * attempt); continue; }
        return fallback();
      }
      if (!res.ok) {
        const t = await res.text();
        console.error('[AI] Gemini error', res.status, t.slice(0, 300));
        return fallback();
      }

      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = safeJson(text);
      if (!parsed) { console.error('[AI] could not parse JSON:', text.slice(0, 200)); return fallback(); }
      return {
        reply: (parsed.reply || '').toString().trim(),
        propertyIds: Array.isArray(parsed.propertyIds) ? parsed.propertyIds.map(String) : [],
        handoff: !!parsed.handoff,
        language: parsed.language || 'en',
      };
    } catch (e) {
      console.error('[AI] request failed', e.message, `(attempt ${attempt}/3)`);
      if (attempt < 3) { await sleep(600 * attempt); continue; }
      return fallback();
    }
  }
  return fallback();
}

function safeJson(text) {
  try { return JSON.parse(text); } catch (e) {}
  const m = text && text.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch (e) {} }
  return null;
}

function fallback() {
  return {
    reply: 'Thank you for your message! One of our team will get back to you shortly. 🙏',
    propertyIds: [],
    handoff: true,
    language: 'en',
  };
}

module.exports = { generateReply };
