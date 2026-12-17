/**
 * Lean script writer (2026-11-12).
 *
 * Replaces the 8-stage engine for standard/long reviews. The old engine made 40-100 AI calls per
 * video (3 attempts per section, verifier, judge, rewrites), which crawled once free-tier quotas ran
 * low, and it stitched sections written in isolation — dropped sections made videos end abruptly
 * right after the drawbacks. This writer makes ONE call for the whole script (plus at most a couple
 * of length corrections), so the story flows from hook to verdict and always ends properly.
 *
 * Style goals (user brief): simple words any age group understands; every feature explained as
 * "what it is → what that means for you → a real-life moment where it helps".
 */

import { generateText, type AIProvider } from './aiUtils';
import type { ChannelPersona } from './channelPersonas';
import { buildSpokenName, cleanRawScrapeText, normalizeSpecValue } from './dynamicScriptEngine';
import { AUDIENCE_RULES, personaAnchorBlock, findVagueAudience, dropVagueAudienceSentences } from './audienceSpecificity';
import { studentCodingBlock, detectComputingKind, trimCodingSentences } from './studentCodingGuide';
import { productKind, playbookBlock } from './categoryPlaybook';
import { dropUngroundedComponentSentences } from './componentGuard';

/** Build the writer's input from scraped data, with a clean spoken name ("the Samsung S90H"). */
export function buildLeanProductData(src: {
  title: string;
  bullets?: string[];
  specs?: string[];
  description?: string;
  reviewsSummary?: string;
  reviewSnippets?: string[];
  breadcrumb?: string | string[];
}): LeanProductData {
  const cleanTitle = normalizeSpecValue(cleanRawScrapeText(src.title || '')) || src.title || 'this product';
  const spoken = speakableName(buildSpokenName(cleanTitle) || 'this product', cleanTitle, src.breadcrumb);
  return {
    title: src.title,
    spokenName: spoken.replace(/^the\s+/i, 'the '),
    bullets: src.bullets,
    specs: src.specs,
    description: src.description,
    reviewsSummary: src.reviewsSummary,
    reviewSnippets: src.reviewSnippets,
    breadcrumb: src.breadcrumb,
  };
}

export interface LeanProductData {
  title: string;
  spokenName: string;
  bullets?: string[];
  specs?: string[];
  description?: string;
  reviewsSummary?: string;
  reviewSnippets?: string[];
  /** Amazon category path, sharpens product-type detection. */
  breadcrumb?: string | string[];
}

export interface LeanScriptSection {
  section: string;
  text: string;
}

export interface LeanScriptResult {
  script: string;
  sections: LeanScriptSection[];
  wordCount: number;
}

export const EXACT_DISCLOSURE = 'The link below is an affiliate link, so I may earn a small commission at no extra cost to you.';
const DEFAULT_CTA = "Tap the link in the description to check today's price and availability.";

/** Duration targets in seconds for each content type. Standard = the "4 minute" video. */
export const DURATION_TARGETS: Record<'standard' | 'long' | 'guide', { min: number; max: number; label: string }> = {
  standard: { min: 210, max: 240, label: '3:30–4:00' },
  long: { min: 375, max: 420, label: '6:15–7:00' },
  // Top-5 buying guides / comparisons (focus plan): 6–8 minutes.
  guide: { min: 360, max: 470, label: '6:00–7:50' },
};

/** Spoken pace of the house voice after speech prep (measured 2026-11-12: 698 words → 261 s ≈ 2.67 w/s at 1.05x). */
export const DEFAULT_WORDS_PER_SECOND = 2.65;

export function countWords(text: string): number {
  return String(text || '').split(/\s+/).filter(Boolean).length;
}

const PART_NUMBER = /\b\d{2,}(?:-\d{2,})+\b|\b\d{6,}\b|\b[A-Z]{1,4}\d{3,}[A-Z0-9]*-[A-Z0-9-]{3,}\b/;

