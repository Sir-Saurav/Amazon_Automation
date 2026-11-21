/**
 * Buying guides and comparisons (focus plan, 2026-11-20).
 *
 * "Best {type} Under ${price}: Top 5" and "{A} vs {B}" videos match what buyers actually type into
 * YouTube, unlike single reviews of obscure listings. One video covers 2-5 products from the same
 * niche. The script reuses the lean writer's rules (plain words, grounded facts, verbatim
 * disclosure + one CTA) and the duration fitter; this module adds the multi-product prompt, the
 * topic/title, the description with every product's link, and the per-product time segments the
 * renderer uses to show the right product (and its rank badge) while it is being talked about.
 */

import { generateText, type AIProvider, getSeoProductName } from './aiUtils';
import { guideNounFromTitles, searchName } from './seoTitle';
import type { ChannelPersona } from './channelPersonas';
import { parsePrice } from './channelPersonas';
import {
  evidenceBlock, parseSections, ensureClosing, joinSections, countWords,
  EXACT_DISCLOSURE, type LeanProductData, type LeanScriptResult, type LeanScriptSection,
} from './leanScript';
import { normalizeHttpsUrl } from './deepLinkUtils';

export interface GuideProduct {
  data: LeanProductData;
  /** Searchable short name ("JBL Charge 6"). */
  name: string;
  price: number | null;
  amazonUrl: string;
  affiliateLink?: string;
  asin?: string;
  images: string[];
}

export interface GuideTopic {
  kind: 'top' | 'versus';
  /** Singular product type, e.g. "Laptop". */
  type: string;
  typePlural: string;
  /** Rounded price ceiling for "Under $X" (null when prices are unknown). */
  priceCap: number | null;
  /** Spoken topic, e.g. "the 5 best laptops under $500". */
  spoken: string;
  title: string;
}

export interface GuideSegment {
  /** Index into the products array. */
  product: number;
  /** Countdown rank shown on screen (#5 ... #1); 0 for intro/outro segments. */
  rank: number;
  startSec: number;
  endSec: number;
  label: string;
}

const TYPE_PATTERNS: Array<[RegExp, string, string]> = [
  [/\bchromebook/i, 'Chromebook', 'Chromebooks'],
  [/\bgaming\s+laptop/i, 'Gaming Laptop', 'Gaming Laptops'],
  [/\blaptop|\bnotebook/i, 'Laptop', 'Laptops'],
  [/\bmini\s?pc\b/i, 'Mini PC', 'Mini PCs'],
  [/\bportable monitor/i, 'Portable Monitor', 'Portable Monitors'],
  [/\bgaming monitor/i, 'Gaming Monitor', 'Gaming Monitors'],
  [/\bmonitor\b/i, 'Monitor', 'Monitors'],
  [/\bsoundbar|\bsound bar/i, 'Soundbar', 'Soundbars'],
  [/\bbluetooth speaker|\bportable speaker/i, 'Bluetooth Speaker', 'Bluetooth Speakers'],
  [/\bspeakers?\b/i, 'Speaker', 'Speakers'],
  [/\bearbuds?\b/i, 'Earbuds', 'Earbuds'],
  [/\bheadphones?\b/i, 'Headphones', 'Headphones'],
  [/\bsmart\s?watch/i, 'Smartwatch', 'Smartwatches'],
  [/\bpower bank|portable charger/i, 'Power Bank', 'Power Banks'],
  [/\btablet\b|\bipad\b/i, 'Tablet', 'Tablets'],
  [/\bwebcam/i, 'Webcam', 'Webcams'],
  [/\bmicrophone|\bmic\b/i, 'Microphone', 'Microphones'],
  [/\bdrone/i, 'Drone', 'Drones'],
  [/\bprinter/i, 'Printer', 'Printers'],
  [/\bprojector/i, 'Projector', 'Projectors'],
  [/\bmicrosd|\bsd card|memory card/i, 'Memory Card', 'Memory Cards'],
  [/\bsecurity camera|doorbell/i, 'Security Camera', 'Security Cameras'],
];

