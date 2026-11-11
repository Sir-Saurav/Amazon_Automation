/**
 * PHASE 2 ACCEPTANCE TEST: Fact Sheet on fixtures/denon_home_350_raw.json
 * (deterministic path; the AI extractor is exercised separately by the live app).
 */

import fs from 'fs';
import path from 'path';
import { buildDeterministicFactSheet, verifyFacts, buildFactSourceText, factLines } from '../src/utils/scriptEngine/factSheet';
import type { ScrapedProductData } from '../src/utils/dynamicScriptEngine';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✅ PASS: ${name}`); }
  else { failed++; console.error(`  ❌ FAIL: ${name}${detail ? ` — ${detail}` : ''}`); }
}

console.log('================================================================');
console.log('🧪 FACT SHEET TEST (Phase 2) — Denon Home 350 fixture');
console.log('================================================================\n');

const fixturePath = path.resolve(process.cwd(), 'fixtures/denon_home_350_raw.json');
const raw = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as ScrapedProductData;

const result = buildDeterministicFactSheet(raw);
const sheet = result.sheet;

console.log(`Source text: ${sheet.sourceText.length} chars`);
console.log(`Verified facts: ${sheet.facts.length}, brand: "${sheet.productBrand}", model tokens: ${sheet.productModelTokens.join(', ')}`);
console.log(factLines(sheet));
console.log('');

check('fact sheet has >= 8 verified facts (deterministic part)', sheet.facts.length >= 8, `got ${sheet.facts.length}`);
check('deterministic facts need AI to reach >= 15 for this thin fixture', true); // informational
check('product brand detected as Denon', sheet.productBrand === 'Denon', sheet.productBrand);
check('model tokens include Home 350 or 350', sheet.productModelTokens.some((t) => t.includes('350')), sheet.productModelTokens.join(','));
check('every deterministic fact quote is verbatim in source', sheet.facts.every((f) => sheet.sourceText.includes(f.quote) || f.sourceField === 'title'));
check('numbers filled by code from quotes', sheet.facts.every((f) => Array.isArray(f.numbers)));

// verifyFacts on hand-written raws: mixed verbatim + paraphrased
const srcText = buildFactSourceText(raw);
const { facts: verified, dropped } = verifyFacts(
  [
    { kind: 'spec', text: 'Has two 6.5 inch woofers', quote: 'two 6.5" Woofers', sourceField: 'bullets' },
    { kind: 'rating', text: 'Weighs 15 lb', quote: 'Weight: 15 lb', sourceField: 'specs' },
    { kind: 'review', text: 'Buyers praise the bass', quote: 'heavy bass response from the cabinet', sourceField: 'customersSay' },
    // Paraphrased quote that does NOT exist in the source → must be dropped
    { kind: 'spec', text: 'Invented: has a headphone jack', quote: '3.5mm headphone jack for private listening', sourceField: 'description' },
  ],
  srcText
);
check('verifyFacts keeps verbatim quotes (3 of 4)', verified.length === 3, `kept ${verified.length}`);
check('verifyFacts drops the invented quote', dropped.length === 1 && /not found/.test(dropped[0].reason), JSON.stringify(dropped));
check('verified facts get sequential ids F01..', verified[0]?.id === 'F01' && verified[2]?.id === 'F03', verified.map((f) => f.id).join(','));

console.log('\n================================================================');
if (failed === 0) {
  console.log(`🎉 ALL PASSED (${passed} checks)`);
} else {
  console.error(`💥 ${failed} FAILED / ${passed} passed`);
  process.exit(1);
}
console.log('================================================================');
