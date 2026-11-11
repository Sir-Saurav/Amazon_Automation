/**
 * Fact Sheet (Phase 2): quote-anchored atomic facts.
 *
 * The AI extracts candidate facts; CODE verifies each quote appears verbatim in
 * the source, fills `numbers` and `entities` from the quote, and drops anything
 * it cannot verify. A missing video is better than a wrong one.
 */

import type { AIProvider } from '../aiUtils';
import { generateText } from '../aiUtils';
import type { ScrapedProductData } from '../dynamicScriptEngine';
import type { Fact, FactSheet, FactKind, ScriptStatus } from './types';
import { extractQuantities } from './quantities';
import { extractEntities } from './entities';
import { canonicalBrand } from '../../config/knownBrands';

const VALID_KINDS: FactKind[] = ['spec', 'feature', 'compat', 'included', 'review', 'rating', 'warning', 'absence', 'use_case'];
const VALID_FIELDS = ['title', 'bullets', 'specs', 'description', 'reviews', 'customersSay', 'rating'];

// ── Source text assembly ─────────────────────────────────────────────────────

/** Group the cleaned scraped data into labeled sections for the extractor. */
export function buildFactSourceText(data: ScrapedProductData): string {
  const parts: string[] = [];
  const d = data as any;
  if (d.title) parts.push(`[TITLE]\n${d.title}`);
  const bullets = d.bullets || d.keyPoints || [];
  if (bullets.length) parts.push(`[BULLETS]\n${bullets.join('\n')}`);
  if (d.specs && typeof d.specs === 'object') {
    const lines = Object.entries(d.specs).map(([k, v]) => `${k}: ${v}`);
    if (lines.length) parts.push(`[SPECS]\n${lines.join('\n')}`);
  }
  if (d.description) parts.push(`[DESCRIPTION]\n${String(d.description).slice(0, 4000)}`);
  if (d.customersSay) parts.push(`[CUSTOMERS SAY]\n${String(d.customersSay).slice(0, 2000)}`);
  if (Array.isArray(d.reviews) && d.reviews.length) {
    parts.push(`[REVIEWS]\n${d.reviews.slice(0, 15).join('\n')}`);
  }
  if (d.rating) parts.push(`[RATING]\n${d.rating}${d.reviewCount ? ` (${d.reviewCount} ratings)` : ''}`);
  return parts.join('\n\n');
}

// ── Normalization + verification ─────────────────────────────────────────────

function normalizeForMatch(t: string): string {
  return String(t || '')
    .toLowerCase()
    .replace(/[®™©]/g, '')
    .replace(/[“”„‟]/g, '"')
    .replace(/[‘’‚]/g, "'")
    .replace(/[–—]/g, ' - ')
    .replace(/[\u00a0]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Longest common substring length (O(n*m), strings <= ~250 chars). */
function longestCommonSubstring(a: string, b: string): number {
  if (!a || !b) return 0;
  let best = 0;
  let prev = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) {
      if (a[i - 1] === b[j - 1]) {
        cur[j] = prev[j - 1] + 1;
        if (cur[j] > best) best = cur[j];
      }
    }
    prev = cur;
  }
  return best;
}

/** Verify a quote appears verbatim (or fuzzy >= 85%) in the source. */
export function quoteVerified(quote: string, normalizedSource: string): boolean {
  const q = normalizeForMatch(quote);
  if (q.length < 3) return false;
  if (normalizedSource.includes(q)) return true;
  // Fuzzy: longest common substring >= 85% of quote length (handles tiny
  // scraper artifacts like double spaces inside the source).
  const lcs = longestCommonSubstring(q, normalizedSource);
  return lcs >= Math.floor(q.length * 0.85);
}

/** Parse the extractor's loose JSON array output. */
function parseJsonArrayLoose(raw: string): any[] | null {
  let t = String(raw || '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const start = t.indexOf('[');
  const end = t.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) return null;
  const body = t.slice(start, end + 1);
  try {
    const arr = JSON.parse(body);
    return Array.isArray(arr) ? arr : null;
  } catch {
    // Retry: strip trailing commas
    const cleaned = body.replace(/,\s*([\]}])/g, '$1');
    try {
      const arr = JSON.parse(cleaned);
      return Array.isArray(arr) ? arr : null;
    } catch {
      return null;
    }
  }
}

// ── Extraction ───────────────────────────────────────────────────────────────