const NOUN_STOP = /^(laptops?|notebook|chromebook|computer|desktop|pc|monitor|display|tv|television|projector|soundbar|speakers?|subwoofer|amplifier|amp|receiver|turntable|earbuds|earphones|headphones|headset|watch|smartwatch|tracker|tablet|phone|smartphone|charger|batteries|battery|bank|station|webcam|microphone|mic|camera|drone|gimbal|tripod|light|router|extender|keyboard|mouse|combo|plug|outlet|bulb|lock|thermostat|doorbell|sensor|strip|printer|scanner|drive|ssd|card|hub|dock|stand|vacuum|purifier)$/i;
const DESCRIPTOR = /^(wireless|smart|powered|rechargeable|universal|stereo|portable|bluetooth|gaming|mini|hi-?fi|sequential|large|active|slim|ultra-?slim|lightweight|compact|digital|fast|outdoor|indoor|true|curved|mechanical|ergonomic|silent|quiet|cordless|waterproof|magnetic|foldable|multi-?device|dual|one|two|three|four|five|six|pack|set|kit|by|with|for|and|&|new|latest|premium|professional|pro-?grade|2\.0|4k|fhd|hd|uhd|oled|qled|led|ips)$/i;

/**
 * A name the narrator can say 3-4 times without stumbling. Keeps a good brand + model name
 * ("the Edifier R1280T", "the ASUS Vivobook Go 15"). Rebuilds bad ones from the title head:
 * part numbers ("the Milwaukee 48-59-1806" -> "the Milwaukee M18 charger"), generic fallbacks
 * ("this Energizer gadget" -> "the Energizer Recharge batteries"), wrong brand ("this Google smart
 * home gadget" for a Kasa plug -> "the Kasa smart plug"), bare sizes ("the Dell 27" -> "the Dell 27 monitor").
 */
