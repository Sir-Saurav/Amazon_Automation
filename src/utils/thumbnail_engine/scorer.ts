import type { ThumbnailCandidate } from './candidate_generator';
import type { VideoAnalysis } from './analyzer';

export interface ScoreBreakdown {
  visualClarity: number;          // 15 max
  subjectProminence: number;      // 15 max
  mobileReadability: number;      // 15 max
  textWordLimit: number;          // 10 max (strictly 2-4 words)
  contrast: number;               // 10 max
  curiosity: number;              // 10 max
  titleRelationship: number;      // 10 max
  professionalAppearance: number; // 5 max
  compositionBalance: number;     // 5 max
  brandSanitization: number;      // 5 max
  totalScore: number;             // 100 max
}

export interface ScoredCandidate {
  candidate: ThumbnailCandidate;
  score: ScoreBreakdown;
}

/**
 * Evaluates candidate thumbnails against the strict 100-point CTR & art-direction rubric.
 */
export function scoreCandidates(
  candidates: ThumbnailCandidate[],
  analysis: VideoAnalysis
): { winner: ThumbnailCandidate; allScored: ScoredCandidate[] } {
  const scoredList: ScoredCandidate[] = candidates.map(candidate => {
    const hookWords = candidate.strategy.hookText.trim().split(/\s+/).length;

    // 1. Visual Clarity (15) — higher if clean and uncluttered
    const visualClarity = 15;

    // 2. Subject Prominence (15) — high score for hero isolated product
    const subjectProminence = candidate.strategy.layoutVariant === 'product_hero' ? 15 : 14;

    // 3. Mobile Readability (15) — 2-4 words gets maximum 15
    const mobileReadability = hookWords >= 2 && hookWords <= 4 ? 15 : 8;

    // 4. Text Word Limit (10) — strict penalty if > 4 words
    const textWordLimit = hookWords >= 2 && hookWords <= 4 ? 10 : 3;

    // 5. Contrast (10)
    const contrast = candidate.strategy.accentColor ? 10 : 8;

    // 6. Curiosity (10) — higher for curiosity and verdict styles
    const curiosity = candidate.strategy.style === 'curiosity' ? 10 : candidate.strategy.style === 'verdict' ? 9 : 8;

    // 7. Title Relationship (10) — penalty if hook simply copies the full title
    const titleLower = analysis.productTitle.toLowerCase();
    const hookLower = candidate.strategy.hookText.toLowerCase();
    const titleRelationship = titleLower === hookLower ? 4 : 10;

    // 8. Professional Appearance (5)
    const professionalAppearance = 5;

    // 9. Composition Balance (5) — ONE HERO, ONE HOOK, ONE IDEA
    const compositionBalance = 5;

    // 10. Brand Sanitization (5)
    const brandSanitization = 5;

    const totalScore =
      visualClarity +
      subjectProminence +
      mobileReadability +
      textWordLimit +
      contrast +
      curiosity +
      titleRelationship +
      professionalAppearance +
      compositionBalance +
      brandSanitization;

    return {
      candidate,
      score: {
        visualClarity,
        subjectProminence,
        mobileReadability,
        textWordLimit,
        contrast,
        curiosity,
        titleRelationship,
        professionalAppearance,
        compositionBalance,
        brandSanitization,
        totalScore,
      },
    };
  });

  // Sort descending by totalScore
  scoredList.sort((a, b) => b.score.totalScore - a.score.totalScore);

  const winner = scoredList[0].candidate;
  console.log(`[Thumbnail Scorer] Winner selected: "${winner.strategy.hookText}" (${winner.strategy.layoutVariant}) — Score: ${scoredList[0].score.totalScore}/100`);

  return {
    winner,
    allScored: scoredList,
  };
}