export function buildFactExtractionPrompt(sourceText: string): string {
  return `You extract facts from an Amazon product listing. You are a careful auditor, not a writer.

SOURCE:
<<<
${sourceText}
>>>

Return a JSON array. Each item:
{"kind":"spec|feature|compat|included|review|rating|warning|absence|use_case",
 "text":"ONE atomic claim in plain English, max 20 words",
 "quote":"the exact words from SOURCE that prove it, copied character for character, max 200 characters",
 "sourceField":"title|bullets|specs|description|reviews|customersSay|rating"}

Rules:
- One claim per item. "Charges 6 batteries and has a wall mount" is TWO items.
- Copy "quote" exactly. Do not fix typos. Do not paraphrase the quote.
- Include every number with its unit, every port, control, mode, material, compatible system,
  included accessory, certification, warranty statement and stated limitation.
- kind "compat": what it works with, exactly as stated (e.g. "works with all M18 batteries" only if the source says so).
- kind "absence": ONLY when the source explicitly says something is not included or not supported.
- kind "review": a buyer opinion from reviews or customersSay. Keep it as an opinion ("buyers say it charges quickly").
- kind "use_case": a use the SOURCE itself names (e.g. "for job sites").
- Never add knowledge that is not in SOURCE, even if you know the product.
- Output 15 to 60 items. Return ONLY the JSON array.`;
}

/**
 * Verify raw AI facts against the source, fill numbers/entities, re-number ids.
 * Returns verified facts and the dropped raws (for logging).
 */
export function verifyFacts(
  rawFacts: any[],
  sourceText: string
): { facts: Fact[]; dropped: Array<{ reason: string; raw: any }> } {
  const normalizedSource = normalizeForMatch(sourceText);
  const facts: Fact[] = [];
  const dropped: Array<{ reason: string; raw: any }> = [];
  let counter = 0;

  for (const rf of rawFacts || []) {
    const quote = String(rf?.quote || '').trim();
    const text = String(rf?.text || '').trim();
    const kind = String(rf?.kind || 'spec') as FactKind;
    const sourceField = String(rf?.sourceField || 'bullets');
    if (!quote || !text) { dropped.push({ reason: 'empty text/quote', raw: rf }); continue; }
    if (!VALID_KINDS.includes(kind)) { dropped.push({ reason: `bad kind ${kind}`, raw: rf }); continue; }
    if (!VALID_FIELDS.includes(sourceField)) { dropped.push({ reason: `bad sourceField ${sourceField}`, raw: rf }); continue; }
    const verified = quoteVerified(quote, normalizedSource);
    if (!verified) { dropped.push({ reason: 'quote not found in source', raw: rf }); continue; }

    counter += 1;
    const id = `F${String(counter).padStart(2, '0')}`;
    const blob = `${text} ${quote}`;
    facts.push({
      id,
      kind,
      text: text.slice(0, 200),
      quote: quote.slice(0, 200),
      numbers: extractQuantities(blob).slice(0, 8),
      entities: extractEntities(blob)
        .filter((e) => e.kind !== 'digit_run')
        .map((e) => e.raw)
        .slice(0, 6),
      sourceField: sourceField as Fact['sourceField'],
      verified: true,
    });
  }

  return { facts, dropped };
}

// ── Deterministic facts (no AI) ──────────────────────────────────────────────

/** Brand + model tokens for the product's own identity (never AI-guessed). */
export function detectProductIdentity(title: string): { brand: string; modelTokens: string[] } {
  const entities = extractEntities(`${title} ${title}`);
  const brandHit = entities.find((e) => e.kind === 'brand');
  let brand = brandHit ? brandHit.canonical || brandHit.raw : '';
  if (!brand) {
    const canonical = canonicalBrand(title.trim().split(/[\s,]+/)[0] || '');
    brand = canonical || title.trim().split(/[\s,]+/)[0] || '';
  }
  const modelTokens = extractEntities(title)
    .filter((e) => e.kind === 'model' || e.kind === 'part_number')
    .map((e) => e.raw);
  // Lineup tokens like "Home 350", "Galaxy Book4" are model names too.
  const lineupRe = /\b[A-Z][a-zA-Z]*(?:\s+[A-Z][a-zA-Z]*){0,2}\s+\d{1,4}[A-Za-z]?\b/g;
  for (const m of title.match(lineupRe) || []) {
    if (!modelTokens.includes(m)) modelTokens.push(m);
  }
  return { brand, modelTokens };
}

