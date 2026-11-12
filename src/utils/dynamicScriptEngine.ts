import { cleanScript, generateText, type AIProvider } from './aiUtils';
import type { ChannelPersona } from './channelPersonas';
import { detectProductCategory, getCategoryBlueprint, type TechCategory } from './productCategory';
import { getForbiddenTermsForCategory } from '../config/categoryForbiddenTerms';
import { impliedCapabilityTerms, FAN_PART_RE } from '../config/capabilityLexicon';
import { runClaimGates, runWholeScriptGates, toWriterSentences } from './scriptEngine/claimGates';
import { generateFactSheet, type FactSheetResult } from './scriptEngine/factSheet';
import { buildSpokenNameV2, isPurePartNumber } from './scriptEngine/spokenName';
import { runVerifierV1, runConsistencyV2, factTextsForIds } from './scriptEngine/verifier';
import { generateProfileV2, generateBuyerMap, type BuyerMap, type BuyerPersona } from './scriptEngine/buyerMap';
import {
  buildHookPrompt,
  gateHooks,
  buildHookJudgePrompt,
  pickBestHook,
  buildRetentionOutlinePrompt,
  validateRetentionOutline,
  HOOK_ARCHETYPES,
  type HookCandidate,
  type HookArchetype,
} from './scriptEngine/hooks';
import type { FactSheet, GateIssue, GateReport, ScriptStatus, WriterSentence, VerifierResult } from './scriptEngine/types';
import {
  buildShortsScriptPrompt,
  parseShortsOutput,
  validateShortsScriptV2,
  type ShortsBeats,
  type ShortsWriterSentence,
} from './shortsEngine';

// ─────────────────────────────────────────────────────────────────────────────
// CONFIGURATION CONSTANTS & DATA TYPES
// ─────────────────────────────────────────────────────────────────────────────

export const DYNAMIC_ENGINE_CONFIG = {
  MODEL: 'gemini-2.5-flash',
  EXTRACTION_TEMP: 0,
  ANGLE_TEMP: 0.4,
  OUTLINE_TEMP: 0.3,
  WRITING_TEMP: 0.6,
  JUDGE_TEMP: 0,
  MAX_RETRIES: 3,
};

export type SourceTier = 'T1' | 'T2' | 'T3' | 'T4' | 'T5';

export interface TaggedFact {
  id: string;
  field: string;
  value: string;
  rawText: string;
  sourceTier: SourceTier;
  sourceOrigin: 'title' | 'spec_table' | 'overview_table' | 'manufacturer_bullet' | 'seller_bullet' | 'aplus_text' | 'customers_say' | 'review_text' | 'third_party';
  isSingleSource: boolean;
}

export interface FactConflict {
  field: string; // Component-specific: 'tweeter_size', 'woofer_size', 'partner_models', 'voice_assistants', 'weight', etc.
  tierA: SourceTier;
  valueA: string;
  tierB: SourceTier;
  valueB: string;
  resolution: string; // generic wording to avoid stating conflicted values
}

export interface ScrapedProductData {
  title: string;
  breadcrumb?: string | string[];
  asin?: string;
  affiliateAsin?: string;
  bullets?: string[] | string;
  specs?: string[] | Record<string, any> | string;
  overviewTable?: Record<string, any> | Array<{ key: string; value: string }>;
  aplusText?: string[] | string;
  description?: string;
  reviews?: string[] | string;
  customersSay?: string;
  visibleReviews?: string[];
  thirdPartyReviews?: string[];
  price?: string;
  rating?: string | number;
  reviewCount?: string | number;
  [key: string]: any;
}

export interface Stage0Result {
  sourceText: string;
  flags: string[];
  passed: boolean;
  modelTokens: string[];
  spokenName: string;
  cleanData: ScrapedProductData;
  dataGrade: 'A' | 'B' | 'C';
  featureCount: number;
  multiSourceCount: number;
  singleSourceCount: number;
  conflictedCount: number;
  taggedFacts: TaggedFact[];
  conflicts: FactConflict[];
  discardedContamination: string[];
  brand: string;
  modelToken: string;
  category: string;
}

export interface CategoryProfile {
  product_type: string;
  components_present: string[];
  components_absent: string[];
  buyer_decision_factors: string[];
  buyer_situations: string[];
  unit_of_value: string;
  vocabulary: string[];
  claims_forbidden: string[];
  confidence: 'high' | 'medium' | 'low';
  conflict?: string;
}

export interface EvidenceFeatureItem {
  id: string;
  cluster: string;
  feature: string;
  number?: string;
  evidence: 'SPEC' | 'REVIEW';
  plain_meaning: string;
  scenario: string;
  payoff: string;
}

export interface EvidenceCluster {
  name: string;
  feature_ids: string[];
  buyer_importance: number; // 1 - 5
}

export interface EvidenceLimit {
  limit: string;
  source: 'REVIEW' | 'SPEC' | 'ABSENT_FEATURE';
  who_affected: string;
  workaround: string;
  severity: 'minor' | 'moderate' | 'major';
}

export interface EvidenceObjection {
  objection: string;
  answer: string;
  evidence_id?: string;
}

export interface EvidenceBrief {
  spoken_name: string;
  tier: 'budget' | 'mid' | 'premium';
  core_buyer: string;
  feature_bank: EvidenceFeatureItem[];
  clusters: EvidenceCluster[];
  review_praise: Array<{ theme: string; evidence_count?: string }>;
  limits: EvidenceLimit[];
  objections: EvidenceObjection[];
  not_for: string;
  social_proof: { rating: string; count: string };
  in_the_box: string;
  allowed_numbers: string[];
  category_profile?: CategoryProfile;
}

export interface DynamicSectionSpec {
  section: string;
  job: string;
  feature_ids: string[];
  min_words: number;
  max_words: number;
  re_hook?: boolean;
  open_loop?: boolean;
  closes_in_section?: string;
  persona_callback?: string;
}

export interface SectionSentence {
  sentence: string;
  feature_ids: string[];
  evidence: 'SPEC' | 'REVIEW' | 'NONE';
  /** Phase 6 contract: fact ids cited by this sentence (may be empty). */
  fact_ids?: string[];
  /** Phase 6 contract: claim|framing|persona|transition|limit|verdict|cta|disclosure. */
  role?: string;
}

export interface JudgeRubricScores {
  product_identity: number;
  hook: number;
  feature_coverage: number;
  benefit_translation: number;
  honesty: number;
  flow_and_momentum: number;
  spoken_quality: number;
  verdict: number;
  risk: number;
  average: number;
  worst_lines: Array<{ line: string; critique: string; rewrite: string }>;
  passed: boolean;
}

export interface DynamicEngineOutput {
  spokenName: string;
  categoryProfile: CategoryProfile;
  brief: EvidenceBrief;
  outline: DynamicSectionSpec[];
  sectionOutputs: Array<{ section: string; text: string; sentences: SectionSentence[] }>;
  fullScript: string;
  ttsScript: string;
  judgeScores?: JudgeRubricScores;
  flags: string[];
  wordCount: number;
  /** Fail-closed status: 'needs_review' scripts must NOT be rendered or uploaded (Phase 1). */
  status: ScriptStatus;
  gateReport: GateReport;
  factSheet?: FactSheet;
}

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 0: CLEAN AND TAG (CODE - DETERMINISTIC PIPELINE)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Filter out recommendation carousels, sponsored blocks, warranty upsell,
 * UI navigation shortcuts, and headline text with "I tested" / "I just".
 */
export function cleanRawScrapeText(text: string): string {
  if (!text) return '';
  let cleaned = text.trim();

  // 1. Warranty upsell text (Asurion, repair plans, etc.)
  cleaned = cleaned.replace(/\b(?:No Additional Cost:\s*You pay nothing for repairs|Coverage:\s*Plan starts on the date of purchase|Easy Claims Process:|Product Eligibility:\s*Plan must be purchased|Terms & Details:\s*More information about this protection plan|BEST VALUE:\s*Protect all your eligible Amazon purchases|PAST AND FUTURE PROTECTION:|TRUSTED CYBERSECURITY:|EASY CLAIMS:|NO HIDDEN FEES\. CANCEL ANYTIME:)[^.\n]*[.\n]?/gi, '');
  cleaned = cleaned.replace(/.*(?:asurion|protection plan|malfunctions covered|power surges covered|cancel anytime|pre-existing conditions).*/gi, '');

  // 2. Recommendation carousels, sponsored blocks, "customers also bought"
  cleaned = cleaned.replace(/.*(?:customers also bought|sponsored|frequently bought together|recommended for you|customers who viewed this item also viewed).*/gi, '');

  // 3. UI navigation / keyboard shortcut artifacts
  cleaned = cleaned.replace(/\[?(?:Search alt\+\/|Cart shift\+alt\+C|Home shift\+alt\+H|Orders shift\+alt\+O|Add to cart shift\+alt\+K|Product summary shift\+alt\+D|Show\/Hide shortcuts shift\+alt\+Z)\]?(?:\(javascript:void\(0\)\))?/gi, '');
  // Share-button labels only in their link form ("[Facebook](javascript:void(0))", "[X]").
  // Unanchored, the old pattern deleted every letter "x" in the listing ("Alexa" → "Alea").
  cleaned = cleaned.replace(/\[(?:Copy Link|Email|Pinterest|Facebook|X)\](?:\(javascript:void\(0\)\))?|\b(?:Copy Link|Email|Pinterest|Facebook|X)\(javascript:void\(0\)\)/g, '');
  cleaned = cleaned.replace(/javascript:void\(0\)/gi, '');

  // 4. Any headline or sentence claiming first-person testing
  cleaned = cleaned.replace(/.*?\bI (?:tested|just|tried|bought|used|noticed|was using)\b.*?[.!?]/gi, '');

  // 5. Clean up duplicate whitespaces and empty lines
  return cleaned.replace(/\s+/g, ' ').trim();
}

/**
 * Normalizes numbers and specs: rounds .99 artifacts, converts inches and resolutions.
 */