export function speakableName(spoken: string, title: string, breadcrumb?: string | string[]): string {
  const head = String(title || '').split(/[,|(\[:]| - | – /)[0].trim();
  const words = head.split(/\s+/).filter(Boolean);
  const brand = (words[0] || '').replace(/[^\w&+.-]/g, '');
  const bad = !spoken || /gadget|\bthis this\b|^this\b/i.test(spoken) || PART_NUMBER.test(spoken)
    || /^(?:the|this)\s+\S+\s+\d{1,2}$/i.test(spoken.trim()) || (brand.length > 1 && !spoken.toLowerCase().includes(brand.toLowerCase()));
  if (!bad) return spoken;
  const noun = productKind(title, breadcrumb).play.noun;
  const generic = noun === 'product';
  // No brand in front ("Laptop Keyboard, Wireless ..."): just "this keyboard".
  if (!brand || NOUN_STOP.test(brand) || DESCRIPTOR.test(brand)) return generic ? 'this product' : `this ${noun}`;
  const model: string[] = [];
  for (const w of words) {
    const clean = w.replace(/[™®©]/g, '');
    if (!clean || PART_NUMBER.test(clean)) continue;
    if (model.length > 0 && NOUN_STOP.test(clean)) { if (generic) model.push(clean); break; }
    if (model.length > 0 && (DESCRIPTOR.test(clean) || /\d+(?:\.\d+)?(?:["”]|-?inch)/i.test(clean))) break;
    model.push(clean);
    if (model.length >= 4) break;
  }
  const nounWords = generic ? [] : noun.split(' ');
  // "Anker Power" + "power bank" -> "Anker power bank"; "AirPods Pro 2" + "earbuds" stays.
  while (model.length > 1 && nounWords.length && model[model.length - 1].toLowerCase() === nounWords[0].toLowerCase()) model.pop();
  const base = model.join(' ');
  const hasNoun = nounWords.length > 0 && base.toLowerCase().includes(nounWords[nounWords.length - 1].toLowerCase());
  return ['the', base, hasNoun ? '' : nounWords.join(' ')].filter(Boolean).join(' ');
}

/** Catalogue rows that mean nothing to a buyer (ids, sellers, internal counts). */
const JUNK_SPEC = /^(asin|upc|ean|gtin|global trade identification number|mfr part number|manufacturer part number|part number|item model number|model number|manufacturer|unit count|number of items|item package quantity|package quantity|external testing certification|best sellers rank|customer reviews|date first available|country of origin|department|is discontinued by manufacturer|generic name|included components count|import designation|specific uses for product|product dimensions per unit)\b/i;

/** Listing specs minus junk rows and duplicates, most useful first (keeps rows like RAM that sit far down). */
export function usefulSpecs(specs: string[] = []): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of specs) {
    const s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s || s.length > 220) continue;
    const key = s.split(':')[0].trim();
    if (JUNK_SPEC.test(key) || /n[aã]o aplic[aá]vel|not applicable|^\s*-\s*$/i.test(s)) continue;
    const norm = s.toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push(s);
  }
  return out;
}

/** Everything the listing says, unabridged: what the component guard checks claims against. */
export function fullEvidence(d: LeanProductData): string {
  return [d.title, ...(d.bullets || []), ...(d.specs || []), d.description || '', d.reviewsSummary || '', ...(d.reviewSnippets || [])].join(' | ');
}

export function evidenceBlock(d: LeanProductData): string {
  const lines: string[] = [];
  lines.push(`PRODUCT TITLE: ${d.title}`);
  const bullets = (d.bullets || []).map((b) => b.trim()).filter(Boolean).slice(0, 15);
  if (bullets.length) lines.push(`KEY FEATURES FROM THE LISTING:\n- ${bullets.join('\n- ')}`);
  const specs = usefulSpecs(d.specs).slice(0, 50);
  if (specs.length) lines.push(`SPECIFICATIONS:\n- ${specs.join('\n- ')}`);
  if (d.description) lines.push(`DESCRIPTION:\n${d.description.replace(/\s+/g, ' ').slice(0, 2200)}`);
  if (d.reviewsSummary) lines.push(`WHAT BUYERS SAY (summary): ${d.reviewsSummary.slice(0, 600)}`);
  const reviews = (d.reviewSnippets || []).map((r) => r.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 6);
  if (reviews.length) lines.push(`BUYER REVIEW SNIPPETS:\n- ${reviews.map((r) => r.slice(0, 240)).join('\n- ')}`);
  return lines.join('\n\n');
}

function buildWriterPrompt(d: LeanProductData, targetWords: number, persona?: ChannelPersona): string {
  // Voice style only — persona "angle" text carries its own word counts, which would fight the length target.
  const personaLine = persona?.voiceDescription
    ? `\n- Channel voice: ${persona.voiceDescription.replace(/\b\d+\s*[-–]\s*\d+\s*(?:words|minutes?|mins?)\b/gi, '').slice(0, 300)}`
    : '';
  const { play } = productKind(d.title, d.breadcrumb);
  const long = targetWords >= 800;
  const hasReviews = !!(d.reviewsSummary || (d.reviewSnippets || []).length);
  const w = (share: number) => Math.round((targetWords * share) / 5) * 5;
  const mainFeatures = long ? '6 to 8' : '5 or 6';
  const extras = long ? '6 to 8' : '4 to 6';
  return `You are the scriptwriter for a fast-growing YouTube product review channel. Your scripts sell: viewers finish the video feeling they understand the product completely and that it solves a real problem in their life, so they click the link. You do it with real facts and vivid everyday benefits, never with hype or invented claims.

Write the full voiceover for a review of ${d.spokenName}, a ${play.noun}. It will be read aloud by a narrator.

LENGTH: about ${targetWords} words (between ${Math.round(targetWords * 0.95)} and ${Math.round(targetWords * 1.05)}). The video must run the full length, so write every section fully.

${playbookBlock(d.title, d.breadcrumb)}

HOW TO EXPLAIN A FEATURE (use this rhythm, but vary the wording every time):
  what it is in plain words, then what that means for the viewer, then a real moment in their day where they feel it.
  Example spirit (shape only, never copy it): "It charges over [connector]. That means the same cable as your phone. So one charger in your bag covers both."
Every spec gets translated into a benefit. Never list specs without saying why they matter.

STRUCTURE: write these sections in this exact order. Put each section title alone on its own line inside double square brackets, like [[Hook]], then the spoken text below it.
[[Hook]] (~${w(0.06)} words) exactly 3 short sentences:
  1) the buyer's real problem or wish plus ONE striking fact or number from the data;
  2) name ${d.spokenName} and promise the payoff (by the end they will know if it is right for them);
  3) a curiosity line: tease the most useful detail or the one catch, which you pay off later.
  Never open with "hey guys", "welcome back", "in this video" or the channel name.
[[Who It's For]] (~${w(0.12)} words) 3 specific people, one or two sentences each: who they are, the exact moment they use it, and the listed feature that makes it fit. The viewer should think "that's me".
[[Key Features]] (~${w(long ? 0.38 : 0.36)} words) the ${mainFeatures} features buyers care about most (follow the buyer priority list above), each with the feature rhythm. Use smooth spoken transitions ("Next up", "Here's where it gets interesting", "Now, the part you'll use every day").
[[Everything Else It Does]] (~${w(0.15)} words) a quick rapid-fire run through ${extras} more features, functions, modes, controls, compatibility notes or in-the-box items from the data that were not covered yet: one punchy benefit sentence each. This is where the viewer realises how much they get. Never repeat a feature from Key Features.
${hasReviews ? `[[What Buyers Say]] (~${w(0.07)} words) 2 or 3 sentences paraphrasing what buyers praise most, from the review data only ("Buyers keep mentioning..."). No star ratings or counts unless the data gives them.\n` : ''}[[Honest Drawbacks]] (~${w(0.09)} words) open by paying off the hook's tease if it was a catch. Then 1 or 2 honest limits, each followed by who it won't bother or a simple workaround. Base them on the data: a limit the listing states, or a trade-off that follows directly from a listed spec. Keep it fair and short; never claim the product lacks something unless the listing says so. Never invent vague weaknesses ("power consumption", "it is heavy", "some users may") that the data does not support; if the data has no real limit, say plainly who it is not designed for instead.
[[Verdict]] (~${w(0.11)} words) confident wrap-up: recap the 2 or 3 biggest reasons to buy in one breath, then "buy it if you're..." (specific people and the feature that decides it) and one "skip it if you're..." line. End with a line that makes the viewer picture owning it.
[[Closing]] exactly these two sentences and nothing else:
${EXACT_DISCLOSURE}
${DEFAULT_CTA}

SELLING RULES:
- Benefits before specs. Talk about the viewer's life ("you", "your desk", "your commute"), not about the product in the abstract.
- Use as many DIFFERENT facts from the product data as you can: features, specs, modes, materials, compatibility, accessories, what is in the box. A viewer should not need to read the listing after watching.
- Use the "Real-life moments" for this product type; make each moment specific and visual.
- Positive and confident: drawbacks are at most a tenth of the script. No hedging words like "decent", "okay", "fine", "not bad", "might be".
- Answer the obvious buyer question for this product type before they ask it (setup, compatibility, comfort, durability), using the data.
- Say the product name naturally 3 or 4 times across the script; otherwise "it".

FACT RULES:
- Use only facts from the product data below. Do not invent numbers, features, parts, prices, ratings, awards or comparisons with other brands, other models or "other chargers/laptops/speakers".
- Keep the qualifier the data gives: "300W peak" stays "300 watts peak", "up to 10 hours" stays "up to".
- If the data is thin, do NOT pad: never read dimensions one by one, never restate the same fact twice, never invent filler. A shorter, punchy script beats a padded one; spend the spare words on real-life moments for the facts you have.
- If the data contradicts itself (for example a catalogue row disagrees with the title or the key features), trust the title and key features and leave the conflicting row out.
- Skip boring catalogue details (model numbers, part numbers, manufacturer or seller names, exact box dimensions digit by digit). Mention size or weight only as a benefit ("light enough to carry in one hand at 4.8 pounds").
- Only claim it works with a specific device, accessory or system if the data says so (for example, do not say a turntable plugs straight in unless a phono input is listed).
- Only talk about parts and specs this product actually has according to the data. A keyboard has no RAM; a wired device has no battery; an amplifier has no app unless listed.
- Never say a price or a dollar amount.
- Write numbers as digits with units, exactly as the data gives them; they are converted to speech later.
- Every number you say must appear in the product data. Examples in these instructions are NOT product facts.

${AUDIENCE_RULES}
${personaAnchorBlock(d.title, d.bullets || [], d.specs || [])}
${studentCodingBlock(d.title, d.bullets || [], d.specs || [], d.breadcrumb)}

STYLE RULES:
- Short, clear sentences, mostly 8 to 16 words. Vary the rhythm: a short punchy line after two longer ones.
- Simple, warm words anyone can follow, from a teenager to a grandparent.
- Speak directly to the viewer ("you"). Contractions always.
- No markdown, no bullet points, no stage directions, no emojis. Only the section title lines and the spoken words.
- Vary sentence length: mix short punchy lines with longer flowing ones. Never stack many 4-word sentences in a row.
- Write for the ear: no symbols (/ ≤ ≥ × ~ + |), no codec or spec lists longer than 3 items (say "LDAC, aptX and more"), no model or chip part numbers, and no exact dimensions read as a list of numbers.
- Avoid these words: perfect, great, solid, reliable, immersive, impressive, seamless, game changer, powerhouse, unparalleled, revolutionary, sponsored. Avoid the phrases "let's dive", "in conclusion", "when it comes to", "in terms of".${personaLine}

PRODUCT DATA:
${evidenceBlock(d)}

Now write the complete script, starting with [[Hook]].`;
}

/** Split "[[Section]]\ntext" output into sections; tolerant of missing/odd markers. */
export function parseSections(raw: string): LeanScriptSection[] {
  const text = String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^```[a-z]*\s*|```\s*$/gim, '')
    .trim();
  const re = /^\s*(?:\[\[\s*([^\]\n]{2,40}?)\s*\]\]|#{1,4}\s*([^\n]{2,40}?)\s*$|\*\*\s*([^*\n]{2,40}?)\s*\*\*\s*:?\s*$)\s*$/gm;
  const marks: Array<{ name: string; start: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    marks.push({ name: (m[1] || m[2] || m[3] || '').trim(), start: m.index, end: m.index + m[0].length });
  }
  if (marks.length === 0) return [{ section: 'Review', text: text.replace(/\[\[[^\]]*\]\]/g, '').trim() }];
  const out: LeanScriptSection[] = [];
  const pre = text.slice(0, marks[0].start).trim();
  if (pre && countWords(pre) > 8) out.push({ section: 'Intro', text: pre });
  marks.forEach((mk, i) => {
    const body = text.slice(mk.end, i + 1 < marks.length ? marks[i + 1].start : text.length).replace(/\[\[[^\]]*\]\]/g, '').trim();
    if (body) out.push({ section: mk.name, text: body });
  });
  return out;
}

