/**
 * Speech Prep v2 test suite (Phase 9.3).
 * Run: npx tsx scripts/test_speech_prep_v2.ts
 * Prints PASS/FAIL lines and ends with "ALL PASSED" or exits with code 1.
 */

import {
  prepSpeech,
  buildSpeechChunks,
  splitSpeechUnits,
  combineRates,
  rateToEdgeString,
  TTS_BASE_RATE,
  SECTION_RATE,
} from '../src/utils/speechPrep';
import {
  collectProperNouns,
  buildPronunciationPrompt,
  validateRespelling,
  mergePronunciation,
} from '../src/utils/scriptEngine/pronunciation';

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, got?: unknown): void {
  if (cond) {
    passed += 1;
    console.log(`PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}${got !== undefined ? `  got: ${JSON.stringify(got)}` : ''}`);
  }
}

function eq(name: string, got: string, want: string): void {
  if (got === want) {
    passed += 1;
    console.log(`PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}\n  want: ${JSON.stringify(want)}\n  got:  ${JSON.stringify(got)}`);
  }
}

// ---------------------------------------------------------------------------
// Exact conversions
// ---------------------------------------------------------------------------

const exactCases: Array<[string, string]> = [
  ['3.5A', 'three point five amps'],
  ['It weighs 4.8 lb.', 'It weighs four point eight pounds.'],
  ['a 17.7-inch screen', 'a seventeen point seven inch screen'],
  ['17.7 inches wide', 'seventeen point seven inches wide'],
  ['120V AC', 'one hundred twenty volts A C'],
  ['65W USB-C PD', 'sixty five watt U S B C P D'],
  ['12,000mAh', 'twelve thousand milliamp hours'],
  ['2.4GHz', 'two point four gigahertz'],
  ['Milwaukee 48-59-1806', 'Milwaukee forty eight, fifty nine, eighteen oh six'],
  ['M18', 'M eighteen'],
  ['R1280T', 'R twelve eighty T'],
  ['WH-1000XM5', 'W H one thousand X M five'],
  ['10-20 minutes', 'ten to twenty minutes'],
  ['1/2 inch', 'one half inch'],
  ['rated 4.6 out of 5', 'rated four point six out of five'],
  ['2x faster', 'two times faster'],
  ['a 0.75-inch tweeter', 'a zero point seven five inch tweeter'],
  ['It weighs 13.9 lbs.', 'It weighs thirteen point nine pounds.'],
  ['a 5-star rating', 'a five star rating'],
  ['It runs for 1 hour.', 'It runs for one hour.'],
  ['Charge it for 30 minutes.', 'Charge it for thirty minutes.'],
  ['It has 3 ports.', 'It has three ports.'],
  ['It runs on 12 volts.', 'It runs on twelve volts.'],
  ['It outputs 100 watts.', 'It outputs one hundred watts.'],
  ['It costs $60 today.', 'It costs sixty dollars today.'],
  ['a 65 inch TV', 'a sixty five inch TV'],
  ['a 6-ft cable', 'a six foot cable'],
  ['the cable is 6 ft long', 'the cable is six feet long'],
  ['25 dB', 'twenty five decibels'],
  ['spins at 3000 rpm', 'spins at three thousand R P M'],
  ['fills 1.5 L', 'fills one point five liters'],
  ['up to 45 ft-lbs of torque', 'up to forty five foot pounds of torque'],
  ['holds 500 GB', 'holds five hundred gigabytes'],
  ['it is a 2-in-1', 'it is a two in one'],
  ['1920x1080 panel', 'nineteen twenty by ten eighty panel'],
  ['1080p video', 'ten eighty p video'],
  ['released in 2026', 'released in twenty twenty six'],
  ['the 3rd generation', 'the third generation'],
  ['It charges at 65W.', 'It charges at sixty five watts.'],
  ['It draws 65 W.', 'It draws sixty five watts.'],
  ['a 1 lb package', 'a one pound package'],
  ['up to 5GHz', 'up to five gigahertz'],
  ['10 x 5 x 3 in', 'ten by five by three inches'],
  ['It weighs 7.94 g.', 'It weighs seven point nine four grams.'],
  ['It has a USB-C port.', 'It has a U S B C port.'],
  ['It supports PD charging.', 'It supports P D charging.'],
  ['The ANC mode works.', 'The A N C mode works.'],
  ['The Edifier R1280T sounds warm.', 'The Ed ih fire R twelve eighty T sounds warm.'],
  ['a 4.50 price', 'a four point five price'],
];