function deterministicFacts(data: ScrapedProductData, sourceText: string): Fact[] {
  const out: Fact[] = [];
  const d = data as any;
  const title = String(d.title || '').trim();
  const { brand, modelTokens } = detectProductIdentity(title);
  const push = (kind: FactKind, text: string, quote: string, sourceField: Fact['sourceField']) => {
    if (!quote || !text) return;
    out.push({
      id: '',
      kind,
      text,
      quote: quote.slice(0, 200),
      numbers: extractQuantities(`${text} ${quote}`).slice(0, 8),
      entities: extractEntities(`${text} ${quote}`).filter((e) => e.kind !== 'digit_run').map((e) => e.raw).slice(0, 6),
      sourceField,
      verified: true,
    });
  };

  if (title) {
    push('spec', `The product is titled "${title}"`, title, 'title');
  }
  if (brand) {
    push('spec', `The product's brand is ${brand}`, brand, 'title');
  }
  if (d.rating) {
    const rawRating = String(d.rating);
    push('rating', `The listing shows a rating of ${rawRating} out of 5`, rawRating, 'rating');
  }
  if (d.reviewCount) {
    push('rating', `The product has ${d.reviewCount} ratings on the listing`, String(d.reviewCount), 'rating');
  }

  // Code-derived line facts: every bullet / spec / description / review line is
  // itself a verbatim, atomic, zero-invention claim. This keeps the sheet usable
  // (and gates honest) even when the AI extractor returns little.
  const addLine = (kind: FactKind, sourceField: Fact['sourceField'], lines: unknown) => {
    for (const line of Array.isArray(lines) ? lines : [lines]) {
      const s = String(line || '').trim();
      if (s.length < 8) continue;
      push(kind, s, s, sourceField);
    }
  };
  if (Array.isArray(d.bullets)) addLine('feature', 'bullets', d.bullets);
  if (d.specs && typeof d.specs === 'object') {
    addLine('spec', 'specs', Object.entries(d.specs).map(([k, v]) => `${k}: ${v}`));
  }
  addLine('review', 'customersSay', d.customersSay);
  if (Array.isArray(d.reviews)) addLine('review', 'reviews', d.reviews.slice(0, 15));
  if (d.description) addLine('spec', 'description', String(d.description).slice(0, 2000));

  // Guarantee every fact's quote really is in the source (titles can be edited).
  const normalizedSource = normalizeForMatch(sourceText);
  const seen = new Set<string>();
  return out.filter((f) => {
    if (!quoteVerified(f.quote, normalizedSource)) return false;
    const key = normalizeForMatch(f.quote);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ── Sheet assembly ───────────────────────────────────────────────────────────

export interface FactSheetResult {
  sheet: FactSheet;
  droppedCount: number;
  status: ScriptStatus;
  reason?: string;
}

/** Build the sheet with deterministic facts only (used by tests / no-AI paths). */
export function buildDeterministicFactSheet(data: ScrapedProductData): FactSheetResult {
  const sourceText = buildFactSourceText(data);
  const { brand, modelTokens } = detectProductIdentity(String((data as any).title || ''));
  const facts = deterministicFacts(data, sourceText);
  renumber(facts);
  const status: ScriptStatus = facts.length >= 8 ? 'ready' : 'needs_review';
  return {
    sheet: { facts, sourceText, productBrand: brand, productModelTokens: modelTokens },
    droppedCount: 0,
    status,
    reason: facts.length < 8 ? `only ${facts.length} verified facts (thin listing)` : undefined,
  };
}

/** Full pipeline: AI extraction + code verification + deterministic merge. */
export async function generateFactSheet(provider: AIProvider, data: ScrapedProductData): Promise<FactSheetResult> {
  const sourceText = buildFactSourceText(data);
  if (String(sourceText || '').trim().length < 250) {
    return {
      ...buildDeterministicFactSheet(data),
      status: 'needs_review',
      reason: 'thin listing (< 250 chars of source text)',
    };
  }

  let rawFacts: any[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const raw = await generateText(provider, buildFactExtractionPrompt(sourceText));
      const parsed = parseJsonArrayLoose(raw);
      if (parsed && parsed.length > 0) { rawFacts = parsed; break; }
    } catch (err) {
      console.warn(`[FactSheet] extraction attempt ${attempt} failed:`, err);
    }
  }

  const { facts: verified, dropped } = verifyFacts(rawFacts, sourceText);
  for (const d of dropped.slice(0, 8)) {
    console.warn(`[FactSheet] dropped fact (${d.reason}):`, JSON.stringify(d.raw?.quote || d.raw?.text || d.raw).slice(0, 120));
  }

  const { brand, modelTokens } = detectProductIdentity(String((data as any).title || ''));
  const merged = [...deterministicFacts(data, sourceText), ...verified];
  renumber(merged);

  const status: ScriptStatus = merged.length >= 8 ? 'ready' : 'needs_review';
  return {
    sheet: { facts: merged, sourceText, productBrand: brand, productModelTokens: modelTokens },
    droppedCount: dropped.length,
    status,
    reason: merged.length < 8 ? `only ${merged.length} verified facts` : undefined,
  };
}

function renumber(facts: Fact[]): void {
  facts.forEach((f, i) => { f.id = `F${String(i + 1).padStart(2, '0')}`; });
}

/** Fact lines for downstream prompts: "F03 [spec] Charges up to 6 batteries sequentially". */
export function factLines(sheet: FactSheet, maxChars = 6000): string {
  const lines = sheet.facts.map((f) => `${f.id} [${f.kind}] ${f.text}`);
  let out = '';
  for (const line of lines) {
    if (out.length + line.length > maxChars) break;
    out += (out ? '\n' : '') + line;
  }
  return out;
}
