/**
 * Shared types for the Script Truth Machine (SCRIPT_AND_AUDIO_OVERHAUL_PLAN Phase 2/3).
 *
 * Core principle: the AI writes, code decides. Every sentence carries the IDs of
 * the facts it relies on. Code checks numbers, names, capabilities, prices,
 * superlatives and consistency against those facts.
 */

export type FactKind =
  | 'spec'
  | 'feature'
  | 'compat'
  | 'included'
  | 'review'
  | 'rating'
  | 'warning'
  | 'absence'
  | 'use_case';

export interface FactNumber {
  value: number;
  unit: string;
  raw: string;
}

export interface Fact {
  id: string; // "F01"
  kind: FactKind;
  text: string; // one atomic claim in plain English
  quote: string; // VERBATIM substring copied from the source (<= 200 chars)
  numbers: FactNumber[]; // filled by CODE, not AI
  entities: string[]; // brand/model tokens in the quote, filled by CODE
  sourceField: 'title' | 'bullets' | 'specs' | 'description' | 'reviews' | 'customersSay' | 'rating';
  verified: boolean; // quote found in source (code)
}

export interface FactSheet {
  facts: Fact[];
  sourceText: string;
  productBrand: string;
  productModelTokens: string[];
}

export type GateSeverity = 'hard' | 'soft';

export interface GateIssue {
  gate: string; // "G1"..."G10", "V1", "V2", "J"
  severity: GateSeverity;
  sentence: string;
  detail: string;
}

export interface GateReport {
  blockingIssues: GateIssue[];
  softIssues: GateIssue[];
  verifier?: VerifierResult[];
  judge?: JudgeSummary;
  /** Fact-sheet stats: total verified facts and how many the script used. */
  facts?: { total: number; used: number };
  status: 'ready' | 'needs_review';
}

export interface VerifierResult {
  sentence: string;
  label: 'SUPPORTED' | 'FRAMING' | 'UNSUPPORTED' | 'CONTRADICTED';
  reason: string;
}

export interface JudgeSummary {
  average: number;
  min: number;
  passed: boolean;
}

/** Writer output contract (Phase 3.1): per sentence, digits + fact_ids + role. */
export type WriterRole =
  | 'claim'
  | 'framing'
  | 'persona'
  | 'transition'
  | 'limit'
  | 'verdict'
  | 'cta'
  | 'disclosure';

export interface WriterSentence {
  sentence: string;
  fact_ids: string[];
  role: WriterRole | string;
}

export interface GateContext {
  spokenName: string;
  spokenNameShort?: string;
  primaryKeyword?: string;
  profile: {
    product_type?: string;
    components_absent?: string[];
    never_mention?: string[];
    vocabulary?: string[];
    components_present?: string[];
  };
  fullScriptSoFar: string;
}

export type ScriptStatus = 'ready' | 'needs_review';
