/**
 * Claim Gates (Phase 3) — code, hard, per sentence.
 *
 * G1  Numbers          every quantity must match a cited fact quantity
 * G2  Capabilities     lexicon terms must be supported by cited facts
 * G2b Absence          "lacks X" claims need an absence fact / explicit source text
 * G3  Entities         competitor brands and misspelled brands fail
 * G3b Model tokens     model/part numbers must exist in the source
 * G4  Price            price talk is banned (only "check the current price")
 * G5  Superlatives     "the only/best/faster than..." need a fact that says it
 * G6  Mechanism        causal technical claims need a supporting fact
 * G7  Quantity consistency  one value per quantity family across the script
 * G8  Social proof     buyer opinions/ratings need review/rating facts
 * G9  Repetition       near-duplicates, repeated questions, overused words
 * G10 Style            banned words, clichés, invented testing, generalizations
 */

import type {
  FactSheet,
  GateIssue,
  GateContext,
  WriterSentence,
} from './types';
import {
  extractQuantities,
  collectFactQuantities,
  quantitiesMatch,
  type Quantity,
} from './quantities';
import { brandKey } from '../../config/knownBrands';
import {
  extractBrands,
  extractBrandMisspellings,
  extractModelTokens,
  modelTokenKey,
  sourceModelKeys,
} from './entities';

import { findCapabilityTerms, impliedCapabilityTerms } from '../../config/capabilityLexicon';

