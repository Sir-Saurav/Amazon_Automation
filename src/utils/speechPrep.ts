/**
 * Speech-ready text for Edge TTS.
 *
 * Edge-TTS wraps text in its own SSML and escapes tags, so <break>, <emphasis>,
 * and <say-as> are read aloud or ignored. The only engine knobs are rate, pitch,
 * and volume. Naturalness comes from: spoken numbers, spoken quantities, spoken
 * model tokens, pronunciation respelling, short sentences, and how we stitch
 * audio (not SSML).
 *
 * Pipeline inside prepSpeech (Phase 9):
 * 1. Unicode normalize NFKC + quotes/dashes/whitespace
 * 2. URLs/emails removed (warn)
 * 3. Pre-number passes: a.m./p.m., $, resolutions, dimension chains, ranges, fractions
 * 4. Number + unit quantities (speakQuantity)
 * 5. Model tokens / part numbers (speakModelTokens)
 * 6. Remaining numbers (times, comma numbers, decimals, ordinals, years, integers)
 * 7. Pronunciation lexicon (case-sensitive for caps/mixed keys, whole-word)
 * 8. Punctuation cleanup (lexicon values are hyphen-free, so no gaps)
 * 9. Assert digit-free (leftovers converted with a console.warn)
 *
 * prepSpeech is idempotent: prep(prep(x)) === prep(x).
 */

export const TTS_BASE_RATE = 1.05;

export const TTS_PAUSE_MS = {
  sentence: 240,
  question: 330,
  paragraph: 450,
  verdict: 600,
} as const;

/**
 * Phase 11.2: one house rate for the whole video. The per-section overrides
 * collapsed into TTS_BASE_RATE so synthesis never changes speed mid-script.
 * The export stays for legacy callers.
 */
export const SECTION_RATE = {
  hook: TTS_BASE_RATE,
  body: TTS_BASE_RATE,
  honest: TTS_BASE_RATE,
  verdict: TTS_BASE_RATE,
} as const;

/** Respell anything the voice mispronounces. Extend via data/pronunciation.json. */
export const DEFAULT_PRONUNCIATION: Record<string, string> = {
  DDR5: 'D D R five',
  DDR4: 'D D R four',
  DDR3: 'D D R three',
  LPDDR5: 'L P D D R five',
  LPDDR4: 'L P D D R four',
  SSD: 'S S D',
  NVMe: 'N V Me',
  HDD: 'H D D',
  FHD: 'full H D',
  QHD: 'Q H D',
  UHD: 'U H D',
  '4K': 'four K',
  '2K': 'two K',
  OLED: 'O led',
  IPS: 'I P S',
  LED: 'L E D',
  LCD: 'L C D',
  USB: 'U S B',
  HDMI: 'H D M I',
  WLAN: 'wireless lan',
  GPU: 'G P U',
  CPU: 'C P U',
  BIOS: 'by oss',
  UEFI: 'U E F I',
  RGB: 'R G B',
  AC: 'A C',
  DC: 'D C',
  mAh: 'milliamp hours',
  GHz: 'gigahertz',
  MHz: 'megahertz',
  Gbps: 'gigabits per second',
  Mbps: 'megabits per second',
  '8745HS': 'eighty seven forty five H S',
  '7445HS': 'seventy four forty five H S',
  '8845HS': 'eighty eight forty five H S',
  Ryzen: 'Rye zen',
  Celeron: 'Sell eron',
  Corei3: 'Core i three',
  Corei5: 'Core i five',
  Corei7: 'Core i seven',
  Corei9: 'Core i nine',
  i3: 'i three',
  i5: 'i five',
  i7: 'i seven',
  i9: 'i nine',
  RTX: 'R T X',
  GTX: 'G T X',
  MacBook: 'Mac Book',
  iPhone: 'i Phone',
  iPad: 'i Pad',
  'USB-C': 'U S B C',
  'USB-A': 'U S B A',
  PD: 'P D',
  QC: 'Q C',
  ANC: 'A N C',
  EQ: 'E Q',
  FPS: 'F P S',
  Hz: 'hertz',
  TB: 'terabyte',
  GB: 'gigabytes',
  MB: 'megabytes',
  KB: 'kilobytes',
  NIMO: 'Nee mo',
  subbase: 'sub bass',
  'sub-bass': 'sub bass',
  subbass: 'sub bass',
  Edifier: 'Ed ih fire',
  R1280T: 'R twelve eighty T',
  RCA: 'R C A',
  RMS: 'R M S',
  // Brand candidates — confirm with scripts/pronunciation_audition.ts before trusting.
  Makita: 'Muh kee tah',
  Ryobi: 'Ree oh bee',
  DeWalt: 'Duh walt',
  Sennheiser: 'Zenn hy zer',
  Hisense: 'High sense',
  Baseus: 'Bay see us',
  Ugreen: 'You green',
  Govee: 'Go vee',
  Huawei: 'Hwa way',
  Xiaomi: 'Shau mee',
  Denon: 'Denn on',
  Aiyima: 'Ay ee mah',
  Fosi: 'Foh see',
};

