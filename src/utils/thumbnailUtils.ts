import type { ThumbnailLayout } from './contentDNA';
import { generateThumbnailBlobBridge } from './thumbnail_engine';

export interface ThumbnailData {
  productTitle: string;
  imageSrc: string;
  price?: string;
  channelName?: string;
  layout?: ThumbnailLayout;
  description?: string;
  script?: string;
  /** All listing images (main first); the engine picks the cleanest product shot. */
  imageCandidates?: string[];
  specs?: string[];
  bullets?: string[];
  /** Overrides the two text lines (buying guides: ["TOP 5 UNDER $500", "WHICH ONE?"]). */
  lines?: [string, string];
  /** Buying guides: runner-up product photos drawn behind the hero. */
  extraImageSrcs?: string[];
}

/**
 * Main entry point for generating high-CTR YouTube thumbnails using the Art-Directed Modular Engine.
 */
export async function generateThumbnailBlob(data: ThumbnailData): Promise<Blob> {
  // Pro engine: real product cut-out, grounded 3-4 word hook, per-channel brand look.
  try {
    const { generateProThumbnail } = await import('./thumbnail_engine/pro_thumbnail');
    const res = await generateProThumbnail({
      productTitle: data.productTitle,
      imageSrcs: [data.imageSrc, ...(data.imageCandidates || [])].filter(Boolean),
      specs: data.specs,
      bullets: data.bullets,
      channelName: data.channelName,
      lines: data.lines,
      extraImageSrcs: data.extraImageSrcs,
    });
    console.log(`[Thumbnail] Pro thumbnail for ${data.channelName || 'default'}: "${res.meta.lines.join(' / ')}" (${res.meta.palette}, cutout=${res.meta.cutout}, ${(res.blob.size / 1024).toFixed(0)}KB)`);
    return res.blob;
  } catch (err) {
    console.warn('[Thumbnail] Pro engine failed, using the previous engine:', err);
  }
  return generateThumbnailBlobBridge({
    productTitle: data.productTitle,
    imageSrc: data.imageSrc,
    price: data.price,
    channelName: data.channelName,
    layout: data.layout,
    description: data.description,
    script: data.script,
  });
}