// ── Local style regexes (same rules as dynamicScriptEngine V5_*, kept module-local
//    so the gates have no import cycle with the engine) ──
const BANNED_RE = /\b(perfect\w*|great|solid(?![\s-]state)|reliable|immersive|impressive|seamless|gamechanger|powerhouse|unparalleled|revolutionary|sponsored)\b|no\s+\w+\s+is\s+perfect|what\s+are\s+you\s+waiting\s+for|in\s+terms\s+of|when\s+it\s+comes\s+to|let'?s\s+dive|in\s+conclusion|standout\s+feature|has\s+you\s+covered/i;
const CLICHE_RE = /\b(did you know|stay tuned|let'?s see if|no fluff|without further ado|we will break down|in today'?s video|smash that|game[\s-]?changer|at the end of the day)\b/gi;
const PERSONAL_RE = /\b(i\s+tested|i\s+benchmarked|in\s+my\s+testing|we\s+tested|our\s+lab|i\s+noticed|i\s+was\s+surprised|i\s+bought|hands[\s-]?on)\b/i;
const GENERALIZATION_RE = /\b(most people|everyone|nobody|all contractors|studies show|experts agree|scientifically|people everywhere)\b/i;
const PRICE_RE = /\$\s*\d|\b\d[\d,.]*\s*(dollars?|bucks|usd|rupees|euros?|pounds sterling)\b|\b(cheaper|pricier|less expensive|more expensive|costs? less|costs? more|half the price|budget killer|a steal|deal of the)\b/i;
const SUPERLATIVE_RE = /\b(the only|only one|first ever|best|fastest|strongest|lightest|most powerful|number one|#1|unmatched|beats|outperforms|better than|faster than|lighter than|stronger than|compared to|versus|vs\.?|than (?:any|other|most))\b/i;
const MECHANISM_RE = /\b(ensures|prevents|protects against|could (?:damage|overcharge|overheat|undercharge)|won'?t overheat|without overheating|extends (?:the )?(?:battery )?life|safer|guarantees|prevents damage)\b/i;
const SOCIAL_RE = /\b(buyers (?:say|report|mention|love|praise|complain)|customers (?:say|love|report|praise|complain)|reviewers (?:say|report|rate|praise)|users (?:say|report|love)|people (?:say|love|report)|contractors (?:say|report|rate)|owners (?:say|report|rate)|rated|stars?|out of 5|out of \d+)\b/i;
const ABSENCE_CUE_RE = /\b(no|not|never|lacks?|lacking|without|doesn'?t have|does not have|has no|missing|absent|isn'?t included|not included|no longer|won'?t)\b/i;
const STRONG_ABSENCE_RE = /\b(lacks?|lacking|doesn'?t (?:have|come with|include|support)|does not (?:have|come with|include|support)|has no|missing|absent|isn'?t included|not included|no longer (?:has|includes?|supports?))\b/i;

/**
 * True when a sentence claims the product LACKS a feature ("lacks a microphone", "there is no
 * USB-C port"). Weak cues ("no", "not", "won't", "without") only count when a feature word follows
 * within a few words, so benefit lines ("you won't have to close the curtains", "without glare")
 * are not mistaken for absence claims.
 */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isAbsenceClaim(sentence: string): boolean {
  if (STRONG_ABSENCE_RE.test(sentence)) return true;
  const re = new RegExp(ABSENCE_CUE_RE.source, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(sentence)) !== null) {
    const after = sentence.slice(m.index + m[0].length).split(/\s+/).filter(Boolean).slice(0, 5).join(' ');
    if (/^(?:need|have to|worry|matter|wonder|exception|doubt|surprise|fluff|hassle)\b/i.test(after)) continue;
    if (findCapabilityTerms(after).length > 0 || /\b(port|jack|slot|feature|support|option)s?\b/i.test(after)) return true;
  }
  return false;
}

const DERIVED_NUMBER_RE = /\b(cuts?|halves?|doubles?|reduces?|saves?|twice as fast|half the (?:time|price|cost)|three times faster|2x)\b[^.?!]*\b(time|charging|price|hours?|faster|speed)\b/i;
const ORDINAL_RE = /\b(first|second|third|fourth|fifth)\b/i;
const SCORE_RE = /\b\d+(?:\.\d+)?\s+out of\s+\d+\b/i;

const DISCLOSURE = 'The link below is an affiliate link, so I may earn a small commission at no extra cost to you.';

// ── Helpers ──────────────────────────────────────────────────────────────────

function normText(t: string): string {
  return String(t || '')
    .toLowerCase()
    .replace(/[®™©]/g, '')
    .replace(/[“”„‟]/g, '"')
    .replace(/[‘’‚]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitIntoSentences(text: string): string[] {
  // Decimal-safe splitter: a period between digits ("1.3 pounds") is never a
  // sentence boundary, and sentences made only of stray punctuation (". .")
  // left behind by verifier drops are discarded.
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  const out: string[] = [];
  let buf = '';
  const chars = [...t];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    buf += c;
    if (c === '.' || c === '!' || c === '?') {
      const prev = chars[i - 1] || '';
      const next = chars[i + 1] || '';
      if (c === '.' && /\d/.test(prev) && /\d/.test(next)) continue; // decimal point
      while (i + 1 < chars.length && /["')\]]/.test(chars[i + 1])) buf += chars[++i];
      const after = chars[i + 1] || '';
      if (after === '' || /\s/.test(after)) {
        out.push(buf.trim());
        buf = '';
      }
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out.filter((s) => /[a-z0-9]/i.test(s));
}

/** Build WriterSentence[] from plain text (roles/fact ids supplied or defaulted). */
export function toWriterSentences(
  text: string,
  role: string = 'claim',
  factIds: string[] = []
): WriterSentence[] {
  return splitIntoSentences(text).map((sentence) => ({
    sentence,
    fact_ids: [...factIds],
    role,
  }));
}

function tokens(t: string): Set<string> {
  return new Set(normText(t).split(/[^a-z0-9']+/).filter(Boolean));
}

/** Substring check with plural/singular tolerance ("battery" ↔ "batteries"). */
function containsTerm(blob: string, term: string): boolean {
  if (blob.includes(term)) return true;
  const variants = new Set<string>([term]);
  if (term.endsWith('s')) {
    variants.add(term.slice(0, -1));
    if (term.endsWith('ies')) variants.add(term.slice(0, -3) + 'y');
  } else {
    variants.add(`${term}s`);
    variants.add(`${term}es`);
    if (term.endsWith('y')) variants.add(term.slice(0, -1) + 'ies');
  }
  for (const v of variants) if (blob.includes(v)) return true;
  return false;
}

function jaccard(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const x of ta) if (tb.has(x)) inter++;
  return inter / (ta.size + tb.size - inter);
}

/**
 * Near-duplicate detection: high Jaccard OR a short sentence almost fully
 * embedded in a longer one (its compact size makes it easy to store in your
 * toolbox or truck inside a longer sentence is still a repeat). The overlap
 * branch needs >= 8 tokens so trivial word pairs cannot trigger it.
 */
function nearDuplicate(a: string, b: string): boolean {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return false;
  let inter = 0;
  for (const x of ta) if (tb.has(x)) inter++;
  if (jaccard(a, b) >= 0.6) return true;
  const overlap = inter / Math.min(ta.size, tb.size);
  return Math.min(ta.size, tb.size) >= 8 && overlap >= 0.85;
}

function citedFactTexts(ws: WriterSentence, sheet: FactSheet): string[] {
  if (!ws.fact_ids || ws.fact_ids.length === 0) return [];
  const byId = new Map(sheet.facts.map((f) => [f.id, f]));
  const out: string[] = [];
  for (const id of ws.fact_ids) {
    const f = byId.get(id);
    if (f) out.push(`${f.text} ${f.quote}`);
  }
  return out;
}

function citedFacts(ws: WriterSentence, sheet: FactSheet) {
  const byId = new Map(sheet.facts.map((f) => [f.id, f]));
  return (ws.fact_ids || []).map((id) => byId.get(id)).filter(Boolean);
}

function isRole(ws: WriterSentence, ...roles: string[]): boolean {
  return roles.includes(String(ws.role || '').toLowerCase());
}

const ALLOWED_REPEATS = new Set([
  'speaker', 'speakers', 'laptop', 'screen', 'keyboard', 'processor', 'storage', 'display',
  'battery', 'affiliate', 'commission', 'description', 'pricing', 'memory', 'driver', 'drivers',
  'gigabytes', 'inches', 'fingerprint', 'software', 'edition', 'budget', 'subwoofer', 'tweeter',
  'upgrade', 'upgrades', 'headroom', 'responsiveness', 'everyday', 'sensor', 'sensors',
  'lighting', 'brightness', 'lumens', 'charging', 'charger', 'wireless', 'bluetooth',
  'detection', 'automation', 'install', 'installation', 'tracking', 'earbuds', 'playback',
  'controls', 'smartwatch', 'television', 'wattage', 'adapter', 'camera', 'footage', 'streaming',
  'resolution', 'connection', 'gadget', 'device', 'remote', 'acoustic', 'clarity',
  'without', 'through', 'because', 'before', 'should', 'little', 'really', 'around', 'another',
  'between', 'whether', 'people', 'buyers', 'within', 'personas', 'sequential', 'pack',
]);

/** Common capitalized words that are not brands (avoid G3 false positives). */
const NON_BRAND_CAPITALS = new Set([
  'amazon', 'youtube', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday',
  'saturday', 'sunday', 'january', 'february', 'march', 'april', 'june', 'july',
  'august', 'september', 'october', 'november', 'december', 'internet', 'god',
  'american', 'european', 'english', 'amazon.com', 'google.com', 'thanksgiving',
  'christmas', 'halloween', 'black', 'white', 'red', 'blue', 'green', 'grey',
  'gray', 'silver', 'gold', 'pro', 'max', 'plus', 'ultra', 'mini', 'air', 'lite',
  'note', 'galaxy', 'iphone', 'ipad', 'pixel', 'torch', 'job', 'friday',
]);

function unknownCapitalizedTokens(sentence: string): string[] {
  const out: string[] = [];
  const words = sentence.split(/\s+/);
  words.forEach((w, i) => {
    if (i === 0) return; // sentence-initial capitals are not brand tokens
    const tok = w.replace(/[.,;:!?"'()]+$/g, '');
    if (!/^[A-Z][a-z]{4,}$/.test(tok)) return; // Capitalized, 5+ letters, mixed case
    if (NON_BRAND_CAPITALS.has(tok.toLowerCase())) return;
    if (brandKey(tok) === '') return;
    out.push(tok);
  });
  return out;
}

// ── Gate state shared across sentences in one run ─────────────────────────────
interface GateState {
  allSentences: string[];
  familyValues: Map<string, { value: number; sentence: string }[]>;
}

const QUANTITY_FAMILIES_CONSISTENCY = new Set(['mass', 'capacity', 'power', 'energy', 'data', 'volume']);

function familyOf(q: Quantity): string | null {
  const idx = q.canonUnit.indexOf(':');
  if (idx === -1) return null;
  const fam = q.canonUnit.slice(0, idx);
  return QUANTITY_FAMILIES_CONSISTENCY.has(fam) ? fam : null;
}

function extractQuantitiesExemptingScore(sentence: string, ws: WriterSentence): Quantity[] {
  let text = sentence;
  if (isRole(ws, 'verdict')) {
    // The channel's own score ("8.3 out of 10") is exempt in verdict sentences.
    text = text.replace(new RegExp(SCORE_RE, 'g'), ' ');
  }
  // Spoken-name tokens ("M18") are model tokens, not quantities — strip them so
  // G1 does not demand a fact for every part of the product's own name.
  text = text.replace(/\b\d+(?:-\d+)+\b/g, ' ')
    .replace(/\b[A-Z]{1,4}\d{1,6}[A-Z0-9]*\b/g, ' ');
  return extractQuantities(text);
}

// ── The gates ─────────────────────────────────────────────────────────────────

/**
 * Run all claim gates over a batch of writer sentences.
 * `ctx.fullScriptSoFar` provides repetition/consistency context from earlier sections.
 */
export function runClaimGates(
  sentences: WriterSentence[],
  sheet: FactSheet,
  ctx: GateContext
): GateIssue[] {
  const issues: GateIssue[] = [];
  const src = normText(sheet.sourceText);
  const impliedTerms = impliedCapabilityTerms(sheet.sourceText);
  const srcModels = sourceModelKeys(sheet.sourceText);
  const productBrandKey = brandKey(sheet.productBrand || '');
  const factQuantities = collectFactQuantities(sheet.facts.map((f) => `${f.text} ${f.quote}`));

  const state: GateState = {
    allSentences: splitIntoSentences(ctx.fullScriptSoFar || ''),
    familyValues: new Map(),
  };
  // Seed family values from facts so legitimate multi-value specs don't false-flag.
  for (const q of factQuantities) {
    const fam = familyOf(q);
    if (!fam) continue;
    const list = state.familyValues.get(fam) || [];
    list.push({ value: q.value, sentence: '' });
    state.familyValues.set(fam, list);
  }

  const neverMention = (ctx.profile?.never_mention || []).map(normText);
  const sentenceList: string[] = [...state.allSentences];

  for (const ws of sentences) {
    const s = ws.sentence;
    const norm = normText(s);
    sentenceList.push(s);
    state.allSentences.push(s);
    const cited = citedFacts(ws, sheet);
    const citedTexts = citedFactTexts(ws, sheet);
    const citedBlob = normText(citedTexts.join(' '));
    const add = (gate: string, severity: 'hard' | 'soft', detail: string) =>
      issues.push({ gate, severity, sentence: s, detail });

    // ── G1: Numbers ──
    {
      const q = extractQuantitiesExemptingScore(s, ws);
      if (q.length > 0 && (!ws.fact_ids || ws.fact_ids.length === 0)) {
        add('G1', 'hard', `cites numbers (${q.map((x) => x.raw).join(', ')}) but no fact_ids; cite the fact that states it or remove the number`);
      } else if (q.length > 0) {
        const { ok, unmatched } = quantitiesMatch(q, factQuantities);
        if (!ok) {
          add('G1', 'hard', `numbers not backed by cited facts: ${unmatched.map((x) => x.raw).join(', ')} — cite a fact containing that exact number or drop it`);
        }
      }
      // Derived-number claims ("cuts your charging time by half")
      if (DERIVED_NUMBER_RE.test(s) && !citedBlob) {
        add('G1', 'hard', 'derived claim ("cuts time in half" style) with no supporting fact; state the real numbers from a fact instead');
      }
    }

    // ── G2: Capabilities ──
    {
      // NEVER_MENTION is matched as a whole phrase in the sentence. (Substring matching made an
      // unconfirmed "HDR10+" ban every plain "HDR", and "HDMI 2.1" ban "HDMI".)
      const bannedHere = neverMention.filter((nm) => nm && new RegExp(`(?<![a-z0-9])${escapeRegExp(nm)}(?![a-z0-9])`).test(norm));
      for (const nm of bannedHere) {
        if (containsTerm(citedBlob, nm)) continue; // a cited fact confirms it after all
        add('G2', 'hard', `"${nm}" is on the NEVER_MENTION list for this product — remove it entirely (do not even say it is missing)`);
      }
      for (const { term } of findCapabilityTerms(s)) {
        if (bannedHere.some((nm) => nm === term)) continue; // already reported above
        // Grounded if the cited facts say it, the listing says it anywhere (e.g. "Processor" in the
        // title), or the product type implies it (a TV has a screen). Invented features — a screen
        // on a speaker, an app the listing never mentions — still fail.
        const supported =
          containsTerm(citedBlob, term) ||
          containsTerm(src, term) ||
          impliedTerms.has(term) ||
          (isRole(ws, 'limit') && containsTerm(src, term) && (cited.length > 0 || hasAbsenceFact(sheet, term)));
        if (!supported) {
          add('G2', 'hard', `listing never mentions "${term}"; remove it or cite the fact that confirms it`);
        }
      }
    }

    // ── G2b: Absence claims ──
    {
      const m = isAbsenceClaim(s);
      if (m && !isRole(ws, 'cta', 'disclosure')) {
        const absenceFacts = cited.filter((f) => f.kind === 'absence' || f.kind === 'warning');
        const hasAbsence = absenceFacts.length > 0;
        // Allow when an absence fact is cited, or (limit role) the source explicitly states it.
        const sourceStatesIt = isRole(ws, 'limit') && hasAbsenceFact(sheet, norm);
        if (!hasAbsence && !sourceStatesIt) {
          add('G2b', 'hard', 'absence claim ("lacks / doesn\'t have / no X") without an absence fact; the listing never says the feature is missing');
        }
      }
    }

    // ── G3: Entities ──
    {
      for (const b of extractBrands(s)) {
        const key = brandKey(b.raw);
        if (productBrandKey && key === productBrandKey) continue;
        if (src.includes(normText(b.raw))) continue; // source genuinely mentions it
        add('G3', 'hard', `competitor/other brand "${b.raw}" is not the product's brand and the listing never mentions it; never compare to competitors`);
      }
      for (const miss of extractBrandMisspellings(s)) {
        // Same escape as exact brands: if the listing itself contains the token
        // (e.g. "Nickel Metal Hydride", "power strip"), it cannot be an
        // invented/misspelled competitor brand.
        if (src.includes(normText(miss.raw))) continue;
        add('G3', 'hard', `misspelled brand "${miss.raw}" (looks like "${miss.misspelledOf}"); spell it correctly or remove it`);
      }
      for (const tok of unknownCapitalizedTokens(s)) {
        if (normText(ctx.spokenName).includes(normText(tok))) continue;
        if (src.toLowerCase().includes(tok.toLowerCase())) continue;
        add('G3', 'soft', `unrecognized brand-like token "${tok}"; the listing never mentions it — likely invented`);
      }
    }

    // ── G3b: Model tokens ──
    {
      for (const t of extractModelTokens(s)) {
        const key = modelTokenKey(t.raw);
        if (srcModels.has(key)) continue;
        // The spoken-name part-number policy: a product part number may only be
        // spoken inside the approved `full` spoken name (Phase 7).
        if (ctx.spokenName && modelTokenKey(ctx.spokenName).includes(key)) continue;
        add('G3b', 'hard', `model/part number "${t.raw}" does not appear in the listing data; never read part numbers aloud unless the facts contain them`);
      }
    }

    // ── G4: Price ──
    {
      if (PRICE_RE.test(s)) {
        add('G4', 'hard', 'price/savings talk detected; say "check the current price in the description" instead');
      }
    }

    // ── G5: Superlatives / comparisons ──
    {
      const m = s.match(SUPERLATIVE_RE);
      if (m && !isRole(ws, 'cta', 'disclosure')) {
        const phrase = normText(m[0]);
        const supported = citedTexts.some((t) => normText(t).includes(phrase));
        if (!supported) {
          add('G5', 'hard', `superlative/comparison "${m[0]}" is not stated by any cited fact; remove it`);
        }
      }
    }

    // ── G6: Mechanism ──
    {
      const m = s.match(MECHANISM_RE);
      if (m && !citedBlob) {
        add('G6', 'hard', `causal technical claim ("${m[0]}") with no supporting fact; never explain how the tech works beyond what a fact says`);
      }
    }

    // ── G7: Quantity consistency (mass/capacity/power across the script) ──
    {
      for (const q of extractQuantitiesExemptingScore(s, ws)) {
        const fam = familyOf(q);
        if (!fam) continue;
        const list = state.familyValues.get(fam) || [];
        const existsInFacts = factQuantities.some(
          (f) => f.canonUnit === q.canonUnit && Math.abs(f.value - q.value) < 1e-9
        );
        if (!existsInFacts) {
          // Value absent from the fact sheet entirely: G1 already handles cited
          // sentences; here flag family collisions with earlier script values.
          const earlier = list.find((v) => v.sentence && Math.abs(v.value - q.value) >= 1e-9);
          if (earlier) {
            add('G7', 'hard', `conflicting ${fam} value: earlier the script said ${earlier.value}, now "${q.raw}" — one of them is wrong`);
          }
        }
        if (!list.some((v) => v.value === q.value)) {
          list.push({ value: q.value, sentence: s });
          state.familyValues.set(fam, list);
        }
      }
    }

    // ── G8: Social proof ──
    {
      const m = s.match(SOCIAL_RE);
      if (m && !isRole(ws, 'cta', 'disclosure')) {
        const reviewOrRating = cited.filter((f) => f.kind === 'review' || f.kind === 'rating');
        const isVerdictScore = isRole(ws, 'verdict') && SCORE_RE.test(s);
        if (isVerdictScore) {
          // Allowed only when framed as the channel's own score.
          if (!/\b(my|our|i'?d rate|i rate|channel)\b/i.test(s) || /\b(contractors|buyers|customers|reviewers|owners|users)\b/i.test(s)) {
            add('G8', 'hard', 'scores may only be the channel\'s own ("my score", "I\'d rate it"); never attribute a score to buyers or experts');
          }
        } else if (reviewOrRating.length === 0) {
          add('G8', 'hard', `social proof ("${m[0]}") needs a cited review or rating fact; the listing must actually say it`);
        } else {
          // Rating numbers must equal the scraped rating.
          const ratingFacts = sheet.facts.filter((f) => f.kind === 'rating');
          for (const rq of extractQuantities(s)) {
            if (rq.canonUnit === 'rating:star' || /out of 5/i.test(rq.raw)) {
              const okRating = ratingFacts.some((f) => collectFactQuantities([f.quote]).some((fq) => fq.value === rq.value));
              if (ratingFacts.length > 0 && !okRating) {
                add('G8', 'hard', `rating "${rq.raw}" does not match the scraped rating`);
              }
            }
          }
        }
      }
    }

    // ── G9: Repetition ──
    {
      // (a) near-duplicate sentence
      for (const prev of sentenceList) {
        if (prev === s) continue;
        if (nearDuplicate(prev, s)) {
          add('G9', 'hard', `near-duplicate of an earlier sentence: "${prev.slice(0, 70)}..."`);
          break;
        }
      }
      // (b) same question twice
      if (/\?\s*$/.test(s)) {
        const normQ = normText(s);
        // `s` itself was already pushed onto allSentences above, so a real repeat means 2+ matches.
        const dup = state.allSentences.filter((p) => /\?\s*$/.test(p) && normText(p) === normQ).length > 1;
        if (dup) add('G9', 'hard', 'the same question was already asked earlier in the script');
      }
      // (d) two consecutive sentences starting with the same word
      const prevSentence = sentenceList[sentenceList.length - 2];
      if (prevSentence) {
        const firstA = (s.trim().split(/\s+/)[0] || '').toLowerCase().replace(/[^a-z']/g, '');
        const firstB = (prevSentence.trim().split(/\s+/)[0] || '').toLowerCase().replace(/[^a-z']/g, '');
        if (firstA && firstA === firstB && firstA.length >= 4) {
          add('G9', 'soft', 'two consecutive sentences start with the same word; vary the openings');
        }
      }
    }

    // ── G10: Style ──
    {
      const banned = s.match(new RegExp(BANNED_RE, 'gi'));
      if (banned) add('G10', 'hard', `banned phrases: "${Array.from(new Set(banned)).join(', ')}"`);
      const cliche = s.match(CLICHE_RE);
      if (cliche) add('G10', 'hard', `retention-killing cliche: "${Array.from(new Set(cliche.map((c) => c.toLowerCase()))).join(', ')}"`);
      const personal = s.match(PERSONAL_RE);
      if (personal) add('G10', 'hard', `invented personal testing: "${Array.from(new Set(personal)).join(', ')}"`);
      const general = s.match(GENERALIZATION_RE);
      if (general) add('G10', 'hard', `unsupported generalization: "${Array.from(new Set(general)).join(', ')}"`);
      const wc = s.trim().split(/\s+/).filter(Boolean).length;
      if (wc < 5 || wc > 22) add('G10', 'soft', `sentence length ${wc} words (target 5-22)`);
      if (/\?\s*$/.test(s)) {
        const questionsInBatch = sentences.slice(0, sentences.indexOf(ws) + 1).filter((x) => /\?\s*$/.test(x.sentence)).length;
        if (questionsInBatch > 1) add('G10', 'soft', 'more than one question in this section; keep at most one');
      }
    }
  }

  // ── G9 (c): 6+ letter word repetition across the whole script (soft) ──
  {
    const combined = normText(`${ctx.fullScriptSoFar || ''} ${sentences.map((s) => s.sentence).join(' ')}`);
    const counts = new Map<string, number>();
    for (const w of combined.match(/[a-z']{6,}/g) || []) {
      const key = w.replace(/'/g, '');
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    for (const [w, count] of counts.entries()) {
      if (count > 4 && !ALLOWED_REPEATS.has(w)) {
        issues.push({
          gate: 'G9',
          severity: 'soft',
          sentence: '',
          detail: `overused word: "${w}" appears ${count} times across script (max 4)`,
        });
      }
    }
  }

  return issues;
}

/** Does the source contain an explicit absence statement about `term`? */
function hasAbsenceFact(sheet: FactSheet, termOrSentence: string): boolean {
  const t = normText(termOrSentence);
  const terms = findCapabilityTerms(t).map((x) => x.term);
  const probe = terms.length > 0 ? terms : [t];
  for (const f of sheet.facts) {
    if (f.kind !== 'absence' && f.kind !== 'warning') continue;
    const blob = normText(`${f.text} ${f.quote}`);
    for (const p of probe) if (containsTerm(blob, p)) return true;
  }
  // Explicit source statement: "not included", "does not support", "without X"
  for (const p of probe) {
    const re = new RegExp(`(?:not\\s+(?:included|supported|compatible)|without|no\\s+${p}|lacks?\\s+(?:a\\s+)?${p}|doesn'?t\\s+(?:have|support)\\s+(?:a\\s+)?${p})`, 'i');
    if (re.test(t)) continue; // that's the sentence itself, not the source
  }
  return false;
}

// ── Whole-script gates ────────────────────────────────────────────────────────

/**
 * Whole-script checks: verbatim affiliate disclosure present exactly once,
 * last sentence is the single CTA, spoken name appears in the first 25 words.
 */
export function runWholeScriptGates(
  displayScript: string,
  ctx: GateContext
): GateIssue[] {
  const issues: GateIssue[] = [];
  const s = String(displayScript || '').trim();
  const sentences = splitIntoSentences(s);

  const disclosureCount = (s.match(new RegExp(DISCLOSURE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')) || []).length;
  if (disclosureCount === 0) {
    issues.push({ gate: 'OUT', severity: 'hard', sentence: '', detail: 'verbatim affiliate disclosure line missing' });
  } else if (disclosureCount > 1) {
    issues.push({ gate: 'OUT', severity: 'hard', sentence: '', detail: `affiliate disclosure appears ${disclosureCount} times; it must appear exactly once` });
  }

  const last = sentences[sentences.length - 1] || '';
  if (last && !/\b(check|get|grab|tap|click|see|find|head|link|price|description)\b/i.test(last)) {
    issues.push({ gate: 'OUT', severity: 'hard', sentence: last, detail: 'script must end on a single CTA sentence (action verb + where the link is)' });
  }
  if (sentences.length >= 2) {
    const prev = sentences[sentences.length - 2] || '';
    if (/\b(check|get|grab|tap|click)\b.*\b(link|description)\b/i.test(prev) && !isDisclosure(prev)) {
      issues.push({ gate: 'OUT', severity: 'soft', sentence: prev, detail: 'penultimate sentence looks like a second CTA; end on exactly one' });
    }
  }

  const first25 = sentences.slice(0, 3).join(' ').split(/\s+/).slice(0, 25).join(' ').toLowerCase();
  const nameCandidates = [ctx.spokenName, ctx.spokenNameShort, ctx.primaryKeyword].filter(Boolean).map((x) => normText(x));
  if (nameCandidates.length > 0 && !nameCandidates.some((nm) => first25.includes(nm) || nm.includes(normText(first25)))) {
    issues.push({ gate: 'OUT', severity: 'hard', sentence: first25, detail: `spoken name ("${ctx.spokenName}") must appear in the first 25 words for search and captions` });
  }

  return issues;
}

function isDisclosure(s: string): boolean {
  return /affiliate link/i.test(s);
}