const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
  'seventeen', 'eighteen', 'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

export function intToWords(n: number): string {
  if (!Number.isFinite(n)) return '';
  if (n < 0) return `negative ${intToWords(-n)}`;
  n = Math.floor(n);
  if (n < 20) return ONES[n];
  if (n < 100) {
    const ten = Math.floor(n / 10);
    const one = n % 10;
    return one ? `${TENS[ten]}-${ONES[one]}` : TENS[ten];
  }
  if (n < 1000) {
    const hun = Math.floor(n / 100);
    const rest = n % 100;
    return rest ? `${ONES[hun]} hundred ${intToWords(rest)}` : `${ONES[hun]} hundred`;
  }
  if (n < 1_000_000) {
    const thou = Math.floor(n / 1000);
    const rest = n % 1000;
    return rest ? `${intToWords(thou)} thousand ${intToWords(rest)}` : `${intToWords(thou)} thousand`;
  }
  if (n < 1_000_000_000) {
    const mil = Math.floor(n / 1_000_000);
    const rest = n % 1_000_000;
    return rest ? `${intToWords(mil)} million ${intToWords(rest)}` : `${intToWords(mil)} million`;
  }
  if (n < 1_000_000_000_000) {
    const bil = Math.floor(n / 1_000_000_000);
    const rest = n % 1_000_000_000;
    return rest ? `${intToWords(bil)} billion ${intToWords(rest)}` : `${intToWords(bil)} billion`;
  }
  if (n < 1e15) {
    const tril = Math.floor(n / 1_000_000_000_000);
    const rest = n % 1_000_000_000_000;
    return rest ? `${intToWords(tril)} trillion ${intToWords(rest)}` : `${intToWords(tril)} trillion`;
  }
  return String(n);
}

/** 1920 → "nineteen twenty" (resolution / year style), not "one thousand nine hundred twenty". */
function fourDigitPair(n: number): string | null {
  if (n < 1000 || n > 9999) return null;
  const hi = Math.floor(n / 100);
  const lo = n % 100;
  if (lo === 0) {
    // 3000 → "three thousand", 1500 → "fifteen hundred"
    if (hi % 10 === 0) return `${intToWords(n / 100)} thousand`;
    return `${intToWords(hi)} hundred`;
  }
  if (lo < 10) return `${intToWords(hi)} oh ${intToWords(lo)}`;
  return `${intToWords(hi)} ${intToWords(lo)}`;
}

function decimalToSpoken(whole: string, frac: string): string {
  const w = intToWords(parseInt(whole, 10));
  const trimmed = frac.replace(/0+$/, '');
  const fracWords = (trimmed || '0')
    .split('')
    .map((d) => (d === '0' ? 'oh' : ONES[parseInt(d, 10)]))
    .join(' ');
  return `${w} point ${fracWords}`;
}

/** Value (possibly "12,000" or "4.50") as spoken words. */
function valueWords(num: string): string {
  if (num.includes('.')) {
    const [a, b] = num.split('.');
    return decimalToSpoken(a, b);
  }
  return intToWords(parseInt(num.replace(/,/g, ''), 10));
}

// ---------------------------------------------------------------------------
// Quantities: number + unit
// ---------------------------------------------------------------------------

interface UnitEntry {
  frag: string;
  sing: string;
  plur: string;
  /** Force the form regardless of value (source word decides: "inches" stays plural). */
  force?: 'sing' | 'plur';
}