// AGENTS.md banned words: the prompt asks the model to avoid them, but free-tier models still slip
// ("a great product", "a perfect fit"), so swap them deterministically for plain neutral words.
const BANNED_SWAPS: Array<[RegExp, string]> = [
  [/\bgame[- ]?changers?\b/gi, 'big upgrade'],
  [/\bpowerhouses?\b/gi, 'strong performer'],
  [/\bperfect(ly)?\b/gi, 'ideal$1'],
  [/\bgreat\b/gi, 'good'],
  [/\bsolid\b/gi, 'sturdy'],
  [/\breliabl(e|y)\b/gi, 'dependabl$1'],
  [/\bimmersive\b/gi, 'absorbing'],
  [/\bimpressive(ly)?\b/gi, 'notable$1'],
  [/\bseamless(ly)?\b/gi, 'smooth$1'],
  [/\bunparalleled\b/gi, 'rare'],
  [/\brevolutionary\b/gi, 'new'],
];
export function scrubBannedWords(text: string): string {
  let out = text;
  for (const [re, rep] of BANNED_SWAPS) {
    out = out.replace(re, (m, g1) => {
      const r = rep.replace('$1', g1 || '');
      return m[0] === m[0].toUpperCase() ? r[0].toUpperCase() + r.slice(1) : r;
    });
  }
  return out.replace(/\ban (good|sturdy|dependabl|smooth|new|big|strong|rare|notabl)/gi, (m, w) => `${m[0] === 'A' ? 'A' : 'a'} ${w}`)
    .replace(/\ba (ideal|absorbing)/gi, (m, w) => `${m[0] === 'A' ? 'An' : 'an'} ${w}`);
}

