/**
 * Entity extraction (Phase 3.3): known brands (with misspelling detection),
 * model-like tokens, part numbers and long digit runs.
 *
 * Used by the Fact Sheet (code fills `entities` from quotes) and gate G3/G3b.
 */

import { KNOWN_BRANDS, brandKey, canonicalBrand, closestKnownBrand } from '../../config/knownBrands';

export interface ExtractedEntity {
  raw: string; // as written in the text
  kind: 'brand' | 'brand_misspelled' | 'model' | 'part_number' | 'digit_run';
  canonical?: string; // for brands: canonical spelling
  misspelledOf?: string; // for brand_misspelled
}

const MODEL_TOKEN_RE = /\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9]{2,}(?:-[A-Z0-9]+)*\b/g;
const PART_NUMBER_RE = /\b\d{2,}(?:-\d{2,}){1,3}\b/g;
const DIGIT_RUN_RE = /\b\d{6,}\b/g;

// Common English words that trip the brand regex in lowercase text contexts.
const NOT_BRANDS = new Set([
  'support', 'contractors', 'professional', 'pro', 'max', 'plus', 'lite', 'mini',
  'design', 'business', 'series', 'smart', 'amazon', 'delivered', 'shipping',
  // Words observed false-flagging as 1-2 edit brand neighbors in real scripts
  // ("Power"→Polar, "Tired"/"DIYer"→Tiger, "Metal"→Metabo, "Player"→Polar…).
  'power', 'powers', 'metal', 'tired', 'diyer', 'dryer', 'player', 'players',
  'buyer', 'buyers', 'flyer', 'timer', 'hired', 'polar', 'tiger', 'wired',
]);

/** Extract known-brand mentions (word-bounded, case-insensitive). */
export function extractBrands(text: string): ExtractedEntity[] {
  const out: ExtractedEntity[] = [];
  const seen = new Set<string>();
  for (const brand of KNOWN_BRANDS) {
    const esc = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${esc}\\b`, 'i');
    const m = text.match(re);
    if (m) {
      const key = brandKey(m[0]);
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ raw: m[0], kind: 'brand', canonical: canonicalBrand(m[0]) || brand });
      }
    }
  }
  return out;
}

/**
 * Misspelled-brand detection: a word that is not a known brand but within
 * 1-2 edits of one (>= 6 letters). E.g. "Milwaukey" → Milwaukee, "Macasis" → Makita.
 */
export function extractBrandMisspellings(text: string): ExtractedEntity[] {
  const out: ExtractedEntity[] = [];
  // Brand misspellings in scripts are (almost) always capitalized tokens, and
  // may carry a possessive ("Milwaukey's"). Restricting to capitalized words
  // keeps ordinary lowercase words ("system", "proper") out of the results.
  const words = text.match(/\b[A-Z][A-Za-z'+&.-]{4,}/g) || [];
  const seen = new Set<string>();
  for (const w of words) {
    let cleaned = w.replace(/['+&.-]+$/g, '').replace(/['’]s$/i, '');
    // Contractions ("You're", "They've", "Don't") are English, never brands.
    if (/['’]/.test(cleaned)) continue;
    if (NOT_BRANDS.has(cleaned.toLowerCase())) continue;
    if (canonicalBrand(cleaned)) continue; // correctly spelled brand
    const key = brandKey(cleaned);
    if (seen.has(key)) continue;
    // Short words sit within 2 edits of many brands ("Power"→Polar), so allow only 1 edit under
    // 7 letters. Real misspellings keep the first letter ("Milwaukey", "Macasis"), so require it.
    const hit = closestKnownBrand(cleaned, 5, key.length >= 7 ? 2 : 1);
    if (hit && brandKey(hit.brand)[0] === key[0]) {
      seen.add(key);
      out.push({ raw: cleaned, kind: 'brand_misspelled', misspelledOf: hit.brand });
    }
  }
  return out;
}

/** Model-like tokens, hyphenated part numbers and 6+ digit runs. */
export function extractModelTokens(text: string): ExtractedEntity[] {
  const out: ExtractedEntity[] = [];
  const seen = new Set<string>();
  const push = (raw: string, kind: ExtractedEntity['kind']) => {
    const key = `${kind}:${raw}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ raw, kind });
  };

  let m: RegExpExecArray | null;
  PART_NUMBER_RE.lastIndex = 0;
  while ((m = PART_NUMBER_RE.exec(text)) !== null) push(m[0], 'part_number');
  MODEL_TOKEN_RE.lastIndex = 0;
  while ((m = MODEL_TOKEN_RE.exec(text)) !== null) {
    // The regex lookaheads can see past the token ("65-Inch" yields "65"), so require the
    // matched token itself to contain both a letter and a digit.
    if (/[A-Z]/.test(m[0]) && /\d/.test(m[0])) push(m[0], 'model');
  }
  DIGIT_RUN_RE.lastIndex = 0;
  while ((m = DIGIT_RUN_RE.exec(text)) !== null) push(m[0], 'digit_run');

  return out;
}

/** All entities of all kinds in one pass. */
export function extractEntities(text: string): ExtractedEntity[] {
  return [...extractBrands(text), ...extractBrandMisspellings(text), ...extractModelTokens(text)];
}

/** Normalized model-token key for G3b comparison (uppercase, no spaces/hyphens). */
export function modelTokenKey(token: string): string {
  return token.toUpperCase().replace(/[\s-]+/g, '');
}

/** Set of normalized model keys present in a source text. */
export function sourceModelKeys(sourceText: string): Set<string> {
  const keys = new Set<string>();
  for (const e of extractModelTokens(sourceText)) keys.add(modelTokenKey(e.raw));
  return keys;
}

/** Brand keys (lowercase) present in a source text. */
export function sourceBrandKeys(sourceText: string): Set<string> {
  const keys = new Set<string>();
  for (const b of extractBrands(sourceText)) keys.add(brandKey(b.raw));
  return keys;
}
