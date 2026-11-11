import type { ThumbnailStrategyConcept } from './strategy';
import type { VideoAnalysis } from './analyzer';
import type { ChannelBranding } from './config';
import { renderComposition } from './compositor';

export interface ThumbnailCandidate {
  id: string;
  strategy: ThumbnailStrategyConcept;
  canvas: HTMLCanvasElement;
  blob: Blob;
  previewDataUrl: string;
}

/**
 * Generates candidate thumbnail compositions for a video using HTML5 Canvas.
 */
export async function generateCandidates(params: {
  subjectImg: HTMLImageElement;
  strategies: ThumbnailStrategyConcept[];
  analysis: VideoAnalysis;
  branding: ChannelBranding;
  width?: number;
  height?: number;
}): Promise<ThumbnailCandidate[]> {
  const { subjectImg, strategies, analysis, branding, width = 1280, height = 720 } = params;
  const candidates: ThumbnailCandidate[] = [];

  for (const strategy of strategies) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Failed to get 2D rendering context for thumbnail composition');

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Render 1280x720 composition
    renderComposition({
      canvas,
      ctx,
      subjectImg,
      strategy,
      analysis,
      branding,
    });

    const blob = await new Promise<Blob>((resolve) => {
      canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.92);
    });

    const previewDataUrl = canvas.toDataURL('image/jpeg', 0.85);

    candidates.push({
      id: strategy.id,
      strategy,
      canvas,
      blob,
      previewDataUrl,
    });
  }

  return candidates;
}
