/**
 * Hook tournament + retention outline (Phase 5).
 *
 * 5.1 Six hooks, one per archetype, each with fact_ids.
 * 5.2 Code gates on every hook (full claim gates + clickbait checks).
 * 5.3 AI hook judge; tie → prefer Pain mirror.
 * 5.4 Retention outline: fixed section order, dynamic bodies, open loop,
 *     persona callbacks, ≥ 85% fact coverage.
 * 5.5 Code checks: fact id used at most once, required order, loop closure.
 */

import { generateText, type AIProvider } from '../aiUtils';
import type { FactSheet, GateIssue, WriterSentence } from './types';
import { runClaimGates, toWriterSentences } from './claimGates';
import { factLines } from './factSheet';
import type { BuyerMap } from './buyerMap';

export const HOOK_ARCHETYPES = [
  'pain_mirror',
  'surprising_number',
  'outcome_picture',
  'honest_question',
  'who_its_for',
  'contrast',
] as const;
export type HookArchetype = (typeof HOOK_ARCHETYPES)[number];

export interface HookCandidate {
  archetype: HookArchetype;
  text: string;
  fact_ids: string[];
  survived: boolean;
  disqualifyReason?: string;
}

export interface OutlineSectionSpec {
  section: string;
  job: string;
  feature_ids: string[]; // fact ids assigned to this section
  min_words: number;
  max_words: number;
  open_loop?: boolean;
  closes_in_section?: string;
  persona_callback?: string;
}

// ── 5.1 Hook generation ─────────────────────────────────────────────────────

export function buildHookPrompt(sheet: FactSheet, buyerMap: BuyerMap, spokenName: string, keyword: string): string {
  const personas = buyerMap.personas
    .slice(0, 6)
    .map((p) => `- ${p.who} | pain: ${p.pain} | facts: ${p.fact_ids.join(',')}`)
    .join('\n');
  return `You write YouTube review hooks that stop a scrolling buyer. Use ONLY these verified facts.

FACTS:
<<<
${factLines(sheet, 6000)}
>>>

VIEWER PERSONAS:
${personas || '(none)'}

SPOKEN NAME for the product: "${spokenName}"
PRIMARY KEYWORD: "${keyword}"

Write SIX hooks, exactly one per archetype, in this order:
1. pain_mirror: names a persona's pain in their words ("Six dead batteries and one slow charger means your morning starts with waiting.").
2. surprising_number: leads with the most striking verified number.
3. outcome_picture: the after-state in a vivid concrete scene.
4. honest_question: the exact doubt a buyer has, promised an answer.
5. who_its_for: "If you own three or more X, this is the one review to watch."
6. contrast: old way vs this way, using only facts about this product (no competitors).

Rules:
- Each hook 1-2 sentences, at most 32 words.
- Must contain the spoken name or the primary keyword in the first 2 sentences.
- Numbers must be copied exactly from a fact (digits with unit). No invented numbers.
- No competitors, no prices, no clickbait the facts cannot pay off, no "you won't believe".
- Every hook cites the fact ids it uses.

Return JSON: [{"archetype":"pain_mirror","text":"...","fact_ids":["F03"]}, ...]
Return ONLY the JSON array, no markdown fences.`;
}

// ── 5.2 Code gates on hooks ─────────────────────────────────────────────────