/** Make sure the script ends with the verbatim disclosure followed by exactly one CTA sentence. */
export function ensureClosing(sections: LeanScriptSection[], cta: string = DEFAULT_CTA): LeanScriptSection[] {
  const isClosing = (s: LeanScriptSection) => /closing|cta|call to action|outro/i.test(s.section);
  const body = sections.filter((s) => !isClosing(s)).map((s) => ({
    ...s,
    text: scrubBannedWords(s.text)
      .split(/(?<=[.!?])\s+/)
      .filter((x) => !/affiliate link|small commission/i.test(x))
      .join(' ')
      .trim(),
  })).filter((s) => s.text);
  return [...body, { section: 'Closing', text: `${EXACT_DISCLOSURE} ${cta}` }];
}

export function joinSections(sections: LeanScriptSection[]): string {
  return sections.map((s) => s.text.trim()).filter(Boolean).join('\n\n');
}

function hasDrawbacks(sections: LeanScriptSection[]): boolean {
  return sections.some((s) => /drawback|limit|downside|trade.?off|honest/i.test(s.section) && countWords(s.text) >= 25);
}

function hasVerdict(sections: LeanScriptSection[]): boolean {
  return sections.some((s) => /verdict|wrap|final|should you buy/i.test(s.section) && countWords(s.text) >= 25);
}