// Ordered: longest / most specific alternatives first.
const UNIT_TABLE: UnitEntry[] = [
  { frag: '°\\s*F', sing: 'degree Fahrenheit', plur: 'degrees Fahrenheit' },
  { frag: '°\\s*C', sing: 'degree Celsius', plur: 'degrees Celsius' },
  { frag: 'in-?lbs\\b', sing: 'inch pound', plur: 'inch pounds' },
  { frag: 'ft-?lbs\\b', sing: 'foot pound', plur: 'foot pounds' },
  { frag: 'in-?lb\\b', sing: 'inch pound', plur: 'inch pounds' },
  { frag: 'ft-?lb\\b', sing: 'foot pound', plur: 'foot pounds' },
  { frag: 'kWh\\b', sing: 'kilowatt hour', plur: 'kilowatt hours' },
  { frag: 'mAh\\b', sing: 'milliamp hour', plur: 'milliamp hours' },
  { frag: 'Ah\\b', sing: 'amp hour', plur: 'amp hours' },
  { frag: 'Wh\\b', sing: 'watt hour', plur: 'watt hours' },
  { frag: 'kW\\b', sing: 'kilowatt', plur: 'kilowatts' },
  { frag: 'GHz\\b', sing: 'gigahertz', plur: 'gigahertz' },
  { frag: 'MHz\\b', sing: 'megahertz', plur: 'megahertz' },
  { frag: 'kHz\\b', sing: 'kilohertz', plur: 'kilohertz' },
  { frag: 'Hz\\b', sing: 'hertz', plur: 'hertz' },
  { frag: 'dB\\b', sing: 'decibel', plur: 'decibels' },
  { frag: '[Rr]pm\\b', sing: 'R P M', plur: 'R P M' },
  { frag: '[Pp]si\\b', sing: 'P S I', plur: 'P S I' },
  { frag: 'mph\\b', sing: 'miles per hour', plur: 'miles per hour' },
  { frag: 'GBs?\\b', sing: 'gigabyte', plur: 'gigabytes' },
  { frag: 'TBs?\\b', sing: 'terabyte', plur: 'terabytes' },
  { frag: 'MBs?\\b', sing: 'megabyte', plur: 'megabytes' },
  { frag: 'KBs?\\b', sing: 'kilobyte', plur: 'kilobytes' },
  { frag: 'lbs\\b', sing: 'pound', plur: 'pounds', force: 'plur' },
  { frag: 'lb\\b', sing: 'pound', plur: 'pounds' },
  { frag: 'oz\\b', sing: 'ounce', plur: 'ounces' },
  { frag: 'kg\\b', sing: 'kilogram', plur: 'kilograms' },
  { frag: 'g\\b', sing: 'gram', plur: 'grams' },
  { frag: 'mm\\b', sing: 'millimeter', plur: 'millimeters' },
  { frag: 'cm\\b', sing: 'centimeter', plur: 'centimeters' },
  { frag: 'm\\b', sing: 'meter', plur: 'meters' },
  { frag: '[mM][lL]\\b', sing: 'milliliter', plur: 'milliliters' },
  { frag: 'gal\\b', sing: 'gallon', plur: 'gallons' },
  { frag: '[lL]\\b', sing: 'liter', plur: 'liters' },
  { frag: 'feet\\b', sing: 'foot', plur: 'feet', force: 'plur' },
  { frag: 'foot\\b', sing: 'foot', plur: 'feet', force: 'sing' },
  { frag: 'ft\\b', sing: 'foot', plur: 'feet' },
  { frag: 'inches\\b', sing: 'inch', plur: 'inches', force: 'plur' },
  { frag: 'inch\\b', sing: 'inch', plur: 'inches', force: 'sing' },
  { frag: '"', sing: 'inch', plur: 'inches', force: 'sing' },
  { frag: 'in\\b(?!\\s*-?\\s*\\d)', sing: 'inch', plur: 'inches' },
  { frag: '[vV]\\b', sing: 'volt', plur: 'volts' },
  { frag: 'A\\b', sing: 'amp', plur: 'amps' },
  { frag: '[Ww]\\b', sing: 'watt', plur: 'watts' },
  { frag: '%', sing: 'percent', plur: 'percent' },
  { frag: '°', sing: 'degree', plur: 'degrees' },
];

const QTY_NUM = String.raw`(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)`;
const QTY_RE = new RegExp(
  `(?<![A-Za-z0-9."'])${QTY_NUM}\\s*(?:(-)\\s*)?(${UNIT_TABLE.map((u) => u.frag).join('|')})`,
  'g',
);

/** Acronyms that commonly trail a wattage/voltage and act as modifiers, not nouns. */
const POST_MODIFIER_RE = /^(?:AC|DC|RMS|PMPO|Peak|Max)$/i;

