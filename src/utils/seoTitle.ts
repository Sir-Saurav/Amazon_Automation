/**
 * seoTitle.ts — search names and YouTube titles that people actually search for.
 *
 * YouTube ranks a product video on what shoppers type: "<brand model> review", "<brand model>
 * <product type>", "best <product type> under $X", "<a> vs <b>". So every title:
 *  - starts with the clean search name ("ASUS Vivobook Go 15 Laptop", never "Lenovo 2027" or "SAMSUNG Gadget"),
 *  - names the product type (the word people search with),
 *  - adds ONE concrete hook from the listing (a number, the buyer, or the honest question),
 *  - stays 40-60 characters so it is not cut off on phones,
 *  - never claims testing, never hypes, never shouts.
 * AI (Z.ai GLM first) proposes candidates; code scores them and keeps the best valid one.
 */
import { analyzeHeadSegment, classifyProduct, PRODUCT_TYPES } from './productFilter';

// Patterns that are product NAMES (kept in the search name), not generic product nouns.
const MODEL_NAME_PATTERNS = new Set([
  'macbook', 'macbook air', 'macbook pro', 'ipad', 'ipad air', 'ipad pro', 'ipad mini', 'kindle', 'kindle paperwhite', 'kindle scribe',
  'airpods', 'airpods pro', 'airpods max', 'echo dot', 'echo pop', 'echo studio', 'echo show', 'nest hub', 'homepod', 'fire tv stick',
  'fire tv cube', 'roku', 'roku express', 'chromecast', 'apple tv 4k', 'apple watch', 'galaxy watch', 'pixel watch', 'galaxy tab',
  'fire tablet', 'fire hd', 'iphone', 'pixel', 'imac', 'mac mini', 'mac studio', 'fitbit', 'garmin watch', 'thinkpad', 'ideapad',
  'vivobook', 'zenbook', 'inspiron', 'xps', 'omnibook', 'elitebook', 'probook', 'latitude', 'galaxy book', 'surface laptop',
  'surface pro', 'rog strix', 'rog zephyrus', 'tuf gaming', 'legion', 'loq', 'nitro', 'predator helios', 'aspire', 'swift', 'victus',
  'pavilion', 'envy', 'spectre', 'yoga', 'thinkbook', 'gram', 'studio display', 'chromebook plus',
]);

const ACRONYMS: Record<string, string> = {
  asus: 'ASUS', hp: 'HP', lg: 'LG', msi: 'MSI', jbl: 'JBL', aoc: 'AOC', tcl: 'TCL', dji: 'DJI', rog: 'ROG', tuf: 'TUF', benq: 'BenQ',
  ssd: 'SSD', hdd: 'HDD', pc: 'PC', tv: 'TV', usb: 'USB', sd: 'SD', microsd: 'microSD', nvme: 'NVMe', wifi: 'WiFi', 'wi-fi': 'Wi-Fi',
  oled: 'OLED', qled: 'QLED', led: 'LED', anc: 'ANC', gps: 'GPS', ai: 'AI', xps: 'XPS', loq: 'LOQ', ps5: 'PS5', '4k': '4K', '2k': '2K',
  '5k': '5K', '8k': '8K', ip68: 'IP68', ip67: 'IP67', rgb: 'RGB', av: 'AV', dac: 'DAC', kvm: 'KVM', nas: 'NAS', ewin: 'EWIN',
  gopro: 'GoPro', ipad: 'iPad', iphone: 'iPhone', imac: 'iMac', macbook: 'MacBook', airpods: 'AirPods', homepod: 'HomePod',
  playstation: 'PlayStation', xbox: 'Xbox', anker: 'Anker', ugreen: 'UGREEN',
};

