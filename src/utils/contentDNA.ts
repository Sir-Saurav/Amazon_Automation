/**
 * contentDNA.ts — Content Diversity Engine
 *
 * Generates a deterministic "Content DNA" object for each product that:
 * - Ensures every video looks and sounds different
 * - Remains consistent if the same product is regenerated
 * - Gives YouTube's algorithm fresh, varied content
 */

// ─── Simple seedable hash (not crypto, just enough for stable randomness) ───
function hashProduct(productTitle: string): number {
  let h = 5381;
  for (let i = 0; i < productTitle.length; i++) {
    h = ((h << 5) + h) ^ productTitle.charCodeAt(i);
    h = h >>> 0; // Keep it 32-bit unsigned
  }
  return h;
}

function seededRand(seed: number, index: number): number {
  // LCG: produces a float in [0, 1)
  const a = 1664525;
  const c = 1013904223;
  const m = 2 ** 32;
  let s = (seed ^ (index * 2654435761)) >>> 0;
  s = (a * s + c) >>> 0;
  return s / m;
}

function pick<T>(arr: T[], seed: number, index: number): T {
  return arr[Math.floor(seededRand(seed, index) * arr.length)];
}

// ─── Script Angles ────────────────────────────────────────────────────────────
export type ScriptAngle =
  | 'skeptic_converted'
  | 'problem_first'
  | 'hidden_gem'
  | 'value_hunter'
  | 'storyteller'
  | 'expert_authority'
  | 'hype_machine'
  | 'honest_reviewer';

const SCRIPT_ANGLES: ScriptAngle[] = [
  'skeptic_converted',
  'problem_first',
  'hidden_gem',
  'value_hunter',
  'storyteller',
  'expert_authority',
  'hype_machine',
  'honest_reviewer',
];

// ─── Voice Personas ───────────────────────────────────────────────────────────
export interface VoicePersona {
  voice: string;
  name: string;
  rateAdjust?: string; // e.g. '+5%' or '-5%'
}

// \u2500\u2500 Priority voices (user-curated for maximum naturalness) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
// Exact priority: Ryan \u2192 Liam \u2192 AndrewMultilingual \u2192 Steffan \u2192 Andrew \u2192 BrianMultilingual
// DNA picker rotates through all 6 so every product sounds distinct.
// Server-side circuit breaker falls through to next voice automatically on failure.
export const VOICE_PERSONAS: VoicePersona[] = [
  { voice: 'en-US-AndrewMultilingualNeural', name: 'Andrew Multilingual' },  // Priority 1 — Warm, authentic & natural US male
  { voice: 'en-US-AndrewNeural',             name: 'Andrew' },               // Priority 2 — Warm & conversational
  { voice: 'en-US-BrianMultilingualNeural',  name: 'Brian Multilingual' },   // Priority 3 — Smooth & casual tech authority
  { voice: 'en-US-AvaMultilingualNeural',    name: 'Ava Multilingual' },     // Priority 4 — Expressive & friendly US female
  { voice: 'en-US-EmmaMultilingualNeural',   name: 'Emma Multilingual' },    // Priority 5 — Cheerful & clear US female
  { voice: 'en-GB-RyanNeural',               name: 'Ryan' },                 // Priority 6 — Rich & engaging British male
];

// ─── Thumbnail Layouts ────────────────────────────────────────────────────────
export type ThumbnailLayout =
  | 'reaction'      // emoji + gold text + AI background (enhanced original)
  | 'comparison'    // split screen before/after deal
  | 'neon_cyber'    // pitch-black + electric-blue neon glow
  | 'magazine'      // diagonal stripe, overflow product photo
  | 'minimal';      // clean white, editorial style

export const THUMBNAIL_LAYOUTS: ThumbnailLayout[] = [
  'reaction',
  'comparison',
  'neon_cyber',
  'magazine',
  'minimal',
];

// ─── Video Themes ─────────────────────────────────────────────────────────────
export interface VideoTheme {
  name: string;
  bgGradient: [string, string, string];   // [center, mid, outer]
  accentColor: string;
  accentGlow: string;
  ctaGradient: [string, string, string];  // [start, mid, end]
  featureAccents: string[];
  shimmerColor: string;
}