const SYMBOL_UNIT_RE = /^[A-Za-z"%°]+$/;

/**
 * "17.7-inch" → "seventeen point seven inch", "3.5A" → "three point five amps".
 * Singular when the value is exactly 1, the form was hyphenated, the unit was a
 * bare `"` mark, or a capitalized noun follows a symbol unit ("65W USB-C PD").
 */
function speakQuantity(text: string): string {
  let out = '';
  let last = 0;
  QTY_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = QTY_RE.exec(text)) !== null) {
    const full = m[0];
    const num = m[1];
    const hyphen = m[2] === '-';
    const unitRaw = m[3];
    const entry = UNIT_TABLE.find((u) => new RegExp(`^(?:${u.frag})$`).test(unitRaw));
    if (!entry) {
      // Should never happen (QTY_RE is built from UNIT_TABLE); keep text verbatim.
      out += text.slice(last, m.index + full.length);
      last = m.index + full.length;
      continue;
    }
    const value = parseFloat(num.replace(/,/g, ''));
    const after = text.slice(m.index + full.length);

    let spokenUnit: string;
    if (entry.force === 'plur') spokenUnit = entry.plur;
    else if (entry.force === 'sing') spokenUnit = entry.sing;
    else {
      let singular = value === 1 || hyphen;
      if (!singular && unitRaw === '"') singular = true;
      if (!singular && SYMBOL_UNIT_RE.test(unitRaw)) {
        const nm = /^ ?([A-Za-z][A-Za-z0-9'-]*)/.exec(after);
        if (
          nm &&
          nm[1].length >= 2 &&
          /^[A-Z][A-Za-z0-9'-]*$/.test(nm[1]) &&
          !POST_MODIFIER_RE.test(nm[1])
        ) {
          singular = true;
        }
      }
      spokenUnit = singular ? entry.sing : entry.plur;
    }

    out += text.slice(last, m.index) + `${valueWords(num)} ${spokenUnit}`;
    last = m.index + full.length;
    if (full.length === 0) QTY_RE.lastIndex += 1;
  }
  out += text.slice(last);
  return out;
}

// ---------------------------------------------------------------------------
// Pre-number passes (must run BEFORE quantities so they don't get eaten)
// ---------------------------------------------------------------------------

const RESOLUTION_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\b1920\s*[x×]\s*1080\b/gi, 'nineteen twenty by ten eighty'],
  [/\b1280\s*[x×]\s*720\b/gi, 'twelve eighty by seven twenty'],
  [/\b2560\s*[x×]\s*1440\b/gi, 'twenty five sixty by fourteen forty'],
  [/\b3840\s*[x×]\s*2160\b/gi, 'thirty eight forty by twenty one sixty'],
];

function speakFraction(a: number, b: number): string {
  if (b === 2) return a === 1 ? 'one half' : `${intToWords(a)} halves`;
  if (b === 4) return a === 1 ? 'a quarter' : `${intToWords(a)} quarters`;
  if (b === 3) return a === 1 ? 'a third' : `${intToWords(a)} thirds`;
  if (b === 8) return a === 1 ? 'an eighth' : `${intToWords(a)} eighths`;
  return `${intToWords(a)} over ${intToWords(b)}`;
}

function speakPreNumbers(t: string): string {
  // 2 a.m. → "two a m" (must precede the quantity pass so "a" is never an amp)
  t = t.replace(
    /\b(\d{1,2})\s*([ap])\.?\s?m\.?(?=\s|$|[,.;:!?])/gi,
    (_m, n: string, p: string) => `${intToWords(parseInt(n, 10))} ${p.toLowerCase()} m`,
  );

  // $60-$80 → "sixty to eighty dollars"; $60 → "sixty dollars"
  t = t.replace(
    /\$\s*(\d[\d,]*(?:\.\d+)?)\s*-\s*\$?\s*(\d[\d,]*(?:\.\d+)?)/g,
    (_m, a: string, b: string) => `${valueWords(a)} to ${valueWords(b)} dollars`,
  );
  t = t.replace(
    /\$\s*(\d[\d,]*(?:\.\d+)?)/g,
    (_m, a: string) => `${valueWords(a)} dollars`,
  );

  for (const [re, rep] of RESOLUTION_REPLACEMENTS) t = t.replace(re, rep);
  t = t.replace(/\b1080\s*p\b/gi, 'ten eighty p');
  t = t.replace(/\b1080\s*i\b/gi, 'ten eighty i');
  t = t.replace(/\b720\s*p\b/gi, 'seven twenty p');
  t = t.replace(/\b1440\s*p\b/gi, 'fourteen forty p');
  // Generic resolution pairs: 2560x1440, 4096x2160
  t = t.replace(/\b(\d{3,4})\s*[x×]\s*(\d{3,4})\b/g, (_m, a: string, b: string) => {
    const wa = fourDigitPair(parseInt(a, 10)) || intToWords(parseInt(a, 10));
    const wb = fourDigitPair(parseInt(b, 10)) || intToWords(parseInt(b, 10));
    return `${wa} by ${wb}`;
  });

  // Dimension chains: "10 x 5 x 3 in" → "10 by 5 by 3 in" (unit handled later).
  t = t.replace(/(\d[\d,]*(?:\.\d+)?)\s*[x×]\s*(?=\d[\d,]*(?:\.\d+)?)/g, '$1 by ');

  // Ranges: "10-20 minutes" → "ten to twenty minutes".
  // Lookahead keeps part numbers like 48-59-1806 untouched.
  t = t.replace(
    /\b(\d{1,3})\s*-\s*(\d{1,3})\b(?!\s*-?\s*\d)/g,
    (_m, a: string, b: string) => `${intToWords(parseInt(a, 10))} to ${intToWords(parseInt(b, 10))}`,
  );

  // Fractions: 1/2 → one half, 1/4 → a quarter, 3/4 → three quarters.
  t = t.replace(
    /\b(\d{1,2})\s*\/\s*(\d{1,2})\b/g,
    (_m, a: string, b: string) => speakFraction(parseInt(a, 10), parseInt(b, 10)),
  );

  return t;
}

