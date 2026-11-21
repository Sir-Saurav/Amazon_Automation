/**
 * Shorts truth machine (Phase 8): the shorts path shares the long-form engine's
 * Fact Sheet, claim gates, sentence contract (digits + fact_ids + role) and
 * verifier. A short that fails a hard gate is needs_review, never shipped.
 *
 * Structure (plan 8.3, 45-58 s / 120-150 words):
 *   hook (<= 12 words, <= 2 s spoken) → "If you're [persona]…" → 3 strongest
 *   facts as problem→payoff → one honest limit or not-for line → verdict +
 *   verbatim affiliate disclosure → single CTA ("link is on screen and in the
 *   description").
 */

import type { FactSheet, GateIssue, WriterSentence } from './scriptEngine/types';
import { runClaimGates } from './scriptEngine/claimGates';
import { factLines } from './scriptEngine/factSheet';
import type { BuyerMap } from './scriptEngine/buyerMap';
import { generateText, type AIProvider } from './aiUtils';
import { findVagueAudience } from './audienceSpecificity';
import { searchName, shortsTitle, listingHooks } from './seoTitle';

export const DISCLOSURE_LINE =
  'The link below is an affiliate link, so I may earn a small commission at no extra cost to you.';

export interface ShortsBeats {
  hook: string;
  persona_line: string;
  facts: string[];
  limit: string;
  verdict: string;
  cta: string;
}

export interface ShortsWriterSentence extends WriterSentence {
  beat: keyof ShortsBeats;
}

export function buildShortsScriptPrompt(
  spokenName: string,
  sheet: FactSheet,
  buyerMap: BuyerMap | null,
  chosenHook: string
): string {
  const personas = (buyerMap?.personas || [])
    .slice(0, 4)
    .map((p) => `- ${p.who} — pain: ${p.pain} — facts: ${p.fact_ids.join(',')}`)
    .join('\n');
  return `You write a YouTube SHORT (45-58 seconds when spoken, 120-150 words) for a product-review channel.
Every sentence must be true. Use ONLY the facts below.

SPOKEN_NAME: ${spokenName}
HOOK (use it exactly as the first sentence): "${chosenHook}"

FACTS:
<<<
${factLines(sheet, 6000)}
>>>
${personas ? `\nPERSONAS:\n${personas}\n` : ''}
STRUCTURE, in this exact order:
1. hook: the chosen hook, verbatim.
2. persona_line: ONE sentence, "If you're [who] and [pain], listen up." (a real persona above). [who] is a specific person doing a specific task (e.g. "a commuter who needs the battery to last a full day plus the train home"), never a bare group like "a student" or "a professional".
3. facts: the 3 STRONGEST facts as problem -> payoff lines. Numbers as digits with unit exactly as in the fact.
4. limit: ONE honest limit or not-for line, ONLY if a fact confirms it (kind absence/warning/review). Never invent a weakness.
5. verdict: "Buy it if... skip it if..." — one sentence naming specific people and the fact that decides it (never "students and professionals").
6. cta: "${DISCLOSURE_LINE}" followed by exactly ONE sentence telling viewers the link is on screen and in the description.

RULES:
- One sentence per item; total 120-150 words.
- Sentences 6-18 words. Contractions. Vary openings. At most one question.
- Never mention prices, competitors, or anything the facts do not state.
- No banned words: perfect, great, solid, reliable, immersive, impressive, seamless, gamechanger, powerhouse, unparalleled, revolutionary, sponsored.

Return ONLY JSON:
{"hook":{"sentence":"...","fact_ids":[]},
 "persona_line":{"sentence":"...","fact_ids":[]},
 "facts":[{"sentence":"...","fact_ids":["F03"]}],
 "limit":{"sentence":"...","fact_ids":["F10"]}  (or null if no grounded limit),
 "verdict":{"sentence":"...","fact_ids":[]},
 "cta":{"disclosure":"${DISCLOSURE_LINE}","sentence":"...","fact_ids":[]}}`;
}

