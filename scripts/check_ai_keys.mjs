// Tests every AI key in .env with one tiny request and prints what each provider says.
// Usage: node scripts/check_ai_keys.mjs
// max_tokens matches the app (4096): a tiny request can pass on a near-empty credit balance and hide a 402.
import fs from 'fs';
import path from 'path';

const envPath = path.resolve(process.cwd(), '.env');
const stat = fs.statSync(envPath);
console.log(`.env: ${envPath}\n      last saved ${stat.mtime.toLocaleString()}\n`);

const env = {};
for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}

const providers = [
  ['gemini', 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', env.GEMINI_API_KEY, env.GEMINI_MODEL || 'gemini-3-flash-preview'],
  ['openrouter', 'https://openrouter.ai/api/v1/chat/completions', env.OPENROUTER_API_KEY, env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct'],
  ['groq', 'https://api.groq.com/openai/v1/chat/completions', env.GROQ_API_KEY, env.GROQ_MODEL || 'qwen/qwen3.8-27b'],
  ['mistral', 'https://api.mistral.ai/v1/chat/completions', env.MISTRAL_API_KEY, env.MISTRAL_MODEL || 'mistral-small-latest'],
  ['cohere', 'https://api.cohere.com/compatibility/v1/chat/completions', env.COHERE_API_KEY, env.COHERE_MODEL || 'command-r-plus-08-2024'],
  ['cerebras', 'https://api.cerebras.ai/v1/chat/completions', env.CEREBRAS_API_KEY, env.CEREBRAS_MODEL || 'qwen-3.8-27b'],
  ['deepseek', 'https://api.deepseek.com/chat/completions', env.DEEPSEEK_API_KEY, 'deepseek-chat'],
  ['siliconflow', `${env.SILICONFLOW_BASE_URL || 'https://api.siliconflow.com/v1'}/chat/completions`, env.SILICONFLOW_API_KEY, env.SILICONFLOW_MODEL || 'deepseek-ai/DeepSeek-V3'],
  ['nvidia', 'https://integrate.api.nvidia.com/v1/chat/completions', env.NVIDIA_API_KEY, env.NVIDIA_MODEL || 'nvidia/nemotron-3.5-super-vl-120b-a12b'],
  ['sambanova', 'https://api.sambanova.ai/v1/chat/completions', env.SAMBANOVA_API_KEY, env.SAMBANOVA_MODEL || 'Meta-Llama-3.3-70B-Instruct'],
  ['cloudflare', `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/v1/chat/completions`, env.CLOUDFLARE_API_KEY, env.CLOUDFLARE_AI_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast'],
];

const results = await Promise.all(providers.map(async ([name, url, key, model]) => {
  const tail = key ? `…${key.slice(-4)}` : '(none)';
  if (!key) return `${name.padEnd(12)} ${tail.padEnd(8)} — no key`;
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Say OK' }], max_tokens: 4096 }),
      signal: AbortSignal.timeout(30000),
    });
    const body = await r.text();
    let msg = body;
    try { const j = JSON.parse(body); const e = Array.isArray(j) ? j[0]?.error : j.error; msg = e?.message || j.message || j.errors?.[0]?.message || ''; } catch {}
    return `${name.padEnd(12)} ${tail.padEnd(8)} ${r.ok ? '✅ WORKS' : `❌ ${r.status} ${String(msg).replace(/\s+/g, ' ').slice(0, 140)}`}`;
  } catch (e) {
    return `${name.padEnd(12)} ${tail.padEnd(8)} ❌ network: ${e.cause?.code || e.message}`;
  }
}));
console.log(results.join('\n'));
