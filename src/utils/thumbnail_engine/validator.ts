export interface ThumbnailValidationResult {
  valid: boolean;
  width: number;
  height: number;
  aspectRatio: number;
  fileSizeBytes: number;
  fileSizeMb: number;
  format: string;
  errors: string[];
  warnings: string[];
  mobilePreviewUrl?: string;
}

/**
 * Technical validator and mobile preview generator for YouTube thumbnails.
 */
export async function validateThumbnail(blob: Blob, maxMb = 2.0): Promise<ThumbnailValidationResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  const fileSizeBytes = blob.size;
  const fileSizeMb = fileSizeBytes / (1024 * 1024);

  if (fileSizeMb > maxMb) {
    errors.push(`File size (${fileSizeMb.toFixed(2)} MB) exceeds YouTube API 2.0 MB limit.`);
  }

  // Load image to verify dimensions & aspect ratio
  const imgUrl = URL.createObjectURL(blob);
  const img = new Image();
  
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Corrupted or unreadable image blob'));
    img.src = imgUrl;
  });

  const width = img.naturalWidth || 1280;
  const height = img.naturalHeight || 720;
  const aspectRatio = width / height;

  if (width < 640 || height < 360) {
    errors.push(`Image resolution (${width}x${height}) is lower than YouTube recommended minimum (640x360).`);
  }

  if (Math.abs(aspectRatio - 16 / 9) > 0.05) {
    warnings.push(`Aspect ratio (${aspectRatio.toFixed(2)}) deviates from standard 16:9 (1.78).`);
  }

  // Generate Mobile Preview Simulation (120x68 px)
  let mobilePreviewUrl: string | undefined = undefined;
  try {
    const mobileCanvas = document.createElement('canvas');
    mobileCanvas.width = 120;
    mobileCanvas.height = 68;
    const mctx = mobileCanvas.getContext('2d');
    if (mctx) {
      mctx.drawImage(img, 0, 0, 120, 68);
      mobilePreviewUrl = mobileCanvas.toDataURL('image/jpeg', 0.8);
    }
  } catch (e) {
    console.warn('[Thumbnail Validator] Mobile preview generation note:', e);
  } finally {
    URL.revokeObjectURL(imgUrl);
  }

  const valid = errors.length === 0;

  return {
    valid,
    width,
    height,
    aspectRatio,
    fileSizeBytes,
    fileSizeMb,
    format: blob.type,
    errors,
    warnings,
    mobilePreviewUrl,
  };
}
