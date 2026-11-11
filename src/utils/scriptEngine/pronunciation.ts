/**
 * Per-product pronunciation pass (Phase 10.2) — prompt + cache plumbing only.
 * No AI calls here: the caller (server) supplies generateText.
 */

import * as fs from 'fs';
import * as path from 'path';
import { DEFAULT_PRONUNCIATION } from '../speechPrep';

/** Small dictionary of ordinary English words that are never proper nouns. */
const DICTIONARY_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'of', 'to', 'in', 'on', 'at', 'for', 'with', 'from',
  'by', 'as', 'is', 'it', 'its', 'this', 'that', 'these', 'those', 'you', 'your', 'yours', 'i',
  'we', 'our', 'they', 'their', 'them', 'he', 'she', 'his', 'her', 'not', 'no', 'yes', 'so',
  'do', 'does', 'did', 'done', 'has', 'have', 'had', 'was', 'were', 'will', 'would', 'can',
  'could', 'should', 'shall', 'may', 'might', 'must', 'get', 'gets', 'got', 'go', 'goes', 'gone',
  'make', 'makes', 'made', 'take', 'takes', 'took', 'use', 'uses', 'used', 'using', 'need',
  'needs', 'want', 'wants', 'like', 'love', 'loves', 'know', 'knows', 'think', 'thinks', 'see',
  'sees', 'look', 'looks', 'feel', 'feels', 'work', 'works', 'new', 'old', 'big', 'small',
  'little', 'large', 'great', 'good', 'bad', 'best', 'better', 'worst', 'worse', 'more', 'most',
  'less', 'least', 'very', 'really', 'just', 'only', 'also', 'too', 'then', 'than', 'when',
  'where', 'why', 'how', 'what', 'who', 'which', 'here', 'there', 'now', 'today', 'tomorrow',
  'yesterday', 'always', 'never', 'often', 'sometimes', 'again', 'still', 'even', 'well', 'away',
  'back', 'down', 'up', 'out', 'off', 'over', 'under', 'about', 'after', 'before', 'between',
  'into', 'through', 'during', 'without', 'within', 'along', 'across', 'behind', 'beyond',
  'because', 'while', 'until', 'since', 'though', 'although', 'however', 'therefore', 'instead',
  'everything', 'something', 'anything', 'nothing', 'everyone', 'anyone', 'someone', 'nobody',
  'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'first',
  'second', 'third', 'next', 'last', 'other', 'another', 'same', 'own', 'such', 'each', 'every',
  'both', 'few', 'many', 'much', 'some', 'all', 'any', 'enough', 'video', 'review', 'product',
  'buy', 'buying', 'buyers', 'price', 'check', 'link', 'description', 'comment', 'comments',
  'today', 'money', 'value', 'unit', 'units', 'part', 'parts', 'power', 'sound', 'battery',
  'batteries', 'screen', 'display', 'speaker', 'speakers', 'camera', 'phone', 'laptop',
  'charger', 'charging', 'quality', 'build', 'design', 'noise', 'bass', 'warranty',
]);

const MODEL_TOKEN_RE = /\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9]{2,}(?:-[A-Z0-9]+)*\b/g;
const PART_NUMBER_RE = /\b\d{2,}(?:-\d{2,}){1,3}\b/g;
const LONG_DIGIT_RE = /\b\d{6,}\b/g;

function lexiconKnown(word: string): boolean {
  if (Object.prototype.hasOwnProperty.call(DEFAULT_PRONUNCIATION, word)) return true;
  const lower = word.toLowerCase();
  if (lower !== word && Object.prototype.hasOwnProperty.call(DEFAULT_PRONUNCIATION, lower)) return true;
  return false;
}

/**
 * Proper nouns and model tokens worth a pronunciation check: brand-like
 * capitalized non-dictionary words, all-caps tokens, and model/part tokens.
 * Skips anything already covered by the default lexicon.
 */
export function collectProperNouns(displayScript: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (word: string) => {
    const clean = word.replace(/^[-']+|[-']+$/g, '');
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };

  const tokens = (displayScript || '').match(/[A-Za-z][A-Za-z0-9'-]*|\d{2,}(?:-\d{2,}){1,3}|\d{6,}/g) || [];
  for (const token of tokens) {
    if (MODEL_TOKEN_RE.test(token) || PART_NUMBER_RE.test(token) || LONG_DIGIT_RE.test(token)) {
      MODEL_TOKEN_RE.lastIndex = 0;
      PART_NUMBER_RE.lastIndex = 0;
      LONG_DIGIT_RE.lastIndex = 0;
      if (!lexiconKnown(token)) push(token);
      continue;
    }
    MODEL_TOKEN_RE.lastIndex = 0;
    PART_NUMBER_RE.lastIndex = 0;
    LONG_DIGIT_RE.lastIndex = 0;

    if (DICTIONARY_WORDS.has(token.toLowerCase())) continue;
    if (token.length < 2) continue;
    if (lexiconKnown(token)) continue;

    const isAllCaps = /^[A-Z]{2,}$/.test(token);
    const isCapitalized = /^[A-Z][a-z]/.test(token);
    // Brand-like: capitalized, not a sentence-start artifact of a dictionary word
    // (already filtered), and not a one-letter or numeral-only fragment.
    if (isAllCaps || isCapitalized) push(token);
  }
  return out;
}

/** One AI call asks for every unknown word at once (the caller runs it). */
export function buildPronunciationPrompt(words: string[]): string {
  return [
    'For each word, say how a native US English tech reviewer pronounces it on YouTube.',
    'Return JSON {"word": "respelling"}. Respelling rules: plain English letters and spaces only, no hyphens,',
    'no IPA. If the word is pronounced exactly as spelled by a normal English reader, return the word unchanged.',
    'Acronyms normally spelled out get spaced capitals ("UL" -> "U L").',
    `Words: [${words.map((w) => w).join(', ')}]`,
  ].join('\n');
}

/** Respellings must be letters/spaces/apostrophes only, <= 3 tokens, non-empty. */
export function validateRespelling(word: string, respelling: string): boolean {
  if (!respelling || typeof respelling !== 'string') return false;
  const trimmed = respelling.trim();
  if (!trimmed) return false;
  if (!/^[A-Za-z' ]+$/.test(trimmed)) return false;
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 3) return false;
  return Boolean(word);
}

const CACHE_FILENAME = 'pronunciation_cache.json';

function cachePath(dir?: string): string {
  return path.join(dir || path.join(process.cwd(), 'data'), CACHE_FILENAME);
}

export function loadPronunciationCache(dir?: string): Record<string, string> {
  const file = cachePath(dir);
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string') out[k] = v;
      }
      return out;
    }
  } catch {
    // Missing or unreadable cache is fine — start empty.
  }
  return {};
}

export function savePronunciationCache(entries: Record<string, string>, dir?: string): void {
  const file = cachePath(dir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const sorted: Record<string, string> = {};
  for (const k of Object.keys(entries).sort()) sorted[k] = entries[k];
  fs.writeFileSync(file, `${JSON.stringify(sorted, null, 2)}\n`, 'utf8');
}

/** Cache entries come first; user overrides (data/pronunciation.json) win. */
export function mergePronunciation(userJson: Record<string, string>, cacheJson: Record<string, string>): Record<string, string> {
  return { ...(cacheJson || {}), ...(userJson || {}) };
}