const allOutputs: string[] = [];
for (const [input, want] of exactCases) {
  const got = prepSpeech(input);
  allOutputs.push(got);
  eq(input, got, want);
}

// Contains-style cases
{
  const got = prepSpeech('It shows 4K video.');
  allOutputs.push(got);
  check('4K → four K', got.includes('four K') && !got.includes('4K'), got);

  const am = prepSpeech('at 2 a.m.');
  allOutputs.push(am);
  check('2 a.m. → two a m, no digits', am.includes('two a m') && !/\d/.test(am), am);

  const pack = prepSpeech('a 12,000 mAh pack');
  allOutputs.push(pack);
  check('12,000 mAh pack', pack.includes('twelve thousand milliamp hours') && !/\d/.test(pack), pack);
}

// Global quality gates on every output
{
  const digitFree = allOutputs.every((o) => !/\d/.test(o));
  check('no digits in any output', digitFree,
    allOutputs.filter((o) => /\d/.test(o)));

  const noDoubleSpaces = allOutputs.every((o) => !/  /.test(o));
  check('no double spaces in any output', noDoubleSpaces);

  const noDotBetweenWords = allOutputs.every((o) => !/[A-Za-z]\.[A-Za-z]/.test(o));
  check('no "." between two words in any output', noDotBetweenWords,
    allOutputs.filter((o) => /[A-Za-z]\.[A-Za-z]/.test(o)));

  const noSymbols = allOutputs.every((o) => !/[$%°]/.test(o));
  check('no $ % ° symbols in any output', noSymbols);
}

// ---------------------------------------------------------------------------
// Idempotency
// ---------------------------------------------------------------------------

{
  const sample = [
    'The Edifier R1280T delivers 42 W of RMS power through a 0.75-inch tweeter.',
    'It weighs 4.8 lb and measures 10 x 5 x 3 in. Charging a pack takes 2 hours at 3.5A. The Milwaukee 48-59-1806 handles M18 packs in 10-20 minutes. It costs $60.',
    'Now the part most videos skip. The verdict: buy if you want warm sound. Check the link in the description.',
  ].join('\n\n');
  const once = prepSpeech(sample);
  const twice = prepSpeech(once);
  check('idempotent: prep(prep(x)) === prep(x)', once === twice);
  check('idempotent sample digit-free', !/\d/.test(once), once);
  allOutputs.push(once);
}

// ---------------------------------------------------------------------------
// One house rate (Phase 11.2)
// ---------------------------------------------------------------------------

{
  check('TTS_BASE_RATE is 1.05', TTS_BASE_RATE === 1.05);
  check('SECTION_RATE collapsed to house rate',
    SECTION_RATE.hook === TTS_BASE_RATE &&
    SECTION_RATE.body === TTS_BASE_RATE &&
    SECTION_RATE.honest === TTS_BASE_RATE &&
    SECTION_RATE.verdict === TTS_BASE_RATE);

  const text = 'First sentence here.\n\nMiddle body sentence.\n\nNow the part most videos skip.\n\nThe verdict: buy if you need it.';
  const units = splitSpeechUnits(text);
  const rates = new Set(units.map((u) => rateToEdgeString(u.rate)));
  check('splitSpeechUnits: single constant rate', rates.size === 1 && units[0].rate === TTS_BASE_RATE,
    [...rates]);
  const persona = splitSpeechUnits(text, '+4%');
  const personaRates = new Set(persona.map((u) => rateToEdgeString(u.rate)));
  check('splitSpeechUnits: persona rate applied without jitter',
    personaRates.size === 1 &&
    persona[0].rate === combineRates('+4%') &&
    Math.abs(persona[0].rate - TTS_BASE_RATE * 1.04) < 1e-9,
    [...personaRates]);
}

// ---------------------------------------------------------------------------
// buildSpeechChunks (Phase 11 support)
// ---------------------------------------------------------------------------