// Words that describe, but don't name, the product (dropped from the search name).
const DESCRIPTOR_WORDS = new Set([
  'new', 'newest', 'latest', 'upgraded', 'updated', 'official', 'original', 'genuine', 'premium', 'portable', 'wireless', 'wired',
  'bluetooth', 'smart', 'fast', 'slim', 'thin', 'ultra-thin', 'ultra-slim', 'lightweight', 'light', 'compact', 'mini-size', 'essential',
  'fhd', 'hd', 'uhd', 'qhd', 'wqhd', 'oled', 'qd-oled', 'ips', 'va', 'led', 'lcd', 'touchscreen', 'touch', 'full', 'display', 'screen',
  'inch', 'inches', 'in', '-inch', 'class', 'with', 'and', 'for', 'the', 'a', 'of', 'by', 'model', 'version', 'edition', 'black', 'white',
  'silver', 'gray', 'grey', 'blue', 'red', 'pink', 'green', 'gold', 'midnight', 'graphite', 'pack', 'count', 'pcs', 'set', 'kit', 'usb-c',
  'usb', 'c', 'type-c', 'type', 'high', 'performance', 'professional', 'pro-grade', 'home', 'office', 'business', 'everyday', 'travel',
  'outdoor', 'indoor', 'kids', 'adults', 'men', 'women', 'certified', 'renewed', 'refurbished', 'electronics', 'store', 'brand',
  'ai', 'copilot+', 'copilot', 'powered', 'active', 'wuhd', '5k2k', 'curved', 'rapid', 'frameless', 'borderless', 'handheld', 'universal', 'hybrid', 'next', 'gen',
]);
/** Names people already search on their own: no product noun added ("MacBook Pro", not "MacBook Pro Laptop"). */
const ICONIC = /\b(macbook|ipad|airpods|kindle|echo (dot|pop|show|studio)|apple watch|iphone|imac|mac mini|mac studio|homepod|fire tv|galaxy watch|pixel watch|galaxy tab|chromecast|roku)\b/i;
const SPEC_TOKEN = /^(?:\d+(?:\.\d+)?(?:"|”|“|''|-?inch(?:es)?|in|gb|tb|mb|w|wh|mah|hz|ghz|mm|cm|ft|pa|v|nits|mp|p|k|x|%)|\d{1,4}x\d{1,4}|(?:19|20)\d{2}|\d+-in-\d+|\d+-pack|\d+pcs)$/i;

function niceCase(tok: string, first: boolean): string {
  const lower = tok.toLowerCase();
  if (ACRONYMS[lower]) return ACRONYMS[lower];
  if (/^i[3579](?:-|$)/i.test(tok)) return lower; // Intel "i5-14400"
  if (/\d/.test(tok)) return tok.toUpperCase() === tok ? tok : tok.replace(/^[a-z]/, c => c.toUpperCase()); // model codes keep their form
  if (tok === tok.toUpperCase() && tok.length > 4) return tok.charAt(0) + tok.slice(1).toLowerCase(); // SAMSUNG -> Samsung
  if (tok === lower && (first || tok.length > 2)) return tok.charAt(0).toUpperCase() + tok.slice(1);
  return tok;
}

function titleCasePhrase(p: string): string {
  return p.split(/\s+/).filter(Boolean).map((w, i) => niceCase(w, i === 0)).join(' ');
}

/** Same segmentation as productFilter.titleSegments, but keeping the original letter case. */
function caseSegments(title: string): string[] {
  let t = ` ${String(title || '')} `
    .replace(/[™®©]/g, '')
    .replace(/[‐-―]/g, '-')
    .replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}|【[^】]*】/g, ' ')
    .replace(/\b2[\s-]in[\s-]1\b/gi, ' ')
    .replace(/\s+/g, ' ');
  t = t.replace(/^\s*amazon\.com\s*:\s*/i, ' ').replace(/\sw\//gi, ' with ');
  return t.split(/,|\s-\s|\s–\s|\s\|\s|;|:\s|\s(?:with|for|w\/|compatible|featuring|including|includes|up to|powered by|built for|designed for)\s/i)
    .map(s => s.trim()).filter(Boolean);
}

const singularOf = (typeId: string | null): string => {
  const map: Record<string, string> = {
    laptop: 'Laptop', chromebook: 'Chromebook', desktop: 'Desktop PC', monitor: 'Monitor', portable_monitor: 'Portable Monitor', tv: 'TV',
    projector: 'Projector', soundbar: 'Soundbar', speaker: 'Speaker', amplifier: 'Amplifier', streaming: 'Streaming Stick',
    smart_display: 'Smart Display', security: 'Security Camera', smart_home: 'Smart Home Device', networking: 'Router', earbuds: 'Earbuds',
    headphones: 'Headphones', wearable: 'Smartwatch', tablet: 'Tablet', phone: 'Phone', power: 'Charger', webcam: 'Webcam',
    microphone: 'Microphone', camera: 'Camera', drone: 'Drone', gimbal: 'Gimbal', stream_gear: 'Streaming Gear', storage: 'SSD',
    printer: 'Printer', office_gear: 'Desk Gear',
  };
  return (typeId && map[typeId]) || '';
};

export function pluralNoun(noun: string): string {
  if (!noun) return 'Gadgets';
  if (/(earbuds|headphones|speakers|glasses)$/i.test(noun)) return noun;
  if (/(PC|TV|SSD)$/.test(noun)) return `${noun}s`;
  if (/(s|x|ch|sh)$/i.test(noun)) return `${noun}es`;
  if (/[^aeiou]y$/i.test(noun)) return `${noun.slice(0, -1)}ies`;
  return `${noun}s`;
}

export interface SearchName {
  /** Brand + model, e.g. "ASUS Vivobook Go 15". */
  base: string;
  /** Product type people search with, e.g. "Laptop", "Power Bank". */
  noun: string;
  /** base + noun unless the base already says it, e.g. "ASUS Vivobook Go 15 Laptop". */
  full: string;
}

/** Clean, searchable product name from an Amazon title. */
export function searchName(amazonTitle: string): SearchName {
  const segs = caseSegments(amazonTitle);
  let seg = segs[0] || String(amazonTitle || '').slice(0, 60);
  let analysis = analyzeHeadSegment(seg.toLowerCase());
  if (!analysis.head && segs[1]) {
    const a2 = analyzeHeadSegment(segs[1].toLowerCase());
    // "Brand Model - Wireless Mouse": name from segment 1, noun from segment 2.
    if (a2.head) analysis = { ...a2, nameFromOther: seg } as any;
  }
  const cls = classifyProduct(amazonTitle);
  const head = analysis.head;
  const lowerSeg = analysis.segment; // " lower segment "
  const origSeg = ` ${(analysis as any).nameFromOther ? segs[1] : seg} `;

  // Noun: the head phrase (plus an adjacent type word before it: "laptop charger").
  let noun = '';
  if (head && head.kind === 'type' && !MODEL_NAME_PATTERNS.has(head.pattern)) {
    const prev = analysis.hits.filter(h => h.end <= head.start && h.kind === 'type' && !MODEL_NAME_PATTERNS.has(h.pattern)).pop();
    // Prefix only a different kind of product word ("laptop charger"), not a synonym ("copilot+ pc laptop").
    const start = prev && prev.id !== head.id && lowerSeg.slice(prev.end, head.start).trim() === '' ? prev.start : head.start;
    noun = titleCasePhrase(origSeg.slice(start, head.end).trim());
  }
  if (!noun && head?.kind !== 'accessory' && cls.confidence === 'high') noun = singularOf(cls.typeId);

  // Name tokens: everything before the first generic (non-name) type word.
  const firstGeneric = analysis.hits.find(h => h.kind === 'type' && !MODEL_NAME_PATTERNS.has(h.pattern));
  // "msi - MAG 272FB ... Gaming Monitor": brand from segment 1, model from segment 2.
  const ownRegion = origSeg.slice(0, firstGeneric ? firstGeneric.start : origSeg.length);
  const nameRegion = (analysis as any).nameFromOther ? ` ${(analysis as any).nameFromOther} ${ownRegion} ` : ownRegion;
  const rawTokens = nameRegion.trim().split(/\s+/).filter(Boolean);
  const kept: string[] = [];
  for (let i = 0; i < rawTokens.length; i++) {
    const rawTok = rawTokens[i];
    const tok = rawTok.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9+]+$/g, '');
    if (!tok) continue;
    const low = tok.toLowerCase();
    const next = (rawTokens[i + 1] || '').toLowerCase();
    if (SPEC_TOKEN.test(rawTok) || SPEC_TOKEN.test(tok)) continue;
    if (/^\d+(\.\d+)?$/.test(tok) && /^(-?inch|inches|in|"|”)/.test(next)) continue; // "15.6 inch"
    if (DESCRIPTOR_WORDS.has(low) && kept.length > 0) continue;
    if (DESCRIPTOR_WORDS.has(low) && kept.length === 0 && i > 0) continue;
    kept.push(tok);
    if (kept.length >= 5) break;
  }
  // Keep names short enough for a title: brand + model, at most 4 words / ~30 characters.
  while (kept.length > 2 && (kept.length > 4 || kept.join(' ').length > 30)) kept.pop();
  let base = kept.map((t, i) => niceCase(t, i === 0)).join(' ').trim();

  // Brand only ("HP", "Dell"): add the defining size or chip so the name is specific.
  if (base.split(' ').length < 2) {
    const size = String(amazonTitle).match(/(\d{2}(?:\.\d)?)\s*(?:"|”|''|-?\s?inch)/i);
    const chip = String(amazonTitle).match(/\b(core\s(?:ultra\s)?[i3579](?:-\d{4,5}\w*)?|core\s[3579]|ryzen\s[3579](?:\s\d{4}\w*)?|celeron\s?\w*|snapdragon\s\w+|m[1-5](?:\s(?:pro|max))?\schip)\b/i);
    const extra = chip ? titleCasePhrase(chip[1]) : size ? `${size[1]}-Inch` : '';
    base = [base || niceCase(rawTokens[0] || '', true), extra].filter(Boolean).join(' ').trim();
  }
  const baseLower = base.toLowerCase();
  const nounLower = noun.toLowerCase();
  const full = !noun || ICONIC.test(base) || baseLower.endsWith(nounLower) || baseLower.includes(` ${nounLower}`) ? base : `${base} ${noun}`;
  return { base, noun, full: full.replace(/\s+/g, ' ').trim() };
}

// ── Hooks from the listing facts ───────────────────────────────────────────

const HOOK_PATTERNS: { re: RegExp; fmt: (m: RegExpMatchArray) => string }[] = [
  { re: /(\d+(?:\.\d+)?)\s*-?\s*(?:hours?|hrs?)\b[^.]{0,25}\bbattery|battery[^.]{0,30}?(\d+(?:\.\d+)?)\s*-?\s*(?:hours?|hrs?)\b/i, fmt: m => `${m[1] || m[2]}-Hour Battery` },
  { re: /(\d{1,3})\s?gb\s+(?:of\s+)?(?:ddr\d\w*\s+|lpddr\d\w*\s+|unified\s+)?(?:ram|memory)\b/i, fmt: m => `${m[1]}GB RAM` },
  { re: /(\d{1,2})\s?tb\b/i, fmt: m => `${m[1]}TB Storage` },
  { re: /(\d{3,4})\s?gb\s+(?:ssd|storage|nvme)/i, fmt: m => `${m[1]}GB SSD` },
  { re: /(\d{2,3})\s?hz\b/i, fmt: m => `${m[1]}Hz` },
  { re: /(\d{4,6})\s?mah\b/i, fmt: m => `${Number(m[1]).toLocaleString('en-US')}mAh` },
  { re: /(\d{2,4})\s?w(?:att)?s?\b(?!\w)/i, fmt: m => `${m[1]}W` },
  { re: /\b(\d(?:\.\d{1,2})?)\s?(?:lbs?|pounds)\b/i, fmt: m => `${m[1]} lb` },
  { re: /\bip(6[5-8]|5[45])\b/i, fmt: m => `IP${m[1]}` },
  { re: /\b(4k|8k|5k)\b/i, fmt: m => m[1].toUpperCase() },
  { re: /(\d{1,3})\s?(?:mp|megapixels?)\b/i, fmt: m => `${m[1]}MP` },
];

export function listingHooks(facts: string[]): string[] {
  const out: string[] = [];
  const text = facts.join(' . ');
  for (const h of HOOK_PATTERNS) {
    const m = text.match(h.re);
    if (m) {
      const s = h.fmt(m).replace(/\s+/g, ' ').trim();
      if (s && !out.includes(s)) out.push(s);
    }
    if (out.length >= 4) break;
  }
  return out;
}

// ── Scoring ──────────────────────────────────────────────────────────────────

const HYPE = /\b(perfect|best ever|insane|crazy|mind[- ]?blowing|game[- ]?changer|unbelievable|shocking|must[- ]have|ultimate|killer|beast|amazing|incredible|you won'?t believe|honest(?:ly)? the best)\b/i;
const FALSE_CLAIMS = /\b(tested|testing|hands[- ]on|i used|we used|after \d+ (?:days|weeks|months)|benchmark(?:ed|s)?|lab|unboxing|long[- ]term)\b/i;
const VAGUE = /\b(smooth performance|everyday tasks|right for you\??|great value|solid choice|for everyone|explained|what you need to know)\b/i;

export interface TitleContext { name: SearchName; hooks: string[]; year: number; priceCap?: number | null }

export function scoreTitle(t: string, ctx: TitleContext): number {
  const title = t.trim();
  if (!title || title.length > 70 || title.length < 25) return -100;
  if (HYPE.test(title) || FALSE_CLAIMS.test(title) || /!!|\$\s?\d{3,}\.\d\d/.test(title)) return -100;
  if (/\bis the [\d.]+\s?(?:lb|lbs|oz|kg|g)\b/i.test(title)) return -100; // "Is the 1.61 lb Worth It?"
  if ((title.match(/\b[A-Z]{5,}\b/g) || []).filter(w => !ctx.name.full.toUpperCase().includes(w)).length > 0) return -100;
  const lower = title.toLowerCase();
  const base = ctx.name.base.toLowerCase();
  let s = 0;
  if (lower.startsWith(ctx.name.full.toLowerCase())) s += 34;
  else if (lower.startsWith(base)) s += 28;
  else if (lower.indexOf(base) > -1 && lower.indexOf(base) <= 12) s += 14; // "Is the X worth it"
  else return -100; // the search name must be in the title
  if (ctx.name.noun && lower.includes(ctx.name.noun.toLowerCase())) s += 12;
  if (/\breview\b/i.test(title)) s += 8;
  if (/\?|\bworth it\b|\bvs\.?\b|\bbefore you buy\b|\bwho should\b|\bskip\b/i.test(title)) s += 6;
  const digitsBeyondName = title.slice(Math.min(title.length, ctx.name.full.length)).match(/\d/);
  if (digitsBeyondName) s += 9;
  if (ctx.hooks.some(h => lower.includes(h.toLowerCase()))) s += 5;
  if (title.length >= 45 && title.length <= 60) s += 10;
  else if (title.length >= 38 && title.length <= 64) s += 5;
  if (VAGUE.test(title)) s -= 8;
  return s;
}

/** Deterministic, always-valid titles built from the name and the listing hooks. */
export function templateTitles(ctx: TitleContext): string[] {
  const { full } = ctx.name;
  const [h1, h2] = ctx.hooks;
  // "Is the 1.61 lb Worth It?" reads wrong: only feature hooks (battery, RAM, storage, Hz…) fit that line.
  const featureHook = ctx.hooks.find(h => !/ lb$|^IP\d/.test(h));
  const out = [
    h1 && h2 ? `${full} Review: ${h1} & ${h2}` : '',
    featureHook ? `${full} Review: Is the ${featureHook} Worth It?` : '',
    h1 ? `${full} Review: ${h1}, Pros & Cons` : '',
    ctx.priceCap ? `${full} Review: Best Pick Under $${ctx.priceCap}?` : '',
    `${full} Review: Who Should Buy It?`,
    `${full} Review: Buy or Skip in ${ctx.year}?`,
    `${full}: Honest Pros & Cons Before You Buy`,
  ];
  return out.filter(Boolean);
}

/** Best title: AI candidates + templates, scored; ties keep the AI wording. */
export function pickBestTitle(aiCandidates: string[], ctx: TitleContext): { title: string; score: number; all: { t: string; s: number }[] } {
  const clean = (t: string) => String(t || '').replace(/["“”]/g, '').replace(/\s+/g, ' ').replace(/\s+([?:,!])/g, '$1').trim().replace(/[.]+$/, '');
  const pool = [...aiCandidates.map(clean), ...templateTitles(ctx)].filter(Boolean);
  const scored = Array.from(new Set(pool)).map(t => ({ t, s: scoreTitle(t, ctx) })).sort((a, b) => b.s - a.s);
  const best = scored[0] && scored[0].s > 0 ? scored[0] : { t: templateTitles(ctx).slice(-3)[0], s: 0 };
  return { title: best.t, score: best.s, all: scored };
}

/** Shorts: "<Name>: <short hook> #shorts" (name + type first, <= 70 chars before the tag). */
export function shortsTitle(name: SearchName, hook: string, hooks: string[]): string {
  const suffix = ' #shorts';
  let payoff = String(hook || '').replace(/\s+/g, ' ').replace(/[.!]+$/, '').replace(/^(so|and|but|okay|ok),?\s+/i, '').trim();
  const nameRe = new RegExp(name.base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  payoff = payoff.replace(nameRe, 'it').replace(/\s+/g, ' ').trim();
  const room = 70 - name.full.length - 2;
  const fits = (p: string) => p.split(' ').length >= 4 && p.length <= room && !HYPE.test(p) && !FALSE_CLAIMS.test(p);
  if (!fits(payoff)) {
    const alts = [hooks[0] ? `${hooks[0]}, Worth It?` : '', hooks[0] && hooks[1] ? `${hooks[0]} + ${hooks[1]}` : '', 'Worth It? Quick Verdict', 'Buy or Skip?'];
    payoff = alts.find(a => a && a.length <= room) || 'Buy or Skip?';
  }
  return `${name.full}: ${payoff.charAt(0).toUpperCase()}${payoff.slice(1)}${suffix}`;
}

/** Product type for buying guides ("Soundbars"), from the classifier when keyword rules fail. */
export function guideNounFromTitles(titles: string[]): { type: string; typePlural: string } | null {
  const counts = new Map<string, number>();
  for (const t of titles) {
    const n = searchName(t).noun;
    if (n) counts.set(n, (counts.get(n) || 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!best || best[1] < Math.ceil(titles.length / 2)) {
    // Mixed nouns: fall back to the shared type label ("Power banks, chargers & batteries" -> first word group).
    const ids = titles.map(t => classifyProduct(t).typeId).filter(Boolean) as string[];
    const id = ids.sort((a, b) => ids.filter(x => x === b).length - ids.filter(x => x === a).length)[0];
    const noun = singularOf(id || null);
    return noun ? { type: noun, typePlural: pluralNoun(noun) } : null;
  }
  return { type: best[0], typePlural: pluralNoun(best[0]) };
}

export { PRODUCT_TYPES };