/**
 * Write a complete script. One AI call; a second only if the first came back far too short,
 * missing its drawbacks/verdict, or unparseable. Never throws for quality — always returns a script
 * (throws only if every AI provider is down).
 */
export async function writeLeanScript(
  provider: AIProvider,
  data: LeanProductData,
  targetWords: number,
  persona?: ChannelPersona,
): Promise<LeanScriptResult> {
  let best: LeanScriptSection[] | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const prompt = buildWriterPrompt(data, targetWords, persona) + (attempt > 1
      ? `\n\nIMPORTANT: your previous answer was too short or skipped sections. Write ALL six sections fully, about ${targetWords} words in total.`
      : '');
    const raw = await generateText(provider, prompt, { task: 'script' });
    const sections = parseSections(raw);
    const words = countWords(joinSections(sections));
    const complete = hasDrawbacks(sections) && hasVerdict(sections);
    if (!best || countWords(joinSections(sections)) > countWords(joinSections(best))) best = sections;
    console.log(`[LeanScript] draft ${attempt}: ${words} words, ${sections.length} sections${complete ? '' : ' (missing drawbacks/verdict)'}`);
    if (complete && words >= targetWords * 0.8) break;
  }
  const audienceFixed = await enforceSpecificAudience(provider, ensureClosing(best || []), data);
  const sections = finalizeLeanSections(audienceFixed, data);
  const script = joinSections(sections);
  return { script, sections, wordCount: countWords(script) };
}