export function gateHooks(
  hooks: HookCandidate[],
  sheet: FactSheet,
  ctx: { spokenName: string; primaryKeyword?: string; neverMention?: string[]; productType?: string }
): HookCandidate[] {
  const validIds = new Set(sheet.facts.map((f) => f.id));
  const nameOrKeyword = [ctx.spokenName, ctx.primaryKeyword].filter(Boolean).map((s) => s.toLowerCase());
  const CLICKBAIT_RE = /you won'?t believe|shocking|insane|gone wrong|nobody tells you|secret they/i;

  return hooks.map((hook) => {
    const h = { ...hook };
    // fact ids must exist
    h.fact_ids = (h.fact_ids || []).filter((id) => validIds.has(id));

    const sentences = h.text.split(/(?<=[.!?])\s+/).filter(Boolean);
    // keyword / spoken name in the first 2 sentences
    const first2 = sentences.slice(0, 2).join(' ').toLowerCase();
    if (nameOrKeyword.length > 0 && !nameOrKeyword.some((nm) => first2.includes(nm) || nm.includes(first2))) {
      h.survived = false;
      h.disqualifyReason = 'spoken name / primary keyword missing from the first 2 sentences';
      return h;
    }
    if (CLICKBAIT_RE.test(h.text)) {
      h.survived = false;
      h.disqualifyReason = 'clickbait phrase the facts cannot pay off';
      return h;
    }
    // Full claim gates (Phase 3)
    const writer: WriterSentence[] = sentences.map((s) => ({
      sentence: s.trim(),
      fact_ids: h.fact_ids.length > 0 ? h.fact_ids : sheet.facts.map((f) => f.id),
      role: 'framing',
    }));
    const issues: GateIssue[] = runClaimGates(writer, sheet, {
      spokenName: ctx.spokenName,
      primaryKeyword: ctx.primaryKeyword,
      profile: {
        product_type: ctx.productType || '',
        never_mention: ctx.neverMention || [],
        components_absent: ctx.neverMention || [],
      },
      fullScriptSoFar: '',
    });
    const hard = issues.filter((i) => i.severity === 'hard');
    if (hard.length > 0) {
      h.survived = false;
      h.disqualifyReason = `gate: [${hard[0].gate}] ${hard[0].detail}`;
    } else {
      h.survived = true;
    }
    return h;
  });
}

// ── 5.3 AI hook judge ───────────────────────────────────────────────────────

export function buildHookJudgePrompt(survivors: HookCandidate[], productType: string): string {
  const list = survivors
    .map((h, i) => `${i + 1}. [${h.archetype}] "${h.text}"`)
    .join('\n');
  return `You pick the best YouTube hook for a product review. Product type: ${productType}.
Score each surviving hook 1-10 on each criterion:
- stop: would a scrolling buyer of this product stop?
- specificity: concrete details, not generic praise.
- truth: it can be paid off by the facts (no overpromise).
- curiosity: makes the viewer want the answer.

HOOKS:
${list}

Return JSON: {"scores":[{"index":1,"stop":8,"specificity":7,"truth":9,"curiosity":8}],"best":1}
"best" is the index (1-based) of the winner.
Return ONLY valid JSON, no markdown fences.`;
}

export function pickBestHook(survivors: HookCandidate[], judgeRaw: string): HookCandidate {
  const parsed = (() => {
    try {
      let t = String(judgeRaw || '').trim();
      const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
      if (fence) t = fence[1].trim();
      const s = t.indexOf('{');
      const e = t.lastIndexOf('}');
      if (s !== -1 && e > s) return JSON.parse(t.slice(s, e + 1));
    } catch { /* fallthrough */ }
    return null;
  })();

  if (parsed && Array.isArray(parsed.scores) && parsed.scores.length > 0) {
    const scored = parsed.scores
      .map((s: any) => ({
        index: Number(s.index) - 1,
        total: (Number(s.stop) || 0) + (Number(s.specificity) || 0) + (Number(s.truth) || 0) + (Number(s.curiosity) || 0),
      }))
      .filter((s: any) => survivors[s.index])
      .sort((a: any, b: any) => b.total - a.total);
    if (scored.length > 0) {
      const topTotal = scored[0].total;
      const tied = scored.filter((s: any) => s.total === topTotal).map((s: any) => s.index);
      // Tie → prefer Pain mirror (archetype order in HOOK_ARCHETYPES).
      tied.sort((a: number, b: number) =>
        HOOK_ARCHETYPES.indexOf(survivors[a].archetype) - HOOK_ARCHETYPES.indexOf(survivors[b].archetype));
      return survivors[tied[0]];
    }
  }
  // No usable judge output → first survivor (pain mirror preferred by order).
  return survivors[0];
}

