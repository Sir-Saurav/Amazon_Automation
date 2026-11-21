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

/** Build the writer's input from scraped data, with a clean spoken name ("the Samsung S90H"). */
export function buildLeanProductData(src: {
  title: string;
  bullets?: string[];
  specs?: string[];
  description?: string;
  reviewsSummary?: string;
  reviewSnippets?: string[];
}): LeanProductData {
  const cleanTitle = normalizeSpecValue(cleanRawScrapeText(src.title || '')) || src.title || 'this product';
  const spoken = buildSpokenName(cleanTitle) || 'this product';
  return {
    title: src.title,
    spokenName: spoken.replace(/^the\s+/i, 'the '),
    bullets: src.bullets,
    specs: src.specs,
    description: src.description,
    reviewsSummary: src.reviewsSummary,
    reviewSnippets: src.reviewSnippets,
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

export function evidenceBlock(d: LeanProductData): string {
  const lines: string[] = [];
  lines.push(`PRODUCT TITLE: ${d.title}`);
  const bullets = (d.bullets || []).map((b) => b.trim()).filter(Boolean).slice(0, 12);
  if (bullets.length) lines.push(`KEY FEATURES FROM THE LISTING:\n- ${bullets.join('\n- ')}`);
  const specs = (d.specs || []).map((s) => s.trim()).filter(Boolean).slice(0, 25);
  if (specs.length) lines.push(`SPECIFICATIONS:\n- ${specs.join('\n- ')}`);
  if (d.description) lines.push(`DESCRIPTION:\n${d.description.replace(/\s+/g, ' ').slice(0, 1500)}`);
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
  const featureCount = targetWords >= 800 ? '7 to 9' : '5 to 7';
  return `You write spoken voiceover scripts for a friendly YouTube product review channel.
Write the full script for a review of ${d.spokenName}. It will be read aloud by a narrator.

LENGTH: about ${targetWords} words (between ${Math.round(targetWords * 0.95)} and ${Math.round(targetWords * 1.05)}). This is important — the video must run the full length, so write every section fully.

LANGUAGE LEVEL: simple, warm, conversational words that a teenager, a parent or a grandparent can all follow. (This is about wording only; the "Who It's For" people must be specific, see below.)
For EVERY technical term or spec, follow this pattern:
  1) say what it is in plain words,
  2) say what that actually means for the viewer,
  3) give a real-life moment where it helps (for example: a video call that doesn't freeze, a long flight, a busy morning, a kid doing homework, a movie night).
Never leave a spec unexplained. Talk about the viewer's real problems and how this product solves them.

STRUCTURE — write these sections in this exact order. Put each section title alone on its own line inside double square brackets, like [[Hook]], then the spoken text below it:
[[Hook]] exactly 3 short sentences, about 35 words in total. This decides whether people keep watching, so make every word count:
  1) the buyer's real problem plus ONE concrete number from the data (for example "Most laptops at this size die by lunch; this one lists 19 hours.");
  2) name ${d.spokenName} and promise the payoff: by the end they will know exactly who should buy it and who should skip it;
  3) an open loop: tease the one drawback that matters most, which you reveal in Honest Drawbacks (for example "and there is one catch most buyers miss, I'll get to it").
  Never open with "hey guys", "welcome back", "in this video" or the channel name.
[[Who It's For]] 3-4 specific people, one or two sentences each: who they are, the exact task or moment they use it for, and the listed spec (with its number) that makes it fit. Follow the WHO IT'S FOR rules below.
[[Key Features]] the ${featureCount} most useful features from the data, each explained with the 3-step pattern above. Use natural transitions between them.
[[Honest Drawbacks]] open by paying off the hook's teased catch ("Now, that catch I mentioned..."). Then 2-3 honest limitations, explained fairly, plus who should skip it. Base them on the data: either a limit the listing states, or a trade-off that follows directly from a listed spec (for example "integrated graphics, so it is not made for heavy gaming"). Do not claim the product lacks a part or feature unless the listing says so. Then one sentence that moves on to the verdict.
[[Verdict]] a clear wrap-up: "buy it if you're…" and "skip it if you're…" naming specific people and the spec that decides it (never "students and professionals"), and how it fits into everyday life.
[[Closing]] exactly these two sentences and nothing else:
${EXACT_DISCLOSURE}
${DEFAULT_CTA}

FACT RULES:
- Use only facts from the product data below. Do not invent numbers, features, prices, ratings, awards or comparisons with other brands.
- Never say a price or a dollar amount.
- Write numbers as digits with units (for example 16GB, 4.8GHz, 17.3 inch); they are converted to speech later.

${AUDIENCE_RULES}
${personaAnchorBlock(d.title, d.bullets || [], d.specs || [])}

STYLE RULES:
- Short, clear sentences. Vary the rhythm. Speak directly to the viewer ("you").
- No markdown, no bullet points, no stage directions, no emojis. Only the section title lines and the spoken words.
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
  const sections = await enforceSpecificAudience(provider, ensureClosing(best || []), data);
  const script = joinSections(sections);
  return { script, sections, wordCount: countWords(script) };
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
    ? 'Make it longer by adding more plain-language explanation and real-life examples to the Key Features, Who It\'s For and Honest Drawbacks sections. In Who It\'s For, every person must stay specific: who they are, their exact task, and the listed spec that makes it fit (never "students, professionals, etc."). Use only facts from the product data. Do not repeat points.'
    : 'Make it shorter by tightening wordy sentences and removing the weakest repeated points. Keep every section, keep the drawbacks and the verdict.'}
Keep the same section order and the [[Section]] title lines. Keep the [[Closing]] section exactly as it is. Simple words for any age group. No markdown.

PRODUCT DATA:
${evidenceBlock(data)}

SCRIPT:
${marked}

Return the full revised script, starting with [[Hook]].`;
  const raw = await generateText(provider, prompt, { task: 'script' });
  const sections = await enforceSpecificAudience(provider, ensureClosing(parseSections(raw), cta), data, false);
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
