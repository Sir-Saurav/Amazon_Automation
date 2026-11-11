/**
 * AI Verifier (Phase 12): V1 per-sentence fact checking + V2 whole-script
 * consistency. The verifier is the semantic layer above the deterministic
 * claim gates: gates catch numbers/brands/capabilities mechanically, the
 * verifier catches anything the facts do not state.
 *
 * Labels: SUPPORTED | FRAMING | UNSUPPORTED | CONTRADICTED.
 * UNSUPPORTED/CONTRADICTED → targeted rewrite (max 2 rounds, re-gated) → else drop.
 */

import { generateText, type AIProvider } from '../aiUtils';
import type { FactSheet, VerifierResult } from './types';

// ── Loose JSON parsing (arrays of objects) ───────────────────────────────────

function parseJsonLooseArray(raw: string): any[] | null {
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
    try {
      const arr = JSON.parse(body.replace(/,\s*([\]}])/g, '$1'));
      return Array.isArray(arr) ? arr : null;
    } catch {
      return null;
    }
  }
}

// ── V1: per-sentence fact verifier ───────────────────────────────────────────

const VALID_LABELS = new Set(['SUPPORTED', 'FRAMING', 'UNSUPPORTED', 'CONTRADICTED']);

/** generateText rejects prompts > 30k chars; stay safely under it. */
const MAX_VERIFIER_PROMPT_CHARS = 26_000;

/** Cap one item so a huge product sheet can never blow the prompt budget. */
function capVerifierItem(item: { sentence: string; factTexts: string[] }): { sentence: string; factTexts: string[] } {
  return {
    sentence: String(item.sentence || '').slice(0, 400),
    factTexts: (item.factTexts || []).slice(0, 4).map((f) => String(f).slice(0, 320)),
  };
}

/** Split an oversized batch into chunks whose prompts stay under the limit. */
function splitVerifierChunks(
  items: Array<{ sentence: string; factTexts: string[] }>,
  neverMention: string[]
): Array<Array<{ sentence: string; factTexts: string[] }>> {
  if (items.length <= 1) return [items];
  const prompt = buildVerifierPrompt(items, neverMention);
  if (prompt.length <= MAX_VERIFIER_PROMPT_CHARS) return [items];
  const mid = Math.ceil(items.length / 2);
  return [
    ...splitVerifierChunks(items.slice(0, mid), neverMention),
    ...splitVerifierChunks(items.slice(mid), neverMention),
  ];
}

export function buildVerifierPrompt(
  items: Array<{ sentence: string; factTexts: string[] }>,
  neverMention: string[]
): string {
  const never = neverMention.length > 0 ? neverMention.join(', ') : '(none)';
  const blocks = items.map((item, i) => {
    const facts = item.factTexts.length > 0
      ? item.factTexts.map((f) => `  - ${f}`).join('\n')
      : '  - (no facts cited)';
    return `SENTENCE ${i}:\n"${item.sentence}"\nFACTS:\n${facts}`;
  }).join('\n\n');

  return `You are a strict fact-checker for a product video. For each sentence decide, using ONLY the facts listed
with it:
- SUPPORTED: every factual claim in the sentence is stated or directly implied by those facts.
- FRAMING: the sentence makes no factual claim about the product (a transition, a scenario, an
  opinion about who benefits that follows from the facts, the disclosure, the CTA).
- UNSUPPORTED: it claims something (a feature, number, capability, comparison, mechanism, compatibility,
  buyer opinion) that the facts do not state.
- CONTRADICTED: it conflicts with the facts.
Imagined scenarios are fine ("picture a cold garage at six a.m.") as long as the product's role in them is supported.
Words on this NEVER-MENTION list must make the sentence UNSUPPORTED or CONTRADICTED if it references them: ${never}.
Return JSON [{"i":0,"label":"SUPPORTED|FRAMING|UNSUPPORTED|CONTRADICTED","reason":"max 15 words"}] — one item per sentence, in order.

${blocks}

Return ONLY the JSON array.`;
}

/**
 * Verify a batch of sentences against their cited facts (one AI call).
 * Sentences whose facts cannot be resolved are verified against no facts
 * (an uncited factual claim is UNSUPPORTED by construction in the prompt).
 */
