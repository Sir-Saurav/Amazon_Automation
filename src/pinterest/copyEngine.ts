/**
 * Pinterest copy engine (BelleBliss).
 *
 * 1. Code extracts atomic, quotable FACTS from the scraped listing (fabric, fit, features, care,
 *    occasions, what reviewers say). Nothing else counts as true.
 * 2. One AI call writes the video overlays (hooks, detail lines, styling ideas) and 4 SEO pin copy
 *    variants, citing fact ids. Styling pairings ("with white sneakers") are opinion and allowed.
 * 3. Code gates every line: numbers, fabrics and product features must appear in the listing;
 *    banned words, prices and length limits are enforced. Failing lines are dropped and replaced
 *    from the fact list, so a pack is ALWAYS produced (no AI → deterministic fallback pack).
 */
import { BANNED_WORDS, BOARDS, DISCLOSURE, BRAND, PALETTES, paletteForProduct, type PaletteKey } from './brand';
import { seasonalKeywords, EVERGREEN_KEYWORDS } from './seasonal';

export interface ScrapedFashion {
  productTitle: string;
  featureBullets?: string[];
  specsList?: string[];
  productDescription?: string;
  reviewsSummary?: string;
  userReviewSnippets?: string[];
  mainImages?: { src: string; alt?: string }[];
  customerPhotos?: { src: string }[];
}

export type FactKind = 'fabric' | 'fit' | 'feature' | 'care' | 'occasion' | 'review' | 'other';
export interface Fact { id: string; text: string; kind: FactKind }

export interface DetailLine { headline: string; sub: string; factIds: string[] }
export interface StylingLine { occasion: string; line: string }

export interface PinCopy {
  title: string;
  description: string;     // final text incl. disclosure + hashtags
  altText: string;
  keywords: string[];
}

export interface PinPack {
  id: string;
  asin?: string;
  sourceTitle: string;
  link: string;
  createdAt: string;
  productType: string;
  shortName: string;
  palette: PaletteKey;
  facts: Fact[];
  hooks: string[];
  details: DetailLine[];
  styling: StylingLine[];
  endLine: string;
  pins: PinCopy[];
  boards: string[];
  hashtags: string[];
  warnings: string[];
  source: 'ai' | 'fallback';
}

// ── Lexicons for grounding ────────────────────────────────────────────────────────────────────
const FABRICS = ['cotton', 'linen', 'polyester', 'spandex', 'elastane', 'silk', 'satin', 'wool', 'cashmere', 'rayon', 'viscose',
  'denim', 'leather', 'faux leather', 'vegan leather', 'suede', 'chiffon', 'lace', 'velvet', 'modal', 'nylon', 'fleece', 'sherpa',
  'acrylic', 'bamboo', 'tencel', 'lyocell', 'mesh', 'tulle', 'corduroy', 'tweed', 'jersey', 'crepe', 'organza', 'sequin', 'faux fur',
  'merino', 'mohair', 'angora', 'chambray', 'gauze', 'muslin', 'twill', 'canvas', 'neoprene', 'pu'];
const FEATURES = ['pocket', 'pockets', 'zipper', 'zip', 'button', 'buttons', 'lined', 'lining', 'adjustable', 'drawstring', 'belt', 'belted',
  'tie', 'slit', 'elastic', 'smocked', 'ruffle', 'pleated', 'wrap', 'hood', 'hooded', 'padded', 'built-in bra', 'removable', 'reversible',
  'waterproof', 'water resistant', 'wrinkle', 'breathable', 'moisture', 'uv', 'upf', 'thermal', 'insulated', 'stretch', 'stretchy',
  'machine wash', 'hand wash', 'dry clean', 'non-slip', 'squat proof', 'opaque', 'see-through', 'sheer', 'tummy control', 'shapewear',
  'high waisted', 'high waist', 'plus size', 'petite', 'tall', 'maternity'];

