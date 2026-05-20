/**
 * Preflight: verify GitHub Actions secrets are visible to the workflow.
 * Prints character counts only — never the secret values.
 */

const REQUIRED = [
  { name: 'GEMINI_API_KEY', env: 'GEMINI_API_KEY', aliases: ['GEMINI_KEY', 'GOOGLE_AI_API_KEY'] },
  { name: 'GOOGLE_SERVICE_ACCOUNT_JSON', env: 'GOOGLE_SERVICE_ACCOUNT_JSON', aliases: [] },
  { name: 'GOOGLE_DRIVE_FOLDER_ID', env: 'GOOGLE_DRIVE_FOLDER_ID', aliases: [] },
];

const RECOMMENDED = [
  { name: 'GROQ_API_KEY', env: 'GROQ_API_KEY' },
  { name: 'DEEPSEEK_API_KEY', env: 'DEEPSEEK_API_KEY' },
  { name: 'SAMBANOVA_API_KEY', env: 'SAMBANOVA_API_KEY' },
  { name: 'CEREBRAS_API_KEY', env: 'CEREBRAS_API_KEY' },
  { name: 'SCRAPFLY_API_KEY', env: 'SCRAPFLY_API_KEY' },
  { name: 'CRAWBASE_API_KEY', env: 'CRAWBASE_API_KEY' },
  { name: 'PEXELS_API_KEY', env: 'PEXELS_API_KEY' },
];

function resolveValue(def) {
  let val = process.env[def.env] || '';
  if (val.trim()) return { value: val, source: def.name };
  for (const alias of def.aliases || []) {
    const alt = process.env[alias] || '';
    if (alt.trim()) return { value: alt, source: `${alias} (alias — rename to ${def.name})` };
  }
  return { value: '', source: null };
}

let failed = false;

console.log('=== Required secrets ===\n');

for (const def of REQUIRED) {
  const { value, source } = resolveValue(def);
  if (!value.trim()) {
    console.log(`::error::${def.name} — NOT SET or empty`);
    failed = true;
  } else {
    console.log(`✓ ${source}: ${value.length} characters`);
  }
}

console.log('\n=== Scraper (at least one required) ===\n');
const bee = process.env.SCRAPINGBEE_API_KEY?.trim();
const fly = process.env.SCRAPFLY_API_KEY?.trim();
const crawl = process.env.CRAWBASE_API_KEY?.trim();
if (bee) console.log(`✓ SCRAPINGBEE_API_KEY: ${bee.length} characters`);
if (fly) console.log(`✓ SCRAPFLY_API_KEY: ${fly.length} characters`);
if (crawl) console.log(`✓ CRAWBASE_API_KEY: ${crawl.length} characters`);
if (!bee && !fly && !crawl) {
  console.log('::error::No scraper API key. Add SCRAPINGBEE_API_KEY (or SCRAPFLY_API_KEY / CRAWBASE_API_KEY).');
  failed = true;
}

console.log('\n=== Recommended (AI fallbacks / stock video) ===\n');

for (const def of RECOMMENDED) {
  const val = process.env[def.env] || '';
  if (val.trim()) {
    console.log(`✓ ${def.name}: ${val.length} characters`);
  } else {
    console.log(`○ ${def.name}: not set (optional)`);
  }
}

if (failed) {
  console.log('\n--- How to fix ---');
  console.log('1. Open your repo on GitHub (the SAME repo that runs this workflow).');
  console.log('2. Settings → Secrets and variables → Actions');
  console.log('3. Click "Repository secrets" tab (NOT Environment, NOT Dependabot).');
  console.log('4. Add secret with Name EXACTLY: GEMINI_API_KEY (copy-paste, case-sensitive).');
  console.log('5. Value = your key from local .env (no quotes, no spaces before/after).');
  console.log('6. Re-run the workflow.');
  console.log('\nFull guide: docs/GITHUB-SECRETS-SETUP.md');
  process.exit(1);
}

console.log('\nAll required secrets OK.\n');
