/** Offline check of the Gadget Space copy engine on live-scraped fixtures (no AI: the fallback path). */
import fs from 'fs';
import path from 'path';
import { buildTechPack, extractSpecs, lineProblem, buildTechCorpus } from '../src/pinterest/gadget/techCopy';
import { techSeoTitle, techSeoDescription } from '../src/pinterest/gadget/techSeo';

let fails = 0;
const check = (ok: boolean, msg: string) => { if (!ok) { fails++; console.log(`  FAIL ${msg}`); } };

(async () => {
  const dir = path.resolve('fixtures');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('_raw.json'))) {
    const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const p = d.product || d;
    if (!p.productTitle) continue; // other fixture format
    const pack = await buildTechPack({ id: f, link: 'https://www.amazon.com/dp/B000000000?tag=x-20', product: p });
    console.log(`\n== ${f}\n type=${pack.productType} name="${pack.shortName}" palette=${pack.palette} boards=${pack.boards.join(',')}`);
    console.log(' specs:', extractSpecs(p).map((s) => `${s.label}=${s.value}`).join(' | '));
    console.log(' features:', pack.features.map((x) => `[${x.icon}${x.stat ? ` ${x.stat.value}${x.stat.unit}` : ''}] ${x.headline} — ${x.sub}`).join('\n           '));
    console.log(' hooks:', pack.hooks.join(' / '));
    console.log(' quote:', pack.reviewQuote || '-');
    const used: string[] = [];
    for (let v = 0; v < 3; v++) {
      const t = techSeoTitle(pack, v, pack.boards[v % pack.boards.length], used);
      used.push(t);
      console.log(` title ${v}: ${t}`);
      check(t.length >= 40 && t.length <= 100, `title length ${t.length}`);
    }
    const desc = techSeoDescription(pack, 0, used[0], pack.boards[0], pack.link);
    console.log(` desc: ${desc.replace(/\n/g, ' ⏎ ')}`);
    check(desc.length <= 800, 'description too long');
    check(new Set(used.map((x) => x.toLowerCase())).size === used.length, 'duplicate titles');
    check(pack.features.length >= 2, 'fewer than 2 feature cards');
  }
  // Gate sanity: invented numbers and components are refused.
  const corpus = buildTechCorpus({ productTitle: 'Kasa Smart Plug, Works with Alexa, 15 Amp', featureBullets: ['Scheduling: set timers'] });
  check(!!lineProblem('Delivers 65W fast charging', corpus), 'invented 65W not caught');
  check(!!lineProblem('Its OLED screen looks sharp', corpus), 'invented screen not caught');
  check(!!lineProblem('The best deal on Amazon', corpus), 'price talk not caught');
  check(!lineProblem('Works with Alexa out of the box', corpus), 'grounded line rejected');
  console.log(fails ? `\n${fails} check(s) failed` : '\nAll checks passed');
  process.exit(fails ? 1 : 0);
})();
