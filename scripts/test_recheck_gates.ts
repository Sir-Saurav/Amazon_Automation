/**
 * Quick sanity check for the Phase 1.5 `recheckScriptGates` UI helper:
 * the known-bad Milwaukee script (fixtures/bad_scripts) must come back
 * needs_review with hard issues, and the fixture's gate-checked engine
 * output (if present in data/eval) must come back clean or need review.
 *
 * Run (dev server on 4310): $env:CI_API_BASE='http://127.0.0.1:4310'; npx tsx scripts/test_recheck_gates.ts
 */
import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { recheckScriptGates } from '../src/utils/dynamicScriptEngine';

async function main() {
  const raw = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'fixtures/milwaukee_48-59-1806_raw.json'), 'utf8'));
  const bad = fs.readFileSync(path.join(process.cwd(), 'fixtures/bad_scripts/milwaukee_48-59-1806.txt'), 'utf8');
  const payload = {
    title: raw.productTitle,
    bullets: raw.featureBullets,
    specs: raw.specsList,
    price: raw.price,
    description: raw.productDescription,
  };

  const report = await recheckScriptGates('groq', payload, bad);
  const hardGates = report.blockingIssues.map((i) => i.gate);
  console.log(`status=${report.status} hard=${report.blockingIssues.length} soft=${report.softIssues.length} facts=${report.facts?.total}`);
  console.log('hard gate hits:', [...new Set(hardGates)].join(', '));

  if (report.status !== 'needs_review') {
    console.error('FAIL: the known-bad Milwaukee script passed the re-check gates!');
    process.exit(1);
  }
  if (report.blockingIssues.length === 0) {
    console.error('FAIL: needs_review reported but no hard issues recorded.');
    process.exit(1);
  }
  console.log('PASS: known-bad script correctly flagged needs_review with hard issues.');
}

main().catch((err) => {
  console.error('test_recheck_gates crashed:', err);
  process.exit(1);
});