// ---------------------------------------------------------------------------
// Remaining numbers (after quantities and model tokens)
// ---------------------------------------------------------------------------

function ordinalWords(n: number): string {
  if (n < 20) {
    const special = ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth'];
    return special[n] || intToWords(n);
  }
  if (n < 100) {
    const ten = Math.floor(n / 10);
    const one = n % 10;
    const tenOrd = `${TENS[ten]}th`;
    if (one === 0) return tenOrd;
    return `${TENS[ten]} ${ordinalWords(one)}`;
  }
  const rest = n % 100;
  if (rest === 0) return `${intToWords(n)}th`;
  return `${intToWords(Math.floor(n / 100) * 100)} ${ordinalWords(rest)}`;
}

function speakRemainingNumbers(t: string): string {
  // 2x faster → two times faster (chains already became "by" in speakPreNumbers)
  t = t.replace(
    /(\d[\d,]*(?:\.\d+)?)\s*[x×]\b/gi,
    (_m, n: string) => `${valueWords(n)} ${parseFloat(n.replace(/,/g, '')) === 1 ? 'time' : 'times'}`,
  );

  // 12,000 / 1,299.99 → words
  t = t.replace(/\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b/g, (m) => valueWords(m));

  // Remaining decimals: 4.6 → four point six (never leave a "." between digits)
  t = t.replace(/\b(\d+)\.(\d+)\b/g, (_m, a: string, b: string) => decimalToSpoken(a, b));

  // Ordinals: 1st/2nd/3rd/4th → first/second/third/fourth
  t = t.replace(/\b(\d{1,3})(st|nd|rd|th)\b/gi, (_m, n: string) => ordinalWords(parseInt(n, 10)));

  // 4-digit years / model-ish numbers: 2026 → twenty twenty six
  t = t.replace(/\b(\d{4})\b/g, (_m, raw: string) => fourDigitPair(parseInt(raw, 10)) || intToWords(parseInt(raw, 10)));

  // Everything else
  t = t.replace(/\b(\d+)\b/g, (_m, raw: string) => intToWords(parseInt(raw, 10)));
  return t;
}

/**
 * Numbers-only pass (kept as an export for callers that already did their own
 * model-token handling). Runs pre-numbers → quantities → remaining numbers.
 */
export function spokenNumbers(text: string): string {
  return speakRemainingNumbers(speakQuantity(speakPreNumbers(text || '')));
}

// ---------------------------------------------------------------------------
// Model tokens and part numbers
// ---------------------------------------------------------------------------

const PART_NUMBER_RE = /\b\d{2,}(?:-\d{2,}){1,3}\b/g;
const LONG_DIGIT_RE = /\b\d{6,}\b/g;
const MODEL_TOKEN_RE = /\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9]{2,}(?:-[A-Z0-9]+)*\b/g;

const KNOWN_TOKEN_WORDS = new Set(['pro', 'max', 'ultra', 'plus', 'mini', 'air', 'lite', 'neo', 'go']);

/** 3-digit group: "118" → "one eighteen", "110" → "one ten", "100" → "one hundred". */
function threeDigitGroup(g: string): string {
  const first = intToWords(parseInt(g[0], 10));
  const lastTwo = parseInt(g.slice(1), 10);
  if (lastTwo === 0) return `${first} hundred`;
  if (lastTwo < 10) return `${first} oh ${intToWords(lastTwo)}`;
  return `${first} ${intToWords(lastTwo)}`;
}

/** 4-digit run: "1280" → "twelve eighty", "1806" → "eighteen oh six", "2000" → "two thousand". */
function fourDigitRun(n: number): string {
  if (n % 1000 === 0) return `${intToWords(n / 1000)} thousand`;
  const hi = Math.floor(n / 100);
  const lo = n % 100;
  if (lo === 0) return `${intToWords(hi)} hundred`;
  if (lo < 10) return `${intToWords(hi)} oh ${intToWords(lo)}`;
  return `${intToWords(hi)} ${intToWords(lo)}`;
}

