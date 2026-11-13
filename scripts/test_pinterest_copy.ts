/**
 * Unit checks for the Pinterest copy gates (no network): casing repair, fact gates, price ban,
 * dangling-phrase clipping, honest alt text. Run: npx tsx scripts/test_pinterest_copy.ts
 */
import fs from 'fs';
import { buildPinPack, groundingIssue, buildCorpus } from '../src/pinterest/copyEngine';

const product = JSON.parse(fs.readFileSync('fixtures/fashion/cardigan_lillusory_raw.json', 'utf8'));
let failures = 0;
const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  → ${detail}`}`); if (!ok) failures++; };

const reply = JSON.stringify({
  short_name: 'lightweight open front cardigan',
  hooks: ['pov: the cardigan you will grab every morning', 'soft enough for christmas morning', 'would you wear this to work?'],
  details: [
    { headline: 'buttery soft knit', sub: 'a 65% polyester, 30% rayon, 5% spandex blend', fact_ids: ['F1'] },
    { headline: 'pockets that work', sub: 'roomy pockets for your phone', fact_ids: ['F2'] },
    { headline: 'pure silk', sub: 'made of real silk', fact_ids: ['F3'] },
  ],
  styling: [{ occasion: 'office', line: 'pair it with a sleek clutch and a tailored blazer for a night' }],
  end_line: 'save it for later',
  pins: [{ title: 'lightweight cardigan outfit for amazon fashion finds', description: 'this cardigan is soft and easy to wear. it has roomy pockets. only $19 today!', alt_text: 'woman on a beach', keywords: ['cardigan outfit'] }],
  boards: ['cozy', 'not_a_board'], palette: 'mocha', hashtags: ['#cardigan'],
});

(async () => {
  const p = await buildPinPack({ id: 't', link: 'x', product, aiCall: async () => reply });
  check('short name title-cased', p.shortName === 'Lightweight Open Front Cardigan', p.shortName);
  check('POV + sentence case', p.hooks[0].startsWith('POV: the cardigan'), p.hooks[0]);
  check('proper noun capitalised', p.hooks[1].includes('Christmas'), p.hooks[1]);
  check('silk claim dropped', !p.details.some((d) => /silk/i.test(d.headline + d.sub)), JSON.stringify(p.details));
  check('fabric numbers kept (in listing)', p.details.some((d) => d.sub.includes('65%')), JSON.stringify(p.details));
  check('dangling "for a" removed', !/\b(for|a)$/i.test(p.styling[0].line), p.styling[0].line);
  check('price sentence dropped', !/\$19/.test(p.pins[0].description), p.pins[0].description);
  check('title cased', p.pins[0].title.startsWith('Lightweight Cardigan Outfit for Amazon'), p.pins[0].title);
  check('alt text not invented', !/beach/i.test(p.pins[0].altText), p.pins[0].altText);
  check('disclosure present', p.pins.every((x) => x.description.includes('As an Amazon Associate')), '');
  check('invalid board ignored', !p.boards.includes('not_a_board') && p.boards.includes('cozy'), p.boards.join(','));
  check('4 pin variants', p.pins.length === 4, String(p.pins.length));
  const corpus = buildCorpus(product);
  check('gate: "3 ways" allowed', groundingIssue('Style it 3 ways', corpus) === null, String(groundingIssue('Style it 3 ways', corpus)));
  check('gate: waterproof rejected', !!groundingIssue('Waterproof and warm', corpus), '');
  const fb = await buildPinPack({ id: 't2', link: 'x', product });
  check('fallback pack builds', fb.source === 'fallback' && fb.details.length >= 3 && fb.pins.length === 4, JSON.stringify(fb.details));
  check('fallback subs not cut mid-word', fb.details.every((d) => !/\b(a|the|for|and)$/i.test(d.sub)), JSON.stringify(fb.details.map((d) => d.sub)));
  console.log(failures ? `\n${failures} failure(s)` : '\nAll Pinterest copy checks passed.');
  process.exit(failures ? 1 : 0);
})();