/**
 * Code-only polish after writing (no AI calls):
 *  - drops sentences that mention parts/specs the listing never mentions (RAM in a keyboard video),
 *  - computers/monitors: keeps the students & coding moment short (max 3 sentences) and positive.
 */
/** Make text speakable: symbols the voice would read oddly or skip ("≤0.003%", "LDAC/aptX/AAC"). */
export function speakableText(text: string): string {
  return String(text || '')
    .replace(/≤\s*/g, 'as low as ')
    .replace(/≥\s*/g, 'over ')
    .replace(/(^|[\s(])[–−-](\d)/g, '$1minus $2')
    .replace(/\s*[~≈]\s*(?=\d)/g, ' about ')
    // Slash lists: "LDAC/aptX Lossless/aptX HD/AAC" -> "LDAC, aptX Lossless and more"; "A/B" -> "A and B".
    .replace(/\b[\w+.-]+(?:\s[A-Z][A-Za-z]{1,9})?(?:\/[\w+.-]+(?:\s[A-Z][A-Za-z]{1,9})?)+\b/g, (m) => {
      if (/^\d+\/\d+\b/.test(m)) return m; // fractions like 1/2 are handled by speech prep
      if (/^(?:https?|www)/i.test(m)) return m;
      const parts = m.split('/').map((x) => x.trim()).filter(Boolean);
      if (parts.length === 2) return parts.every((x) => /\d/.test(x)) ? parts.join(', ') : `${parts[0]} and ${parts[1]}`;
      return `${parts[0]}, ${parts[1]} and more`;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

export function finalizeLeanSections(sections: LeanScriptSection[], data: LeanProductData): LeanScriptSection[] {
  let out = dropUngroundedComponentSentences(sections, fullEvidence(data), data.title)
    .map((s) => (/closing/i.test(s.section) ? s : { ...s, text: speakableText(s.text) }));
  if (detectComputingKind(data.title, data.breadcrumb)) out = trimCodingSentences(out, 3);
  return out;
}

/** @deprecated kept for older imports; the coding moment is now handled in the prompt + finalizeLeanSections. */
export async function enforceCodingCoverage(
  _provider: AIProvider,
  sections: LeanScriptSection[],
  data: LeanProductData,
  _allowAiRewrite = true,
): Promise<LeanScriptSection[]> {
  return finalizeLeanSections(sections, data);
}

const AUDIENCE_SECTIONS = /who.?it.?s.?for|who should|audience|verdict|drawback|limit|skip/i;

function audienceIssues(sections: LeanScriptSection[]) {
  return sections
    .filter((s) => AUDIENCE_SECTIONS.test(s.section))
    .flatMap((s) => findVagueAudience(s.text).map((i) => ({ section: s.section, ...i })));
}

/**
 * Code gate: "for students, workers, etc." never ships. One targeted rewrite of only the
 * offending sections (with the vague lines quoted back); if that still comes back vague, the
 * vague sentences are dropped so the rest of the section stands.
 */
export async function enforceSpecificAudience(
  provider: AIProvider,
  sections: LeanScriptSection[],
  data: LeanProductData,
  allowAiRewrite = true,
): Promise<LeanScriptSection[]> {
  const issues = audienceIssues(sections);
  if (issues.length === 0) return sections;
  console.warn(`[LeanScript] ${issues.length} vague audience line(s): ${issues.map((i) => `"${i.sentence.slice(0, 60)}"`).join('; ')}`);
  let current = sections;
  if (allowAiRewrite) {
    const names = Array.from(new Set(issues.map((i) => i.section)));
    const marked = current.filter((s) => names.includes(s.section)).map((s) => `[[${s.section}]]\n${s.text}`).join('\n\n');
    const prompt = `Rewrite these sections of a spoken YouTube review of ${data.spokenName}. Keep their length, meaning, order and section title lines. Fix ONLY the audience lines quoted below: each must name a specific person, their exact task or moment, and the listed spec (with its number) that makes the product fit or rules it out.

VAGUE LINES TO FIX:
${issues.map((i) => `- "${i.sentence}" (${i.reason})`).join('\n')}

${AUDIENCE_RULES}
${personaAnchorBlock(data.title, data.bullets || [], data.specs || [])}

Use only facts from the product data. No markdown. Write numbers as digits with units.

PRODUCT DATA:
${evidenceBlock(data)}

SECTIONS:
${marked}

Return only the rewritten sections, each starting with its [[Section]] title line.`;
    try {
      const raw = await generateText(provider, prompt, { task: 'script' });
      const rewritten = parseSections(raw);
      const byName = new Map(rewritten.map((s) => [s.section.toLowerCase(), s.text]));
      const merged = current.map((s) => {
        const t = byName.get(s.section.toLowerCase());
        // Accept a rewrite only if it is not much shorter and is cleaner than before.
        if (!t || countWords(t) < countWords(s.text) * 0.7) return s;
        if (findVagueAudience(t).length >= findVagueAudience(s.text).length) return s;
        return { ...s, text: t };
      });
      current = merged;
    } catch (e) {
      console.warn('[LeanScript] audience rewrite failed:', (e as Error)?.message || e);
    }
  }
  // Salvage: drop any vague audience sentence that is still there.
  const out = current.map((s) => (AUDIENCE_SECTIONS.test(s.section) ? { ...s, text: dropVagueAudienceSentences(s.text) } : s)).filter((s) => s.text.trim());
  const left = audienceIssues(out).length;
  console.log(`[LeanScript] audience specificity: ${issues.length} vague → ${left} after fix`);
  return out;
}

/**
 * Lengthen or shorten an existing script to roughly `targetWords`, keeping its order and ending.
 * Used by the duration fitter after measuring the real voiceover length.
 */
export async function resizeLeanScript(
  provider: AIProvider,
  current: LeanScriptResult,
  data: LeanProductData,
  targetWords: number,
  cta: string = DEFAULT_CTA,
): Promise<LeanScriptResult> {
  const now = current.wordCount;
  const longer = targetWords > now;
  const marked = current.sections.map((s) => `[[${s.section}]]\n${s.text}`).join('\n\n');
  const prompt = `Here is a spoken YouTube review script for ${data.spokenName}. It is ${now} words and must become about ${targetWords} words (${longer ? 'add' : 'remove'} about ${Math.abs(targetWords - now)} words).

${longer
    ? 'Make it longer by covering MORE features, functions and in-the-box items from the product data (add them to Key Features and Everything Else It Does), each with a plain benefit and a real-life moment. In Who It\'s For, every person must stay specific: who they are, their exact task, and the listed spec that makes it fit (never "students, professionals, etc."). Use only facts from the product data. Do not repeat points.'
    : 'Make it shorter by tightening wordy sentences and removing the weakest repeated points. Keep every section, keep the drawbacks and the verdict.'}${detectComputingKind(data.title, data.breadcrumb) ? ' Keep the one short students and coding moment as it is; do not add more coding talk.' : ''}
Keep the same section order and the [[Section]] title lines. Keep the [[Closing]] section exactly as it is. Simple words for any age group. No markdown.

PRODUCT DATA:
${evidenceBlock(data)}

SCRIPT:
${marked}

Return the full revised script, starting with [[Hook]].`;
  const raw = await generateText(provider, prompt, { task: 'script' });
  const sections = finalizeLeanSections(await enforceSpecificAudience(provider, ensureClosing(parseSections(raw), cta), data, false), data);
  const script = joinSections(sections);
  const result = { script, sections, wordCount: countWords(script) };
  // A broken rewrite (dropped sections / far off) is worse than the original.
  if (!hasVerdict(sections) || (longer ? result.wordCount < now : result.wordCount > now) ) {
    console.warn(`[LeanScript] resize to ${targetWords} gave ${result.wordCount} words — keeping the previous version`);
    return current;
  }
  console.log(`[LeanScript] resized ${now} → ${result.wordCount} words (target ${targetWords})`);
  return result;
}