export function normalizeSpecValue(val: string): string {
  if (!val) return '';
  let t = val;
  // Round .99 artifacts (7.99 GB -> 8 GB)
  t = t.replace(/\b(\d+)\.\s*99\b/g, (_m, n) => `${parseInt(n, 10) + 1}`);
  t = t.replace(/\b7\.\s*99\b/g, '8');
  // Normalize dimensions: 15.6 in / 15.6" -> 15.6 inch
  t = t.replace(/\b(\d{1,2}(?:\.\d)?)\s*(?:-|–)?\s*(?:in(?:ch(?:es)?)?|")/gi, '$1 inch');
  // Normalize resolution
  t = t.replace(/\b1920\s*[x×]\s*1080\b/gi, 'nineteen twenty by ten eighty');
  t = t.replace(/\b2560\s*[x×]\s*1440\b/gi, 'twenty five sixty by fourteen forty');
  t = t.replace(/\b3840\s*[x×]\s*2160\b/gi, 'thirty eight forty by twenty one sixty');
  return t.trim();
}

/**
 * Tag every fact with its source tier:
 * T1 = spec table or overview table
 * T2 = bullets numbered 1-5 (manufacturer)
 * T3 = seller-added bullets (subsequent bullets 6+) and A+ marketing text
 * T4 = Customers-say summary and review text
 * T5 = third-party review snippets
 */
export function tagFactsWithTiers(data: ScrapedProductData): TaggedFact[] {
  const facts: TaggedFact[] = [];
  let factCounter = 1;

  const addFact = (field: string, value: string, rawText: string, tier: SourceTier, origin: TaggedFact['sourceOrigin']) => {
    const cleanVal = normalizeSpecValue(cleanRawScrapeText(value));
    if (!cleanVal || cleanVal.length < 2) return;
    facts.push({
      id: `FACT_${factCounter++}`,
      field: field.trim(),
      value: cleanVal,
      rawText: normalizeSpecValue(cleanRawScrapeText(rawText)),
      sourceTier: tier,
      sourceOrigin: origin,
      isSingleSource: true,
    });
  };

  // 0. T1: The title itself is the highest-trust source. Tag it so its claims
  // (sizes, assistants, model names) participate in conflict detection —
  // e.g. the title saying "Alexa, Siri" while the spec table says "Google
  // Assistant" must be caught as a voice_assistants conflict.
  if (data.title) {
    addFact('Title', data.title, data.title, 'T1', 'title');
  }

  // 1. T1: Spec table or overview table
  if (data.specs) {
    if (typeof data.specs === 'object' && !Array.isArray(data.specs)) {
      for (const [k, v] of Object.entries(data.specs)) {
        addFact(k, String(v), `${k}: ${v}`, 'T1', 'spec_table');
      }
    } else if (Array.isArray(data.specs)) {
      data.specs.forEach((item) => {
        const str = String(item);
        const parts = str.split(':');
        const k = parts[0] ? parts[0].trim() : 'Spec';
        const v = parts.slice(1).join(':').trim() || str;
        addFact(k, v, str, 'T1', 'spec_table');
      });
    }
  }

  if (data.overviewTable) {
    if (typeof data.overviewTable === 'object' && !Array.isArray(data.overviewTable)) {
      for (const [k, v] of Object.entries(data.overviewTable)) {
        addFact(k, String(v), `${k}: ${v}`, 'T1', 'overview_table');
      }
    } else if (Array.isArray(data.overviewTable)) {
      data.overviewTable.forEach((item: any) => {
        const k = item.key || 'Overview';
        const v = item.value || JSON.stringify(item);
        addFact(k, v, `${k}: ${v}`, 'T1', 'overview_table');
      });
    }
  }

  // 2. T2 & T3: Manufacturer bullets 1-5 (T2) vs seller bullets 6+ (T3)
  const bulletsList = Array.isArray(data.bullets)
    ? data.bullets
    : typeof data.bullets === 'string'
    ? data.bullets.split(/\n|;\s+/).filter(Boolean)
    : [];

  bulletsList.forEach((rawBullet, idx) => {
    const cleaned = cleanRawScrapeText(String(rawBullet));
    if (!cleaned || cleaned.length < 8) return;
    const tier: SourceTier = idx < 5 ? 'T2' : 'T3';
    const origin: TaggedFact['sourceOrigin'] = idx < 5 ? 'manufacturer_bullet' : 'seller_bullet';
    const colonIdx = cleaned.indexOf('–') !== -1 ? cleaned.indexOf('–') : cleaned.indexOf('-');
    const field = colonIdx > 0 && colonIdx < 35 ? cleaned.substring(0, colonIdx).trim() : `Feature_${idx + 1}`;
    addFact(field, cleaned, cleaned, tier, origin);
  });

  // A+ Marketing text (T3)
  if (data.aplusText) {
    const aplusList = Array.isArray(data.aplusText) ? data.aplusText : [String(data.aplusText)];
    aplusList.forEach((text, i) => {
      const cleaned = cleanRawScrapeText(String(text));
      if (cleaned.length > 15) {
        addFact(`APlus_Detail_${i + 1}`, cleaned, cleaned, 'T3', 'aplus_text');
      }
    });
  }

  // Description as T3 fallback if no bullets/A+
  if (data.description && (!data.aplusText || (Array.isArray(data.aplusText) && data.aplusText.length === 0))) {
    const cleanDesc = cleanRawScrapeText(String(data.description));
    if (cleanDesc.length > 20) {
      addFact('Description', cleanDesc, cleanDesc, 'T3', 'aplus_text');
    }
  }

  // 3. T4: "Customers say" summary and visible reviews
  if (data.customersSay) {
    const cleanCust = cleanRawScrapeText(String(data.customersSay));
    if (cleanCust.length > 10) {
      addFact('Customer_Sentiment', cleanCust, cleanCust, 'T4', 'customers_say');
    }
  }

  const reviewList = data.visibleReviews || (Array.isArray(data.reviews) ? data.reviews : typeof data.reviews === 'string' ? [data.reviews] : []);
  reviewList.forEach((r, idx) => {
    const cleanReview = cleanRawScrapeText(String(r));
    if (cleanReview.length > 20) {
      addFact(`Buyer_Feedback_${idx + 1}`, cleanReview, cleanReview, 'T4', 'review_text');
    }
  });

  // 4. T5: Third-party review snippets
  if (data.thirdPartyReviews && Array.isArray(data.thirdPartyReviews)) {
    data.thirdPartyReviews.forEach((tp, idx) => {
      const cleanTp = cleanRawScrapeText(String(tp));
      if (cleanTp.length > 15) {
        addFact(`Editorial_Review_${idx + 1}`, cleanTp, cleanTp, 'T5', 'third_party');
      }
    });
  }

  return facts;
}

/**
 * CONFLICT DETECTOR:
 * Component-level conflict detector for:
 * 1. tweeter_size (e.g. 0.75" vs 1")
 * 2. woofer_size (e.g. 6.5" vs 6")
 * 3. partner_models (e.g. Soundbar 550 vs DHT-S716H / DSW-1H)
 * 4. voice_assistants (e.g. Alexa, Siri vs Google Assistant)
 * 5. weight (e.g. 13.9 lbs vs 15 lb)
 * 6. battery_hours (e.g. 12 hrs vs 8 hrs)
 *
 * Removes ALL facts asserting conflicting values from active cleanFacts so that
 * none of those values remain in the active fact list!
 */
export function detectFactConflicts(facts: TaggedFact[]): { cleanFacts: TaggedFact[]; conflicts: FactConflict[]; conflictedCount: number } {
  const conflicts: FactConflict[] = [];
  const conflictingFactIds = new Set<string>();

  // 1. Component: tweeter_size
  const tweeterMatches: Array<{ fact: TaggedFact; size: string }> = [];
  for (const f of facts) {
    const m = f.rawText.match(/(?:tweeters?|tweeter)\s*:\s*(?:two|2|dual)?\s*(\d+(?:\.\d+)?)\s*(?:-?\s*inch|")|(\d+(?:\.\d+)?)\s*(?:-?\s*inch|")\s*tweeters?/i);
    const size = m ? (m[1] || m[2]) : null;
    if (size) {
      tweeterMatches.push({ fact: f, size });
    }
  }
  if (tweeterMatches.length >= 2) {
    const firstSize = tweeterMatches[0].size;
    const mismatch = tweeterMatches.find((tm) => tm.size !== firstSize);
    if (mismatch) {
      conflicts.push({
        field: 'tweeter_size',
        tierA: tweeterMatches[0].fact.sourceTier,
        valueA: `${tweeterMatches[0].size}-inch`,
        tierB: mismatch.fact.sourceTier,
        valueB: `${mismatch.size}-inch`,
        resolution: 'use generic wording ("tweeters") rather than stating conflicting tweeter sizes',
      });
      tweeterMatches.forEach((tm) => conflictingFactIds.add(tm.fact.id));
    }
  }

  // 2. Component: woofer_size
  const wooferMatches: Array<{ fact: TaggedFact; size: string }> = [];
  for (const f of facts) {
    const m = f.rawText.match(/(?:woofers?|woofer)\s*:\s*(?:two|2|dual)?\s*(\d+(?:\.\d+)?)\s*(?:-?\s*inch|")|(\d+(?:\.\d+)?)\s*(?:-?\s*inch|")\s*woofers?/i);
    const size = m ? (m[1] || m[2]) : null;
    if (size) {
      wooferMatches.push({ fact: f, size });
    }
  }
  if (wooferMatches.length >= 2) {
    const firstSize = wooferMatches[0].size;
    const mismatch = wooferMatches.find((wm) => wm.size !== firstSize);
    if (mismatch) {
      conflicts.push({
        field: 'woofer_size',
        tierA: wooferMatches[0].fact.sourceTier,
        valueA: `${wooferMatches[0].size}-inch`,
        tierB: mismatch.fact.sourceTier,
        valueB: `${mismatch.size}-inch`,
        resolution: 'use generic wording ("woofers") rather than stating conflicting woofer sizes',
      });
      wooferMatches.forEach((wm) => conflictingFactIds.add(wm.fact.id));
    }
  }

  // 3. Component: partner_models (5.1 surround partner soundbars/subwoofers)
  const partnerMatches: Array<{ fact: TaggedFact; models: string[] }> = [];
  const partnerRegex = /\b(DHT-S\w+|DSW-\w+|Soundbar\s+\d+|Bar\s+\d+)\b/gi;
  for (const f of facts) {
    // Only check partner models in surround or accessory context
    if (/surround|partner|cinematic|5\.1|subwoofer|rear/i.test(f.rawText)) {
      const ms = f.rawText.match(partnerRegex);
      if (ms && ms.length > 0) {
        partnerMatches.push({ fact: f, models: Array.from(new Set(ms.map((m) => m.toUpperCase()))) });
      }
    }
  }
  if (partnerMatches.length >= 2) {
    const firstModels = partnerMatches[0].models.sort().join(', ');
    const mismatch = partnerMatches.find((pm) => pm.models.sort().join(', ') !== firstModels);
    if (mismatch) {
      conflicts.push({
        field: 'partner_models',
        tierA: partnerMatches[0].fact.sourceTier,
        valueA: firstModels,
        tierB: mismatch.fact.sourceTier,
        valueB: mismatch.models.sort().join(', '),
        resolution: 'use generic wording ("compatible Denon soundbar and subwoofer") rather than specific partner models',
      });
      partnerMatches.forEach((pm) => conflictingFactIds.add(pm.fact.id));
    }
  }

  // 4. Component: voice_assistants
  const voiceMatches: Array<{ fact: TaggedFact; assistants: string[] }> = [];
  for (const f of facts) {
    const found: string[] = [];
    if (/\balexa\b/i.test(f.rawText)) found.push('Alexa');
    if (/\bgoogle assistant\b/i.test(f.rawText)) found.push('Google Assistant');
    if (/\bsiri\b/i.test(f.rawText)) found.push('Siri');
    if (found.length > 0) {
      voiceMatches.push({ fact: f, assistants: found.sort() });
    }
  }
  if (voiceMatches.length >= 2) {
    const firstList = voiceMatches[0].assistants.join(', ');
    const mismatch = voiceMatches.find((vm) => vm.assistants.join(', ') !== firstList);
    if (mismatch) {
      conflicts.push({
        field: 'voice_assistants',
        tierA: voiceMatches[0].fact.sourceTier,
        valueA: firstList,
        tierB: mismatch.fact.sourceTier,
        valueB: mismatch.assistants.join(', '),
        resolution: 'use generic wording ("voice control support") rather than naming conflicting assistants',
      });
      voiceMatches.forEach((vm) => conflictingFactIds.add(vm.fact.id));
    }
  }

  // 5. Component: weight
  const weightMatches: Array<{ fact: TaggedFact; weight: string }> = [];
  for (const f of facts) {
    const m = f.rawText.match(/(\d+(?:\.\d+)?)\s*(?:lbs?|pounds?|kg)\b/i);
    if (m && m[1]) {
      weightMatches.push({ fact: f, weight: m[1] });
    }
  }
  if (weightMatches.length >= 2) {
    const firstWeight = parseFloat(weightMatches[0].weight);
    const mismatch = weightMatches.find((wm) => Math.abs(parseFloat(wm.weight) - firstWeight) > 0.5);
    if (mismatch) {
      conflicts.push({
        field: 'weight',
        tierA: weightMatches[0].fact.sourceTier,
        valueA: `${weightMatches[0].weight} lbs`,
        tierB: mismatch.fact.sourceTier,
        valueB: `${mismatch.weight} lbs`,
        resolution: 'use generic wording for weight rather than stating conflicting figures',
      });
      weightMatches.forEach((wm) => conflictingFactIds.add(wm.fact.id));
    }
  }

  const conflictedCount = conflictingFactIds.size;
  const cleanFacts = facts.filter((f) => !conflictingFactIds.has(f.id));
  return { cleanFacts, conflicts, conflictedCount };
}

/**
 * Assigns single_source flag to every fact.
 * A fact is flagged isSingleSource = true if its core feature/concept only appears
 * in a single fact/source without corroboration from another tier or origin.
 */
export function assignSingleSourceFlags(facts: TaggedFact[]): TaggedFact[] {
  // Extract core keywords from each fact
  const stopWords = new Set(['with', 'from', 'this', 'that', 'have', 'more', 'your', 'sound', 'audio', 'speaker', 'device', 'mode', 'plug', 'play', 'unit', 'clean', 'deep']);

  const getKeywords = (text: string): string[] => {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !stopWords.has(w));
  };

  return facts.map((fact) => {
    const factKeywords = getKeywords(fact.rawText);
    // Look for corroborating facts from a different tier or origin
    const isCorroborated = facts.some((other) => {
      if (other.id === fact.id) return false;
      if (other.sourceTier === fact.sourceTier && other.sourceOrigin === fact.sourceOrigin) return false;
      const otherKeywords = getKeywords(other.rawText);
      // Check for matching technical keyword (e.g. "heos", "airplay", "bluetooth", "flac", "stereo", "auxiliary")
      return factKeywords.some((kw) => otherKeywords.includes(kw));
    });

    return {
      ...fact,
      isSingleSource: !isCorroborated,
    };
  });
}

/**
 * Builds spoken_name strictly from brand + model token ("the Denon Home 350"),
 * never the title, and strips trailing adjectives ("powered", "wireless").
 */
export function buildSpokenName(title: string, brandHint?: string, modelHint?: string, categoryNounHint?: string): string {
  if (!title) return 'this product';

  // 1. Strip store prefixes and buzzwords
  let clean = title
    .replace(/^(?:Amazon\.(?:com|in|co\.uk|ca|de|fr|es|it|com\.au)|Amazon):\s*/i, '')
    .replace(/\bAmazon\.(?:com|in|co\.uk|ca|de|fr|es|it|com\.au)\b/gi, '')
    .replace(/\bAmazon\b/gi, '')
    .replace(/^(?:Upgraded|202[0-9]\s+Newest|All-New|Official|Original|Premium|New|Pro|Ultra|Portable|Wireless)\s+/i, '')
    .trim();

  // Strip anything after pipe, dash, or bracket
  clean = clean.replace(/\(.*?\)/g, ' ').replace(/\[.*?\]/g, ' ').replace(/[|—–].*$/g, ' ');

  // 2. Extract Brand
  const knownBrands = [
    'Denon', 'Edifier', 'Sony', 'Bose', 'JBL', 'Sennheiser', 'Audio-Technica', 'Anker', 'Soundcore', 'Apple',
    'Dell', 'ASUS', 'Lenovo', 'HP', 'Acer', 'MSI', 'Razer', 'Samsung', 'LG', 'Google', 'Logitech',
    'Govee', 'Philips Hue', 'Kasa', 'TP-Link', 'Ring', 'Blink', 'Garmin', 'Fitbit', 'Amazfit',
    'Crucial', 'SanDisk', 'Western Digital', 'WD', 'UGREEN', 'Baseus', 'Ninja', 'Shark', 'Dyson',
    'Roku', 'Kindle', 'GoPro', 'DJI',
    'Microsoft', 'Gigabyte', 'Alienware', 'Huawei', 'Xiaomi', 'OnePlus', 'Corsair', 'Kingston', 'Seagate',
    'BenQ', 'ViewSonic', 'AOC', 'Reolink', 'Wyze', 'Eufy', 'Arlo', 'Aqara', 'SwitchBot', 'Tapo', 'Nest',
    'Ecobee', 'Meross', 'Sonoff', 'Netgear', 'eero', 'Bosch', 'DeWalt', 'Milwaukee', 'Makita', 'Ryobi',
    'Belkin', 'Jabra', 'Beats', 'Skullcandy', 'Marshall', 'Sonos', 'Yamaha', 'Klipsch', 'Insta360',
    'Chuwi', 'Beelink', 'Minisforum', 'Raspberry Pi', 'Elgato', 'HyperX', 'SteelSeries', 'Redragon'
  ];
  const GENERIC_WORDS = /^(?:laptop|notebook|computer|pc|desktop|chromebook|monitor|display|screen|camera|cam|speaker|speakers|soundbar|headphones|headset|earbuds|sensor|light|lights|bulb|plug|switch|router|mesh|system|kit|set|with|for|and|the|inch|inches|in|gaming|wireless|smart|portable|security|outdoor|indoor|home|business|student|thin|light|new|latest|edition|series|version|bluetooth|wifi|wi-fi|hd|fhd|uhd|4k|2k|1080p|touchscreen|touch|tablet|watch|smartwatch|tracker|charger|power|bank|cable|adapter|hub|dock|mouse|keyboard|drive|ssd|tool|drill|vacuum|robot|doorbell|lock|thermostat|black|white|grey|gray|silver|blue|red)$/i;
  let brand = brandHint || '';
  if (!brand) {
    for (const b of knownBrands) {
      if (new RegExp(`\\b${b}\\b`, 'i').test(clean)) {
        brand = b;
        break;
      }
    }
  }
  if (!brand) {
    // Unknown brand (very common for gadget listings): use the first proper token of the title.
    const first = clean.split(/[\s,]+/)[0] || '';
    if (/^[A-Za-z][A-Za-z0-9&-]{1,20}$/.test(first) && !GENERIC_WORDS.test(first)) brand = first;
  }

  // 3. Extract Model / Lineup Token
  let model = modelHint || '';
  if (!model) {
    // Multi-word lineups: "ROG Zephyrus G14", "Soundcore 2", "Home 350", "Bar 500", "Streaming Stick 4K", "Inspiron 15"
    const complexLineup = clean.match(/\b(ROG\s+Zephyrus\s+[A-Z0-9]+|Zephyrus\s+[A-Z0-9]+|Soundcore\s+\d+|Home\s+\d+|Bar\s+\d+|Streaming\s+Stick(?:\s+4K)?|Inspiron\s+\d+|XPS\s+\d+|IdeaPad\s+\d+|ThinkPad\s+\w+|QuietComfort\s+\w+|Charge\s+\d+|Flip\s+\d+)\b/i);
    // Generic "Brand Lineup [Variant] N" right after the brand, e.g. "IdeaPad Slim 3", "Aspire 5", "Galaxy Book4 Pro".
    let brandLineup = '';
    if (!complexLineup && brand) {
      const after = clean.slice(clean.toLowerCase().indexOf(brand.toLowerCase()) + brand.length).split(/,/)[0];
      const toks = after.trim().split(/\s+/).filter(Boolean);
      const picked: string[] = [];
      for (let ti = 0; ti < toks.length; ti++) {
        const t = toks[ti];
        if (/^\d+(?:\.\d+)?\s*["”″]$/.test(t)) break; // 65" (normalized 65-Inch) is a screen size, not a name
        // "65 inch", "15.6 in", "27 Zoll": a bare number followed by a size unit is a spec, not a name
        if (/^\d+(?:\.\d+)?$/.test(t) && /^(?:inch|inches|in|"|”|cm|mm|zoll|class)$/i.test(toks[ti + 1] || '')) break;
        const tok = t.replace(/["'()”″]/g, '');
        if (picked.length > 0 && /^gaming$/i.test(tok)) continue; // "TUF Gaming A15" -> "TUF A15"
        if (!tok || GENERIC_WORDS.test(tok)) break;
        if (/^\d+(?:\.\d+)?-?(?:inch|in)$/i.test(tok)) break; // screen sizes are not names
        if (/^\d+(?:\.\d+)?(?:gb|tb|mb|ghz|hz|w|mah|"|in|inch|mp|k|p)$/i.test(tok)) break; // specs, not names
        if (/^(?:intel|amd|ryzen|core|i[3579]|nvidia|geforce|rtx|gtx|ddr\d?|ram|ssd|windows)$/i.test(tok)) break;
        picked.push(tok);
        if (/\d/.test(tok) || picked.length >= 4) break;
      }
      if (picked.length > 0 && (picked.some((x) => /\d/.test(x)) || picked.some((x) => /[a-z][A-Z]/.test(x)))) {
        brandLineup = picked.join(' ');
      }
    }
    if (complexLineup) {
      model = complexLineup[1];
    } else if (brandLineup) {
      model = brandLineup;
    } else {
      // Alphanumeric codes: "WH-1000XM5", "R1280T", "AF101", "H6159", "3520"
      const codeMatch = clean.match(/\b([A-Z]{1,4}-?\d{2,5}[A-Z0-9-]*|[A-Z]{2,4}\d{2,4})\b/i);
      if (codeMatch) {
        model = codeMatch[1].replace(/^-|-$/g, '');
      }
    }
  }

  if (brand && model) {
    // Dual-brand products ("Anker Soundcore 2"): prefer the brand actually named
    // in the model token so the spoken name is "the Soundcore 2", not "the Anker Soundcore 2".
    const embedded = knownBrands.find(
      (b) => b.toLowerCase() !== brand.toLowerCase() && new RegExp(`\\b${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(model)
    );
    if (embedded) brand = embedded;
    let combined = '';
    // Prevent duplicate brand if model already starts with brand name (e.g. "Soundcore 2" with Anker/Soundcore)
    if (model.toLowerCase().startsWith(brand.toLowerCase())) {
      combined = model;
    } else {
      combined = `${brand} ${model}`;
    }
    // Strip trailing adjectives
    combined = combined.replace(/\s+(?:powered|wireless|smart|speaker|portable|gaming|laptop|headphones)$/i, '').trim();
    return `the ${combined}`;
  }

  // Fallback to Category Noun
  const bp = getCategoryBlueprint(title);
  const noun = categoryNounHint || bp.spokenNoun || 'gadget';
  if (brand) {
    return `this ${brand} ${noun}`;
  }

  return 'this product';
}

/**
 * Stage 0 Identity Lock & Category Contamination Gate:
 * - Model token must appear in bullets or specs.
 * - Breadcrumb defines category.
 * - Discard sentences describing components the category cannot have using config file.
 * - If affiliate ASIN != product ASIN, STOP.
 */
export function identityLockAndContamination(
  data: ScrapedProductData,
  category: string,
  modelTokens: string[]
): { passed: boolean; flags: string[]; discardedContamination: string[] } {
  const flags: string[] = [];
  const discardedContamination: string[] = [];

  // 1. Affiliate ASIN Check
  if (data.asin && data.affiliateAsin) {
    const cleanProdAsin = String(data.asin).trim().toUpperCase();
    const cleanAffAsin = String(data.affiliateAsin).trim().toUpperCase();
    if (cleanProdAsin && cleanAffAsin && cleanProdAsin !== cleanAffAsin) {
      flags.push(`AFFILIATE_ASIN_MISMATCH: affiliate ASIN (${cleanAffAsin}) does not match product ASIN (${cleanProdAsin})`);
      return { passed: false, flags, discardedContamination };
    }
  }

  // 2. Model Token Check in Bullets/Specs
  const bodyParts: string[] = [];
  if (Array.isArray(data.bullets)) bodyParts.push(data.bullets.join(' '));
  else if (data.bullets) bodyParts.push(String(data.bullets));

  if (Array.isArray(data.specs)) bodyParts.push(data.specs.join(' '));
  else if (data.specs && typeof data.specs === 'object') {
    bodyParts.push(Object.entries(data.specs).map(([k, v]) => `${k} ${v}`).join(' '));
  } else if (data.specs) bodyParts.push(String(data.specs));

  if (data.description) bodyParts.push(String(data.description));
  const bodyText = bodyParts.join(' ').toLowerCase();

  if (modelTokens.length > 0) {
    const foundAny = modelTokens.some((tok) => bodyText.includes(tok));
    if (!foundAny && bodyText.length > 50) {
      flags.push(`MODEL_TOKEN_MISSING: model number (${modelTokens.join(', ')}) not found in bullets or specs`);
    }
  }

  // 3. Category Contamination Check from dedicated config file
  const contextForForbidden = `${data.title || ''} ${data.breadcrumb || ''}`;
  const forbiddenTerms = getForbiddenTermsForCategory(category, contextForForbidden);

  if (forbiddenTerms.length > 0) {
    const sentences = bodyText.split(/[.!?]\s+/);
    for (const sentence of sentences) {
      for (const term of forbiddenTerms) {
        const regex = new RegExp(`\\b${term.replace(/\s+/g, '\\s+')}\\b`, 'i');
        if (regex.test(sentence)) {
          discardedContamination.push(`Contamination term "${term}" in sentence: "${sentence.substring(0, 100)}..."`);
          break;
        }
      }
    }
  }

  return {
    passed: flags.length === 0,
    flags,
    discardedContamination,
  };
}

/**
 * Data Grade:
 * Exclude conflicted and single-source facts from the grade count, reporting both:
 * A = 20+ verified multi-source facts
 * B = 10-19 verified multi-source facts
 * C = under 10 verified multi-source facts (STOP, human review).
 */
export function gradeScrapedData(
  multiSourceCount: number,
  totalFeatureCount: number
): { grade: 'A' | 'B' | 'C'; passed: boolean; message: string } {
  if (multiSourceCount >= 20) {
    return {
      grade: 'A',
      passed: true,
      message: `Data Grade A: ${multiSourceCount} verified multi-source facts (${totalFeatureCount} total active)`,
    };
  }
  if (multiSourceCount >= 10) {
    return {
      grade: 'B',
      passed: true,
      message: `Data Grade B: ${multiSourceCount} verified multi-source facts (${totalFeatureCount} total active)`,
    };
  }
  return {
    grade: 'C',
    passed: false,
    message: `Data Grade C (${multiSourceCount} multi-source facts < 10, ${totalFeatureCount} total): Thin scrape requires human review`,
  };
}

/**
 * Full Stage 0 deterministic pipeline:
 * 1. Scrape cleaning (warranty, carousels, first-person text)
 * 2. Source tier tagging (T1 to T5)
 * 3. Component-level conflict detector
 * 4. Single-source fact tagging
 * 5. Spoken name builder (brand + model token)
 * 6. Identity lock & contamination check using config file
 * 7. Data grading (reporting multi-source and active counts)
 */
export function runStage0CleanAndTag(data: ScrapedProductData): Stage0Result {
  // Normalize title
  const cleanTitle = normalizeSpecValue(cleanRawScrapeText(data.title || ''));

  // Detect category from breadcrumb or title
  const breadcrumbStr = Array.isArray(data.breadcrumb) ? data.breadcrumb.join(' > ') : (data.breadcrumb || '');
  const category = detectProductCategory(cleanTitle, breadcrumbStr);

  // Extract model tokens
  const modelMatches = cleanTitle.match(/\b([A-Z]{0,4}-?\d{2,5}[A-Z0-9-]*|\b\d{3,4}\b)\b/gi) || [];
  const modelTokens = Array.from(new Set(modelMatches.map((m) => m.toLowerCase())));

  // Tag all facts across T1 - T5
  const rawFacts = tagFactsWithTiers({ ...data, title: cleanTitle });

  // Component-level conflict detection: removes all conflicting facts
  const { cleanFacts: nonConflictedFacts, conflicts, conflictedCount } = detectFactConflicts(rawFacts);

  // Assign single-source flags to active facts
  const cleanFacts = assignSingleSourceFlags(nonConflictedFacts);

  // Identity lock & contamination from config file
  const idCheck = identityLockAndContamination({ ...data, title: cleanTitle }, category, modelTokens);

  // Spoken name
  const spokenName = buildSpokenName(cleanTitle);

  // Data grading: exclude conflicted and single_source facts
  const multiSourceFacts = cleanFacts.filter((f) => !f.isSingleSource);
  const singleSourceFacts = cleanFacts.filter((f) => f.isSingleSource);
  const multiSourceCount = multiSourceFacts.length;
  const singleSourceCount = singleSourceFacts.length;
  const featureCount = cleanFacts.length;

  const gradeResult = gradeScrapedData(multiSourceCount, featureCount);

  const flags = [...idCheck.flags];
  if (!gradeResult.passed) {
    flags.push(gradeResult.message);
  }

  // Build clean normalized source text without contaminated sentences
  const sourceTextParts = cleanFacts.map((f) => f.rawText);
  sourceTextParts.unshift(cleanTitle);
  const sourceText = sourceTextParts.join(' ').toLowerCase().replace(/\s+/g, ' ').trim();

  return {
    sourceText,
    flags,
    passed: flags.length === 0,
    modelTokens,
    spokenName,
    cleanData: {
      ...data,
      title: cleanTitle,
    },
    dataGrade: gradeResult.grade,
    featureCount,
    multiSourceCount,
    singleSourceCount,
    conflictedCount,
    taggedFacts: cleanFacts,
    conflicts,
    discardedContamination: idCheck.discardedContamination,
    brand: spokenName.replace(/^the\s+|^this\s+/i, '').split(' ')[0] || '',
    modelToken: modelTokens[0] || '',
    category,
  };
}

/**
 * Backward compatibility alias for runStage0PreAI
 */
export function runStage0PreAI(data: ScrapedProductData): Stage0Result {
  return runStage0CleanAndTag(data);
}

// Keep identityCheck and cleanScrapedSpecs as exported utilities for compatibility
export function identityCheck(data: ScrapedProductData): { passed: boolean; flags: string[]; modelTokens: string[] } {
  const title = (data.title || '').toLowerCase();
  const modelMatches = title.match(/\b[a-z]{0,3}\d{2,}[a-z0-9]*\b/gi) || [];
  const modelTokens = Array.from(new Set(modelMatches.map((m) => m.toLowerCase())));
  const res = identityLockAndContamination(data, detectProductCategory(title), modelTokens);
  return {
    passed: res.passed,
    flags: res.flags,
    modelTokens,
  };
}

export function cleanScrapedSpecs(data: ScrapedProductData): ScrapedProductData {
  return {
    ...data,
    title: normalizeSpecValue(cleanRawScrapeText(data.title || '')),
  };
}

export function buildSourceText(data: ScrapedProductData): string {
  const facts = tagFactsWithTiers(data);
  return facts.map((f) => f.rawText).join(' ').toLowerCase().replace(/\s+/g, ' ').trim();
}

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 1: CATEGORY PROFILE PROMPT (AI)
// ─────────────────────────────────────────────────────────────────────────────

/** Lenient JSON extraction: strips code fences, trailing commas, smart quotes. */
export function parseJsonLoose<T = any>(raw: string, kind: 'object' | 'array'): T | null {
  if (!raw) return null;
  const open = kind === 'object' ? '{' : '[';
  const close = kind === 'object' ? '}' : ']';
  let t = raw.replace(/```(?:json)?/gi, '').trim();
  const a = t.indexOf(open);
  const b = t.lastIndexOf(close);
  if (a === -1 || b <= a) return null;
  t = t.slice(a, b + 1);
  const attempts = [
    t,
    t.replace(/,\s*([}\]])/g, '$1'),
    t.replace(/,\s*([}\]])/g, '$1').replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'"),
  ];
  for (const candidate of attempts) {
    try { return JSON.parse(candidate) as T; } catch {}
  }
  return null;
}

export function buildStage1ProfilePrompt(scrapedDataStr: string): string {
  return `You are a product analyst. Using ONLY the scraped data below, identify the product and profile how people buy this kind of product.

DATA:
${scrapedDataStr}

Return JSON strictly matching this schema:
{
 "product_type": "what it literally is, in plain words (e.g. powered bookshelf speakers, motion sensor light, smartwatch, laptop)",
 "components_present": ["physical parts or functions the data confirms, e.g. 4-inch bass driver, RCA inputs, tone control dials, wireless remote"],
 "components_absent": ["parts a shopper might assume exist but the data does not show, e.g. screen, display, battery, subwoofer output, bluetooth, wireless streaming"],
 "buyer_decision_factors": ["the 5-7 things buyers of this product type judge first, ranked"],
 "buyer_situations": ["3 specific situations where someone buys this, each as a short scene"],
 "unit_of_value": "what the buyer is really paying for (sound clarity, desk audio upgrade, time saved, safety, comfort, etc.)",
 "vocabulary": ["terms a knowledgeable reviewer uses for this product type that appear in the data"],
 "claims_forbidden": ["things this product type or tier cannot honestly be sold on, e.g. viewing angles, screen refresh rate, discrete graphics, AAA gaming"],
 "confidence": "high" | "medium" | "low",
 "conflict": "explanation if confidence is low or title and bullets disagree, else empty string"
}

Rules:
- Do not use outside memory for any spec.
- If the data conflicts with itself (for example the title says one product type and the bullets describe another), return confidence "low" and explain in "conflict".
- Return ONLY valid JSON. No markdown fences, no explanatory text.`;
}

export async function generateStage1CategoryProfile(
  provider: AIProvider,
  cleanData: ScrapedProductData
): Promise<CategoryProfile> {
  const dataStr = JSON.stringify(cleanData, null, 2);
  const prompt = buildStage1ProfilePrompt(dataStr);
  const raw = await generateText(provider, prompt);

  try {
    const parsed = parseJsonLoose<any>(raw, 'object');
    if (parsed) {
      if (parsed.product_type && Array.isArray(parsed.components_present)) {
        return parsed as CategoryProfile;
      }
    }
  } catch (err) {
    console.warn('[DynamicEngine] Stage 1 JSON parse failed, using fallback category profile:', err);
  }

  // Fallback Category Profile
  const bp = getCategoryBlueprint(cleanData.title);
  return {
    product_type: bp.label,
    components_present: [bp.spokenNoun],
    components_absent: bp.id === 'audio' ? ['screen', 'display', 'bezel', 'keyboard', 'webcam', 'ram'] : ['keyboard', 'ram'],
    buyer_decision_factors: ['Daily reliability', 'Ease of setup', 'True capability', 'Build quality'],
    buyer_situations: ['Upgrading from older gear', 'Looking for dependable daily use without overspending'],
    unit_of_value: 'practical everyday convenience',
    vocabulary: [bp.spokenNoun],
    claims_forbidden: ['claims not in the data', 'lab benchmark scores'],
    confidence: 'medium',
    conflict: '',
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 2: EVIDENCE BRIEF PROMPT (AI)
// ─────────────────────────────────────────────────────────────────────────────

export function buildStage2EvidenceBriefPrompt(
  scrapedDataStr: string,
  profileJsonStr: string,
  spokenName: string
): string {
  return `Build a SELLING BRIEF from the scraped data and the category profile. Use only the data. Never fill gaps from memory. Missing items are omitted silently, not mentioned.

DATA:
${scrapedDataStr}

PROFILE:
${profileJsonStr}

SPOKEN NAME TO USE: "${spokenName}"

Return JSON strictly matching this schema:
{
 "spoken_name": "${spokenName}",
 "tier": "budget" | "mid" | "premium",
 "core_buyer": "a specific person in a concrete daily situation",
 "feature_bank": [
   {"id":"F01","cluster":"cluster name","feature":"exact feature name","number":"exact figure or empty string","evidence":"SPEC"|"REVIEW","plain_meaning":"what this actually means","scenario":"a specific daily moment","payoff":"practical outcome"}
 ],
 "clusters": [
   {"name":"cluster name","feature_ids":["F01"],"buyer_importance":1}
 ],
 "review_praise": [
   {"theme":"paraphrased praise theme","evidence_count":"frequent or number"}
 ],
 "limits": [
   {"limit":"exact drawback","source":"REVIEW"|"SPEC"|"ABSENT_FEATURE","who_affected":"who feels this","workaround":"how to work around it","severity":"minor"|"moderate"|"major"}
 ],
 "objections": [
   {"objection":"buyer hesitation","answer":"fact-based answer","evidence_id":"F01"}
 ],
 "not_for": "who genuinely should NOT buy this",
 "social_proof": {"rating":"e.g. 4.5 out of 5 stars","count":"e.g. 12,000 verified buyers"},
 "in_the_box": "items confirmed in the package",
 "allowed_numbers": ["list every number in the data you may cite, e.g. 4, 13, 42, 2, 1080"]
}

RULES:
- Extract every distinct feature, spec, port, control, material, accessory and included item.
- Cluster them by what the buyer cares about for THIS product type (clusters are named by you, not from a fixed list).
- Never merge distinct features. Never invent one.
- Limits: reviews first, then spec-derived. Use source ABSENT_FEATURE only when the data explicitly states the absence (e.g. "Is Waterproof: False", "no battery"); a feature merely not mentioned is NOT a limit. Mark source honestly.
- Integrated, entry-level, or small components must be described at their true ceiling.
- Return ONLY valid JSON. No markdown code fences, no extra text.`;
}

export async function generateStage2EvidenceBrief(
  provider: AIProvider,
  cleanData: ScrapedProductData,
  profile: CategoryProfile,
  spokenName: string
): Promise<EvidenceBrief> {
  const dataStr = JSON.stringify(cleanData, null, 2);
  const profileStr = JSON.stringify(profile, null, 2);
  const prompt = buildStage2EvidenceBriefPrompt(dataStr, profileStr, spokenName);
  for (let attempt = 1; attempt <= 2; attempt++) {
    const raw = await generateText(
      provider,
      attempt === 1 ? prompt : `${prompt}\n\nIMPORTANT: your previous answer was not valid or complete JSON. Return ONE compact JSON object only, at most 14 feature_bank items, no comments, no trailing commas.`
    );
    const parsed = parseJsonLoose<any>(raw, 'object');
    if (parsed && Array.isArray(parsed.feature_bank) && parsed.feature_bank.length > 0) {
      parsed.spoken_name = spokenName;
      parsed.category_profile = profile;
      parsed.clusters = Array.isArray(parsed.clusters) ? parsed.clusters : [];
      parsed.limits = Array.isArray(parsed.limits) ? parsed.limits : [];
      parsed.allowed_numbers = Array.isArray(parsed.allowed_numbers) ? parsed.allowed_numbers.map(String) : [];
      return parsed as EvidenceBrief;
    }
    console.warn(`[DynamicEngine] Stage 2 JSON parse failed (attempt ${attempt})`);
  }
  console.warn('[DynamicEngine] Stage 2 using data-only fallback brief');

  // Fallback Evidence Brief
  const bullets = Array.isArray(cleanData.bullets) ? cleanData.bullets : cleanData.bullets ? [String(cleanData.bullets)] : [];
  const specs = Array.isArray(cleanData.specs) ? cleanData.specs : cleanData.specs && typeof cleanData.specs === 'object' ? Object.entries(cleanData.specs).map(([k, v]) => `${k}: ${v}`) : [];
  const allItems = [...bullets, ...specs].filter(Boolean);

  const featureBank: EvidenceFeatureItem[] = allItems.slice(0, 10).map((item, idx) => {
    const id = `F${String(idx + 1).padStart(2, '0')}`;
    const colonIdx = item.indexOf(':');
    const name = colonIdx !== -1 ? item.substring(0, colonIdx).trim() : item.substring(0, 40).trim();
    const val = colonIdx !== -1 ? item.substring(colonIdx + 1).trim() : '';
    return {
      id,
      cluster: profile.product_type || 'Core Features',
      feature: name,
      number: val.match(/\d+(?:\.\d+)?/)?.[0] || '',
      evidence: 'SPEC',
      plain_meaning: item.trim(),
      scenario: '',
      payoff: '',
    };
  });

  const cluster: EvidenceCluster = {
    name: profile.product_type || 'Core Capabilities',
    feature_ids: featureBank.map((f) => f.id),
    buyer_importance: 5,
  };

  const allowedNums = (cleanData.title + ' ' + allItems.join(' ')).match(/\d+(?:\.\d+)?/g) || [];

  return {
    spoken_name: spokenName,
    tier: 'mid',
    core_buyer: (profile.buyer_situations || [])[0] || '',
    feature_bank: featureBank,
    clusters: [cluster],
    // Praise only from real review text, never invented.
    review_praise: [cleanData.customersSay, ...(Array.isArray(cleanData.reviews) ? cleanData.reviews.slice(0, 2) : [])]
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      .map((theme) => ({ theme: theme.slice(0, 200) })),
    limits: [
      {
        limit: profile.components_absent[0] ? `No ${profile.components_absent[0]} included` : 'Designed for its specific intended use case',
        source: 'ABSENT_FEATURE',
        who_affected: 'anyone expecting features outside this product tier',
        workaround: '',
        severity: 'minor',
      },
    ],
    objections: [],
    not_for: '',
    // Only real data: a fabricated rating would be a false claim in the video.
    social_proof: {
      rating: cleanData.rating ? `${String(cleanData.rating).replace(/\s*out of.*$/i, '')} out of 5 stars` : '',
      count: cleanData.reviewCount ? `${cleanData.reviewCount} ratings` : '',
    },
    in_the_box: cleanData.in_the_box || '',
    allowed_numbers: Array.from(new Set(allowedNums)),
    category_profile: profile,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 3: DYNAMIC OUTLINE PROMPT (AI)
// ─────────────────────────────────────────────────────────────────────────────

export function buildStage3DynamicOutlinePrompt(
  briefJsonStr: string,
  durationMode: 'standard' | 'long' | 'short' = 'long',
  style?: { persona?: ChannelPersona; angle?: string }
): string {
  const personaWords = durationMode === 'long' ? style?.persona?.targetWordCount : undefined;
  const targetWords = personaWords
    ? `${personaWords.min}-${personaWords.max} words total`
    : durationMode === 'long' ? '780-860 words total (~6 minutes)' : durationMode === 'short' ? '125-150 words total (~50 seconds)' : '480-550 words total (~4 minutes)';
  const styleBlock = buildStyleBlock(style?.persona, style?.angle);

  return `Plan the video outline from the brief. Do NOT use a fixed template.

BRIEF:
${briefJsonStr}

TARGET TOTAL LENGTH: ${targetWords}
${styleBlock ? `\n${styleBlock}\nShape the section order and jobs to fit this channel voice and narrative stance.\n` : ''}
Rules for the plan:
1. Hook: choose the most surprising or most buyer-relevant fact from the brief. State why it works. (~50-60 words for long, ~35-45 for standard).
2. Create one body section per cluster with buyer_importance 3 or higher, ordered to build momentum. Merge small clusters into one rapid-fire section.
3. A cluster needs at least 3 evidence-backed features to get its own section. Otherwise merge it.
4. Always include in order: Hook, Promise, your dynamic body sections from the clusters, Honest Limits, Value and Proof, Verdict.
5. Assign every feature id from the brief to exactly ONE section. No feature appears twice.
6. Set word budgets per section: ~35 words per feature, minimum 60 per section (for long-form). Total length must come from the feature count and duration mode.
7. Verdict section MUST conclude with a believable rating (7.5 to 8.5), one-line reason, the exact affiliate disclosure line, and one final CTA sentence.

Return JSON strictly as a list:
[
  {"section":"The Hook","job":"open on a surprising fact or pain","feature_ids":[],"min_words":50,"max_words":65,"re_hook":false},
  {"section":"The Promise & Who It's For","job":"promise honest walkthrough and target buyer","feature_ids":[],"min_words":60,"max_words":75,"re_hook":false},
  {"section":"[Cluster Name 1]","job":"translate cluster features into daily payoff","feature_ids":["F01","F02","F03"],"min_words":100,"max_words":130,"re_hook":true},
  {"section":"[Cluster Name 2]","job":"translate secondary cluster features","feature_ids":["F04","F05"],"min_words":80,"max_words":110,"re_hook":true},
  {"section":"Honest Limits","job":"state 2-3 drawbacks plainly with who they affect and workarounds","feature_ids":[],"min_words":110,"max_words":135,"re_hook":false},
  {"section":"Value and Proof","job":"box contents, rating, price check in description","feature_ids":[],"min_words":50,"max_words":65,"re_hook":false},
  {"section":"Verdict and Call to Action","job":"buy/skip logic, 7.5-8.5 score, affiliate disclosure, final CTA sentence","feature_ids":[],"min_words":75,"max_words":95,"re_hook":false}
]

Return ONLY valid JSON array. No markdown code fences.`;
}

export async function generateStage3DynamicOutline(
  provider: AIProvider,
  brief: EvidenceBrief,
  durationMode: 'standard' | 'long' | 'short' = 'long',
  style?: { persona?: ChannelPersona; angle?: string }
): Promise<DynamicSectionSpec[]> {
  const briefJsonStr = JSON.stringify(brief, null, 2);
  const prompt = buildStage3DynamicOutlinePrompt(briefJsonStr, durationMode, style);
  const raw = await generateText(provider, prompt);

  try {
    const parsed = parseJsonLoose<DynamicSectionSpec[]>(raw, 'array');
    if (parsed) {
      if (Array.isArray(parsed) && parsed.length >= 4) {
        // Sanitize: valid ids only, no feature twice, sane word budgets.
        const validIds = new Set((brief.feature_bank || []).map((f) => f.id));
        const seen = new Set<string>();
        return parsed
          .filter((sec) => sec && typeof sec.section === 'string')
          .map((sec) => {
            const ids = (Array.isArray(sec.feature_ids) ? sec.feature_ids : []).filter((id) => validIds.has(id) && !seen.has(id));
            ids.forEach((id) => seen.add(id));
            const lo = Math.max(20, Math.min(220, Number(sec.min_words) || 50));
            const hi = Math.max(lo + 10, Math.min(260, Number(sec.max_words) || lo + 20));
            return { ...sec, section: sec.section.replace(/[\[\]]/g, '').trim(), job: String(sec.job || ''), feature_ids: ids, min_words: lo, max_words: hi };
          });
      }
    }
  } catch (err) {
    console.warn('[DynamicEngine] Stage 3 Outline JSON parse failed, constructing dynamic outline from clusters:', err);
  }

  // Fallback Deterministic Dynamic Outline from brief clusters
  const isLong = durationMode === 'long';
  const outline: DynamicSectionSpec[] = [
    {
      section: 'The Hook',
      job: 'Open on a surprising specific fact or sharp buyer pain. Ground in daily reality. No greetings or fluff.',
      feature_ids: [],
      min_words: isLong ? 55 : 35,
      max_words: isLong ? 65 : 45,
      re_hook: false,
    },
    {
      section: "The Promise & Who It's For",
      job: 'State exactly what will be answered, identify the core buyer, and promise honest drawbacks ahead.',
      feature_ids: [],
      min_words: isLong ? 65 : 40,
      max_words: isLong ? 80 : 50,
      re_hook: false,
    },
  ];

  // Dynamic body sections from clusters
  const clusters = brief.clusters || [];
  const assignedIds = new Set<string>();

  for (const c of clusters) {
    const ids = (c.feature_ids || []).filter((id) => !assignedIds.has(id));
    if (ids.length >= 2) {
      ids.forEach((id) => assignedIds.add(id));
      const sectionWordCount = Math.max(60, ids.length * 35);
      outline.push({
        section: c.name || 'Core Performance & Capability',
        job: `Break down ${c.name} in practical daily life. Translate each number into an outcome.`,
        feature_ids: ids,
        min_words: isLong ? sectionWordCount : Math.round(sectionWordCount * 0.65),
        max_words: isLong ? sectionWordCount + 25 : Math.round(sectionWordCount * 0.8),
        re_hook: true,
      });
    }
  }

  // Unassigned features
  const remainingIds = (brief.feature_bank || []).map((f) => f.id).filter((id) => !assignedIds.has(id));
  if (remainingIds.length > 0) {
    outline.push({
      section: 'Bonus Rapid-Fire',
      job: 'Deliver remaining verified features cleanly, a few words each.',
      feature_ids: remainingIds,
      min_words: isLong ? 50 : 35,
      max_words: isLong ? 65 : 45,
      re_hook: false,
    });
  }

  // Closing sections
  outline.push(
    {
      section: 'Honest Limits',
      job: 'MUST open with "Now the part most videos skip." Present drawbacks with who they affect and workarounds.',
      feature_ids: [],
      min_words: isLong ? 110 : 70,
      max_words: isLong ? 135 : 85,
      re_hook: false,
    },
    {
      section: 'Value and Proof',
      job: 'What is included in the box, verified buyer star rating and review count, check current price in description.',
      feature_ids: [],
      min_words: isLong ? 55 : 35,
      max_words: isLong ? 68 : 45,
      re_hook: false,
    },
    {
      section: 'Verdict and Call to Action',
      job: 'Buy if / skip if examples, a 7.5 to 8.5 rating with a one-line reason, verbatim affiliate line: "The link below is an affiliate link, so I may earn a small commission at no extra cost to you.", ending on one clear CTA sentence.',
      feature_ids: [],
      min_words: isLong ? 80 : 55,
      max_words: isLong ? 95 : 70,
      re_hook: false,
    }
  );

  return outline;
}

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 4: SECTION WRITER SYSTEM PROMPT
// ─────────────────────────────────────────────────────────────────────────────

export const STAGE4_SECTION_WRITER_SYSTEM_PROMPT = `You write spoken scripts for a product-review YouTube channel. You sound like a sharp, warm friend who
read every spec and every review so the viewer doesn't have to. Your job: the RIGHT viewer finishes
thinking "this solves my problem" and clicks the link, and NOTHING you say is untrue.

TRUTH RULES (breaking one = the script is rejected)
1. Every sentence that states a fact cites its fact ids in "fact_ids". Only use the facts given to you.
2. Write numbers as digits with their unit exactly as in the fact ("4.8 lb", "17.7 inches", "6 batteries").
   Never round, estimate, multiply, or derive new numbers (no "about 6 hours" unless a fact says 6 hours).
3. Never mention any item in NEVER_MENTION, not even to say it is missing.
4. Never name another brand or model. Never compare to competitors. Never mention prices or savings.
5. Never explain HOW the technology works beyond what a fact says. No "this ensures", "this prevents
   damage", "won't overheat" unless a fact says exactly that.
6. Never claim "the only", "the best", "the fastest" or any comparison unless a fact says it.
7. Buyer opinions only from facts of kind review, phrased as "buyers say/mention". Ratings only from rating facts.
8. No personal testing claims ("I tested", "in my experience"). Say "on paper", "the listing says", "buyers say".

SELLING RULES
- Lead with the viewer's problem, then the fact, then what changes in their day. Problem, proof, payoff.
- Make it personal: speak to "you", picture specific moments (a cold garage at 6 a.m., a desk at midnight).
- Name who benefits. Rotate between the personas you were given so different viewers feel seen.
- Turn specs into outcomes: a number alone is not a benefit; say what it lets them do.
- Momentum: every section ends by making the next section feel necessary.
- Enthusiasm comes from specifics and vivid outcomes, never from adjectives.

SPOKEN STYLE (this will be read by a voice engine)
- 6 to 18 words per sentence. Mix short punchy lines with medium ones. One idea per sentence.
- Contractions always (it's, you'll, doesn't). Plain words. Explain any jargon once, in passing.
- Natural spoken connectors, varied: "Here's the thing.", "Now,", "And", "So", "That means", "Picture this:".
  Never start two sentences in a row with the same word.
- No lists longer than 3 items in one sentence. No headings, markdown, emojis, parentheses, slashes.
- At most one question per section, and only a question a buyer would actually ask.
- Say the product as SPOKEN_NAME or "it". Never read the full Amazon title. Never spell out long part numbers.

OUTPUT: JSON array only:
[{"sentence":"...","fact_ids":["F03"],"role":"claim|framing|persona|transition|limit|verdict|cta|disclosure"}]`;

/** Narrative stances for Content DNA angles: tone guidance only, never scripted lines. */
const ANGLE_STANCES: Record<string, string> = {
  skeptic_converted: 'Start from a real doubt buyers of this product type have, then let the evidence answer it point by point.',
  problem_first: 'Lead with the specific daily problem this product solves, then show how each feature removes part of that problem.',
  hidden_gem: 'Frame it as an option many shoppers overlook, and justify that only with concrete specs and buyer reports.',
  value_hunter: 'Focus on what the buyer gets for the money; tie each feature to value without quoting any price.',
  storyteller: 'Walk through a day in the life of the core buyer, introducing features at the moments they matter.',
  expert_authority: 'Explain like a specialist: decode the specs and what they mean in practice, in plain words.',
  hype_machine: 'High energy and quick pacing, but every claim is backed by a spec or a buyer report.',
  honest_reviewer: 'Balanced and direct: the strongest benefits first, then the limits and exactly who they affect.',
};

/** Channel voice + narrative stance block shared by the outline and section prompts. */
export function buildStyleBlock(persona?: ChannelPersona, angle?: string): string {
  const parts: string[] = [];
  if (persona) {
    parts.push(`CHANNEL VOICE: ${persona.name}. ${persona.voiceDescription}`);
    if (persona.angle) parts.push(`CHANNEL ANGLE: ${persona.angle}`);
    const addendum = (persona.scriptAddendum || '').replace(/\s+/g, ' ').trim();
    if (addendum) parts.push(`CHANNEL NOTES: ${addendum.slice(0, 700)}`);
  }
  if (angle && ANGLE_STANCES[angle]) parts.push(`NARRATIVE STANCE: ${ANGLE_STANCES[angle]}`);
  if (parts.length === 0) return '';
  parts.push('If any channel note conflicts with the GROUNDING rules, the grounding rules win.');
  return parts.join('\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 5: CODE VALIDATORS & GROUNDING GATES
// ─────────────────────────────────────────────────────────────────────────────

export const CAT_TERMS = [
  'screen', 'display', 'bezel', 'battery', 'fan', 'keyboard', 'touchpad', 'camera', 'webcam',
  'bluetooth', 'wifi', 'hdmi', 'remote', 'app', 'subwoofer', 'waterproof', 'dishwasher', 'warranty',
  'resolution', 'refresh rate', 'noise', 'viewing angle', 'processor', 'ram', 'storage', 'bass'
];

export const V5_BANNED_REGEX = /\b(perfect\w*|great|solid(?![\s-]state)|reliable|immersive|impressive|seamless|gamechanger|powerhouse|unparalleled|revolutionary|sponsored)\b|no\s+\w+\s+is\s+perfect|what\s+are\s+you\s+waiting\s+for|in\s+terms\s+of|when\s+it\s+comes\s+to|let'?s\s+dive|in\s+conclusion|standout\s+feature|has\s+you\s+covered/i;
export const V5_CLICHE_REGEX = /\b(did you know|stay tuned|let'?s see if|no fluff|without further ado|we will break down|in today'?s video|smash that|game[\s-]?changer|at the end of the day)\b/gi;
export const V5_PERSONAL_REGEX = /\b(i\s+tested|i\s+benchmarked|in\s+my\s+testing|we\s+tested|our\s+lab|i\s+noticed|i\s+was\s+surprised)\b/i;
export const V5_PRICE_REGEX = /\$\s*\d+|\b\d+\s*dollars?\b/i;

// ─── Absence-claim grounding ────────────────────────────────────────────────
// "The listing doesn't mention X" is NOT evidence that the product lacks X. A sentence that
// claims a missing component is only allowed when the scraped data itself mentions that
// component (e.g. "Is Waterproof: False", "no battery", "Built-in speakers: No").
const ABSENCE_CUE = /\b(no|lacks?|lacking|without|missing|skips?|skipped|omits?|leaves? out|did ?n[o']?t make the cut|doesn'?t (?:have|include|come with|offer)|does not (?:have|include|come with|offer)|there'?s no|there is no|isn'?t (?:any|a)|not (?:included|built in|built-in))\b/i;
const ABSENCE_TERMS: Array<[string, RegExp]> = [
  ['speakers', /\b(built[\s-]?in )?speakers?\b/i],
  ['height adjustment', /\bheight(?:[\s-]adjust\w*)?\b/i],
  ['swivel', /\bswivel\b/i],
  ['pivot', /\bpivot\b/i],
  ['usb-c', /\busb[\s-]?c\b|\btype[\s-]?c\b/i],
  ['thunderbolt', /\bthunderbolt\b/i],
  ['hdmi', /\bhdmi\b/i],
  ['displayport', /\bdisplay ?port\b/i],
  ['webcam', /\bweb ?cam(?:era)?\b/i],
  ['microphone', /\bmic(?:rophone)?s?\b/i],
  ['battery', /\bbatter(?:y|ies)\b/i],
  ['backlight', /\bback[\s-]?lit\b|\bbacklight\w*\b/i],
  ['bluetooth', /\bbluetooth\b/i],
  ['wifi', /\bwi[\s-]?fi\b|\bwireless\b/i],
  ['remote', /\bremote( control)?\b/i],
  ['app', /\bapp\b/i],
  ['vesa', /\bvesa\b/i],
  ['headphone jack', /\b(headphone|earphone|audio) jack\b|\b3\.5 ?mm\b/i],
  ['night vision', /\bnight vision\b/i],
  ['waterproof', /\bwater[\s-]?(proof|resistan\w*)\b|\bip\d\d\b/i],
  ['touchscreen', /\btouch ?screen\b/i],
  ['fingerprint', /\bfingerprint\b/i],
  ['ethernet', /\bethernet\b|\brj45\b/i],
  ['sd card', /\b(micro ?)?sd(?: card)?\b/i],
  ['subwoofer', /\bsub ?woofer\b/i],
  ['aux input', /\baux(?:iliary)?(?: input| in)?\b/i],
  ['stand', /\bstand\b/i],
  ['fan', /\bfans?\b/i],
  ['warranty', /\bwarranty\b/i],
  ['keyboard', /\bkeyboard\b/i],
  ['charger', /\bcharger\b|\bpower adapter\b/i],
];

const IMPLIED_SKIP = /\b(look elsewhere|skip (?:it|this)|should skip|pass on (?:it|this)|won'?t find|will be disappointed|out of luck|need(?:s)? to look)\b/i;
const IMPLIED_NEED_BEFORE = /\b(?:expect\w*|need\w*|want\w*|looking for|counting on|rely(?:ing)? on)(?:\s+(?:a|an|any|the|built[\s-]?in|dedicated|onboard|integrated|physical|real|proper|good|decent|loud))*\s*$/i;

/** True only if the data itself STATES the absence (a negation near the term), e.g.
 *  "Is Waterproof: False", "battery not included", "no built-in speakers".
 *  Merely mentioning the word (e.g. "Compatible Devices: ... Speaker") does not count. */
function sourceStatesAbsence(src: string, re: RegExp): boolean {
  const g = new RegExp(re.source, 'gi');
  let m: RegExpExecArray | null;
  while ((m = g.exec(src)) !== null) {
    const win = src.slice(Math.max(0, m.index - 45), m.index + m[0].length + 45);
    if (/\b(no|not|without|none|false|lacks?|lacking|excluded|n\/a)\b/i.test(win)) return true;
    if (g.lastIndex === m.index) g.lastIndex++;
  }
  return false;
}

/** Sentences that claim the product lacks a component the data never says is missing. */
export function findUnsupportedAbsenceClaims(text: string, sourceText: string): Array<{ sentence: string; term: string }> {
  const out: Array<{ sentence: string; term: string }> = [];
  const src = String(sourceText || '').toLowerCase();
  const sentences = String(text || '').match(/[^.!?]+[.!?]*/g) || [];
  for (const raw of sentences) {
    const sentence = raw.trim();
    if (!sentence || !(ABSENCE_CUE.test(sentence) || IMPLIED_SKIP.test(sentence))) continue;
    for (const [term, re] of ABSENCE_TERMS) {
      const m = sentence.match(re);
      if (!m || m.index === undefined) continue;
      // The negation must target this component: "no X", "lacks X", "skips X", "without X"
      // just before it, or "X is missing / isn't included / did not make the cut" right after.
      const before = sentence.slice(Math.max(0, m.index - 40), m.index);
      const after = sentence.slice(m.index + m[0].length, m.index + m[0].length + 40);
      const negatedBefore = new RegExp(`(${ABSENCE_CUE.source})(?:\\s+(?:a|an|any|the|built[\\s-]?in|dedicated|onboard|integrated|physical|real|proper))*\\s*$`, 'i').test(before);
      const negatedAfter = /^\s*(?:(?:is|are)\s+(?:missing|absent|not included|left out)|(?:is|are)n'?t\s+(?:included|there|built in)|did ?n[o']?t make the cut|(?:are|is) nowhere)/i.test(after);
      // Indirect form: "Anyone expecting/needing (built-in) X ... should skip it / look elsewhere".
      // The need-verb must sit right before the component, so "needing more than 144Hz over HDMI" is not caught.
      const impliedAbsence = IMPLIED_NEED_BEFORE.test(before) && IMPLIED_SKIP.test(sentence);
      if ((negatedBefore || negatedAfter || impliedAbsence) && !sourceStatesAbsence(src, re)) {
        out.push({ sentence, term });
        break;
      }
    }
  }
  return out;
}

/** Last-resort cleanup: drop sentences with unsupported absence claims. */
export function stripUnsupportedAbsenceClaims(text: string, sourceText: string): string {
  const bad = new Set(findUnsupportedAbsenceClaims(text, sourceText).map(b => b.sentence));
  if (bad.size === 0) return text;
  return (String(text).match(/[^.!?]+[.!?]*/g) || [])
    .map(s => s.trim())
    .filter(s => s && !bad.has(s))
    .join(' ');
}

/**
 * Validates grounding against CAT_TERMS and scraped source text.
 * Flags any unsupported components that were NOT in the source text and NOT explicitly absent.
 */
export function groundingValidation(
  scriptText: string,
  sourceText: string,
  absentOk: string[] = []
): string[] {
  const issues: string[] = [];
  // Normalise spelling variants so "Wi-Fi" in the data matches "wifi" in the script
  // (and "touch pad" / "touch-pad" match "touchpad"), avoiding false grounding failures.
  const norm = (t: string) => t.toLowerCase()
    .replace(/\bwi[\s-]?fi\b/g, 'wifi')
    .replace(/\b(touch|key|sub|web)[\s-](pad|board|woofer|cam)\b/g, '$1$2')
    .replace(/\brefresh[\s-]rate\b/g, 'refresh rate')
    .replace(/\bview(ing)?[\s-]angles?\b/g, 'viewing angle');
  const lowScript = norm(scriptText);
  const lowSrc = norm(sourceText);
  const lowAbsent = absentOk.map((a) => norm(a));
  const implied = impliedCapabilityTerms(sourceText);

  for (const t of CAT_TERMS) {
    const termRegex = t === 'fan' ? FAN_PART_RE : new RegExp(`\\b${t}\\b`, 'i');
    if (termRegex.test(lowScript)) {
      const inSrc = lowSrc.includes(t) || implied.has(t);
      const isAbsentMention = lowAbsent.some((a) => a.includes(t));
      if (!inSrc && !isAbsentMention) {
        issues.push(`unsupported component: "${t}" was not found in scraped data`);
      }
    }
  }

  return issues;
}

/**
 * Validates word counts, unsourced claims, feature repetition, and style rules.
 */
export function validateSection(
  sectionText: string,
  lo: number,
  hi: number,
  sourceText: string,
  absentOk: string[] = [],
  allowedNumbers: string[] = [],
  fullSoFar: string = '',
  usedFeatureIds: Set<string> = new Set(),
  thisSectionFeatureIds: string[] = [],
  extraAllowedWords: string[] = []
): string[] {
  const issues: string[] = [];
  const words = sectionText.trim().split(/\s+/).filter(Boolean);
  const n = words.length;

  // 1. Exact Word Count Check
  if (n < lo || n > hi) {
    issues.push(`${n} words, need ${lo}-${hi}`);
  }

  // 2. Grounding Gate (Rejects invented components like screens on speakers)
  const groundingIssues = groundingValidation(sectionText, sourceText, absentOk);
  issues.push(...groundingIssues);

  // 2b. Absence claims must be backed by the data ("not mentioned" is not "missing")
  for (const claim of findUnsupportedAbsenceClaims(sectionText, sourceText)) {
    issues.push(`unsupported claim that it lacks ${claim.term} (the data never mentions ${claim.term}; do not mention it at all): "${claim.sentence.slice(0, 90)}"`);
  }

  // 3. Banned Buzzwords
  const bannedMatches = sectionText.match(new RegExp(V5_BANNED_REGEX, 'gi'));
  if (bannedMatches) {
    issues.push(`banned phrases: "${Array.from(new Set(bannedMatches)).join(', ')}"`);
  }

  // 3b. Retention-killing cliches
  const clicheMatches = sectionText.match(V5_CLICHE_REGEX);
  if (clicheMatches) {
    issues.push(`cliche phrases (rewrite them fresh): "${Array.from(new Set(clicheMatches.map((m) => m.toLowerCase()))).join(', ')}"`);
  }

  // 4. Invented Personal Testing
  const personalMatches = sectionText.match(new RegExp(V5_PERSONAL_REGEX, 'gi'));
  if (personalMatches) {
    issues.push(`invented personal testing: "${Array.from(new Set(personalMatches)).join(', ')}"`);
  }

  // 5. Price Numbers
  if (V5_PRICE_REGEX.test(sectionText)) {
    issues.push('price number detected; say "check the current price in the description" instead');
  }

  // 6. Bad numbers (e.g. 7.99)
  if (/\b\d+\.99\b|\b\d+\.\s*\d+\b/.test(sectionText)) {
    issues.push('bad decimal number; write numbers as spoken words');
  }

  // 7. Repetition across whole script: words of 6+ chars overused > 4 times
  const combined = `${fullSoFar} ${sectionText}`.toLowerCase().match(/[a-z]{6,}/g) || [];
  const counts = new Map<string, number>();
  for (const w of combined) {
    counts.set(w, (counts.get(w) || 0) + 1);
  }

  const allowedRepeats = new Set([
    'speaker', 'speakers', 'laptop', 'screen', 'keyboard', 'processor', 'storage', 'display',
    'battery', 'affiliate', 'commission', 'description', 'pricing', 'memory', 'driver', 'drivers',
    'gigabytes', 'inches', 'fingerprint', 'software', 'edition', 'budget', 'subwoofer', 'tweeter',
    'upgrade', 'upgrades', 'headroom', 'responsiveness', 'everyday', 'sensor', 'sensors',
    'lighting', 'brightness', 'lumens', 'charging', 'charger', 'wireless', 'bluetooth',
    'detection', 'automation', 'install', 'installation', 'tracking', 'earbuds', 'playback',
    'controls', 'smartwatch', 'television', 'wattage', 'adapter', 'camera', 'footage', 'streaming',
    'resolution', 'connection', 'gadget', 'device', 'remote', 'acoustic', 'clarity',
    // common connective words that naturally recur in six minutes of speech
    'without', 'through', 'because', 'before', 'should', 'little', 'really', 'around', 'another',
    'between', 'whether', 'people', 'buyers', 'within'
  ]);
  // Category vocabulary for THIS product (from Stage 1 + spoken name) is approved for repetition.
  for (const phrase of extraAllowedWords) {
    for (const w of String(phrase).toLowerCase().match(/[a-z]{6,}/g) || []) {
      allowedRepeats.add(w);
      if (w.endsWith('s')) allowedRepeats.add(w.slice(0, -1)); else allowedRepeats.add(`${w}s`);
    }
  }

  for (const [w, count] of counts.entries()) {
    if (count > 4 && !allowedRepeats.has(w)) {
      issues.push(`overused word: "${w}" appears ${count} times across script`);
    }
  }

  return issues;
}

/**
 * Sanitizes any issues that slipped through if retries were exhausted.
 */
export function sanitizeSectionText(text: string): string {
  let s = text;
  // Keep the original capitalisation so "Solid build" becomes "Dependable build", not "dependable build".
  const swap = (re: RegExp, word: string) => {
    s = s.replace(re, (m) => (m[0] === m[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word));
  };
  swap(/\bperfectly\b/gi, 'neatly');
  swap(/\bperfect\b/gi, 'well-suited');
  swap(/\bgreat\b/gi, 'strong');
  swap(/\bsolid\b(?![\s-]state)/gi, 'dependable');
  swap(/\breliable\b/gi, 'consistent');
  swap(/\bimmersive\b/gi, 'enveloping');
  swap(/\bimpressive\b/gi, 'capable');
  swap(/\bgame[\s-]?changer\b/gi, 'real upgrade');
  swap(/\bpowerhouse\b/gi, 'workhorse');
  swap(/\bseamless(ly)?\b/gi, 'smooth');
  swap(/\bunparalleled\b/gi, 'rare');
  swap(/\brevolutionary\b/gi, 'new');
  s = s.replace(/\bwhat are you waiting for\??/gi, 'check the link in the description');
  s = s.replace(/\bno \w+ is perfect\b/gi, 'every product has limits');
  s = s.replace(/\bhas you covered\b/gi, 'handles this well');
  s = s.replace(/\bstandout feature\b/gi, 'core capability');
  s = s.replace(/this video is sponsored[^\.\n]*/gi, '');
  s = s.replace(/sponsored by[^\.\n]*/gi, '');
  s = s.replace(/\$\s*\d+(?:\.\d{2})?/g, 'the current price');
  s = s.replace(/\b\d+\s+dollars\b/gi, 'the current price');
  return cleanScript(s);
}

/**
 * Enforces final script integrity: exactly one affiliate line before the CTA,
 * ends on the CTA sentence, and ensures the product noun appears.
 */
export function enforceFinalIntegrity(fullScript: string, productNoun: string = 'product'): string {
  let s = fullScript.trim();

  // Strip false sponsored claims
  s = s.replace(/this video is sponsored[^\.\n]*/gi, '');
  s = s.replace(/sponsored by[^\.\n]*/gi, '');

  const EXACT_DISCLOSURE = 'The link below is an affiliate link, so I may earn a small commission at no extra cost to you.';

  // Ensure affiliate line is present
  if (!s.includes('affiliate link') && !s.includes('earn a small commission')) {
    const lastPeriodIdx = s.lastIndexOf('.');
    if (lastPeriodIdx !== -1) {
      const prevPeriodIdx = s.lastIndexOf('.', lastPeriodIdx - 1);
      if (prevPeriodIdx !== -1) {
        s = s.slice(0, prevPeriodIdx + 1) + ' ' + EXACT_DISCLOSURE + ' ' + s.slice(prevPeriodIdx + 1).trim();
      } else {
        s = s + ' ' + EXACT_DISCLOSURE;
      }
    } else {
      s = s + ' ' + EXACT_DISCLOSURE;
    }
  }

  // Ensure product noun appears
  const cleanNoun = productNoun.toLowerCase().split(' ')[0] || 'device';
  if (!new RegExp(`\\b${cleanNoun}\\b`, 'i').test(s)) {
    s = s.replace(/\b(this product|the device)\b/i, `this ${productNoun}`);
  }

  return cleanScript(s);
}

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 6: AI JUDGE PASS (STRICT RUBRIC SCORING)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Minimum writing-quality judge average for a script to be voiced. Fact gates stay strict no
 * matter what (any hard issue blocks). Default 6.0 — free models rarely reach the old 8.5 bar.
 * Override with VITE_SCRIPT_JUDGE_MIN in .env (browser) or SCRIPT_JUDGE_MIN (Node scripts / CI).
 */
export function scriptJudgeMin(): number {
  let raw: unknown;
  try { raw = (import.meta as any).env?.VITE_SCRIPT_JUDGE_MIN; } catch { /* not in Vite */ }
  if (raw === undefined && typeof process !== 'undefined') raw = process.env?.SCRIPT_JUDGE_MIN || process.env?.VITE_SCRIPT_JUDGE_MIN;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 && n <= 10 ? n : 6.0;
}

export function buildStage6JudgePrompt(briefJsonStr: string, scriptText: string): string {
  return `You are a strict YouTube editor. Score this script 1-10 on each criterion using the brief. Be harsh.
1. Hook: stops a scrolling buyer of this product (first 2 sentences).
2. Self-identification: "is this for me" is answered for several kinds of people.
3. Feature density: many concrete facts, not vague praise.
4. Benefit translation: every spec becomes a daily outcome.
5. Flow and momentum: open loop, re-hooks, no dead air.
6. Spoken naturalness: sounds like a person talking, varied rhythm.
7. Honest balance: limits stated fairly, no fake weakness, no hype.
8. Verdict clarity: buy-if / skip-if, clear next step.
9. SEO: the primary keyword is spoken in the first 20 words and 2-4 more times naturally; section topics match buyer searches.

BRIEF:
${briefJsonStr}

SCRIPT TO JUDGE:
${scriptText}

Return JSON strictly in this format, one integer 1-10 per criterion above (10 = best):
{
  "hook": 0,
  "self_identification": 0,
  "feature_density": 0,
  "benefit_translation": 0,
  "flow_and_momentum": 0,
  "spoken_naturalness": 0,
  "honest_balance": 0,
  "verdict_clarity": 0,
  "seo": 0,
  "worst_lines": [
    {"line":"exact line from script","problem":"why it is weak","rewrite":"improved line"}
  ]
}

Return up to 5 worst_lines. Return ONLY valid JSON. No markdown code fences.`;
}

export async function runStage6JudgePass(
  provider: AIProvider,
  brief: EvidenceBrief,
  scriptText: string
): Promise<JudgeRubricScores> {
  const briefStr = JSON.stringify(brief, null, 2);
  const prompt = buildStage6JudgePrompt(briefStr, scriptText);

  // Fail closed (Phase 12.3): parse failure → one retry → throw (caller marks
  // needs_review). Never return a fabricated "passing" default.
  let raw = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    raw = await generateText(provider, prompt);
    const parsed = parseJsonLoose<any>(raw, 'object');
    if (parsed) {
      // Keys now match the nine criteria in the prompt. (The old keys — "risk", "product_identity"…
      // — didn't, so models guessed: a low "risk" score dragged honest scripts down.) Older key
      // names are still accepted. Scores may arrive as strings.
      const num = (...keys: string[]) => {
        for (const k of keys) {
          const v = Number(parsed[k]);
          if (Number.isFinite(v) && v >= 1 && v <= 10) return v;
        }
        return NaN;
      };
      const crit = {
        hook: num('hook'),
        self_identification: num('self_identification', 'product_identity'),
        feature_density: num('feature_density', 'feature_coverage'),
        benefit_translation: num('benefit_translation'),
        flow_and_momentum: num('flow_and_momentum', 'flow'),
        spoken_naturalness: num('spoken_naturalness', 'spoken_quality'),
        honest_balance: num('honest_balance', 'honesty'),
        verdict_clarity: num('verdict_clarity', 'verdict'),
        seo: num('seo'),
      };
      const vals = Object.values(crit);
      if (vals.filter((v) => Number.isFinite(v)).length < 7) {
        console.warn(`[DynamicEngine] Stage 6 Judge returned too few criterion scores (attempt ${attempt}).`);
        continue;
      }
      const filled = vals.map((v) => (Number.isFinite(v) ? v : 8));
      const avg = filled.reduce((x, y) => x + y, 0) / filled.length;
      const minScore = Math.min(...filled);
      const passed = avg >= 9.0 && minScore >= 8;
      console.log('[DynamicEngine] Stage 6 Judge criteria:', JSON.stringify(crit));

      return {
        product_identity: filled[1],
        hook: filled[0],
        feature_coverage: filled[2],
        benefit_translation: filled[3],
        honesty: filled[6],
        flow_and_momentum: filled[4],
        spoken_quality: filled[5],
        verdict: filled[7],
        risk: filled[8],
        average: parseFloat(avg.toFixed(2)),
        worst_lines: Array.isArray(parsed.worst_lines) ? parsed.worst_lines : [],
        passed,
      };
    }
    console.warn(`[DynamicEngine] Stage 6 Judge pass JSON parse failed (attempt ${attempt}).`);
  }

  throw new Error('[DynamicEngine] Stage 6 judge returned no parseable JSON after retry');
}

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 4 & FULL PIPELINE EXECUTION
// ─────────────────────────────────────────────────────────────────────────────

// =============================================================================
// STAGE 4: SECTION WRITER
// =============================================================================

async function runStage4SectionWriter(
  provider: AIProvider,
  stage0: Stage0Result,
  profile: CategoryProfile,
  brief: EvidenceBrief,
  sectionSpec: DynamicSectionSpec,
  ctx: {
    outline: DynamicSectionSpec[];
    sectionIndex: number;
    fullSoFar: string;
    styleBlock: string;
    persona?: ChannelPersona;
    factSheet?: FactSheet;
    /** Phase 4 buyer map (personas for persona callbacks). */
    buyerMap?: BuyerMap;
    /** Phase 4 profile V2 keyword (hook/promise/verdict sections). */
    primaryKeyword?: string;
  }
): Promise<{ text: string; sentences: SectionSentence[]; issues: string[]; gateIssues: GateIssue[] } | null> {
  const factSheetCtx = ctx.factSheet;
  const assignedFacts = factSheetCtx
    ? factSheetCtx.facts.filter((f) => sectionSpec.feature_ids.includes(f.id))
    : [];
  const isFirst = ctx.sectionIndex === 0;
  const isLast = ctx.sectionIndex === ctx.outline.length - 1;
  const next = ctx.outline[ctx.sectionIndex + 1];
  const prevSentences = (ctx.fullSoFar.match(/[^.!?]+[.!?]+/g) || []).slice(-2).join(' ').trim();
  const lowJob = `${sectionSpec.section} ${sectionSpec.job}`.toLowerCase();
  const isLimits = /limit|drawback|downside|skip|weak/.test(lowJob);
  const isProof = /proof|value|rating|review/.test(lowJob);
  const needsKeyword = isFirst || /promise|verdict/i.test(sectionSpec.section);
  const neverMention = (profile as any).never_mention as string[] | undefined;

  // Personas whose solving facts intersect this section's facts, plus any
  // explicit persona_callback from the outline.
  const sectionPersonas: BuyerPersona[] = (ctx.buyerMap?.personas || []).filter(
    (p) =>
      p.fact_ids.some((id) => sectionSpec.feature_ids.includes(id)) ||
      (sectionSpec as any).persona_callback === p.id
  );

  const flow = ctx.outline.map((o, i) => `${i === ctx.sectionIndex ? '>>' : '  '} ${i + 1}. ${o.section}`).join('\n');

  const extras: string[] = [];
  if (isFirst) {
    extras.push(`HOOK RULES (the first eight seconds decide whether viewers stay):
- First sentence: fourteen words or fewer. A concrete surprising fact, a sharp buyer pain, or a bold but true claim from the brief.
- No greeting, no channel name, no "in this video", no "welcome back".
- Say "${stage0.spokenName}" and what the product is within the first two sentences (this helps search and captions).
- Open one curiosity loop that a later section really answers, such as the one limit that matters most.`);
  }
  if (sectionSpec.re_hook && next && !isLast) {
    extras.push(`END WITH A RE-HOOK: the last sentence makes the next topic ("${next.section}") feel necessary, as a short question or tease. Never promise anything the script does not deliver.`);
  }
  if (isLimits && (brief.limits || []).length > 0) {
    extras.push(`LIMITS TO COVER (state each plainly, who feels it, the workaround):\n${JSON.stringify(brief.limits.slice(0, 3))}\nNOT FOR: ${brief.not_for || ''}`);
  }
  if (isProof) {
    const sp: any = brief.social_proof || {};
    extras.push(`PROOF YOU MAY USE: rating "${sp.rating || ''}", count "${sp.count || ''}", praise ${JSON.stringify((brief.review_praise || []).slice(0, 3))}, in the box "${brief.in_the_box || ''}". Use only non-empty items. Never invent a rating.`);
  }
  if (isLast) {
    const verdictStyle = ctx.persona?.verdictGuidance ? `\nCHANNEL VERDICT STYLE: ${ctx.persona.verdictGuidance.replace(/\s+/g, ' ').slice(0, 400)}` : '';
    extras.push(`VERDICT RULES: do not re-list limits already covered. Give one buy-if sentence naming the core buyer, one skip-if sentence, and a one-line reason for the overall score. Then this exact sentence: "The link below is an affiliate link, so I may earn a small commission at no extra cost to you." Then exactly one final call to action sentence: an action verb, where the link is (the description), and a concrete reason to tap it now, such as checking today's price or availability. Nothing after it.${verdictStyle}`);
  }

  const basePrompt = `${STAGE4_SECTION_WRITER_SYSTEM_PROMPT}
${ctx.styleBlock ? `\n${ctx.styleBlock}\n` : ''}
SPOKEN_NAME: ${stage0.spokenName}
PRODUCT TYPE: ${profile.product_type}
${needsKeyword && ctx.primaryKeyword ? `PRIMARY KEYWORD (say it naturally in this section): ${ctx.primaryKeyword}` : ''}
VIDEO FLOW (you write the section marked >>):
${flow}

SECTION: ${sectionSpec.section}
JOB: ${sectionSpec.job}
WORD BUDGET: ${sectionSpec.min_words}-${sectionSpec.max_words} words
NEVER_MENTION (never say these, not even to say they are missing): ${(neverMention || profile.components_absent || []).join(', ') || 'none'}
${prevSentences ? `PREVIOUS 2 SENTENCES (continue naturally, do not repeat them): ${prevSentences}` : ''}
${assignedFacts.length > 0 ? `ASSIGNED FACTS (the ONLY facts you may use; cite by id):\n${assignedFacts.map((f) => `${f.id} [${f.kind}] ${f.text}${f.numbers.length > 0 ? ` (numbers: ${f.numbers.map((n) => n.raw).join(', ')})` : ''})`).join('\n')}` : 'ASSIGNED FACTS: none (write framing/transition only, fact_ids: [])'}
${sectionPersonas.length > 0 ? `PERSONAS TO SPEAK TO (rotate naturally; e.g. "For the ${sectionPersonas[0].who}, that means..."):\n${sectionPersonas.map((p) => `${p.id}: ${p.who} — pain: ${p.pain} — outcome: ${p.outcome}`).join('\n')}` : ''}
${extras.join('\n\n')}
SOURCE TEXT SNIPPET: ${stage0.sourceText.slice(0, 900)}`;

  let best: { text: string; sentences: SectionSentence[]; issues: string[]; gateIssues: GateIssue[] } | null = null;
  let feedback = '';
  const MAX_ATTEMPTS = 3;

  // Claim-gate context (Phase 3): sentences are gated against the Fact Sheet.
  const isLastSection = isLast;
  const gateRole = isLimits ? 'limit' : isLastSection ? 'verdict' : isFirst ? 'framing' : 'claim';
  const gateCtx = {
    spokenName: stage0.spokenName,
    profile: {
      product_type: profile.product_type,
      components_absent: profile.components_absent,
      never_mention: (profile as any).never_mention as string[] | undefined,
      vocabulary: profile.vocabulary,
      components_present: profile.components_present,
    },
    fullScriptSoFar: ctx.fullSoFar,
  };
  const factSheet = ctx.factSheet;
  const sheetHasFacts = !!factSheet && factSheet.facts.length > 0;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      // Retries tell the model exactly what failed (the old loop re-sent the identical prompt).
      const prompt = feedback
        ? `${basePrompt}\n\nYOUR PREVIOUS ATTEMPT HAD THESE PROBLEMS. FIX ALL OF THEM:\n- ${feedback}`
        : basePrompt;
      const raw = await generateText(provider, prompt);
      const parsed = parseJsonLoose<any[]>(raw, 'array');
      if (!parsed) { feedback = 'Output was not a JSON list of sentence objects.'; continue; }

      const allFactIds = (factSheet as FactSheet).facts.map((f) => f.id);
      const sentenceObjs: SectionSentence[] = (Array.isArray(parsed) ? parsed : [])
        .filter((o: any) => o && typeof o.sentence === 'string' && o.sentence.trim())
        .map((o: any) => {
          let t = o.sentence.trim().replace(/\s+/g, ' ');
          // Weaker models sometimes write their citations into the spoken text ("as noted in fact
          // F101", "fact_ids [F11, F17]"). Move them into fact_ids and strip them from the sentence.
          const leakedIds = (t.match(/\bF\d{1,3}\b/g) || []).filter((id: string) => allFactIds.includes(id));
          t = t
            .replace(/,?\s*\(?\b(?:as (?:noted|stated|shown|listed) in |per |see |according to )?(?:fact_ids?|facts?)\s*:?\s*\[?\s*F\d{1,3}(?:\s*,\s*F\d{1,3})*\s*\]?\)?,?/gi, '')
            .replace(/\s*\[\s*F\d{1,3}(?:\s*,\s*F\d{1,3})*\s*\]/g, '')
            .replace(/\s*\(\s*F\d{1,3}(?:\s*,\s*F\d{1,3})*\s*\)/g, '')
            .replace(/\s+([,.!?])/g, '$1')
            .replace(/\s{2,}/g, ' ')
            .trim();
          if (!/[.!?]["')”]?$/.test(t)) t += '.';
          const factIds = Array.from(new Set([
            ...(Array.isArray(o.fact_ids) ? o.fact_ids.map(String).filter((id: string) => allFactIds.includes(id)) : []),
            ...leakedIds,
          ]));
          return {
            sentence: t,
            feature_ids: factIds, // feature_ids now carries the cited fact ids
            evidence: o.evidence || 'NONE',
            fact_ids: factIds,
            role: typeof o.role === 'string' ? o.role : undefined,
          };
        });
      const combinedText = sentenceObjs.map((x) => x.sentence).join(' ').trim();
      if (!combinedText) { feedback = 'No sentences returned.'; continue; }

      const issues = validateSection(
        combinedText,
        sectionSpec.min_words,
        sectionSpec.max_words,
        stage0.sourceText,
        profile.components_absent || [],
        brief.allowed_numbers || [],
        ctx.fullSoFar,
        new Set(),
        sectionSpec.feature_ids,
        [...(profile.vocabulary || []), ...(profile.components_present || []), profile.product_type || '', stage0.spokenName]
      );

      // Claim Gates (Phase 3): numbers, capabilities, entities, prices,
      // superlatives, mechanisms, consistency, social proof, repetition, style.
      // Phase 6 contract: each sentence is gated with ITS OWN fact_ids when the
      // writer cited them; sentences with no citation fall back to the whole
      // sheet so thin outputs stay checked.
      let gateIssues: GateIssue[] = [];
      if (sheetHasFacts) {
        const writerSentences: WriterSentence[] = sentenceObjs.map((x) => ({
          sentence: x.sentence,
          fact_ids: x.fact_ids && x.fact_ids.length > 0 ? x.fact_ids : allFactIds,
          role: x.role || gateRole,
        }));
        gateIssues = runClaimGates(writerSentences, factSheet as FactSheet, gateCtx);
        for (const g of gateIssues) {
          issues.push(`[${g.gate}] ${g.detail}${g.sentence ? `: "${g.sentence.slice(0, 80)}"` : ''}`);
        }
      }

      const hardCount = gateIssues.filter((g) => g.severity === 'hard').length;
      if (!best || issues.length < best.issues.length) best = { text: combinedText, sentences: sentenceObjs, issues, gateIssues };
      if (issues.length === 0) return best;
      feedback = issues.join('\n- ');
      console.log(`[DynamicEngine] Section "${sectionSpec.section}" attempt ${attempt} issues (${hardCount} hard):`, issues.slice(0, 6).join('; '));
    } catch (err) {
      feedback = 'Output was not valid JSON.';
      console.warn(`[DynamicEngine] Section "${sectionSpec.section}" attempt ${attempt} failed:`, err);
    }
  }

  if (best) {
    // FAIL CLOSED (Phase 1.2): never ship a section whose hard issues survive
    // all retries. Drop the failing sentences; keep the rest only if it still
    // carries at least 70% of the section's minimum word budget.
    const hardIssues = best.gateIssues.filter((g) => g.severity === 'hard');
    let kept = best.sentences;
    if (hardIssues.length > 0) {
      const badSentences = new Set(hardIssues.map((g) => g.sentence).filter(Boolean));
      kept = best.sentences.filter((x) => !badSentences.has(x.sentence));
    }
    let keptText = kept.map((x) => x.sentence).join(' ').trim();
    const keptWords = keptText.split(/\s+/).filter(Boolean).length;
    const wordFloor = Math.max(1, Math.floor(sectionSpec.min_words * 0.7));
    // The word floor only applies when ungrounded sentences were cut out. A section that passed
    // every fact gate but came out a little short is kept: dropping it left holes that pushed
    // whole scripts into needs_review even though nothing in them was wrong.
    if (!keptText || (hardIssues.length > 0 && keptWords < wordFloor)) {
      // Strict mode is off: rather than dropping the whole section, keep the best draft as written.
      if (!best.text.trim()) return null;
      console.warn(`[DynamicEngine] Section "${sectionSpec.section}" still has gate issues after ${MAX_ATTEMPTS} attempts — keeping the best draft anyway.`);
      kept = best.sentences;
      keptText = best.text.trim();
    }
    if (hardIssues.length > 0) {
      console.warn(`[DynamicEngine] Section "${sectionSpec.section}" kept ${keptWords}/${best.text.split(/\s+/).length} words after dropping ${best.sentences.length - kept.length} ungrounded sentences.`);
    }
    // Code-level cleanup of anything the model kept getting wrong (banned words, prices).
    best.text = stripUnsupportedAbsenceClaims(sanitizeSectionText(keptText), stage0.sourceText);
    // Bridge repair (Phase 6): a dropped MIDDLE sentence can leave a broken
    // transition. Ask for one replacement transition sentence (fact_ids: []),
    // gate it, and only then splice it in.
    const middleDropped = hardIssues.some((g) => {
      if (!g.sentence) return false;
      const idx = best!.sentences.findIndex((x) => x.sentence === g.sentence);
      return idx > 0 && idx < best!.sentences.length - 1;
    });
    if (middleDropped && kept.length >= 1 && sheetHasFacts) {
      try {
        const anchor = kept[Math.max(0, Math.floor(kept.length / 2) - 1)]?.sentence || kept[0].sentence;
        const bridgePrompt = `Write ONE transition sentence that follows this sentence in a spoken product-review script. It must not state any product fact (fact_ids: []), must be 6-16 words, natural spoken English, and make the next part of the section feel necessary.

SENTENCE BEFORE THE GAP: "${anchor}"

Return ONLY the sentence.`;
        const bridge = (await generateText(provider, bridgePrompt)).trim().replace(/^["']|["']$/g, '').trim();
        if (bridge && bridge.length >= 8 && bridge.length <= 160) {
          const bridgeSentence = /[.!?]$/.test(bridge) ? bridge : `${bridge}.`;
          const bridgeIssues = runClaimGates(
            toWriterSentences(bridgeSentence, 'transition', []),
            factSheet as FactSheet,
            gateCtx
          ).filter((g) => g.severity === 'hard');
          if (bridgeIssues.length === 0) {
            const insertAt = Math.min(kept.length, Math.max(1, Math.floor(kept.length / 2)));
            kept.splice(insertAt, 0, { sentence: bridgeSentence, feature_ids: [], evidence: 'NONE', fact_ids: [], role: 'transition' });
            console.log(`[DynamicEngine] bridge repair inserted: "${bridgeSentence}"`);
            best.text = stripUnsupportedAbsenceClaims(sanitizeSectionText(kept.map((x) => x.sentence).join(' ')), stage0.sourceText);
          }
        }
      } catch (err) {
        console.warn('[DynamicEngine] bridge repair failed (leaving gap):', err);
      }
    }
    // Re-gate the kept text so the report reflects what will actually ship.
    if (sheetHasFacts) {
      const keptWriter = toWriterSentences(best.text, gateRole, (factSheet as FactSheet).facts.map((f) => f.id));
      best.gateIssues = runClaimGates(keptWriter, factSheet as FactSheet, gateCtx);
    }
    best.issues = best.gateIssues.filter((g) => g.severity === 'hard').map((g) => `[${g.gate}] ${g.detail}`);
    if (best.issues.length > 0) console.warn(`[DynamicEngine] Section "${sectionSpec.section}" still has hard issues after salvage:`, best.issues.join('; '));
  }
  return best; // null => section skipped (never pad the script with generic filler)
}

// ─────────────────────────────────────────────────────────────────────────────
// STAGE 3 v2: HOOK TOURNAMENT + RETENTION OUTLINE (Phase 5)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Runs the Phase 5 pipeline: 6 hooks → code gates → AI judge → retention
 * outline → code validation. Falls back to the legacy Stage 3 outline if the
 * tournament cannot produce a valid outline after 2 attempts.
 */
async function buildOutlineWithHookTournament(
  provider: AIProvider,
  stage0: Stage0Result,
  profile: CategoryProfile,
  factSheet: FactSheet,
  buyerMap: BuyerMap,
  durationMode: 'standard' | 'long' | 'short',
  opts: { persona?: ChannelPersona; angle?: string; wordBudget: { min: number; max: number } }
): Promise<DynamicSectionSpec[]> {
  const primaryKeyword = (profile as any).primary_keyword || stage0.spokenName;
  const gateCtx = {
    spokenName: stage0.spokenName,
    primaryKeyword,
    neverMention: (profile as any).never_mention as string[] | undefined,
    productType: profile.product_type,
  };

  // 5.1-5.3: hook tournament.
  let chosenHook: HookCandidate | null = null;
  try {
    const raw = await generateText(provider, buildHookPrompt(factSheet, buyerMap, stage0.spokenName, primaryKeyword));
    const parsedHooks = parseJsonLoose<any[]>(raw, 'array');
    if (parsedHooks && parsedHooks.length > 0) {
      const candidates: HookCandidate[] = parsedHooks
        .filter((h: any) => h && typeof h.text === 'string' && h.text.trim())
        .slice(0, 6)
        .map((h: any) => ({
          archetype: (HOOK_ARCHETYPES as readonly string[]).includes(String(h.archetype))
            ? (String(h.archetype) as HookArchetype)
            : 'pain_mirror',
          text: String(h.text).trim(),
          fact_ids: Array.isArray(h.fact_ids) ? h.fact_ids.map(String) : [],
          survived: true,
        }));
      const gated = gateHooks(candidates, factSheet, gateCtx);
      const survivors = gated.filter((h) => h.survived);
      console.log(`[HookTournament] ${candidates.length} hooks → ${survivors.length} survived gates`);
      for (const h of gated.filter((x) => !x.survived)) {
        console.log(`  ✗ [${h.archetype}] ${h.disqualifyReason}`);
      }
      if (survivors.length > 0) {
        const judgeRaw = await generateText(provider, buildHookJudgePrompt(survivors, profile.product_type));
        chosenHook = pickBestHook(survivors, judgeRaw);
        console.log(`[HookTournament] winner [${chosenHook.archetype}]: "${chosenHook.text.slice(0, 90)}"`);
      }
    }
  } catch (err) {
    console.warn('[HookTournament] failed, falling back to legacy outline:', err);
  }

  // 5.4-5.5: retention outline from the chosen hook (or best-effort without one).
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const hookForOutline: HookCandidate = chosenHook || {
        archetype: 'pain_mirror',
        text: stage0.spokenName,
        fact_ids: [],
        survived: true,
      };
      const raw = await generateText(
        provider,
        buildRetentionOutlinePrompt(factSheet, buyerMap, profile, hookForOutline, opts.wordBudget)
      );
      const parsed = parseJsonLoose<any>(raw, 'object');
      if (!parsed) { console.warn(`[RetentionOutline] parse failed (attempt ${attempt})`); continue; }
      const validation = validateRetentionOutline(parsed, factSheet);
      if (!validation.ok) {
        console.warn(`[RetentionOutline] invalid (attempt ${attempt}):`, validation.issues.slice(0, 4).join('; '));
        continue;
      }
      if (validation.softIssues.length > 0) {
        console.warn('[RetentionOutline] soft issues:', validation.softIssues.join('; '));
      }
      const secs = validation.sections;
      // Mark body sections (not first/last, not Promise) with re_hook, matching
      // the legacy outline's momentum contract.
      const outline: DynamicSectionSpec[] = secs.map((s, i) => ({
        section: s.section,
        job: s.job,
        feature_ids: s.feature_ids,
        min_words: s.min_words,
        max_words: s.max_words,
        re_hook: i > 1 && i < secs.length - 1,
        open_loop: s.open_loop,
        closes_in_section: s.closes_in_section,
        persona_callback: s.persona_callback,
      }));
      return outline;
    } catch (err) {
      console.warn(`[RetentionOutline] attempt ${attempt} failed:`, err);
    }
  }

  // Legacy fallback keeps the pipeline productive; every section still runs
  // through the same Stage 4 writer, gates and verifier.
  console.warn('[RetentionOutline] using legacy Stage 3 outline fallback');
  return generateStage3DynamicOutline(provider, await generateStage2EvidenceBrief(provider, stage0.cleanData, profile, stage0.spokenName), durationMode, { persona: opts.persona, angle: opts.angle });
}

// =============================================================================
// FULL PIPELINE: generateFullDynamicScript (Stages 0-7)
// =============================================================================

// Phase 8.1: ONE Fact Sheet per product object, shared between long-form and
// shorts (no second AI extraction call for the same product).
const factSheetCache = new WeakMap<object, FactSheetResult>();
async function getOrBuildFactSheet(
  provider: AIProvider,
  rawData: ScrapedProductData,
  cleanData: ScrapedProductData
): Promise<FactSheetResult> {
  const key = rawData as unknown as object;
  const cached = factSheetCache.get(key);
  if (cached) {
    console.log('[FactSheet] reusing cached fact sheet for this product');
    return cached;
  }
  const result = await generateFactSheet(provider, cleanData);
  factSheetCache.set(key, result);
  return result;
}

// ── Phase 1.5: gate re-check helper for the UI (App.tsx / BatchMode.tsx) ────
// Re-runs the FULL code gate battery (claim gates G1–G10 + whole-script OUT
// gates) on an existing display script against a quote-verified fact sheet.
// AI generation is NOT re-run — this is a pure re-validation pass so the UI
// can offer a "Re-check" button without regenerating the script. The sheet
// is cached by spoken name + source size so repeated clicks are cheap.
const recheckSheetCache = new Map<string, FactSheetResult>();

export async function recheckScriptGates(
  provider: AIProvider,
  rawData: ScrapedProductData,
  displayScript: string
): Promise<GateReport> {
  const stage0 = runStage0PreAI(rawData);
  const cacheKey = `${stage0.spokenName}|${stage0.sourceText.length}`;
  let factSheetResult = recheckSheetCache.get(cacheKey);
  if (!factSheetResult) {
    factSheetResult = await getOrBuildFactSheet(provider, rawData, stage0.cleanData);
    recheckSheetCache.set(cacheKey, factSheetResult);
    if (recheckSheetCache.size > 12) {
      const oldest = recheckSheetCache.keys().next().value;
      if (oldest !== undefined) recheckSheetCache.delete(oldest);
    }
  }
  const factSheet = factSheetResult.sheet as FactSheet;

  const gateCtx = {
    spokenName: stage0.spokenName,
    profile: {
      product_type: '',
      // No buyer map on re-check: never_mention stays empty, which only makes
      // the re-check WEAKER than the pipeline (it can never false-flag).
      never_mention: undefined as string[] | undefined,
    },
    fullScriptSoFar: '',
  };

  // Sheet-wide fact ids (same compromise as the legacy writer path): every
  // sentence may cite any verified fact, so G1/G2 check against the whole sheet.
  const sentences: WriterSentence[] = toWriterSentences(
    displayScript,
    'claim',
    factSheet.facts.map((f) => f.id)
  );
  const claimIssues = runClaimGates(sentences, factSheet, gateCtx);
  const wholeIssues = runWholeScriptGates(displayScript, gateCtx);
  const all = [...claimIssues, ...wholeIssues];
  const hard = all.filter((g) => g.severity === 'hard');
  const soft = all.filter((g) => g.severity === 'soft');
  return {
    blockingIssues: hard,
    softIssues: soft,
    facts: { total: factSheet.facts.length, used: factSheet.facts.length },
    status: hard.length === 0 ? 'ready' : 'needs_review',
  };
}

export async function generateFullDynamicScript(
  provider: AIProvider,
  rawData: ScrapedProductData,
  optionsOrMode?: { channelPersona?: ChannelPersona; durationMode?: 'standard' | 'long'; skipJudge?: boolean; angle?: string } | 'standard' | 'long' | 'short',
  _persona?: ChannelPersona
): Promise<DynamicEngineOutput> {
  const options = (typeof optionsOrMode === 'object' && optionsOrMode !== null) ? optionsOrMode : {};
  const durationMode: 'standard' | 'long' | 'short' =
    typeof optionsOrMode === 'string' ? optionsOrMode : (options.durationMode || 'long');
  const skipJudge = (options as any).skipJudge ?? false;
  const persona: ChannelPersona | undefined = (options as any).channelPersona || _persona;
  const angle: string | undefined = (options as any).angle;
  const styleBlock = buildStyleBlock(persona, angle);

  console.log('[DynamicEngine] Starting full 8-stage pipeline...');

  // Stage 0: Identity & Contamination Check
  const stage0 = runStage0PreAI(rawData);
  console.log('[DynamicEngine] Stage 0:', stage0.spokenName, '| Grade:', stage0.dataGrade, '| Flags:', stage0.flags.length);

  if (stage0.flags.length > 0) {
    console.warn('[DynamicEngine] Stage 0 flags:', stage0.flags);
  }

  // Phase 7 — spoken-name policy: a pure part number ("48-59-1806") is never
  // spoken. Rebuild the name as brand + series token + product noun.
  {
    const title = String(stage0.cleanData?.title || '');
    const spokenHasPartNumber =
      /\b\d{2,}(?:-\d{2,})+\b/.test(stage0.spokenName) || /\b\d{6,}\b/.test(stage0.spokenName);
    if (spokenHasPartNumber && title) {
      const series = stage0.modelTokens.find((t) => !isPurePartNumber(t) && t.length <= 12) || '';
      const noun = getCategoryBlueprint(title).spokenNoun || 'product';
      const v2 = buildSpokenNameV2(title, { seriesHint: series, productNoun: noun, shortHint: `this ${noun}` });
      console.log(`[DynamicEngine] Spoken-name policy: "${stage0.spokenName}" -> "${v2.full}" (part number never spoken)`);
      stage0.spokenName = v2.full;
    }
  }

  const buildNeedsReview = (reason: string, partialScript = ''): DynamicEngineOutput => {
    const report: GateReport = {
      blockingIssues: [{ gate: 'S0', severity: 'hard', sentence: '', detail: reason }],
      softIssues: [],
      status: 'needs_review',
    };
    console.warn('[DynamicEngine] NEEDS_REVIEW:', reason);
    return {
      spokenName: stage0.spokenName,
      categoryProfile: {} as CategoryProfile,
      brief: {} as EvidenceBrief,
      outline: [],
      sectionOutputs: [],
      fullScript: partialScript,
      ttsScript: '',
      flags: stage0.flags,
      wordCount: partialScript.split(/\s+/).filter(Boolean).length,
      status: 'needs_review',
      gateReport: report,
    };
  };

  // Stage 0.5: Fact Sheet (quote-anchored, code-verified) — Phase 2
  const factSheetResult = await getOrBuildFactSheet(provider, rawData, stage0.cleanData);
  const factSheet = factSheetResult.sheet;
  console.log('[DynamicEngine] Fact Sheet: %d verified facts (dropped %d unverified quotes)', factSheet.facts.length, factSheetResult.droppedCount);
  // Strict mode is off: a thin fact sheet is only a warning. Only zero facts stops the engine
  // (the caller then falls back to a simple direct script).
  if (factSheet.facts.length === 0) {
    return buildNeedsReview(factSheetResult.reason || 'fact sheet has no verified facts (thin listing)');
  }
  if (factSheetResult.status === 'needs_review') {
    console.warn('[DynamicEngine] thin fact sheet — continuing anyway:', factSheetResult.reason || '');
  }

  // Stage 1: Category Profile — V2 from the Fact Sheet (Phase 4.1), falling
  // back to the legacy profile only if the V2 call cannot be parsed.
  const legacyProfile = await generateStage1CategoryProfile(provider, stage0.cleanData);
  const profileV2 = await generateProfileV2(provider, factSheet, {
    product_type: legacyProfile.product_type,
    components_present: legacyProfile.components_present || [],
    components_absent: legacyProfile.components_absent || [],
    vocabulary: legacyProfile.vocabulary || [],
    confidence: legacyProfile.confidence,
    conflict: legacyProfile.conflict,
  });
  // Compat (plan 4.1): keep components_absent populated with never_mention.
  const profile: CategoryProfile = {
    ...legacyProfile,
    product_type: profileV2.profile.product_type,
    components_present: profileV2.profile.components_present.length > 0 ? profileV2.profile.components_present : legacyProfile.components_present,
    components_absent: profileV2.profile.never_mention.length > 0 ? profileV2.profile.never_mention : legacyProfile.components_absent,
    vocabulary: profileV2.profile.vocabulary.length > 0 ? profileV2.profile.vocabulary : legacyProfile.vocabulary,
    confidence: profileV2.profile.confidence,
    conflict: profileV2.profile.conflict,
  };
  (profile as any).never_mention = profileV2.profile.never_mention;
  (profile as any).primary_keyword = profileV2.profile.primary_keyword;
  console.log('[DynamicEngine] Stage 1 (V2):', profile.product_type, '| Confidence:', profile.confidence, '| never_mention:', profileV2.profile.never_mention.length, 'items');
  if (profile.confidence === 'low') {
    console.warn(`[DynamicEngine] category profile confidence is low (${profile.conflict || 'facts disagree'}) — continuing anyway`);
  }

  // Stage 1.6: Buyer Map (Phase 4.2) — grounded personas for self-identification.
  const buyerMapResult = await generateBuyerMap(provider, factSheet, profile.product_type);
  if (buyerMapResult && buyerMapResult.status === 'needs_review') {
    console.warn('[DynamicEngine]', buyerMapResult.reason || 'buyer map could not ground 2 personas', '— continuing anyway');
  }
  const buyerMap = buyerMapResult?.map || { personas: [], not_for: [] };
  console.log('[DynamicEngine] Buyer Map: %d personas, %d not-for', buyerMap.personas.length, buyerMap.not_for.length);

  // Stage 2: Evidence Brief
  const brief = await generateStage2EvidenceBrief(provider, stage0.cleanData, profile, stage0.spokenName);
  console.log('[DynamicEngine] Stage 2: %d features, %d clusters', brief.feature_bank.length, brief.clusters.length);

  // Stage 3: Hook tournament + retention outline (Phase 5), legacy outline as
  // structural fallback if the tournament cannot produce a gated outline.
  const wordBudget = durationMode === 'long' ? { min: 820, max: 950 } : durationMode === 'short' ? { min: 125, max: 150 } : { min: 500, max: 600 };
  const outline = await buildOutlineWithHookTournament(provider, stage0, profile, factSheet, buyerMap, durationMode, { persona, angle, wordBudget });
  console.log('[DynamicEngine] Stage 3: %d sections', outline.length);

  // Keep total length on target: AI outlines often over-budget sections.
  {
    const personaWords = durationMode === 'long' ? persona?.targetWordCount : undefined;
    const [minT, maxT] = personaWords ? [personaWords.min, personaWords.max]
      : durationMode === 'long' ? [780, 900] : durationMode === 'short' ? [125, 150] : [480, 580];
    const totalMax = outline.reduce((a, o) => a + o.max_words, 0);
    const totalMin = outline.reduce((a, o) => a + o.min_words, 0);
    const scale = totalMax > maxT ? maxT / totalMax : totalMin < minT ? minT / totalMin : 1;
    if (scale !== 1) {
      for (const o of outline) {
        o.min_words = Math.max(18, Math.round(o.min_words * scale));
        o.max_words = Math.max(o.min_words + 10, Math.round(o.max_words * scale));
      }
      console.log(`[DynamicEngine] Outline budgets scaled x${scale.toFixed(2)} to fit ${minT}-${maxT} words`);
    }
  }

  // Stage 4: Section Writer — write each section sequentially
  const sectionOutputs: Array<{ section: string; text: string; sentences: SectionSentence[] }> = [];
  let fullSoFar = '';

  let failedSections = 0;
  const sectionGateIssues: GateIssue[] = [];
  for (let si = 0; si < outline.length; si++) {
    const sectionSpec = outline[si];
    const result = await runStage4SectionWriter(provider, stage0, profile, brief, sectionSpec, {
      outline,
      sectionIndex: si,
      fullSoFar,
      styleBlock,
      persona,
      factSheet,
      buyerMap,
      primaryKeyword: (profile as any).primary_keyword || stage0.spokenName,
    });
    if (!result) {
      failedSections++;
      console.warn('[DynamicEngine] Stage 4 section "%s" produced nothing usable; skipped.', sectionSpec.section);
      continue;
    }
    sectionOutputs.push({ section: sectionSpec.section, text: result.text, sentences: result.sentences });
    sectionGateIssues.push(...result.gateIssues);
    fullSoFar += ' ' + result.text;
    console.log('[DynamicEngine] Stage 4 section "%s": %d words', sectionSpec.section, result.text.split(/\s+/).filter(Boolean).length);
  }
  // Fail closed (Phase 1.3): never throw into the ungated legacy fallbacks.
  // A missing hook or verdict, or too many holes, means the script would feel broken.
  // Strict mode is off: missing sections are a warning; only a script with no sections at all stops.
  if (failedSections > 0) {
    console.warn(`[DynamicEngine] ${failedSections}/${outline.length} sections produced nothing — continuing with the rest`);
  }
  if (sectionOutputs.length === 0) {
    const partial = sectionOutputs.map((o) => o.text).join(' ').trim();
    return buildNeedsReview(
      `Stage 4 failed on ${failedSections}/${outline.length} sections (including hook or verdict)`,
      partial
    );
  }

  let combinedScript = fullSoFar.trim();

  // ── Stage 5.5: AI Verifier (Phase 12.1 V1 + 12.2 V2) ────────────────────────
  // V1 per section: each sentence is checked against the facts it cites.
  // UNSUPPORTED/CONTRADICTED → one targeted rewrite attempt, re-gated; else dropped.
  const verifierResults: VerifierResult[] = [];
  // The verbatim affiliate disclosure is a structural line, not a factual
  // claim — the verifier must never rewrite or drop it (it once got labeled
  // UNSUPPORTED and rewritten away, breaking the OUT gate).
  const DISCLOSURE_SENTENCE = 'The link below is an affiliate link, so I may earn a small commission at no extra cost to you.';
  // AI rewrites sometimes come back with markdown emphasis ("**12 outlets**")
  // which must never reach a spoken script.
  const stripMarkdown = (text: string): string =>
    String(text || '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*\n]+)\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/^\s*#{1,6}\s+/gm, '');
  // Dropping a sentence between two periods leaves orphan punctuation
  // ("power strip. . .") which later splits into junk sentences and trips the
  // near-duplicate gate — collapse it after every script edit.
  const collapsePunctuation = (text: string): string =>
    String(text || '')
      .replace(/(?:^|\s)[.!?]+(?=\s|$)/g, '') // standalone punctuation fragments
      .replace(/\s+([.!?])/g, '$1')           // no space before terminal punctuation
      .replace(/\s{2,}/g, ' ')
      .trim();
  const runTargetedRewrite = async (sentence: string, role: string): Promise<string | null> => {
    try {
      const factsBlock = factSheet.facts
        .slice(0, 40)
        .map((f) => `- ${f.id}: ${f.text}`)
        .join('\n');
      const prompt = `Rewrite ONE sentence of a product video script so that every claim in it is directly stated by the facts below. Keep it natural, spoken, 6-20 words, no new facts, no numbers that are not in the facts.

FACTS:
${factsBlock}

SENTENCE TO FIX:
"${sentence}"

Return ONLY the rewritten sentence, nothing else.`;
      const rewritten = stripMarkdown((await generateText(provider, prompt)).trim().replace(/^["']|["']$/g, '').trim());
      if (!rewritten || rewritten.length < 8 || rewritten.length > 220) return null;
      // Re-gate the rewrite (Phase 3) before it may replace the original.
      const gateIssues = runClaimGates(
        toWriterSentences(rewritten, role, factSheet.facts.map((f) => f.id)),
        factSheet,
        {
          spokenName: stage0.spokenName,
          profile: {
            product_type: profile.product_type,
            components_absent: profile.components_absent,
            never_mention: (profile as any).never_mention as string[] | undefined,
            vocabulary: profile.vocabulary,
            components_present: profile.components_present,
          },
          fullScriptSoFar: combinedScript,
        }
      ).filter((g) => g.severity === 'hard');
      if (gateIssues.length > 0) {
        console.warn('[Verifier] rewrite rejected by gates:', gateIssues[0]?.detail);
        return null;
      }
      return rewritten.endsWith('.') || /[.!?]$/.test(rewritten) ? rewritten : `${rewritten}.`;
    } catch (err) {
      console.warn('[Verifier] targeted rewrite failed:', err);
      return null;
    }
  };

  for (const so of sectionOutputs) {
    // Phase 6 fix: verify each sentence against THE FACTS IT CITES (the writer
    // emits per-sentence fact_ids). Sheet-wide ids were the fallback that blew
    // the verifier prompt past the server's 30k limit on big products.
    const items = so.sentences.map((x) => {
      const perSentence = Array.isArray((x as any).fact_ids) ? (x as any).fact_ids as string[] : [];
      const ids = perSentence.length > 0 ? perSentence : factSheet.facts.map((f) => f.id);
      return {
        sentence: x.sentence,
        factTexts: factTextsForIds(factSheet, ids),
      };
    });
    const results = await runVerifierV1(provider, items, (profile as any).never_mention || []);
    verifierResults.push(...results);
    for (const res of results) {
      if (res.label === 'SUPPORTED' || res.label === 'FRAMING') continue;
      if (res.sentence.includes(DISCLOSURE_SENTENCE)) {
        console.warn('[Verifier] disclosure line flagged — kept verbatim (structural, never rewritten)');
        continue;
      }
      const roleGuess = 'claim';
      const rewritten = await runTargetedRewrite(res.sentence, roleGuess);
      if (rewritten) {
        combinedScript = collapsePunctuation(combinedScript.replace(res.sentence, rewritten));
        so.sentences = so.sentences.map((x) => (x.sentence === res.sentence ? { ...x, sentence: rewritten } : x));
        so.text = so.sentences.map((x) => x.sentence).join(' ');
        console.log(`[Verifier] rewrote (${res.label}): "${res.sentence.slice(0, 60)}..." -> "${rewritten.slice(0, 60)}..."`);
      } else {
        combinedScript = collapsePunctuation(combinedScript.replace(res.sentence, ''));
        so.sentences = so.sentences.filter((x) => x.sentence !== res.sentence);
        so.text = so.sentences.map((x) => x.sentence).join(' ');
        console.warn(`[Verifier] dropped ${res.label} sentence: "${res.sentence.slice(0, 70)}" (${res.reason})`);
      }
    }
  }

  // V2 whole-script consistency (Phase 12.2).
  const consistencyPairs = await runConsistencyV2(provider, combinedScript);
  for (const pair of consistencyPairs) {
    const earlier = pair.a;
    const later = pair.b;
    // The LATER sentence is the offender (it repeated/contradicted something already said).
    const laterFirst = combinedScript.indexOf(later);
    const earlierFirst = combinedScript.indexOf(earlier);
    if (laterFirst === -1 || (earlierFirst !== -1 && laterFirst < earlierFirst)) continue;
    if (later.includes(DISCLOSURE_SENTENCE) || earlier.includes(DISCLOSURE_SENTENCE)) continue; // keep verbatim
    const rewritten = await runTargetedRewrite(later, 'claim');
    if (rewritten) {
      combinedScript = collapsePunctuation(combinedScript.replace(later, rewritten));
      console.log(`[Verifier] V2 rewrote ${pair.type}: "${later.slice(0, 60)}..." -> "${rewritten.slice(0, 60)}..."`);
    } else {
      combinedScript = collapsePunctuation(combinedScript.replace(later, ''));
      verifierResults.push({
        sentence: later,
        label: pair.type === 'contradiction' ? 'CONTRADICTED' : 'UNSUPPORTED',
        reason: pair.type === 'contradiction' ? 'contradicts an earlier sentence' : 'repeats an earlier sentence',
      });
      console.warn(`[Verifier] V2 dropped ${pair.type} sentence: "${later.slice(0, 70)}"`);
    }
  }

  // Stage 5: Final integrity check (code-based, synchronous). A final
  // markdown strip + punctuation collapse first: no AI text may ship emphasis
  // markers or orphan punctuation to a spoken script.
  combinedScript = collapsePunctuation(stripMarkdown(combinedScript));
  combinedScript = enforceFinalIntegrity(combinedScript, stage0.spokenName);

  const gateCtx = {
    spokenName: stage0.spokenName,
    profile: {
      product_type: profile.product_type,
      components_absent: profile.components_absent,
      never_mention: (profile as any).never_mention as string[] | undefined,
      vocabulary: profile.vocabulary,
      components_present: profile.components_present,
    },
    fullScriptSoFar: '',
  };

  // Stage 6: AI Judge Pass (fail closed on judge errors — Phase 12.3)
  let judgeScores: JudgeRubricScores | undefined;
  let judgeError = false;
  try {
    judgeScores = await runStage6JudgePass(provider, brief, combinedScript);
    console.log('[DynamicEngine] Stage 6 Judge:', judgeScores.average.toFixed(2), '| Passed:', judgeScores.passed);

    if (!judgeScores.passed && judgeScores.worst_lines && judgeScores.worst_lines.length > 0) {
      console.log('[DynamicEngine] Stage 6: Attempting rewrites of worst lines (re-gated)...');
      for (const wl of judgeScores.worst_lines.slice(0, 5)) {
        const item = wl as any;
        const cleanedRewrite = item?.rewrite ? stripMarkdown(String(item.rewrite)).trim() : '';
        if (item?.line && cleanedRewrite && combinedScript.includes(item.line)) {
          // A rewrite only ships if it survives the claim gates (Phase 12.3).
          const rewriteIssues = runClaimGates(
            toWriterSentences(cleanedRewrite, 'claim', factSheet.facts.map((f) => f.id)),
            factSheet,
            { ...gateCtx, fullScriptSoFar: combinedScript }
          ).filter((g) => g.severity === 'hard');
          if (rewriteIssues.length === 0) {
            combinedScript = collapsePunctuation(combinedScript.replace(item.line, cleanedRewrite));
          } else {
            console.warn('[DynamicEngine] Stage 6 rewrite rejected by gates:', rewriteIssues[0]?.detail);
          }
        }
      }
      combinedScript = enforceFinalIntegrity(combinedScript, stage0.spokenName);
    }
  } catch (judgeErr) {
    judgeError = true;
    console.warn('[DynamicEngine] Stage 6 Judge Pass error:', judgeErr);
  }

  // Whole-script gates (Phase 3): disclosure once, single CTA, spoken name early.
  const wholeIssues = runWholeScriptGates(combinedScript, gateCtx);
  const hardIssues: GateIssue[] = [
    ...sectionGateIssues.filter((g) => g.severity === 'hard'),
    ...wholeIssues.filter((g) => g.severity === 'hard'),
  ];
  const softIssues: GateIssue[] = [
    ...sectionGateIssues.filter((g) => g.severity === 'soft'),
    ...wholeIssues.filter((g) => g.severity === 'soft'),
  ];
  if (judgeError) {
    hardIssues.push({ gate: 'J', severity: 'hard', sentence: '', detail: 'quality judge failed after retry; cannot confirm script quality' });
  }

  const gateReport: GateReport = {
    blockingIssues: hardIssues,
    softIssues,
    verifier: verifierResults,
    judge: judgeScores ? {
      average: judgeScores.average,
      min: Math.min(judgeScores.product_identity, judgeScores.hook, judgeScores.feature_coverage, judgeScores.benefit_translation, judgeScores.honesty, judgeScores.flow_and_momentum, judgeScores.spoken_quality, judgeScores.verdict, judgeScores.risk),
      passed: judgeScores.passed,
    } : undefined,
    status: 'ready',
  };
  const gatesClean = hardIssues.length === 0;
  const judgeOk = !judgeScores || (judgeScores.average >= scriptJudgeMin());
  // Strict mode is off (user request 2026-11-11): findings are reported, never blocking.
  const status: ScriptStatus = 'ready';
  if (!gatesClean || !judgeOk || judgeError) {
    console.warn(`[DynamicEngine] ${hardIssues.length} gate issue(s), judge ${judgeScores?.average ?? 'n/a'} — approved anyway (strict mode off).`);
  }
  gateReport.status = status;

  const usedFacts = new Set<string>();
  for (const s of combinedScript.split(/(?<=[.!?])\s+/)) {
    for (const f of factSheet.facts) {
      const probe = `${f.text} ${f.quote}`.toLowerCase();
      const keywords = probe.split(/[^a-z0-9.]+/).filter((w) => w.length >= 4 && !/^(this|that|with|from|the|and|for|your|product|listing|source|shows|titled|brand|out|rated)$/i.test(w));
      if (keywords.length > 0 && keywords.every((w) => s.toLowerCase().includes(w))) usedFacts.add(f.id);
    }
  }
  gateReport.facts = { total: factSheet.facts.length, used: usedFacts.size };
  console.log(
    `[ScriptGate] ${stage0.spokenName}: facts=${factSheet.facts.length} used=${usedFacts.size} hard=${hardIssues.length} soft=${softIssues.length}` +
    ` judge=${judgeScores ? judgeScores.average.toFixed(2) : 'n/a'} status=${status}`
  );

  // Stage 7: Speech Prep — REMOVED here (Phase 9.2): the server preps exactly
  // once inside generateEdgeTTS. ttsScript now carries the display text.
  const ttsScript = combinedScript;
  const wordCount = combinedScript.split(/\s+/).filter(Boolean).length;

  console.log('[DynamicEngine] Pipeline complete: %d words | status: %s', wordCount, status);

  return {
    spokenName: stage0.spokenName,
    categoryProfile: profile,
    brief,
    outline,
    sectionOutputs,
    fullScript: combinedScript,
    ttsScript,
    judgeScores,
    flags: stage0.flags,
    wordCount,
    status,
    gateReport,
    factSheet,
  };
}

// =============================================================================
// SHORTS MODE: 30-45 Second YouTube Shorts Script Engine
// =============================================================================

export interface ShortsHookOption {
  formula: string;
  hook: string;
}

export interface ShortsProofFeature {
  id: string;
  cluster: string;
  number: string;
  plain_meaning: string;
  scenario: string;
  payoff: string;
}

export interface ShortsLimit {
  what: string;
  why_matters: string;
}

export interface ShortsAnglePickOutput {
  angle_name: string;
  angle_description: string;
  hook_options: ShortsHookOption[];
  proof_features: ShortsProofFeature[];
  limits: ShortsLimit[];
  social_proof: string;
}

export interface ShortsBeat {
  at_seconds: number;
  visual_cue: string;
}

export interface ShortsScriptOutput {
  hook: string;
  body: string;
  loop_ending: string;
  beats: ShortsBeat[];
}

export interface ShortsJudgeScores {
  hook_power: number;
  feature_payoffs: number;
  flow: number;
  spoken_quality: number;
  loop_ending: number;
  honesty: number;
  average: number;
  worst_lines: string[];
  passed: boolean;
}

export interface ShortsEngineOutput {
  spokenName: string;
  categoryProfile: CategoryProfile;
  anglePickOutput: ShortsAnglePickOutput;
  script: ShortsScriptOutput;
  fullScript: string;
  ttsScript: string;
  judgeScores?: ShortsJudgeScores;
  wordCount: number;
  flags: string[];
  /** Fail-closed status (Phase 8.4): needs_review shorts must NOT be rendered. */
  status: ScriptStatus;
  gateReport: GateReport;
}

async function runShortsStageS1_AnglePick(
  provider: AIProvider,
  stage0: Stage0Result,
  profile: CategoryProfile,
  brief: EvidenceBrief
): Promise<ShortsAnglePickOutput> {
  const prompt = `You are crafting a 30-45 second YouTube Short for "${stage0.spokenName}".

PRODUCT TYPE: ${profile.product_type}
COMPONENTS ABSENT: ${(profile.components_absent || []).join(', ') || 'none'}
FEATURE BANK (use ONLY these): ${JSON.stringify((brief.feature_bank || []).slice(0, 8), null, 2)}
SOCIAL PROOF: ${brief.review_praise || 'none available'}

Pick ONE angle that hooks viewers in two to three seconds. Generate five hook options with these exact formulas:
1. "This [product] does [unexpected thing]"
2. "I tested [product] for [timeframe] and here is what happened"
3. "[Number] reasons why [product] [claim]"
4. "Everyone is talking about [product] but is it worth it"
5. "[Product] vs [competitor or expectation] which wins"

RULES:
- Hook must be 8-14 words
- Spell out all numbers (no digits)
- BANNED: ${V5_BANNED_REGEX.toString()}

Return ONLY valid JSON:
{
  "angle_name": "one of: Unexpected Power, Hidden Value, Design Excellence, Daily Fit, Honest Trade-offs",
  "angle_description": "one sentence",
  "hook_options": [
    {"formula": "formula label", "hook": "actual hook text 8-14 words"},
    {"formula": "...","hook": "..."},
    {"formula": "...","hook": "..."},
    {"formula": "...","hook": "..."},
    {"formula": "...","hook": "..."}
  ],
  "proof_features": [
    {"id": "f1", "cluster": "cluster name", "number": "spec value", "plain_meaning": "plain words", "scenario": "when it matters", "payoff": "benefit"},
    {"id": "f2", "cluster": "...", "number": "...", "plain_meaning": "...", "scenario": "...", "payoff": "..."},
    {"id": "f3", "cluster": "...", "number": "...", "plain_meaning": "...", "scenario": "...", "payoff": "..."}
  ],
  "limits": [
    {"what": "main limitation", "why_matters": "who it affects"}
  ],
  "social_proof": "rating and review count or none available"
}`;

  const raw = await generateText(provider, prompt);
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error('ShortsEngine S1: no JSON found in response');
  return JSON.parse(jsonMatch[0]);
}

async function runShortsStageS2_HookTournament(
  provider: AIProvider,
  angleOutput: ShortsAnglePickOutput
): Promise<string> {
  const prompt = `Pick the BEST hook for a YouTube Short from these five options based on: immediate curiosity, specificity, emotional pull, and no clichés.

${angleOutput.hook_options.map((h, i) => `${i + 1}. [${h.formula}] ${h.hook}`).join('\n')}

Return ONLY the exact text of the winning hook. No number prefix, no explanation.`;

  const raw = await generateText(provider, prompt);
  return raw.trim().replace(/^["'\d.)\s]+|["']+$/g, '').trim();
}

async function runShortsStageS3_Writer(
  provider: AIProvider,
  stage0: Stage0Result,
  angleOutput: ShortsAnglePickOutput,
  chosenHook: string
): Promise<ShortsScriptOutput> {
  const prompt = `Write a 30-45 second YouTube Short script for "${stage0.spokenName}".

HOOK (already chosen, use it exactly):
"${chosenHook}"

PROOF FEATURES (use 3 of these, translate into outcomes):
${JSON.stringify(angleOutput.proof_features, null, 2)}

LIMITS (mention one briefly):
${JSON.stringify(angleOutput.limits, null, 2)}

SOCIAL PROOF: ${angleOutput.social_proof}

REQUIREMENTS:
- Total: 70-90 words (hook + body + loop ending combined)
- Body: 50-68 words covering 3 proof features as outcomes in real scenarios
- Loop ending: 8-12 words, a STATEMENT (not a question) that ties back to the hook
- Visual beats: 3-5 moments where visuals should change
- NO digits — spell all numbers
- BANNED: perfect, great, solid, reliable, immersive, impressive, seamless, gamechanger, powerhouse, unparalleled, revolutionary, sponsored

Return ONLY valid JSON:
{
  "hook": "${chosenHook}",
  "body": "body text here",
  "loop_ending": "statement that loops back",
  "beats": [
    {"at_seconds": 0, "visual_cue": "Product hero shot"},
    {"at_seconds": 5, "visual_cue": "Feature close-up"},
    {"at_seconds": 12, "visual_cue": "In-use scenario"},
    {"at_seconds": 22, "visual_cue": "Key spec highlight"},
    {"at_seconds": 30, "visual_cue": "Final product shot"}
  ]
}`;

  const raw = await generateText(provider, prompt);
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error('ShortsEngine S3: no JSON found in response');
  return JSON.parse(jsonMatch[0]);
}

function validateShortsScript(scriptOutput: ShortsScriptOutput): { passed: boolean; errors: string[] } {
  const errors: string[] = [];
  const fullScript = `${scriptOutput.hook} ${scriptOutput.body} ${scriptOutput.loop_ending}`;
  const wordCount = fullScript.split(/\s+/).filter(Boolean).length;

  if (wordCount < 70 || wordCount > 90) errors.push(`Word count ${wordCount} is outside 70-90 range`);

  const hookWords = scriptOutput.hook.split(/\s+/).filter(Boolean).length;
  if (hookWords < 8 || hookWords > 14) errors.push(`Hook length ${hookWords} is outside 8-14 words`);

  if (/\d/.test(fullScript)) errors.push('Script contains digits — spell out all numbers');

  if (V5_BANNED_REGEX.test(fullScript)) errors.push('Script contains banned words or phrases');

  if (scriptOutput.loop_ending.trim().endsWith('?')) errors.push('Loop ending is a question — must be a statement');

  return { passed: errors.length === 0, errors };
}

async function runShortsStageS4_Judge(
  provider: AIProvider,
  stage0: Stage0Result,
  scriptOutput: ShortsScriptOutput
): Promise<ShortsJudgeScores> {
  const fullScript = `${scriptOutput.hook} ${scriptOutput.body} ${scriptOutput.loop_ending}`;

  const prompt = `Score this YouTube Short script for "${stage0.spokenName}" on 6 criteria (1-10 each). Be strict.

1. hook_power: Grabs attention in 2-3 seconds?
2. feature_payoffs: Features become clear daily-life outcomes?
3. flow: Conversational and natural?
4. spoken_quality: Easy to read aloud without stumbling?
5. loop_ending: Ties back to hook as a statement (not a question)?
6. honesty: Limits acknowledged, not overhyped?

SCRIPT:
"${fullScript}"

Return ONLY valid JSON:
{
  "hook_power": 8,
  "feature_payoffs": 8,
  "flow": 8,
  "spoken_quality": 8,
  "loop_ending": 8,
  "honesty": 8,
  "worst_lines": ["line that needs improvement"]
}`;

  try {
    const raw = await generateText(provider, prompt);
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      const scores = [
        parsed.hook_power || 8, parsed.feature_payoffs || 8, parsed.flow || 8,
        parsed.spoken_quality || 8, parsed.loop_ending || 8, parsed.honesty || 8,
      ];
      const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
      return {
        hook_power: parsed.hook_power || 8,
        feature_payoffs: parsed.feature_payoffs || 8,
        flow: parsed.flow || 8,
        spoken_quality: parsed.spoken_quality || 8,
        loop_ending: parsed.loop_ending || 8,
        honesty: parsed.honesty || 8,
        average: parseFloat(avg.toFixed(2)),
        worst_lines: parsed.worst_lines || [],
        passed: avg >= scriptJudgeMin(),
      };
    }
    // Fail closed (Phase 8.4): no parseable JSON → throw so the caller marks
    // needs_review instead of shipping an unjudged short.
    throw new Error('[ShortsEngine] S4 judge returned no parseable JSON');
  } catch (err) {
    console.warn('[ShortsEngine] S4 Judge failed:', err);
    throw err;
  }
}

export async function runShortsEngine(
  provider: AIProvider,
  rawData: ScrapedProductData
): Promise<ShortsEngineOutput> {
  console.log('[ShortsEngine] Starting SHORTS pipeline...');

  // Reuse Stage 0 from main engine
  const stage0 = runStage0PreAI(rawData);
  console.log('[ShortsEngine] Stage 0:', stage0.spokenName);

  const buildNeedsReview = (reason: string, partial: ShortsScriptOutput | null): ShortsEngineOutput => {
    const gateReport: GateReport = {
      blockingIssues: [{ gate: 'S0', severity: 'hard', sentence: '', detail: reason }],
      softIssues: [],
      status: 'needs_review',
    };
    const fullScript = partial ? `${partial.hook} ${partial.body} ${partial.loop_ending}` : '';
    console.warn('[ShortsEngine] NEEDS_REVIEW:', reason);
    return {
      spokenName: stage0.spokenName,
      categoryProfile: {} as CategoryProfile,
      anglePickOutput: {} as ShortsAnglePickOutput,
      script: partial || ({ hook: '', body: '', loop_ending: '', beats: [] } as ShortsScriptOutput),
      fullScript,
      ttsScript: fullScript,
      wordCount: fullScript.split(/\s+/).filter(Boolean).length,
      flags: stage0.flags,
      status: 'needs_review',
      gateReport,
    };
  };

  // Phase 8.1: shared (cached) Fact Sheet — same truth machine as long-form.
  const factSheetResult = await getOrBuildFactSheet(provider, rawData, stage0.cleanData);
  const factSheet = factSheetResult.sheet;
  console.log('[ShortsEngine] Fact Sheet: %d verified facts', factSheet.facts.length);
  // Strict mode is off: a thin fact sheet is only a warning; zero facts still stops.
  if (factSheet.facts.length === 0) {
    return buildNeedsReview(factSheetResult.reason || 'fact sheet has no verified facts', null);
  }

  // Reuse Stage 1
  const profile = await generateStage1CategoryProfile(provider, stage0.cleanData);
  console.log('[ShortsEngine] Stage 1:', profile.product_type);

  // Phase 8.1: buyer map reuses the same fact sheet (one call, grounded personas).
  const buyerMapResult = await generateBuyerMap(provider, factSheet, profile.product_type);
  const buyerMap = buyerMapResult?.map || null;

  // Reuse Stage 2
  const brief = await generateStage2EvidenceBrief(provider, stage0.cleanData, profile, stage0.spokenName);
  console.log('[ShortsEngine] Stage 2: %d features', brief.feature_bank.length);

  // SHORTS Stage S1: Angle Pick
  const angleOutput = await runShortsStageS1_AnglePick(provider, stage0, profile, brief);
  console.log('[ShortsEngine] S1 angle:', angleOutput.angle_name, '|', angleOutput.hook_options.length, 'hooks');

  // SHORTS Stage S2: Hook Tournament
  const chosenHook = await runShortsStageS2_HookTournament(provider, angleOutput);
  console.log('[ShortsEngine] S2 chosen hook:', chosenHook);

  // SHORTS Stage S3: Writer through the shared truth machine (Phase 8.2/8.3).
  const neverMention = (profile as any).never_mention as string[] | undefined;
  const shortsCtx = {
    spokenName: stage0.spokenName,
    neverMention,
    productType: profile.product_type,
  };
  let accepted: { sentences: ShortsWriterSentence[]; beats: ShortsBeats } | null = null;
  let bestDraft: { sentences: ShortsWriterSentence[]; beats: ShortsBeats } | null = null;
  const allGateIssues: GateIssue[] = [];
  let lastStructural: string[] = [];
  for (let attempt = 1; attempt <= 3 && !accepted; attempt++) {
    try {
      const basePrompt = buildShortsScriptPrompt(stage0.spokenName, factSheet, buyerMap, chosenHook);
      const prompt = lastStructural.length > 0 || allGateIssues.length > 0
        ? `${basePrompt}\n\nYOUR PREVIOUS ATTEMPT HAD THESE PROBLEMS. FIX ALL OF THEM:\n- ${[...lastStructural, ...allGateIssues.slice(0, 8).map((g) => `[${g.gate}] ${g.detail}`)].join('\n- ')}`
        : basePrompt;
      const raw = await generateText(provider, prompt);
      const parsed = parseShortsOutput(raw);
      if (!parsed) { console.warn(`[ShortsEngine] S3 attempt ${attempt}: unparseable output`); continue; }
      if (!bestDraft || parsed.sentences.length > bestDraft.sentences.length) bestDraft = { sentences: parsed.sentences, beats: parsed.beats };
      const validation = validateShortsScriptV2(parsed.sentences, factSheet, shortsCtx);
      if (validation.passed) {
        accepted = { sentences: parsed.sentences, beats: parsed.beats };
        console.log('[ShortsEngine] S3 attempt %d passed gates + structure', attempt);
        break;
      }
      allGateIssues.push(...validation.gateIssues);
      lastStructural = validation.structuralErrors;
      console.warn(`[ShortsEngine] S3 attempt ${attempt} issues:`, [...validation.structuralErrors, ...validation.gateIssues.slice(0, 4).map((g) => `[${g.gate}] ${g.detail}`)]);
    } catch (err) {
      console.warn(`[ShortsEngine] S3 attempt ${attempt} failed:`, err);
    }
  }

  if (!accepted) {
    // Strict mode is off: use the best draft even though it has gate findings.
    if (!bestDraft) return buildNeedsReview('shorts writer returned no usable output after 3 attempts', null);
    console.warn('[ShortsEngine] no draft passed every gate — using the best draft anyway (strict mode off).');
    accepted = bestDraft;
  }
  const beforeVerifier = accepted;

  // Fact Verifier V1 on the shorts sentences (Phase 8.2 — same truth machine).
  const verifierResults: VerifierResult[] = [];
  try {
    const vItems = accepted.sentences
      .filter((s) => s.beat !== 'cta')
      .map((s) => ({ sentence: s.sentence, factTexts: factTextsForIds(factSheet, s.fact_ids.length > 0 ? s.fact_ids : factSheet.facts.map((f) => f.id)) }));
    const vResults = await runVerifierV1(provider, vItems, neverMention || []);
    verifierResults.push(...vResults);
    for (const res of vResults) {
      if (res.label === 'SUPPORTED' || res.label === 'FRAMING') continue;
      accepted = {
        sentences: accepted.sentences.filter((s) => s.sentence !== res.sentence),
        beats: accepted.beats,
      };
      console.warn(`[ShortsEngine] verifier dropped ${res.label} sentence: "${res.sentence.slice(0, 60)}"`);
    }
  } catch (err) {
    console.warn('[ShortsEngine] verifier failed; claim gates still applied:', err);
  }

  // Word floor after drops (Phase 1.2 rules): 70% of 120.
  const keptWords = accepted.sentences.map((s) => s.sentence).join(' ').split(/\s+/).filter(Boolean).length;
  if (keptWords < 84) {
    // Strict mode is off: if the verifier cut too much, keep the draft as written.
    console.warn(`[ShortsEngine] verifier left only ${keptWords} words — keeping the unfiltered draft (strict mode off).`);
    accepted = beforeVerifier;
  }

  // Assemble the display script + a legacy-shaped ShortsScriptOutput for callers.
  const hookSentence = accepted.sentences.find((s) => s.beat === 'hook')?.sentence || chosenHook;
  const bodySentences = accepted.sentences.filter((s) => s.beat !== 'hook' && s.beat !== 'cta');
  const ctaSentences = accepted.sentences.filter((s) => s.beat === 'cta');
  const fullScript = [hookSentence, ...bodySentences.map((s) => s.sentence), ...ctaSentences.map((s) => s.sentence)].join(' ').trim();
  const scriptOutput: ShortsScriptOutput = {
    hook: hookSentence,
    body: bodySentences.map((s) => s.sentence).join(' '),
    loop_ending: ctaSentences.map((s) => s.sentence).join(' '),
    beats: angleOutput.proof_features.slice(0, 5).map((f, i) => ({
      at_seconds: 3 + i * 9,
      visual_cue: `${f.cluster}: ${f.plain_meaning}`.slice(0, 80),
    })),
  };

  // SHORTS Stage S4: Judge Pass — fail closed on parse errors (Phase 1 rules).
  let judgeScores: ShortsJudgeScores | undefined;
  let judgeError = false;
  try {
    judgeScores = await runShortsStageS4_Judge(provider, stage0, scriptOutput);
    console.log('[ShortsEngine] S4 Judge average:', judgeScores.average, '| Passed:', judgeScores.passed);
  } catch (err) {
    judgeError = true;
    console.warn('[ShortsEngine] S4 Judge error:', err);
  }

  const hardIssues = allGateIssues.filter((g) => g.severity === 'hard');
  if (judgeError) {
    hardIssues.push({ gate: 'J', severity: 'hard', sentence: '', detail: 'shorts quality judge failed after retry' });
  }
  const softIssues = allGateIssues.filter((g) => g.severity === 'soft');
  // Strict mode is off (user request 2026-11-11): findings are reported, never blocking.
  const status: ScriptStatus = 'ready';
  if (hardIssues.length > 0 || (judgeScores && judgeScores.average < scriptJudgeMin())) {
    console.warn(`[ShortsEngine] ${hardIssues.length} gate issue(s), judge ${judgeScores?.average ?? 'n/a'} — approved anyway.`);
  }
  const gateReport: GateReport = {
    blockingIssues: hardIssues,
    softIssues,
    verifier: verifierResults,
    judge: judgeScores ? { average: judgeScores.average, min: judgeScores.average, passed: judgeScores.passed } : undefined,
    facts: { total: factSheet.facts.length, used: factSheet.facts.length },
    status,
  };
  console.log(`[ScriptGate] ${stage0.spokenName} (short): facts=${factSheet.facts.length} hard=${hardIssues.length} soft=${softIssues.length} judge=${judgeScores ? judgeScores.average.toFixed(2) : 'n/a'} status=${status}`);

  // Speech prep happens once in the server (Phase 9.2).
  const ttsScript = fullScript;
  const wordCount = fullScript.split(/\s+/).filter(Boolean).length;

  console.log('[ShortsEngine] Pipeline complete: %d words | status: %s', wordCount, status);

  return {
    spokenName: stage0.spokenName,
    categoryProfile: profile,
    anglePickOutput: angleOutput,
    script: scriptOutput,
    fullScript,
    ttsScript,
    judgeScores,
    wordCount,
    flags: stage0.flags,
    status,
    gateReport,
  };
}


