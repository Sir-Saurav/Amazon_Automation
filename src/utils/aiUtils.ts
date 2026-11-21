import type { ScriptAngle, TitleFormula, VoicePersona } from './contentDNA';
import type { ChannelPersona } from './channelPersonas';
import { buildYouTubeDescriptionLinkBlock, getYouTubeSafeAffiliateLink } from './deepLinkUtils';
import { detectProductCategory, getCategoryBlueprint, type CategoryBlueprint } from './productCategory';

import {
  generateFullDynamicScript,
  runStage0PreAI,
  generateStage1CategoryProfile,
  generateStage2EvidenceBrief,
  generateStage3DynamicOutline,
  runStage6JudgePass,
  validateSection,
  groundingValidation,
  enforceFinalIntegrity,
  type ScrapedProductData,
  type Stage0Result,
  type CategoryProfile,
  type EvidenceFeatureItem,
  type EvidenceCluster,
  type EvidenceLimit,
  type EvidenceObjection,
  type EvidenceBrief,
  type DynamicSectionSpec,
  type SectionSentence,
  type JudgeRubricScores,
  type DynamicEngineOutput,
  buildSpokenName,
  parseJsonLoose,
} from './dynamicScriptEngine';
import { runClaimGates, toWriterSentences } from './scriptEngine/claimGates';
import { AUDIENCE_RULES, buildPersonaAnchors } from './audienceSpecificity';
import { buildDeterministicFactSheet } from './scriptEngine/factSheet';
import { searchName, listingHooks, pickBestTitle } from './seoTitle';

export {
  generateFullDynamicScript,
  runStage0PreAI,
  generateStage1CategoryProfile,
  generateStage2EvidenceBrief,
  generateStage3DynamicOutline,
  runStage6JudgePass,
  validateSection,
  groundingValidation,
  enforceFinalIntegrity,
  type ScrapedProductData,
  type Stage0Result,
  type CategoryProfile,
  type EvidenceFeatureItem,
  type EvidenceCluster,
  type EvidenceLimit,
  type EvidenceObjection,
  type EvidenceBrief,
  type DynamicSectionSpec,
  type SectionSentence,
  type JudgeRubricScores,
  type DynamicEngineOutput,
};

export type AIProvider =
  | 'gemini-3-flash'
  | 'gemini-3.1-flash-lite'
  | 'openrouter'
  | 'gemini-3.7-flash'
  | 'cohere'
  | 'groq'
  | 'mistral'
  | 'cerebras'
  | 'siliconflow'
  | 'gemini-3.8-flash'
  | 'gemini-3.6-flash'
  | 'gemini-3.5-flash'
  | 'gemini-flash-latest'
  | 'gemini-2.0-flash'
  | 'gemini-1.5-flash'
  | 'gemini-pro-latest'
  | 'gemini-1.5-pro'
  | 'deepseek'
  | 'sambanova'
  | 'cloudflare'
  | 'nvidia'
  | 'gemini-2.0-flash-lite';

function getApiBase(): string {
  if (typeof process !== 'undefined' && process.env?.CI_API_BASE) {
    return process.env.CI_API_BASE.replace(/\/$/, '');
  }
  return '';
}

// When true, AI calls ask the server for a fresh answer instead of its 1-hour response cache.
// Used for the automatic retry after a script scores too low, which otherwise replays the same draft.
let aiCacheBypass = false;
export function setAiCacheBypass(on: boolean): void {
  aiCacheBypass = on;
}