export const VIDEO_THEMES: VideoTheme[] = [
  {
    name: 'Indigo Night',
    bgGradient: ['#1e1b4b', '#0f172a', '#020617'],
    accentColor: '#6366f1',
    accentGlow: 'rgba(99,102,241,0.9)',
    ctaGradient: ['#fde68a', '#f59e0b', '#ea580c'],
    featureAccents: ['#6366f1', '#ec4899', '#10b981', '#f59e0b'],
    shimmerColor: 'rgba(255,255,255,0.5)',
  },
  {
    name: 'Amber Fire',
    bgGradient: ['#1c0a00', '#0c0500', '#000000'],
    accentColor: '#f59e0b',
    accentGlow: 'rgba(245,158,11,0.9)',
    ctaGradient: ['#fef3c7', '#fbbf24', '#d97706'],
    featureAccents: ['#f59e0b', '#fb923c', '#facc15', '#ef4444'],
    shimmerColor: 'rgba(255,200,50,0.5)',
  },
  {
    name: 'Cyberpunk',
    bgGradient: ['#0f0f1a', '#050510', '#000008'],
    accentColor: '#22d3ee',
    accentGlow: 'rgba(34,211,238,0.9)',
    ctaGradient: ['#a5f3fc', '#22d3ee', '#0891b2'],
    featureAccents: ['#22d3ee', '#a78bfa', '#f472b6', '#4ade80'],
    shimmerColor: 'rgba(34,211,238,0.6)',
  },
  {
    name: 'Emerald Pro',
    bgGradient: ['#022c22', '#011a15', '#000a08'],
    accentColor: '#10b981',
    accentGlow: 'rgba(16,185,129,0.9)',
    ctaGradient: ['#d1fae5', '#34d399', '#059669'],
    featureAccents: ['#10b981', '#6ee7b7', '#fbbf24', '#818cf8'],
    shimmerColor: 'rgba(52,211,153,0.5)',
  },
  {
    name: 'Rose Storm',
    bgGradient: ['#1f0a0a', '#120505', '#080000'],
    accentColor: '#f43f5e',
    accentGlow: 'rgba(244,63,94,0.9)',
    ctaGradient: ['#ffe4e6', '#fb7185', '#e11d48'],
    featureAccents: ['#f43f5e', '#fb923c', '#c084fc', '#38bdf8'],
    shimmerColor: 'rgba(244,63,94,0.5)',
  },
];

// ─── Overlay Layouts (where features/CTA appear) ──────────────────────────────
export type OverlayLayout = 'classic' | 'top_bar' | 'bottom_strip' | 'center_float';

export const OVERLAY_LAYOUTS: OverlayLayout[] = [
  'classic',       // features right, CTA left (original)
  'top_bar',       // features as top horizontal strip, CTA bottom
  'bottom_strip',  // features as bottom strip, CTA center-right
  'center_float',  // features floating center-left, CTA top-right
];

// ─── Title Formulas ───────────────────────────────────────────────────────────
export type TitleFormula =
  | 'shocking_truth'
  | 'everyone_buying'
  | 'dont_buy_until'
  | 'regret_not_buying'
  | 'broke_person_secret'
  | 'expert_opinion'
  | 'hidden_deal'
  | 'vs_comparison';

export const TITLE_FORMULAS: TitleFormula[] = [
  'shocking_truth',
  'everyone_buying',
  'dont_buy_until',
  'regret_not_buying',
  'broke_person_secret',
  'expert_opinion',
  'hidden_deal',
  'vs_comparison',
];

// ─── CTA Variations ───────────────────────────────────────────────────────────
export interface CTAVariant {
  main: string;
  sub: string;
}

export const CTA_VARIANTS: CTAVariant[] = [
  { main: 'DIRECT BUY LINK',     sub: 'Scan QR or check description' },
  { main: 'OFFICIAL STORE LINK', sub: 'Verified direct purchasing' },
  { main: 'BUY ON AMAZON',       sub: 'Scan code for direct deal' },
  { main: 'VERIFIED PRODUCT',    sub: 'Direct store link below' },
  { main: 'DIRECT BUYING LINK',  sub: 'Official product page' },
];

// ─── Core DNA Object ──────────────────────────────────────────────────────────
export interface ContentDNA {
  seed: number;
  scriptAngle: ScriptAngle;
  voice: VoicePersona;
  thumbnailLayout: ThumbnailLayout;
  videoTheme: VideoTheme;
  overlayLayout: OverlayLayout;
  titleFormula: TitleFormula;
  ctaVariant: CTAVariant;
  // Derived convenience values
  themeIndex: number;
  layoutIndex: number;
}

/**
 * Returns a deterministic ContentDNA for a product.
 * Same productTitle = same DNA. Different title = different DNA.
 * Pass `forceRandom = true` to get a new random DNA (ignores title seed).
 */
export function generateContentDNA(productTitle: string, forceRandom = false): ContentDNA {
  const seed = forceRandom
    ? Math.floor(Math.random() * 0xFFFFFFFF)
    : hashProduct(productTitle);

  const scriptAngle   = pick(SCRIPT_ANGLES,      seed, 0);
  const voice         = pick(VOICE_PERSONAS,      seed, 1);
  const thumbnailLayout = pick(THUMBNAIL_LAYOUTS, seed, 2);
  const themeIndex    = Math.floor(seededRand(seed, 3) * VIDEO_THEMES.length);
  const videoTheme    = VIDEO_THEMES[themeIndex];
  const layoutIndex   = Math.floor(seededRand(seed, 4) * OVERLAY_LAYOUTS.length);
  const overlayLayout = OVERLAY_LAYOUTS[layoutIndex];
  const titleFormula  = pick(TITLE_FORMULAS,      seed, 5);
  const ctaVariant    = pick(CTA_VARIANTS,         seed, 6);

  return {
    seed,
    scriptAngle,
    voice,
    thumbnailLayout,
    videoTheme,
    overlayLayout,
    titleFormula,
    ctaVariant,
    themeIndex,
    layoutIndex,
  };
}

/**
 * Returns a human-readable summary of the DNA (useful for UI display).
 */
export function describeDNA(dna: ContentDNA): string {
  return `[${dna.videoTheme.name}] ${dna.voice.name} | Script: ${dna.scriptAngle.replace(/_/g,' ')} | Thumb: ${dna.thumbnailLayout} | CTA: "${dna.ctaVariant.main}"`;
}
