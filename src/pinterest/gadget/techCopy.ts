/**
 * Gadget Space copy engine (tech pins).
 *
 * Same truth rules as the YouTube engine, sized for Pinterest:
 *  1. CODE pulls atomic facts from the listing (title segments, bullets, spec table, review lines) and
 *     builds the spec chips straight from the spec table (never AI).
 *  2. ONE AI call writes the creative layer: hooks, feature cards (headline + what it means for you),
 *     "for you if / skip if", one honest limit, spoken voice lines, search phrases and pin copy.
 *  3. CODE gates every line: numbers must exist in the listing, components the listing never mentions
 *     are rejected (componentGuard), banned words / AI tells / prices are removed. Failed lines are
 *     replaced from the facts, so a pack is ALWAYS produced (no AI → deterministic pack).
 */
import { productKind } from '../../utils/categoryPlaybook';
import { ungroundedReason } from '../../utils/componentGuard';
import { BANNED_WORDS } from '../brand';
import { AI_TELLS } from '../copyEngine';
import { GADGET_BOARDS, GADGET_BRAND, TECH_EVERGREEN, TECH_PALETTES, activeTechThemes, boardInSeason, techPaletteFor, type TechPaletteKey } from './brand';

export interface TechScraped {
  productTitle: string;
  featureBullets?: string[];
  specsList?: string[];
  productDescription?: string;
  reviewsSummary?: string;
  userReviewSnippets?: string[];
  mainImages?: { src: string; alt?: string; isCustomerPhoto?: boolean }[];
  productVideos?: string[];
  breadcrumb?: string | string[];
}

export type TechFactKind = 'title' | 'feature' | 'spec' | 'review';
export interface TechFact { id: string; text: string; kind: TechFactKind; label?: string }
export interface SpecChip { label: string; value: string }

export const ICONS = ['battery', 'bolt', 'wifi', 'bluetooth', 'voice', 'timer', 'shield', 'water', 'sound', 'light', 'speed', 'weight', 'size', 'phone', 'home', 'camera', 'plug', 'check', 'star', 'gear', 'temp', 'screen', 'cable', 'leaf', 'hand', 'moon', 'gift', 'app'] as const;
export type IconKey = typeof ICONS[number];

export interface FeatureCard {
  headline: string;      // ≤ 30 chars, the benefit
  sub: string;           // ≤ 80 chars, the listing fact behind it, in plain words
  icon: IconKey;
  factIds: string[];
  /** A grounded number from the line, shown big ("15", "A"). */
  stat?: { value: string; unit: string };
}

export interface TechPinCopy { title: string; description: string; altText: string; keywords: string[] }

export interface TechVoice {
  hooks: string[];
  reveal: string;
  features: string[];
  specs: string;
  forYou: string;
  goodToKnow: string;
  quoteIntro: string;
  cta: string;
}

export interface TechPack {
  id: string;
  asin?: string;
  brandWs: 'gadgetspace';
  sourceTitle: string;
  link: string;
  createdAt: string;
  productType: string;      // plain noun ("smart plug")
  shortName: string;        // "Kasa Smart Plug"
  keyword: string;          // main search phrase ("smart plug")
  palette: TechPaletteKey;
  facts: TechFact[];
  specs: SpecChip[];
  hooks: string[];
  features: FeatureCard[];
  forYou: string[];
  skipIf: string[];
  goodToKnow: string;
  reviewQuote?: string;
  searchPhrases: string[];
  voice: TechVoice;
  pins: TechPinCopy[];
  boards: string[];
  hashtags: string[];
  warnings: string[];
  source: 'ai' | 'fallback';
  endLine: string;
  // UI compatibility with the BelleBliss library view:
  details: { headline: string; sub: string; factIds: string[] }[];
  styling: { occasion: string; line: string }[];
}

// ── text helpers ─────────────────────────────────────────────────────────────────────────────
export const clean = (s: unknown) => String(s ?? '').replace(/[​-‏﻿]/g, '').replace(/\s+/g, ' ').trim();
const stripEmoji = (s: string) => s.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{2705}\u{FE0F}]/gu, '').trim();
export function clip(s: string, max: number): string {
  const t = clean(s);
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : t.slice(0, max)).replace(/[,;:\-–—]+$/, '').trim();
}
const uc1 = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const sentenceCase = (s: string) => { const t = clean(s); if (!t) return t; if (t === t.toUpperCase() && /[A-Z]{4}/.test(t)) return uc1(t.toLowerCase()); return uc1(t); };

