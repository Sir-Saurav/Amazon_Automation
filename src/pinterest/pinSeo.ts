/**
 * Pinterest search copy (titles + descriptions), applied when a design is scheduled.
 *
 * Why (data from 2026-12-05): 428 pins → ~120 impressions. 37 titles were used 2-4 times, 63 titles were
 * generic 2-4 word phrases ("Winter Outfit Idea", "Wedding Guest Dress") and descriptions opened with a
 * product sentence instead of the phrase women type. Pinterest ranks a pin by the words in its title and
 * the first sentence of its description, and treats repeated near-identical affiliate pins as spam.
 *
 * Rules enforced here (code, not the AI):
 *  - Title 40-100 chars, never reused on the account, fixed casing ("New Year'S" → "New Year's").
 *  - Each design of a product gets a DIFFERENT angle (season search / how to style / feature / gift or
 *    occasion), so a product's pins target different searches instead of looking like copies.
 *  - Description: search phrase in the first sentence, real listing details (cleaned), one styling idea,
 *    sizes/colours, a concrete reason to tap, the affiliate disclosure, ≤ 3 hashtags. ≤ 500 chars of body.
 *  - Brand names from the listing never lead the copy (women search "sequin maxi dress", not the brand).
 */
import { boardByKey } from './brand';
import { activeThemes } from './seasonal';
import { buyerInfo, type PinPack } from './copyEngine';

const clean = (s: string) => String(s || '').replace(/\s+/g, ' ').trim();
const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with', 'vs', 'from']);
const ACRONYMS = new Set(['nye', 'diy', 'usa', 'uk', 'ny']);