export async function runVerifierV1(
  provider: AIProvider,
  itemsIn: Array<{ sentence: string; factTexts: string[] }>,
  neverMention: string[] = []
): Promise<VerifierResult[]> {
  if (itemsIn.length === 0) return [];
  const items = itemsIn.map(capVerifierItem);

  const out: VerifierResult[] = [];
  // Chunked so big products (50+ facts) verify in several small calls instead
  // of one oversized prompt that the server rejects (which failed CLOSED and
  // dropped good sentences).
  const chunks = splitVerifierChunks(items, neverMention);
  for (const chunk of chunks) {
    out.push(...(await runVerifierV1Chunk(provider, chunk, neverMention)));
  }
  return out;
}

async function runVerifierV1Chunk(
  provider: AIProvider,
  items: Array<{ sentence: string; factTexts: string[] }>,
  neverMention: string[]
): Promise<VerifierResult[]> {
  if (items.length === 0) return [];
  const prompt = buildVerifierPrompt(items, neverMention);

  let parsed: any[] | null = null;
  for (let attempt = 1; attempt <= 2 && !parsed; attempt++) {
    try {
      const raw = await generateText(provider, prompt);
      parsed = parseJsonLooseArray(raw);
    } catch (err) {
      console.warn(`[Verifier] V1 attempt ${attempt} failed:`, err);
    }
  }
  if (!parsed) {
    // Fail closed: treat as UNSUPPORTED with an explicit reason so callers
    // drop or rewrite rather than ship unchecked claims.
    return items.map((item) => ({
      sentence: item.sentence,
      label: 'UNSUPPORTED' as const,
      reason: 'verifier unavailable (fail closed)',
    }));
  }

  const out: VerifierResult[] = [];
  for (let i = 0; i < items.length; i++) {
    const row = Array.isArray(parsed) ? parsed.find((r) => Number(r?.i) === i) : null;
    const label = String(row?.label || 'UNSUPPORTED').toUpperCase().trim();
    out.push({
      sentence: items[i].sentence,
      label: (VALID_LABELS.has(label) ? label : 'UNSUPPORTED') as VerifierResult['label'],
      reason: String(row?.reason || 'no verdict returned').slice(0, 120),
    });
  }
  return out;
}

// ── V2: whole-script consistency ────────────────────────────────────────────

export interface ConsistencyPair {
  a: string;
  b: string;
  type: 'contradiction' | 'repetition';
}

export function buildConsistencyPrompt(displayScript: string): string {
  return `You are reviewing a product video script for internal consistency. List every pair of sentences that
contradict each other, and every repeated idea (same claim restated with different words).
Quote the sentences EXACTLY as they appear in the script.
Return JSON [{"a":"exact sentence a","b":"exact sentence b","type":"contradiction|repetition"}].
If there are none, return [].

SCRIPT:
<<<
${displayScript}
>>>

Return ONLY the JSON array.`;
}

export async function runConsistencyV2(
  provider: AIProvider,
  displayScript: string
): Promise<ConsistencyPair[]> {
  const prompt = buildConsistencyPrompt(displayScript);
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const raw = await generateText(provider, prompt);
      const parsed = parseJsonLooseArray(raw);
      if (parsed) {
        return parsed
          .filter((r) => r && typeof r.a === 'string' && typeof r.b === 'string')
          .map((r): ConsistencyPair => ({
            a: String(r.a),
            b: String(r.b),
            type: String(r.type) === 'repetition' ? 'repetition' : 'contradiction',
          }))
          .slice(0, 20);
      }
    } catch (err) {
      console.warn(`[Verifier] V2 attempt ${attempt} failed:`, err);
    }
  }
  return []; // verifier down → gates still ran; do not block on the AI being unavailable
}

/** Fact texts (text + quote) for the cited ids of one sentence. */
export function factTextsForIds(sheet: FactSheet, ids: string[]): string[] {
  const byId = new Map(sheet.facts.map((f) => [f.id, f]));
  const out: string[] = [];
  for (const id of ids || []) {
    const f = byId.get(id);
    if (f) out.push(`${f.text} (source: "${f.quote}")`);
  }
  return out;
}
