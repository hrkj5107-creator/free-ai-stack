import fs from 'node:fs';
const env = { ...process.env };
if (fs.existsSync('.env')) {
  for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && env[m[1]] === undefined) env[m[1]] = m[2];
  }
}
const rows = [
  ['GEMINI_API_KEY', 'Google AI Studio free key'],
  ['MEGASEEK_API_KEY', 'MegaSeek free key (100M tokens/day, resets 00:00 UTC)'],
  ['GROQ_API_KEY', 'Groq free key (fallback)'],
  ['ZHIPU_API_KEY', 'Zhipu GLM Flash free models'],
  ['SILICONFLOW_API_KEY', 'SiliconFlow 0-CNY models'],
  ['OPENROUTER_API_KEY', 'OpenRouter :free models (50/day)'],
  ['NVIDIA_API_KEY', 'NVIDIA NIM free tier'],
  ['TOKENHUB_API_KEY', 'Tencent TokenHub free tokens (claim by 2026-12-31)'],
  ['SUPABASE_URL', 'Supabase free project URL'],
  ['SUPABASE_ANON_KEY', 'Supabase anon key (never service_role in frontend)']
];
for (const [k, label] of rows) console.log(`${env[k] ? 'OK  ' : 'MISS'} ${k} — ${label}`);
console.log(env.GEMINI_API_KEY || env.MEGASEEK_API_KEY || env.GROQ_API_KEY
  ? '\nReady: npm start, then POST /chat {"prompt":"你好"}'
  : '\nNext: create ONE free key (Gemini first), put it in .env, rerun npm run check.');
