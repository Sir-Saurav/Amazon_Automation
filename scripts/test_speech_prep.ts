import { cleanScript } from '../src/utils/aiUtils';
import { prepSpeech, splitSpeechUnits, rateToEdgeString, combineRates, TTS_BASE_RATE } from '../src/utils/speechPrep';

const raw = `The 17.3-inch FHD panel is 1920x1080 with 16GB DDR5 and a 512GB SSD.

Now the part most videos skip. Battery life is the trade-off.

The verdict: buy if you need a big screen. Check the link in the description.`;

const cleaned = cleanScript(raw);
const prepared = prepSpeech(cleaned);
const units = splitSpeechUnits(prepared);

console.log('--- prepared ---');
console.log(JSON.stringify(prepared));
console.log('--- units ---');
for (const u of units) {
  console.log(`${u.kind.padEnd(7)} pause ${u.pauseAfterMs}ms  ${rateToEdgeString(u.rate)}  ${u.text}`);
}

const checks = [
  !prepared.includes('17.3'),
  prepared.includes('seventeen point three inch'),
  prepared.includes('nineteen twenty by ten eighty'),
  // Phase 9: "16GB" directly followed by a noun stays singular ("gigabyte DDR5")
  prepared.includes('sixteen gigabyte D D R five'),
  prepared.includes('D D R five'),
  prepared.includes('\n\n'),
  units.some((u) => u.kind === 'honest'),
  units.some((u) => u.kind === 'verdict' && u.pauseBeforeMs >= 520),
  units.some((u) => u.text.endsWith('?') ? u.pauseAfterMs >= 330 : true),
  // Phase 11.2: house rate is 1.05 ("+5%") — one constant rate for the whole video
  rateToEdgeString(combineRates(undefined, TTS_BASE_RATE)) === '+5%',
];

if (checks.includes(false)) {
  console.error('FAILED checks', checks);
  process.exit(1);
}
console.log('OK  house rate', rateToEdgeString(TTS_BASE_RATE), 'gadget-bits', rateToEdgeString(combineRates('+4%', TTS_BASE_RATE)));
