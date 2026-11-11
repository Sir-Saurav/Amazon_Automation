import type { VideoAnalysis } from './analyzer';
import { generateText, type AIProvider } from '../aiUtils';

export interface ThumbnailStrategyConcept {
  id: string;
  style: 'curiosity' | 'comparison' | 'verdict';
  hookText: string; // Strictly 2–4 words
  badgeText?: string; // e.g. "12GB RAM", "RTX", "AI PC", "15.6″", "NEW" (small, 1-2 words max)
  layoutVariant: 'product_hero' | 'feature_hero' | 'curiosity_verdict';
  accentColor: string;
  secondaryAccent: string;
  reasoning: string;
}

const TOPIC_HOOK_TEMPLATES = {
  curiosity: [
    'WORTH IT?',
    'ACTUALLY GOOD?',
    'SECRET DEAL',
    'AI POWER!',
    'GOOD OR BAD?',
    'MUST HAVE?',
  ],
  feature: [
    'INSANE VALUE',
    'TOP CHOICE',
    'SUPER FAST!',
    'BEST DEAL',
    'PRO PERFORMANCE',
    'NEXT GEN',
  ],
  verdict: [
    'BUY OR PASS?',
    'WORTH THE MONEY?',
    'REAL VERDICT',
    'HONEST TRUTH?',
    'PERFECT CHOICE?',
    'SMART BUY?',
  ],
};

/**
 * Generate 3 distinct high-CTR thumbnail strategy concepts for a video, strictly adhering to the 2-4 word hook rule.
 */
export async function generateThumbnailStrategies(
  analysis: VideoAnalysis,
  aiProvider?: AIProvider
): Promise<ThumbnailStrategyConcept[]> {
  let aiHooks: { curiosity?: string; feature?: string; verdict?: string } = {};

  if (aiProvider) {
    try {
      const prompt = `You are a high-level YouTube Thumbnail Art Director.
Given video title: "${analysis.productTitle}"
Generate 3 distinct 2-4 word thumbnail hooks (STRICTLY 2 TO 4 WORDS MAXIMUM).
Do NOT use generic clickbait phrases like "THIS CHANGES EVERYTHING" or "YOU WON'T BELIEVE THIS".

Return valid JSON:
{
  "curiosity": "2-4 WORD CURIOSITY HOOK (e.g. AI LAPTOP?)",
  "feature": "2-4 WORD FEATURE HOOK (e.g. 12GB RAM!)",
  "verdict": "2-4 WORD VERDICT HOOK (e.g. ACTUALLY GOOD?)"
}`;

      const aiRes = await generateText(aiProvider, prompt);
      const cleaned = aiRes.replace(/```json/gi, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(cleaned);

      const validateWordCount = (str?: string) => {
        if (!str) return undefined;
        const words = str.trim().split(/\s+/);
        return words.length >= 2 && words.length <= 4 ? str.toUpperCase() : undefined;
      };

      aiHooks.curiosity = validateWordCount(parsed.curiosity);
      aiHooks.feature = validateWordCount(parsed.feature);
      aiHooks.verdict = validateWordCount(parsed.verdict);
    } catch (e) {
      console.warn('[Thumbnail Strategy] AI strategy fallback to topic rules engine:', e);
    }
  }

  // Derive topic-based 2-4 word hooks from title if available
  const productWords = analysis.productTitle
    .replace(/[^\w\s]/g, '')
    .split(/\s+/)
    .filter(w => !['THE', 'A', 'AN', 'WITH', 'FOR', 'AND', 'OR', 'NEW', '2026', '2025', 'FULL', 'REVIEW'].includes(w.toUpperCase()));

  const shortNoun = productWords.slice(0, 2).join(' ').toUpperCase();

  const getFallbackHook = (type: 'curiosity' | 'feature' | 'verdict', fallbackIdx: number): string => {
    if (aiHooks[type]) return aiHooks[type]!;
    
    // Topic-specific custom hook if shortNoun exists
    if (shortNoun && shortNoun.length > 3) {
      if (type === 'curiosity') return `${shortNoun}?`;
      if (type === 'feature' && analysis.primaryHighlight !== 'TOP RATED') return `${analysis.primaryHighlight}!`;
      if (type === 'verdict') return `WORTH IT?`;
    }

    const list = TOPIC_HOOK_TEMPLATES[type];
    const hash = Math.abs(analysis.productTitle.length + fallbackIdx) % list.length;
    return list[hash];
  };

  // Clean, small badge (1-2 words max)
  const badgeText = analysis.primaryHighlight !== 'TOP RATED'
    ? analysis.primaryHighlight.slice(0, 12)
    : analysis.priceText
    ? analysis.priceText.slice(0, 10)
    : 'NEW';

  const conceptA: ThumbnailStrategyConcept = {
    id: 'candidate_product_hero',
    style: 'curiosity',
    hookText: getFallbackHook('curiosity', 0),
    badgeText: badgeText,
    layoutVariant: 'product_hero',
    accentColor: '#38BDF8', // Studio Cyan
    secondaryAccent: '#1E293B',
    reasoning: 'Product Hero layout placing the isolated product on the right (55% canvas) with a punchy 2-4 word curiosity hook on the left.',
  };

  const conceptB: ThumbnailStrategyConcept = {
    id: 'candidate_feature_hero',
    style: 'comparison',
    hookText: getFallbackHook('feature', 1),
    badgeText: analysis.primaryHighlight !== 'TOP RATED' ? analysis.primaryHighlight : 'BEST DEAL',
    layoutVariant: 'feature_hero',
    accentColor: '#F59E0B', // Amber Gold
    secondaryAccent: '#0F172A',
    reasoning: 'Feature Hero layout highlighting key spec badge alongside crisp angled product framing.',
  };

  const conceptC: ThumbnailStrategyConcept = {
    id: 'candidate_curiosity_verdict',
    style: 'verdict',
    hookText: getFallbackHook('verdict', 2),
    badgeText: 'VERDICT',
    layoutVariant: 'curiosity_verdict',
    accentColor: '#10B981', // Emerald Green
    secondaryAccent: '#022C22',
    reasoning: 'Curiosity/Verdict layout with dark studio spotlighting and a question hook.',
  };

  return [conceptA, conceptB, conceptC];
}