// ── 5.4 Retention outline ───────────────────────────────────────────────────

export function buildRetentionOutlinePrompt(
  sheet: FactSheet,
  buyerMap: BuyerMap,
  profile: { product_type: string; buyer_decision_factors?: string[]; primary_keyword?: string },
  chosenHook: HookCandidate,
  wordBudget: { min: number; max: number }
): string {
  const personas = buyerMap.personas.map((p) => `- ${p.id}: ${p.who} — pain: ${p.pain} — facts: ${p.fact_ids.join(',')}`).join('\n');
  const notFor = buyerMap.not_for.map((n) => `- ${n.who}: ${n.reason}`).join('\n');
  const limits = sheet.facts
    .filter((f) => f.kind === 'absence' || f.kind === 'warning' || f.kind === 'review')
    .map((f) => `${f.id} [${f.kind}] ${f.text}`)
    .join('\n');
  return `You plan a product-review video outline that keeps viewers watching. Use ONLY these verified facts.

FACTS:
<<<
${factLines(sheet, 7000)}
>>>

BUYER PERSONAS:
${personas || '(none)'}

NOT FOR:
${notFor || '(none)'}

GROUNDED LIMITS / REVIEWS:
${limits || '(none)'}

PROFILE:
- product_type: ${profile.product_type}
- buyer_decision_factors (ranked): ${(profile.buyer_decision_factors || []).join('; ') || '(none)'}
- primary_keyword: ${profile.primary_keyword || '(none)'}

CHOSEN HOOK (use verbatim as section 1):
"${chosenHook.text}"

REQUIRED SECTION ORDER (bodies dynamic):
1. Hook — the chosen hook, verbatim.
2. Promise + open loop (~35-45 words): what the viewer will know by the end, name the product with its primary_keyword, plant ONE open loop that is closed in Honest Limits.
3. Is this for you? (~70-100 words): 3-4 personas, one sentence each, "If you're [who] and [pain], [fact-based outcome]."
4. Body sections — one per feature cluster (at least 3 facts per standalone section; smaller clusters merged into one "Rapid-fire details" section). Each: opens with a buyer problem or question, delivers facts with payoff, calls back to ONE persona by name-type, ends with a one-line re-hook teasing the next section. Order by buyer_decision_factors rank. Every fact id is assigned to exactly one section.
5. Honest limits (closes the open loop): 1-3 limits, only from absence/warning/review facts or confirmed constraints, each with who it affects and a workaround or "who won't care". If there are no grounded limits, use "who this is not for" from the Buyer Map instead. Never invent a weakness.
6. Proof — ONLY if review/rating facts exist: paraphrased buyer themes + the scraped rating. Skip this section if there are none.
7. Verdict: "Buy it if... / Skip it if..." using personas and not_for, the channel's own score between 7.5 and 9.0 framed as "my score", the verbatim affiliate disclosure line, one CTA sentence.

TOTAL WORD BUDGET: ${wordBudget.min}-${wordBudget.max} words across all sections.

Return JSON:
{"sections":[
  {"section":"Hook","job":"what this section does","feature_ids":["F03"],"min_words":30,"max_words":60},
  ...,
  {"section":"Promise","job":"...","feature_ids":[],"min_words":35,"max_words":45,"open_loop":true},
  {"section":"Is this for you","job":"...","feature_ids":[],"min_words":70,"max_words":100},
  {"section":"<body cluster name>","job":"...","feature_ids":["F01","F02"],"min_words":...,"max_words":...,"persona_callback":"P2"},
  {"section":"Honest limits","job":"...","feature_ids":["F10"],"min_words":...,"max_words":...,"closes_loop":true},
  {"section":"Verdict","job":"...","feature_ids":[],"min_words":...,"max_words":...}
]}
Rules:
- section names: Hook, Promise, Is this for you, <body cluster names>, Honest limits, [Proof], Verdict.
- every fact id appears in exactly ONE section (feature_ids); use as many facts as possible (target >= 85%).
- body sections include "persona_callback" with a persona id.
- the Promise section includes "open_loop": true; Honest limits includes "closes_loop": true.
Return ONLY valid JSON, no markdown fences.`;
}

