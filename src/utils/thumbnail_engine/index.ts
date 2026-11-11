import { getChannelBranding, DEFAULT_THUMBNAIL_OPTIONS, type ThumbnailEngineOptions } from './config';
import { analyzeVideoContent, type VideoAnalysis } from './analyzer';
import { generateThumbnailStrategies } from './strategy';
import { loadSubjectImage } from './subject_processor';
import { generateCandidates, type ThumbnailCandidate } from './candidate_generator';
import { scoreCandidates, type ScoredCandidate } from './scorer';
import { validateThumbnail, type ThumbnailValidationResult } from './validator';
import type { AIProvider } from '../aiUtils';

export interface AdvancedThumbnailParams {
  productTitle: string;
  imageSrc: string;
  price?: string;
  channelName?: string;
  description?: string;
  script?: string;
  aiProvider?: AIProvider;
  options?: Partial<ThumbnailEngineOptions>;
}

export interface AdvancedThumbnailResult {
  blob: Blob;
  winnerCandidate: ThumbnailCandidate;
  allScored: ScoredCandidate[];
  validation: ThumbnailValidationResult;
  analysis: VideoAnalysis;
}

// Master thumbnail cache for multi-channel batch reuse
const thumbnailCache = new Map<string, AdvancedThumbnailResult>();

/**
 * Main Orchestrator API for generating high-CTR YouTube thumbnails.
 */
export async function generateAdvancedThumbnail(
  params: AdvancedThumbnailParams
): Promise<AdvancedThumbnailResult> {
  const { productTitle, imageSrc, price, channelName, description, script, aiProvider, options } = params;

  const mergedOptions = { ...DEFAULT_THUMBNAIL_OPTIONS, ...options };
  const cacheKey = `${productTitle}_${imageSrc.substring(0, 80)}`;

  if (thumbnailCache.has(cacheKey)) {
    console.log(`[Thumbnail Engine] Cache HIT for "${productTitle}" — reusing master thumbnail.`);
    return thumbnailCache.get(cacheKey)!;
  }

  console.log(`[Thumbnail Engine] Generating high-CTR thumbnail for "${productTitle}"...`);

  // 1. Analyze video content
  const analysis = analyzeVideoContent({
    productTitle,
    description,
    script,
    price,
  });

  // 2. Resolve Channel Branding
  const branding = getChannelBranding(channelName);

  // 3. Generate 3 distinct thumbnail strategy concepts
  const strategies = await generateThumbnailStrategies(analysis, aiProvider);

  // 4. Load & Process Subject Image
  const subjectImg = await loadSubjectImage(imageSrc);

  // 5. Generate Candidate Compositions
  const candidates = await generateCandidates({
    subjectImg,
    strategies,
    analysis,
    branding,
    width: mergedOptions.width,
    height: mergedOptions.height,
  });

  // 6. Automated 100-Point Scoring
  const { winner, allScored } = scoreCandidates(candidates, analysis);

  // 7. Technical Validation & Mobile Preview Simulation
  const validation = await validateThumbnail(winner.blob, mergedOptions.maxFileSizeMb);

  if (!validation.valid) {
    console.warn('[Thumbnail Engine] Validation warnings/errors:', validation.errors);
  }

  const result: AdvancedThumbnailResult = {
    blob: winner.blob,
    winnerCandidate: winner,
    allScored,
    validation,
    analysis,
  };

  // Cache for multi-channel reuse
  thumbnailCache.set(cacheKey, result);

  return result;
}

/**
 * Backward-compatible wrapper matching the existing `generateThumbnailBlob` signature.
 */
export async function generateThumbnailBlobBridge(data: {
  productTitle: string;
  imageSrc: string;
  price?: string;
  channelName?: string;
  layout?: string;
  description?: string;
  script?: string;
  aiProvider?: AIProvider;
}): Promise<Blob> {
  try {
    console.log(`[Thumbnail] Generating thumbnail for "${data.productTitle.substring(0, 60)}..." (Channel: ${data.channelName || 'default'})`);
    const result = await generateAdvancedThumbnail({
      productTitle: data.productTitle,
      imageSrc: data.imageSrc,
      price: data.price,
      channelName: data.channelName,
      description: data.description,
      script: data.script,
      aiProvider: data.aiProvider,
    });
    console.log(`[Thumbnail] ? Generated ${(result.blob.size / 1024).toFixed(1)}KB thumbnail for "${data.productTitle.substring(0, 60)}..."`);
    return result.blob;
  } catch (err) {
    console.error(`[Thumbnail] ? FAILED to generate thumbnail for "${data.productTitle.substring(0, 60)}...":`, err);
    throw err;
  }
}

export * from './config';
export * from './analyzer';
export * from './strategy';
export * from './subject_processor';
export * from './typography';
export * from './compositor';
export * from './candidate_generator';
export * from './scorer';
export * from './validator';
