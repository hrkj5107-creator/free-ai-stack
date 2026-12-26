// Cloudflare Workers version (Free plan). Set secrets with:
//   npx wrangler secret put GEMINI_API_KEY
//   npx wrangler secret put MEGASEEK_API_KEY
//   npx wrangler secret put GROQ_API_KEY
//   npx wrangler secret put ZHIPU_API_KEY / SILICONFLOW_API_KEY / OPENROUTER_API_KEY / NVIDIA_API_KEY
// Keep CPU work tiny: free plan allows ~10ms CPU/request; waiting on fetch() does not count.
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const json = (status, body) => new Response(JSON.stringify(body), {
      status, headers: { 'content-type': 'application/json; charset=utf-8' }
    });
    if (req.method === 'GET' && url.pathname === '/health') {
      return json(200, { ok: true, providers: { gemini: Boolean(env.GEMINI_API_KEY), megaseek: Boolean(env.MEGASEEK_API_KEY), groq: Boolean(env.GROQ_API_KEY), zhipu: Boolean(env.ZHIPU_API_KEY), siliconflow: Boolean(env.SILICONFLOW_API_KEY), openrouter: Boolean(env.OPENROUTER_API_KEY), nvidia: Boolean(env.NVIDIA_API_KEY), tokenhub: Boolean(env.TOKENHUB_API_KEY) } });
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
    // Extra free OpenAI-compatible providers (keys optional, skipped if absent).
    for (const [name, base, key, model] of [
      ['zhipu', 'https://open.bigmodel.cn/api/paas/v4', env.ZHIPU_API_KEY, env.ZHIPU_MODEL || 'glm-4.7-flash'],
      ['siliconflow', 'https://api.siliconflow.cn/v1', env.SILICONFLOW_API_KEY, env.SILICONFLOW_MODEL || 'Qwen/Qwen3-8B'],
      ['openrouter', 'https://openrouter.ai/api/v1', env.OPENROUTER_API_KEY, env.OPENROUTER_MODEL || 'openrouter/free'],
      ['nvidia', 'https://integrate.api.nvidia.com/v1', env.NVIDIA_API_KEY, env.NVIDIA_MODEL || 'meta/llama-3.3-70b-instruct'],
      ['tokenhub', 'https://tokenhub.tencentmaas.com/v1', env.TOKENHUB_API_KEY, env.TOKENHUB_MODEL || 'deepseek-v4-flash']
    ]) {
      if (!key) continue;
      const r = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: String(prompt).slice(0, 8000) }], max_tokens: 800 })
      });
      const data = await r.json().catch(() => ({}));
      const text = data?.choices?.[0]?.message?.content;
      if (r.ok && text) return json(200, { provider: name, text });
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