/** 5+ digits: pairs left to right, an odd tail spoken as a 3-digit-style group. */
function longDigitRun(digits: string): string {
  const parts: string[] = [];
  let i = 0;
  while (i < digits.length) {
    const remaining = digits.length - i;
    if (remaining === 3) {
      parts.push(threeDigitGroup(digits.slice(i, i + 3)));
      i += 3;
    } else if (remaining === 1) {
      parts.push(intToWords(parseInt(digits[i], 10)));
      i += 1;
    } else {
      const pair = digits.slice(i, i + 2);
      parts.push(pair[0] === '0' ? `oh ${intToWords(parseInt(pair[1], 10))}` : intToWords(parseInt(pair, 10)));
      i += 2;
    }
  }
  return parts.join(' ');
}

function speakDigitGroup(g: string): string {
  if (g.length === 1) return intToWords(parseInt(g, 10));
  if (g.length === 2) {
    if (g[0] === '0') return `oh ${intToWords(parseInt(g[1], 10))}`;
    return intToWords(parseInt(g, 10));
  }
  if (g.length === 3) return threeDigitGroup(g);
  if (g.length === 4) return fourDigitRun(parseInt(g, 10));
  return longDigitRun(g);
}

function speakLetterRun(run: string): string {
  if (KNOWN_TOKEN_WORDS.has(run.toLowerCase())) return run;
  if (run.length <= 4) return run.split('').join(' ');
  return run;
}

function speakAlnumRun(run: string): string {
  const parts = run.match(/[A-Za-z]+|\d+/g) || [];
  return parts
    .map((p) => (/^[A-Za-z]+$/.test(p) ? speakLetterRun(p) : speakDigitRun(p)))
    .filter(Boolean)
    .join(' ');
}

function speakDigitRun(digits: string): string {
  if (digits.length <= 2) return intToWords(parseInt(digits, 10));
  if (digits.length === 3) return threeDigitGroup(digits);
  if (digits.length === 4) return fourDigitRun(parseInt(digits, 10));
  return longDigitRun(digits);
}

/**
 * Hyphenated part numbers ("48-59-1806") and mixed model tokens ("M18",
 * "R1280T", "WH-1000XM5") become speakable groups. Exact lexicon keys win and
 * are left untouched for the lexicon pass.
 */
function speakModelTokens(t: string, dict: Record<string, string>): string {
  t = t.replace(PART_NUMBER_RE, (m) => m.split('-').map(speakDigitGroup).join(', '));
  t = t.replace(LONG_DIGIT_RE, (m) => longDigitRun(m));
  t = t.replace(MODEL_TOKEN_RE, (m) => {
    if (Object.prototype.hasOwnProperty.call(dict, m)) return m; // lexicon wins
    return m.split('-').map(speakAlnumRun).filter(Boolean).join(' ');
  });
  return t;
}

// ---------------------------------------------------------------------------
// Pronunciation lexicon
// ---------------------------------------------------------------------------

function applyLexicon(t: string, dict: Record<string, string>): string {
  const keys = Object.keys(dict).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    // Case-sensitive for all-caps / mixed-case keys (acronyms, brands),
    // case-insensitive for lowercase keys. Whole-word only.
    const caseSensitive = /[A-Z]/.test(key);
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`\\b${escaped}\\b`, caseSensitive ? 'g' : 'gi'), () => dict[key]);
  }
  return t;
}

export function applyPronunciation(text: string, extra: Record<string, string> = {}): string {
  return applyLexicon(text || '', { ...DEFAULT_PRONUNCIATION, ...extra });
}

// ---------------------------------------------------------------------------
// prepSpeech
// ---------------------------------------------------------------------------

const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
const SHORT_LINK_RE = /\b(?:amzn\.to|a\.co|amzn\.eu|geni\.us)\/\S+/gi;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

const LEFTOVER_DIGIT_RE = /\.?\d[\d,]*(?:\.\d+)?/g;

/**
 * Convert a cleaned script into Edge-TTS-safe spoken form.
 * Call AFTER cleanScript, BEFORE sentence splitting. Idempotent.
 */