/** Title Case that keeps "year's", "NYE", "V-Neck" right. */
export function fixCase(s: string): string {
  return clean(s).split(' ').map((w, i) => {
    const core = w.replace(/[^a-z]/gi, '').toLowerCase();
    if (ACRONYMS.has(core)) return w.replace(/[a-z]+/gi, (m) => m.toUpperCase());
    const lower = w.toLowerCase();
    if (i > 0 && SMALL.has(lower)) return lower;
    return lower.replace(/(^|-)([^a-z]*)([a-z])/g, (_, d, p, c) => d + p + c.toUpperCase());
  }).join(' ').replace(/'S\b/g, "'s");
}

const COLOR_RE = /\b(black|white|ivory|cream|beige|camel|brown|chocolate|coffee|mocha|tan|khaki|olive|sage|green|emerald|teal|navy|blue|burgundy|wine|red|pink|blush|rose|purple|lavender|lilac|grey|gray|charcoal|silver|gold|champagne|leopard|floral|plaid|striped)\b/i;
const MATERIAL_RE = /\b(velvet|satin|silk|sequin|sparkly|glitter|cable knit|knit|ribbed|wool|cashmere|linen|denim|faux leather|leather|fleece|sherpa|chiffon|lace|corduroy|tulle|mesh)\b/i;
const NOT_BRAND = new RegExp(`^(${['women', "women's", 'womens', 'ladies', 'long', 'short', 'oversized', 'casual', 'elegant', 'cozy', 'soft', 'classic', 'sexy', 'cute', 'chunky', 'formal'].join('|')})$`, 'i');

/** The listing's brand: first word of the Amazon title (Amazon titles start with the brand). */
function brandOf(pack: PinPack): string | null {
  const w = clean(pack.sourceTitle).split(' ')[0]?.replace(/[^a-z0-9&'-]/gi, '') || '';
  if (w.length < 3 || NOT_BRAND.test(w) || COLOR_RE.test(w) || MATERIAL_RE.test(w)) return null;
  return w;
}

/** "black sequin mesh maxi dress": colour + material + the product name, without the brand. */
export function descriptor(pack: PinPack): string {
  let name = clean(pack.shortName);
  const brand = brandOf(pack);
  if (brand) name = clean(name.replace(new RegExp(`\\b${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'ig'), ''));
  if (name.split(' ').length < 2) name = clean(`${name} ${pack.productType}`).replace(/\b(\w+) \1\b/i, '$1');
  // No colour words: the listing's "selected colour" and the gallery photos often disagree (a "Black Gold"
  // listing whose photos are green), and a title that contradicts the photo loses the click.
  const material = (pack.sourceTitle.match(MATERIAL_RE) || [])[0];
  const bits: string[] = [];
  if (material && !new RegExp(`\\b${material}\\b`, 'i').test(name)) bits.push(material.toLowerCase());
  return clean(`${bits.join(' ')} ${name}`).toLowerCase();
}

/** Search phrases women type, best first: active season keywords that fit the product, then pin + board keywords. */
export function searchPhrases(pack: PinPack, boardKey: string, now = new Date()): string[] {
  const type = pack.productType.toLowerCase();
  const board = boardByKey(boardKey);
  const out: string[] = [];
  for (const t of activeThemes(now)) {
    if (t.boards?.includes(boardKey) || t.boards?.some((b) => pack.boards.includes(b))) out.push(...t.keywords);
  }
  for (const p of pack.pins) out.push(...(p.keywords || []));
  if (board && !board.match.includes('*')) out.push(board.name.replace(/ & .*/, ''));
  out.push(`${type} outfit ideas`, `${type} outfit`, 'outfit ideas for women');
  const seen = new Set<string>();
  return out.map((k) => clean(k).toLowerCase()).filter((k) => k.length >= 6 && k.length <= 48 && !/amazon|must have/.test(k) && !seen.has(k) && !!seen.add(k));
}

const FEATURE_RE = /\b(pockets?|v[- ]neck|square neck|turtleneck|mock neck|high waist(?:ed)?|wrap|tie waist|puff sleeves?|long sleeves?|bell sleeves?|slit|smocked|stretchy|lined|button[- ]down|half zip|hooded|cropped|wide leg|a[- ]line|bodycon|backless|off the shoulder|one shoulder)\b/i;

function featureOf(pack: PinPack): string | null {
  const all = `${pack.sourceTitle} ${pack.details.map((d) => `${d.headline} ${d.sub}`).join(' ')}`;
  const m = all.match(FEATURE_RE);
  if (!m) return null;
  const f = m[0].toLowerCase().replace(/-/g, ' ');
  if (f === 'a line') return 'a-line silhouette';
  if (f === 'v neck') return 'v-neck';
  return f;
}

/**
 * A unique, specific title. `variant` (the design's copy index) picks the ANGLE, so a product's designs
 * reach different searches: 0 season search, 1 how to style, 2 feature-led, 3 occasion list.
 */
export function seoTitle(pack: PinPack, variant: number, boardKey: string, used: Iterable<string> = []): string {
  const taken = new Set([...used].map((t) => clean(t).toLowerCase()));
  const phrases = searchPhrases(pack, boardKey);
  const d = descriptor(pack);
  const type = pack.productType.toLowerCase();
  const occ = pack.styling.map((s) => s.occasion.toLowerCase());
  const feat = featureOf(pack);
  const k = (i: number) => phrases[i % Math.max(1, phrases.length)] || `${type} outfit ideas`;
  const angles: string[][] = [
    [`${k(0)}: ${d}`, `${k(0)} with a ${d}`, `${k(1)}: ${d}`],
    [`How to Style a ${d}: ${occ.slice(0, 3).join(', ') || 'everyday'} outfit ideas`, `${d} outfit ideas for ${occ.slice(0, 2).join(' & ') || 'every day'}`, `3 ways to wear a ${d}`],
    feat ? [`${d} with ${feat.replace(/^(long|bell|puff) sleeves?$/, '$1 sleeves')} for women | ${k(2)}`, `the ${feat} ${type} everyone is saving: ${d}`] : [`${d} for women | ${k(2)}`, `${k(2)} idea: ${d}`],
    [`${d} for ${occ.slice(0, 2).join(' and ') || 'everyday'}: ${k(3)}`, `${k(3)}: ${d} styled for ${occ[0] || 'every day'}`],
  ];
  const order = [variant % 4, (variant + 1) % 4, (variant + 2) % 4, (variant + 3) % 4];
  const candidates = order.flatMap((a) => angles[a]);
  for (let i = 4; i < phrases.length && i < 10; i++) candidates.push(`${k(i)}: ${d}`);
  for (const c of candidates) {
    let t = fixCase(c);
    if (t.length > 100) t = t.slice(0, 100).replace(/\s+\S*$/, '').replace(/[:|&,-]\s*$/, '');
    if (t.length >= 40 && !taken.has(t.toLowerCase())) return t;
  }
  let n = 2;
  const base = fixCase(`${k(0)}: ${d}`).slice(0, 88);
  while (taken.has(`${base} (look ${n})`.toLowerCase())) n++;
  return `${base} (Look ${n})`;
}

const sentence = (s: string) => { const t = clean(s).replace(/[,;:]$/, ''); return /[.!?]$/.test(t) ? t : `${t}.`; };
const lc1 = (s: string) => (s && !/^[A-Z]{2,}\b/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const uc1 = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Listing text → readable: drops "CHIC DESIGN:" prefixes, raw fabric codes, shouting. */
export function tidyDetail(s: string): string | null {
  let t = clean(s).replace(/^[A-Z][A-Z &/-]{2,30}:\s*/, '').replace(/^[A-Za-z ]{2,20}:\s*(?=[A-Z])/, '');
  if (/shell\s*\d|\d+\s*%.*\d+\s*%/i.test(t) && t.length > 40) return null; // raw composition codes
  if (t.replace(/[^A-Z]/g, '').length > t.replace(/[^a-z]/g, '').length) t = t.toLowerCase();
  if (t.length < 8 || /^(fabric type|care instructions?|origin|closure type)$/i.test(t)) return null;
  return uc1(t);
}

export const PIN_DISCLOSURE = 'Affiliate link: as an Amazon Associate I earn from qualifying purchases.';

function tidyColors(raw: string[] = []): string[] {
  const out: string[] = [];
  for (const r of raw) {
    const c = clean(String(r).replace(/^[A-Z0-9]{1,3}[#-]/i, '').replace(/[-_ ]\d+$/, '').replace(/[-_]+/g, ' ')).toLowerCase();
    if (c.length >= 3 && c.length <= 24 && !/^\d+$/.test(c) && !out.includes(c)) out.push(c);
  }
  return out;
}

const occasionText = (o: string) => (ACRONYMS.has(o.toLowerCase()) ? o.toUpperCase() : o.toLowerCase());

export function seoDescription(pack: PinPack, variant: number, title: string, boardKey: string, link: string, linkInDescription = true): string {
  const phrases = searchPhrases(pack, boardKey);
  const lead = phrases.find((k) => title.toLowerCase().includes(k)) || phrases[variant % Math.max(1, phrases.length)] || `${pack.productType} outfit ideas`;
  const info = buyerInfo(pack);
  const d = descriptor(pack);
  const det = pack.details.map((x) => ({ h: tidyDetail(x.headline), s: tidyDetail(x.sub) })).filter((x) => x.h && x.s) as { h: string; s: string }[];
  const a = det[variant % Math.max(1, det.length)];
  const b = det.length > 1 ? det[(variant + 1) % det.length] : undefined;
  const st = pack.styling[variant % Math.max(1, pack.styling.length)];
  const parts: string[] = [sentence(`${uc1(lead)} idea: the ${d}`)];
  if (a) parts.push(sentence(`${a.h}: ${lc1(a.s)}`));
  if (b) parts.push(sentence(`${b.h}: ${lc1(b.s)}`));
  if (st) parts.push(sentence(`For ${occasionText(st.occasion)}, ${lc1(clean(st.line))}`));
  const colors = tidyColors(info.colors);
  const avail: string[] = [];
  if (info.sizeRange) avail.push(`sizes ${info.sizeRange.replace(/\s*–\s*/, ' to ')}`);
  if (colors.length > 1) avail.push(`${colors.length} colours`);
  parts.push(avail.length ? `Comes in ${avail.join(' and ')}. Tap the link to see every colour, the size chart and today's price on Amazon.` : `Tap the link to see the size chart, reviews and today's price on Amazon.`);
  let body = parts.join(' ');
  if (body.length > 500) body = body.slice(0, 500).replace(/\s+\S*$/, '').replace(/[,;:]$/, '') + '.';
  const typeTag = (descriptor(pack).match(MATERIAL_RE) ? `${(descriptor(pack).match(MATERIAL_RE) || [''])[0]} ${pack.productType}` : pack.productType);
  const tags = Array.from(new Set([lead, typeTag, 'outfit ideas'].map((t) => `#${t.toLowerCase().replace(/[^a-z0-9]/g, '')}`))).slice(0, 3).join(' ');
  return [body, linkInDescription && link ? `Shop it here: ${link}` : '', PIN_DISCLOSURE, tags].filter(Boolean).join('\n').slice(0, 800);
}
