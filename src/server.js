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


// Generic OpenAI-compatible provider (free tiers, no card). Each needs its
// own key in env; missing key = skipped in the fallback chain.
function openAICompatible(name, baseUrl, keyEnv, modelEnv, defaultModel) {
  return async (prompt) => {
    const key = process.env[keyEnv];
    if (!key) throw new Error(`${keyEnv} not set`);
    const r = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: process.env[modelEnv] || defaultModel,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: 800
      })
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${name} ${r.status}: ${data?.error?.message || 'request failed'}`);
    return data?.choices?.[0]?.message?.content || '';
  };
}
// Zhipu GLM Flash models: permanently free; new users also get signup tokens.
const callZhipu = openAICompatible('Zhipu', 'https://open.bigmodel.cn/api/paas/v4', 'ZHIPU_API_KEY', 'ZHIPU_MODEL', 'glm-4.7-flash');
// SiliconFlow: a set of 0-CNY models (rate-limited, real-name for full use).
const callSiliconFlow = openAICompatible('SiliconFlow', 'https://api.siliconflow.cn/v1', 'SILICONFLOW_API_KEY', 'SILICONFLOW_MODEL', 'Qwen/Qwen3-8B');
// OpenRouter :free models: 20 RPM, 50 req/day without purchases.
const callOpenRouter = openAICompatible('OpenRouter', 'https://openrouter.ai/api/v1', 'OPENROUTER_API_KEY', 'OPENROUTER_MODEL', 'openrouter/free');
// NVIDIA NIM free tier: rate-limited (about 40 RPM).
const callNvidia = openAICompatible('NVIDIA', 'https://integrate.api.nvidia.com/v1', 'NVIDIA_API_KEY', 'NVIDIA_MODEL', 'meta/llama-3.3-70b-instruct');

// Tencent TokenHub: new accounts claim 1M free tokens per model (90 days);
// do NOT enable postpaid billing, quota exhaustion should stop, not charge.
const callTokenHub = openAICompatible('TokenHub', 'https://tokenhub.tencentmaas.com/v1', 'TOKENHUB_API_KEY', 'TOKENHUB_MODEL', 'deepseek-v4-flash');

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (req.method === 'GET' && url.pathname === '/health') {
    return send(res, 200, {
      ok: true,
      providers: {
        gemini: Boolean(process.env.GEMINI_API_KEY),
        megaseek: Boolean(process.env.MEGASEEK_API_KEY),
        groq: Boolean(process.env.GROQ_API_KEY),
        zhipu: Boolean(process.env.ZHIPU_API_KEY),
        siliconflow: Boolean(process.env.SILICONFLOW_API_KEY),
        openrouter: Boolean(process.env.OPENROUTER_API_KEY),
        nvidia: Boolean(process.env.NVIDIA_API_KEY),
        tokenhub: Boolean(process.env.TOKENHUB_API_KEY),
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
  for (const [name, fn] of [['gemini', callGemini], ['zhipu', callZhipu], ['siliconflow', callSiliconFlow], ['megaseek', callMegaSeek], ['openrouter', callOpenRouter], ['nvidia', callNvidia], ['tokenhub', callTokenHub], ['groq', callGroq]]) {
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