/** Product type shared by most of the products (by earliest mention in each title). */
export function detectGuideType(titles: string[]): { type: string; typePlural: string } {
  // The product classifier (same one the channel filters use) knows the head noun of each title.
  const fromClassifier = guideNounFromTitles(titles);
  if (fromClassifier) return fromClassifier;
  const counts = new Map<string, { n: number; plural: string }>();
  for (const t of titles) {
    const hit = TYPE_PATTERNS.map(([re, s, p]) => ({ s, p, i: t.search(re) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i)[0];
    if (!hit) continue;
    const c = counts.get(hit.s) || { n: 0, plural: hit.p };
    c.n++;
    counts.set(hit.s, c);
  }
  const best = [...counts.entries()].sort((a, b) => b[1].n - a[1].n)[0];
  return best ? { type: best[0], typePlural: best[1].plural } : { type: 'Gadget', typePlural: 'Gadgets' };
}

/** Round a price up to a cap people search for: 50, 100, 150, 200, 250, 300, 400, 500, 600, 700, 800, 1000, 1200, 1500, 2000... */
export function roundPriceCap(max: number): number {
  const steps = [25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 600, 700, 800, 1000, 1200, 1500, 2000, 2500, 3000];
  for (const s of steps) if (max <= s) return s;
  return Math.ceil(max / 1000) * 1000;
}

export function buildGuideTopic(products: GuideProduct[], year = new Date().getFullYear()): GuideTopic {
  const { type, typePlural } = detectGuideType(products.map(p => p.data.title));
  const prices = products.map(p => p.price).filter((x): x is number => x !== null);
  const priceCap = prices.length === products.length && prices.length > 0 ? roundPriceCap(Math.max(...prices)) : null;
  if (products.length === 2) {
    const [a, b] = products;
    const title = `${a.name} vs ${b.name}: Which ${type} Should You Buy?`;
    return {
      kind: 'versus', type, typePlural, priceCap,
      spoken: `${a.name} versus ${b.name}`,
      title: title.length <= 70 ? title : `${a.name} vs ${b.name}: Which to Buy?`.slice(0, 70),
    };
  }
  const n = products.length;
  const under = priceCap ? ` Under $${priceCap}` : '';
  const title = `${n} Best ${typePlural}${under} (${year}): Which One to Buy?`;
  return {
    kind: 'top', type, typePlural, priceCap,
    spoken: `the ${n} best ${typePlural.toLowerCase()}${priceCap ? ` under ${priceCap} dollars` : ''}`,
    title: title.length <= 70 ? title : `${n} Best ${typePlural}${under} (${year})`,
  };
}

/** Section name for a product: "#3 JBL Charge 6" (top lists) or the plain name (versus). */
export function productSectionName(topic: GuideTopic, rank: number, p: GuideProduct): string {
  return topic.kind === 'top' ? `#${rank} ${p.name}` : p.name;
}

/** Merge every product's evidence into one block (used by the resize step and the writer prompt). */
export function buildGuideData(products: GuideProduct[], topic: GuideTopic): LeanProductData {
  const bullets: string[] = [];
  const specs: string[] = [];
  const reviews: string[] = [];
  for (const p of products) {
    for (const b of (p.data.bullets || []).slice(0, 6)) bullets.push(`${p.name}: ${b}`);
    for (const s of (p.data.specs || []).slice(0, 10)) specs.push(`${p.name}: ${s}`);
    for (const r of (p.data.reviewSnippets || []).slice(0, 2)) reviews.push(`${p.name}: ${r}`);
    if (p.data.reviewsSummary) reviews.push(`${p.name} (buyers say): ${p.data.reviewsSummary.slice(0, 300)}`);
  }
  return {
    title: topic.title,
    spokenName: topic.spoken,
    bullets: bullets.slice(0, 40),
    specs: specs.slice(0, 60),
    reviewSnippets: reviews.slice(0, 15),
  };
}

export function guideCta(topic: GuideTopic, n: number): string {
  return topic.kind === 'versus'
    ? 'Links to both are in the description, so you can check today\'s prices.'
    : `Links to all ${n} picks are in the description, so you can check today's prices.`;
}

function buildGuidePrompt(products: GuideProduct[], topic: GuideTopic, targetWords: number, persona?: ChannelPersona): string {
  const n = products.length;
  const personaLine = persona?.voiceDescription ? `\n- Channel voice: ${persona.voiceDescription.slice(0, 300)}` : '';
  const perProduct = Math.round((targetWords - 160) / n);
  // Countdown: #n first, #1 last (the best pick is the payoff that keeps people watching).
  const order = topic.kind === 'top' ? products.map((p, i) => ({ p, rank: i + 1 })).reverse() : products.map((p, i) => ({ p, rank: i + 1 }));
  const productBlocks = products.map((p, i) => `=== PRODUCT ${topic.kind === 'top' ? `RANK #${i + 1}` : i + 1}: ${p.name} ===\n${evidenceBlock(p.data)}`).join('\n\n');
  const sectionsSpec = topic.kind === 'top'
    ? order.map(({ p, rank }) => `[[${productSectionName(topic, rank, p)}]] about ${perProduct} words: start with "Number ${rank}: the ${p.name}" and who it is best for (one specific person and task), then its 2-3 most useful facts each explained in plain words with a real moment, then ONE honest drawback from its data, then a one-sentence mini verdict.`).join('\n')
    : order.map(({ p }) => `[[${p.name}]] about ${perProduct} words: who it is best for, its 3 most useful facts in plain words with real moments, and one honest drawback from its data.`).join('\n')
      + `\n[[Head to Head]] about 90 words: compare them directly on the 3 specs that differ most (only numbers from the data), saying what each difference means in daily use.`;
  return `You write spoken voiceover scripts for a friendly YouTube buying-guide channel.
Write the full script for a video about ${topic.spoken}. It is read aloud by a narrator.

LENGTH: about ${targetWords} words (between ${Math.round(targetWords * 0.95)} and ${Math.round(targetWords * 1.05)}). Write every section fully.

LANGUAGE: simple, warm, conversational words anyone can follow. Every spec gets: what it is, what it means for the viewer, and a real-life moment.

STRUCTURE — these sections in this exact order. Each section title alone on its own line in double square brackets, then the spoken text:
[[Hook]] exactly 3 short sentences, about 40 words: (1) the buyer's problem when choosing a ${topic.type.toLowerCase()}${topic.priceCap ? ` on a budget of ${topic.priceCap} dollars` : ''}; (2) promise: ${topic.kind === 'top' ? `"I went through the specs and buyer reviews of ${n} popular picks so you can see which one fits you"` : '"by the end you will know which one fits you"'}; (3) an open loop, for example "${topic.kind === 'top' ? 'and the number 1 pick is not the one most people expect' : 'and one spec decides it for most people'}". Never open with "hey guys", "welcome back" or "in this video".
${sectionsSpec}
[[Which One Should You Buy]] about 80 words: a quick recap that matches each product to one specific buyer ("if you are ..., get the ..."), and says which is the best pick overall and why, using only the data.
[[Closing]] exactly these two sentences and nothing else:
${EXACT_DISCLOSURE}
${guideCta(topic, n)}

FACT RULES:
- Use only facts from each product's own data below. Never mix up which fact belongs to which product.
- Never say we tested, used, measured or owned anything. Facts come from the listings and buyer reviews.
- Never say a price or dollar amount except the budget in the hook.
- Write numbers as digits with units (16GB, 28 hours, 17.3 inch).

STYLE RULES:
- Short, clear sentences. Speak to the viewer ("you"). Smooth transitions between products.
- No markdown, no bullet points, no stage directions, no emojis.
- Avoid these words: perfect, great, solid, reliable, immersive, impressive, seamless, game changer, powerhouse, unparalleled, revolutionary, sponsored. Avoid "let's dive", "in conclusion", "when it comes to", "in terms of".${personaLine}

${productBlocks}

Now write the complete script, starting with [[Hook]].`;
}

function hasAllProducts(sections: LeanScriptSection[], products: GuideProduct[]): boolean {
  const names = sections.map(s => s.section.toLowerCase());
  return products.every(p => names.some(n => n.includes(p.name.toLowerCase().split(' ').slice(0, 2).join(' '))));
}

/** Write a guide/comparison script. One AI call, a second if products or the recap are missing. */
export async function writeGuideScript(
  provider: AIProvider,
  products: GuideProduct[],
  topic: GuideTopic,
  targetWords: number,
  persona?: ChannelPersona,
): Promise<LeanScriptResult> {
  let best: LeanScriptSection[] | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const raw = await generateText(provider, buildGuidePrompt(products, topic, targetWords, persona)
      + (attempt > 1 ? `\n\nIMPORTANT: your previous answer skipped products or sections. Write EVERY section, about ${targetWords} words in total.` : ''), { task: 'script' });
    const sections = parseSections(raw);
    const complete = hasAllProducts(sections, products) && sections.some(s => /which one|should you buy|verdict/i.test(s.section));
    const words = countWords(joinSections(sections));
    if (!best || words > countWords(joinSections(best))) best = sections;
    console.log(`[GuideScript] draft ${attempt}: ${words} words, ${sections.length} sections${complete ? '' : ' (missing products/recap)'}`);
    if (complete && words >= targetWords * 0.8) break;
  }
  const sections = ensureClosing(best || [], guideCta(topic, products.length));
  const script = joinSections(sections);
  return { script, sections, wordCount: countWords(script) };
}

/** Which product a section talks about (by name), or -1 for hook/recap/closing. */
function sectionProduct(section: string, products: GuideProduct[]): number {
  const s = section.toLowerCase();
  const rank = s.match(/^#\s?(\d)/);
  if (rank) return Math.min(products.length - 1, Number(rank[1]) - 1);
  return products.findIndex(p => s.includes(p.name.toLowerCase().split(' ').slice(0, 2).join(' ')));
}

/**
 * Time segments per section (by word share of the measured voiceover). Hook, head-to-head, recap and
 * closing show the #1 product without a rank badge; product sections show that product and its rank.
 */
export function buildGuideSegments(sections: LeanScriptSection[], products: GuideProduct[], audioSeconds: number, topic: GuideTopic, offsetSec = 0): GuideSegment[] {
  const total = Math.max(1, sections.reduce((a, s) => a + countWords(s.text), 0));
  let t = offsetSec;
  return sections.map(s => {
    const dur = (countWords(s.text) / total) * audioSeconds;
    const idx = sectionProduct(s.section, products);
    const seg: GuideSegment = {
      product: idx >= 0 ? idx : 0,
      rank: idx >= 0 && topic.kind === 'top' ? idx + 1 : 0,
      startSec: t,
      endSec: t + dur,
      label: s.section,
    };
    t += dur;
    return seg;
  });
}

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** YouTube chapters from the segments (first one forced to 0:00; chapters under 10 s are merged). */
export function buildGuideChapters(segments: GuideSegment[], products: GuideProduct[]): string {
  const lines: string[] = [];
  let lastStart = -999;
  segments.forEach((seg, i) => {
    if (/closing/i.test(seg.label)) return;
    const start = i === 0 ? 0 : seg.startSec;
    if (start - lastStart < 10 && i !== 0) return;
    const label = /hook/i.test(seg.label) ? 'Intro' : seg.label.replace(/^#(\d)\s*/, '#$1 ');
    lines.push(`${fmtTime(start)} ${label}`);
    lastStart = start;
  });
  void products;
  return lines.join('\n');
}

/** Title, description (every product's link first, then chapters), tags and pinned comment. */
export function buildGuideMetadata(products: GuideProduct[], topic: GuideTopic, chapters: string, channelName: string): { title: string; description: string; tags: string[]; pinnedComment: string } {
  const ranked = products.map((p, i) => ({ p, rank: i + 1 }));
  const linkLines = ranked.map(({ p, rank }) => {
    const url = normalizeHttpsUrl((p.affiliateLink || p.amazonUrl || '').trim());
    return `${topic.kind === 'top' ? `#${rank} ` : ''}${p.name}\n${url}`;
  });
  const intro = topic.kind === 'top'
    ? `Comparing ${topic.spoken}: what each one is best for, its key specs explained in plain words, one honest drawback each, and which one to buy for your needs.`
    : `${products[0].name} vs ${products[1].name}: the specs that differ, what they mean in daily use, and which ${topic.type.toLowerCase()} fits you.`;
  const description = [
    `🛒 Direct Buy Links (Amazon):`,
    linkLines.join('\n\n'),
    chapters ? `📌 Chapters:\n${chapters}` : '',
    intro,
    'Disclosure: As an Amazon Associate I earn from qualifying purchases. The links above are affiliate links, so I may earn a small commission at no extra cost to you. Prices and availability can change; check the links for current prices.',
    `#${topic.typePlural.replace(/[^A-Za-z0-9]/g, '')} #BuyingGuide #${channelName.replace(/[^A-Za-z0-9]/g, '')}\n#ad #affiliatelink`,
  ].filter(Boolean).join('\n\n');
  const typeL = topic.type.toLowerCase();
  const pluralL = topic.typePlural.toLowerCase();
  const year = new Date().getFullYear();
  const tags = Array.from(new Set([
    topic.kind === 'top' ? `best ${pluralL}${topic.priceCap ? ` under ${topic.priceCap}` : ''}` : `${products[0].name.toLowerCase()} vs ${products[1].name.toLowerCase()}`,
    `best ${pluralL} ${year}`,
    `${typeL} buying guide`,
    topic.priceCap ? `best budget ${typeL}` : `${typeL} comparison`,
    ...products.slice(0, 5).map(p => `${p.name.toLowerCase()} review`),
    `which ${typeL} to buy`,
  ])).filter(t => t.length <= 40).slice(0, 12);
  const pinnedComment = [
    topic.kind === 'top' ? `🏆 Best overall in this video: ${products[0].name}` : `Which one would you pick: ${products[0].name} or ${products[1].name}?`,
    `👉 All links are at the top of the description.`,
    `💬 Which ${typeL} are you using right now? Tell me below.`,
  ].join('\n');
  return { title: topic.title, description, tags, pinnedComment };
}

/** Build a GuideProduct from a scrape result. */
export function toGuideProduct(scrape: any, amazonUrl: string, affiliateLink: string | undefined, images: string[]): GuideProduct {
  const title = String(scrape?.productTitle || '');
  return {
    data: {
      title,
      spokenName: getSeoProductName(title),
      bullets: scrape?.featureBullets,
      specs: scrape?.specsList,
      description: scrape?.productDescription,
      reviewsSummary: scrape?.reviewsSummary,
      reviewSnippets: scrape?.userReviewSnippets,
    },
    name: (() => { const b = searchName(title).base; return b.split(' ').length >= 2 ? b : getSeoProductName(title); })(),
    price: parsePrice(scrape?.price),
    amazonUrl,
    affiliateLink,
    asin: (amazonUrl.match(/(?:dp|gp\/product)\/([A-Z0-9]{10})/i) || [])[1],
    images,
  };
}