const PRODUCT_TYPES: Array<[RegExp, string]> = [
  [/jumpsuit/i, 'jumpsuit'], [/romper/i, 'romper'], [/bodysuit/i, 'bodysuit'],
  [/sweater dress/i, 'sweater dress'], [/maxi dress/i, 'maxi dress'], [/midi dress/i, 'midi dress'], [/mini dress/i, 'mini dress'],
  [/slip dress/i, 'slip dress'], [/wrap dress/i, 'wrap dress'], [/shirt dress/i, 'shirt dress'], [/sundress/i, 'sundress'],
  [/\bgown\b/i, 'gown'], [/\bdress(es)?\b/i, 'dress'],
  [/two piece|2 piece|matching set|lounge set|tracksuit|\bset\b/i, 'two-piece set'],
  [/cardigan/i, 'cardigan'], [/turtleneck/i, 'turtleneck sweater'], [/sweater|pullover|jumper/i, 'sweater'],
  [/hoodie/i, 'hoodie'], [/sweatshirt/i, 'sweatshirt'], [/shacket|shirt jacket/i, 'shacket'],
  [/blazer/i, 'blazer'], [/trench/i, 'trench coat'], [/puffer/i, 'puffer jacket'], [/\bcoat\b/i, 'coat'], [/jacket/i, 'jacket'],
  [/wide leg jeans|wide-leg jeans/i, 'wide-leg jeans'], [/jeans|denim pants/i, 'jeans'], [/leggings/i, 'leggings'],
  [/joggers?/i, 'joggers'], [/wide leg pants|wide-leg pants|palazzo/i, 'wide-leg pants'], [/trousers|dress pants/i, 'trousers'],
  [/\bpants\b/i, 'pants'], [/shorts/i, 'shorts'], [/skort/i, 'skort'], [/skirt/i, 'skirt'],
  [/blouse/i, 'blouse'], [/button down|button-down|button up/i, 'button-down shirt'], [/tank top|\btank\b|cami/i, 'tank top'],
  [/t-shirt|tee\b|tees\b/i, 't-shirt'], [/crop top/i, 'crop top'], [/tunic/i, 'tunic'], [/\btops?\b|shirt/i, 'top'],
  [/sports bra/i, 'sports bra'], [/swimsuit|bikini|one piece swim/i, 'swimsuit'], [/cover up|cover-up/i, 'swim cover-up'],
  [/pajama|pyjama|sleepwear/i, 'pajama set'], [/boots?\b/i, 'boots'], [/sneakers?/i, 'sneakers'], [/sandals?/i, 'sandals'],
  [/heels|pumps/i, 'heels'], [/handbag|purse|tote|crossbody|shoulder bag|\bbag\b/i, 'bag'], [/scarf/i, 'scarf'],
];

export function detectProductType(title: string): string {
  for (const [re, name] of PRODUCT_TYPES) if (re.test(title)) return name;
  return 'piece';
}

// ── Helpers ───────────────────────────────────────────────────────────────────────────────────
const clean = (s: string) => String(s || '').replace(/\s+/g, ' ').replace(/[‎‏‪-‮]/g, '').trim();

const DANGLING = /\s+(?:for|a|an|the|with|and|or|to|of|in|on|at|your|its|by|from|that|this|as|but)$/i;

function clip(s: string, max: number): string {
  s = clean(s);
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  let out = cut.slice(0, Math.max(cut.lastIndexOf(' '), Math.floor(max * 0.6))).replace(/[,;:\-–—\s]+$/, '');
  // Never end on "…and a tailored blazer for a": cut back to a clean phrase.
  for (let i = 0; i < 4 && DANGLING.test(out); i++) out = out.replace(DANGLING, '');
  return out.replace(/[,;:\-–—\s]+$/, '');
}

