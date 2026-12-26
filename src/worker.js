// Cloudflare Workers version (Free plan). Set secrets with:
//   npx wrangler secret put GEMINI_API_KEY
//   npx wrangler secret put MAAS_API_KEY
//   npx wrangler secret put MEGASEEK_API_KEY
//   npx wrangler secret put GROQ_API_KEY
// Keep CPU work tiny: free plan allows ~10ms CPU/request; waiting on fetch() does not count.
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const json = (status, body) => new Response(JSON.stringify(body), {
      status, headers: { 'content-type': 'application/json; charset=utf-8' }
    });
    if (req.method === 'GET' && url.pathname === '/health') {
      return json(200, { ok: true, providers: { gemini: Boolean(env.GEMINI_API_KEY), maas: Boolean(env.MAAS_API_KEY), megaseek: Boolean(env.MEGASEEK_API_KEY), groq: Boolean(env.GROQ_API_KEY) } });
    }
    if (req.method !== 'POST' || url.pathname !== '/chat') return json(404, { error: 'not found' });
    const { prompt } = await req.json().catch(() => ({}));
    if (!prompt) return json(400, { error: 'prompt required' });

    if (env.GEMINI_API_KEY) {
      const model = env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify({ contents: [{ parts: [{ text: String(prompt).slice(0, 8000) }] }] })
      });
      const data = await r.json().catch(() => ({}));
      const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('');
      if (r.ok && text) return json(200, { provider: 'gemini', text });
    }
    // Ant Digital DTMaaS: use a Token Plan for Agent key to deduct Credits.
    if (env.MAAS_API_KEY) {
      const r = await fetch('https://maas-api.antdigital.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${env.MAAS_API_KEY}` },
        body: JSON.stringify({ model: env.MAAS_MODEL || 'deepseek-v4-flash', messages: [{ role: 'user', content: String(prompt).slice(0, 8000) }], max_tokens: 800 })
      });
      const data = await r.json().catch(() => ({}));
      const text = data?.choices?.[0]?.message?.content;
      if (r.ok && text) return json(200, { provider: 'maas', text });
    }
    // MegaSeek free tier: 100M tokens/day, resets 00:00 UTC, 10 RPM, slow.
    // Third-party service, not DeepSeek official: no sensitive data.
    if (env.MEGASEEK_API_KEY) {
      const r = await fetch('https://api.megaseek.dev/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${env.MEGASEEK_API_KEY}` },
        body: JSON.stringify({ model: env.MEGASEEK_MODEL || 'deepseek-v4.1-flash', messages: [{ role: 'user', content: String(prompt).slice(0, 8000) }], max_tokens: 800 })
      });
      const data = await r.json().catch(() => ({}));
      const text = data?.choices?.[0]?.message?.content;
      if (r.ok && text) return json(200, { provider: 'megaseek', text });
    }
    if (env.GROQ_API_KEY) {
      const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${env.GROQ_API_KEY}` },
        body: JSON.stringify({ model: env.GROQ_MODEL || 'openai/gpt-oss-20b', messages: [{ role: 'user', content: String(prompt).slice(0, 8000) }], max_tokens: 800 })
      });
      const data = await r.json().catch(() => ({}));
      const text = data?.choices?.[0]?.message?.content;
      if (r.ok && text) return json(200, { provider: 'groq', text });
    }
    if (env.AI) {
      try {
        const out = await env.AI.run(env.WORKERS_AI_MODEL || '@cf/meta/llama-3.1-8b-instruct-fp8-fast', {
          messages: [{ role: 'user', content: String(prompt).slice(0, 8000) }],
          max_tokens: 800
        });
        const text = out?.response || out?.result?.response || '';
        if (text) return json(200, { provider: 'workers-ai', text });
      } catch { /* free daily Neurons exhausted or model unavailable */ }
    }
    return json(503, { error: 'no free provider available (missing key or quota exhausted)' });
  }
};
