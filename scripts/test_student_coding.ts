/** Tests for the students & coding guide (computers/monitors) and the caption delay setting. */
import { detectComputingKind, codingTier, studentCodingBlock, findNegativeCodingLines, mentionsCoding } from '../src/utils/studentCodingGuide';
import { parseLaptopSpecs } from '../src/utils/laptopSpecs';
import { CAPTION_DELAY_SEC } from '../src/utils/longformOverlays';

let fails = 0;
const check = (name: string, ok: boolean, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? `  (${info})` : ''}`); if (!ok) fails++; };

const kinds: Array<[string, string | null]> = [
  ['HP 15.6" Laptop, Intel Celeron N4500, 4GB RAM, 128GB eMMC, Windows 11', 'laptop'],
  ['ASUS TUF Gaming A15 Gaming Laptop, AMD Ryzen 7, NVIDIA GeForce RTX 4060, 16GB DDR5, 1TB SSD', 'laptop'],
  ['Laptop Stand for Desk, Adjustable Aluminum Riser', null],
  ['Acer Chromebook 314, MediaTek Kompanio 520, 4GB RAM, 64GB eMMC', 'laptop'],
  ['Beelink Mini PC, Intel N100, 16GB DDR4, 500GB SSD', 'desktop'],
  ['Apple Mac mini Desktop Computer with M4 chip, 16GB Unified Memory, 256GB SSD', 'desktop'],
  ['Sceptre 27-inch Gaming Monitor 165Hz QHD 2560x1440, Pivot, USB-C', 'monitor'],
  ['VIVO Dual Monitor Arm Desk Mount', null],
  ['Baby Monitor with Camera and Audio', null],
  ['Milwaukee 48-59-1806 M18 Six Pack Sequential Charger', null],
];
for (const [t, k] of kinds) check(`kind: ${t.slice(0, 50)}`, detectComputingKind(t) === k, `got ${detectComputingKind(t)}`);

const tier = (t: string) => codingTier(parseLaptopSpecs(t, []));
check('tier: 4GB Celeron = starter', tier(kinds[0][0]) === 'starter', tier(kinds[0][0]));
check('tier: RTX 4060 + 16GB = advanced', tier(kinds[1][0]) === 'advanced', tier(kinds[1][0]));
check('tier: Mac mini M4 = capable', tier(kinds[5][0]) === 'capable', tier(kinds[5][0]));
check('tier: 16GB N100 mini PC = capable', tier(kinds[4][0]) === 'capable', tier(kinds[4][0]));

const starter = studentCodingBlock(kinds[0][0]);
check('starter block names VS Code + Python', /VS Code/.test(starter) && /Python/.test(starter));
check('starter block forbids "cannot code"', /never say or hint that it cannot be used for coding/.test(starter));
check('advanced block mentions AI on the RTX GPU', /AI models on the RTX/.test(studentCodingBlock(kinds[1][0])));
check('mac block mentions Xcode', /Xcode/.test(studentCodingBlock(kinds[5][0])));
check('chromebook block keeps to browser tools', /browser coding tools/.test(studentCodingBlock(kinds[3][0])));
const mon = studentCodingBlock(kinds[6][0]);
check('monitor block is a short optional moment', /max 2 sentences/.test(mon));
check('no block for charger', studentCodingBlock(kinds[9][0]) === '');

const neg = [
  "It's not built for programming or heavy coding work.",
  "Skip it if you're a developer who compiles big projects.",
  "With 4GB of RAM, it struggles with coding tools.",
];
const pos = [
  "It's not just for coding, it handles movie nights too.",
  "A first-year student can write Python in VS Code without the fans spinning up.",
  "Your code editor won't slow you down with 16GB of RAM.",
  "Skip it if you're a gamer who wants new releases at high settings.",
];
for (const s of neg) check(`negative flagged: ${s.slice(0, 45)}`, findNegativeCodingLines(s).length === 1);
for (const s of pos) check(`positive kept: ${s.slice(0, 45)}`, findNegativeCodingLines(s).length === 0);
check('mentionsCoding detects VS Code', mentionsCoding('write scripts in VS Code'));

check('caption delay default 0.4 s', CAPTION_DELAY_SEC === 0.4 || !!process.env.CAPTION_DELAY_SEC, String(CAPTION_DELAY_SEC));

console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