const PROPER = /\b(christmas|thanksgiving|friendsgiving|easter|halloween|amazon|bellebliss|valentine'?s|galentine'?s|new year'?s|nye|pinterest|january|february|march|april|may|june|july|august|september|october|november|december|monday|friday|saturday|sunday)\b/gi;

function fixProper(s: string): string {
  return s.replace(PROPER, (w) => (w.toLowerCase() === 'nye' ? 'NYE' : w.toLowerCase() === 'bellebliss' ? 'BelleBliss' : w[0].toUpperCase() + w.slice(1).toLowerCase()))
    .replace(/\b(sizes?\s+)([a-z0-9]{1,3})(\s*(?:to|-|–)\s*)([a-z0-9]{1,3})\b/gi, (_m, a, b, c, d) => a + b.toUpperCase() + c + d.toUpperCase());
}

/** Free models sometimes answer in all-lowercase: restore sentence case (overlays, descriptions). */
function sentenceCase(s: string): string {
  const t = fixProper(s);
  return t.replace(/(^|[.!?]\s+)([a-z])/g, (_m, p, c) => p + c.toUpperCase()).replace(/\bi\b/g, 'I').replace(/\bpov\b/gi, 'POV');
}

const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with', 'vs']);
/** Pin titles read as Title Case in search results. Only applied when the model sent lowercase. */
function titleCase(s: string): string {
  // Already Title Case if most content words (ignoring the first word and proper nouns) start upper-case.
  const content = s.replace(PROPER, '').split(/\s+/).slice(1).filter((w) => w && !SMALL.has(w.toLowerCase()) && /^[a-z]/i.test(w));
  if (content.length && content.filter((w) => /^[A-Z]/.test(w)).length / content.length >= 0.5) return fixProper(s);
  return fixProper(s.split(/\s+/).map((w, i) => (i > 0 && SMALL.has(w) ? w : w[0] ? w[0].toUpperCase() + w.slice(1) : w)).join(' '));
}

function hasBanned(s: string): string | null {
  const t = ` ${s.toLowerCase()} `;
  for (const w of BANNED_WORDS) {
    const re = new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`, 'i');
    if (re.test(t)) return w;
  }
  if (/no \w+ is perfect/i.test(s)) return 'no X is perfect';
  return null;
}

function stripEmojis(s: string): string {
  return s.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').trim();
}

export function buildCorpus(p: ScrapedFashion): string {
  return [p.productTitle, ...(p.featureBullets || []), ...(p.specsList || []), p.productDescription || '',
    p.reviewsSummary || '', ...(p.userReviewSnippets || [])].join('\n').toLowerCase();
}

/** Returns a reason if the line claims something the listing does not support. */
export function groundingIssue(line: string, corpus: string, opts: { allowStyling?: boolean } = {}): string | null {
  // "Style it 3 ways" is our format, not a product claim.
  const l = line.toLowerCase().replace(/\b(3|three) (ways|looks|outfits)\b/g, '');
  if (/[$€£]\s?\d|\bprice\b|\bdeal\b|\bsale\b|% off|\bdiscount|\bcheap\b/.test(l)) return 'mentions price/deal (changes daily; Amazon policy)';
  for (const n of l.match(/\d+(?:\.\d+)?/g) || []) {
    if (!corpus.includes(n)) return `number "${n}" not in listing`;
  }
  if (opts.allowStyling) return null; // pairing ideas name OTHER garments ("leather boots") — allowed
  for (const f of FABRICS) {
    const re = new RegExp(`\\b${f}\\b`, 'i');
    if (re.test(l) && !re.test(corpus)) return `fabric "${f}" not in listing`;
  }
  for (const f of FEATURES) {
    const re = new RegExp(`\\b${f.replace(/-/g, '[- ]?')}\\b`, 'i');
    if (re.test(l) && !re.test(corpus)) {
      // "pockets" ↔ "pocket" etc. — accept singular/plural forms present in corpus
      const stem = f.replace(/s$/, '');
      if (!corpus.includes(stem)) return `feature "${f}" not in listing`;
    }
  }
  if (/\b(best[- ]selling|#1|number one|award|viral|everyone is|sold out)\b/i.test(l) && !/best seller|#1/i.test(corpus)) {
    return 'unsupported popularity claim';
  }
  return null;
}

function factKind(t: string): FactKind {
  const l = t.toLowerCase();
  if (/\d+\s?%|fabric|material|cotton|polyester|linen|spandex|rayon|viscose|knit|wool|satin|silk|denim/.test(l)) return 'fabric';
  if (/machine wash|hand wash|dry clean|care/.test(l)) return 'care';
  if (/pocket|zip|button|lined|adjustable|drawstring|belt|tie|slit|elastic|smock|ruffle|pleat|wrap|hood|pad|bra/.test(l)) return 'feature';
  if (/\bfit\b|size|sizing|waist|length|stretch|oversiz|relaxed|slim|loose|true to size|petite|plus/.test(l)) return 'fit';
  if (/wedding|party|work|office|beach|casual|vacation|date|holiday|daily|everyday|occasion|travel|lounge/.test(l)) return 'occasion';
  return 'other';
}

/** Deterministic fact extraction. Each fact is a verbatim (trimmed) listing statement. */
export function extractFacts(p: ScrapedFashion): Fact[] {
  const facts: Fact[] = [];
  const seen = new Set<string>();
  const push = (text: string, kind?: FactKind) => {
    const t = clip(stripEmojis(text).replace(/^[•\-–\s]+/, ''), 170);
    if (t.length < 6) return;
    const key = t.toLowerCase().slice(0, 60);
    if (seen.has(key)) return;
    seen.add(key);
    facts.push({ id: `F${facts.length + 1}`, text: t, kind: kind || factKind(t) });
  };
  for (const s of p.specsList || []) {
    if (/asin|date first|manufacturer|item model|department|best sellers rank|customer reviews|package dimensions|is discontinued/i.test(s)) continue;
    push(s);
  }
  for (const b of p.featureBullets || []) {
    // Long bullets often hold several claims ("Soft fabric: ... . Design: ...") — split on sentences.
    const parts = b.split(/(?<=[.!])\s+(?=[A-Z])/).map(clean).filter(Boolean);
    for (const part of parts.slice(0, 3)) push(part);
  }
  if (p.reviewsSummary) push(`Reviewers say: ${p.reviewsSummary}`, 'review');
  for (const r of (p.userReviewSnippets || []).slice(0, 4)) push(`A buyer wrote: "${clip(r, 140)}"`, 'review');
  return facts.slice(0, 28);
}

/** Readable short name: drop brand-y first token when it is ALLCAPS gibberish, keep garment words. */
export function makeShortName(title: string, productType: string): string {
  let t = clean(title).split(/[,|(\[]/)[0];
  t = t.replace(/\b(women'?s?|womens|for women|ladies|woman|girls?)\b/gi, '').replace(/\b20\d\d\b/g, '')
    .replace(/\b(fashion|outfits?|clothes|clothing|trendy|cute|casual|fall|winter|spring|summer|new|basic|tops?)\b/gi, ' ');
  const words = t.split(/\s+/).filter(Boolean);
  if (words.length && /^[A-Z0-9&]{3,}$/.test(words[0]) && words.length > 1) words.shift(); // "PRETTYGARDEN", "LILLUSORY"
  // Drop repeated garment words ("Cardigan Lightweight Cardigans" → "Lightweight Cardigan").
  const typeWord = productType.split(' ').slice(-1)[0].toLowerCase();
  const seen = new Set<string>();
  const lead = words.filter((w) => {
    const st = w.toLowerCase().replace(/s$/, '');
    if (st === typeWord.replace(/s$/, '') || seen.has(st)) return false;
    seen.add(st);
    return true;
  });
  let name = [...lead.slice(0, 3), productType].join(' ');
  return clip(name.replace(/\s+/g, ' '), 44).replace(/\b\w/g, (c) => c.toUpperCase());
}

function parseJsonLoose(text: string): any {
  const s = text.indexOf('{');
  const e = text.lastIndexOf('}');
  if (s < 0 || e <= s) throw new Error('no JSON object in AI reply');
  let body = text.slice(s, e + 1);
  try { return JSON.parse(body); } catch { /* try repairs */ }
  body = body.replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  return JSON.parse(body);
}

// ── Prompt ───────────────────────────────────────────────────────────────────────────────────
function buildPrompt(p: ScrapedFashion, facts: Fact[], productType: string, seasonal: string[]): string {
  const boardList = BOARDS.map((b) => `${b.key} = "${b.name}"`).join('; ');
  return `You are the Pinterest editor for ${BRAND.name}, a women's fashion account. Your audience: women 18-55 who
browse Pinterest to plan outfits. They are picky: they skip anything that looks like an ad and save pins that feel like
a stylish friend's recommendation. Write in a warm, confident, editorial voice. Sentence case.

PRODUCT TITLE: ${clean(p.productTitle).slice(0, 220)}
PRODUCT TYPE: ${productType}

VERIFIED FACTS (the ONLY things you may state about the product; cite ids):
${facts.map((f) => `${f.id} [${f.kind}] ${f.text}`).join('\n')}

SEASONAL SEARCHES RISING NOW: ${seasonal.join(', ') || 'none'}
EVERGREEN SEARCHES: ${EVERGREEN_KEYWORDS.join(', ')}
BOARDS: ${boardList}

RULES
- Never invent fabric, features, sizes, numbers, colors-count, awards or popularity. If a fact is not listed, do not say it.
- Never mention price, deals, discounts or "cheap".
- Never use: ${BANNED_WORDS.slice(0, 16).join(', ')}.
- No body-shaming ("hides flaws", "slimming"). Every body is the audience.
- Overlay lines are read in 2 seconds on a phone: hooks <= 9 words, detail headline <= 6 words, sub <= 11 words.
- Turn facts into feelings and moments: what it is -> what she gets -> where she wears it.
- Styling lines suggest what to PAIR it with and WHERE (brunch, office, wedding, airport...). Pairings are your styling opinion.
- Pin titles: put the main search phrase first (e.g. "Ribbed Sweater Midi Dress Outfit for Fall Weddings"), <= 95 characters.
- Pin descriptions: 2-3 natural sentences, 220-420 characters, include 2-3 search phrases naturally. No hashtags, no emojis, no disclosure (added later).
- alt_text: literal description of what the pin shows for screen readers, <= 300 characters.

Return ONLY this JSON:
{"short_name":"<= 5 words, garment-focused, no brand codes",
 "hooks":["3 hooks, different styles: a POV line, an outcome/feeling line, a question or 'the X you will' line"],
 "details":[{"headline":"","sub":"","fact_ids":["F1"]}],
 "styling":[{"occasion":"one or two words","line":"pair it with ..."}],
 "end_line":"<= 7 words, soft invitation, e.g. 'Save it for your next brunch'",
 "pins":[{"title":"","description":"","alt_text":"","keywords":["5-8 Pinterest search phrases"]}],
 "boards":["up to 3 board keys, best match first"],
 "palette":"blush|champagne|sage|noir|mocha|sky",
 "hashtags":["3-5 hashtags"]}
Give exactly 4 details, 3 styling lines and 4 pins (each pin a different angle: occasion, season, styling, the find itself).`;
}

// ── Fallback (no AI available) ───────────────────────────────────────────────────────────────
const STYLING_BY_TYPE: Array<[RegExp, StylingLine[]]> = [
  [/dress|gown|sundress|jumpsuit|romper/, [
    { occasion: 'Brunch', line: 'Pair it with white sneakers and a denim jacket' },
    { occasion: 'Date night', line: 'Add strappy heels and gold hoops' },
    { occasion: 'Wedding guest', line: 'Dress it up with block heels and a clutch' },
  ]],
  [/sweater|cardigan|hoodie|sweatshirt|turtleneck/, [
    { occasion: 'Weekend', line: 'Tuck it into straight-leg jeans and loafers' },
    { occasion: 'Office', line: 'Layer it over a collared shirt with trousers' },
    { occasion: 'Cozy days', line: 'Wear it with leggings and your softest socks' },
  ]],
  [/jeans|pants|trousers|leggings|joggers|shorts|skirt|skort/, [
    { occasion: 'Everyday', line: 'Pair them with a fitted tee and sneakers' },
    { occasion: 'Office', line: 'Add a tucked blouse and a structured bag' },
    { occasion: 'Night out', line: 'Swap in a satin top and heeled boots' },
  ]],
  [/blazer|coat|jacket|shacket|trench/, [
    { occasion: 'Office', line: 'Throw it over a knit top and trousers' },
    { occasion: 'Weekend', line: 'Layer it over a hoodie with jeans' },
    { occasion: 'Dinner', line: 'Drape it over a slip dress' },
  ]],
];
const STYLING_DEFAULT: StylingLine[] = [
  { occasion: 'Everyday', line: 'Pair it with your favorite jeans and sneakers' },
  { occasion: 'Office', line: 'Add tailored trousers and simple gold jewelry' },
  { occasion: 'Weekend', line: 'Keep it easy with flats and a tote bag' },
];

/** Split "Buttery-Soft & Gentle — Crafted from 65% polyester…" into a label and its sentences. */
function splitBullet(text: string): { label: string | null; sentences: string[] } {
  const m = text.match(/^(.{4,40}?)\s*(?:—|–|:|-{1,2})\s+(.+)$/);
  const label = m && !/[.!?]/.test(m[1]) ? m[1].trim() : null;
  const rest = (label && m ? m[2] : text).trim();
  return { label, sentences: rest.split(/(?<=[.!?])\s+/).map(clean).filter(Boolean) };
}

/** Shortest complete, non-question sentence carrying the fact (fabric %, pockets…), else a comma cut. */
function bestSentence(sentences: string[], kind: FactKind, max = 72): string {
  const kw: Partial<Record<FactKind, RegExp>> = {
    fabric: /\d+\s?%|cotton|polyester|linen|rayon|spandex|knit|soft|fabric/i,
    feature: /pocket|zip|button|lined|adjustable|tie|belt|slit|elastic/i,
    fit: /fit|length|waist|size|cut|relaxed|oversiz|stretch/i,
    care: /wash|dry|iron|care/i,
  };
  const pool = sentences.filter((s) => !s.endsWith('?'));
  const hits = pool.filter((s) => kw[kind]?.test(s));
  const ordered = [...hits, ...pool].map((s) => s.replace(/[.!]$/, ''));
  const whole = ordered.find((s) => s.length <= max);
  if (whole) return whole;
  const first = ordered[0] || sentences[0] || '';
  const commaCut = first.slice(0, max).split(/,\s/).slice(0, -1).join(', ');
  return commaCut.length > 24 ? commaCut : clip(first, max);
}

function fallbackDetails(facts: Fact[]): DetailLine[] {
  const order: FactKind[] = ['fabric', 'feature', 'fit', 'care', 'occasion', 'review', 'other'];
  const head: Record<FactKind, string> = {
    fabric: 'Feel the fabric', feature: 'The little details', fit: 'The fit', occasion: 'Made for your plans',
    care: 'Easy care', review: 'What buyers say', other: 'Worth a closer look',
  };
  const used = new Set<FactKind>();
  const out: DetailLine[] = [];
  for (const f of [...facts].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))) {
    if (used.has(f.kind) && out.length < 3) continue; // one line per kind first
    const { label, sentences } = splitBullet(f.text);
    const sub = bestSentence(sentences, f.kind);
    if (sub.length < 12) continue;
    const headline = label && label.length <= 30 && !hasBanned(label) && !/flatter/i.test(label) ? label : head[f.kind];
    out.push({ headline, sub, factIds: [f.id] });
    used.add(f.kind);
    if (out.length >= 4) break;
  }
  return out;
}

function fallbackPins(shortName: string, productType: string, seasonal: string[]): Array<{ title: string; description: string; alt_text: string; keywords: string[] }> {
  const s = seasonal[0] || 'everyday outfits';
  const base = shortName;
  return [
    { title: `${base} Outfit Idea | ${s.replace(/\b\w/g, (c) => c.toUpperCase())}`,
      description: `This ${productType} is an easy way to look put together, and it slots right into your ${s} ideas. Save it for outfit inspiration and see how BelleBliss styles it three ways.`,
      alt_text: `Woman wearing a ${productType} styled for ${s}.`, keywords: [`${productType} outfit`, s, 'outfit ideas for women'] },
    { title: `Amazon Fashion Find: ${base}`,
      description: `One of our favorite Amazon fashion finds right now: a ${productType} that works for weekends, work and plans with friends. Save it for later.`,
      alt_text: `Close-up of a women's ${productType}.`, keywords: ['amazon fashion finds', `${productType} for women`, 'amazon must haves'] },
    { title: `How to Style a ${productType.replace(/\b\w/g, (c) => c.toUpperCase())} 3 Ways`,
      description: `Three easy ways to wear a ${productType}: casual, office and evening. Simple outfit formulas you can copy with pieces you already own.`,
      alt_text: `Three outfit ideas built around a women's ${productType}.`, keywords: [`how to style ${productType}`, 'outfit formulas', 'casual outfits'] },
    { title: `${base} | Chic Everyday Outfit Inspo`,
      description: `Effortless, comfortable and easy to style. This ${productType} is the kind of piece you reach for on busy mornings. Save it to your outfit board.`,
      alt_text: `Women's ${productType} shown on a model.`, keywords: ['everyday outfits', 'chic outfits', `${productType} outfit ideas`] },
  ];
}

// ── Main ─────────────────────────────────────────────────────────────────────────────────────
export interface BuildPackInput {
  id: string;
  asin?: string;
  link: string;
  product: ScrapedFashion;
  aiCall?: (prompt: string) => Promise<string>;
  date?: Date;
}

function finalizeDescription(desc: string, hashtags: string[]): string {
  const tags = hashtags.slice(0, 5).join(' ');
  const body = clip(desc, 800 - DISCLOSURE.length - tags.length - 40);
  return `${body}\n\nShop the look through the link.\n${DISCLOSURE}${tags ? `\n${tags}` : ''}`.slice(0, 800);
}

function normHashtag(h: string): string | null {
  const t = String(h || '').replace(/[^A-Za-z0-9]/g, '');
  return t.length >= 3 && t.length <= 30 ? `#${t}` : null;
}

export async function buildPinPack(input: BuildPackInput): Promise<PinPack> {
  const { product } = input;
  const corpus = buildCorpus(product);
  const facts = extractFacts(product);
  const productType = detectProductType(product.productTitle);
  const seasonal = seasonalKeywords(input.date);
  const warnings: string[] = [];
  const factIds = new Set(facts.map((f) => f.id));

  let ai: any = null;
  if (input.aiCall && facts.length >= 2) {
    try {
      const reply = await input.aiCall(buildPrompt(product, facts, productType, seasonal));
      ai = parseJsonLoose(reply);
    } catch (e: any) {
      warnings.push(`AI copy failed, used house templates: ${e?.message || e}`);
    }
  } else if (facts.length < 2) {
    warnings.push('Listing has fewer than 2 usable facts; overlays use generic styling copy. Review before posting.');
  }

  const gate = (line: string, max: number, label: string, opts: { allowStyling?: boolean } = {}): string | null => {
    const l = clip(stripEmojis(String(line || '')).replace(/!+/g, '.').replace(/\.$/, ''), max);
    if (l.length < 3) return null;
    const banned = hasBanned(l);
    if (banned) { warnings.push(`${label}: dropped "${l}" (banned word "${banned}")`); return null; }
    const issue = groundingIssue(l, corpus, opts);
    if (issue) { warnings.push(`${label}: dropped "${l}" (${issue})`); return null; }
    return sentenceCase(l);
  };

  const shortName = titleCase(gate(ai?.short_name, 40, 'short_name') || makeShortName(product.productTitle, productType));

  let hooks = (Array.isArray(ai?.hooks) ? ai.hooks : []).map((h: string) => gate(h, 60, 'hook')).filter(Boolean) as string[];
  const hookFallback = [
    `POV: you found the ${productType} you'll wear on repeat`,
    `The ${productType} that makes getting dressed easy`,
    `Would you wear this ${productType}?`,
  ];
  for (const h of hookFallback) if (hooks.length < 3) hooks.push(h);

  let details: DetailLine[] = [];
  for (const d of Array.isArray(ai?.details) ? ai.details : []) {
    const headline = gate(d?.headline, 36, 'detail');
    const sub = gate(d?.sub, 70, 'detail sub');
    const ids = (Array.isArray(d?.fact_ids) ? d.fact_ids : []).filter((x: string) => factIds.has(x));
    if (headline && sub && ids.length) details.push({ headline, sub, factIds: ids });
    else if (headline && sub && !ids.length) warnings.push(`detail "${headline}" cited no valid fact — dropped`);
  }
  if (details.length < 3) {
    const fb = fallbackDetails(facts).filter((f) => !details.some((d) => d.factIds[0] === f.factIds[0]));
    details = [...details, ...fb].slice(0, 4);
  }
  details = details.slice(0, 4);

  let styling: StylingLine[] = [];
  for (const s of Array.isArray(ai?.styling) ? ai.styling : []) {
    const occasion = gate(s?.occasion, 18, 'styling occasion', { allowStyling: true });
    const line = gate(s?.line, 60, 'styling', { allowStyling: true });
    if (occasion && line) styling.push({ occasion, line });
  }
  if (styling.length < 3) {
    const fb = (STYLING_BY_TYPE.find(([re]) => re.test(productType))?.[1]) || STYLING_DEFAULT;
    styling = [...styling, ...fb.filter((f) => !styling.some((s) => s.occasion === f.occasion))].slice(0, 3);
  }
  styling = styling.slice(0, 3);

  const endLine = gate(ai?.end_line, 44, 'end_line') || 'Save it for your next outfit';

  let hashtags = (Array.isArray(ai?.hashtags) ? ai.hashtags : []).map(normHashtag).filter(Boolean) as string[];
  if (hashtags.length < 3) hashtags = Array.from(new Set([...hashtags, '#AmazonFashionFinds', '#OutfitIdeas', '#WomensFashion', `#${productType.replace(/[^a-z]/gi, '')}Outfit`]));
  hashtags = hashtags.slice(0, 5);

  const rawPins = Array.isArray(ai?.pins) && ai.pins.length ? ai.pins : fallbackPins(shortName, productType, seasonal);
  const pins: PinCopy[] = [];
  for (const rp of rawPins) {
    const gatedTitle = gate(rp?.title, 100, 'pin title');
    const title = gatedTitle ? titleCase(gatedTitle) : null;
    // Gate descriptions sentence-by-sentence so one bad claim does not lose the whole description.
    const sentences = clean(rp?.description || '').split(/(?<=[.!?])\s+/).filter(Boolean);
    const okSentences = sentences.map((s) => gate(s, 300, 'pin description')).filter(Boolean) as string[];
    const desc = okSentences.map((s) => (/[.!?]$/.test(s) ? s : `${s}.`)).join(' ');
    // Alt text must describe what is really shown. The model cannot see the photos, so build it from facts.
    const alt = clip(`${BRAND.short} outfit idea: the ${shortName}, a women's ${productType}${details[0] ? `. ${details[0].sub}` : ''}. Styling ideas for ${styling.map((x) => x.occasion.toLowerCase()).join(', ')}.`, 480);
    const keywords = (Array.isArray(rp?.keywords) ? rp.keywords : []).map((k: string) => clip(String(k).toLowerCase(), 50)).filter(Boolean).slice(0, 8);
    if (!title || desc.length < 60) continue;
    pins.push({ title, description: finalizeDescription(desc, hashtags), altText: alt, keywords });
  }
  for (const fp of fallbackPins(shortName, productType, seasonal)) {
    if (pins.length >= 4) break;
    pins.push({ title: clip(fp.title, 100), description: finalizeDescription(fp.description, hashtags), altText: clip(`${BRAND.short} outfit idea: the ${shortName}, a women's ${productType}${details[0] ? `. ${details[0].sub}` : ''}.`, 480), keywords: fp.keywords });
  }

  // Boards: AI picks, validated; then rule-based match; Amazon Finds is the universal fallback.
  const lowerAll = `${product.productTitle} ${productType}`.toLowerCase();
  const ruleBoards = BOARDS.filter((b) => !b.match.includes('*') && b.match.some((m) => lowerAll.includes(m))).map((b) => b.key);
  const aiBoards = (Array.isArray(ai?.boards) ? ai.boards : []).filter((k: string) => BOARDS.some((b) => b.key === k));
  const boards = Array.from(new Set([...aiBoards, ...ruleBoards, 'amazon_finds', 'outfit_ideas'])).slice(0, 4);

  const seed = [...input.id].reduce((a, c) => a + c.charCodeAt(0), 0);
  const palette: PaletteKey = ai?.palette && ai.palette in PALETTES ? ai.palette : paletteForProduct(lowerAll, seed);

  return {
    id: input.id,
    asin: input.asin,
    sourceTitle: clean(product.productTitle),
    link: input.link,
    createdAt: new Date().toISOString(),
    productType,
    shortName,
    palette,
    facts,
    hooks: hooks.slice(0, 3),
    details,
    styling,
    endLine,
    pins: pins.slice(0, 4),
    boards,
    hashtags,
    warnings,
    source: ai ? 'ai' : 'fallback',
  };
}