export function prepSpeech(raw: string, extraPron: Record<string, string> = {}): string {
  let t = (raw || '').normalize('NFKC');
  t = t.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // Keep paragraph breaks; collapse single newlines (they become pauses in Edge TTS)
  t = t.replace(/\n{3,}/g, '\n\n');
  t = t.replace(/[^\S\n]+/g, ' ');
  t = t.replace(/ *\n */g, '\n');
  t = t.replace(/\n\n+/g, '\n\n');
  t = t.replace(/([^\n])\n([^\n])/g, '$1 $2');

  // Scripts should never contain URLs or emails; strip and warn.
  const foundLinks = t.match(URL_RE) || t.match(SHORT_LINK_RE) || [];
  const foundEmails = t.match(EMAIL_RE) || [];
  if (foundLinks.length || foundEmails.length) {
    console.warn('[SpeechPrep] removing URLs/emails from script', [...foundLinks, ...foundEmails]);
  }
  t = t.replace(URL_RE, ' ').replace(SHORT_LINK_RE, ' ').replace(EMAIL_RE, ' ');

  const dict = { ...DEFAULT_PRONUNCIATION, ...extraPron };

  const paragraphs = t.split('\n\n').map((p) => {
    let pText = p.replace(/[€£¥]/g, '');

    pText = speakPreNumbers(pText);
    pText = speakQuantity(pText);
    pText = speakModelTokens(pText, dict);
    pText = speakRemainingNumbers(pText);
    pText = applyLexicon(pText, dict);

    pText = pText.replace(/[—–]/g, ', ');
    pText = pText.replace(/ - /g, ', ');
    pText = pText.replace(/[()[\]{}"“”«»/\\]/g, ' ');
    pText = pText.replace(/(?<=\w)-(?=\w)/g, ' ');
    pText = pText.replace(/°/g, ' degrees');
    pText = pText.replace(/[ \t]+/g, ' ');
    pText = pText.replace(/ *,+/g, ',');
    pText = pText.replace(/ +([,.!?])/g, '$1');
    return pText.trim();
  }).filter(Boolean);

  let result = paragraphs.join('\n\n');

  // Assert digit-free: anything still standing gets converted (and logged).
  if (/\d/.test(result)) {
    const leftovers = result.match(LEFTOVER_DIGIT_RE) || [];
    console.warn('[SpeechPrep] leftover digits', leftovers);
    result = result.replace(LEFTOVER_DIGIT_RE, (m) => {
      const stripped = m.startsWith('.') ? m.slice(1) : m;
      const words = valueWords(stripped);
      return m.startsWith('.') ? `point ${words}` : words;
    });
  }

  return result;
}

// ---------------------------------------------------------------------------
// Chunking / unit splitting
// ---------------------------------------------------------------------------

export interface SpeechUnit {
  text: string;
  pauseAfterMs: number;
  pauseBeforeMs: number;
  rate: number;
  kind: 'hook' | 'body' | 'honest' | 'verdict';
}

const HONEST_RE = /\b(now the part most|honest part|honest (?:truth|drawback|limitation)|trade ?offs?|who should skip|who (?:it )?is not for|biggest catch)\b/i;
const VERDICT_RE = /\b(the verdict|buy if|skip if|wait if|affiliate link|check the (?:link|current price)|pinned comment|final (?:call|thought|line)|out of ten)\b/i;

export function splitSentences(paragraph: string): string[] {
  const parts = paragraph.split(/(?<=[.!?])\s+/).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    if (out.length > 0 && p.split(/\s+/).length < 4) {
      out[out.length - 1] = `${out[out.length - 1]} ${p}`;
    } else {
      out.push(p);
    }
  }
  return out;
}

function classifySentence(text: string, index: number, total: number): SpeechUnit['kind'] {
  if (HONEST_RE.test(text)) return 'honest';
  if (VERDICT_RE.test(text)) return 'verdict';
  if (index < Math.max(1, Math.ceil(total * 0.1))) return 'hook';
  if (total >= 8 && index >= total - 2) return 'verdict';
  return 'body';
}

function sectionRate(kind: SpeechUnit['kind']): number {
  if (kind === 'hook') return SECTION_RATE.hook;
  if (kind === 'honest') return SECTION_RATE.honest;
  if (kind === 'verdict') return SECTION_RATE.verdict;
  return SECTION_RATE.body;
}

/** Parse "+12%" / "-5%" to a multiplier (1.12 / 0.95). */
export function parseRateMultiplier(rate?: string | null): number {
  if (!rate || typeof rate !== 'string') return 1;
  const m = rate.trim().match(/^([+-]?\d+(?:\.\d+)?)%$/);
  if (!m) return 1;
  return 1 + Number(m[1]) / 100;
}

/** 1.12 → "+12%" */
export function rateToEdgeString(mult: number): string {
  const pct = Math.round((mult - 1) * 100);
  if (pct === 0) return '+0%';
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

export function jitterRate(base: number, amount = 0.03): number {
  const delta = (Math.random() * 2 - 1) * amount;
  return Math.max(0.85, Math.min(1.35, base * (1 + delta)));
}

/**
 * Combine the house rate with an optional persona rate.
 * Persona +4% on top of 1.05 → 1.092 → "+9%". Never apply ffmpeg atempo on top.
 */
export function combineRates(personaRate?: string | null, sectionMult = TTS_BASE_RATE): number {
  return TTS_BASE_RATE * parseRateMultiplier(personaRate) * (sectionMult / TTS_BASE_RATE);
}

/**
 * Legacy per-sentence units. Kept for existing callers; synthesis (Phase 11)
 * moves to buildSpeechChunks and a single constant rate, so no jitter here.
 */
export function splitSpeechUnits(prepared: string, personaRate?: string | null): SpeechUnit[] {
  const paragraphs = prepared.split(/\n\n+/).map((p) => p.trim()).filter(Boolean);
  const allSentences: { text: string; paragraphEnd: boolean }[] = [];
  for (const par of paragraphs) {
    const sents = splitSentences(par);
    sents.forEach((s, i) => {
      allSentences.push({ text: s, paragraphEnd: i === sents.length - 1 });
    });
  }

  const total = allSentences.length;
  return allSentences.map((item, index) => {
    const kind = classifySentence(item.text, index, total);
    const isQuestion = /\?\s*$/.test(item.text);
    let pauseAfterMs: number = isQuestion ? TTS_PAUSE_MS.question : TTS_PAUSE_MS.sentence;
    if (item.paragraphEnd) pauseAfterMs = Math.max(pauseAfterMs, TTS_PAUSE_MS.paragraph);
    const pauseBeforeMs = kind === 'verdict' && index > 0 ? TTS_PAUSE_MS.verdict : 0;
    const rate = combineRates(personaRate, sectionRate(kind));
    return { text: item.text, pauseAfterMs, pauseBeforeMs, rate, kind };
  });
}

const CHUNK_MAX_CHARS = 700;

function classifyChunk(text: string, index: number, total: number): SpeechUnit['kind'] {
  if (HONEST_RE.test(text)) return 'honest';
  if (VERDICT_RE.test(text)) return 'verdict';
  if (index === 0) return 'hook';
  if (total > 1 && index === total - 1) return 'verdict';
  return 'body';
}

/**
 * Phase 11: one chunk = one paragraph, split further only past 700 chars and
 * only at sentence ends. ONE rate for the whole video (no jitter). Pauses live
 * between chunks: 380 ms after a paragraph, 520 ms before the verdict, 250 ms
 * lead-in before the first chunk.
 */
export function buildSpeechChunks(prepared: string, personaRate?: string | null): SpeechUnit[] {
  const rate = combineRates(personaRate);
  const paragraphs = (prepared || '').split(/\n\n+/).map((p) => p.trim()).filter(Boolean);
  const pieces: { text: string; endOfParagraph: boolean }[] = [];

  for (const par of paragraphs) {
    if (par.length <= CHUNK_MAX_CHARS) {
      pieces.push({ text: par, endOfParagraph: true });
      continue;
    }
    const sents = splitSentences(par);
    let buf: string[] = [];
    let len = 0;
    for (const s of sents) {
      if (buf.length > 0 && len + 1 + s.length > CHUNK_MAX_CHARS) {
        pieces.push({ text: buf.join(' '), endOfParagraph: false });
        buf = [s];
        len = s.length;
      } else {
        buf.push(s);
        len += (buf.length > 1 ? 1 : 0) + s.length;
      }
    }
    if (buf.length > 0) pieces.push({ text: buf.join(' '), endOfParagraph: true });
  }

  const total = pieces.length;
  return pieces.map((piece, index) => {
    const kind = classifyChunk(piece.text, index, total);
    const pauseBeforeMs = index === 0 ? 250 : kind === 'verdict' ? 520 : 0;
    const pauseAfterMs = piece.endOfParagraph ? 380 : TTS_PAUSE_MS.sentence;
    return { text: piece.text, pauseAfterMs, pauseBeforeMs, rate, kind };
  });
}

export const SPEECH_READY_WRITING = `SPEECH-READY WRITING (Edge TTS will read this aloud — write for the ear):
- Sentences of 6-18 words. Never more than 22.
- Write numbers as digits with their unit ("4.8 lb", "17.7 inches", "16GB", "3.5A"). Never round, estimate or invent numbers; speech prep speaks them for you. No other digits, symbols, slashes, parentheses, colons, or bullet-style lists.
- One idea per sentence. Put a comma where a speaker would take a breath, never inside a number or product name.
- Use contractions. Vary rhythm: a short sentence after two long ones.
- Never put more than 3 items in one list sentence. Split longer lists into separate short sentences.
- Do not use hyphenated compounds ("full-size," "side-by-side"). Write them as separate words.
- Use "?" for real questions only, since the voice rises on them.`;