{
  const script = [
    'This is the hook line for the video.',
    'Body one with details. Body two with more details.',
    'Now the part most videos skip. This is the honest limit.',
    'The verdict: buy if you need it. Check the link in the description.',
  ].join('\n\n');
  const chunks = buildSpeechChunks(script);
  check('chunks: one per paragraph', chunks.length === 4, chunks.map((c) => c.text));
  check('chunks: kinds hook/body/honest/verdict',
    chunks[0].kind === 'hook' && chunks[1].kind === 'body' &&
    chunks[2].kind === 'honest' && chunks[3].kind === 'verdict',
    chunks.map((c) => c.kind));
  check('chunks: lead-in pause on first chunk', chunks[0].pauseBeforeMs === 250);
  check('chunks: verdict lead pause', chunks[3].pauseBeforeMs === 520);
  check('chunks: 380ms pause after paragraphs',
    chunks.every((c) => c.pauseAfterMs === 380), chunks.map((c) => c.pauseAfterMs));
  const rates = new Set(chunks.map((c) => c.rate));
  check('chunks: one rate for the whole video',
    rates.size === 1 && chunks[0].rate === TTS_BASE_RATE, [...rates]);
  const personaChunks = buildSpeechChunks(script, '-2%');
  check('chunks: persona rate respected',
    personaChunks.length === 4 &&
    personaChunks.every((c) => Math.abs(c.rate - combineRates('-2%')) < 1e-9));

  // Long paragraph splits at sentence ends only
  const sentences = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} says a thing about the product today.`).join(' ');
  const longChunks = buildSpeechChunks(`${script}\n\n${sentences}`);
  const splitPieces = longChunks.slice(4);
  check('long paragraph split into multiple chunks', splitPieces.length >= 2, splitPieces.length);
  check('long paragraph chunks stay under limit',
    splitPieces.every((c) => c.text.length <= 700), splitPieces.map((c) => c.text.length));
  check('split chunks end at sentence ends',
    splitPieces.every((c) => /[.!?]$/.test(c.text)), splitPieces.map((c) => c.text.slice(-20)));
  check('split chunk interior pauses are sentence pauses',
    splitPieces.slice(0, -1).every((c) => c.pauseAfterMs < 380));
}

// ---------------------------------------------------------------------------
// Pronunciation module (Phase 10.2)
// ---------------------------------------------------------------------------

{
  const nouns = collectProperNouns('The Nimo X99 charger from Ugreen works. It uses PD and a USB-C port. Today the verdict is clear.');
  check('collectProperNouns finds brand and model tokens',
    nouns.includes('Nimo') && nouns.includes('X99'), nouns);
  check('collectProperNouns skips lexicon-known words',
    !nouns.includes('PD') && !nouns.includes('USB-C'), nouns);
  check('collectProperNouns skips dictionary words',
    !nouns.includes('Today') && !nouns.includes('charger') && !nouns.includes('verdict'), nouns);

  const prompt = buildPronunciationPrompt(['Nimo', 'X99']);
  check('buildPronunciationPrompt mentions respelling rules and words',
    prompt.includes('respelling') && prompt.includes('Nimo') && prompt.includes('X99'), prompt);

  check('validateRespelling accepts simple respelling', validateRespelling('Nimo', 'Nee mo'));
  check('validateRespelling accepts unchanged word', validateRespelling('Fosi', 'Fosi'));
  check('validateRespelling rejects hyphens', !validateRespelling('Nimo', 'Nee-mo'));
  check('validateRespelling rejects 4 tokens', !validateRespelling('Nimo', 'a b c d'));
  check('validateRespelling rejects symbols', !validateRespelling('Nimo', 'Neé mo!'));
  check('validateRespelling rejects empty', !validateRespelling('Nimo', '   '));

  const merged = mergePronunciation({ Nimo: 'Nee mo' }, { Nimo: 'wrong', Fosi: 'Foh see' });
  check('mergePronunciation: user overrides win, cache fills the rest',
    merged.Nimo === 'Nee mo' && merged.Fosi === 'Foh see', merged);
}

// ---------------------------------------------------------------------------

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log('FAILURES PRESENT');
  process.exit(1);
}
console.log('ALL PASSED');
