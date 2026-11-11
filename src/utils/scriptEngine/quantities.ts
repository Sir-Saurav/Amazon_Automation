/**
 * Extract and canonicalize physical quantities from text (Phase 3.2).
 *
 * Used by the Fact Sheet (code fills `numbers` from the quote) and by gate G1
 * (every quantity in a sentence must match a quantity in its cited facts).
 */

export interface Quantity {
  value: number;
  unit: string; // raw unit as written ('', 'lb', 'V', ...)
  raw: string; // raw matched text, e.g. "4.8 lb"
  canonUnit: string; // canonical family+unit, e.g. 'mass:lb', 'count'
}

interface UnitSpec {
  /** canonical unit key inside its family */
  canon: string;
  /** canonical family key (values of different families are never comparable) */
  family: string;
}

/** Unit table: case-sensitive where it matters. Longest keys first when matching. */
export const UNIT_TABLE: Record<string, UnitSpec> = {
  // voltage / current / power / energy / capacity
  V: { canon: 'volt', family: 'voltage' },
  volt: { canon: 'volt', family: 'voltage' },
  volts: { canon: 'volt', family: 'voltage' },
  A: { canon: 'amp', family: 'current' },
  amp: { canon: 'amp', family: 'current' },
  amps: { canon: 'amp', family: 'current' },
  Amp: { canon: 'amp', family: 'current' },
  Amps: { canon: 'amp', family: 'current' },
  Ah: { canon: 'ah', family: 'capacity' },
  mAh: { canon: 'mah', family: 'capacity' },
  Wh: { canon: 'wh', family: 'energy' },
  W: { canon: 'watt', family: 'power' },
  watt: { canon: 'watt', family: 'power' },
  watts: { canon: 'watt', family: 'power' },
  Watts: { canon: 'watt', family: 'power' },
  kW: { canon: 'kw', family: 'power' },
  // mass
  lb: { canon: 'lb', family: 'mass' },
  lbs: { canon: 'lb', family: 'mass' },
  pound: { canon: 'lb', family: 'mass' },
  pounds: { canon: 'lb', family: 'mass' },
  oz: { canon: 'oz', family: 'mass' },
  ounce: { canon: 'oz', family: 'mass' },
  ounces: { canon: 'oz', family: 'mass' },
  kg: { canon: 'kg', family: 'mass' },
  g: { canon: 'g', family: 'mass' },
  gram: { canon: 'g', family: 'mass' },
  grams: { canon: 'g', family: 'mass' },
  // length
  mm: { canon: 'mm', family: 'length' },
  cm: { canon: 'cm', family: 'length' },
  m: { canon: 'm', family: 'length' },
  meter: { canon: 'm', family: 'length' },
  meters: { canon: 'm', family: 'length' },
  ft: { canon: 'ft', family: 'length' },
  foot: { canon: 'ft', family: 'length' },
  feet: { canon: 'ft', family: 'length' },
  in: { canon: 'in', family: 'length' },
  inch: { canon: 'in', family: 'length' },
  inches: { canon: 'in', family: 'length' },
  '"': { canon: 'in', family: 'length' },
  // other physical
  dB: { canon: 'db', family: 'decibel' },
  Hz: { canon: 'hz', family: 'frequency' },
  hz: { canon: 'hz', family: 'frequency' },
  kHz: { canon: 'khz', family: 'frequency' },
  MHz: { canon: 'mhz', family: 'frequency' },
  GHz: { canon: 'ghz', family: 'frequency' },
  rpm: { canon: 'rpm', family: 'rotation' },
  psi: { canon: 'psi', family: 'pressure' },
  mph: { canon: 'mph', family: 'speed' },
  '°F': { canon: 'f', family: 'temperature' },
  '°C': { canon: 'c', family: 'temperature' },
  // volume / data
  L: { canon: 'l', family: 'volume' },
  ml: { canon: 'ml', family: 'volume' },
  gal: { canon: 'gal', family: 'volume' },
  GB: { canon: 'gb', family: 'data' },
  TB: { canon: 'tb', family: 'data' },
  MB: { canon: 'mb', family: 'data' },
  // dimensionless / count-ish
  nits: { canon: 'nit', family: 'brightness' },
  nit: { canon: 'nit', family: 'brightness' },
  lumens: { canon: 'lumen', family: 'brightness' },
  lumen: { canon: 'lumen', family: 'brightness' },
  '%': { canon: 'pct', family: 'percent' },
  hour: { canon: 'hour', family: 'time' },
  hours: { canon: 'hour', family: 'time' },
  hr: { canon: 'hour', family: 'time' },
  hrs: { canon: 'hour', family: 'time' },
  h: { canon: 'hour', family: 'time' },
  minute: { canon: 'min', family: 'time' },
  minutes: { canon: 'min', family: 'time' },
  min: { canon: 'min', family: 'time' },
  second: { canon: 'sec', family: 'time' },
  seconds: { canon: 'sec', family: 'time' },
  sec: { canon: 'sec', family: 'time' },
  s: { canon: 'sec', family: 'time' },
  year: { canon: 'year', family: 'time' },
  years: { canon: 'year', family: 'time' },
  month: { canon: 'month', family: 'time' },
  months: { canon: 'month', family: 'time' },
  day: { canon: 'day', family: 'time' },
  days: { canon: 'day', family: 'time' },
  port: { canon: 'port', family: 'count' },
  ports: { canon: 'port', family: 'count' },
  battery: { canon: 'battery', family: 'count' },
  batteries: { canon: 'battery', family: 'count' },
  pack: { canon: 'pack', family: 'count' },
  packs: { canon: 'pack', family: 'count' },
  quart: { canon: 'quart', family: 'volume' },
  quarts: { canon: 'quart', family: 'volume' },
  star: { canon: 'star', family: 'rating' },
  stars: { canon: 'star', family: 'rating' },
};

