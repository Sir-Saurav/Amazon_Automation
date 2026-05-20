/**
 * Preflight: verify GitHub Actions secrets are visible to the workflow.
 * Prints character counts only — never the secret values.
 */

const REQUIRED_AI = [
  { name: 'GROQ_API_KEY', env: 'GROQ_API_KEY' },
  { name: 'GEMINI_API_KEY', env: 'GEMINI_API_KEY', aliases: ['GEMINI_KEY', 'GOOGLE_AI_API_KEY'] },
];

const CLOUDFLARE = [
  { name: 'CLOUDFLARE_API_KEY', env: 'CLOUDFLARE_API_KEY', aliases: ['CLOUDAFRE_API_KEY', 'CLOUDAFLARE_API_KEY'] },
  { name: 'CLOUDFLARE_ACCOUNT_ID', env: 'CLOUDFLARE_ACCOUNT_ID' },
];

const REQUIRED_DRIVE = [
  { name: 'GOOGLE_SERVICE_ACCOUNT_JSON', env: 'GOOGLE_SERVICE_ACCOUNT_JSON' },
  { name: 'GOOGLE_DRIVE_FOLDER_ID', env: 'GOOGLE_DRIVE_FOLDER_ID' },
];

const OPTIONAL = [
  { name: 'DEEPSEEK_API_KEY', env: 'DEEPSEEK_API_KEY' },
  { name: 'SAMBANOVA_API_KEY', env: 'SAMBANOVA_API_KEY' },
  { name: 'SCRAPINGBEE_API_KEY', env: 'SCRAPINGBEE_API_KEY' },
  { name: 'PEXELS_API_KEY', env: 'PEXELS_API_KEY' },
];

function resolveValue(def) {
  let val = process.env[def.env] || '';
  if (val.trim()) return { value: val, source: def.name };
  for (const alias of def.aliases || []) {
    const alt = process.env[alias] || '';
    if (alt.trim()) return { value: alt, source: `${alias} (rename to ${def.name})` };
  }
  return { value: '', source: null };
}

let failed = false;

console.log('=== AI providers (Groq → Gemini → Cloudflare) ===\n');

for (const def of REQUIRED_AI) {
  const { value, source } = resolveValue(def);
  if (!value.trim()) {
    console.log(`::error::${def.name} — NOT SET (required for AI scripts/SEO)`);
    failed = true;
  } else {
    console.log(`✓ ${source}: ${value.length} characters`);
  }
}

const cfKey = resolveValue(CLOUDFLARE[0]);
const cfAcct = resolveValue(CLOUDFLARE[1]);
if (cfKey.value) {
  console.log(`✓ ${cfKey.source}: ${cfKey.value.length} characters`);
  if (!cfAcct.value) {
    console.log('::warning::CLOUDFLARE_ACCOUNT_ID missing — Cloudflare fallback disabled. Add from Cloudflare dashboard → Workers AI.');
  } else {
    console.log(`✓ ${cfAcct.source}: ${cfAcct.value.length} characters`);
  }
} else {
  console.log('○ CLOUDFLARE_API_KEY: not set (optional fallback #3)');
}

console.log('\n=== Google Drive output ===\n');
for (const def of REQUIRED_DRIVE) {
  const { value, source } = resolveValue(def);
  if (!value.trim()) {
    console.log(`::error::${def.name} — NOT SET`);
    failed = true;
  } else {
    console.log(`✓ ${source}: ${value.length} characters`);
  }
}

console.log('\n=== Optional (scraping / stock / extra AI) ===\n');
for (const def of OPTIONAL) {
  const val = process.env[def.env] || '';
  if (val.trim()) console.log(`✓ ${def.name}: ${val.length} characters`);
  else console.log(`○ ${def.name}: not set`);
}
console.log('○ Scraper: direct Amazon fetch may work without paid scraper keys');

if (failed) {
  console.log('\n--- How to fix ---');
  console.log('Settings → Secrets and variables → Actions → Repository secrets');
  console.log('Required: GROQ_API_KEY, GEMINI_API_KEY, GOOGLE_SERVICE_ACCOUNT_JSON, GOOGLE_DRIVE_FOLDER_ID');
  console.log('Cloudflare: CLOUDFLARE_API_KEY + CLOUDFLARE_ACCOUNT_ID');
  console.log('Guide: docs/GITHUB-SECRETS-SETUP.md');
  process.exit(1);
}

console.log('\nPreflight secrets OK.\n');