/** Parse the shorts writer JSON into gated sentences (falls back to plain split). */
export function parseShortsOutput(raw: string): { beats: ShortsBeats; sentences: ShortsWriterSentence[] } | null {
  let t = String(raw || '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  let parsed: any;
  try {
    parsed = JSON.parse(t.slice(start, end + 1));
  } catch {
    try { parsed = JSON.parse(t.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1')); }
    catch { return null; }
  }
  const fix = (s: unknown): string => {
    let x = String(s || '').trim().replace(/\s+/g, ' ');
    if (x && !/[.!?]$/.test(x)) x += '.';
    return x;
  };
  const beat = (key: keyof ShortsBeats, sentence: string, factIds: string[]): ShortsWriterSentence => ({
    sentence,
    fact_ids: factIds,
    role: key === 'limit' ? 'limit' : key === 'verdict' ? 'verdict' : key === 'cta' ? 'cta' : 'claim',
    beat: key,
  });

  const beats: ShortsBeats = {
    hook: fix(parsed?.hook?.sentence),
    persona_line: fix(parsed?.persona_line?.sentence),
    facts: (Array.isArray(parsed?.facts) ? parsed.facts : []).map((f: any) => fix(f?.sentence)).filter(Boolean),
    limit: parsed?.limit ? fix(parsed.limit.sentence) : '',
    verdict: fix(parsed?.verdict?.sentence),
    cta: fix(parsed?.cta?.sentence),
  };
  // "If you're a student, listen up" sells nothing: a vague persona line is dropped (hook flows into facts).
  if (beats.persona_line && findVagueAudience(beats.persona_line).length > 0) {
    console.warn(`[Shorts] dropped vague persona line: "${beats.persona_line}"`);
    beats.persona_line = '';
  }
  if (beats.verdict && findVagueAudience(beats.verdict).length > 0) {
    console.warn(`[Shorts] verdict names generic groups: "${beats.verdict}"`);
  }
  const sentences: ShortsWriterSentence[] = [];
  if (beats.hook) sentences.push(beat('hook', beats.hook, []));
  if (beats.persona_line) sentences.push(beat('persona_line', beats.persona_line, []));
  (Array.isArray(parsed?.facts) ? parsed.facts : []).forEach((f: any) => {
    const s = fix(f?.sentence);
    if (s) sentences.push(beat('facts', s, (Array.isArray(f?.fact_ids) ? f.fact_ids : []).map(String)));
  });
  if (beats.limit) sentences.push(beat('limit', beats.limit, (Array.isArray(parsed?.limit?.fact_ids) ? parsed.limit.fact_ids : []).map(String)));
  if (beats.verdict) sentences.push(beat('verdict', beats.verdict, (Array.isArray(parsed?.verdict?.fact_ids) ? parsed.verdict.fact_ids : []).map(String)));
  if (beats.cta) {
    sentences.push(beat('cta', DISCLOSURE_LINE, []));
    sentences.push(beat('cta', beats.cta, (Array.isArray(parsed?.cta?.fact_ids) ? parsed.cta.fact_ids : []).map(String)));
  }
  if (sentences.length === 0) return null;
  return { beats, sentences };
}

export interface ShortsValidation {
  gateIssues: GateIssue[];
  structuralErrors: string[];
  passed: boolean;
}

/** Plan 8.4: claim gates + shorts structural rules. */
export function validateShortsScriptV2(
  sentences: ShortsWriterSentence[],
  sheet: FactSheet,
  ctx: { spokenName: string; neverMention?: string[]; productType?: string }
): ShortsValidation {
  const gateIssues: GateIssue[] = runClaimGates(sentences, sheet, {
    spokenName: ctx.spokenName,
    profile: { product_type: ctx.productType || '', never_mention: ctx.neverMention || [] },
    fullScriptSoFar: '',
  });

  const fullScript = sentences.map((s) => s.sentence).join(' ');
  const wordCount = fullScript.split(/\s+/).filter(Boolean).length;
  const structuralErrors: string[] = [];
  if (wordCount < 120 || wordCount > 150) structuralErrors.push(`word count ${wordCount} outside 120-150`);
  const hook = sentences.find((s) => s.beat === 'hook');
  if (hook) {
    const hookWords = hook.sentence.split(/\s+/).filter(Boolean).length;
    if (hookWords > 14) structuralErrors.push(`hook is ${hookWords} words (max ~12-14 for a 2-second spoken hook)`);
  }
  const disclosureCount = (fullScript.match(new RegExp(DISCLOSURE_LINE.replace(/[.*+?^${}()|[\\]]/g, '\\$&'), 'gi')) || []).length;
  if (disclosureCount !== 1) structuralErrors.push(`affiliate disclosure must appear exactly once (found ${disclosureCount})`);
  if (sentences.length === 0 || sentences[sentences.length - 1].beat !== 'cta') {
    structuralErrors.push('short must end on the CTA sentence');
  }

  return {
    gateIssues,
    structuralErrors,
    passed: gateIssues.filter((g) => g.severity === 'hard').length === 0 && structuralErrors.length === 0,
  };
}

/** Drop hard-failed sentences; keep the rest only if >= 70% of the word floor. */
export function salvageShorts(
  sentences: ShortsWriterSentence[],
  validation: ShortsValidation,
  wordFloor = 84 // 70% of 120
): { kept: ShortsWriterSentence[]; droppedCount: number } {
  const bad = new Set(
    validation.gateIssues.filter((g) => g.severity === 'hard').map((g) => g.sentence).filter(Boolean)
  );
  const kept = sentences.filter((s) => !bad.has(s.sentence));
  const words = kept.map((s) => s.sentence).join(' ').split(/\s+/).filter(Boolean).length;
  if (words < wordFloor) return { kept: [], droppedCount: sentences.length - kept.length };
  return { kept, droppedCount: sentences.length - kept.length };
}

// =============================================================================
// LEGACY PLANNER API (Phase 8 reconstruction)
//
// Consumed by `src/BatchMode.tsx` (generateShortsPlan + fetchShortsStockAssets)
// and `src/utils/shortsRenderer.ts` (ShortsPlan / ShortsShot). The original
// file was untracked in git; this reconstruction matches the exact consumer
// contract: shotList timestamps that the renderer stretches onto the real
// voiceover length, captions from onScreenText/spokenLine, the verdict-score
// badge driven by `score` (0 = badge hidden, never a hardcoded number), and
// the SEO metadata BatchMode writes to <title>_SHORTS_metadata.txt.
// =============================================================================

export interface ShortsShot {
  /** "0:00-0:04" display range (renderer re-times these onto the real audio). */
  timeRange: string;
  startSec: number;
  endSec: number;
  /** What the voiceover says in this shot (caption fallback). */
  spokenLine: string;
  /** Short on-screen caption; renderer prefers this over spokenLine. */
  onScreenText?: string;
  visualType: 'product_image' | 'stock_video' | 'text_card';
  /** Image index (product_image) or stock-search query (stock_video). */
  visualQueryOrIndex: number | string;
  transition: 'cut' | 'crossfade';
  /** Beat role; the renderer finds the verdict shot by role === 'verdict'. */
  role?: 'hook' | 'fact' | 'limit' | 'verdict' | 'cta';
}

export interface ShortsPlan {
  shotList: ShortsShot[];
  affiliateLink: string;
  /** Hook caption drawn in the 0-3 s pattern-interrupt pill. */
  firstFrameText: string;
  /** Channel score (7.5-9.0) parsed from the verdict; 0 hides the badge. */
  score: number;
  /** The spoken shorts script (BatchMode sends this to /api/tts). */
  audioScript: string;
  seoTitle: string;
  seoDescription: string;
  pinnedComment: string;
  /** 6-10 search tags for the Short (product name, type, "shorts"). */
  seoTags?: string[];
}

export interface ShortsPlanParams {
  title: string;
  price?: string;
  asin?: string;
  features?: Array<{ id?: string; cluster?: string; number?: string; plain_meaning?: string; scenario?: string; payoff?: string } | string>;
  pros?: string[];
  cons?: string[];
  category?: string;
  affiliateTag?: string;
  affiliateLink?: string;
  bullets?: string[];
  specs?: Array<{ key?: string; value?: string } | string>;
  reviewsSummary?: string;
  reviewSnippets?: string[];
  /** The long-form script (already gate-passed) — preferred source of truth. */
  mainScript?: string;
  /** Searchable product name for the title ("JBL Charge 6"); falls back to the title's first part. */
  displayName?: string;
}

/** Split a cleaned sentence list into word-count-safe prose lines. */
function splitSentencesForPlan(text: string): string[] {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 3);
}

/** Parse the channel score from a verdict sentence; 0 when none is stated. */
function parseScoreFromVerdict(verdictText: string): number {
  const m = verdictText.match(/\b(\d(?:\.\d)?|10)\s*(?:\/\s*10|out of (?:a possible )?10|out of ten)\b/i);
  if (!m) return 0;
  const v = parseFloat(m[1]);
  return v >= 5 && v <= 10 ? v : 0;
}

/** Build an Amazon link only when none was supplied; never alter a given link. */
function buildAffiliateLink(params: ShortsPlanParams): string {
  if (params.affiliateLink && params.affiliateLink.trim()) return params.affiliateLink.trim();
  const tag = (params.affiliateTag || '').trim();
  const asin = (params.asin || '').trim();
  if (asin && tag) return `https://www.amazon.com/dp/${asin}?tag=${tag}`;
  if (asin) return `https://www.amazon.com/dp/${asin}`;
  return '';
}

function planEvidencePool(params: ShortsPlanParams): string[] {
  const pool: string[] = [];
  const push = (s: unknown) => {
    const t = String(s || '').trim();
    if (t.length >= 8) pool.push(t);
  };
  for (const f of params.features || []) {
    if (typeof f === 'string') push(f);
    else push([f.plain_meaning, f.number ? `(${f.number})` : '', f.payoff].filter(Boolean).join(' '));
  }
  for (const s of params.specs || []) {
    if (typeof s === 'string') push(s);
    else push([s.key, s.value].filter(Boolean).join(': '));
  }
  for (const b of params.bullets || []) push(b);
  for (const p of [...(params.pros || []), ...(params.cons || [])]) push(p);
  if (params.reviewsSummary) push(`buyers say: ${params.reviewsSummary}`);
  for (const r of params.reviewSnippets || []) push(`buyer review: ${r}`);
  return pool.slice(0, 14);
}

/** The AI shot at a 45-58 s shorts script grounded ONLY in the listing lines. */
function buildPlanScriptPrompt(spokenName: string, params: ShortsPlanParams, evidence: string[]): string {
  return `You write a YouTube SHORT script (45-58 seconds, 120-150 words) for the product "${spokenName}".
Use ONLY the evidence lines below. Never invent a feature, number, brand or claim.

EVIDENCE (from the Amazon listing and buyer reviews):
${evidence.map((e) => `- ${e}`).join('\n') || '- (none)'}

Structure, in order, as JSON:
{"hook":"at most 12 words, a concrete buyer pain or striking verified detail",
 "facts":["3 sentences, each: a fact from the evidence -> what it changes for the buyer"],
 "limit":"1 honest limitation ONLY if the evidence confirms it, or empty string",
 "verdict":"one sentence: buy it if / skip it if, plus the channel score if you can fairly give one, e.g. 'my score is 8 out of 10'",
 "cta":"${DISCLOSURE_LINE} then one sentence pointing to the link in the description"}

Rules: digits with units exactly as in the evidence; no competitors; no prices; no banned words
(perfect, great, solid, reliable, immersive, impressive, seamless, gamechanger, powerhouse).
Only give a score if the evidence justifies confidence; otherwise omit "out of 10" from the verdict.
Return ONLY the JSON object.`;
}

function parsePlanScriptJson(raw: string): { hook: string; facts: string[]; limit: string; verdict: string; cta: string } | null {
  let t = String(raw || '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const p = JSON.parse(t.slice(start, end + 1));
    const fix = (s: unknown): string => {
      let x = String(s || '').trim().replace(/\s+/g, ' ');
      if (x && !/[.!?]$/.test(x)) x += '.';
      return x;
    };
    const hook = fix(p.hook);
    const facts = (Array.isArray(p.facts) ? p.facts : []).map((f: unknown) => fix(f)).filter(Boolean).slice(0, 4);
    const verdict = fix(p.verdict);
    const cta = fix(p.cta);
    if (!hook || facts.length === 0 || !verdict) return null;
    return { hook, facts, limit: fix(p.limit), verdict, cta };
  } catch {
    return null;
  }
}

/**
 * Deterministic fallback when the AI call fails: assemble the script from the
 * gate-passed mainScript sentences (already true) plus the verbatim disclosure.
 */
function fallbackPlanScript(params: ShortsPlanParams): { hook: string; facts: string[]; limit: string; verdict: string; cta: string } {
  const sentences = splitSentencesForPlan(params.mainScript || '');
  const hook = sentences[0] || `${(params.title || 'this product').split(/[|(-]/)[0].trim()} is worth a look.`;
  const body = sentences.slice(1);
  const mid = Math.floor(body.length * 0.6);
  return {
    hook,
    facts: body.slice(0, Math.max(2, Math.min(4, mid))),
    limit: body.find((s) => /(but|however|limit|drawback|downside)/i.test(s)) || '',
    verdict: body[mid] || body[body.length - 1] || `Overall, ${hook ? 'it earns a place on the shortlist' : 'it is worth a look'}.`,
    cta: `${DISCLOSURE_LINE} Check the link in the description.`,
  };
}

/** Build re-timed shots (the renderer stretches them onto the real audio). */
function buildShotList(parts: Array<{ sentence: string; role: ShortsShot['role'] }>): ShortsShot[] {
  const WORDS_PER_SEC = 2.6; // measured pace for the +4% shorts voiceover
  const GAP_SEC = 0.35;
  const shots: ShortsShot[] = [];
  let t = 0;
  parts.forEach((part, i) => {
    const dur = Math.max(2, part.sentence.split(/\s+/).filter(Boolean).length / WORDS_PER_SEC + GAP_SEC);
    const startSec = Math.round(t * 10) / 10;
    const endSec = Math.round((t + dur) * 10) / 10;
    const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    shots.push({
      timeRange: `${fmt(startSec)}-${fmt(endSec)}`,
      startSec,
      endSec,
      spokenLine: part.sentence,
      onScreenText: part.sentence,
      visualType: 'product_image',
      visualQueryOrIndex: part.role === 'hook' ? 0 : i % 4,
      transition: i === 0 || part.role === 'hook' ? 'cut' : 'crossfade',
      role: part.role,
    });
    t += dur;
  });
  return shots;
}

/** Shorts title: "{Name}: {payoff} #shorts", never a sentence fragment like "128 GB storage.". */
export function buildShortsTitle(name: string, hook: string): string {
  const n = String(name || '').replace(/\s+/g, ' ').trim() || 'This Gadget';
  const suffix = ' #shorts';
  const room = 90 - n.length - 2 - suffix.length;
  let payoff = String(hook || '').replace(/\s+/g, ' ').replace(/[.!]+$/, '').trim();
  // Drop the product name from the hook (it is already first) and any leading filler.
  payoff = payoff.replace(/^(so|and|but|okay|ok),?\s+/i, '');
  // The hook already names the product: use the hook itself as the title.
  if (payoff.toLowerCase().includes(n.toLowerCase()) && payoff.split(' ').length >= 4) {
    let whole = payoff.length > 90 - suffix.length ? payoff.slice(0, 90 - suffix.length) : payoff;
    if (whole.length < payoff.length) whole = whole.slice(0, whole.lastIndexOf(' ')).replace(/[\s,;:-]+$/, '');
    return `${whole.charAt(0).toUpperCase()}${whole.slice(1)}${suffix}`;
  }
  const words = payoff.split(' ').filter(Boolean);
  // A payoff of fewer than 4 words ("128 GB storage") is a fragment: use a buyer question instead.
  if (words.length < 4) payoff = 'Worth Buying? Quick Verdict';
  if (payoff.length > room) {
    let cut = payoff.slice(0, room);
    cut = cut.slice(0, Math.max(cut.lastIndexOf(' '), 10)).replace(/[\s,;:-]+$/, '');
    payoff = cut;
  }
  payoff = payoff.charAt(0).toUpperCase() + payoff.slice(1);
  return `${n}: ${payoff}${suffix}`;
}

function buildSeoMetadata(params: ShortsPlanParams, hook: string, verdict: string, affiliateLink: string) {
  const cleanTitle = String(params.title || '').replace(/\s+/g, ' ').trim();
  // Search name ("ASUS Vivobook Go 15 Laptop") first, then a short hook: never a bare spec fragment.
  const sn = searchName(cleanTitle);
  const usable = sn.base.split(' ').length >= 2;
  const name = usable ? sn.full : (params.displayName || cleanTitle.split(/[,|(\-–]/)[0]).trim().split(/\s+/).slice(0, 6).join(' ');
  const facts = [...(params.bullets || []), ...((params.specs || []) as any[]).map(s => typeof s === 'string' ? s : `${s?.key || ''} ${s?.value || ''}`)];
  const seoTitle = usable ? shortsTitle(sn, hook, listingHooks(facts)) : buildShortsTitle(name, hook);
  const seoTags = Array.from(new Set(['shorts', name.toLowerCase(), `${name.toLowerCase()} review`, (params.category && params.category !== 'tech') ? params.category.toLowerCase() : '', 'amazon finds'].filter(Boolean))).slice(0, 10);
  const lead = splitSentencesForPlan(params.mainScript || '').slice(0, 2).join(' ');
  const seoDescription = [
    lead || verdict,
    '',
    '🛒 Direct Buy Link (Amazon):',
    affiliateLink || '(link in the pinned comment)',
    '',
    'As an Amazon Associate I earn from qualifying purchases. ' + DISCLOSURE_LINE,
    '',
    `#shorts #${name.replace(/[^A-Za-z0-9]/g, '')} #ad`,
  ].join('\n');
  const pinnedComment = [
    '🛒 Direct Buy Link (Amazon):',
    affiliateLink || '(see the video description)',
    '',
    DISCLOSURE_LINE,
  ].join('\n');
  return { seoTitle, seoDescription, pinnedComment, seoTags };
}

/**
 * Legacy planner entry point (BatchMode short generation). Produces the whole
 * ShortsPlan: script → shots → captions → SEO metadata, without touching the
 * Phase-8 truth machine in dynamicScriptEngine (BatchMode passes its own
 * already-gate-passed mainScript, which is the preferred script source).
 */
export async function generateShortsPlan(
  provider: AIProvider,
  params: ShortsPlanParams
): Promise<ShortsPlan> {
  const spokenName = String(params.title || '').split(/[|(-]/)[0].trim() || 'this product';
  const evidence = planEvidencePool(params);

  let script = provider ? parsePlanScriptJson(await generateText(provider, buildPlanScriptPrompt(spokenName, params, evidence), { task: 'script' })) : null;
  if (!script) {
    console.warn('[ShortsEngine] plan-script AI failed/unparseable — using mainScript fallback');
    script = fallbackPlanScript(params);
  }

  const parts: Array<{ sentence: string; role: ShortsShot['role'] }> = [
    { sentence: script.hook, role: 'hook' },
    ...script.facts.map((f) => ({ sentence: f, role: 'fact' as const })),
    ...(script.limit ? [{ sentence: script.limit, role: 'limit' as const }] : []),
    { sentence: script.verdict, role: 'verdict' as const },
    { sentence: script.cta, role: 'cta' as const },
  ];

  const affiliateLink = buildAffiliateLink(params);
  const { seoTitle, seoDescription, pinnedComment, seoTags } = buildSeoMetadata(params, script.hook, script.verdict, affiliateLink);

  return {
    shotList: buildShotList(parts),
    affiliateLink,
    firstFrameText: script.hook,
    score: parseScoreFromVerdict(script.verdict),
    audioScript: parts.map((p) => p.sentence).join(' '),
    seoTitle,
    seoDescription,
    pinnedComment,
    seoTags,
  };
}

/**
 * Stock assets via the server's Pexels proxy (`/api/stock-video`, portrait
 * videos). Errors or a missing PEXELS_API_KEY resolve to [] so callers can
 * proceed with product images only. Returns items shaped like the renderer's
 * `stockVideos` option: { id, url, query }.
 */
export async function fetchShortsStockAssets(queries: string | string[]): Promise<Array<{ id: string; url: string; query: string }>> {
  const list = (Array.isArray(queries) ? queries : [queries]).map((q) => String(q || '').trim()).filter(Boolean);
  const out: Array<{ id: string; url: string; query: string }> = [];
  for (const query of list) {
    try {
      const res = await fetch(`/api/stock-video?type=video&keyword=${encodeURIComponent(query)}&orientation=portrait`);
      if (!res.ok) continue;
      const data = await res.json();
      if (data?.videoUrl) out.push({ id: `${query}-${out.length}`, url: data.videoUrl, query });
    } catch (err) {
      console.warn(`[ShortsEngine] stock asset fetch failed for "${query}":`, err);
    }
  }
  return out;
}
