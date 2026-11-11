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
}

/**
 * Main entry point for generating high-CTR YouTube thumbnails using the Art-Directed Modular Engine.
 */
export async function generateThumbnailBlob(data: ThumbnailData): Promise<Blob> {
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