const BANNED_RE = new RegExp(`\\b(${BANNED_WORDS.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}|no .{1,20} is perfect)\\b`, 'i');
const TELL_RE = new RegExp(`\\b(${[...AI_TELLS, 'cutting-edge', 'cutting edge', 'state-of-the-art', 'state of the art', 'next-gen', 'boasts', 'sleek design', 'top-notch', 'unmatched', 'ultimate', 'best ever', 'level up your', 'upgrade your life', 'tech lovers', 'look no further', 'you need this', 'mind-blowing', 'insane'].map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'i');
const PRICE_RE = /(\$\s?\d|\bprice\b|\bdeal\b|\bdiscount|\bcheap\b|\bsale\b|\bcoupon\b|\bbudget\b|\baffordable\b|\bbargain\b|\bon sale\b|\bunder \d+)/i;
const SELF_RE = /\b(i tested|i tried|i use|i've used|i own|mine|my own|i bought|we tested)\b/i;
const SUPERLATIVE_RE = /\b(best[- ]selling|#1|number one|top[- ]rated|most popular|everyone (?:is|loves)|viral|world'?s (?:best|first|smallest|lightest)|award[- ]winning)\b/i;

/** Numbers in a line must come from the listing (normalised: "3.5", "3.52" → "3.5" prefix ok). */
function numbersGrounded(line: string, corpus: string): string | null {
  const nums = (line.match(/\d+(?:[.,]\d+)?/g) || []).map((n) => n.replace(',', '.'));
  for (const n of nums) {
    if (/^(1|2|3|4|5|24\/7)$/.test(n) && !/\d\s?(?:%|mah|w|v|a|hz|gb|tb|hours?|mm|in|ft|lbs?|oz|db)\b/i.test(line)) continue; // small counts ("2 ways", "3 things")
    const re = new RegExp(`(^|[^\\d.])${n.replace('.', '\\.')}(?![\\d])`);
    if (!re.test(corpus) && !(n.includes('.') && new RegExp(`(^|[^\\d.])${n.replace('.', '\\.')}\\d`).test(corpus))) return `number ${n} is not in the listing`;
  }
  return null;
}

export function lineProblem(line: string, corpus: string, opts: { spoken?: boolean } = {}): string | null {
  const t = clean(line);
  if (!t) return 'empty';
  if (BANNED_RE.test(t)) return `banned word "${(t.match(BANNED_RE) || [''])[0]}"`;
  if (TELL_RE.test(t)) return `sounds machine-written ("${(t.match(TELL_RE) || [''])[0]}")`;
  if (PRICE_RE.test(t)) return 'mentions price/deal';
  if (SELF_RE.test(t)) return 'claims personal testing';
  if (SUPERLATIVE_RE.test(t) && !SUPERLATIVE_RE.test(corpus)) return 'unsupported popularity claim';
  const num = numbersGrounded(t, corpus);
  if (num) return num;
  const comp = ungroundedReason(t, corpus);
  if (comp) return comp;
  if (!opts.spoken && /[!]{1,}/.test(t) && t.split('!').length > 2) return 'shouty';
  return null;
}

// ── facts ────────────────────────────────────────────────────────────────────────────────────
const JUNK_SPEC = /^(upc|ean|isbn|asin|global trade|gtin|manufacturer|part number|item model number|model( name| number)?|brand( name)?|number of (items|packs)|unit count|date first available|best sellers rank|customer reviews|country of origin|is discontinued|department|item package|package dimensions|national stock|manufacturer recommended age|batteries required|batteries included|included components|specification met|connector type|number of poles|number of wires|item type name|style|pattern)$/i;
const SPEC_PRIORITY: Array<[RegExp, string]> = [
  [/battery (life|run ?time)|playtime|play time|run ?time|working time/i, 'Battery'], [/battery capacity|capacity/i, 'Capacity'], [/wattage|output wattage|max(imum)? power|power output|output power|^power$/i, 'Power'],
  [/connectivity|connection|wireless (type|communication)|bluetooth/i, 'Connects'], [/compatib|works with|controller type/i, 'Works with'],
  [/resolution/i, 'Resolution'], [/refresh rate/i, 'Refresh'], [/screen size|display size|standing screen/i, 'Screen'], [/storage|hard (disk|drive)|capacity/i, 'Storage'],
  [/ram|memory/i, 'Memory'], [/noise control|noise/i, 'Noise'], [/water resistance|waterproof|ip rating/i, 'Water'], [/range|maximum range/i, 'Range'],
  [/charging time|charge time/i, 'Charge time'], [/amperage/i, 'Current'], [/voltage/i, 'Voltage'], [/item weight|^weight/i, 'Weight'], [/dimensions|product dimensions|size/i, 'Size'],
  [/warranty/i, 'Warranty'], [/material/i, 'Material'], [/frequency|sound|driver|audio output/i, 'Audio'], [/video capture|video resolution|photo sensor|megapixel/i, 'Camera'],
  [/control method|control type/i, 'Control'], [/power source/i, 'Power source'], [/number of ports|ports|interface/i, 'Ports'], [/color temperature|brightness|lumens/i, 'Light'],
];

function tidyValue(label: string, v: string): string {
  let t = clean(v).replace(/\s*\(.*?\)\s*/g, ' ').trim();
  if (/weight/i.test(label)) {
    const m = t.match(/([\d.]+)\s*(ounces?|oz|pounds?|lbs?|grams?|g|kilograms?|kg)\b/i);
    if (m) { const n = Number(m[1]); const u = m[2].toLowerCase(); t = `${n >= 10 ? Math.round(n) : Math.round(n * 10) / 10} ${/^oz|ounce/.test(u) ? 'oz' : /^lb|pound/.test(u) ? 'lb' : /^kg|kilo/.test(u) ? 'kg' : 'g'}`; }
  }
  if (/size|dimension/i.test(label)) {
    const nums = t.match(/\d+(?:\.\d+)?/g);
    const unit = /cm|centimet/i.test(t) ? 'cm' : /mm|millimet/i.test(t) ? 'mm' : /inch|"|”|\bin\b/i.test(t) ? 'in' : '';
    if (nums && nums.length >= 2 && nums.length <= 3) t = `${nums.map((n) => String(Math.round(Number(n) * 10) / 10)).join(' × ')}${unit ? ` ${unit}` : ''}`;
  }
  if (/warranty/i.test(label)) { const m = t.match(/(\d+)\s*(year|month|day)s?/i); if (m) t = `${m[1]} ${m[2].toLowerCase()}${m[1] === '1' ? '' : 's'}`; }
  t = t.replace(/\bvolts?\b/i, 'V').replace(/\bwatts?\b/i, 'W').replace(/\bamps?\b/i, 'A').replace(/\bmilliamp hours?\b/i, 'mAh').replace(/\bhours?\b/i, 'h');
  return clip(t, 24);
}

/** A chip only when its value actually says something for that label (no "Connects: Powerline", "Water: FALSE"). */
function specValueMakesSense(label: string, v: string): boolean {
  const t = v.toLowerCase();
  if (/^(true|false|yes|no|n\/a|none|not applicable|other|standard)$/.test(t)) return false;
  if (label === 'Connects') return /bluetooth|wi-?fi|wireless|usb|wired|aux|hdmi|2\.4|5 ?ghz|zigbee|thread|matter|nfc|ethernet|lightning|optical/.test(t);
  if (label === 'Works with') return /alexa|google|siri|homekit|iphone|ipad|android|ios|windows|mac|pc|laptop|ps\d|xbox|switch|smartphone|universal|tv|smartthings|ifttt/.test(t);
  if (label === 'Noise') return /cancel|anc|isolat|reduction/.test(t);
  if (label === 'Water') return /ip[x\d]\d|water|splash|sweat|resist|proof/.test(t);
  if (label === 'Material') return t.length <= 22;
  if (['Battery', 'Capacity', 'Power', 'Resolution', 'Refresh', 'Screen', 'Storage', 'Memory', 'Range', 'Charge time', 'Current', 'Voltage', 'Weight', 'Size', 'Warranty', 'Audio', 'Light'].includes(label)) return /\d/.test(t);
  return true;
}

/** Spec chips straight from the spec table: the most decision-relevant 6, deduplicated. */
export function extractSpecs(p: TechScraped): SpecChip[] {
  const rows = (p.specsList || []).map((r) => { const i = r.indexOf(':'); return i > 0 ? { k: clean(r.slice(0, i)), v: clean(r.slice(i + 1)) } : null; })
    .filter((r): r is { k: string; v: string } => !!r && !!r.v && !JUNK_SPEC.test(r.k) && r.v.length <= 90 && !/^(n\/a|none|no|unknown|1|yes)$/i.test(r.v));
  const out: Array<SpecChip & { rank: number }> = [];
  const usedLabels = new Set<string>();
  for (const r of rows) {
    const idx = SPEC_PRIORITY.findIndex(([re]) => re.test(r.k));
    if (idx < 0) continue;
    const label = SPEC_PRIORITY[idx][1];
    if (usedLabels.has(label) || !specValueMakesSense(label, r.v)) continue;
    const value = tidyValue(label, r.v);
    if (!value || value.length < 1) continue;
    usedLabels.add(label);
    out.push({ label, value, rank: idx });
  }
  return out.sort((a, b) => a.rank - b.rank).slice(0, 6).map(({ label, value }) => ({ label, value }));
}

/** Title segments are claims too ("Works with Alexa", "No Hub Required", "15 Amp"). */
function titleClaims(title: string): string[] {
  return clean(title).split(/,|\||–|—| - /).slice(1).map((s) => clean(s.replace(/\(.*?\)/g, ''))).filter((s) => s.length >= 6 && s.length <= 48 && !/^(white|black|gray|grey|blue|red|pack|1-pack|\d+ pack|\d+-pack)$/i.test(s));
}

function splitBullet(text: string): { label: string | null; body: string } {
  const t = clean(stripEmoji(text)).replace(/^[•\-–]\s*/, '');
  const m = t.match(/^(?:【|\[)?([^:：【】\[\]]{3,48})(?:】|\])?\s*[:：\-–—]\s+(.+)$/) || t.match(/^【([^】]{3,48})】\s*(.+)$/);
  if (m) return { label: sentenceCase(m[1].replace(/[【】\[\]]/g, '')), body: clean(m[2]) };
  return { label: null, body: t };
}

export function extractTechFacts(p: TechScraped): TechFact[] {
  const facts: TechFact[] = [];
  let n = 0;
  const add = (text: string, kind: TechFactKind, label?: string) => {
    const t = clip(text, 220);
    if (t.length < 8 || facts.some((f) => f.text.toLowerCase() === t.toLowerCase())) return;
    facts.push({ id: `F${++n}`, text: t, kind, ...(label ? { label } : {}) });
  };
  for (const c of titleClaims(p.productTitle)) add(c, 'title');
  for (const b of (p.featureBullets || []).slice(0, 8)) {
    const { label, body } = splitBullet(b);
    const sentences = body.split(/(?<=[.!?])\s+(?=[A-Z])/).map(clean).filter((s) => s.length >= 12 && s.split(' ').length >= 4 && !/^[^.]{0,40}!$/.test(s));
    if (!sentences.length) continue;
    add(sentences[0], 'feature', label || undefined);
    if (sentences[1] && sentences[1].length < 160) add(sentences[1], 'feature', label || undefined);
  }
  for (const s of extractSpecs(p)) add(`${s.label}: ${s.value}`, 'spec', s.label);
  for (const r of (p.userReviewSnippets || []).slice(0, 4)) {
    const first = clean(r).split(/(?<=[.!?])\s+/)[0];
    if (first && first.length >= 20 && first.length <= 160) add(first, 'review');
  }
  return facts.slice(0, 26);
}

export function buildTechCorpus(p: TechScraped): string {
  return clean([p.productTitle, ...(p.featureBullets || []), ...(p.specsList || []), p.productDescription || '', p.reviewsSummary || '', ...(p.userReviewSnippets || [])].join(' \n '));
}

/** A real buyer sentence (verbatim, never AI): positive, specific, short. */
export function pickTechQuote(p: TechScraped): string | undefined {
  const cands: string[] = [];
  for (const r of p.userReviewSnippets || []) {
    for (const s of clean(r).split(/(?<=[.!?])\s+/)) {
      const t = clean(s).replace(/^["“]|["”]$/g, '');
      if (t.length < 28 || t.length > 120) continue;
      if (/\b(return|refund|broke|stopped working|disappoint|waste|terrible|worst|doesn't work|does not work|cheap|price|star|seller|amazon|shipping|package)\b/i.test(t)) continue;
      if (!/\b(love|easy|works|great|use|setup|set up|sound|battery|fast|quality|bright|comfortable|recommend|perfect|handy|simple|quiet|clear)\b/i.test(t)) continue;
      cands.push(t);
    }
  }
  return cands.sort((a, b) => Math.abs(a.length - 75) - Math.abs(b.length - 75))[0];
}

// ── naming ───────────────────────────────────────────────────────────────────────────────────
const BRAND_NOISE = /^(amazon basics|generic|unbranded)$/i;
export function techShortName(title: string, noun: string): string {
  const t = clean(title).split(/,|\|| - | – |\(/)[0];
  const words = t.split(' ');
  const brand = words[0] && !BRAND_NOISE.test(words[0]) ? words[0] : '';
  // model token (letters+digits, not a pure part number)
  const model = (t.match(/\b(?=[A-Za-z]*\d)(?=\d*[A-Za-z])[A-Za-z0-9-]{2,10}\b/) || [])[0];
  const nounTitle = noun.replace(/\b\w/g, (c) => c.toUpperCase());
  let name = clean([brand, model && !/^\d+-?\d+$/.test(model) && model.length <= 8 && !new RegExp(model, 'i').test(brand) ? model : '', nounTitle].join(' '));
  if (name.split(' ').length < 2) name = clip(t, 34);
  return clip(name.replace(/\b(\w+) \1\b/i, '$1'), 36);
}

// ── AI prompt ────────────────────────────────────────────────────────────────────────────────
function parseJsonLoose(text: string): any {
  const s = text.indexOf('{');
  const e = text.lastIndexOf('}');
  if (s < 0 || e <= s) throw new Error('no JSON object in AI reply');
  let body = text.slice(s, e + 1);
  try { return JSON.parse(body); } catch { /* repair */ }
  body = body.replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  return JSON.parse(body);
}

function buildPrompt(p: TechScraped, facts: TechFact[], specs: SpecChip[], noun: string, cares: string[], moments: string[], seasonal: string[]): string {
  return `You are the Pinterest editor for "${GADGET_BRAND.name}", a tech account that explains gadgets in 30 seconds.
Audience: people on Pinterest planning a desk setup, a smart home, a trip, or looking for a gift. They save clear,
useful pins and skip anything that looks like an ad. Voice: a tech-savvy friend who read the spec sheet. Clear,
specific, honest, never hype.

PRODUCT TITLE: ${clean(p.productTitle).slice(0, 220)}
PRODUCT TYPE: ${noun}
WHAT BUYERS OF A ${noun.toUpperCase()} JUDGE FIRST: ${cares.slice(0, 6).join('; ')}
REAL MOMENTS FOR THIS TYPE: ${moments.slice(0, 5).join('; ')}

VERIFIED FACTS (the ONLY things you may state; cite ids):
${facts.map((f) => `${f.id} [${f.kind}${f.label ? `: ${f.label}` : ''}] ${f.text}`).join('\n')}

SPEC TABLE (already shown on the pin as chips): ${specs.map((s) => `${s.label} ${s.value}`).join(' · ') || 'none'}
SEARCHES RISING NOW: ${seasonal.join(', ') || 'none'}
EVERGREEN SEARCHES: ${TECH_EVERGREEN.join(', ')}
BOARD KEYS: ${GADGET_BOARDS.map((b) => `${b.key} = "${b.name}"`).join('; ')}

RULES
- State only what the facts say. Never invent specs, numbers, compatibility, materials, awards or popularity.
- Any number you write must appear in the facts, written the same way.
- Never mention price, deals, discounts, "cheap" or "budget".
- Never use: ${BANNED_WORDS.slice(0, 14).join(', ')}, ${AI_TELLS.slice(0, 10).join(', ')}, cutting-edge, sleek, ultimate, boasts, next level.
- Never claim you own, used or tested it. You are curating and explaining.
- Hooks are read in 2 seconds on a phone: <= 9 words, sentence case, no emojis, no question marks spam. Make them specific
  ("Turns any lamp into a voice-controlled one"), not generic ("Check out this gadget").
- Feature cards: headline = the BENEFIT in <= 5 words; sub = the fact behind it in plain words, <= 12 words.
  Pick the 4 facts a buyer of a ${noun} cares about most. icon = one of: ${ICONS.join(', ')}.
- for_you: 3 short lines "for you if..." about real situations (<= 9 words each, start lowercase after "if").
- skip_if: 1 honest line about who should pick something else (only if the facts support it, e.g. a 2.4 GHz-only plug
  for someone with 5 GHz-only Wi-Fi; otherwise a sensible scope limit like "you need more than one outlet").
- good_to_know: ONE honest limit or setup note grounded in the facts (<= 14 words).
- VOICE lines are spoken by a calm, friendly narrator: contractions, 6-15 words each, no hashtags, no emojis.
  The video runs about 30 seconds: hook, reveal ("This is the ..."), one line per feature card, specs, for you, good to know, cta.
  cta must invite saving the pin and tapping the link.
- search_phrases: 8 phrases people type into Pinterest for this product (2-5 words, lowercase), most specific first,
  e.g. "smart plug ideas", "alexa smart home", "smart home gadgets". Include rising seasonal ones only if they fit.
- pins: 4 variants, each a DIFFERENT search angle (what it is / who it's for / setup or room idea / gift or season).
  title: search phrase first, 45-95 characters, Title Case. description: 2-3 natural sentences, 200-380 characters,
  search phrases woven in naturally, no hashtags, no emojis, no disclosure.
- boards: 2-4 board keys that fit, most relevant first.

Reply with ONLY this JSON:
{"product_type":"${noun}","short_name":"brand + model + noun, <= 34 chars",
"hooks":["","",""],
"features":[{"headline":"","sub":"","icon":"","fact_ids":["F1"]}],
"for_you":["","",""],"skip_if":[""],"good_to_know":"",
"voice":{"hooks":["","",""],"reveal":"","features":["","","",""],"specs":"","for_you":"","good_to_know":"","quote_intro":"","cta":""},
"search_phrases":[""],"pins":[{"title":"","description":"","keywords":[""]}],"boards":[""],"end_line":"<= 7 words, why it's worth a look"}`;
}

// ── icon + stat helpers ──────────────────────────────────────────────────────────────────────
const ICON_RULES: Array<[RegExp, IconKey]> = [
  [/batter|mah|charge|charging|playtime|hours/i, 'battery'], [/watt|\bw\b|power|fast|amp|volt/i, 'bolt'], [/wi-?fi|wireless|router|mesh/i, 'wifi'],
  [/bluetooth/i, 'bluetooth'], [/alexa|google|voice|siri|assistant/i, 'voice'], [/schedul|timer|countdown|routine|auto/i, 'timer'],
  [/safe|protect|certif|ul\b|secure|privacy/i, 'shield'], [/water|ipx|splash|sweat|rain/i, 'water'], [/sound|bass|audio|speaker|noise|mic/i, 'sound'],
  [/light|led|bright|lumen|lamp|rgb/i, 'light'], [/speed|quick|instant|fps|hz|refresh/i, 'speed'], [/weigh|light ?weight|oz|lbs|grams/i, 'weight'],
  [/compact|size|small|mini|slim|portable|pocket/i, 'size'], [/phone|iphone|android|magsafe/i, 'phone'], [/home|room|house|outlet/i, 'home'],
  [/camera|video|4k|1080|photo|lens/i, 'camera'], [/plug|outlet|socket/i, 'plug'], [/app|control from anywhere|remote/i, 'app'],
  [/temperature|heat|cool|thermo/i, 'temp'], [/screen|display|monitor|oled/i, 'screen'], [/cable|usb|port|hdmi|type-c/i, 'cable'],
  [/eco|energy|save power|efficient/i, 'leaf'], [/comfort|ergonomic|grip|hand/i, 'hand'], [/sleep|night|quiet/i, 'moon'], [/review|love|rating/i, 'star'],
];
export function iconFor(text: string): IconKey {
  for (const [re, k] of ICON_RULES) if (re.test(text)) return k;
  return 'check';
}

const STAT_RE = /(\d+(?:\.\d+)?)\s?(%|mah|wh|w|v|a|amps?|hz|gb|tb|hours?|hrs?|h|mins?|minutes|ft|feet|m|mm|in|inch|lbs?|oz|db|k|fps|mp|years?|months?|ports?|modes?|levels?|speeds?)\b/i;
function statOf(text: string, corpus: string): FeatureCard['stat'] | undefined {
  const m = text.match(STAT_RE);
  if (!m) return undefined;
  if (!new RegExp(`(^|[^\\d.])${m[1].replace('.', '\\.')}(?![\\d])`).test(corpus)) return undefined;
  const u = m[2].toLowerCase();
  const unit = /^amps?$/.test(u) ? 'A' : /^(hours?|hrs?|h)$/.test(u) ? 'hrs' : /^(mins?|minutes)$/.test(u) ? 'min' : /^years?$/.test(u) ? (m[1] === '1' ? 'year' : 'years') : u === 'mah' ? 'mAh' : u === 'wh' ? 'Wh' : u === 'w' ? 'W' : u === 'v' ? 'V' : u === 'hz' ? 'Hz' : u === 'gb' ? 'GB' : u === 'tb' ? 'TB' : u === 'db' ? 'dB' : u === 'mp' ? 'MP' : u === 'k' ? 'K' : u === 'inch' ? 'in' : u;
  return { value: m[1], unit };
}

// ── fallback (no AI / AI failed) ─────────────────────────────────────────────────────────────
const TAIL_WORDS = /\s+(a|an|the|of|for|to|in|on|with|and|or|by|from|at|as|is|are|that|this|your|its|offer|offers|when|while|up)$/i;
function trimTail(s: string): string { let t = clean(s).replace(/[,;:–-]+$/, ''); for (let i = 0; i < 4 && TAIL_WORDS.test(t); i++) t = t.replace(TAIL_WORDS, ''); return t; }
/** First clause as a short headline (≤ 5 words), never ending on "of / for / offer". */
function headlineFrom(text: string): string | null {
  const first = clean(text).split(/[,;:(!?]|\.(?!\d)/)[0];
  const words = first.split(' ').slice(0, 5).join(' ');
  const h = trimTail(words);
  return h.split(' ').length >= 2 ? sentenceCase(h) : null;
}
function fallbackFeatures(facts: TechFact[], corpus: string): FeatureCard[] {
  const out: FeatureCard[] = [];
  for (const f of facts.filter((x) => x.kind === 'feature')) {
    if (out.length >= 4) break;
    const body = f.text.replace(/^[^:]{3,30}:\s*/, '');
    const head = f.label ? (f.label.length > 30 ? headlineFrom(f.label) || trimTail(clip(f.label, 30)) : f.label) : headlineFrom(body);
    if (!head || out.some((o) => o.headline.toLowerCase() === head.toLowerCase())) continue;
    const sub = trimTail(clip(f.label ? body : body.slice(head.length).replace(/^[\s,;:–-]+/, '') || body, 80));
    out.push({ headline: sentenceCase(head), sub: sentenceCase(sub), icon: iconFor(`${head} ${sub}`), factIds: [f.id], stat: statOf(`${head} ${sub}`, corpus) });
  }
  for (const f of facts.filter((x) => x.kind === 'title')) {
    if (out.length >= 4) break;
    out.push({ headline: clip(sentenceCase(f.text), 30), sub: '', icon: iconFor(f.text), factIds: [f.id], stat: statOf(f.text, corpus) });
  }
  return out;
}

export interface BuildTechInput {
  id: string;
  asin?: string;
  link: string;
  product: TechScraped;
  aiCall?: (prompt: string) => Promise<string>;
}

export async function buildTechPack(input: BuildTechInput): Promise<TechPack> {
  const p = input.product;
  const corpus = buildTechCorpus(p);
  const facts = extractTechFacts(p);
  const specs = extractSpecs(p);
  const { play } = productKind(p.productTitle, p.breadcrumb);
  const noun = /^(product|gadget|device|item|accessory)$/i.test(play.noun || '') ? techNoun(p.productTitle) : play.noun;
  const themes = activeTechThemes();
  const seasonal = themes.slice(0, 3).flatMap((t) => t.keywords.slice(0, 3));
  const warnings: string[] = [];
  const seed = [...input.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

  let ai: any = null;
  if (input.aiCall && facts.length >= 3) {
    for (let attempt = 0; attempt < 2 && !ai; attempt++) {
      try { ai = parseJsonLoose(await input.aiCall(buildPrompt(p, facts, specs, noun, play.buyerCares, play.moments, seasonal))); }
      catch (e: any) { warnings.push(`AI copy attempt ${attempt + 1} failed: ${e?.message || e}`); }
    }
  }
  const factIds = new Set(facts.map((f) => f.id));
  const gate = (line: unknown, max: number, label: string, spoken = false): string | null => {
    const t = clip(stripEmoji(clean(line)).replace(/^["']|["']$/g, ''), max);
    if (!t) return null;
    const why = lineProblem(t, corpus, { spoken });
    if (why) { warnings.push(`${label} dropped (${why}): "${t.slice(0, 70)}"`); return null; }
    return t;
  };

  const shortName = gate(ai?.short_name, 36, 'name') || techShortName(p.productTitle, noun);
  const shortNameGuess = shortName;
  // Hooks
  let hooks = (Array.isArray(ai?.hooks) ? ai.hooks : []).map((h: unknown, i: number) => gate(h, 64, `hook ${i + 1}`)).filter(Boolean) as string[];
  const feats0 = fallbackFeatures(facts, corpus);
  if (hooks.length < 3) {
    const extra = [
      feats0[0] ? `${feats0[0].headline}: explained in 30 seconds` : `What the ${noun} actually does`,
      `${Math.min(4, Math.max(2, feats0.length))} things to know before you buy`,
      `What the ${shortNameGuess} actually does`,
      `Worth a spot on your list?`,
    ].map((h) => clip(h, 64)).filter((h) => !lineProblem(h, corpus));
    hooks = [...hooks, ...extra].slice(0, 3);
  }
  // Feature cards
  let features: FeatureCard[] = [];
  for (const [i, f] of (Array.isArray(ai?.features) ? ai.features : []).entries()) {
    const headline = gate(f?.headline, 32, `feature ${i + 1} headline`);
    const sub = gate(f?.sub, 84, `feature ${i + 1} sub`);
    const ids = (Array.isArray(f?.fact_ids) ? f.fact_ids : []).filter((x: string) => factIds.has(x));
    if (!headline || !sub || !ids.length) continue;
    const icon: IconKey = ICONS.includes(f?.icon) ? f.icon : iconFor(`${headline} ${sub}`);
    features.push({ headline: sentenceCase(headline), sub: sentenceCase(sub), icon, factIds: ids, stat: statOf(`${headline} ${sub}`, corpus) });
    if (features.length >= 4) break;
  }
  for (const f of feats0) { if (features.length >= 4) break; if (!features.some((x) => x.factIds.some((id) => f.factIds.includes(id)))) features.push(f); }
  if (features.length < 3) warnings.push('Thin listing: fewer than 3 feature cards could be grounded.');

  const forYou = ((Array.isArray(ai?.for_you) ? ai.for_you : []).map((x: unknown, i: number) => gate(x, 60, `for-you ${i + 1}`)).filter(Boolean) as string[])
    .map((x) => x.replace(/^(for you if|if)\s+/i, '')).slice(0, 3);
  while (forYou.length < 3 && features[forYou.length]) forYou.push(`you care about ${features[forYou.length].headline.toLowerCase()}`);
  const skipIf = ((Array.isArray(ai?.skip_if) ? ai.skip_if : []).map((x: unknown) => gate(x, 70, 'skip-if')).filter(Boolean) as string[]).map((x) => x.replace(/^(skip it if|skip if|if)\s+/i, '')).slice(0, 1);
  const goodToKnow = gate(ai?.good_to_know, 90, 'good to know') || (specs.find((s) => /Size|Weight/.test(s.label)) ? `Check the ${specs.find((s) => /Size|Weight/.test(s.label))!.label.toLowerCase()} (${specs.find((s) => /Size|Weight/.test(s.label))!.value}) before you order.` : 'Check the full spec list on the listing before you order.');

  // Voice
  const v = ai?.voice || {};
  const vHooks = ((Array.isArray(v.hooks) ? v.hooks : []).map((x: unknown, i: number) => gate(x, 110, `voice hook ${i + 1}`, true)).filter(Boolean) as string[]);
  while (vHooks.length < 3) vHooks.push(hooks[vHooks.length] ? `${hooks[vHooks.length].replace(/[.?!]$/, '')}.` : `Here's a ${noun} worth knowing about.`);
  const vFeatures = features.map((f, i) => gate(Array.isArray(v.features) ? v.features[i] : '', 120, `voice feature ${i + 1}`, true) || `${f.headline}. ${f.sub}`.replace(/\.\./g, '.'));
  const voice: TechVoice = {
    hooks: vHooks.slice(0, 3),
    reveal: gate(v.reveal, 110, 'voice reveal', true) || `This is the ${shortName}.`,
    features: vFeatures,
    specs: gate(v.specs, 120, 'voice specs', true) || (specs.length ? `Quick specs: ${specs.slice(0, 3).map((s) => `${s.label.toLowerCase()}, ${s.value}`).join('; ')}.` : 'Here are the specs that matter.'),
    forYou: gate(v.for_you, 120, 'voice for-you', true) || `It's for you if ${forYou[0] || 'this fits your setup'}.`,
    goodToKnow: gate(v.good_to_know, 120, 'voice good-to-know', true) || `Good to know: ${goodToKnow.replace(/\.$/, '').toLowerCase()}.`,
    quoteIntro: gate(v.quote_intro, 80, 'voice quote intro', true) || 'Here is what one buyer said.',
    cta: gate(v.cta, 110, 'voice cta', true) || 'Save this pin for later, and tap the link to see it on Amazon.',
  };
  if (!/save|pin/i.test(voice.cta)) voice.cta = `${voice.cta.replace(/[.!]$/, '')}. Save this pin so you can find it again.`;

  // Search phrases (SEO)
  const searchPhrases = Array.from(new Set([
    ...((Array.isArray(ai?.search_phrases) ? ai.search_phrases : []) as unknown[]).map((x) => clean(x).toLowerCase()).filter((x) => x.length >= 4 && x.length <= 40 && !PRICE_RE.test(x) && !BANNED_RE.test(x)),
    noun, ...boardPhrasesFor(p.productTitle, (p.featureBullets || []).join(' '), noun), ...themes.slice(0, 2).flatMap((t) => t.keywords.slice(0, 2)), 'cool gadgets', 'tech gadgets',
  ])).slice(0, 12);

  // Pin copy (AI variants, gated). Titles get finalised per design at schedule time (techSeo.ts).
  const pins: TechPinCopy[] = [];
  for (const [i, pc] of (Array.isArray(ai?.pins) ? ai.pins : []).entries()) {
    const title = gate(pc?.title, 100, `pin ${i + 1} title`);
    const description = gate(pc?.description, 480, `pin ${i + 1} description`);
    if (!title || !description) continue;
    pins.push({ title, description, altText: altFor(shortName, noun, features), keywords: (Array.isArray(pc?.keywords) ? pc.keywords : []).map((k: unknown) => clean(k).toLowerCase()).filter((k: string) => k.length > 3).slice(0, 6) });
  }
  while (pins.length < 4) {
    const k = searchPhrases[pins.length % searchPhrases.length] || noun;
    const f = features[pins.length % Math.max(1, features.length)];
    pins.push({
      title: clip(`${uc1(k)}: ${shortName}${f ? ` with ${f.headline.toLowerCase()}` : ''}`, 100),
      description: clip(`${uc1(k)}: the ${shortName}. ${features.slice(0, 2).map((x) => `${x.headline}: ${x.sub.replace(/\.$/, '')}.`).join(' ')} Tap through to see the full specs and reviews.`, 420),
      altText: altFor(shortName, noun, features), keywords: [k, noun],
    });
  }

  // Boards: rule matches + AI picks + the two evergreen boards, seasonal ones only in season.
  const ruled = rankBoards(p.productTitle, (p.featureBullets || []).join(' '), noun);
  const aiBoards = (Array.isArray(ai?.boards) ? ai.boards : []).filter((k: string) => GADGET_BOARDS.some((b) => b.key === k && (boardInSeason(b) || ruled.includes(k))));
  const seasonalBoards = themes.length && themes[0].urgency > 0.4 ? themes[0].boards.filter((k) => GADGET_BOARDS.some((b) => b.key === k && (b.match.includes('*') || ruled.includes(k)))) : [];
  const boards = Array.from(new Set([...aiBoards, ...ruled, ...seasonalBoards, 'cool_gadgets', 'amazon_tech'])).slice(0, 5);

  const palette: TechPaletteKey = techPaletteFor(`${p.productTitle} ${noun}`, seed);
  const hashtags = Array.from(new Set([noun, searchPhrases[0] || 'tech gadgets', 'gadgets'].map((t) => `#${t.toLowerCase().replace(/[^a-z0-9]/g, '')}`))).slice(0, 3);
  const endLine = gate(ai?.end_line, 48, 'end line') || (features[0] ? `${features[0].headline}.` : `Worth a look.`);
  if (!ai) warnings.push('AI copy unavailable: built from listing facts only (still grounded).');

  return {
    id: input.id, asin: input.asin, brandWs: 'gadgetspace', sourceTitle: p.productTitle, link: input.link, createdAt: new Date().toISOString(),
    productType: noun, shortName, keyword: searchPhrases[0] || noun, palette, facts, specs, hooks, features, forYou, skipIf, goodToKnow,
    reviewQuote: pickTechQuote(p), searchPhrases, voice, pins, boards, hashtags, warnings, source: ai ? 'ai' : 'fallback', endLine,
    details: features.map((f) => ({ headline: f.headline, sub: f.sub, factIds: f.factIds })),
    styling: forYou.map((x) => ({ occasion: 'For you if', line: x })),
  };
}

/** What people type for the boards a product belongs to ("desk setup ideas", "smart home gadgets"). */
const BOARD_PHRASES: Record<string, string[]> = {
  desk_setup: ['desk setup ideas', 'desk accessories'], gaming_setup: ['gaming setup ideas', 'gaming accessories'], smart_home: ['smart home gadgets', 'smart home ideas'],
  audio: ['wireless audio', 'headphones and speakers'], phone_accessories: ['phone accessories', 'charging essentials'], travel_tech: ['travel tech essentials', 'travel gadgets'],
  kitchen_gadgets: ['kitchen gadgets', 'kitchen appliances'], fitness_tech: ['fitness gadgets', 'fitness tech'], car_gadgets: ['car gadgets', 'car accessories'],
  creator_gear: ['content creator setup', 'creator gear'], home_office: ['home office essentials', 'work from home setup'], lighting: ['room lighting ideas', 'led light ideas'],
  self_care_tech: ['self care gadgets', 'personal care tech'], dorm_tech: ['dorm room essentials', 'college essentials'],
};
function boardPhrasesFor(title: string, bullets: string, noun: string): string[] {
  return rankBoards(title, bullets, noun).slice(0, 2).flatMap((b) => BOARD_PHRASES[b] || []);
}

/** Boards by evidence: product noun / title words count 3, bullet words 1 (whole words only). */
export function rankBoards(title: string, bullets: string, noun: string): string[] {
  const t = ` ${title.toLowerCase()} ${noun.toLowerCase()} `;
  const b = ` ${bullets.toLowerCase()} `;
  const has = (text: string, m: string) => new RegExp(`\\b${m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`).test(text);
  return GADGET_BOARDS.filter((x) => !x.match.includes('*') && boardInSeason(x))
    .map((x) => ({ key: x.key, score: x.match.reduce((n, m) => n + (has(t, m) ? 3 : has(b, m) ? 1 : 0), 0) }))
    .filter((x) => x.score >= 3).sort((a, c) => c.score - a.score).map((x) => x.key).slice(0, 3);
}

/** Plain noun from the title when the category classifier has none ("power strip", "dash cam"). */
const TECH_NOUNS = ['surge protector', 'power strip', 'power bank', 'power station', 'smart plug', 'smart bulb', 'light bulb', 'light strip', 'led strip lights', 'light bar', 'desk lamp',
  'dash cam', 'video doorbell', 'security camera', 'action camera', 'webcam', 'ring light', 'tripod', 'gimbal', 'microphone', 'drone', 'projector', 'streaming device',
  'robot vacuum', 'vacuum', 'air purifier', 'humidifier', 'thermostat', 'smart lock', 'router', 'mesh wifi system', 'tracker', 'smart watch', 'smartwatch', 'fitness tracker', 'smart ring',
  'earbuds', 'headphones', 'headset', 'speaker', 'soundbar', 'turntable', 'charger', 'charging station', 'cable', 'docking station', 'hub', 'adapter', 'keyboard', 'mouse', 'monitor',
  'tablet', 'e reader', 'kindle', 'controller', 'air fryer', 'coffee maker', 'espresso machine', 'kettle', 'blender', 'thermometer', 'massage gun', 'toothbrush', 'water flosser',
  'hair dryer', 'straightener', 'shaver', 'trimmer', 'tire inflator', 'jump starter', 'carplay adapter', 'phone mount', 'phone case', 'screen protector', 'ssd', 'flash drive'];
export function techNoun(title: string): string {
  const head = clean(title).toLowerCase().split(/,|\|| - /)[0];
  const all = clean(title).toLowerCase();
  for (const n of TECH_NOUNS) if (new RegExp(`\\b${n}s?\\b`).test(head)) return n;
  for (const n of TECH_NOUNS) if (new RegExp(`\\b${n}s?\\b`).test(all)) return n;
  return 'gadget';
}

function altFor(name: string, noun: string, features: FeatureCard[]): string {
  return clip(`${name}, a ${noun}, shown on a clean studio background with its key features: ${features.slice(0, 3).map((f) => f.headline.toLowerCase()).join(', ')}.`, 480);
}

export function paletteOf(pack: TechPack) { return TECH_PALETTES[pack.palette] || TECH_PALETTES.midnight; }