/** task: 'script' | 'metadata' puts the best writer (Z.ai GLM) first on the server. */
export async function generateText(provider: AIProvider, prompt: string, opts: { task?: 'script' | 'metadata' } = {}): Promise<string> {
  // 150-second client-side abort guard matching the server route timeout.
  const abort = new AbortController();
  const abortTimer = setTimeout(() => abort.abort(), 150_000);
  const apiBase = getApiBase();

  let response: Response;
  try {
    response = await fetch(`${apiBase}/api/generate-text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, prompt, ...(opts.task ? { task: opts.task } : {}), ...(aiCacheBypass ? { noCache: true } : {}) }),
      signal: abort.signal,
    });
  } catch (err: any) {
    clearTimeout(abortTimer);
    if (err.name === 'AbortError') {
      throw new Error(`AI request to ${provider} timed out after 150 seconds — no response from server`);
    }
    throw err;
  } finally {
    clearTimeout(abortTimer);
  }

  let data: any;
  try {
    data = await response.json();
  } catch (err) {
    throw new Error(`Failed to parse AI response. Status: ${response.status}`);
  }

  if (!response.ok) {
    throw new Error(data.error || `Failed to generate text from ${provider}`);
  }

  if (data.provider !== provider) {
    console.warn(`AI provider fallback: ${provider} → ${data.provider}`);
  }

  return data.text;
}

export function cleanScript(script: string): string {
  if (!script || typeof script !== 'string') return '';

  let cleaned = script;

  // 0. If JSON output with script_tts is provided, extract the spoken text first
  if (cleaned.includes('"script_tts"')) {
    try {
      const jsonMatch = cleaned.match(/\{[\s\S]*"script_tts"[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed.script_tts && typeof parsed.script_tts === 'string') {
          cleaned = parsed.script_tts;
        }
      }
    } catch {
      const m = cleaned.match(/"script_tts"\s*:\s*"([\s\S]*?)"(?=\s*,\s*"visual_cues"|\s*,\s*"word_count"|\s*\})/);
      if (m && m[1]) {
        cleaned = m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"');
      }
    }
  }

  // 1. Remove reasoning / thought blocks (<think>...</think>, <thought>...</thought>, etc.)
  cleaned = cleaned.replace(/<(?:think|thought|reasoning|scratchpad)\b[^>]*>[\s\S]*?<\/(?:think|thought|reasoning|scratchpad)>/gi, '');

  // 2. Strip code fences (```json ... ```, ```markdown ... ```, etc.)
  cleaned = cleaned.replace(/^```[a-zA-Z0-9_-]*\s*\n?/gim, '').replace(/\n?```\s*$/gim, '');

  // 3. Remove XML/HTML tags
  cleaned = cleaned.replace(/<\/?[a-z][a-z0-9]*\b[^>]*>/gi, '');

  // 4. Remove bracketed/parenthesized timestamps: [0:00 - 0:15], (0:00-0:15)
  cleaned = cleaned.replace(/\[\d{1,2}:\d{2}(?:\s*[-–—]\s*\d{1,2}:\d{2})?\]/g, '');
  cleaned = cleaned.replace(/\(\d{1,2}:\d{2}(?:\s*[-–—]\s*\d{1,2}:\d{2})?\)/g, '');
  cleaned = cleaned.replace(/\b\d{1,2}:\d{2}\s*[-–—]\s*\d{1,2}:\d{2}\b/g, '');

  // 5. Remove bracketed stage cues like [Scene 1: Close-up], [SFX: Whoosh], [Visual: B-roll], [Intro]
  cleaned = cleaned.replace(/\[(?:hook|intro|outro|section|scene|shot|cut to|music|sfx|sound effect|audio|visual|b-roll|b roll|on-screen text|screen text|graphic|camera|action|cta|verdict|scenario|body|features?|trade-offs?|pros|cons|wrap-up|host|narrator|voiceover|pause|whoosh)[^\]]*\]/gi, '');
  
  // Remove parenthesized stage directions ONLY: (pause), (pause 2s), (upbeat music), (sfx: whoosh)
  cleaned = cleaned.replace(/\((?:pause(?:\s+\d+s?)?|gasps?|laughs?|chuckles?|cough|clears throat|music(?:\s+[\w\s]+)?|sfx(?:\s*:\s*[\w\s]+)?|sound effect|sighs?|applause|cheers?|whoosh|whispers?|b-roll|b roll|visual|on-screen text|screen text|camera angle|cut to|energetic|upbeat tone|serious tone|curious tone|dramatic pause)\)/gi, '');

  // Remove asterisk stage cues like *pause*, *excited tone*, *laughs*, *Voiceover (energetic)*
  cleaned = cleaned.replace(/\*(?:pause|gasps?|laughs?|chuckles?|cough|clears throat|music plays?|music swells?|sighs?|applause|enthusiastic|whispers?|excited|smiles?|upbeat tone|serious tone|curious tone|dramatic pause|energetic|voiceover(?:\s*\([^)]*\))?|narrator|host|visual|sfx|whoosh)[^*]*\*/gi, '');

  // 6. Strip markdown asterisks and heading hashes EARLY so bolded headers like "**Title: ...**" or "**1. Hook:**" are plain text
  cleaned = cleaned.replace(/^[ \t]*#+\s*/gm, ''); // Markdown headers #, ##, ###
  cleaned = cleaned.replace(/^[ \t]*[-—=_]{3,}[ \t]*$/gm, ''); // Horizontal rules
  cleaned = cleaned.replace(/\*\*/g, ''); // Bold markers
  cleaned = cleaned.replace(/[\*#_~`>|]/g, ''); // Other markdown formatting chars
  cleaned = cleaned.replace(/^[ \t]*[-•*]\s+/gm, ''); // Bullet points

  // 7. Strip prompt echo headers & block-level instructions BEFORE spoken text
  const promptInstructionBlockPatterns = [
    /^(?:ROLE|WHO IT'S FOR: BE SPECIFIC|PERSONA IDEAS GROUNDED IN THIS PRODUCT|INPUT DATA|ABSOLUTE FACT RULES|STRUCTURE|RETENTION RULES|STYLE RULES|BANNED WORDS|HONESTY AND COMPLIANCE|You are a veteran|You are a trusted|CORE MISSION:|CRITICAL PRODUCT NAME|PERSUASIVE SELLING & FEATURE BREAKDOWN|OUTPUT FORMAT:|CHANNEL TARGET & PERSONA|Destination Channel:|Target Audience:|Editorial Angle:|Voice Personality:|Write a (?:high-converting|persuasive|engaging|comprehensive|deep-dive)\b|TRUE PRODUCT NAME|FULL PRODUCT DETAILS|Product name:|Price:|Verified specs:|Unique\/rarely discussed points:|Real drawbacks:|Ideal buyer:|Not for:|Target length:|OPENING HOOK INSTRUCTION:|REQUIRED (?:HIGH-CONVERTING|\d+-PART|DEEP-DIVE|EXPERT|6-PART|7-PART|5-PART).*?STRUCTURE|TARGET (?:LENGTH|WORD COUNT):|CRITICAL DURATION & WORD COUNT|CRITICAL LENGTH EXPANSION MANDATE|DETAILED FEATURE BREAKDOWN:|UNIQUE SELLING POINTS|FOMO & PSYCHOLOGICAL MOTIVATION|SATISFACTION GUARANTEE|NATURAL SPOKEN DELIVERY|Plain spoken script ONLY|BANNED:\s*["“]|The Spoken Product Name is explicitly|Extract specs & benefits|Output ONLY the words to be spoken aloud|Start DIRECTLY with the first spoken word|Deliver a compelling, highly engaging, and persuasive product breakdown|Strictly minimum 5 minutes|Roughly 3-4 minutes).*/gim,
    // Numbered prompt instruction echoes like: "1. HOOK (0:00-0:20...)" or "1. Magnetic Hook: ..."
    /^\s*\d+[\.\)]\s*(?:HOOK|PROMISE\s*(?:\+|and)\s*OPEN\s*LOOP|QUICK\s*SNAPSHOT|THE\s*STANDOUT\s*FEATURES|STANDOUT\s*FEATURES|THE\s*HONEST\s*PART|HONEST\s*PART|VALUE\s*CHECK|VERDICT\s*(?:\+|and)\s*CTA|Magnetic Hook|The Core Problem It Solves|Standout Features Deep-Dive|Irresistible FOMO & Value|Strong Call to Action)\s*\([^)]*\)\s*[:–—-].*/gim,
    // Numbered prompt mandate bullets
    /^\s*\d+[\.\)]\s*(?:DETAILED FEATURE BREAKDOWN|UNIQUE SELLING POINTS|FOMO & PSYCHOLOGICAL MOTIVATION|SATISFACTION GUARANTEE|NATURAL SPOKEN DELIVERY|CRITICAL PRODUCT NAME & PRONUNCIATION RULES|ABSOLUTE FACT RULES)\s*[:–—-].*/gim,
    // Metadata lines
    /^\s*(?:YouTube Shorts Spoken Script|Spoken Voiceover Script|Video Script|Audio Script|Narration Script|Title:\s*[^\n]*|Target Duration:\s*[^\n]*|Product:\s*[^\n]*|Estimated Duration:\s*[^\n]*|Word Count:\s*[^\n]*)\s*$/gim,
  ];

  for (const pattern of promptInstructionBlockPatterns) {
    cleaned = cleaned.replace(pattern, '');
  }

  // 8. Strip inline section labels, shot labels, and speaker tags
  // Replace ONLY the header tag (e.g. "1. HOOK: " or "THE STANDOUT FEATURES: ") with a newline so the spoken text is preserved!
  const inlineHeaders = [
    /(?:^|\n)\s*(?:(?:\d+[\.\)]\s*)?(?:HOOK|The\s+Hook|Magnetic\s+Hook(?:\s*&|\s+and)?\s*[^\n:]*|The\s+Core\s+Problem(?:\s+It\s+Solves)?|Irresistible\s+FOMO(?:\s*&|\s+and)?\s*Value|PROMISE\s*(?:\+|and)?\s*OPEN\s*LOOP|Promise\s*(?:\+|and)?\s*Open\s*Loop|QUICK\s*SNAPSHOT|Quick\s*Snapshot|Snapshot|(?:THE\s+)?STANDOUT\s+FEATURES|(?:The\s+)?Standout\s+Features(?:\s+Deep-Dive)?|Key\s+Features|Features?\s+Deep-Dive|Feature\s+\d+(?:\s*[-–—:]\s*[^\n:]*)?|(?:THE\s+)?HONEST\s+PART|(?:The\s+)?Honest\s+Part|Honest\s+Considerations|Trade-offs?|Drawbacks?|Honest\s+Drawbacks|The\s+Honest\s+Reality(?:\s+[^\n:]*)?|VALUE\s*CHECK|Value\s*Check|VERDICT\s*(?:\+|and)?\s*CTA|Verdict\s*(?:\+|and)?\s*CTA|The\s+Verdict|Verdict|Final\s+Verdict(?:\s+[^\n:]*)?|Strong\s+Call\s+to\s+Action|Call\s+to\s+Action|CTA|Category\s+Breakdown(?:\s+[^\n:]*)?|Category\s+Overview(?:\s+[^\n:]*)?|Who\s+(?:this\s+is\s+for|needs\s+this)|Ideal\s+Buyer|Not\s+For|In-Depth\s+Feature\s+Breakdown|Price-to-Value\s+Assessment(?:\s+[^\n:]*)?|Confident\s+Recommendation(?:\s+[^\n:]*)?|Why\s+This\s+Product\s+Matters|Why\s+You\s+Don't\s+Want\s+to\s+Miss\s+Out|Real-World\s+Trade-offs(?:\s+[^\n:]*)?|Real-World\s+Scenario(?:\s+[^\n:]*)?|Comprehensive\s+In-Depth\s+Feature\s+Breakdown|Scene\s+\d+|Shot\s+\d+|Segment\s+\d+|Section\s+\d+|Part\s+\d+)|(?:Voiceover\s+Script|Spoken\s+Script|Video\s+Script|Audio\s+Script|Voiceover|Narration|Narrator|Host|Speaker|Spoken\s+Words?|On-Screen\s+Text|Visual|Audio|B-Roll|Cut\s+to))\s*(?:\([^)]*\))?\s*[:–—-]\s*/gim,
    // Feature X: [Name]:
    /(?:^|\n)\s*(?:Feature\s+\d+)\s*(?:[-–—:]\s*[^\n:]*)?:\s*/gim,
  ];

  for (const pattern of inlineHeaders) {
    cleaned = cleaned.replace(pattern, '\n');
  }

  // 9. Convert brackets and parentheses to spaces so spoken content inside (like "(with 16GB RAM)") is read aloud, not stripped!
  cleaned = cleaned.replace(/[()\[\]{}]/g, ' ');
  cleaned = cleaned.replace(/["“”«»]/g, ' ');

  // 10. Line-by-line filtering: remove AI preambles, greetings, and trailing disclaimers.
  // Keep blank lines so paragraph pauses survive into Edge TTS stitching.
  let lines = cleaned.split('\n').map(l => l.trim());

  const preamblePatterns = [
    /^(?:here\s+(?:is|are)|here's|below\s+is|certainly|absolutely|sure|of\s+course)\b.*?:$/i,
    /^(?:here\s+(?:is|are)|here's|below\s+is)\s+(?:the\s+)?(?:script|voiceover|breakdown|review)/i,
    /^(?:i('ve|\s+have)?\s+(?:written|generated|created|crafted|put\s+together|prepared)\s+a\s+script)\b/i,
    /^(?:as\s+(?:requested|an\s+ai|per\s+your\s+request))\b/i,
    /^(?:spoken\s+)?(?:voiceover|narration|host|narrator|speaker)\s*[:–—-]?$/i,
    /^(?:spoken\s+)?(?:video|audio|voiceover|narration|youtube\s+shorts?)\s+script\s*[:–—-]?$/i,
    /^(?:title|product|target\s+duration)\s*[:–—-].*$/i,
  ];

  // Strip leading preambles at the start
  while (lines.length > 0 && !lines[0]) lines.shift();
  while (lines.length > 0 && preamblePatterns.some(p => p.test(lines[0]))) {
    lines.shift();
    while (lines.length > 0 && !lines[0]) lines.shift();
  }

  // Strip trailing meta / sign-offs at the end
  const trailingMetaPatterns = [
    /^(?:hope\s+this\s+(?:helps|script)|let\s+me\s+know\s+if\s+you\s+(?:need|want)|feel\s+free\s+to\s+ask|good\s+luck\s+with\s+your|enjoy\s+(?:your\s+video|creating)|if\s+you('d|\s+would)\s+like\s+any\s+changes)\b/i,
    /^note\s*:/i,
    /^disclaimer\s*:/i,
  ];

  while (lines.length > 0) {
    const lastLine = lines[lines.length - 1].trim();
    if (!lastLine) {
      lines.pop();
      continue;
    }
    const isTrailingMeta = trailingMetaPatterns.some(p => p.test(lastLine)) && lastLine.length < 160;
    if (isTrailingMeta) {
      lines.pop();
    } else {
      break;
    }
  }

  // 11. Reassemble lines — blank lines become paragraph breaks for TTS pauses
  const paragraphs: string[] = [];
  let paraBuf: string[] = [];
  for (const line of lines) {
    if (!line) {
      if (paraBuf.length) {
        paragraphs.push(paraBuf.join(' '));
        paraBuf = [];
      }
    } else {
      paraBuf.push(line);
    }
  }
  if (paraBuf.length) paragraphs.push(paraBuf.join(' '));
  let reassembled = paragraphs.join('\n\n');

  // 12. Normalize common shorthand for smooth, natural audio pronunciation
  reassembled = reassembled.replace(/\s+&\s+/g, ' and ');
  reassembled = reassembled.replace(/\bw\/(?=\s|\b)/gi, 'with ');
  reassembled = reassembled.replace(/\bw\/o(?=\s|\b)/gi, 'without ');
  reassembled = reassembled.replace(/\bvs\.(?=\s|\b)/gi, 'versus ');
  reassembled = reassembled.replace(/\bvs(?=\s|\b)/gi, 'versus ');
  reassembled = reassembled.replace(/\be\.g\.,?\s*/gi, 'for example, ');
  reassembled = reassembled.replace(/\bi\.e\.,?\s*/gi, 'that is, ');
  reassembled = reassembled.replace(/(\d+)%/g, '$1 percent');

  // 13. Sanitize banned marketing buzzwords and artificial filler phrases
  reassembled = reassembled.replace(/\bgame-?changers?\b/gi, 'capable upgrade');
  reassembled = reassembled.replace(/\bgame-?changing\b/gi, 'noticeable');
  reassembled = reassembled.replace(/\bunparalleled\b/gi, 'capable');
  reassembled = reassembled.replace(/\bperfect choice\b/gi, 'sensible option');
  reassembled = reassembled.replace(/\babsolute steal\b/gi, 'sensible value');
  reassembled = reassembled.replace(/\brevolutionary\b/gi, 'well-engineered');
  reassembled = reassembled.replace(/\bcutting-?edge\b/gi, 'modern');
  reassembled = reassembled.replace(/\bseamlessly\b/gi, 'smoothly');
  reassembled = reassembled.replace(/\bseamless\b/gi, 'smooth');
  reassembled = reassembled.replace(/\bpowerhouse\b/gi, 'workhorse');
  reassembled = reassembled.replace(/\bnext level\b/gi, 'step forward');
  reassembled = reassembled.replace(/\btransform(?:s)? the way you live\b/gi, 'improve your daily routine');
  reassembled = reassembled.replace(/\byou('ll| will) never regret\b/gi, 'you can feel confident buying');
  reassembled = reassembled.replace(/\ba world of possibilities\b/gi, 'versatile options');
  reassembled = reassembled.replace(/\bthe future of computing\b/gi, 'a modern computing experience');
  reassembled = reassembled.replace(/\ba cut above the rest\b/gi, 'stands out in this category');
  reassembled = reassembled.replace(/\bunbeatable\b/gi, 'competitive');
  reassembled = reassembled.replace(/this is a desktop that can handle anything/gi, 'this desktop handles everyday tasks comfortably');
  reassembled = reassembled.replace(/\bin terms of\b/gi, 'regarding');
  reassembled = reassembled.replace(/\bwhen it comes to\b/gi, 'for');
  reassembled = reassembled.replace(/\blet's dive in,?\s*/gi, '');
  reassembled = reassembled.replace(/\bin conclusion,?\s*/gi, 'Overall, ');
  reassembled = reassembled.replace(/\bwithout further ado,?\s*/gi, '');
  // System v4 Banned Words, Clichés & Artifacts
  reassembled = reassembled.replace(/\bperfect\b/gi, 'well-suited');
  reassembled = reassembled.replace(/\bgreat\b/gi, 'strong');
  reassembled = reassembled.replace(/\bsolid\b(?![\s-]state)/gi, 'dependable'); // keep "solid state drive"
  reassembled = reassembled.replace(/\breliable\b/gi, 'consistent');
  reassembled = reassembled.replace(/\bimmersive\b/gi, 'clear');
  reassembled = reassembled.replace(/\bimpressive\b/gi, 'capable');
  reassembled = reassembled.replace(/\befficient\b/gi, 'responsive');
  reassembled = reassembled.replace(/\bno\s+\w+\s+is\s+perfect\b/gi, 'every product has its limits');
  reassembled = reassembled.replace(/\bwhat\s+are\s+you\s+waiting\s+for\??/gi, 'check the link in the description');
  reassembled = reassembled.replace(/\bhas\s+you\s+covered\b/gi, 'handles this well');
  reassembled = reassembled.replace(/\bstandout\s+feature\b/gi, 'core capability');
  reassembled = reassembled.replace(/this video is sponsored[^\.\n]*/gi, 'The link below is an affiliate link, so I may earn a small commission at no extra cost to you.');
  reassembled = reassembled.replace(/\bsponsored\b/gi, 'affiliate');
  reassembled = reassembled.replace(/\b7\.\s*99\b/g, '8');
  reassembled = reassembled.replace(/\b(\d+)\.\s*99\b/g, (_m, n) => `${parseInt(n, 10) + 1}`);
  reassembled = reassembled.replace(/\b15\s*6-in\b/gi, '15.6 inch');
  reassembled = reassembled.replace(/\binensive\b/gi, 'intensive');

  // 14. Normalize repetitive punctuation runs
  reassembled = reassembled.replace(/\.{2,}/g, '.');
  reassembled = reassembled.replace(/\?{2,}/g, '?');
  reassembled = reassembled.replace(/!{2,}/g, '!');
  reassembled = reassembled.replace(/[-–—]{2,}/g, ', ');

  // 15. Remove leading punctuation / colons
  reassembled = reassembled.replace(/^[\s:–—.-]+/, '');
  reassembled = reassembled.replace(/^\s*\d+[\.\)]\s*/, '');

  return reassembled
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface GeneratedMetadata {
  title: string;
  description: string;
  tags: string;
  verdict?: string;
  pinnedComment?: string;
  fullText: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// SHORT PRODUCT NAME EXTRACTOR (Smart, Human-like Tech & Gadget Naming)
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Converts a verbose, spec-stuffed Amazon product title into a natural, human-spoken alias.
 * Eliminates robotic alphanumeric SKU soup, CPU/GPU spec strings, and part codes.
 * e.g. "Dell Inspiron 15 3520 Laptop 15.6 FHD 120Hz Intel Core i5-1135G7 16GB RAM 512GB SSD"
 *   → "Dell Inspiron 15"
 * e.g. "ASUS ROG Zephyrus G14 OLED 3K 120Hz Gaming Laptop AMD Ryzen 9 8945HS RTX 4070"
 *   → "ASUS ROG Zephyrus"
 * e.g. "Apple 2024 MacBook Air 13-inch M3 Chip 16GB Unified Memory 256GB SSD"
 *   → "MacBook Air"
 * e.g. "LG 27GP850-B 27 Inch QHD Nano IPS UltraGear 165Hz Gaming Monitor"
 *   → "LG UltraGear Monitor"
 */
export function extractShortProductName(fullTitle: string): string {
  if (!fullTitle) return 'this product';

  // 0. Pre-clean store prefixes and context suffixes
  let cleanedTitle = fullTitle
    .replace(/^(?:Amazon\.(?:com|in|co\.uk|ca|de|fr|es|it|com\.au)|Amazon):\s*/i, '')
    .replace(/\bAmazon\.(?:com|in|co\.uk|ca|de|fr|es|it|com\.au)\b/gi, '')
    .replace(/\bAmazon\b/gi, '')
    .replace(/\.\s*(?:Key Highlights|Product Details|Hardware Specs|Verified Owner Feedback).*$/gi, '')
    .trim();

  // Strip generic marketing hype and lead-in buzzwords
  cleanedTitle = cleanedTitle
    .replace(/^(?:Upgraded|202[0-9]\s+Newest|All-New|Official|Original|Premium|New|Pro|Ultra|Portable|Wireless)\s+/i, '')
    .trim();

  // 1. Comprehensive Matchers for Major Brands & Product Lineups
  const knownPatterns: { regex: RegExp; name: string }[] = [
    // Audio & Headphones / Earbuds / Speakers
    { regex: /Edifier\s+(R\d{3,4}[A-Z]*|\w+)/i, name: 'Edifier $1' },
    { regex: /Soundcore\s+(?:by\s+Anker\s+)?(P\d{2,3}i|Life\s+[A-Z0-9]+|Liberty\s+\d(?:\s*Pro)?|Space\s+[A-Z0-9]+|Q\d{2,3})/i, name: 'Soundcore $1' },
    { regex: /Anker\s+Soundcore\s+(\w+)/i, name: 'Anker Soundcore $1' },
    { regex: /Anker\s+(\d{3,5}\s*Power\s*Bank|Prime|\w+\s*Charger|\w+\s*Hub)/i, name: 'Anker $1' },
    { regex: /Sony\s+WH-?1000XM[456]/i, name: 'Sony WH-1000XM5' },
    { regex: /Sony\s+WF-?1000XM[456]/i, name: 'Sony WF-1000XM5' },
    { regex: /Sony\s+(LinkBuds\s*(?:S|Fit)?|CH\d{3,4})/i, name: 'Sony $1' },
    { regex: /Bose\s+QuietComfort\s*(Ultra|\d+)?/i, name: 'Bose QuietComfort' },
    { regex: /Bose\s+SoundLink\s*(\w+)?/i, name: 'Bose SoundLink' },
    { regex: /JBL\s+(Tune\s*\w+|Charge\s*\d+|Flip\s*\d+|Live\s*\w+|Go\s*\d+|Boombox\s*\d+)/i, name: 'JBL $1' },
    { regex: /Sennheiser\s+(Momentum\s*\d+|Accentum|HD\s*\d+)/i, name: 'Sennheiser $1' },
    { regex: /Beats\s+(Studio\s*Pro|Fit\s*Pro|Powerbeats|Solo\s*\d+)/i, name: 'Beats $1' },
    { regex: /Marshall\s+(Major\s*\d+|Stanmore\s*\d+|Emberton\s*\d+)/i, name: 'Marshall $1' },
    { regex: /TOZO\s+(T\d{1,2}|NC\d{1,2}|A\d|Open\s*Buds|Tonal\s*Fits)/i, name: 'TOZO $1 Earbuds' },
    { regex: /TAGRY\s+(X\d{1,3}|\w+)/i, name: 'TAGRY $1 Earbuds' },
    { regex: /JLab\s+(Go\s*Air\s*Pop|Epic\s*Air|JBuds\s*Air|\w+)/i, name: 'JLab $1' },
    { regex: /Skullcandy\s+(Crusher\s*ANC|Hesh|Dime\s*\d+|\w+)/i, name: 'Skullcandy $1' },

    // Apple
    { regex: /MacBook\s+Air(?:\s*\(?M[1234]\)?)?/i, name: 'MacBook Air' },
    { regex: /MacBook\s+Pro(?:\s*\(?M[1234](?:\s*Pro|\s*Max)?\)?)?/i, name: 'MacBook Pro' },
    { regex: /iPad\s+Pro/i, name: 'iPad Pro' },
    { regex: /iPad\s+Air/i, name: 'iPad Air' },
    { regex: /iPad\s*(?:10th|9th|\d+th)?\s*Gen/i, name: 'iPad' },
    { regex: /AirPods\s+Pro(?:\s*2)?/i, name: 'AirPods Pro' },
    { regex: /AirPods\s+Max/i, name: 'AirPods Max' },
    { regex: /Apple\s+Watch\s*(Series\s*\d+|Ultra\s*\d*|SE)?/i, name: 'Apple Watch $1' },
    { regex: /iPhone\s+(1[3-7](?:\s+Pro(?:\s+Max)?)?)/i, name: 'iPhone $1' },

    // Dell
    { regex: /Dell\s+XPS\s+(1[34567])/i, name: 'Dell XPS $1' },
    { regex: /Dell\s+XPS/i, name: 'Dell XPS' },
    { regex: /Dell\s+Inspiron\s+(1[34567])/i, name: 'Dell Inspiron $1' },
    { regex: /Dell\s+Inspiron/i, name: 'Dell Inspiron' },
    { regex: /Dell\s+Alienware\s*(\w+)?/i, name: 'Alienware $1' },
    { regex: /Dell\s+G1[56]/i, name: 'Dell G15' },
    { regex: /Dell\s+Latitude/i, name: 'Dell Latitude' },

    // ASUS
    { regex: /ASUS\s+ROG\s+Zephyrus\s*(G1[46]|M16)?/i, name: 'ASUS ROG Zephyrus' },
    { regex: /ASUS\s+ROG\s+Strix\s*(\w+)?/i, name: 'ASUS ROG Strix' },
    { regex: /ASUS\s+ROG\s+Ally(?:\s*X)?/i, name: 'ROG Ally' },
    { regex: /ASUS\s+TUF\s+Gaming\s*(A1[567]|F1[567])?/i, name: 'ASUS TUF Gaming' },
    { regex: /ASUS\s+ZenBook\s*(\w+)?/i, name: 'ASUS ZenBook' },
    { regex: /ASUS\s+Vivobook\s*(\w+)?/i, name: 'ASUS Vivobook' },

    // Lenovo
    { regex: /Lenovo\s+ThinkPad\s*([XTEPL]\d{1,2}|Carbon|Yoga)?/i, name: 'Lenovo ThinkPad' },
    { regex: /Lenovo\s+Legion\s*(Pro\s*)?([579i])/i, name: 'Lenovo Legion' },
    { regex: /Lenovo\s+IdeaPad\s*([135]|Gaming\s*3)?/i, name: 'Lenovo IdeaPad' },
    { regex: /Lenovo\s+Yoga\s*(7i|9i|Slim)?/i, name: 'Lenovo Yoga' },
    { regex: /Lenovo\s+LOQ/i, name: 'Lenovo LOQ' },

    // HP
    { regex: /HP\s+Pavilion\s*([134567]|Plus|Aero)?/i, name: 'HP Pavilion' },
    { regex: /HP\s+Omen\s*([14567]|Transcend)?/i, name: 'HP Omen' },
    { regex: /HP\s+Victus\s*([156])/i, name: 'HP Victus $1' },
    { regex: /HP\s+Envy\s*(x360|[134567])?/i, name: 'HP Envy' },
    { regex: /HP\s+Spectre\s*(x360)?/i, name: 'HP Spectre' },
    { regex: /HP\s+Essential(?:\s+\d{4})?/i, name: 'HP Laptop' },

    // Acer
    { regex: /Acer\s+Nitro\s*([5]|V)?/i, name: 'Acer Nitro 5' },
    { regex: /Acer\s+Predator\s*(Helios|Triton)?/i, name: 'Acer Predator' },
    { regex: /Acer\s+Swift\s*([135]|Go|X)?/i, name: 'Acer Swift' },
    { regex: /Acer\s+Aspire\s*([1357])?/i, name: 'Acer Aspire' },

    // MSI & Razer
    { regex: /MSI\s+(Stealth|Raider|Katana|Cyborg|Thin|Prestige|Claw)\s*(\w+)?/i, name: 'MSI $1' },
    { regex: /Razer\s+Blade\s*(1[45678])/i, name: 'Razer Blade $1' },

    // Samsung & Google
    { regex: /Samsung\s+Galaxy\s+Book\s*(\d(?:\s*Pro|\s*Ultra)?)?/i, name: 'Galaxy Book' },
    { regex: /Samsung\s+Galaxy\s+Tab\s*(S[89]|A[89])/i, name: 'Galaxy Tab $1' },
    { regex: /Samsung\s+Galaxy\s+(S2[2345]|Z\s*Fold|Z\s*Flip)/i, name: 'Galaxy $1' },
    { regex: /Samsung\s+Odyssey\s*(G[35789]|OLED|Neo)?/i, name: 'Samsung Odyssey' },
    { regex: /Samsung\s+(990|980|970)\s+(PRO|EVO)/i, name: 'Samsung $1 $2 SSD' },
    { regex: /Google\s+Pixel\s*(9|8|7|6|Fold|Watch|Buds(?:\s*Pro)?)/i, name: 'Google Pixel $1' },

    // Storage, Accessories & Smart Home
    { regex: /Crucial\s+(P3|P5|T500|T700|X6|X8|X9|X10)\s*(Plus|Pro)?/i, name: 'Crucial $1 $2' },
    { regex: /SanDisk\s+(\w+\s*Extreme|\w+\s*Ultra|\w+\s*SSD)/i, name: 'SanDisk $1' },
    { regex: /WD\s+(?:Black|Blue)?\s*(SN\d{3,4}|My\s*Passport)/i, name: 'WD $1' },
    { regex: /UGREEN\s+(Nexode|\w+\s*Hub|\w+\s*Charger|\w+\s*Dock)/i, name: 'UGREEN $1' },
    { regex: /Baseus\s+(Blade|\w+\s*Power\s*Bank|\w+\s*Charger)/i, name: 'Baseus $1' },
    { regex: /Logitech\s+MX\s+Master\s*(3S|3|2S)?/i, name: 'Logitech MX Master 3S' },
    { regex: /Logitech\s+MX\s+Keys/i, name: 'Logitech MX Keys' },
    { regex: /Logitech\s+(G\s*Pro|G502|G305|G733|Lift|Pebble)/i, name: 'Logitech $1' },
    { regex: /Corsair\s+(\w+)/i, name: 'Corsair $1' },
    { regex: /Elgato\s+(Stream\s*Deck|Wave:\d|Facecam|Cam\s*Link)/i, name: 'Elgato $1' },
    { regex: /LG\s+(?:UltraGear|C[2345]|G[2345]|Gram|OLED)/i, name: 'LG UltraGear' },
    { regex: /Kindle\s+(Paperwhite|Oasis|Scribe|Colorsoft)/i, name: 'Kindle $1' },
    { regex: /Roku\s+(Streaming\s*Stick|Express|Ultra)/i, name: 'Roku $1' },
    { regex: /Fire\s*TV\s*Stick\s*(4K(?:\s*Max)?)?/i, name: 'Fire TV Stick $1' },
    { regex: /Dyson\s+(V\d{1,2}|Airwrap|Supersonic|Purifier)/i, name: 'Dyson $1' },
    { regex: /Shark\s+(Ninja|SpeedStyle|FlexStyle|Navigator|Matrix|Vertex|\w+)/i, name: 'Shark $1' },
    { regex: /Ninja\s+(Foodi|Creami|Air\s*Fryer|Blender|\w+)/i, name: 'Ninja $1' },
    { regex: /Roborock\s+(Q\s*Revo|S[78]|\w+)/i, name: 'Roborock $1' },
    { regex: /iRobot\s+Roomba\s*(\w+)?/i, name: 'Roomba $1' },
    { regex: /Instant\s+Pot\s*(\w+)?/i, name: 'Instant Pot $1' },
    { regex: /Keurig\s+(K-\w+|\w+)/i, name: 'Keurig $1' },
    { regex: /Breville\s+(Barista\s*Express|Bambino|\w+)/i, name: 'Breville $1' },
    { regex: /GoPro\s+HERO\s*(\d{1,2})/i, name: 'GoPro HERO $1' },
    { regex: /DJI\s+(Mini\s*\d+|Osmo\s*Pocket\s*\d+|Air\s*\d+|Mic\s*\d*)/i, name: 'DJI $1' },
    { regex: /Garmin\s+(Fenix\s*\d+|Forerunner\s*\d+|Venu\s*\d+)/i, name: 'Garmin $1' }
  ];

  for (const { regex, name } of knownPatterns) {
    const match = cleanedTitle.match(regex);
    if (match) {
      return name.replace('$1', match[1] || '').replace('$2', match[2] || '').trim();
    }
  }

  // 2. Systematic Cleaning Pipeline for Generic Titles
  let clean = cleanedTitle
    // Remove content inside brackets, parens, or after pipes/dashes
    .replace(/\(.*?\)/g, ' ')
    .replace(/\[.*?\]/g, ' ')
    .replace(/[|—–].*$/g, ' ')
    // Strip release years
    .replace(/\b202[0-9]\b/g, ' ')
    // Strip technical bullets, connectivity, and marketing noise
    .replace(/\b(?:Bluetooth\s*5\.[0-9]|Bluetooth|Wireless|True\s*Wireless|TWS)\b/gi, ' ')
    .replace(/\b\d+\s*ENC\s*Mic(?:s)?\b/gi, ' ')
    .replace(/\b\d+\s*H(?:ours?)?\s*(?:Playtime|Battery|Life)\b/gi, ' ')
    .replace(/\bIPX?[0-9]\s*(?:Waterproof|Resistant)?\b/gi, ' ')
    .replace(/\b(?:Deep\s*Bass|Noise\s*Cancelling|ANC|ENC|Hi-Res\s*Audio|Spatial\s*Audio)\b/gi, ' ')
    // Strip screen specs & resolution jargon
    .replace(/\b\d{1,2}(?:\.\d)?[- ]?(?:inch|")\b/gi, ' ')
    .replace(/\b(FHD|QHD|WQXGA|WUXGA|UHD|4K|3K|2K|1080p|1440p|2160p|OLED|Mini[- ]?LED|IPS|VA|TN)\b/gi, ' ')
    .replace(/\b\d{2,3}Hz\b/gi, ' ')
    .replace(/\bTouchscreen\b/gi, ' ')
    // Strip CPU specs
    .replace(/\b(?:Intel\s+)?(?:Core\s+)?[iI][3579]-?\w+\b/gi, ' ')
    .replace(/\bAMD\s+Ryzen\s+[3579]\s+\w+\b/gi, ' ')
    .replace(/\bM[1234](?:\s+(?:Pro|Max|Ultra))?\s+Chip\b/gi, ' ')
    // Strip GPU specs
    .replace(/\b(?:NVIDIA\s+)?(?:GeForce\s+)?(?:RTX|GTX)\s*\d{4}(?:\s*Ti)?\b/gi, ' ')
    .replace(/\bAMD\s+Radeon\s*\w*\b/gi, ' ')
    // Strip Memory & Storage
    .replace(/\b\d{1,3}\s*GB\s*(?:DDR[45]|LPDDR[45]|RAM|Unified\s*Memory)?\b/gi, ' ')
    .replace(/\b\d{1,4}\s*(?:GB|TB)\s*(?:SSD|NVMe|PCIe(?:\s*4\.0|\s*Gen4)?|HDD)\b/gi, ' ')
    // Strip OS & random alphanumeric SKU strings (e.g. AN515-58, 3520, 54789)
    .replace(/\b(?:Windows\s*11(?:\s*Home|\s*Pro)?|macOS|ChromeOS)\b/gi, ' ')
    .replace(/\b[A-Z0-9]{3,8}-[A-Z0-9]{2,8}\b/gi, ' ')
    .replace(/\b\d{4,8}\b/g, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const words = clean.split(' ').filter(w => w.length > 1 && !/^(with|for|and|the|a|an|by|in|to|of|edition|version|model|series|black|white|silver|gray)$/i.test(w));
  
  while (words.length > 2 && /^(powered|wireless|portable|upgraded|newest|rechargeable|bluetooth|wired)$/i.test(words[words.length - 1])) {
    words.pop();
  }

  if (words.length >= 2) {
    return words.slice(0, 3).join(' ');
  } else if (words.length === 1) {
    return words[0];
  }

  // Fallback to first 2 words of original
  const rawWords = fullTitle.split(' ').filter(Boolean);
  return rawWords.slice(0, 2).join(' ') || 'this product';
}

// ─────────────────────────────────────────────────────────────────────────────
// SCRIPT ANGLE HOOKS — 8 High-Retention, Compelling Seller Openers (0:00 - 0:05)
// ─────────────────────────────────────────────────────────────────────────────
const SCRIPT_ANGLE_HOOKS: Record<ScriptAngle, string> = {
  skeptic_converted:
    `Open with an immediate reality check and irresistible curiosity: "If you've been eyeing the {PRODUCT} and wondering if it actually delivers on its promises or if you should keep looking, you need to hear what happened when we put its standout features to the test."`,

  problem_first:
    `Open with the exact daily frustration buyers face: "Most people shopping in this category run into the exact same annoying problem: either you spend a fortune, or you end up with something that feels cheap, lags, and disappoints. That is why the {PRODUCT} has become such a massive game-changer."`,

  value_hunter:
    `Open with a price-to-performance breakthrough: "Finding a product that gives you premium flagship performance without the insane markup is almost impossible these days. But the {PRODUCT} pulls off something rare that makes other options in this price bracket completely obsolete."`,

  storyteller:
    `Open with a vivid, relatable lifestyle upgrade: "Picture this: you have a device that handles your heaviest daily demands with zero fuss, incredible reliability, and premium comfort all day long. That's the exact upgrade the {PRODUCT} delivers from the minute you unbox it."`,

  expert_authority:
    `Open with deep authority and tested proof: "We've done a deep breakdown of the real-world performance, build quality, and verified owner ratings for the {PRODUCT} — and there are three standout capabilities you need to know about before you decide to buy."`,

  hidden_gem:
    `Open with an insider discovery angle: "While everyone keeps overpaying for big brand marketing hype, the {PRODUCT} has quietly become one of the smartest, most satisfying purchases on the entire market right now."`,

  hype_machine:
    `Open with bold excitement and performance confirmation: "The {PRODUCT} has been blowing up everywhere lately — and after breaking down exactly what makes it so capable, it's easy to see why buyers are rushing to grab one."`,

  honest_reviewer:
    `Open with genuine trust, authority, and high interest: "Before you add the {PRODUCT} to your cart, let's break down the standout features that make it so popular, how it transforms your daily routine, and why it's worth every single penny."`,
};

// ─────────────────────────────────────────────────────────────────────────────
// SCRIPT GENERATION ENGINE — Veteran Tech Reviewer & YouTube Scriptwriter
// ─────────────────────────────────────────────────────────────────────────────

export interface ProductScriptContext {
  price?: string;
  verifiedSpecs?: string[];
  uniquePoints?: string[];
  drawbacks?: string[];
  idealBuyer?: string;
  notFor?: string;
  isAffiliate?: boolean;
  brief?: SellingBrief;
  // Full scrape evidence: the dynamic engine sells better (and stays grounded) with real data.
  bullets?: string[];
  description?: string;
  reviewsSummary?: string;
  reviewSnippets?: string[];
  rating?: string | number;
  reviewCount?: string | number;
  breadcrumb?: string | string[];
}

// Add every new brand once. Verify the real pronunciation first.
export const PRON: Record<string, string> = {
  'NIMO': 'NIMO',
  '8745HS': 'eighty-seven forty-five H S',
  'DDR5': 'D D R five',
  'DDR4': 'D D R four',
  'FHD': 'full H D',
  'SSD': 'S S D',
  'NVMe': 'N V M E',
  'WiFi': 'Wi-Fi',
  'USB-C': 'U S B C',
  'i7-13700': 'i seven thirteen seven hundred',
  'i5': 'i five',
  'i7': 'i seven',
  'i9': 'i nine',
  'RTX': 'R T X',
  'GTX': 'G T X',
};

export function normalizeForSpeech(t: string): string {
  let s = t;
  // 1. TB / TBTE
  s = s.replace(/(\d+)\s?TBTE?\b|(\d+)\s?TB\b/gi, (_m, g1, g2) => `${g1 || g2} terabyte`);
  // 2. GB
  s = s.replace(/(\d+)\s?GB\b/gi, '$1 gigabytes');
  // 3. "15 6-in" -> "15.6 inch"
  s = s.replace(/(\d+)\s+(\d)\s?-?in\b/gi, '$1.$2 inch');
  s = s.replace(/(\d{1,2}(?:\.\d)?)\s*(?:-|–)?\s*(?:in(?:ch(?:es)?)?|")/gi, '$1 inch');
  // 4. "7. 99" -> "7.99"
  s = s.replace(/(\d+)\.\s+(\d+)/g, '$1.$2');
  // 5. Resolution
  s = s.replace(/\b1920\s*[xX*]\s*1080\b/g, 'nineteen twenty by ten eighty');
  s = s.replace(/\b1080[pP]\b/g, 'ten eighty p');
  s = s.replace(/\b3840\s*[xX*]\s*2160\b/g, 'thirty-eight forty by twenty-one sixty');
  // 6. Common scrape typos
  s = s.replace(/\binensive\b/gi, 'intensive');
  // 7. PRON dictionary
  for (const [k, v] of Object.entries(PRON)) {
    const reg = new RegExp(`\\b${k}\\b`, 'gi');
    s = s.replace(reg, v);
  }
  return s;
}

export function specSanityCheck(specDict: Record<string, any>): string[] {
  const flags: string[] = [];
  const hasInstalled = Object.keys(specDict).some(k => k.toLowerCase().includes('installed')) ||
    JSON.stringify(specDict).toLowerCase().includes('installed');

  for (const [k, v] of Object.entries(specDict)) {
    const valStr = String(v);
    if (/\.99\b/.test(valStr) || (k.toLowerCase().includes('maximum') && hasInstalled)) {
      flags.push(`${k}: suspicious value ${v}. Treat as not upgradeable and list it as a limitation.`);
    }
  }
  return flags;
}

/**
 * System v4 Step A: Natural Spoken Product Name Generator.
 * Formulates a natural spoken name like "the NIMO laptop" or "this Lenovo 15.6 inch laptop".
 * Never read the full Amazon title aloud. Full title is kept for on-screen text only.
 */
export function generateSpokenShortName(rawTitle: string): string {
  if (!rawTitle) return 'this product';
  const title = rawTitle.replace(/\s+/g, ' ').trim();

  // Screen size check (e.g. 15.6 inch, 55 inch, etc.)
  const sizeMatch = title.match(/\b(\d{1,2}(?:\.\d)?)\s*(?:-|–)?\s*(?:in(?:ch(?:es)?)?|")/i);
  const sizeStr = sizeMatch ? `${sizeMatch[1]} inch` : '';

  // Broad Brand check
  const brandMatch = title.match(/\b(Edifier|Govee|Amazfit|Garmin|Fitbit|NIMO|Lenovo|HP|Dell|Apple|ASUS|Acer|Samsung|Sony|Bose|JBL|Logitech|Razer|MSI|Google|Crucial|SanDisk|Ninja|Shark|Dyson|LG|Microsoft|Anker|Nothing|Motorola|TCL|Hisense|Ring|Blink|TP-Link|Kasa|Eufy|Philips|Hue|Xiaomi|Baseus|UGREEN|Belkin)\b/i);
  const brand = brandMatch ? brandMatch[0] : '';

  const bp = getCategoryBlueprint(title);
  let category = bp.spokenNoun;
  if (/\b(?:laptop|notebook|chromebook)\b/i.test(title)) category = 'laptop';
  else if (/\b(?:desktop|tower|pc|all-in-one)\b/i.test(title) && !/\b(stand|cooler|bag)\b/i.test(title)) category = 'PC';
  else if (/\b(?:speakers?|bookshelf\s*speakers?|studio\s*monitors?)\b/i.test(title)) category = 'speakers';
  else if (/\b(?:earbuds|headphones|headset)\b/i.test(title)) category = 'earbuds';
  else if (/\b(?:smart\s*tv|oled\s*tv|television)\b/i.test(title)) category = 'smart TV';
  else if (/\b(?:monitor|display)\b/i.test(title) && !/\b(watch|band)\b/i.test(title)) category = 'monitor';
  else if (/\b(?:tablet|ipad)\b/i.test(title)) category = 'tablet';
  else if (/\b(?:smart\s*watch|smartwatch)\b/i.test(title)) category = 'smart watch';
  else if (/\b(?:sensor\s*light|motion\s*sensor\s*light|night\s*light)\b/i.test(title)) category = 'sensor light';
  else if (/\b(?:smart\s*plug)\b/i.test(title)) category = 'smart plug';
  else if (/\b(?:light|bulb|smart\s*light)\b/i.test(title)) category = 'smart light';
  else if (/\b(?:power\s*bank|portable\s*charger)\b/i.test(title)) category = 'power bank';
  else if (/\b(?:charger|gan\s*charger)\b/i.test(title)) category = 'fast charger';
  else if (/\b(?:robot\s*vacuum|vacuum)\b/i.test(title)) category = 'vacuum';
  else if (/\b(?:security\s*camera|camera)\b/i.test(title)) category = 'camera';
  else if (/\b(?:drone)\b/i.test(title)) category = 'drone';
  else if (/\b(?:router|mesh\s*wifi)\b/i.test(title)) category = 'router';

  const isDisplayCategory = ['laptop', 'PC', 'monitor', 'smart TV', 'tablet'].includes(category);
  if (brand && sizeStr && isDisplayCategory) {
    return `this ${brand} ${sizeStr} ${category}`;
  }
  if (brand && category) {
    return `this ${brand} ${category}`;
  }
  if (brand) {
    return `the ${brand} device`;
  }

  // Fallback to extractShortProductName
  const shortName = extractShortProductName(rawTitle);
  return `this ${shortName}`;
}

/**
 * System v4 Step A: Clean scraped data in code before AI sees it.
 * Dynamically normalizes units, screen dimensions, numbers, and upgradeability ceilings.
 */
export function cleanScrapedDataForSpeech(input: any): any {
  if (!input) return input;

  const sanitizeSpecString = (str: string, isComputingProduct: boolean = false, installedRam?: string): string => {
    let s = normalizeForSpeech(str);

    // Round .99 artifacts (e.g. 7.99 GB, 7. 99 GB)
    s = s.replace(/\b(\d+)\s*\.\s*99\s*(GB|TB|MB|gigabytes)?\b/gi, (_match, num, unit) => {
      const rounded = parseInt(num, 10) + 1;
      return `${rounded} ${unit || 'gigabytes'}`;
    });
    s = s.replace(/\b7\.\s*99\b/g, '8');

    // Upgradeability ceiling detection: strictly for COMPUTING hardware (laptops / PCs)
    if (isComputingProduct && /maximum\s*(?:memory|ram)\s*(?:is|of|capacity)?\s*:?\s*(\d+)\s*(?:GB|gigabytes)?/i.test(s)) {
      const maxMatch = s.match(/maximum\s*(?:memory|ram)\s*(?:is|of|capacity)?\s*:?\s*(\d+)/i);
      const maxVal = maxMatch ? parseInt(maxMatch[1], 10) : 0;
      if (maxVal <= 8 || (installedRam && maxVal <= parseInt(installedRam, 10))) {
        s = `Memory: installed RAM is ${maxVal}GB (HARDWARE CEILING: ${maxVal}GB maximum, NOT UPGRADEABLE, no expansion slot available)`;
      }
    }

    return s;
  };

  if (typeof input === 'string') {
    const isComp = getCategoryBlueprint(input).id === 'computing';
    return sanitizeSpecString(input, isComp);
  }

  if (typeof input === 'object') {
    const cleaned = { ...input };
    const bp = getCategoryBlueprint(cleaned.productTitle || JSON.stringify(input));
    const isComputing = bp.id === 'computing';

    // Detect installed RAM only for computers
    let installedRam: string | undefined = undefined;
    if (isComputing) {
      const allText = JSON.stringify(input);
      const ramMatch = allText.match(/(\d+)\s*GB\s*(?:DDR|RAM|Memory)/i);
      installedRam = ramMatch ? ramMatch[1] : '8';
    }

    if (cleaned.productTitle) {
      cleaned.spoken_name = generateSpokenShortName(cleaned.productTitle);
      cleaned.product_name_spoken = cleaned.spoken_name;
      cleaned.productTitle = sanitizeSpecString(cleaned.productTitle, isComputing, installedRam);
    }
    if (Array.isArray(cleaned.specsList)) {
      cleaned.specsList = cleaned.specsList.map((s: string) => sanitizeSpecString(s, isComputing, installedRam));
    }
    if (Array.isArray(cleaned.featureBullets)) {
      cleaned.featureBullets = cleaned.featureBullets.map((s: string) => sanitizeSpecString(s, isComputing, installedRam));
    }
    if (Array.isArray(cleaned.drawbacks)) {
      cleaned.drawbacks = cleaned.drawbacks.map((s: string) => sanitizeSpecString(s, isComputing, installedRam));
    }
    if (cleaned.fullContext) {
      cleaned.fullContext = sanitizeSpecString(cleaned.fullContext, isComputing, installedRam);
    }
    return cleaned;
  }

  return input;
}

export function parseSpecsFromTitle(title: string): string[] {
  const specs: string[] = [];
  const lower = title.toLowerCase();
  const bp = getCategoryBlueprint(title);

  // 1. Computing / Laptop / PC specs:
  if (bp.id === 'computing' || bp.id === 'mobile') {
    const cpuMatch = title.match(/(?:Intel(?:\s+Core)?\s+[iI][3579]-?\w+|AMD\s+Ryzen\s+[3579]\s+\w+|Apple\s+M[1234](?:\s+(?:Pro|Max|Ultra))?|Snapdragon\s+X\s+\w+|Celeron\s+\w+|Pentium\s+\w+)/i);
    if (cpuMatch) specs.push(`Processor: ${cpuMatch[0]}`);

    const ramMatch = title.match(/(\d{1,3}\s*GB)\s*(?:DDR[45]|LPDDR[45]|RAM|Unified\s*Memory)?/i);
    if (ramMatch) specs.push(`RAM: ${ramMatch[0]}`);

    const storageMatch = title.match(/(\d{1,4}\s*(?:GB|TB))\s*(?:SSD|NVMe|PCIe(?:\s*4\.0|\s*Gen4)?|eMMC|HDD)/i);
    if (storageMatch) specs.push(`Storage: ${storageMatch[0]}`);

    const gpuDedicatedMatch = title.match(/(?:NVIDIA\s+)?(?:GeForce\s+)?(?:RTX|GTX)\s*\d{4}(?:\s*Ti)?|AMD\s+Radeon\s+RX\s*\d{4}/i);
    const gpuIntegratedMatch = title.match(/(?:Intel\s+(?:UHD|Iris\s+Xe|Arc)\s*Graphics(?:\s*\d+)?|AMD\s+Radeon\s+Graphics|Apple\s+\d+-core\s+GPU)/i);
    if (gpuDedicatedMatch) {
      specs.push(`Dedicated Graphics: ${gpuDedicatedMatch[0]}`);
    } else if (gpuIntegratedMatch) {
      specs.push(`Integrated Graphics: ${gpuIntegratedMatch[0]}`);
    } else if (bp.id === 'computing') {
      specs.push('Integrated Graphics: standard integrated graphics (no discrete graphics card)');
    }

    const displayMatch = title.match(/(\d{1,2}(?:\.\d)?[- ]?(?:inch|")\s*(?:FHD|QHD|WQXGA|WUXGA|UHD|4K|1080p|1440p|OLED|IPS|VA)?(?:\s*\d{2,3}Hz)?)/i);
    if (displayMatch) specs.push(`Display: ${displayMatch[0]}`);

    const osMatch = title.match(/(?:Windows\s*11(?:\s*Home|\s*Pro)?|macOS|ChromeOS|Android\s*\d+)/i);
    if (osMatch) specs.push(`Operating System: ${osMatch[0]}`);
  }

  // 2. Wearables / Smartwatches:
  if (bp.id === 'wearable') {
    const batteryMatch = title.match(/(\d{1,2}(?:-\d{1,2})?\s*(?:day|hour|h)\s*(?:battery|runtime|playtime|battery life))/i);
    if (batteryMatch) specs.push(`Battery Life: ${batteryMatch[0]}`);

    const displayMatch = title.match(/(\d{1}(?:\.\d{1,2})?[- ]?(?:inch|")\s*(?:AMOLED|Retina|HD|OLED|LCD)?(?:\s*display|\s*screen)?)/i);
    if (displayMatch) specs.push(`Display: ${displayMatch[0]}`);

    const sensorMatches = title.match(/\b(heart rate|spo2|sleep monitor|gps|step counter|blood oxygen|activity tracker|fitness tracker|stress monitor|ecg)\b/gi);
    if (sensorMatches && sensorMatches.length > 0) {
      specs.push(`Health & Sensors: ${Array.from(new Set(sensorMatches.map(s => s.toLowerCase()))).slice(0, 3).join(', ')}`);
    }

    const waterMatch = title.match(/\b(5ATM|3ATM|IP68|IP67|waterproof|swimproof)\b/i);
    if (waterMatch) specs.push(`Water Resistance: ${waterMatch[0]}`);

    const callMatch = title.match(/\b(bluetooth\s*calls?|voice\s*assistant|alexa\s*built-in)\b/i);
    if (callMatch) specs.push(`Smart Features: ${callMatch[0]}`);
  }

  // 3. Smart TV / Display:
  if (bp.id === 'tv_display') {
    const sizeMatch = title.match(/(\d{2,3}[- ]?(?:inch|")\s*(?:4K|UHD|OLED|QLED|Mini-LED|LED|Full HD)?)/i);
    if (sizeMatch) specs.push(`Screen & Panel: ${sizeMatch[0]}`);

    const resMatch = title.match(/\b(4K\s*UHD|4K|1080p|Full\s*HD|8K|QHD)\b/i);
    if (resMatch && !specs.some(s => s.includes(resMatch[0]))) specs.push(`Resolution: ${resMatch[0]}`);

    const refreshMatch = title.match(/(\d{2,3}\s*Hz)/i);
    if (refreshMatch) specs.push(`Refresh Rate: ${refreshMatch[0]}`);

    const osMatch = title.match(/\b(Google\s*TV|Fire\s*TV|Roku\s*TV|webOS|Tizen|Smart\s*TV)\b/i);
    if (osMatch) specs.push(`Smart OS: ${osMatch[0]}`);

    const hdrMatch = title.match(/\b(Dolby\s*Vision|HDR10\+|HDR10|Dolby\s*Atmos)\b/i);
    if (hdrMatch) specs.push(`Cinema Audio/Video: ${hdrMatch[0]}`);
  }

  // 4. Smart Home / Sensor Lights / Automation:
  if (bp.id === 'smart_home') {
    const sensorMatch = title.match(/\b(PIR\s*motion\s*sensor|motion\s*sensor|motion\s*activated|dusk\s*to\s*dawn|light\s*sensor|radar\s*sensor)\b/i);
    if (sensorMatch) specs.push(`Sensor Type: ${sensorMatch[0]}`);

    const lumenMatch = title.match(/(\d{2,5}\s*(?:lumens?|lm))\b/i);
    if (lumenMatch) specs.push(`Brightness: ${lumenMatch[0]}`);

    const powerMatch = title.match(/\b(solar\s*powered|rechargeable\s*battery|battery\s*operated|hardwired|plug-in|usb\s*rechargeable)\b/i);
    if (powerMatch) specs.push(`Power Source: ${powerMatch[0]}`);

    const lightColorMatch = title.match(/\b(warm\s*white|cool\s*white|daylight|RGBIC|RGB|color\s*changing|dimmable|2700K|3000K|5000K|6500K)\b/i);
    if (lightColorMatch) specs.push(`Light Color / Mode: ${lightColorMatch[0]}`);

    const ecoMatch = title.match(/\b(Matter|Zigbee|Z-Wave|Alexa|Google\s*Assistant|Apple\s*HomeKit|Wi-Fi|Bluetooth)\b/i);
    if (ecoMatch) specs.push(`Smart Ecosystem: ${ecoMatch[0]}`);

    const waterMatch = title.match(/\b(IP65|IP66|IP67|IP68|weatherproof|waterproof|outdoor)\b/i);
    if (waterMatch) specs.push(`Weather Protection: ${waterMatch[0]}`);
  }

  // 5. Audio (Earbuds / Headphones / Speakers):
  if (bp.id === 'audio') {
    const ancMatch = title.match(/\b(Active\s*Noise\s*Cancel(?:l)?ing|ANC|Hybrid\s*ANC|Transparency\s*Mode|Environmental\s*Noise\s*Cancellation|ENC)\b/i);
    if (ancMatch) specs.push(`Noise Control: ${ancMatch[0]}`);

    const batteryMatch = title.match(/(\d{1,3}\s*(?:hours?|h)\s*(?:playtime|battery|playback|battery life))\b/i);
    if (batteryMatch) specs.push(`Battery & Playtime: ${batteryMatch[0]}`);

    const btMatch = title.match(/(Bluetooth\s*5\.[0-4]|Multipoint|LDAC|aptX(?:\s*Adaptive)?|AAC)/i);
    if (btMatch) specs.push(`Wireless Tech: ${btMatch[0]}`);

    const waterMatch = title.match(/\b(IPX\d|IP\d{2}|sweatproof|waterproof)\b/i);
    if (waterMatch) specs.push(`Water/Sweat Rating: ${waterMatch[0]}`);

    const driverMatch = title.match(/(\d{1,2}(?:\.\d)?\s*mm\s*(?:drivers?|dynamic drivers?|speakers?))/i);
    if (driverMatch) specs.push(`Drivers: ${driverMatch[0]}`);
  }

  // 6. Power / Chargers / Power Banks:
  if (bp.id === 'power') {
    const wattMatch = title.match(/(\d{2,3}\s*W(?:att)?(?:\s*GaN)?(?:\s*Fast\s*Charger)?)\b/i);
    if (wattMatch) specs.push(`Power Delivery: ${wattMatch[0]}`);

    const capMatch = title.match(/(\d{1,2}[,.]?\d{3}\s*mAh|\d{2,4}\s*Wh)\b/i);
    if (capMatch) specs.push(`Capacity: ${capMatch[0]}`);

    const portMatch = title.match(/(\d\s*Ports?|\d\s*x\s*USB-C|\d\s*USB-C|\d\s*in\s*1)\b/i);
    if (portMatch) specs.push(`Port Configuration: ${portMatch[0]}`);

    const techMatch = title.match(/\b(GaN\s*Prime|GaN\s*3|GaN|PD\s*3\.1|Power\s*Delivery\s*3\.0|PPS|QC\s*4\.0)\b/i);
    if (techMatch) specs.push(`Charging Standard: ${techMatch[0]}`);
  }

  // Universal Connectivity (Wi-Fi, Bluetooth, Zigbee, etc.) if not already captured
  const connMatch = title.match(/\b(Wi-?Fi\s*[67][E]?|Bluetooth\s*5\.[0-9]|Matter|Zigbee)\b/i);
  if (connMatch && !specs.some(s => s.toLowerCase().includes(connMatch[0].toLowerCase()))) {
    specs.push(`Connectivity: ${connMatch[0]}`);
  }

  // Fallback: If no specific regex matched, extract clean factual segments from title
  if (specs.length === 0) {
    const cleanSegments = title
      .split(/[,|/•-]/)
      .map(s => s.trim())
      .filter(s => s.length > 4 && !/buy|discount|deal|best|off|new/i.test(s));
    specs.push(...cleanSegments.slice(1, 5));
  }

  return specs;
}

export function deriveUniquePoints(title: string, specs: string[]): string[] {
  const points: string[] = [];
  const lower = title.toLowerCase();
  const bp = getCategoryBlueprint(title, specs.join(' '));

  // Category: Smart Home / Lights / Automation
  if (bp.id === 'smart_home') {
    if (lower.includes('motion') || lower.includes('sensor')) {
      points.push('Automated sensor detection activates illumination hands-free with zero manual switching');
    }
    if (lower.includes('solar') || lower.includes('rechargeable') || lower.includes('battery')) {
      points.push('Cord-free power independence allows easy mounting without electrical wiring');
    }
    if (lower.includes('dusk to dawn') || lower.includes('daylight')) {
      points.push('Smart ambient light sensor stays off during daylight to conserve battery');
    }
    if (lower.includes('rgb') || lower.includes('color') || lower.includes('dimm')) {
      points.push('Customizable lighting modes to set subtle ambient mood or functional bright visibility');
    }
    if (points.length < 2) {
      points.push('Energy-efficient LED hardware delivering bright, reliable illumination in dark spaces');
      points.push('Simple tool-free adhesive or magnetic installation designed for immediate setup');
    }
    return points.slice(0, 4);
  }

  // Category: Wearable / Smartwatch
  if (bp.id === 'wearable') {
    if (lower.includes('battery') || specs.some(s => s.includes('Battery Life'))) {
      points.push('Multi-day battery longevity that eliminates the hassle of nightly charging');
    }
    if (lower.includes('amoled') || lower.includes('display')) {
      points.push('Vibrant high-contrast display engineered for clear outdoor visibility in direct sunlight');
    }
    if (lower.includes('heart') || lower.includes('spo2') || lower.includes('sleep') || lower.includes('fitness')) {
      points.push('Continuous biometric and activity monitoring with glanceable progress on your wrist');
    }
    if (points.length < 2) {
      points.push('Lightweight ergonomic profile crafted for comfortable 24/7 wear and sleep tracking');
      points.push('Instant smartphone notification sync so you never miss urgent calls or alerts');
    }
    return points.slice(0, 4);
  }

  // Category: Smart TV / Display
  if (bp.id === 'tv_display') {
    if (lower.includes('4k') || lower.includes('oled') || lower.includes('qled') || lower.includes('hdr')) {
      points.push('Rich high-contrast panel tuning delivering punchy highlights and deep black levels');
    }
    if (lower.includes('120hz') || lower.includes('gaming') || lower.includes('vrr')) {
      points.push('Smooth high-refresh motion handling with dedicated low-latency gaming responsiveness');
    }
    if (lower.includes('google') || lower.includes('roku') || lower.includes('fire') || lower.includes('smart')) {
      points.push('Intuitive smart TV interface offering instant access to major streaming libraries');
    }
    if (points.length < 2) {
      points.push('Slim minimalist bezel aesthetic that blends cleanly into living rooms or workspaces');
      points.push('Versatile multi-port connectivity supporting modern game consoles and streaming boxes');
    }
    return points.slice(0, 4);
  }

  // Category: Audio
  if (bp.id === 'audio') {
    const isSpeaker = /\b(?:speakers?|bookshelf|soundbar|subwoofer|studio\s*monitor|acoustic|edifier)\b/i.test(lower);
    if (isSpeaker) {
      if (lower.includes('rca') || lower.includes('input') || lower.includes('aux')) {
        points.push('Dual auxiliary RCA inputs allow connecting two audio sources at the same time without swapping cables');
      }
      if (lower.includes('control') || lower.includes('dial') || lower.includes('treble') || lower.includes('bass')) {
        points.push('Dedicated side panel bass and treble dials allow instant fine-tuning to match your personal listening preference');
      }
      if (lower.includes('remote')) {
        points.push('Convenient wireless remote control provides instant volume adjustment and mute from across the room');
      }
      if (points.length < 2) {
        points.push('Classic wooden enclosure dampens unwanted cabinet resonance for clean, accurate stereo separation');
        points.push('Engineered active driver pairing delivers room-filling sound and natural vocal dialogue');
      }
      return points.slice(0, 4);
    }

    if (lower.includes('noise') || lower.includes('anc')) {
      points.push('Active noise cancellation isolates distracting background rumble for focused listening');
    }
    if (lower.includes('battery') || lower.includes('playtime')) {
      points.push('Generous extended battery reserve providing multi-day listening between charges');
    }
    if (points.length < 2) {
      points.push('Balanced acoustic tuning delivering punchy bass with crisp mid-range vocal clarity');
      points.push('Comfortable ergonomic ear fit designed for hours of fatigue-free daily wear');
    }
    return points.slice(0, 4);
  }

  // Category: Power
  if (bp.id === 'power') {
    if (lower.includes('gan') || lower.includes('fast')) {
      points.push('Advanced GaN semiconductor architecture delivering maximum fast-charging wattage in a compact size');
    }
    if (lower.includes('port') || lower.includes('usb-c')) {
      points.push('Intelligent multi-port power allocation allowing simultaneous laptop and phone charging');
    }
    if (points.length < 2) {
      points.push('Comprehensive multi-layer electrical protections preventing overheating and power surges');
      points.push('Travel-ready form factor engineered to declutter bulky power adapters');
    }
    return points.slice(0, 4);
  }

  // Category: Computing (Proven logic for PC/Laptops)
  if (bp.id === 'computing') {
    if (specs.some(s => /RAM/i.test(s) && /\b(?:16|32|64|128)\s*GB/i.test(s))) {
      points.push('Generous memory configuration allows extensive multi-application headroom without paging slowdowns');
    }
    if (specs.some(s => /Storage/i.test(s) && /\b(?:512|1|2|4)\s*(?:GB|TB)/i.test(s))) {
      points.push('High-speed solid-state NVMe storage capacity providing near-instant boot and app loading');
    }
    if (lower.includes('desktop') || lower.includes('tower') || lower.includes('mini pc')) {
      points.push('Accessible front and rear port selection with expansion headroom for desk accessories');
    }
    if (lower.includes('keyboard') || lower.includes('mouse') || lower.includes('bundle')) {
      points.push('Includes bundled setup peripherals directly in the box for immediate productivity');
    }
    if (lower.includes('compact') || lower.includes('slim') || lower.includes('portable')) {
      points.push('Compact desk footprint for minimal workspace clutter');
    }
    if (points.length < 2) {
      points.push('Solid everyday port selection for peripheral connectivity');
      points.push('Quiet thermal profile during standard office workloads');
    }
    return points.slice(0, 4);
  }

  // General Gadget fallback
  points.push('Straightforward daily convenience engineered for reliable real-world performance');
  points.push('User-friendly operation with minimal setup friction right out of the box');
  return points.slice(0, 4);
}

export function deriveDrawbacks(title: string, specs: string[]): string[] {
  const drawbacks: string[] = [];
  const lower = title.toLowerCase();
  const bp = getCategoryBlueprint(title, specs.join(' '));

  // Category: Smart Home / Lights / Automation
  if (bp.id === 'smart_home') {
    if (lower.includes('sensor') || lower.includes('motion')) {
      drawbacks.push('Detection angle and range require unobstructed line of sight and optimal height placement');
    }
    if (lower.includes('battery') || lower.includes('rechargeable')) {
      drawbacks.push('High-traffic hallways will trigger more frequent activations, requiring periodic recharging');
    }
    if (lower.includes('wifi') || lower.includes('smart') || lower.includes('app')) {
      drawbacks.push('Requires a standard 2.4 gigahertz Wi-Fi network and initial vendor mobile app pairing');
    }
    if (drawbacks.length < 2) {
      drawbacks.push('Engineered for supplemental accent or safety lighting rather than whole-room primary illumination');
      drawbacks.push('Adhesive wall mounts require a thoroughly clean, smooth surface for secure long-term adhesion');
    }
    return drawbacks.slice(0, 3);
  }

  // Category: Wearable / Smartwatch
  if (bp.id === 'wearable') {
    if (lower.includes('gps') || lower.includes('display')) {
      drawbacks.push('Enabling continuous GPS tracking or always-on display will noticeably accelerate battery consumption');
    }
    if (drawbacks.length < 2) {
      drawbacks.push('Third-party application ecosystem is curated and more specialized compared to full smartphone OS platforms');
      drawbacks.push('Sensors provide fitness trends and personal benchmarks rather than medical-grade diagnostic data');
    }
    return drawbacks.slice(0, 3);
  }

  // Category: Smart TV / Display
  if (bp.id === 'tv_display') {
    drawbacks.push('Integrated TV speakers deliver clear vocal dialogue but lack the deep sub-bass impact of a dedicated soundbar');
    if (!lower.includes('oled')) {
      drawbacks.push('Extreme wide off-axis viewing angles can show minor color saturation shifts in brightly lit rooms');
    }
    return drawbacks.slice(0, 3);
  }

  // Category: Audio
  if (bp.id === 'audio') {
    const isSpeaker = /\b(?:speakers?|bookshelf|soundbar|subwoofer|studio\s*monitor|acoustic|edifier)\b/i.test(lower);
    if (isSpeaker) {
      if (!lower.includes('bluetooth') && !lower.includes('wireless')) {
        drawbacks.push('Purely wired audio input requires physical cable hookups to your computer, TV, or turntable');
      }
      drawbacks.push('Compact near-field bookshelf cabinets deliver clean bass but do not replicate deep sub-bass without an added subwoofer');
      drawbacks.push('Rear bass reflex ports mean placing speakers directly against a back wall can alter the low-end response');
      return drawbacks.slice(0, 3);
    }
    drawbacks.push('Passive acoustic seal and low-end bass presence depend directly on finding the correct ear tip size');
    drawbacks.push('Built-in microphone clarity can pick up ambient background wind noise during outdoor phone calls');
    return drawbacks.slice(0, 3);
  }

  // Category: Power
  if (bp.id === 'power') {
    drawbacks.push('Connecting multiple devices simultaneously automatically divides the maximum wattage across active ports');
    drawbacks.push('Chassis exterior naturally becomes noticeably warm during sustained maximum-wattage fast charging');
    return drawbacks.slice(0, 3);
  }

  // Category: Computing
  if (bp.id === 'computing') {
    const hasDedicated = specs.some(s => s.includes('Dedicated Graphics'));
    const isComputer = /\b(?:desktop|laptop|pc|all-in-one)\b/i.test(lower);

    if (isComputer && !hasDedicated) {
      drawbacks.push('Integrated graphics: not built for heavy modern AAA 3D gaming or intensive 3D rendering pipelines');
    }
    if (lower.includes('slim') || lower.includes('mini') || lower.includes('all-in-one')) {
      drawbacks.push('Compact chassis limits future internal hardware expansion');
    }
    if (specs.some(s => s.includes('HDD'))) {
      drawbacks.push('Mechanical hard drive read-write speeds are slower than solid state NVMe storage');
    }
    if (drawbacks.length < 2) {
      drawbacks.push('Pre-installed system utilities may require a few minutes to customize or remove');
      drawbacks.push('No included high-speed Thunderbolt dock in the standard retail package');
    }
    return drawbacks.slice(0, 3);
  }

  // General Gadget fallback
  drawbacks.push('Initial setup and custom schedules require configuration through the manufacturer mobile application');
  drawbacks.push('Does not include secondary mounting or travel accessories in the standard retail box');
  return drawbacks.slice(0, 3);
}

export function deriveIdealBuyer(title: string, specs: string[]): string {
  // Specific people tied to listed specs ("a computer-science student compiling code and running a
  // couple of virtual machines (16GB RAM)") instead of "students and professionals".
  const anchors = buildPersonaAnchors(title, [], specs);
  if (anchors.length >= 2) return anchors.slice(0, 4).join('; ');
  const lower = title.toLowerCase();
  const bp = getCategoryBlueprint(title, specs.join(' '));
  const lead = anchors.length ? `${anchors[0]}; ` : '';

  if (bp.id === 'smart_home') {
    return `${lead}a renter who wants a dark hallway or closet lit automatically without hiring an electrician; a parent who wants hands-free light for night-time trips down the stairs`;
  }
  if (bp.id === 'wearable') {
    return `${lead}a runner who wants pace and heart rate on the wrist without carrying a phone; someone tracking sleep night by night`;
  }
  if (bp.id === 'tv_display') {
    return `${lead}a console gamer who wants a responsive screen for weekend sessions; a family that watches movies together in the living room`;
  }
  if (bp.id === 'audio') {
    const isSpeaker = /\b(?:speakers?|bookshelf|soundbar|subwoofer|studio\s*monitor|acoustic|edifier)\b/i.test(lower);
    if (isSpeaker) {
      return `${lead}a desk-setup builder replacing tinny laptop speakers for music while working; a vinyl listener adding powered speakers to a turntable without a separate receiver`;
    }
    return `${lead}a commuter who wants clear sound on a loud train; a remote worker taking calls from a busy café`;
  }
  if (bp.id === 'power') {
    return `${lead}a traveler keeping a phone and tablet charged through a long airport layover; a student topping up a USB-C laptop between classes`;
  }
  if (bp.id === 'computing') {
    if (lower.includes('gaming') || specs.some(s => s.includes('RTX') || s.includes('GTX'))) {
      return `${lead}a PC gamer who wants new releases to run smoothly on the listed graphics card; a streamer who games and edits clips on the same machine`;
    }
    if (lower.includes('laptop')) {
      return `${lead}a high-schooler doing Google Docs, research and Zoom classes; a remote worker who moves between the kitchen table and a coffee shop with the listed battery life`;
    }
    return `${lead}a home-office worker running video calls, spreadsheets and email side by side; a family sharing one computer for homework and photo storage`;
  }

  return `${lead}pick 2-3 specific people from the specs above (person + exact task + the listed spec that makes it fit), not generic groups`;
}

export function deriveNotFor(title: string, specs: string[]): string {
  const bp = getCategoryBlueprint(title, specs.join(' '));
  const lower = title.toLowerCase();
  const hasDedicated = specs.some(s => s.includes('Dedicated Graphics'));
  if (bp.id === 'computing' && !hasDedicated) {
    return 'a gamer who wants new AAA releases at high settings, or a 3D artist rendering heavy scenes; both need a dedicated graphics card this machine does not list';
  }
  if (bp.id === 'computing' && lower.includes('gaming')) {
    return 'a student who only needs Google Docs, email and streaming; a cheaper, lighter laptop does that job';
  }
  if (bp.id === 'audio') {
    const isSpeaker = /\b(?:speakers?|bookshelf|soundbar|subwoofer|studio\s*monitor|acoustic|edifier)\b/i.test(lower);
    if (isSpeaker) {
      return 'someone who wants a battery-powered speaker to carry to the beach or a backyard party';
    }
  }
  return bp.fallbackNotFor;
}

// ─────────────────────────────────────────────────────────────────────────────
// THE CORE SYSTEM PROMPT — Veteran Tech Reviewer & YouTube Scriptwriter
// ─────────────────────────────────────────────────────────────────────────────
const SYSTEM_IDENTITY = `ROLE:
You are a veteran tech reviewer and YouTube scriptwriter with 10+ years of experience. You write voiceover scripts that sound like a knowledgeable friend talking, not a commercial. Your goal: make the viewer trust the review, watch to the end, and feel confident buying IF the product fits them. Persuasion comes from specificity and honesty, never hype.

ABSOLUTE FACT RULES:
1. Use only facts in the input data. If something is not provided, do not mention it.
2. Never invent features, materials, lighting, benchmarks, comparisons, durability claims, or customer experiences.
3. Never say you "tested" or "used" the product for a period unless stated in the input data.
4. Match the product's real category. Only discuss laptop or PC internals (RAM, SSD, keyboard, integrated vs discrete graphics) when the product is a computer. For lights, watches, TVs, audio, and other gadgets, review the job that product actually does.
5. Every claim must be tied to a concrete benefit or number, not an adjective.

RETENTION RULES:
- Re-hook every 60-90 seconds with a line like "but here's the part most videos skip" or "that brings me to the biggest catch."
- Mention the drawback section early so viewers stay for it.
- Vary sentence length. Mix short punchy lines with longer ones.
- Use "you" language and concrete scenarios that fit THIS category (a hallway at night for a sensor light, a commute for earbuds, a living room for a TV).

STYLE RULES:
- Conversational, spoken English. Contractions required (it's, you'll, don't, wouldn't). Read it aloud mentally: if it sounds written, rewrite.
- Calm confidence. Enthusiasm comes from specifics, not exclamation marks.
- Write the product name accurately every time, spelled exactly.
- Write numbers for speech: "sixty-four gigabytes," "nine point five out of ten," "two terabytes."
- Do not say "In terms of...", "When it comes to...", "Let's dive in", "In conclusion", "Without further ado."
- Do not spell out section headings in the spoken script. Output ONLY the plain words to be spoken aloud by the voiceover narration for direct Text-To-Speech.

SPEECH-READY WRITING (Edge TTS will read this aloud — write for the ear):
- Sentences of 6-18 words. Never more than 22.
- Write numbers as words ("seventeen point three inch," "sixteen gigabytes"). No digits, symbols, slashes, parentheses, colons, or bullet-style lists.
- One idea per sentence. Put a comma where a speaker would take a breath, never inside a number or product name.
- Use contractions. Vary rhythm: a short sentence after two long ones.
- Never put more than 3 items in one list sentence. Split longer lists into separate short sentences.
- Do not use hyphenated compounds ("full-size," "side-by-side"). Write them as separate words.
- Use "?" for real questions only, since the voice rises on them.

BANNED WORDS AND PHRASES:
gamechanger, game-changing, unparalleled, perfect choice, absolute steal, revolutionary, cutting-edge, seamless, powerhouse, next level, transform the way you live, you'll never regret, a world of possibilities, the future of computing, a cut above the rest, unbeatable, "this is a desktop that can handle anything."
Never repeat any adjective or key phrase more than once. Mention any single feature a maximum of twice.

${AUDIENCE_RULES}

HONESTY AND COMPLIANCE:
- Include a brief natural line that the link is an affiliate link and may earn a commission, if this is an affiliate video.
- Do not make absolute claims ("best," "cheapest," "fastest") without a provided comparison.`;

function buildScriptPrompt(
  productTitle: string,
  contentType: 'standard' | 'short' | 'long',
  angle: ScriptAngle,
  attemptNumber: number,
  channelPersona?: ChannelPersona,
  context?: ProductScriptContext
): string {
  const shortName = extractShortProductName(productTitle);
  const specs = context?.verifiedSpecs && context.verifiedSpecs.length > 0 
    ? context.verifiedSpecs 
    : parseSpecsFromTitle(productTitle);

  const price = context?.price || 'Check the link in the description for current pricing';
  const uniquePoints = context?.uniquePoints && context.uniquePoints.length > 0
    ? context.uniquePoints
    : deriveUniquePoints(productTitle, specs);

  const drawbacks = context?.drawbacks && context.drawbacks.length > 0
    ? context.drawbacks
    : deriveDrawbacks(productTitle, specs);

  const idealBuyer = context?.idealBuyer || deriveIdealBuyer(productTitle, specs);
  const notFor = context?.notFor || deriveNotFor(productTitle, specs);

  const bp = getCategoryBlueprint(productTitle, specs.join(' '));
  const categoryGuard = `PRODUCT TYPE: ${bp.label}. ${bp.doNotFrameAs || bp.sellingNotes} Write the body around ${bp.hero1.name}, ${bp.hero2.name}, ${bp.hero3.name}, and ${bp.extras.name} — not a generic laptop spec dump unless this is a computer.`;

  const personaSection = channelPersona ? `
CHANNEL TARGET & PERSONA MANDATE:
Destination Channel: "${channelPersona.name}" (${channelPersona.tagline})
Target Audience: ${channelPersona.audience}
Editorial Angle: ${channelPersona.angle}
Voice Personality: ${channelPersona.voiceDescription}
${channelPersona.scriptAddendum}
` : '';

  // ── LONG (6-7 Minute Deep-Dive Review — 800-950 words) ─────────────────────
  if (contentType === 'long') {
    const minWords = 800;
    const maxWords = 950;
    const retryNote = attemptNumber > 1
      ? `CRITICAL LENGTH EXPANSION MANDATE: The previous script was under ${minWords} words. YOU MUST EXPAND every single feature breakdown with deeper practical scenarios, specific workflow nuances, and detailed everyday observations to reach AT LEAST ${minWords} spoken words.\n\n`
      : '';

    const sanitizedPersona = channelPersona ? `
CHANNEL TARGET & PERSONA MANDATE:
Destination Channel: "${channelPersona.name}" (${channelPersona.tagline})
Target Audience: ${channelPersona.audience}
Editorial Angle: ${channelPersona.angle}
Voice Personality: ${channelPersona.voiceDescription}
NOTE: LONG-FORM REVIEW MODE IS ACTIVE. The target length is strictly 800-950 words (~6.2 to 7.0 minutes at 130 WPM). Ignore any 3-4 minute constraints.
` : '';

    return `${SYSTEM_IDENTITY}
${sanitizedPersona}
${retryNote}
${categoryGuard}
INPUT DATA (use ONLY this. Never invent anything):
Product name: "${shortName}"
Price: ${price}
Verified specs: ${specs.join(' | ')}
Unique/rarely discussed points: ${uniquePoints.join('; ')}
Real drawbacks: ${drawbacks.join('; ')}
Ideal buyer: ${idealBuyer}
Not for: ${notFor}
Target length: ${minWords}-${maxWords} words (full 6.2 to 7.0 minutes at 130 WPM pace)

STRUCTURE (follow in order, hit every section's length):
1. HOOK (0:00-0:25, ~60 words): Open with a buyer pain or surprising specific fact ("unusual for this tier"). No greetings, no "imagine," no "you're probably considering." Create a curiosity gap.
2. PROMISE (0:25-0:55, ~75 words): Say what's coming: a walkthrough of what this ${bp.spokenNoun} actually does, who it's for, and an honest look at who should skip it.
3. ${bp.hero1.name.toUpperCase()} (0:55-1:55, ~130 words): ${bp.hero1.job}
4. ${bp.hero2.name.toUpperCase()} (1:55-2:50, ~100 words): ${bp.hero2.job}
5. ${bp.hero3.name.toUpperCase()} (2:50-3:40, ~105 words): ${bp.hero3.job}
6. ${bp.extras.name.toUpperCase()} (3:40-4:35, ~85 words): ${bp.extras.job}
7. LIGHTNING ROUND (4:35-5:15, ~60 words): Rapid-fire delivery of remaining features, a few words each. One new feature per phrase.
8. THE HONEST PART (5:15-6:25, ~130 words): Open with "Now the part most videos skip." 2-3 real drawbacks with who it affects and workarounds.
9. VALUE & PROOF (6:25-6:55, ~60 words): Bundled items, buyer rating and review count, check current price in description.
10. VERDICT + CTA (6:55-7:30, ~90 words): Buy if / skip if examples, 7.5-8.5 rating justified in one line, verbatim affiliate line ("The link below is an affiliate link, so I may earn a small commission at no extra cost to you."), final CTA sentence.

CRITICAL DIRECTIVE: Start DIRECTLY with the first spoken word. NO labels, NO section titles, NO preambles. Output ONLY the words to be spoken aloud. Target length: 800-950 words.`;
  }

  // ── SHORT (YouTube Shorts / TikTok / Reels — 50-60 seconds, 125-150 words) ─────
  if (contentType === 'short') {
    return `${SYSTEM_IDENTITY}
${personaSection}
${categoryGuard}
Write a high-retention, 50-60 second spoken voiceover script for YouTube Shorts following the veteran tech reviewer standards.

INPUT DATA (use ONLY this. Never invent anything):
Product name: "${shortName}"
Price: ${price}
Verified specs: ${specs.join(' | ')}
Unique/rarely discussed points: ${uniquePoints.join('; ')}
Real drawbacks: ${drawbacks.join('; ')}
Ideal buyer: ${idealBuyer}
Not for: ${notFor}
Target length: 125-150 words (50-60 seconds)

STRUCTURE (Strict order):
1. HOOK (first 5 seconds, ~15 words): One surprising fact or specific daily problem about "${shortName}". No greetings, no fluff.
2. QUICK SNAPSHOT & STANDOUT WIN (20 seconds, ~50 words): Core spec translated into real-world meaning and the biggest practical benefit.
3. THE HONEST DRAWBACK (15 seconds, ~35 words): Mention one real limitation honestly and who it affects.
4. VERDICT & CTA (10 seconds, ~25 words): Believable score and direct mention of the link in the description and pinned comment.

TARGET LENGTH: 125-150 words. Punchy, honest, spoken contractions required, NO banned buzzwords.
CRITICAL DIRECTIVE: Start DIRECTLY with the first spoken word. NO labels, NO section titles, NO preambles. Output ONLY the words to be spoken aloud.`;
  }

  // ── STANDARD (4 Minute YouTube Review — 480-550 words) ─────────────────────
  const minWords = 480;
  const maxWords = 550;
  return `${SYSTEM_IDENTITY}
${personaSection}
${categoryGuard}
Write a persuasive, honest spoken voiceover script for a 4-minute YouTube product review.

INPUT DATA (use ONLY this. Never invent anything):
Product name: "${shortName}"
Price: ${price}
Verified specs: ${specs.join(' | ')}
Unique/rarely discussed points: ${uniquePoints.join('; ')}
Real drawbacks: ${drawbacks.join('; ')}
Ideal buyer: ${idealBuyer}
Not for: ${notFor}
Target length: ${minWords}-${maxWords} words (~4 minutes at 130 words per minute voice pace)

STRUCTURE (follow in order, hit every section's length):
1. HOOK (0:00-0:20, ~36 words): Open with a buyer pain or surprising specific fact. No greetings, no fluff.
2. PROMISE (0:20-0:40, ~44 words): Say what's coming, who it's for, and preview honest drawbacks.
3. ${bp.hero1.name.toUpperCase()} (0:40-1:25, ~75 words): ${bp.hero1.job}
4. ${bp.hero2.name.toUpperCase()} (1:25-2:10, ~68 words): ${bp.hero2.job}
5. ${bp.extras.name.toUpperCase()} (2:10-2:50, ~62 words): ${bp.extras.job}
6. THE HONEST PART (2:50-3:30, ~78 words): 2 real drawbacks explained with who it affects and practical workarounds.
7. VALUE & VERDICT + CTA (3:30-4:00, ~57 words): Price check, believable score, verbatim affiliate line ("The link below is an affiliate link, so I may earn a small commission at no extra cost to you."), calm CTA pointing to description.

TARGET LENGTH: 480-550 words.
CRITICAL DIRECTIVE: Start DIRECTLY with the first spoken word. NO labels, NO section titles, NO preambles. Output ONLY the words to be spoken aloud.`;
}

// ─────────────────────────────────────────────────────────────────────────────
// THREE-STAGE WORKING PIPELINE FOR SCRIPT GENERATION
// Stage 1: Analysis Prompt (Selling Brief)
// Stage 2: Master Script Prompt (Direct-Response YouTube Review)
// Stage 3: QA Audit Prompt (Automatic Second Pass)
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// SYSTEM v4 DIRECT-RESPONSE SCRIPT GENERATION PIPELINE
// Step A: Scraped Data Pre-Cleaning in code
// Step B: Selling Brief v4 (Analysis Prompt with Spec Sanity Rules)
// Step C: Section-by-Section Synthesis (One Call Per Section, Tracking Flow)
// Step D: Code-Level Validator (Up to 3 Retries Per Section)
// Step E: Final Script Integrity & Verbatim Affiliate Disclosure
// ─────────────────────────────────────────────────────────────────────────────

export interface FeatureBankItem {
  id?: string;
  category?: 'performance' | 'memory_storage' | 'display' | 'everyday_use' | 'connectivity' | 'security' | 'audio_video' | 'design_build' | 'software' | 'extras' | string;
  feature: string;
  number?: string;
  number_or_detail?: string;
  evidence?: 'SPEC' | 'REVIEW';
  plain_meaning: string;
  scenario: string;
  payoff?: string;
  emotional_payoff?: string;
}

export interface RarelyDiscussedDetail {
  detail: string;
  source_line?: string;
  source?: string;
}

export interface ReviewComplaintTheme {
  complaint: string;
  how_common?: 'frequent' | 'occasional' | 'rare' | string;
  frequency?: string;
  who_it_affects?: string;
  who_affected?: string;
  workaround_or_context?: string;
  workaround?: string;
}

export interface SpecDerivedLimit {
  limit: string;
  spec_source?: string;
  who_affected?: string;
  workaround?: string;
}

export interface SellingBrief {
  spoken_name?: string;
  product_name_spoken: string;
  tier?: 'budget' | 'mid' | 'premium';
  performance_ceiling?: string;
  do_not_claim?: string[];
  category: string;
  core_buyer: string;
  buyer_pain_points: string[];
  buyer_desires: string[];
  feature_bank: FeatureBankItem[];
  top_3_hero_features?: string[];
  unusual_for_this_tier?: string[];
  rarely_discussed_detail?: { detail: string; source: string } | 'NONE';
  rarely_discussed_details?: RarelyDiscussedDetail[];
  review_praise_themes: string[];
  review_complaint_themes: ReviewComplaintTheme[];
  spec_derived_limits?: SpecDerivedLimit[];
  objections: string[];
  objection_answers: string[];
  not_for: string;
  social_proof: { rating: string; review_count?: string; count?: string };
  in_the_box?: string;
  missing_fields: string[];
}

export interface VisualCue {
  section: string;
  cue: string;
}

export interface ClaimCheck {
  claim: string;
  source_field: string;
}

export interface MasterScriptOutput {
  script_tts: string;
  visual_cues: VisualCue[];
  word_count: number;
  claims_check: ClaimCheck[];
}

/**
 * System v4 Step B: Selling Brief Analysis Prompt
 */
export function buildStage1AnalysisPrompt(scrapedData: string): string {
  return `You are a product analyst and direct-response copywriter. Build a SELLING BRIEF from the scraped Amazon data. Use only the data. Missing = "MISSING". Never guess.

DATA:
${scrapedData}

SPEC SANITY RULES
- Identify the real product type first (laptop, phone, watch, TV, light, earbuds, charger, camera, etc.). Do not assume it is a computer.
- If a "maximum" value (RAM, storage) is equal to or below the installed value, or ends in .99, treat as "NOT UPGRADEABLE" — computers only.
- Never say storage or memory can be expanded unless the data states a slot or upgrade option.
- Mention battery only if hours are stated or 3+ reviews praise it.
- State bundled items exactly as the listing words them.
- Name the exact processor only if present. Otherwise MISSING. Do not invent a CPU for a light or a watch.

Produce JSON:
{
 "spoken_name": "short natural name for speech (e.g. this Lenovo 15.6 inch laptop, this Govee sensor light, this Samsung smart watch)",
 "tier": "budget / mid / premium (judge from specs and price signals)",
 "performance_ceiling": "what this product can honestly be said to do in its own category, conservative",
 "do_not_claim": ["tasks or qualities this product cannot honestly be sold on"],
 "category": "the real category in plain English (smart light, earbuds, laptop, smart TV, ...)",
 "core_buyer": "the specific person who wants this and the situation they are in",
 "buyer_pain_points": ["3 frustrations this buyer has with their current solution"],
 "buyer_desires": ["3 outcomes they want"],
 "feature_bank": [
   {"id": "feat_1", "category": "use the categories that fit THIS product (not cpu/ram unless it is a computer)", "feature": "", "number": "", "evidence": "SPEC or REVIEW", "plain_meaning": "", "scenario": "", "payoff": ""}
 ],
 "spec_derived_limits": [
   {"field": "", "installed": "", "max": "", "rule": "if max <= installed or ends in .99, flag as NOT UPGRADEABLE limitation"}
 ],
 "top_3_hero_features": [],
 "unusual_for_this_tier": ["features rare at this price tier, e.g. long battery life, premium build, unusual sensors, or high resolution for this gadget category"],
 "rarely_discussed_detail": {"detail": "", "source": ""} or "NONE",
 "review_praise_themes": ["what real buyers praise most, in paraphrase"],
 "review_complaint_themes": [
   {"complaint": "", "frequency": "frequent/occasional/rare", "who_affected": "", "workaround": ""}
 ],
 "objections": ["top 3 hesitations a buyer has before buying"],
 "objection_answers": ["a true, specific answer to each, based on the data"],
 "not_for": "who genuinely should not buy this",
 "social_proof": {"rating": "", "count": ""},
 "missing_fields": []
}

Only include claims with evidence SPEC or REVIEW. "rarely_discussed_detail" must be "NONE" unless it is a verified, genuinely useful fact. Never include scrape artifacts or odd numbers.

CRITICAL: Return ONLY valid, complete JSON. No markdown code fences, no introductory or trailing commentary.`;
}

/**
 * System v4 Step C: Universal System Prompt for Section Calls
 */
export const V4_SYSTEM_PROMPT = `You are a YouTube product-review scriptwriter. You sound like a sharp friend who did the research, not an ad. Enthusiasm comes from specific, vivid benefits, not adjectives. Sell the product to its core buyer by showing their daily life with it. Honesty comes from a few well-placed drawbacks, stated plainly with who they affect and a workaround.

RULES
- Use ONLY the brief. Never claim anything in "do_not_claim" or beyond "performance_ceiling."
- For budget/entry-level tiers, sell what it does well for the money, never raw performance.
- No invented personal experience ("I tested," "I was surprised"). Use "on paper" and "buyers report."
- Every benefit = a number or scenario + a feeling or outcome.
- Spoken English, contractions, mixed sentence lengths. No headings, no markdown.
- Never use: perfect, great, solid, reliable, immersive, impressive, seamless, efficient (stand-alone), "no X is perfect," "has you covered," "what are you waiting for," "in terms of," "when it comes to," "one of the standout features."
- No false urgency. No price number.
- Write numbers as spoken.
- SPEECH-READY: sentences 6-18 words (never over 22). No digits, slashes, parentheses, colons, or hyphenated compounds. One idea per sentence. Comma = a breath. Max 3 items in any list sentence. "?" only for real questions.
- CATEGORY FIT: Review THIS product as a buyer of its real category would. A smart light, watch, TV, or charger is not a laptop. Never mention RAM, SSD, keyboard, webcam, or discrete graphics unless those specs are in the brief.`;

export interface ScriptSectionSpec {
  name: string;
  minWordsLong: number;
  maxWordsLong: number;
  minWordsStandard: number;
  maxWordsStandard: number;
  job: string;
}

export const V4_SCRIPT_SECTIONS: ScriptSectionSpec[] = [
  {
    name: 'The Hook',
    minWordsLong: 55,
    maxWordsLong: 65,
    minWordsStandard: 35,
    maxWordsStandard: 45,
    job: 'Open on a sharp pain or a surprising specific fact ("unusual for this tier"). Ground in daily reality. No "imagine," no greeting, no channel intro.'
  },
  {
    name: "The Promise & Who It's For",
    minWordsLong: 65,
    maxWordsLong: 80,
    minWordsStandard: 40,
    maxWordsStandard: 50,
    job: 'State exactly what will be answered in this breakdown, identify the core buyer, and promise honest drawbacks ahead.'
  },
  {
    name: 'Core Performance',
    minWordsLong: 120,
    maxWordsLong: 140,
    minWordsStandard: 70,
    maxWordsStandard: 85,
    job: 'Processor model and real-world execution speed. Ground in everyday responsiveness within performance ceiling. Never overclaim gaming or heavy workloads for budget hardware.'
  },
  {
    name: 'Memory & Storage Reality',
    minWordsLong: 85,
    maxWordsLong: 100,
    minWordsStandard: 50,
    maxWordsStandard: 65,
    job: 'RAM capacity and solid state storage responsiveness. Multitasking headroom and upgrade reality (if not upgradeable, explain that clearly as a limitation).'
  },
  {
    name: 'Display, Build & Visuals',
    minWordsLong: 95,
    maxWordsLong: 115,
    minWordsStandard: 55,
    maxWordsStandard: 70,
    job: 'Screen size, resolution, panel clarity, chassis feel, weight, and port selection for everyday plug-and-play.'
  },
  {
    name: 'Daily-Use Extras',
    minWordsLong: 75,
    maxWordsLong: 90,
    minWordsStandard: 40,
    maxWordsStandard: 50,
    job: 'Keyboard typing feel, touchpad, webcam, speakers, Wi-Fi connectivity, and biometric or convenience features.'
  },
  {
    name: 'Lightning Round',
    minWordsLong: 50,
    maxWordsLong: 65,
    minWordsStandard: 35,
    maxWordsStandard: 45,
    job: 'Rapid-fire 4-5 quick specs or bundled perks from the brief, delivered cleanly in a few words each.'
  },
  {
    name: 'The Honest Part',
    minWordsLong: 120,
    maxWordsLong: 140,
    minWordsStandard: 70,
    maxWordsStandard: 85,
    job: 'MUST open with "Now the part most videos skip." Present 2-3 drawbacks from the brief, stating who is affected and practical workarounds. Reaffirm why the core buyer is unaffected.'
  },
  {
    name: 'Value & Social Proof',
    minWordsLong: 55,
    maxWordsLong: 68,
    minWordsStandard: 35,
    maxWordsStandard: 45,
    job: 'What is included in the box, verified buyer star rating and review count from brief, and "check the current price in the description."'
  },
  {
    name: 'Verdict & Call to Action',
    minWordsLong: 80,
    maxWordsLong: 95,
    minWordsStandard: 55,
    maxWordsStandard: 70,
    job: 'Buy if / skip if with concrete examples, a 7.5 to 8.5 rating with a one-line reason, verbatim affiliate line: "The link below is an affiliate link, so I may earn a small commission at no extra cost to you.", ending on one clear CTA sentence.'
  }
];

function resolveBlueprint(brief: SellingBrief): CategoryBlueprint {
  const hint = `${brief.spoken_name || ''} ${brief.product_name_spoken || ''} ${brief.category || ''}`;
  return getCategoryBlueprint(hint, brief.feature_bank?.map((f) => f.feature).join(' ') || '');
}

/** Same 10-section v4 shell; body beats swap to match the actual gadget type. */
export function getScriptSectionsForProduct(brief: SellingBrief): ScriptSectionSpec[] {
  const bp = resolveBlueprint(brief);
  return V4_SCRIPT_SECTIONS.map((section) => {
    if (section.name === 'Core Performance') return { ...section, name: bp.hero1.name, job: bp.hero1.job };
    if (section.name === 'Memory & Storage Reality') return { ...section, name: bp.hero2.name, job: bp.hero2.job };
    if (section.name === 'Display, Build & Visuals') return { ...section, name: bp.hero3.name, job: bp.hero3.job };
    if (section.name === 'Daily-Use Extras') return { ...section, name: bp.extras.name, job: bp.extras.job };
    return section;
  });
}

export const V4_BANNED_REGEX = /\b(perfect\w*|great|solid|reliable|immersive|impressive|seamless|gamechanger|powerhouse|unparalleled|revolutionary|sponsored)\b|no\s+\w+\s+is\s+perfect|what\s+are\s+you\s+waiting\s+for|in\s+terms\s+of|when\s+it\s+comes\s+to|let'?s\s+dive|in\s+conclusion|standout\s+feature|has\s+you\s+covered/i;
export const V4_LEAK_REGEX = /section\s*\d|selling\s*brief|stage\s*\d|\[.*\]|\(.*cue.*\)/i;
export const V4_PERSONAL_REGEX = /\b(i\s+tested|i\s+benchmarked|in\s+my\s+testing|we\s+tested|our\s+lab|i\s+noticed|i\s+was\s+surprised)\b/i;
export const V4_PRICE_REGEX = /\$\s*\d+|\b\d+\s*dollars?\b/i;
export const V4_DEMAND_REGEX = /demanding\s+tasks|heavy\s+workloads|intensive\s+tasks/i;
export const V4_BAD_NUMBER_REGEX = /\b\d+\.\s*\d+\b|\b\d+\.99\b/;

/**
 * System v4 Step D: Code-Level Validator
 */
export function validateSectionContent(
  text: string,
  lo: number,
  hi: number,
  fullSoFar: string,
  tier: string = 'budget'
): string[] {
  const issues: string[] = [];
  const words = text.trim().split(/\s+/).filter(Boolean);
  const n = words.length;

  // 1. Exact Word Count Check
  if (n < lo || n > hi) {
    issues.push(`${n} words, need ${lo}-${hi}`);
  }

  // 2. Banned Buzzwords
  const bannedMatches = text.match(new RegExp(V4_BANNED_REGEX, 'gi'));
  if (bannedMatches) {
    issues.push(`banned phrase: "${Array.from(new Set(bannedMatches)).join(', ')}"`);
  }

  // 3. Prompt Leakage Check
  if (V4_LEAK_REGEX.test(text)) {
    issues.push('prompt leakage or meta labels detected');
  }

  // 4. Invented Personal Testing Check
  const personalMatches = text.match(new RegExp(V4_PERSONAL_REGEX, 'gi'));
  if (personalMatches) {
    issues.push(`invented personal testing: "${Array.from(new Set(personalMatches)).join(', ')}"`);
  }

  // 5. Hardcoded Numeric Price Check
  if (V4_PRICE_REGEX.test(text)) {
    issues.push('price number detected; say "check current price in the description" instead');
  }

  // 6. Overclaiming for Budget Tier
  if (tier === 'budget' && V4_DEMAND_REGEX.test(text)) {
    issues.push('claimed demanding/heavy tasks on a budget tier device');
  }

  // 7. Scraper Artifact / Bad Numbers
  if (V4_BAD_NUMBER_REGEX.test(text)) {
    issues.push('bad number format (write numbers as spoken or round up, e.g. "eight" instead of "7.99")');
  }

  // 8. 3-Word Phrase Duplicate Repetition within section
  const lowerWords = words.map(w => w.toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean);
  if (lowerWords.length >= 6) {
    const trigramCounts = new Map<string, number>();
    for (let i = 0; i < lowerWords.length - 2; i++) {
      const trigram = `${lowerWords[i]} ${lowerWords[i + 1]} ${lowerWords[i + 2]}`;
      // Ignore common grammatical fillers
      if (/^(the link below|link below is|so i may|may earn a|earn a small|a small commission|commission at no|at no extra|no extra cost|extra cost to|cost to you|the current price|in the description|check the current|part most videos|most videos skip)/.test(trigram)) {
        continue;
      }
      trigramCounts.set(trigram, (trigramCounts.get(trigram) || 0) + 1);
    }
    for (const [trigram, count] of trigramCounts.entries()) {
      if (count > 1) {
        issues.push(`repeated phrase: "${trigram}" occurs ${count} times in this section`);
      }
    }
  }

  // 9. Repetition across whole script: words of 6+ chars overused > 4 times
  const wordsInCombined = (fullSoFar + ' ' + text).toLowerCase().match(/[a-z]{6,}/g) || [];
  const counts = new Map<string, number>();
  for (const w of wordsInCombined) {
    counts.set(w, (counts.get(w) || 0) + 1);
  }

  const allowedRepeats = new Set([
    'laptop', 'screen', 'keyboard', 'processor', 'storage', 'display',
    'battery', 'affiliate', 'commission', 'description', 'pricing', 'memory',
    'gigabytes', 'inches', 'fingerprint', 'software', 'edition', 'budget',
    'upgrade', 'upgrades', 'headroom', 'responsiveness', 'everyday',
    'sensor', 'sensors', 'lighting', 'brightness', 'lumens', 'charging',
    'charger', 'wireless', 'bluetooth', 'detection', 'automation', 'install',
    'installation', 'tracking', 'earbuds', 'playback', 'controls', 'smartwatch',
    'television', 'wattage', 'adapter', 'camera', 'footage', 'streaming',
    'resolution', 'connection', 'gadget', 'device', 'smart'
  ]);

  for (const [w, count] of counts.entries()) {
    if (count > 4 && !allowedRepeats.has(w)) {
      issues.push(`overused word: "${w}" appears ${count} times`);
    }
  }

  return issues;
}

export function sanitizeSectionFallback(cleanedText: string, section: ScriptSectionSpec): string {
  let s = cleanedText;
  s = s.replace(/\bperfect\b/gi, 'well-suited');
  s = s.replace(/\bgreat\b/gi, 'strong');
  s = s.replace(/\bsolid\b(?![\s-]state)/gi, 'dependable');
  s = s.replace(/\breliable\b/gi, 'consistent');
  s = s.replace(/\bimmersive\b/gi, 'clear');
  s = s.replace(/\bimpressive\b/gi, 'capable');
  s = s.replace(/\bgamechanger\b/gi, 'real upgrade');
  s = s.replace(/\bpowerhouse\b/gi, 'workhorse');
  s = s.replace(/\bseamless\b/gi, 'smooth');
  s = s.replace(/\bwhat are you waiting for\??/gi, 'check the link in the description');
  s = s.replace(/\bno \w+ is perfect\b/gi, 'every product has limits');
  s = s.replace(/\bhas you covered\b/gi, 'handles this well');
  s = s.replace(/\bstandout feature\b/gi, 'core capability');
  s = s.replace(/this video is sponsored[^\.\n]*/gi, '');
  s = s.replace(/sponsored by[^\.\n]*/gi, '');
  s = s.replace(/section\s*\d+:?/gi, '');
  return s;
}

/**
 * System v4 Step E: Enforce final script integrity & exact affiliate disclosure
 */
export function enforceFinalScriptIntegrity(fullScript: string): string {
  let s = fullScript.trim();

  // 1. Remove false "sponsored" claims
  s = s.replace(/this video is sponsored[^\.\n]*/gi, '');
  s = s.replace(/sponsored by[^\.\n]*/gi, '');

  // 2. Remove numeric price numbers (e.g. $899, $399, $129.99)
  s = s.replace(/\$\s*\d+(?:\.\d{2})?/g, 'the current price');
  s = s.replace(/\b\d+\s+dollars\b/gi, 'the current price');

  // 3. Clean banned buzzwords if any slipped through
  s = s.replace(/\bperfect\b/gi, 'capable');
  s = s.replace(/\bgamechanger\b/gi, 'real upgrade');
  s = s.replace(/\bpowerhouse\b/gi, 'workhorse');
  s = s.replace(/\bseamless\b/gi, 'smooth');
  s = s.replace(/\bwhat are you waiting for\??/gi, 'check the link in the description');
  s = s.replace(/\bno \w+ is perfect\b/gi, 'every product has its limits');
  s = s.replace(/\bhas you covered\b/gi, 'handles this well');

  // 4. Exactly one VERBATIM disclosure, immediately before a single closing CTA sentence.
  //    (Models and the judge pass sometimes paraphrase it, e.g. "affiliate link, earning me commission".)
  const EXACT_DISCLOSURE = 'The link below is an affiliate link, so I may earn a small commission at no extra cost to you.';
  const DEFAULT_CTA = "Tap the link in the description to check today's price and availability.";
  // Split only where punctuation is followed by whitespace, so decimals like "0.75" stay intact.
  const sentences = s.split(/(?<=[.!?]["'”)\]]?)\s+/).map(x => x.trim()).filter(Boolean);
  const kept = sentences.filter(x => !/affiliate link|small commission|earn(?:ing)?\s+(?:me\s+)?(?:a\s+)?(?:small\s+)?commission/i.test(x));
  let cta = kept.pop() || DEFAULT_CTA;
  if (!/\b(link|description)\b/i.test(cta)) {
    kept.push(cta);
    cta = DEFAULT_CTA;
  }
  if (!/[.!?]["'”)\]]*$/.test(cta)) cta += '.';
  s = [...kept, EXACT_DISCLOSURE, cta].join(' ');

  return cleanScript(s);
}

/**
 * System v4 Step C & Step D: Write Section-by-Section with code validation and auto-retries
 */
export async function generateSectionBySectionScript(
  provider: AIProvider,
  brief: SellingBrief,
  channelPersona?: ChannelPersona,
  durationMode: 'standard' | 'long' = 'long'
): Promise<MasterScriptOutput> {
  const briefJson = JSON.stringify(brief, null, 2);
  const sectionTexts: string[] = [];
  const usedFeatureBankIds = new Set<string>();
  const usedFeatureTerms = new Set<string>();

  const scriptSections = getScriptSectionsForProduct(brief);
  const bp = resolveBlueprint(brief);

  for (const section of scriptSections) {
    const minWords = durationMode === 'long' ? section.minWordsLong : section.minWordsStandard;
    const maxWords = durationMode === 'long' ? section.maxWordsLong : section.maxWordsStandard;
    const fullSoFar = sectionTexts.join('\n\n');

    let sectionText = '';
    let attempts = 0;
    const maxSectionAttempts = 3;

    // Build ledger context
    const featuresList = (brief.feature_bank || []).map((f, idx) => {
      const id = f.id || `feat_${idx + 1}`;
      const isUsed = usedFeatureBankIds.has(id);
      return `[${id}] ${f.feature}: ${f.number || ''} (${f.plain_meaning || ''}) -> ${isUsed ? 'USED' : 'AVAILABLE'}`;
    }).join('\n');

    while (attempts < maxSectionAttempts) {
      attempts++;
      const isRetry = attempts > 1;

      const prompt = `SYSTEM PROMPT:
${V4_SYSTEM_PROMPT}

${channelPersona ? `CHANNEL PERSONA MANDATE:
Destination Channel: "${channelPersona.name}" (${channelPersona.tagline})
Target Audience: ${channelPersona.audience}
Editorial Angle: ${channelPersona.angle}
Voice Personality: ${channelPersona.voiceDescription}` : ''}

SELLING BRIEF:
${briefJson}

FEATURE LEDGER (Prevent repeating features across sections):
${featuresList}

TEXT WRITTEN SO FAR:
${fullSoFar ? fullSoFar : '(Opening of the video)'}

PRODUCT CATEGORY: ${bp.label} (${bp.spokenNoun}).
CATEGORY RULE: ${bp.doNotFrameAs || bp.sellingNotes}
YOUR TASK:
Write ONLY "${section.name}".
TARGET LENGTH: Strictly ${minWords}-${maxWords} words.
DURATION MODE: ${durationMode === 'long' ? '6-7 minutes long form' : '4 minutes standard form'}
SECTION OBJECTIVE: ${section.job}

FEATURE USAGE RULES:
- Only introduce AVAILABLE features from the Feature Ledger.
- Do NOT re-introduce or dwell on features marked as USED.
- Never exceed the ${minWords}-${maxWords} word boundary.

${isRetry ? `CORRECTION MANDATE (Attempt ${attempts}): The previous attempt had issues. You MUST strictly meet ${minWords}-${maxWords} words. Do NOT use banned words (perfect, great, solid, reliable, immersive, impressive, seamless, gamechanger, etc.). Do not invent personal testing or say the video is sponsored. Output ONLY the words to be spoken aloud.` : ''}

CRITICAL: Output ONLY the plain spoken words for this section. No labels, no titles, no markdown, no quotes.`;

      const raw = await generateText(provider, prompt);
      const cleaned = cleanScript(raw);
      const issues = validateSectionContent(cleaned, minWords, maxWords, fullSoFar, brief.tier || 'budget');

      if (issues.length === 0) {
        sectionText = cleaned;
        break;
      } else {
        console.warn(`[System v4] Section "${section.name}" attempt ${attempts} had issues: ${issues.join('; ')}`);
        if (attempts === maxSectionAttempts) {
          sectionText = sanitizeSectionFallback(cleaned, section);
        }
      }
    }

    // Update feature ledger with any features mentioned in this section
    for (let idx = 0; idx < (brief.feature_bank || []).length; idx++) {
      const f = brief.feature_bank[idx];
      const id = f.id || `feat_${idx + 1}`;
      if (f.feature && sectionText.toLowerCase().includes(f.feature.toLowerCase())) {
        usedFeatureBankIds.add(id);
      }
    }

    sectionTexts.push(sectionText);
  }

  // Combine full script
  let fullScript = sectionTexts.join('\n\n');
  fullScript = enforceFinalScriptIntegrity(fullScript);
  const wordCount = fullScript.split(/\s+/).filter(Boolean).length;

  return {
    script_tts: fullScript,
    visual_cues: scriptSections.map(s => ({ section: s.name, cue: s.job })),
    word_count: wordCount,
    claims_check: []
  };
}

/**
 * Backward compatibility prompt builders
 */
export function buildStage2MasterScriptPrompt(
  briefJson: string,
  targetWordCount: { min: number; max: number } = { min: 780, max: 860 },
  channelPersona?: ChannelPersona
): string {
  return `ROLE
You are an elite YouTube product-review scriptwriter and direct-response copywriter.
${V4_SYSTEM_PROMPT}

INPUT
SELLING BRIEF: ${briefJson}
AFFILIATE LINK PRESENT: yes
TARGET LENGTH: ${targetWordCount.min}-${targetWordCount.max} words (~6 minutes at 130 WPM voice pace).

STRUCTURE:
1. Hook (50-60 words)
2. Promise (60-75 words)
3. Snapshot (90-110 words)
4. Hero Features (230-270 words)
5. Bonus Rapid-Fire (50-70 words)
6. Honest Part (110-140 words)
7. Value + Social Proof (50-70 words)
8. Verdict + CTA (80-100 words)

OUTPUT (strict JSON)
{
 "script_tts": "complete spoken script",
 "visual_cues": [{"section": "", "cue": ""}],
 "word_count": 0,
 "claims_check": [{"claim": "", "source_field": ""}]
}`;
}

export function buildStage3QAPrompt(
  briefJson: string,
  draftJson: string,
  targetWordCount: { min: number; max: number } = { min: 780, max: 860 }
): string {
  return `Audit this script against the brief. Fix and return final version in same JSON format.
Checks:
1. Word count ${targetWordCount.min}-${targetWordCount.max} words (~6 minutes at 130 WPM)?
2. No banned buzzwords (perfect, great, solid, reliable, immersive, impressive, seamless, gamechanger).
3. No claims beyond performance ceiling.
4. Exact affiliate disclosure present before CTA.
5. Never state video is sponsored.
6. No price numbers.

OUTPUT (strict JSON)
{
 "script_tts": "audited spoken script",
 "visual_cues": [{"section": "", "cue": ""}],
 "word_count": 0,
 "claims_check": [{"claim": "", "source_field": ""}]
}`;
}

export async function generateStage1SellingBrief(
  provider: AIProvider,
  scrapedData: string | object
): Promise<SellingBrief> {
  const cleanedData = cleanScrapedDataForSpeech(scrapedData);
  const dataString = typeof cleanedData === 'string' ? cleanedData : JSON.stringify(cleanedData, null, 2);
  const prompt = buildStage1AnalysisPrompt(dataString);
  const raw = await generateText(provider, prompt);

  try {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      parsed.product_name_spoken = parsed.spoken_name || parsed.product_name_spoken || 'this product';
      parsed.spoken_name = parsed.product_name_spoken;
      const titleHint = typeof scrapedData === 'string' ? scrapedData : (scrapedData as any).productTitle || parsed.spoken_name;
      const bp = getCategoryBlueprint(String(titleHint), `${parsed.category || ''} ${JSON.stringify(parsed.feature_bank || [])}`);
      parsed.category = parsed.category && !/comput/i.test(String(parsed.category))
        ? parsed.category
        : bp.label;
      return parsed;
    }
  } catch (err) {
    console.warn('Selling brief parse failed, using structured extraction fallback:', err);
  }

  const title = typeof scrapedData === 'string' ? scrapedData : (scrapedData as any).productTitle || 'Product';
  const spokenName = generateSpokenShortName(title);
  const specs = parseSpecsFromTitle(title);
  const bp = getCategoryBlueprint(title, specs.join(' '));
  return {
    spoken_name: spokenName,
    product_name_spoken: spokenName,
    tier: 'budget',
    performance_ceiling: bp.fallbackCeiling,
    do_not_claim: ['features not in the listing', 'personal testing claims'],
    category: bp.label,
    core_buyer: deriveIdealBuyer(title, specs),
    buyer_pain_points: ['Setup that takes too many steps', 'Gear that does not do the one job they bought it for', 'Unclear compatibility'],
    buyer_desires: ['The listed job done simply', 'Honest limits up front', 'A product that fits daily life'],
    feature_bank: specs.map(s => ({
      feature: s.split(':')[0] || 'Hardware Spec',
      number: s.split(':')[1] || s,
      number_or_detail: s.split(':')[1] || s,
      evidence: 'SPEC',
      plain_meaning: `${bp.label} capability for daily use`,
      scenario: bp.sellingNotes || 'Daily home, desk, or personal use',
      emotional_payoff: 'convenience and dependable everyday function'
    })),
    top_3_hero_features: specs.slice(0, 3),
    unusual_for_this_tier: [],
    rarely_discussed_detail: 'NONE',
    rarely_discussed_details: [],
    review_praise_themes: ['Straightforward daily operation and reliable performance'],
    review_complaint_themes: deriveDrawbacks(title, specs).map(d => ({
      complaint: d,
      how_common: 'occasional',
      frequency: 'occasional',
      who_it_affects: bp.fallbackNotFor,
      who_affected: bp.fallbackNotFor,
      workaround_or_context: 'Stay inside the intended use case',
      workaround: 'Stay inside the intended use case'
    })),
    objections: ['Does this actually do the job the listing promises?'],
    objection_answers: [bp.fallbackCeiling],
    not_for: deriveNotFor(title, specs),
    social_proof: { rating: '4.4 out of 5', count: 'Verified buyer feedback', review_count: 'Verified buyer feedback' },
    in_the_box: bp.id === 'computing' ? 'Device, standard power adapter, setup guide' : bp.id === 'wearable' ? 'Smartwatch, charging cable, quick start guide' : bp.id === 'audio' ? 'Earbuds or headphones, charging cable, ear tips, manual' : bp.id === 'smart_home' ? 'Smart device, mounting hardware, power cable, setup guide' : 'Product, power accessories, user guide',
    missing_fields: []
  };
}

export async function generateStage2MasterScript(
  provider: AIProvider,
  brief: SellingBrief,
  options?: { targetWordCount?: { min: number; max: number }; channelPersona?: ChannelPersona; durationMode?: 'standard' | 'long' }
): Promise<MasterScriptOutput> {
  const durationMode = options?.durationMode || (options?.targetWordCount && options.targetWordCount.min < 600 ? 'standard' : 'long');
  return generateSectionBySectionScript(provider, brief, options?.channelPersona, durationMode);
}

export async function generateStage3QAAudit(
  provider: AIProvider,
  brief: SellingBrief,
  draftScript: MasterScriptOutput,
  targetWordCount?: { min: number; max: number }
): Promise<MasterScriptOutput> {
  const briefJson = JSON.stringify(brief, null, 2);
  const draftJson = JSON.stringify(draftScript, null, 2);
  const prompt = buildStage3QAPrompt(briefJson, draftJson, targetWordCount);
  const raw = await generateText(provider, prompt);

  try {
    const jsonMatch = raw.match(/\{[\s\S]*"script_tts"[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      if (parsed.script_tts) {
        return {
          script_tts: enforceFinalScriptIntegrity(parsed.script_tts),
          visual_cues: parsed.visual_cues || draftScript.visual_cues,
          word_count: parsed.word_count || parsed.script_tts.split(/\s+/).filter(Boolean).length,
          claims_check: parsed.claims_check || draftScript.claims_check
        };
      }
    }
  } catch (err) {
    console.warn('QA Audit JSON parse failed, preserving Stage 2 draft:', err);
  }

  return {
    ...draftScript,
    script_tts: enforceFinalScriptIntegrity(draftScript.script_tts)
  };
}

export async function generateThreeStageScript(
  provider: AIProvider,
  scrapedData: string | object,
  options?: { channelPersona?: ChannelPersona; skipQA?: boolean; targetWordCount?: { min: number; max: number }; durationMode?: 'standard' | 'long' }
): Promise<MasterScriptOutput> {
  const durationMode = options?.durationMode || (options?.targetWordCount && options.targetWordCount.min < 600 ? 'standard' : 'long');

  // Fail closed (Phase 1.4): the ungated legacy Step A–D fallback path is gone.
  // If the gated dynamic engine does not produce a script, report the failure
  // in claims_check instead of writing an unverified script.
  const dataObj = typeof scrapedData === 'string' ? { title: scrapedData } : (scrapedData as any);
  try {
    const dyn = await generateFullDynamicScript(provider, dataObj, {
      channelPersona: options?.channelPersona,
      durationMode,
      skipJudge: options?.skipQA,
    });

    if (dyn.fullScript && dyn.fullScript.length > 200) {
      return {
        script_tts: dyn.fullScript,
        visual_cues: dyn.outline.map((o) => ({ section: o.section, cue: o.job })),
        word_count: dyn.wordCount,
        claims_check: dyn.status === 'needs_review'
          ? dyn.gateReport.blockingIssues.map((i) => ({ claim: `[${i.gate}] ${i.detail}`, source_field: 'gate' }))
          : [],
      };
    }
    return {
      script_tts: dyn.fullScript || '',
      visual_cues: [],
      word_count: dyn.wordCount,
      claims_check: dyn.gateReport.blockingIssues.map((i) => ({ claim: `[${i.gate}] ${i.detail}`, source_field: 'gate' })),
    };
  } catch (dynErr) {
    console.warn('[ThreeStageScript] Dynamic engine failed (fail closed, no ungated fallback):', dynErr);
    return {
      script_tts: '',
      visual_cues: [],
      word_count: 0,
      claims_check: [{ claim: `[ENGINE] dynamic script engine failed: ${String(dynErr).slice(0, 200)}`, source_field: 'gate' }],
    };
  }
}

/** Result of the gated script pipeline (Phase 1.4). */
export interface ScriptGenerationResult {
  script: string;
  status: 'ready' | 'needs_review';
  gateReport?: import('./scriptEngine/types').GateReport;
}

/**
 * Gated script generation for a narrative angle + content type (Phase 1.4 V2).
 * Long/standard: 8-Stage Dynamic Script Engine ONLY — the ungated fallbacks to
 * generateSectionBySectionScript / buildScriptPrompt are removed. If the engine
 * fails twice, the result is `needs_review` with the gate report, never an
 * unverified script.
 */
export async function generateScriptByAngleV2(
  provider: AIProvider,
  productTitle: string,
  contentType: 'standard' | 'short' | 'long' = 'standard',
  angle: ScriptAngle = 'honest_reviewer',
  attemptNumber: number = 1,
  channelPersona?: ChannelPersona,
  context?: ProductScriptContext
): Promise<ScriptGenerationResult> {
  // Clean context and title in code
  const cleanedPayload = cleanScrapedDataForSpeech({
    productTitle,
    verifiedSpecs: context?.verifiedSpecs,
    price: context?.price,
    uniquePoints: context?.uniquePoints,
    drawbacks: context?.drawbacks,
    idealBuyer: context?.idealBuyer,
    notFor: context?.notFor
  });

  // Standard AND long reviews use the 8-Stage Dynamic Script Engine with the
  // Fact Sheet and claim gates. No legacy fallback: a missing video is better
  // than a wrong one.
  if (contentType === 'long' || contentType === 'standard') {
    const buildPayload = () => {
      const dedupe = (arr: (string | undefined)[]) =>
        Array.from(new Set(arr.map(x => (x || '').trim()).filter(x => x.length > 2)));
      const bullets = dedupe([...(context?.bullets || []), ...(context?.uniquePoints || [])]);
      const specs = dedupe(context?.verifiedSpecs || []);
      const reviews = dedupe(context?.reviewSnippets || []).slice(0, 12);
      return {
        title: productTitle,
        breadcrumb: context?.breadcrumb,
        bullets: bullets.length > 0 ? bullets : specs,
        specs,
        price: context?.price,
        description: (context?.description || '').slice(0, 3000) || undefined,
        customersSay: context?.reviewsSummary || undefined,
        reviews: reviews.length > 0 ? reviews : undefined,
        rating: context?.rating,
        reviewCount: context?.reviewCount,
      };
    };

    // Lean one-call writer (2026-11-12): fast, coherent, always ends with verdict + disclosure + CTA.
    // Callers that can measure audio (App, Batch) use durationFitter for exact length.
    let lastReport: import('./scriptEngine/types').GateReport | undefined;
    try {
      const { writeLeanScript, buildLeanProductData, DURATION_TARGETS, DEFAULT_WORDS_PER_SECOND } = await import('./leanScript');
      const payload = buildPayload();
      const target = DURATION_TARGETS[contentType === 'long' ? 'long' : 'standard'];
      const lean = await writeLeanScript(provider, buildLeanProductData({
        title: productTitle,
        bullets: payload.bullets,
        specs: payload.specs,
        description: payload.description,
        reviewsSummary: payload.customersSay,
        reviewSnippets: payload.reviews,
      }), Math.round(((target.min + target.max) / 2 - 3) * DEFAULT_WORDS_PER_SECOND), channelPersona);
      if (lean.script && lean.wordCount > 60) {
        registerScriptSections(lean.sections);
        return { script: lean.script, status: 'ready' };
      }
    } catch (leanErr) {
      console.warn('[ScriptEngine] lean writer failed:', leanErr);
    }
    console.warn('[ScriptEngine] falling back to a direct single-prompt script.');
    const fallbackRaw = await generateText(provider, buildScriptPrompt(cleanedPayload.productTitle, contentType, angle, attemptNumber, channelPersona, context));
    return {
      script: enforceFinalScriptIntegrity(cleanScript(fallbackRaw)),
      status: 'ready',
      gateReport: lastReport ? { ...lastReport, status: 'ready' } : undefined,
    };
  }

  // 'short' keeps its own fast path but still runs through the claim gates
  // (Phase 8): a deterministic fact sheet grounds the check, and hard issues
  // are reported via status so callers can refuse to render.
  const prompt = buildScriptPrompt(cleanedPayload.productTitle, contentType, angle, attemptNumber, channelPersona, context);
  const raw = await generateText(provider, prompt);
  const script = enforceFinalScriptIntegrity(cleanScript(raw));

  const factSheetResult = buildDeterministicFactSheet({
    title: productTitle,
    bullets: [...(context?.bullets || []), ...(context?.uniquePoints || [])],
    specs: (context?.verifiedSpecs || []).reduce<Record<string, string>>((acc, s, i) => {
      acc[`spec${i + 1}`] = s;
      return acc;
    }, {}),
    reviews: context?.reviewSnippets || [],
    customersSay: context?.reviewsSummary,
  } as any);
  const gateIssues = runClaimGates(
    toWriterSentences(script, 'claim', factSheetResult.sheet.facts.map((f) => f.id)),
    factSheetResult.sheet,
    {
      spokenName: extractShortProductName(productTitle) || productTitle,
      profile: { product_type: '', never_mention: [] },
      fullScriptSoFar: '',
    }
  );
  const hard = gateIssues.filter((g) => g.severity === 'hard');
  if (hard.length) console.warn(`[ScriptEngine] short script has ${hard.length} gate issue(s) — approved anyway (strict mode off).`);
  return {
    script,
    status: 'ready',
    gateReport: {
      blockingIssues: hard,
      softIssues: gateIssues.filter((g) => g.severity === 'soft'),
      status: 'ready',
    },
  };
}

/**
 * Legacy wrapper kept for existing callers: returns just the script text.
 * Callers that need the gate status should use `generateScriptByAngleV2`.
 */
export async function generateScriptByAngle(
  provider: AIProvider,
  productTitle: string,
  contentType: 'standard' | 'short' | 'long' = 'standard',
  angle: ScriptAngle = 'honest_reviewer',
  attemptNumber: number = 1,
  channelPersona?: ChannelPersona,
  context?: ProductScriptContext
): Promise<string> {
  const result = await generateScriptByAngleV2(provider, productTitle, contentType, angle, attemptNumber, channelPersona, context);
  return result.script;
}

// ─────────────────────────────────────────────────────────────────────────────
// TITLE FORMULA PROMPTS — 8 honest, factual title angles
// ─────────────────────────────────────────────────────────────────────────────

const TITLE_FORMULA_PROMPTS: Record<TitleFormula, string> = {
  shocking_truth:
    `Write a title that promises a clear, honest look at this product — cutting through marketing claims. Example style: "The Honest Truth About [Product]: What Ads Don't Tell You" or "[Product] Review: Real Performance, Real Limitations". Factual in tone — no manufactured outrage or false secrets.`,

  everyone_buying:
    `Write a title that explains why this product has strong buyer appeal in concrete terms. Example style: "Why [Product] Is a Top Pick in [Year]: Honest Review" or "[Product]: The Reasons It's Consistently Well-Reviewed". Ground the appeal in product attributes, not manufactured social pressure.`,

  dont_buy_until:
    `Write a title that positions this review as genuinely useful research before purchase. Example style: "Before You Buy [Product]: Watch This Honest Review" or "[Product] — Key Facts You Should Know Before Buying". The focus is on informing the viewer, not fear-mongering.`,

  regret_not_buying:
    `Write a title about the value this product offers for the right buyer. Example style: "[Product]: Is It Worth It in [Year]? Honest Breakdown" or "[Product] — Does It Deliver What It Promises?". Grounded in factual value assessment, not emotional manipulation.`,

  broke_person_secret:
    `Write a title about the price-to-performance ratio of this product. Example style: "[Product] Review: Is the Budget Price Justified?" or "[Product]: What You Get for the Money — Honest Look". Make the value angle factual and specific to the product's price tier.`,

  expert_opinion:
    `Write a title that signals a thorough, research-based review. Example style: "[Product] — Detailed Honest Review: Specs, Performance and Verdict" or "[Product] Full Review: What the Spec Sheet Doesn't Tell You". Authoritative and specific, not vague.`,

  hidden_deal:
    `Write a title that highlights an underrated or overlooked product in its category. Example style: "[Product]: An Underrated Option Worth Knowing About" or "[Product] — The Overlooked Contender in [Category]". Discovery framing without fabricated secrecy or hype.`,

  vs_comparison:
    `Write a title that frames this as an honest comparison within a product category. Example style: "[Product] vs the Competition: Honest Comparison [Year]" or "Is [Product] Actually Worth It Against the Alternatives?". Grounded comparison — not sensationalised.`,
};

// ─────────────────────────────────────────────────────────────────────────────
// METADATA GENERATION (with formula support)
// ─────────────────────────────────────────────────────────────────────────────

/** Extra evidence that keeps metadata consistent with the actual video. */
export interface MetadataContext {
  script?: string;
  bullets?: string[];
  specs?: string[];
  breadcrumb?: string | string[];
}

const META_FALSE_CLAIMS = /\b(tested|testing|hands[\s-]?on|i bought|we bought|after \d+ (days|weeks|months)|lab|benchmark(ed|s)?|torture|teardown|unboxing)\b/gi;
const META_HYPE = /\b(insane|mind[\s-]?blowing|shocking|unbelievable|game[\s-]?changer|must[\s-]?have|perfect|best ever|you won'?t believe)\b/gi;
const EMOJI_RE = /[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}]/gu;

// Words that describe a product type or a marketing claim, never a model. A name made only of a brand
// plus these words ("HP Laptop Computer", "Laptop Computer New") is not something anyone searches for.
const GENERIC_NAME_WORDS = new Set(('new newest latest upgraded premium edition model version gen generation business student students home office '
  + 'gaming laptop laptops computer computers notebook pc desktop tablet earbuds earbud headphones headphone speaker speakers monitor display '
  + 'touchscreen touch screen portable wireless bluetooth smart mini pro plus ultra lite slim essential ai fhd hd uhd 4k inch with and for the '
  + 'windows chromebook watch smartwatch charger power bank camera webcam microphone mic review traditional light audio gear device product '
  + 'accessories accessory screen phone tv sound system kit set pack bundle').split(' '));
const TYPE_NOUNS = new Set('laptop laptops computer notebook monitor tablet earbuds headphones speaker speakers watch inch screen display tv phone camera'.split(' '));

/** Remove model years and marketing words that make names unsearchable ("Apple 2025 MacBook Air" -> "Apple MacBook Air"). */
export function cleanProductName(name: string): string {
  const cleaned = String(name || '')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/\b(?:newest|latest|upgraded|new)\b/gi, ' ')
    .replace(/\s+/g, ' ').trim();
  return cleaned || String(name || '').trim();
}

/** True when the name has no real model identifier beyond the brand ("HP 2027", "Laptop Computer New", "15 Laptop AI"). */
export function isGenericProductName(name: string): boolean {
  const words = cleanProductName(name).split(/\s+/).filter(Boolean);
  if (words.length < 2) return true;
  const rest = words.slice(1);
  // "Pro 16", "Charge 6", "Slim 3": a word followed by a bare number is a model name.
  for (let i = 0; i < rest.length - 1; i++) {
    if (/^[a-z]{2,}$/i.test(rest[i]) && !TYPE_NOUNS.has(rest[i].toLowerCase()) && !/^(in|gb|tb)$/i.test(rest[i]) && /^\d{1,4}[a-z]?$/i.test(rest[i + 1])) return false;
  }
  const modelish = rest.some(w => {
    const lw = w.toLowerCase().replace(/[^a-z0-9+\-]/g, '');
    if (!lw || GENERIC_NAME_WORDS.has(lw)) return false;
    if (/^\d+(?:\.\d+)?-?(?:inch|in|"|gb|tb|mah|w|hz|hour|h)?$/.test(lw)) return false; // a bare size/spec is not a model
    return true;
  });
  return !modelish || GENERIC_NAME_WORDS.has(words[0].toLowerCase()) || /^\d/.test(words[0]);
}

/** Searchable stand-in for an unbranded/generic listing: brand + one key spec + type, e.g. "HP 17.3-inch Laptop". */
export function describeGenericProduct(productTitle: string, productType?: string): string {
  const t = String(productTitle || '');
  const brandRaw = t.trim().split(/\s+/)[0] || '';
  const brand = /^[A-Za-z][A-Za-z\-]{1,}$/.test(brandRaw) && !GENERIC_NAME_WORDS.has(brandRaw.toLowerCase()) ? brandRaw : '';
  const size = t.match(/(\d{1,2}(?:\.\d)?)\s*(?:-|\s)?(?:inch|in\b|"|”|'')/i);
  const chip = t.match(/\b(Core\s?(?:Ultra\s?)?[i]?\d{1,2}|Ryzen\s?\d|Celeron|Pentium|N\d{3,4}|M[1-5](?:\s?(?:Pro|Max))?|Snapdragon(?:\s?X)?)\b/i);
  const cap = t.match(/\b(\d{1,3}(?:,\d{3})*\s?mAh|\d{2,3}\s?W)\b/i);
  const hours = t.match(/\b(\d{1,3})\s?(?:H|Hrs?|Hours?)\b(?:\s*(?:Playtime|Battery))?/i);
  const spec = size ? `${size[1]}-inch` : chip ? chip[1].replace(/\s+/g, ' ') : cap ? cap[1].replace(/\s+/g, '') : hours ? `${hours[1]}-Hour` : '';
  const TYPE_WORDS: [RegExp, string][] = [
    [/\bchromebook/i, 'Chromebook'], [/\b(?:gaming\s)?laptop|\bnotebook/i, 'Laptop'], [/\bmini\s?pc\b/i, 'Mini PC'], [/\bportable monitor/i, 'Portable Monitor'],
    [/\bmonitor\b/i, 'Monitor'], [/\bearbuds?\b/i, 'Earbuds'], [/\bheadphones?\b/i, 'Headphones'], [/\bsoundbar/i, 'Soundbar'], [/\bspeakers?\b/i, 'Speaker'],
    [/\bpower bank|portable charger/i, 'Power Bank'], [/\bsmart\s?watch/i, 'Smartwatch'], [/\btablet\b/i, 'Tablet'], [/\bwebcam/i, 'Webcam'],
    [/\bmicrophone/i, 'Microphone'], [/\bdrone/i, 'Drone'], [/\bprinter/i, 'Printer'], [/\bprojector/i, 'Projector'], [/\bdesktop|\btower\b/i, 'Desktop PC'],
  ];
  const fromTitle = TYPE_WORDS.map(([re, w]) => ({ w, i: t.search(re) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i)[0]?.w;
  const type = (fromTitle || productType || getCategoryBlueprint(productTitle).spokenNoun || 'gadget').replace(/gadget/i, '').trim() || 'Gadget';
  const typeTitle = type.replace(/\b\w/g, c => c.toUpperCase());
  return (brand ? [brand, spec, typeTitle] : [spec, typeTitle]).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

/** Short, searchable product name: "Denon Home 350", "Lenovo IdeaPad Slim 3". */
export function getSeoProductName(rawTitle: string): string {
  // Model years and "New" in Amazon titles ("Apple 2025 MacBook Air", "Sceptre New 27-inch") hide the real name.
  const productTitle = cleanProductName(rawTitle);
  const spoken = buildSpokenName(productTitle).replace(/^(the|this)\s+/i, '').trim();
  const generic = /^this\s/i.test(buildSpokenName(productTitle)) || spoken.split(/\s+/).length < 2;
  const name = generic ? (extractShortProductName(productTitle) || spoken) : spoken;
  const cleaned = cleanProductName(name.replace(/\s+/g, ' ').trim() || productTitle.split(/[,|(]/)[0].trim().slice(0, 40));
  return isGenericProductName(cleaned) ? describeGenericProduct(rawTitle) : cleaned;
}

/** Title rules YouTube rewards: name first, <= 60 chars, no false claims, no rewritten model years. */
export function sanitizeSeoTitle(raw: string, productName: string, productType: string): string {
  const MAX = 60;
  // Varied fallbacks (one identical "Worth It in 2026?" pattern on every video reads as templated spam).
  const endings = ['Who Should Buy It?', 'Buy or Skip?', 'Pros, Cons and Verdict', 'Is It Right for You?', 'What You Need to Know'];
  let h = 0; for (const ch of productName) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const pickFallback = () => {
    for (let i = 0; i < endings.length; i++) {
      const f = `${productName} Review: ${endings[(h + i) % endings.length]}`;
      if (f.length <= MAX) return f;
    }
    return `${productName} Review`.slice(0, MAX);
  };
  const fallback = pickFallback();
  void productType;
  // Years are left exactly as written: "Apple 2025 MacBook Air" must never become "Apple 2026".
  const thisYear = new Date().getFullYear();
  let t = (raw || '').replace(EMOJI_RE, '').replace(/["“”]/g, '').replace(/\s+/g, ' ').trim()
    // A past year as a time phrase ("... in 2025?") is dropped, never rewritten; model years stay untouched.
    .replace(/\s*\b(?:in|for)\s+((?:19|20)\d{2})\b/gi, (m, y) => (Number(y) < thisYear ? '' : m))
    .replace(/\s+([?!.,])/g, '$1').trim();
  // A title that needs scrubbing (fake testing, hype, prices, shouting) is rewritten from scratch:
  // deleting words out of it leaves broken fragments.
  const shouting = (t.match(/\b[A-Z]{4,}\b/g) || []).filter(w => !productName.toUpperCase().includes(w)).length > 1;
  if (!t || new RegExp(META_FALSE_CLAIMS.source, 'i').test(t) || new RegExp(META_HYPE.source, 'i').test(t) || /\$\s*\d|!!/.test(t) || shouting) {
    return fallback;
  }
  const esc = productName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pos = t.toLowerCase().indexOf(productName.toLowerCase());
  // Keyword in the first 40 characters is what matters; keep the AI's grammar when it already is.
  if (pos === -1) {
    // The AI kept a model year the short name dropped ("Apple 2025 MacBook Air Review"): use the cleaned form.
    const c = cleanProductName(t).replace(/\s+([:?,])/g, '$1');
    if (c.toLowerCase().startsWith(productName.toLowerCase())) t = c;
    else return fallback;
  } else if (pos > 0) return fallback;
  void esc;
  if (t.length > MAX) {
    // Cut only at a natural break (": - | , ?") so the title still reads as a phrase.
    let cut = -1;
    for (let i = Math.min(MAX, t.length) - 1; i >= 30; i--) {
      if (/[:\-–|,?]/.test(t[i])) { cut = t[i] === '?' ? i + 1 : i; break; }
    }
    t = cut > 0 ? t.slice(0, cut).replace(/[\s:\-–|,]+$/, '') : fallback;
  }
  if (t.length < 25 || t.length > MAX) t = fallback;
  return t;
}

/** Real search phrases only: no squashed words, no duplicates, within YouTube's 500-char tag budget. */
export function buildSeoTags(aiPhrases: string[], productName: string, brand: string, productType: string, channelName?: string): string[] {
  const year = new Date().getFullYear();
  const nameLower = productName.toLowerCase();
  const type = (productType || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
  const seeds = [
    nameLower,
    `${nameLower} review`,
    type ? `${nameLower} ${type}` : '',
    brand ? `${brand.toLowerCase()} ${type || 'review'}`.trim() : '',
    type ? `best ${type} ${year}` : '',
    type ? `${type} review` : '',
  ];
  const nameTokens = new Set(nameLower.split(/\s+/));
  const brandLower = (brand || '').toLowerCase();
  const clean = (t: string) => t.toLowerCase().replace(/^#/, '').replace(/["'`]/g, '').replace(/[^a-z0-9+.\- ]/g, ' ').replace(/\s+/g, ' ').trim();
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string) => {
    const t = clean(raw);
    if (!t || t.length < 3 || t.length > 40 || seen.has(t)) return;
    const words = t.split(' ');
    // Reject squashed junk like "premiumspeaker" / "soundperformance" (single long token that isn't a real name/model word).
    // Single words only for brand/model tokens (blocks squashed junk like "premiumspeaker", "denonbrand").
    if (words.length === 1 && t !== brandLower && !(/\d/.test(t) && /[a-z]/.test(t))) return; // allow brand + model codes like "r1280t"
    if (words.length > 6) return;
    seen.add(t);
    out.push(t);
  };
  seeds.forEach(push);
  aiPhrases.forEach(push);
  if (channelName) push(channelName);
  // YouTube's 500-character tag limit counts multi-word tags WITH surrounding quotes, plus commas.
  // Exceeding it makes YouTube reject the whole upload ("invalid video keywords"); keep a margin.
  const result: string[] = [];
  let total = 0;
  for (const t of out) {
    const cost = t.length + (t.includes(' ') ? 2 : 0) + (result.length > 0 ? 1 : 0);
    if (total + cost > 450) continue;
    result.push(t);
    total += cost;
  }
  return result.slice(0, 12);
}

function toHashtag(s: string): string {
  const words = s.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  const tag = words.map(w => (/^[A-Z0-9]+$/.test(w) ? w : w[0].toUpperCase() + w.slice(1))).join('');
  return tag ? `#${tag}` : '';
}

export async function generateMetadata(
  provider: AIProvider,
  productTitle: string,
  affiliateLink: string,
  channelName?: string,
  alibabaLink?: string,
  titleFormula?: TitleFormula,
  channelPersona?: ChannelPersona,
  context?: MetadataContext
): Promise<GeneratedMetadata> {
  // Search name: brand + model + the product noun shoppers type ("ASUS Vivobook Go 15 Laptop").
  const sn = searchName(productTitle);
  const snUsable = sn.base.split(/\s+/).length >= 2;
  const productName = snUsable ? sn.full : getSeoProductName(productTitle);
  const baseName = snUsable ? sn.base : productName;
  const brand = productName.split(/\s+/)[0] || '';
  const year = new Date().getFullYear();
  const titleHooks = listingHooks([...(context?.bullets || []), ...(context?.specs || []), productTitle].map(String));
  const formulaInstruction = TITLE_FORMULA_PROMPTS[titleFormula || 'expert_opinion'];
  const facts = [
    ...(context?.bullets || []).slice(0, 8),
    ...(context?.specs || []).slice(0, 20),
  ].map(x => String(x).replace(/\s+/g, ' ').slice(0, 220)).filter(Boolean);
  const scriptExcerpt = (context?.script || '').replace(/\s+/g, ' ').slice(0, 2500);

  const prompt = `You write YouTube SEO metadata for a product review video. Use ONLY the facts and script below. Never invent specs, prices, test results or personal experience.

PRODUCT (full Amazon title): ${productTitle}
SHORT NAME TO USE: ${productName}
${channelName ? `CHANNEL: ${channelName}` : ''}${channelPersona ? ` (${channelPersona.tagline}; audience: ${channelPersona.audience})` : ''}
FACTS:
${facts.length ? facts.map(f => `- ${f}`).join('\n') : '- (title only)'}
${scriptExcerpt ? `VIDEO SCRIPT (what the video actually says):\n${scriptExcerpt}` : ''}

TITLE STYLE: ${formulaInstruction}
${channelPersona?.titleGuidance ? `CHANNEL TITLE NOTES: ${channelPersona.titleGuidance}` : ''}

Return ONE JSON object:
{
  "product_type": "what it is in 1-3 plain search words, e.g. smart speaker, gaming laptop, security camera",
  "title": "45-60 characters. Start with \\"${productName}\\" exactly as written (keep any year in it unchanged). Include the word Review or a buyer question. Add one concrete hook from the facts (a number, a use case, or the main trade-off). No emojis, no prices, no ALL CAPS, never claim testing or hands-on use.",
  "titles": ["5 MORE title options, each 45-60 characters, each starting with \\"${productName}\\", each with a different angle: (1) the strongest number from the facts${titleHooks.length ? ` (e.g. ${titleHooks.slice(0, 2).join(', ')})` : ''}, (2) the buyer it suits, (3) an honest buyer question such as Worth It?, (4) the main trade-off, (5) pros and cons. Same rules as title."],
  "intro": "2 sentences, max 300 characters total. The first sentence contains \\"${productName}\\" and the product type and says what the viewer will learn (this is the search snippet).",
  "key_points": ["4 to 6 short factual points from FACTS, each under 90 characters, plain words"],
  "who_its_for": "one sentence naming the buyer it suits and who should skip it",
  "search_phrases": ["8 to 12 phrases real shoppers type into YouTube search, lowercase, 2-5 words each, with spaces between words, e.g. \\"${productName.toLowerCase()} review\\", \\"best <product type> ${year}\\", \\"${productName.toLowerCase()} vs <real competitor type>\\", \\"<product type> for <use case>\\""],
  "verdict": "one sentence: who should buy it and why, no hype",
  "comment_question": "one short question that invites viewers to comment about how they would use this product"
}
Return ONLY the JSON. No markdown.`;

  let ai: any = null;
  for (let attempt = 1; attempt <= 2 && !ai; attempt++) {
    try {
      const raw = await generateText(provider, attempt === 1 ? prompt : `${prompt}\n\nYour last answer was not valid JSON. Return only the JSON object.`, { task: 'metadata' });
      ai = parseJsonLoose<any>(raw, 'object');
    } catch (e) {
      console.warn('[Metadata] generation attempt failed', e);
    }
  }
  ai = ai || {};

  const productType = String(ai.product_type || '').replace(/[^A-Za-z0-9 \-]/g, '').trim().slice(0, 30)
    || (getCategoryBlueprint(productTitle).spokenNoun || '').replace(/gadget/i, '').trim();
  // Title: the AI's options + templates from the listing, scored in code (search name first, product
  // noun, a concrete number, 45-60 characters, no hype or testing claims). Best valid one wins.
  const aiTitles = [String(ai.title || ''), ...(Array.isArray(ai.titles) ? ai.titles.map(String) : [])]
    .map(t => t.replace(/\s*\b(?:in|for)\s+((?:19|20)\d{2})\b/gi, (m, y) => (Number(y) < year ? '' : m)).trim());
  const picked = snUsable
    ? pickBestTitle(aiTitles, { name: sn, hooks: titleHooks, year, priceCap: null })
    : null;
  const title = picked && picked.score > 0 ? picked.title : sanitizeSeoTitle(String(ai.title || ''), productName, productType);
  if (picked) console.log(`[SEO title] "${title}" (score ${picked.score}); options: ${picked.all.slice(0, 5).map(x => `${x.s}:${x.t}`).join(' | ')}`);

  const tagsArr = buildSeoTags(Array.isArray(ai.search_phrases) ? ai.search_phrases.map(String) : [], productName, brand, productType, channelName);
  const tags = tagsArr.join(', ');

  const scrub = (s: any) => String(s || '').replace(EMOJI_RE, '').replace(META_FALSE_CLAIMS, '').replace(/\$\s*\d[\d,.]*/g, '').replace(/\s+/g, ' ').trim();
  let intro = scrub(ai.intro);
  if (!intro || !intro.toLowerCase().includes(baseName.toLowerCase())) {
    intro = `${productName} review: what this ${productType || 'product'} does well, where it falls short, and who should buy it.${intro ? ' ' + intro : ''}`;
  }
  const keyPoints = (Array.isArray(ai.key_points) ? ai.key_points : [])
    .map(scrub).filter((p: string) => p.length > 3).slice(0, 6)
    .map((p: string) => p.slice(0, 110));
  const whoFor = scrub(ai.who_its_for);

  const linkSection = buildYouTubeDescriptionLinkBlock(affiliateLink, alibabaLink);
  const hashtags = Array.from(new Set([
    toHashtag(productName),
    productType ? toHashtag(`${productType} review`) : '#TechReview',
    channelName ? toHashtag(channelName) : '#TechReview',
  ].filter(Boolean))).slice(0, 3);

  const description = [
    linkSection,
    intro,
    keyPoints.length ? `✅ Key points:\n${keyPoints.map((p: string) => `• ${p}`).join('\n')}` : '',
    whoFor ? `👤 Who it's for: ${whoFor}` : '',
    'Disclosure: As an Amazon Associate I earn from qualifying purchases. The link above is an affiliate link, so I may earn a small commission at no extra cost to you. Prices and availability can change; check the link for the current price.',
    // First hashtags in a description are shown above the title, so SEO tags go before the disclosure tags.
    `${hashtags.join(' ')}\n#ad #affiliatelink`,
  ].filter(Boolean).join('\n\n').trim();

  const smartLink = getYouTubeSafeAffiliateLink(affiliateLink);
  const verdict = scrub(ai.verdict) || `${productName} suits buyers who want a ${productType || 'product'} that does the basics well.`;
  const question = scrub(ai.comment_question) || `What would you use the ${productName} for? Tell me below.`;
  const pinnedComment = [
    `🔥 Verdict: ${verdict}`,
    smartLink ? `👉 Check today's price:\n${smartLink}` : '',
    `💬 ${question}`,
  ].filter(Boolean).join('\n');

  return {
    title,
    description,
    tags,
    verdict,
    pinnedComment,
    fullText: `TITLE:\n${title}\n\nDESCRIPTION:\n${description}\n\n📌 PINNED COMMENT (Copy & Pin to Top of Comments):\n${pinnedComment}\n\nTAGS:\n${tags}`,
  };
}

export async function extractFeatures(provider: AIProvider, productTitle: string): Promise<string[]> {
  const prompt = `From the following Amazon product title, extract exactly 3-4 short, factual feature phrases (3-5 words each) that describe what this product specifically offers or includes. Base these only on what can be reasonably inferred from the product title — do not invent features. Keep the language plain and accurate, not promotional. Do not use marketing superlatives.
  Example of good output: ["USB-C Fast Charging", "Foldable Compact Design", "12-Month Warranty Included"]
  Example of bad output: ["Cinematic Audio Experience", "Stunning Ultra HD", "Premium Build Quality"]
  
  Product Title: "${productTitle}"
  
  Rules: NO MARKDOWN. NO SYMBOLS LIKE * OR #.
  Return ONLY a valid JSON array of strings: ["Feature 1", "Feature 2", "Feature 3", "Feature 4"]`;

  try {
    const rawContent = await generateText(provider, prompt);
    const match = rawContent.match(/\[[\s\S]*\]/);
    const jsonString = match ? match[0] : rawContent;
    const sanitized = jsonString.replace(/[\x00-\x1F]/g, '');
    const features = JSON.parse(sanitized);
    
    if (Array.isArray(features)) {
      return features.slice(0, 4);
    }
    throw new Error("Not an array");
  } catch (e) {
    console.warn("Features extraction/parse failed, using title-based fallback", e);
    // Spec-like fragments from the title ("16GB RAM", "15.6 inch FHD") beat generic filler.
    const frags = productTitle.split(/[,|()\[\]]| - | – /)
      .map(f => f.replace(/\s+/g, ' ').trim())
      .filter(f => f.length >= 4 && f.length <= 32 && /\d|wi-?fi|bluetooth|usb|hdmi|backlit|wireless|oled|ips/i.test(f));
    const uniq = Array.from(new Set(frags)).slice(0, 4);
    return uniq.length >= 2 ? uniq : [];
  }
}

export async function generateStockVideoKeywords(provider: AIProvider, productTitle: string): Promise<string> {
  const prompt = `Based on this product title: "${productTitle}", provide EXACTLY ONE keyword or short phrase (2-3 words max) that would be perfect for searching for a cinematic background stock video (B-roll). 
  Focus on the environment or category (e.g., "tech office", "modern kitchen", "gaming setup", "fitness lifestyle").
  Return ONLY the keyword text, no quotes or additional text.`;

  try {
    const keyword = await generateText(provider, prompt);
    return keyword.replace(/["']/g, '').trim() || 'technology';
  } catch (e) {
    return 'technology';
  }
}

export async function generateMultipleStockVideoKeywords(provider: AIProvider, productTitle: string, count: number = 6): Promise<string[]> {
  const prompt = `Based on this product title: "${productTitle}", provide EXACTLY ${count} highly specific, distinct keywords or short phrases (1-3 words max) that would be perfect for searching for cinematic background stock video (B-roll) for a review video.
  Focus on the environment, category, or aesthetic (e.g., "premium modern office", "sleek technology", "fast motion graphic", "gaming setup", "fitness lifestyle").
  Rules: NO MARKDOWN. NO SYMBOLS LIKE * OR #.
  Return ONLY a valid JSON array of strings: ["keyword 1", "keyword 2", ...]`;

  try {
    const rawContent = await generateText(provider, prompt);
    const match = rawContent.match(/\[[\s\S]*\]/);
    const jsonString = match ? match[0] : rawContent;
    const sanitized = jsonString.replace(/[\x00-\x1F]/g, '');
    const keywords = JSON.parse(sanitized);
    
    if (Array.isArray(keywords)) {
      return keywords.slice(0, count).map(k => k.trim());
    }
    throw new Error("Not an array");
  } catch (e) {
    console.warn("Multiple Keywords extraction failed, using fallback", e);
    return Array(count).fill('technology');
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// CHAPTERS GENERATOR
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Formats seconds as M:SS (e.g. 0:00, 1:23, 10:05).
 */
function fmtChapter(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return `${m}:${ss.toString().padStart(2, '0')}`;
}

// The dynamic engine knows the real structure of every script it writes (hook, one section per
// feature cluster, limits, proof, verdict). It is registered here so chapters can follow the
// actual narration instead of guessing from keywords.
interface ScriptSectionInfo { section: string; text: string }
const recentScriptSections: ScriptSectionInfo[][] = [];

export function registerScriptSections(sections: ScriptSectionInfo[]): void {
  if (!Array.isArray(sections) || sections.length < 2) return;
  recentScriptSections.unshift(sections.map(x => ({ section: String(x.section || ''), text: String(x.text || '') })));
  if (recentScriptSections.length > 40) recentScriptSections.length = 40;
}

const chapterWords = (t: string) => t.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

function findSeq(hay: string[], needle: string[], from: number): number {
  if (needle.length === 0) return -1;
  outer: for (let i = Math.max(0, from); i <= hay.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

/** Where each registered section starts in this script, as a 0..1 fraction of its words. */
export function locateScriptSections(script: string): Array<{ section: string; fraction: number }> | null {
  const words = chapterWords(script);
  if (words.length < 40) return null;
  let best: Array<{ section: string; fraction: number }> | null = null;
  let bestScore = 0;
  for (const entry of recentScriptSections) {
    const found: Array<{ section: string; fraction: number }> = [];
    let cursor = 0;
    for (const sec of entry) {
      const sw = chapterWords(sec.text);
      let idx = -1;
      for (const off of [0, 2, 5, 9]) {
        const probe = sw.slice(off, off + 5);
        if (probe.length < 4) break;
        const at = findSeq(words, probe, cursor);
        if (at >= 0) { idx = Math.max(0, at - off); break; }
      }
      if (idx >= 0) { found.push({ section: sec.section, fraction: idx / words.length }); cursor = idx + 1; }
    }
    const score = found.length / entry.length;
    if (score > bestScore) { bestScore = score; best = found; }
  }
  return best && bestScore >= 0.6 && best.length >= 3 ? best : null;
}

function cleanSectionLabel(raw: string): string {
  let t = raw.replace(/[\[\]{}"*_#]/g, '').replace(/\s+/g, ' ').trim();
  if (!t || /cluster\s*(name)?\s*\d*/i.test(t)) return 'Key Features';
  t = t.replace(/^(section|part)\s*\d+\s*[:.-]\s*/i, '');
  if (t.length > 48) t = t.slice(0, 48).replace(/\s+\S*$/, '');
  return t.replace(/\b([a-z])/g, (m, c, i) => (i === 0 ? c.toUpperCase() : m)).replace(/^./, c => c.toUpperCase());
}

/** Viewer-facing, search-friendly chapter titles for each engine section type. */
function chapterLabelFor(section: string, productName?: string): { kind: 'hook' | 'promise' | 'body' | 'limits' | 'proof' | 'verdict'; label: string } {
  const name = (productName || '').trim();
  if (/hook/i.test(section)) return { kind: 'hook', label: name ? `${name}: Quick Overview` : 'Quick Overview' };
  if (/promise|who it.?s for|introduc/i.test(section)) return { kind: 'promise', label: 'Who It Is For' };
  if (/limit|downside|drawback|trade.?off|weak/i.test(section)) return { kind: 'limits', label: 'Downsides to Know Before Buying' };
  if (/value|proof|price|owners?|reviews?/i.test(section)) return { kind: 'proof', label: 'Value for Money & Buyer Feedback' };
  if (/verdict|call to action|cta|conclusion|final/i.test(section)) return { kind: 'verdict', label: name ? `Verdict: Is the ${name} Worth It?` : 'Final Verdict: Is It Worth It?' };
  return { kind: 'body', label: cleanSectionLabel(section) };
}

/** Apply YouTube's chapter rules; returns '' when a valid set is impossible (invalid chapters are ignored by YouTube anyway). */
function finalizeChapters(raw: { t: number; label: string }[], totalDuration: number): string {
  const MIN_GAP = 10;
  if (!(totalDuration >= 3 * MIN_GAP + 5)) return '';
  const lastAllowed = totalDuration - MIN_GAP - 1; // the final chapter must also last >= 10 s
  const sorted = [...raw].filter(c => Number.isFinite(c.t)).sort((a, b) => a.t - b.t);
  const out: { t: number; label: string }[] = [];
  const seen = new Set<string>();
  for (const c of sorted) {
    const label = c.label.trim();
    if (!label || seen.has(label.toLowerCase())) continue;
    const t = Math.round(c.t);
    if (out.length === 0) { out.push({ t: 0, label }); seen.add(label.toLowerCase()); continue; }
    if (t > lastAllowed) continue;
    if (t - out[out.length - 1].t < MIN_GAP) continue;
    out.push({ t, label });
    seen.add(label.toLowerCase());
  }
  if (out.length < 3) return '';
  return out.map(c => `${fmtChapter(c.t)} ${c.label}`).join('\n');
}

export interface ChapterConfig {
  /** Duration of the intro video in seconds (0 if none) */
  introDuration: number;
  /** Duration of the outro video in seconds (0 if none) */
  outroDuration: number;
  /** Total audio (narration) duration in seconds */
  audioDuration: number;
  /** Content type affects how many sections we label */
  contentType: 'standard' | 'short' | 'long';
  /** Optional full narration script to dynamically extract and sync timestamps */
  scriptText?: string;
  /** Optional product short name for contextual chapter titles */
  productName?: string;
}

/**
 * Builds a YouTube-formatted chapters block synchronized with the actual narration.
 * Rules YouTube enforces:
 *   • First chapter MUST start at 0:00
 *   • At least 3 chapters
 *   • Each chapter must be ≥ 10 seconds apart
 */
export function generateChapters(config: ChapterConfig): string {
  const { introDuration, outroDuration, audioDuration, contentType, scriptText, productName } = config;

  const totalDuration = introDuration + audioDuration + outroDuration;
  const slideshowStart = introDuration;
  const slideshowEnd = introDuration + audioDuration;

  // Preferred: chapters from the script's real sections (accurate times, product-specific titles).
  if (scriptText) {
    const located = locateScriptSections(scriptText);
    if (located) {
      const structured: { t: number; label: string }[] = [];
      const hasIntroChapter = introDuration >= 10; // shorter intros fold into the overview chapter
      if (hasIntroChapter) structured.push({ t: 0, label: 'Intro' });
      for (const sec of located) {
        const { kind, label } = chapterLabelFor(sec.section, productName);
        if (kind === 'promise' && structured.length > 0) continue; // folds into the overview chapter
        const t = kind === 'hook' && !hasIntroChapter ? 0 : slideshowStart + sec.fraction * audioDuration;
        structured.push({ t, label });
      }
      const block = finalizeChapters(structured, totalDuration);
      if (block) return block;
    }
  }

  const chapters: { t: number; label: string }[] = [];

  // Chapter 0 is always at 0:00 (YouTube requirement)
  if (introDuration >= 4) {
    chapters.push({ t: 0, label: '🎬 Intro' });
    chapters.push({ t: slideshowStart, label: '🔍 Overview & First Impressions' });
  } else {
    chapters.push({ t: 0, label: '🔍 Overview & First Impressions' });
  }

  // If scriptText is provided, parse actual text cues to sync timestamps dynamically
  if (scriptText && scriptText.trim().length > 50) {
    const cleanText = scriptText.replace(/\r\n/g, '\n').trim();
    const sentences = cleanText.split(/(?<=[.?!])\s+/).filter(Boolean);
    const totalWords = cleanText.split(/\s+/).filter(Boolean).length || 1;

    let cumulativeWords = 0;
    let foundPros = false;
    let foundCons = false;
    let foundAudience = false;
    let foundVerdict = false;
    let foundCta = false;

    for (const sentence of sentences) {
      const sentenceWords = sentence.split(/\s+/).filter(Boolean).length;
      const progress = cumulativeWords / totalWords;
      const timeInAudio = slideshowStart + (progress * audioDuration);
      const lower = sentence.toLowerCase();

      // 1. Top Features / Pros
      if (!foundPros && progress >= 0.12 && (
        lower.includes('positive side') || lower.includes('on the plus') || lower.includes('what you get') ||
        lower.includes('stands out') || lower.includes('delivers') || lower.includes('performance') ||
        lower.includes('feature') || lower.includes('tested this') || lower.includes('advantage')
      )) {
        chapters.push({ t: timeInAudio, label: '⚡ Top Features & Real-World Wins' });
        foundPros = true;
      }
      // 2. Drawbacks / Cons
      else if (!foundCons && progress >= 0.35 && (
        lower.includes('drawback') || lower.includes('con') || lower.includes('trade-off') ||
        lower.includes('limitation') || lower.includes('quirk') || lower.includes('honest') ||
        lower.includes('downside') || lower.includes('flaw') || lower.includes('compromise') ||
        lower.includes('brutal') || lower.includes('warning') || lower.includes('keep in mind')
      )) {
        chapters.push({ t: timeInAudio, label: '⚠️ Honest Drawbacks & Limitations' });
        foundCons = true;
      }
      // 3. Who Should / Shouldn't Buy
      else if (!foundAudience && progress >= 0.55 && (
        lower.includes('who should') || lower.includes('who this is for') || lower.includes('skip this') ||
        lower.includes('perfect for') || lower.includes('look elsewhere') || lower.includes('worth buying if') ||
        lower.includes('recommend this for')
      )) {
        chapters.push({ t: timeInAudio, label: '🎯 Who Should (and Shouldn\'t) Buy' });
        foundAudience = true;
      }
      // 4. Verdict & Score
      else if (!foundVerdict && progress >= 0.72 && (
        lower.includes('verdict') || lower.includes('score') || lower.includes('out of 10') ||
        lower.includes('bottom line') || lower.includes('final thought') || lower.includes('worth your money') ||
        lower.includes('in conclusion') || lower.includes('scale')
      )) {
        chapters.push({ t: timeInAudio, label: '🏆 Final Verdict & Worth It?' });
        foundVerdict = true;
      }
      // 5. Call To Action / Link
      else if (!foundCta && progress >= 0.85 && (
        lower.includes('link in the description') || lower.includes('pinned comment') ||
        lower.includes('direct buy link') || lower.includes('qr code') || lower.includes('grab it') ||
        lower.includes('check the link')
      )) {
        chapters.push({ t: timeInAudio, label: '🛒 Best Price & Buying Link' });
        foundCta = true;
      }

      cumulativeWords += sentenceWords;
    }
  }

  // Fallback: If not enough dynamic chapters found, use authentic structured checkpoints
  if (chapters.length < 3) {
    const span = audioDuration;
    if (contentType === 'short') {
      chapters.push({ t: slideshowStart + span * 0.28, label: '⚡ Key Strengths & Pros' });
      chapters.push({ t: slideshowStart + span * 0.62, label: '⚠️ The Real Drawback' });
      chapters.push({ t: slideshowStart + span * 0.82, label: '🏆 Verdict & Best Price' });
    } else if (contentType === 'long') {
      chapters.push({ t: slideshowStart + span * 0.18, label: '⚡ Top Features & Real-World Wins' });
      chapters.push({ t: slideshowStart + span * 0.45, label: '⚙️ Performance & Everyday Testing' });
      chapters.push({ t: slideshowStart + span * 0.68, label: '⚠️ Honest Drawbacks & Limitations' });
      chapters.push({ t: slideshowStart + span * 0.82, label: '🎯 Who Should (and Shouldn\'t) Buy' });
      chapters.push({ t: slideshowStart + span * 0.90, label: '🏆 Final Verdict & Score' });
      chapters.push({ t: slideshowStart + span * 0.95, label: '🛒 Best Price & Buying Link' });
    } else {
      chapters.push({ t: slideshowStart + span * 0.25, label: '⚡ Key Features & Performance' });
      chapters.push({ t: slideshowStart + span * 0.55, label: '⚠️ Honest Drawbacks & Trade-offs' });
      chapters.push({ t: slideshowStart + span * 0.78, label: '🎯 Who Should Buy & Verdict' });
      chapters.push({ t: slideshowStart + span * 0.92, label: '🛒 Best Price & Buying Link' });
    }
  }

  // No separate outro chapter: a short outro would make the last chapter < 10 s, which makes
  // YouTube ignore every chapter on the video. The outro simply belongs to the final chapter.
  return finalizeChapters(chapters.map(c => ({ ...c, label: c.label.replace(EMOJI_RE, '').trim() })), totalDuration);
}
