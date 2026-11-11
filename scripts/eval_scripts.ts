/**
 * Eval harness (Phase 13.2): run every fixture in fixtures/*_raw.json through
 * the FULL engine (long mode) with the configured provider and write
 *   data/eval/<slug>.txt           — display script
 *   data/eval/<slug>.report.json   — gateReport + judge + facts stats
 * Prints a summary table and exits 1 if a "ready" script still carries hard
 * issues (a needs_review script never exits 1 on its own — it is the designed
 * human-review outcome; the report records it).
 *
 * Run: npm run eval:scripts   (needs API keys in .env; provider via EVAL_PROVIDER, default groq)
 */
import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
// The engine's AI calls go through the server's /api/generate-text route.
// In Node scripts this needs an absolute base URL (aiUtils.getApiBase reads CI_API_BASE).
process.env.CI_API_BASE = process.env.CI_API_BASE || `http://127.0.0.1:${process.env.PORT || 4000}`;
import { generateFullDynamicScript, type ScrapedProductData } from '../src/utils/dynamicScriptEngine';
import type { AIProvider } from '../src/utils/aiUtils';

const PROVIDER = (process.env.EVAL_PROVIDER || 'groq') as AIProvider;
const ROOT = process.cwd();
const FIXTURE_DIR = path.join(ROOT, 'fixtures');
const OUT_DIR = path.join(ROOT, 'data', 'eval');

function fixtureFiles(): string[] {
  if (!fs.existsSync(FIXTURE_DIR)) return [];
  const only = (process.env.EVAL_ONLY || '').trim().toLowerCase();
  return fs.readdirSync(FIXTURE_DIR)
    .filter((f) => f.endsWith('_raw.json'))
    .filter((f) => !only || f.toLowerCase().includes(only))
    .map((f) => path.join(FIXTURE_DIR, f));
}

function toScrapedProductData(raw: any): ScrapedProductData {
  // /api/scrape response shape → ScrapedProductData.
  return {
    title: raw.productTitle || raw.title || '',
    asin: raw.asin,
    bullets: Array.isArray(raw.featureBullets) ? raw.featureBullets : raw.bullets,
    specs: Array.isArray(raw.specsList) ? raw.specsList : raw.specs,
    description: raw.productDescription || raw.description,
    reviews: raw.visibleReviews || raw.reviews,
    customersSay: raw.customersSay || raw.reviewsSummary,
    price: raw.price,
    rating: raw.rating,
    reviewCount: raw.reviewCount,
  };
}

interface EvalRow {
  slug: string;
  status: string;
  facts: number;
  hardIssues: number;
  softIssues: number;
  judgeAvg: number | string;
  wordCount: number;
}

async function evalOne(file: string): Promise<EvalRow> {
  const slug = path.basename(file).replace(/_raw\.json$/, '');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const data = toScrapedProductData(raw);
  console.log(`\n───────── ${slug} (${PROVIDER}) ─────────`);
  const out = await generateFullDynamicScript(PROVIDER, data, 'long');
  const report = out.gateReport;
  const hard = (report.blockingIssues || []).length;

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, `${slug}.txt`), `${out.fullScript}\n`, 'utf8');
  fs.writeFileSync(
    path.join(OUT_DIR, `${slug}.report.json`),
    JSON.stringify({
      slug,
      provider: PROVIDER,
      status: out.status,
      spokenName: out.spokenName,
      wordCount: out.wordCount,
      facts: report.facts?.total ?? null,
      factsUsed: report.facts?.used ?? null,
      blockingIssues: report.blockingIssues,
      softIssues: report.softIssues,
      verifier: report.verifier,
      judge: report.judge,
    }, null, 2),
    'utf8',
  );

  const judgeAvg = report.judge?.average ?? 'n/a';
  const factsTotal = report.facts?.total ?? 0;
  const factsUsed = report.facts?.used ?? 0;
  console.log(`  status=${out.status} | words=${out.wordCount} | facts=${factsTotal} used=${factsUsed} | hard=${hard} | soft=${(report.softIssues || []).length} | judge=${judgeAvg}`);

  return {
    slug,
    status: out.status,
    facts: factsTotal,
    hardIssues: hard,
    softIssues: (report.softIssues || []).length,
    judgeAvg,
    wordCount: out.wordCount,
  };
}

async function main(): Promise<void> {
  const apiBase = process.env.CI_API_BASE as string;
  try {
    const ping = await fetch(`${apiBase}/api/ping`);
    if (!ping.ok) throw new Error(`status ${ping.status}`);
    console.log(`Server ready at ${apiBase}`);
  } catch (err: any) {
    console.error(`Dev server not reachable at ${apiBase} (${err?.message || err}).`);
    console.error('Start it first:  PORT=4310 npx tsx server.ts   then run with PORT=4310.');
    process.exit(1);
  }

  const files = fixtureFiles();
  console.log(`Eval harness: ${files.length} fixture(s), provider=${PROVIDER}`);
  if (files.length === 0) {
    console.error('No fixtures found. Collect them first: npx tsx scripts/collect_fixtures.ts');
    process.exit(1);
  }

  const rows: EvalRow[] = [];
  for (const f of files) {
    try {
      rows.push(await evalOne(f));
    } catch (err: any) {
      console.error(`FAILED: ${path.basename(f)}: ${err?.message || err}`);
      rows.push({
        slug: path.basename(f).replace(/_raw\.json$/, ''),
        status: 'error',
        facts: 0, hardIssues: 1, softIssues: 0, judgeAvg: 'n/a', wordCount: 0,
      });
    }
  }

  console.log('\n════════ SUMMARY ════════');
  console.log('slug                              status       words  facts  hard  soft  judge');
  for (const r of rows) {
    console.log(
      `${r.slug.padEnd(34)} ${r.status.padEnd(12)} ${String(r.wordCount).padStart(5)}  ${String(r.facts).padStart(5)}  ${String(r.hardIssues).padStart(4)}  ${String(r.softIssues).padStart(4)}  ${String(r.judgeAvg).padStart(5)}`
    );
  }

  // Exit 1 only when a READY script still contains hard issues (a broken gate
  // path). needs_review is the designed fail-closed outcome, not a harness error.
  const broken = rows.filter((r) => r.status === 'ready' && r.hardIssues > 0);
  const errored = rows.filter((r) => r.status === 'error');
  if (broken.length > 0 || errored.length > 0) {
    console.error(`\nEVAL FAILED: ${broken.length} ready-with-hard-issues, ${errored.length} errored`);
    process.exit(1);
  }
  console.log('\nEVAL DONE — no ready script carries hard issues.');
}

main().catch((err) => {
  console.error('eval_scripts crashed:', err);
  process.exit(1);
});
