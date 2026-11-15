/**
 * Buyer Map (Phase 4): the "this is for me" engine.
 *
 * 4.1 Category profile V2 — consumes the Fact Sheet (quote-verified facts only).
 * 4.2 Buyer Map — 4-6 grounded personas ("who/pain/moment/outcome"), each citing
 *     the fact ids that solve their pain, plus "not for" entries.
 *
 * Code validates everything: invented fact ids are dropped, personas without
 * valid ids are dropped, < 2 personas → needs_review.
 */

import { generateText, type AIProvider } from '../aiUtils';
import type { FactSheet, ScriptStatus } from './types';
import { factLines } from './factSheet';
import { impliedCapabilityTerms } from '../../config/capabilityLexicon';
import { isGenericPersonaLabel } from '../audienceSpecificity';

// ── Prompt builders (plan 4.1 / 4.2 verbatim contracts) ─────────────────────

export function buildProfilePromptV2(sheet: FactSheet): string {
  return `You are a category analyst for product reviews. Use ONLY these verified facts.

FACTS:
<<<
${factLines(sheet, 7000)}
>>>

Return JSON:
{
 "product_type": "plain words, what it literally is",
 "how_it_is_used": "one sentence, only from facts",
 "components_present": ["parts/functions the facts confirm"],
 "never_mention": ["features buyers might assume for this product type that the facts do NOT confirm, e.g. app control, wireless, smart features, screen, battery, bluetooth. List at least 8."],
 "buyer_decision_factors": ["5-7 things buyers of this type judge first, ranked, each mapped to fact ids, e.g. 'charge capacity (F03,F04)'"],
 "vocabulary": ["words an expert uses for this type that appear in the facts"],
 "primary_keyword": "the 3-6 word phrase a shopper would search for this exact product, e.g. 'brand series product type'",
 "confidence": "high|medium|low",
 "conflict": "empty, or why the facts disagree with each other"
}
Rules: no outside knowledge. If facts contradict each other, confidence "low".
Return ONLY valid JSON, no markdown fences.`;
}

export function buildBuyerMapPrompt(sheet: FactSheet, productType: string): string {
  return `You find the real people who should buy this product. Use ONLY the facts.

FACTS:
<<<
${factLines(sheet, 7000)}
>>>
PRODUCT TYPE: ${productType}

Return JSON:
{"personas":[
  {"id":"P1",
   "who":"a specific person AND their task, 5-14 words (e.g. 'computer-science student compiling code and running a couple of VMs', 'weekend DIYer with a small garage')",
   "pain":"their problem in their own words, first person, max 18 words",
   "moment":"the exact moment they feel it, max 14 words",
   "fact_ids":["facts that solve it"],
   "outcome":"what changes for them, concrete, max 16 words"}
 ],
 "not_for":[{"who":"...","reason":"fact-based reason","fact_ids":[]}]
}
Rules:
- 4 to 6 personas. Make them DIFFERENT kinds of people: at least one professional, one hobbyist or home user, one practical/budget-minded buyer, and one gift or upgrade buyer IF the facts support it.
- Every persona must cite at least one fact id that truly solves their pain.
- "who" is never a bare group ("students", "professionals", "gamers", "busy parents", "everyone"): name the role AND the concrete task the cited fact makes possible.
- No persona may rely on a feature the facts do not confirm.
- 1 or 2 "not_for" entries, each grounded in a fact or a confirmed limitation.
Return ONLY valid JSON, no markdown fences.`;
}

// ── Parsing / validation ────────────────────────────────────────────────────

function parseJsonObject(raw: string): any | null {
  let t = String(raw || '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(t.slice(start, end + 1));
  } catch {
    try {
      return JSON.parse(t.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1'));
    } catch {
      return null;
    }
  }
}

function cleanStringArray(v: unknown, max = 16): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => String(x || '').trim())
    .filter((s) => s.length >= 2)
    .slice(0, max);
}

export interface BuyerPersona {
  id: string;
  who: string;
  pain: string;
  moment: string;
  fact_ids: string[];
  outcome: string;
}

export interface NotForPersona {
  who: string;
  reason: string;
  fact_ids: string[];
}

export interface BuyerMap {
  personas: BuyerPersona[];
  not_for: NotForPersona[];
}

/**
 * Validate a raw buyer map: keep only personas whose fact_ids all exist and
 * who cite at least one valid id. Returns the cleaned map and the count of
 * dropped personas (for logging).
 */
export function validateBuyerMap(raw: any, sheet: FactSheet): { map: BuyerMap; dropped: number } {
  const validIds = new Set(sheet.facts.map((f) => f.id));
  const personas: BuyerPersona[] = [];
  let dropped = 0;
  for (const p of Array.isArray(raw?.personas) ? raw.personas : []) {
    const who = String(p?.who || '').trim();
    const ids = (Array.isArray(p?.fact_ids) ? p.fact_ids : [])
      .map(String)
      .filter((id: string) => validIds.has(id));
    if (!who || ids.length === 0) { dropped++; continue; }
    // Bare groups ("students", "busy professionals") sell nothing; drop them so the retry asks again.
    if (isGenericPersonaLabel(who)) { dropped++; continue; }
    personas.push({
      id: String(p?.id || `P${personas.length + 1}`),
      who,
      pain: String(p?.pain || '').trim().slice(0, 140),
      moment: String(p?.moment || '').trim().slice(0, 120),
      fact_ids: ids,
      outcome: String(p?.outcome || '').trim().slice(0, 140),
    });
  }
  const not_for: NotForPersona[] = (Array.isArray(raw?.not_for) ? raw.not_for : [])
    .map((n: any) => ({
      who: String(n?.who || '').trim(),
      reason: String(n?.reason || '').trim(),
      fact_ids: (Array.isArray(n?.fact_ids) ? n.fact_ids : []).map(String).filter((id: string) => validIds.has(id)),
    }))
    .filter((n: NotForPersona) => n.who && n.reason)
    .slice(0, 2);
  return { map: { personas, not_for }, dropped };
}

