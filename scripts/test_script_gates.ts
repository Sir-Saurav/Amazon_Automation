/**
 * PHASE 3 TEST: Claim Gates (scripts/test_script_gates.ts)
 *
 * Loads fixtures/bad_scripts/milwaukee_48-59-1806.txt — the real bad script that
 * shipped to a real channel — and asserts the gates flag EVERY error listed in
 * docs/SCRIPT_AND_AUDIO_OVERHAUL_PLAN.md section 1.2.
 *
 * The fake Fact Sheet contains ONLY facts literally present in the product
 * title ("Milwaukee 48-59-1806 M18 Six Pack Sequential Charger").
 */

import fs from 'fs';
import path from 'path';
import { runClaimGates, runWholeScriptGates, toWriterSentences } from '../src/utils/scriptEngine/claimGates';
import { buildDeterministicFactSheet, factLines } from '../src/utils/scriptEngine/factSheet';
import { extractQuantities } from '../src/utils/scriptEngine/quantities';
import { extractEntities } from '../src/utils/scriptEngine/entities';
import { buildSpokenNameV2 } from '../src/utils/scriptEngine/spokenName';
import type { FactSheet } from '../src/utils/scriptEngine/types';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✅ PASS: ${name}`);
  } else {
    failed++;
    console.error(`  ❌ FAIL: ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

// ── Build the minimal fake Fact Sheet (facts only from the title) ──
const TITLE = 'Milwaukee 48-59-1806 M18 Six Pack Sequential Charger';
const data = {
  title: TITLE,
  bullets: [
    'M18 SIX PACK sequential charger charges six M18 batteries',
    'Sequential charging design charges batteries one after another',
  ],
};
const det = buildDeterministicFactSheet(data as any);
const sheet: FactSheet = det.sheet;
sheet.facts.push({
  id: 'F90',
  kind: 'spec',
  text: 'Charges up to 6 M18 batteries sequentially',
  quote: 'M18 Six Pack Sequential Charger',
  numbers: extractQuantities('Charges up to 6 M18 batteries sequentially'),
  entities: extractEntities('Charges up to 6 M18 batteries sequentially').map((e) => e.raw),
  sourceField: 'title',
  verified: true,
});

console.log('================================================================');
console.log('🧪 CLAIM GATES TEST (Phase 3) — Milwaukee 48-59-1806 bad script');
console.log('================================================================\n');
console.log(`Fake fact sheet (${sheet.facts.length} facts):`);
console.log(factLines(sheet));
console.log('');

const scriptPath = path.resolve(process.cwd(), 'fixtures/bad_scripts/milwaukee_48-59-1806.txt');
const badScript = fs.readFileSync(scriptPath, 'utf8');
const spokenName = buildSpokenNameV2(TITLE, { seriesHint: 'M18', productNoun: 'six pack sequential charger' });

const sentences = toWriterSentences(badScript, 'claim', []);
const ctx = {
  spokenName: spokenName.full,
  spokenNameShort: spokenName.short,
  primaryKeyword: spokenName.keyword,
  profile: { product_type: 'power tool battery charger', never_mention: [], components_absent: [] },
  fullScriptSoFar: '',
};
const issues = runClaimGates(sentences, sheet, ctx);
const hard = issues.filter((i) => i.severity === 'hard');
const soft = issues.filter((i) => i.severity === 'soft');
const all = issues.map((i) => `${i.gate}|${i.sentence}|${i.detail}`);

console.log(`Gate report: ${issues.length} issues (${hard.length} hard, ${soft.length} soft)\n`);
for (const i of issues.slice(0, 60)) {
  console.log(`  [${i.severity.toUpperCase()}][${i.gate}] ${i.detail}`);
  if (i.sentence) console.log(`          ↳ "${i.sentence.slice(0, 90)}"`);
}
console.log('');

const hasGateIssue = (gate: string, needle: RegExp) =>
  issues.some((i) => i.gate === gate && needle.test(`${i.detail} ${i.sentence}`));