export interface OutlineValidation {
  sections: OutlineSectionSpec[];
  issues: string[]; // hard problems (order violations, loop unclosed, duplicate fact ids)
  softIssues: string[]; // coverage below 85%
  ok: boolean;
}

const REQUIRED_ORDER = ['Hook', 'Promise', 'Is this for you'];

export function validateRetentionOutline(raw: any, sheet: FactSheet): OutlineValidation {
  const issues: string[] = [];
  const softIssues: string[] = [];
  const validIds = new Set(sheet.facts.map((f) => f.id));

  const sections: OutlineSectionSpec[] = (Array.isArray(raw?.sections) ? raw.sections : [])
    .map((s: any) => ({
      section: String(s?.section || '').trim(),
      job: String(s?.job || '').trim(),
      feature_ids: (Array.isArray(s?.feature_ids) ? s.feature_ids : []).map(String).filter((id: string) => validIds.has(id)),
      min_words: Math.max(10, Number(s?.min_words) || 40),
      max_words: Math.max(40, Number(s?.max_words) || 120),
      open_loop: Boolean(s?.open_loop),
      closes_in_section: s?.closes_loop ? 'Honest limits' : undefined,
      persona_callback: s?.persona_callback ? String(s.persona_callback) : undefined,
    }))
    .filter((s: OutlineSectionSpec) => s.section && s.job);

  if (sections.length === 0) {
    return { sections, issues: ['outline has no sections'], softIssues, ok: false };
  }

  // Required order for the first three sections.
  const first3 = sections.slice(0, 3).map((s) => s.section.toLowerCase());
  const expected3 = REQUIRED_ORDER.map((s) => s.toLowerCase());
  for (let i = 0; i < Math.min(3, first3.length); i++) {
    if (!first3[i].includes(expected3[i].toLowerCase()) && !expected3[i].includes(first3[i])) {
      issues.push(`section order violated at position ${i + 1}: got "${sections[i].section}", expected near "${REQUIRED_ORDER[i]}"`);
    }
  }
  // Verdict last.
  if (!/verdict/i.test(sections[sections.length - 1].section)) {
    issues.push(`last section is "${sections[sections.length - 1].section}", expected Verdict`);
  }
  // Open loop planted and closed.
  const hasLoop = sections.some((s) => s.open_loop);
  const closesLoop = sections.some((s) => /honest limit/i.test(s.section));
  if (!hasLoop) softIssues.push('no open_loop section flagged (Promise should plant one)');
  if (hasLoop && !closesLoop) issues.push('open loop is never closed (no Honest limits section)');

  // Every fact id assigned at most once.
  const seen = new Set<string>();
  for (const s of sections) {
    for (const id of s.feature_ids) {
      if (seen.has(id)) issues.push(`fact ${id} assigned to more than one section`);
      seen.add(id);
    }
  }
  // Coverage (soft): >= 85% of verified facts used somewhere.
  const usedKinds = new Set(sections.flatMap((s) => sheet.facts.filter((f) => s.feature_ids.includes(f.id)).map((f) => f.kind)));
  const useful = sheet.facts.filter((f) => f.kind === 'spec' || f.kind === 'feature' || f.kind === 'compat' || f.kind === 'included' || f.kind === 'review' || f.kind === 'rating' || f.kind === 'warning' || f.kind === 'absence' || f.kind === 'use_case');
  const coverage = useful.length > 0 ? seen.size / useful.length : 1;
  if (coverage < 0.85) softIssues.push(`fact coverage ${(coverage * 100).toFixed(0)}% < 85%`);

  return { sections, issues, softIssues, ok: issues.length === 0 };
}
