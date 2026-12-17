/**
 * Write real lean scripts for scraped fixtures and save them for reading.
 * Run: npx tsx scripts/sample_lean_scripts.ts [fixture-substring ...]
 * Output: data/eval/lean_<fixture>.txt
 */
import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { writeLeanScript, buildLeanProductData } from '../src/utils/leanScript';
import { mentionsCoding, codingSentenceCount, detectComputingKind } from '../src/utils/studentCodingGuide';
import { ungroundedReason } from '../src/utils/componentGuard';
import { evidenceBlock } from '../src/utils/leanScript';
import type { AIProvider } from '../src/utils/aiUtils';

const PROVIDER = (process.env.EVAL_PROVIDER || 'gemini') as AIProvider;
const filters = process.argv.slice(2).map((s) => s.toLowerCase());
const dir = path.resolve('fixtures');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('_raw.json') && (!filters.length || filters.some((x) => f.toLowerCase().includes(x))));
fs.mkdirSync(path.resolve('data/eval'), { recursive: true });

(async () => {
  for (const f of files) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const data = buildLeanProductData({
      title: j.productTitle, bullets: j.featureBullets, specs: j.specsList, description: j.productDescription,
      reviewsSummary: j.reviewsSummary, reviewSnippets: j.userReviewSnippets,
    });
    const t0 = Date.now();
    try {
      const res = await writeLeanScript(PROVIDER, data, 600);
      const body = res.sections.filter((s) => !/closing/i.test(s.section)).map((s) => s.text).join(' ');
      const ev = evidenceBlock(data);
      const leftovers = body.split(/(?<=[.!?])\s+/).map((s) => ungroundedReason(s, ev)).filter(Boolean);
      const report = `${data.spokenName} | ${res.wordCount} words | ${res.sections.map((s) => s.section).join(' > ')} | computer=${detectComputingKind(data.title) || 'no'} codingSentences=${codingSentenceCount(body)} mentionsCoding=${mentionsCoding(body)} ungroundedLeft=${leftovers.length} | ${((Date.now() - t0) / 1000).toFixed(0)}s`;
      console.log(report);
      const out = res.sections.map((s) => `[[${s.section}]]\n${s.text}`).join('\n\n');
      fs.writeFileSync(path.resolve('data/eval', `lean_${f.replace('_raw.json', '')}.txt`), `${report}\n\n${out}\n`);
    } catch (e) {
      console.log(`${f}: FAILED ${(e as Error).message}`);
    }
  }
})();