// ── Section 1.2 assertions ──
console.log('--- Every error from plan section 1.2 must be flagged ---');
check('G3 flags competitor brand DeWalt', hasGateIssue('G3', /DeWalt/i));
check('G3 flags competitor brand Makita', hasGateIssue('G3', /Makita/i));
check('G3 flags invented token "Macha" or "Macasis"', hasGateIssue('G3', /Macha|Macasis/i));
check('G3 flags misspelled brand "Milwaukey"', hasGateIssue('G3', /Milwaukey/i));
check('G3b flags invented model "DC038"', hasGateIssue('G3b', /DC038/i));
check('G3b flags garbled model "M1848591807"', hasGateIssue('G3b', /M1848591807/i));
check('G3b flags competitor token "BL1830"', hasGateIssue('G3b', /BL1830/i));
check('G5 flags unsupported superlative "the only"', hasGateIssue('G5', /the only/i));
check('G4 flags price talk "60 bucks"', hasGateIssue('G4', /60 bucks|bucks/i));
check('G7 flags conflicting weight 4.8 lb vs 4 lb', hasGateIssue('G7', /conflicting mass/i));
check('G1 flags ungrounded "6 hours" claim', hasGateIssue('G1', /6 hours|hour/i));
check('G1 flags ungrounded "just under an hour"', hasGateIssue('G1', /hour/i));
check('G1 flags derived "cuts your charging time by half"', hasGateIssue('G1', /half|cuts/i));
check('G2 flags unsupported "wireless"', hasGateIssue('G2', /wireless/i));
check('G2 flags unsupported "smart"', hasGateIssue('G2', /\bsmart\b/i));
check('G2 flags unsupported "battery health monitoring"', hasGateIssue('G2', /battery health monitoring/i));
check('G2b or G2 flags "lacks smart features" absence claim', issues.some((i) => (i.gate === 'G2b' || i.gate === 'G2') && /absence|never mentions/i.test(i.detail)));
check('G8 flags fake social proof "8.3 out of 10 from contractors"', hasGateIssue('G8', /out of 10|contractors/i));
check('G8 flags "buyers report" without a review fact', hasGateIssue('G8', /buyers report|social proof/i));
check('G9 flags duplicate "toolbox or truck" sentence', hasGateIssue('G9', /near-duplicate/i));
check('G9 flags repeated "worth the investment" question', hasGateIssue('G9', /question/i));
check('G6 flags invented mechanism "could overcharge"', hasGateIssue('G6', /overcharge|mechanism/i));
check('G5 flags competitor comparisons "compared to / than"', hasGateIssue('G5', /compar|than|lighter/i));

console.log('\n--- A clean, cited sentence must pass ---');
const clean = [
  {
    sentence: 'It charges up to 6 M18 batteries, one after another.',
    fact_ids: ['F90'],
    role: 'claim',
  },
  {
    sentence: 'The sequential design means each battery gets a full charge.',
    fact_ids: ['F90'],
    role: 'claim',
  },
];
const cleanIssues = runClaimGates(clean as any, sheet, ctx);
const cleanHard = cleanIssues.filter((i) => i.severity === 'hard');
check('clean cited sentences produce ZERO hard issues', cleanHard.length === 0, JSON.stringify(cleanHard));
console.log('  (soft issues on clean sentences: ' + cleanIssues.filter((i) => i.severity === 'soft').length + ')');

console.log('\n--- Unit sanity for extractQuantities ---');
const qcases: Array<[string, number, string]> = [
  ['17.7 inches', 17.7, 'length:in'],
  ['4.8 lb', 4.8, 'mass:lb'],
  ['3.5A', 3.5, 'current:amp'],
  ['120V', 120, 'voltage:volt'],
  ['65W', 65, 'power:watt'],
  ['12,000 mAh', 12000, 'capacity:mah'],
  ['2.4GHz', 2.4, 'frequency:ghz'],
  ['6 M18 batteries', 6, 'count:battery'],
  ['just under an hour', 1, 'time:hour'],
  ['two ports', 2, 'count:port'],
];
for (const [text, value, canon] of qcases) {
  const qs = extractQuantities(text);
  const ok = qs.some((q) => q.value === value && q.canonUnit === canon);
  check(`extractQuantities("${text}") → ${value} ${canon}`, ok, JSON.stringify(qs));
}

console.log('\n--- Whole-script gates on the bad script ---');
const whole = runWholeScriptGates(badScript, ctx);
check('OUT flags spoken name missing from first 25 words', whole.some((i) => i.gate === 'OUT' && /first 25 words/i.test(i.detail)));

console.log('\n================================================================');
if (failed === 0) {
  console.log(`🎉 ALL PASSED (${passed} checks)`);
} else {
  console.error(`💥 ${failed} FAILED / ${passed} passed`);
  process.exit(1);
}
console.log('================================================================');
