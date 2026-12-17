/** 2026-12-11: product-type correctness, component guard, coding balance and writer prompt checks. */
import { productKind, playbookBlock } from '../src/utils/categoryPlaybook';
import { detectComputingKind, studentCodingBlock, trimCodingSentences } from '../src/utils/studentCodingGuide';
import { buildPersonaAnchors } from '../src/utils/audienceSpecificity';
import { ungroundedReason, dropUngroundedComponentSentences } from '../src/utils/componentGuard';
import { finalizeLeanSections, buildLeanProductData, evidenceBlock, speakableText } from '../src/utils/leanScript';

let fails = 0;
const check = (name: string, ok: boolean, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? `  (${info})` : ''}`); if (!ok) fails++; };

const KB = 'Laptop Keyboard, Wireless Rechargeable Bluetooth Keyboard for Laptop, Tablet, TV, Ultra-Slim, Multi-Device';
const KB_BULLETS = ['Connects to 3 devices via Bluetooth and switch with one key', 'Rechargeable battery lasts up to 90 days on one charge, USB-C charging', 'Low-profile quiet scissor keys', 'Works with Windows, macOS, iPadOS and Android'];
const LAPTOP = 'Dell Inspiron 15 Laptop, Intel Core i5-1334U, 16GB RAM, 512GB SSD, 15.6" FHD 120Hz Display, Windows 11';
const AMP = 'Fosi Audio BT20A Pro 300W x2 Bluetooth 5.0 Stereo Amplifier, Class D Mini Hi-Fi Amp';
const MOUSE_FOR_LAPTOP = 'Wireless Mouse for Laptop, 2.4G Silent Cordless Mouse with USB Receiver';

// 1. Product type
check('keyboard titled "Laptop Keyboard" is not a computer', detectComputingKind(KB) === null, String(detectComputingKind(KB)));
check('mouse "for Laptop" is not a computer', detectComputingKind(MOUSE_FOR_LAPTOP) === null);
check('laptop is a laptop', detectComputingKind(LAPTOP) === 'laptop');
check('keyboard noun', productKind(KB).play.noun === 'keyboard', productKind(KB).play.noun);
check('mouse noun', productKind(MOUSE_FOR_LAPTOP).play.noun === 'mouse', productKind(MOUSE_FOR_LAPTOP).play.noun);
check('amplifier noun', productKind(AMP).play.noun === 'amplifier', productKind(AMP).play.noun);
check('no coding block for keyboard', studentCodingBlock(KB, KB_BULLETS) === '');
check('keyboard personas never laptop/TV ones', !buildPersonaAnchors(KB, KB_BULLETS).some(a => /RAM|Hz|4K|GPU|spreadsheet-heavy/.test(a)), buildPersonaAnchors(KB, KB_BULLETS).join(' | '));
check('keyboard playbook talks typing + connection', /typing|connection/i.test(playbookBlock(KB)));
check('laptop coding block is short-moment wording', /ONE short moment/.test(studentCodingBlock(LAPTOP)) && studentCodingBlock(LAPTOP).length < 1100, String(studentCodingBlock(LAPTOP).length));

// 2. Component guard
const kbEvidence = evidenceBlock(buildLeanProductData({ title: KB, bullets: KB_BULLETS }));
const bad = [
  'With 16GB of RAM, it keeps up with everything you throw at it.',
  'Set it up in the app in under a minute.',
  'Its processor makes every keystroke instant.',
  'It charges fast at 65W.',
  'The battery lasts up to 120 days.',
  'Noise cancelling keeps your calls clear.',
];
const good = [
  'It pairs with 3 devices over Bluetooth, and one key switches between them.',
  'One charge lasts up to 90 days, so you will forget where the cable is.',
  'It charges over USB-C, the same cable as your phone.',
  'Picture a 3-hour study session without a single cramp.',
  'The keys are low-profile and quiet, so late-night typing will not wake anyone.',
];
for (const s of bad) check(`guard drops: ${s.slice(0, 50)}`, ungroundedReason(s, kbEvidence) !== null);
for (const s of good) check(`guard keeps: ${s.slice(0, 50)}`, ungroundedReason(s, kbEvidence) === null, ungroundedReason(s, kbEvidence) || '');
const lapEvidence = evidenceBlock(buildLeanProductData({ title: LAPTOP }));
check('laptop RAM sentence kept', ungroundedReason('16GB of RAM keeps 30 tabs open without a stutter.', lapEvidence) === null);
check('laptop 120Hz kept', ungroundedReason('The 15.6-inch screen runs at 120Hz, so scrolling looks smooth.', lapEvidence) === null, ungroundedReason('The 15.6-inch screen runs at 120Hz, so scrolling looks smooth.', lapEvidence) || '');
check('laptop invented 32GB dropped', ungroundedReason('And 32GB of RAM means no slowdowns.', lapEvidence) !== null);
check('2-in-1 is not an inch claim', ungroundedReason('A 2-in-1 design lets you fold it.', lapEvidence) === null);
const closingKept = dropUngroundedComponentSentences([{ section: 'Closing', text: 'The link below is an affiliate link. Tap the link for the app.' }], kbEvidence);
check('closing never touched', closingKept[0].text.includes('the app'));

// 3. Coding balance
const codingHeavy = [
  { section: 'Who It\'s For', text: 'A first-year computer-science student writes Python in VS Code on it. A commuter needs 10 hours of battery.' },
  { section: 'Key Features', text: 'It runs PyCharm well. Coding in Java is easy too. Developers will like it. The screen is bright. It is not made for heavy programming.' },
  { section: 'Closing', text: 'The link below is an affiliate link, so I may earn a small commission at no extra cost to you.' },
];
const trimmed = trimCodingSentences(codingHeavy, 3);
const allText = trimmed.map(s => s.text).join(' ');
check('coding capped at 3 sentences', (allText.match(/Python|PyCharm|Java|Developers|programming/g) || []).length <= 3, allText);
check('negative coding line removed', !/not made for heavy programming/.test(allText));
check('non-coding sentences kept', /screen is bright/.test(allText) && /commuter/.test(allText));

// 4. Finalize on a keyboard script drops laptop talk
const kbData = buildLeanProductData({ title: KB, bullets: KB_BULLETS });
const fin = finalizeLeanSections([
  { section: 'Key Features', text: 'It pairs with 3 devices over Bluetooth. With 8GB of RAM it never lags. One charge lasts up to 90 days.' },
  { section: 'Closing', text: 'The link below is an affiliate link, so I may earn a small commission at no extra cost to you.' },
], kbData);
check('finalize removes RAM from keyboard script', !/RAM/.test(fin[0].text) && /90 days/.test(fin[0].text), fin[0].text);

// 4b. Invented statistics and dimension lists
check('invented "48% of people" stat flagged', !!ungroundedReason('48% of people cannot get through a day without a charge.', 'charger 18 volts'));
check('"100% of the time" scene allowed', !ungroundedReason('It works 100% of the time you need it.', 'charger 18 volts'));
const dimOut = dropUngroundedComponentSentences([{ section: 'Key Features', text: 'It measures 7.87 x 7.09 x 1.57 inches. It fits on a shelf.' }], 'amp 7.87 x 7.09 x 1.57 inches');
check('dimension list sentence dropped', dimOut[0].text === 'It fits on a shelf.', dimOut[0].text);
check('1920 by 1080 resolution kept', dropUngroundedComponentSentences([{ section: 'K', text: 'It shows 1920 by 1080 pixels.' }], '1920 x 1080')[0].text.length > 0);

// 5. Speakable text + spoken names
{
  check('slash codec list shortened', speakableText('supports LDAC/aptX Lossless/aptX HD/AAC codecs') === 'supports LDAC, aptX Lossless and more codecs', speakableText('supports LDAC/aptX Lossless/aptX HD/AAC codecs'));
  check('≤ ≥ spoken', speakableText('≤0.003% and ≥112dB') === 'as low as 0.003% and over 112dB');
  check('fraction untouched', speakableText('1/2 inch') === '1/2 inch');
  const names: Array<[string, string]> = [
    ['Milwaukee 48-59-1806 M18 Six Pack Sequential Charger', 'the Milwaukee M18 charger'],
    ['Kasa Smart Plug by TP-Link, Smart Home Wi-Fi Outlet', 'the Kasa smart plug'],
    ['Laptop Keyboard, Wireless Rechargeable Bluetooth Keyboard for Laptop', 'this keyboard'],
    ['Edifier R1280T Powered Bookshelf Speakers - 2.0', 'the Edifier R1280T'],
    ['ASUS Vivobook Go 15 Laptop, 15.6” FHD', 'the ASUS Vivobook Go 15'],
    ['Dell 27 Monitor - SE2726H - 27-inch FHD', 'the Dell 27 monitor'],
  ];
  for (const [t, want] of names) check(`spoken name: ${want}`, buildLeanProductData({ title: t }).spokenName === want, buildLeanProductData({ title: t }).spokenName);
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
}