// ── AI calls ────────────────────────────────────────────────────────────────

export interface ProfileV2Result {
  profile: {
    product_type: string;
    how_it_is_used?: string;
    components_present: string[];
    never_mention: string[];
    buyer_decision_factors: string[];
    vocabulary: string[];
    primary_keyword: string;
    confidence: 'high' | 'medium' | 'low';
    conflict?: string;
  };
  status: ScriptStatus;
  reason?: string;
}

/**
 * Category profile V2 from the Fact Sheet (Phase 4.1). One AI call, one retry.
 * `never_mention` is also written into `components_absent` for compatibility.
 */
/**
 * The model sometimes lists features the product DOES have as "never mention" (e.g. "HDR" for a TV
 * titled "OLED HDR+", "voice control" for one with Alexa built in), which then bans true sentences.
 * Drop any item the listing itself states or the product type implies.
 */
export function pruneNeverMention(items: string[], sourceText: string): string[] {
  const src = ` ${String(sourceText || '').toLowerCase().replace(/[^a-z0-9+]+/g, ' ')} `;
  const implied = impliedCapabilityTerms(sourceText);
  return items.filter((item) => {
    const it = item.toLowerCase().replace(/[^a-z0-9+]+/g, ' ').trim();
    if (!it) return false;
    if (implied.has(it)) return false;
    if (src.includes(` ${it} `) || src.includes(` ${it}+ `) || src.includes(` ${it}s `)) return false;
    return true;
  });
}

export async function generateProfileV2(
  provider: AIProvider,
  sheet: FactSheet,
  fallback: {
    product_type: string;
    components_present: string[];
    components_absent: string[];
    vocabulary: string[];
    confidence: 'high' | 'medium' | 'low';
    conflict?: string;
  }
): Promise<ProfileV2Result> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const raw = await generateText(provider, buildProfilePromptV2(sheet));
      const parsed = parseJsonObject(raw);
      if (parsed && String(parsed.product_type || '').trim().length >= 3) {
        const neverMention = pruneNeverMention(cleanStringArray(parsed.never_mention), sheet.sourceText);
        return {
          profile: {
            product_type: String(parsed.product_type).trim(),
            how_it_is_used: String(parsed.how_it_is_used || '').trim() || undefined,
            components_present: cleanStringArray(parsed.components_present),
            never_mention: neverMention,
            buyer_decision_factors: cleanStringArray(parsed.buyer_decision_factors),
            vocabulary: cleanStringArray(parsed.vocabulary),
            primary_keyword: String(parsed.primary_keyword || '').trim(),
            confidence: (['high', 'medium', 'low'].includes(String(parsed.confidence))
              ? String(parsed.confidence)
              : 'medium') as 'high' | 'medium' | 'low',
            conflict: String(parsed.conflict || '').trim() || undefined,
          },
          status: String(parsed.confidence) === 'low' ? 'needs_review' : 'ready',
          reason: String(parsed.confidence) === 'low' ? 'profile confidence low' : undefined,
        };
      }
      console.warn(`[BuyerMap] profile V2 parse failed (attempt ${attempt})`);
    } catch (err) {
      console.warn(`[BuyerMap] profile V2 attempt ${attempt} failed:`, err);
    }
  }
  // Fallback to the legacy Stage 1 profile rather than blocking the pipeline;
  // never_mention falls back to components_absent (same "do not say" semantics).
  return {
    profile: {
      product_type: fallback.product_type,
      components_present: fallback.components_present,
      never_mention: pruneNeverMention(fallback.components_absent || [], sheet.sourceText),
      buyer_decision_factors: [],
      vocabulary: fallback.vocabulary,
      primary_keyword: '',
      confidence: fallback.confidence,
      conflict: fallback.conflict,
    },
    status: fallback.confidence === 'low' ? 'needs_review' : 'ready',
    reason: fallback.confidence === 'low' ? 'profile confidence low' : undefined,
  };
}

/**
 * Buyer Map (Phase 4.2). Retry once when fewer than 3 valid personas survive;
 * return null when fewer than 2 remain after the retry (needs_review).
 */
export async function generateBuyerMap(
  provider: AIProvider,
  sheet: FactSheet,
  productType: string
): Promise<{ map: BuyerMap; status: ScriptStatus; reason?: string } | null> {
  let best: BuyerMap | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const raw = await generateText(provider, buildBuyerMapPrompt(sheet, productType));
      const parsed = parseJsonObject(raw);
      if (!parsed) { console.warn(`[BuyerMap] parse failed (attempt ${attempt})`); continue; }
      const { map, dropped } = validateBuyerMap(parsed, sheet);
      if (dropped > 0) console.warn(`[BuyerMap] dropped ${dropped} persona(s) with invalid/missing fact ids`);
      if (map.personas.length >= 3) return { map, status: 'ready' };
      if (!best || map.personas.length > best.personas.length) best = map;
    } catch (err) {
      console.warn(`[BuyerMap] attempt ${attempt} failed:`, err);
    }
  }
  if (best && best.personas.length >= 2) {
    return { map: best, status: 'ready' };
  }
  console.warn('[BuyerMap] fewer than 2 valid personas — needs_review');
  return { map: best || { personas: [], not_for: [] }, status: 'needs_review', reason: 'buyer map has < 2 grounded personas' };
}