/** Family → canonical base unit (for cross-unit comparison inside a family). */
const FAMILY_BASE: Record<string, { unit: string; toBase: (v: number) => number }> = {
  mass: { unit: 'lb', toBase: (v) => v }, // compared per canon-unit in practice; keep raw
  length: { unit: 'in', toBase: (v) => v },
  time: { unit: 'min', toBase: (v) => v },
};

const COMPOUND_RE =
  /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(?:-\s*)?(ft-lbs|in-lbs|mAh|Ah|Wh|kW|GHz|MHz|kHz|°F|°C|dB|lb|lbs|pounds?|ounces?|oz|kg|grams?|mm|cm|meters?|feet|foot|ft|inches|inch|in"|in|inch(?:es)?|V|volts?|Amps?|A|watts?|W|mAh|milliamp(?:s)?\s*hours?|hours?|hrs?|h\b|minutes?|mins?|seconds?|secs?|years?|months?|days?|ports?|batteries|battery|packs?|quarts?|stars?|GB|TB|MB|nits|lumens?|L\b|ml|gals?|%|x|x\b)/g;

const SPELLED_NUMBERS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
  forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

function parseNum(raw: string): number {
  return parseFloat(raw.replace(/,/g, ''));
}

function canonize(unit: string): { canonUnit: string; unitKey: string } | null {
  const key = unit.trim();
  if (!key) return { canonUnit: 'count', unitKey: '' };
  if (UNIT_TABLE[key]) return { canonUnit: `${UNIT_TABLE[key].family}:${UNIT_TABLE[key].canon}`, unitKey: key };
  const lower = key.toLowerCase();
  if (UNIT_TABLE[lower]) return { canonUnit: `${UNIT_TABLE[lower].family}:${UNIT_TABLE[lower].canon}`, unitKey: lower };
  // spelled-out unit words ("pounds", "inches") get normalized by regex alternation already
  return { canonUnit: `count:${lower}`, unitKey: key };
}

/**
 * Extract quantities from text. Also parses spelled numbers 0-100 followed by
 * a unit word ("six batteries", "two ports", "eighteen volts") so a writer
 * slipping words into the display script still gets checked.
 */
export function extractQuantities(text: string): Quantity[] {
  const out: Quantity[] = [];
  const seen = new Set<string>();
  const t = String(text || '');
  if (!t) return out;

  const push = (value: number, unit: string, raw: string) => {
    const c = canonize(unit);
    if (!c) return;
    const key = `${value}|${c.canonUnit}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ value, unit: unit.trim(), raw: raw.trim(), canonUnit: c.canonUnit });
  };

  // 1) numeric with optional unit
  let m: RegExpExecArray | null;
  COMPOUND_RE.lastIndex = 0;
  while ((m = COMPOUND_RE.exec(t)) !== null) {
    const value = parseNum(m[1]);
    if (!Number.isFinite(value)) continue;
    let unit = (m[2] || '').trim();
    // normalize spelled compound names captured by the alternation
    if (/^milliamp/i.test(unit)) unit = 'mAh';
    if (/^volt/i.test(unit)) unit = 'V';
    if (/^amp/i.test(unit)) unit = 'A';
    if (/^watt/i.test(unit)) unit = 'W';
    if (/^pound/i.test(unit)) unit = 'lb';
    if (/^ounce/i.test(unit)) unit = 'oz';
    if (/^gram/i.test(unit)) unit = 'g';
    if (/^meter/i.test(unit)) unit = 'm';
    if (/^inches/i.test(unit)) unit = 'in';
    if (/^inch/i.test(unit)) unit = 'in';
    if (/^(hours?|hrs?)$/i.test(unit)) unit = 'h';
    if (/^(minutes?|mins?)$/i.test(unit)) unit = 'min';
    if (/^(seconds?|secs?)$/i.test(unit)) unit = 's';
    if (/^ports?$/i.test(unit)) unit = 'port';
    if (/^(batteries|battery)$/i.test(unit)) unit = 'battery';
    if (/^packs?$/i.test(unit)) unit = 'pack';
    if (/^quarts?$/i.test(unit)) unit = 'quart';
    if (/^(stars?)$/i.test(unit)) unit = 'star';
    if (unit === 'x') {
      // "2x faster" → count 'times'
      push(value, '', `${m[1]}x`);
      continue;
    }
    if (unit === 'in"') unit = 'in';
    push(value, unit, m[0]);
  }

  // 2) plain integers with no unit ("12,000", "256")
  const plainRe = /(?:^|[\s(])(\d{1,3}(?:,\d{3})+|\d+)\b(?!\s*(?:ft-lbs|mAh|Ah|Wh|kW|GHz|MHz|kHz|°F|°C|dB|lbs?|pounds?|oz|kg|grams?|mm|cm|meters?|feet|foot|inches?|V|volts?|A|amps?|watts?|W|hours?|hrs?|minutes?|mins?|seconds?|secs?|years?|months?|days?|ports?|batteries|packs?|quarts?|stars?|GB|TB|MB|nits|lumens?|%))/g;
  while ((m = plainRe.exec(t)) !== null) {
    const value = parseNum(m[1]);
    if (!Number.isFinite(value)) continue;
    // Skip years 1900-2099 that look like years (they are checked as counts anyway — keep them;
    // model tokens are handled by the entity gate, not here).
    push(value, '', m[1]);
  }

  // 3) spelled numbers followed by a count-ish or physical unit word
  const spelledRe = /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\s+(volt|volts|amp|amps|watt|watts|hour|hours|minute|minutes|second|seconds|pound|pounds|ounce|ounces|inch|inches|port|ports|battery|batteries|pack|packs|year|years|day|days|month|months|quart|quarts|feet|foot|grams?|kg|mAh|Ah|GB|TB|MB|star|stars)\b/gi;
  while ((m = spelledRe.exec(t)) !== null) {
    const value = SPELLED_NUMBERS[m[1].toLowerCase()];
    if (value === undefined) continue;
    push(value, m[2], m[0]);
  }

  // 4) "an hour" / "a minute" (implicit 1)
  const implicitOneRe = /\b(?:a|an)\s+(hour|minute|second|day|week|month|year|port|battery|pack)\b/gi;
  while ((m = implicitOneRe.exec(t)) !== null) {
    push(1, m[1], m[0]);
  }

  // 5) unit separated from its number by ONE intervening model/brand token
  //    ("6 M18 batteries", "12 iPhone ports") so the number is still checked.
  const unitAlt = 'ft-lbs|in-lbs|mAh|Ah|Wh|kW|GHz|MHz|kHz|°F|°C|dB|lbs?|pounds?|ounces?|oz|kg|grams?|mm|cm|meters?|feet|foot|inches?|volts?|V|amps?|A|watts?|W|hours?|hrs?|minutes?|mins?|seconds?|secs?|years?|months?|days?|ports?|batteries|battery|packs?|quarts?|stars?|GB|TB|MB|nits|lumens?|%';
  const gapRe = new RegExp(`(\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?)\\s+(?:[A-Za-z]{1,5}\\d{1,6}[A-Z0-9-]{0,6}\\s+)(?:of\\s+)?(${unitAlt})\\b`, 'g');
  while ((m = gapRe.exec(t)) !== null) {
    const value = parseNum(m[1]);
    if (!Number.isFinite(value)) continue;
    push(value, m[2], m[0]);
  }

  return out;
}

/**
 * Compare two quantity lists for gate G1: every value in `sentence` must be
 * matched in `facts` with the same canon unit, value within ±1% (exact for counts).
 */
export function quantitiesMatch(
  sentenceQ: Quantity[],
  factQ: Quantity[]
): { ok: boolean; unmatched: Quantity[] } {
  const unmatched: Quantity[] = [];
  for (const q of sentenceQ) {
    const matched = factQ.some((f) => {
      if (f.canonUnit !== q.canonUnit) return false;
      if (q.canonUnit === 'count') {
        return f.value === q.value;
      }
      const tol = Math.max(Math.abs(q.value) * 0.01, 1e-9);
      return Math.abs(f.value - q.value) <= tol;
    });
    if (!matched) unmatched.push(q);
  }
  return { ok: unmatched.length === 0, unmatched };
}

/** Collect quantities from multiple fact texts, deduplicated. */
export function collectFactQuantities(texts: string[]): Quantity[] {
  const merged: Quantity[] = [];
  const seen = new Set<string>();
  for (const t of texts) {
    for (const q of extractQuantities(t)) {
      const key = `${q.value}|${q.canonUnit}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(q);
    }
  }
  return merged;
}
