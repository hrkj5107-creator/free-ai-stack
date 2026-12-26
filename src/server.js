import http from 'node:http';
import fs from 'node:fs';

// Tiny .env loader (no dependencies). Platform secrets override file values.
if (fs.existsSync('.env')) {
  for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^"|"$/g, '');
  }
}

const port = Number(process.env.PORT || 8787);
const hits = new Map(); // crude per-IP minute limiter to protect free quotas

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < 60_000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > 20;
}

async function callGemini(prompt) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY not set');
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${data?.error?.message || 'request failed'}`);
  return data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
}

// MegaSeek free tier: 100M tokens/day on deepseek-v4.1-flash, resets 00:00 UTC,
// 10 RPM / 3 concurrent, slow (~38 tok/s observed). Third-party service, not
// DeepSeek official: do not send sensitive data. No daily claim needed.
// Ant Digital DTMaaS: OpenAI-compatible gateway to domestic models.
// Use a "Token Plan for Agent" key so calls deduct plan Credits (free tier
// 1000 + invite 2000, invite credits expire in 30 days). Pay-as-you-go keys
// bill a separate balance and do NOT use the credits.
async function callMaas(prompt) {
  const key = process.env.MAAS_API_KEY;
  if (!key) throw new Error('MAAS_API_KEY not set');
  const r = await fetch('https://maas-api.antdigital.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: process.env.MAAS_MODEL || 'deepseek-v4-flash',
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 800
    })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`DTMaaS ${r.status}: ${data?.error?.message || 'request failed'}`);
  return data?.choices?.[0]?.message?.content || '';
}

async function callMegaSeek(prompt) {
  const key = process.env.MEGASEEK_API_KEY;
  if (!key) throw new Error('MEGASEEK_API_KEY not set');
  const r = await fetch('https://api.megaseek.dev/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: process.env.MEGASEEK_MODEL || 'deepseek-v4.1-flash',
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 800
    })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`MegaSeek ${r.status}: ${data?.error?.message || 'request failed'}`);
  return data?.choices?.[0]?.message?.content || '';
}

async function callGroq(prompt) {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('GROQ_API_KEY not set');
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 800
    })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Groq ${r.status}: ${data?.error?.message || 'request failed'}`);
  return data?.choices?.[0]?.message?.content || '';
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (req.method === 'GET' && url.pathname === '/health') {
    return send(res, 200, {
      ok: true,
      providers: {
        gemini: Boolean(process.env.GEMINI_API_KEY),
        maas: Boolean(process.env.MAAS_API_KEY),
        megaseek: Boolean(process.env.MEGASEEK_API_KEY),
        groq: Boolean(process.env.GROQ_API_KEY),
        supabase: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY)
      }
    });
  }
  if (req.method !== 'POST' || url.pathname !== '/chat') return send(res, 404, { error: 'not found' });
  if (rateLimited(req.socket.remoteAddress || 'unknown')) return send(res, 429, { error: 'local rate limit: wait a minute' });

  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 32_768) return send(res, 413, { error: 'prompt too large' });
  }
  let prompt = '';
  try { prompt = String(JSON.parse(raw || '{}').prompt || '').trim(); } catch { return send(res, 400, { error: 'invalid JSON' }); }
  if (!prompt) return send(res, 400, { error: 'prompt required' });

  const errors = [];
  for (const [name, fn] of [['gemini', callGemini], ['maas', callMaas], ['megaseek', callMegaSeek], ['groq', callGroq]]) {
    try {
      const text = await fn(prompt);
      if (text) return send(res, 200, { provider: name, text });
      errors.push(`${name}: empty response`);
    } catch (e) {
      errors.push(e.message);
      // 429/quota or missing key: fall through to the next free provider.
    }
  }
  return send(res, 503, { error: 'no free provider available', detail: errors });
});

server.listen(port, () => console.log(`free-ai-stack listening on http://localhost:${port}  GET /health  POST /chat`));
