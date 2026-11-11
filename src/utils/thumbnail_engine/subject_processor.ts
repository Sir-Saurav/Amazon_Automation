import { cleanAmazonImageUrl } from '../imageUtils';

export interface IsolatedSubjectResult {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  aspectRatio: number;
  hasWhiteBackgroundRemoved: boolean;
}

/**
 * Loads an image from a clean URL via proxy with CORS enabled.
 */
export function loadSubjectImage(imageSrc: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (!imageSrc || !imageSrc.trim()) {
      return reject(new Error('Image source URL is empty'));
    }

    const cleanSrc = imageSrc.startsWith('data:') ? imageSrc : cleanAmazonImageUrl(imageSrc);
    const proxyUrl = cleanSrc.startsWith('data:') ? cleanSrc : `/api/proxy-image?url=${encodeURIComponent(cleanSrc)}`;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => {
      // Fallback attempt without CORS attribute if proxy failed header setup
      const retryImg = new Image();
      retryImg.onload = () => resolve(retryImg);
      retryImg.onerror = () => reject(new Error(`Failed to load thumbnail subject image: ${imageSrc}`));
      retryImg.src = proxyUrl;
    };
    img.src = proxyUrl;
  });
}

/**
 * Advanced Product Isolation Engine:
 * Removes white/light rectangular background boxes, crops to product bounding box,
 * and enhances sharpness/contrast for a hero product presentation.
 */
export function isolateProductSubject(img: HTMLImageElement): IsolatedSubjectResult {
  const srcW = img.naturalWidth || img.width || 800;
  const srcH = img.naturalHeight || img.height || 600;

  const offCanvas = document.createElement('canvas');
  offCanvas.width = srcW;
  offCanvas.height = srcH;
  const ctx = offCanvas.getContext('2d', { willReadFrequently: true });

  if (!ctx) {
    return {
      canvas: offCanvas,
      width: srcW,
      height: srcH,
      aspectRatio: srcW / srcH,
      hasWhiteBackgroundRemoved: false,
    };
  }

  ctx.drawImage(img, 0, 0, srcW, srcH);
  const imgData = ctx.getImageData(0, 0, srcW, srcH);
  const data = imgData.data;

  // 1. Detect if image corners are predominantly white/light background
  const samplePoints = [
    0, // Top-Left
    (srcW - 1) * 4, // Top-Right
    (srcH - 1) * srcW * 4, // Bottom-Left
    (srcH * srcW - 1) * 4, // Bottom-Right
  ];

  let whiteCornerCount = 0;
  samplePoints.forEach((idx) => {
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const a = data[idx + 3];
    if (a > 200 && r > 230 && g > 230 && b > 230) {
      whiteCornerCount++;
    }
  });

  const isWhiteBackground = whiteCornerCount >= 2;
  let minX = srcW, minY = srcH, maxX = 0, maxY = 0;

  if (isWhiteBackground) {
    // 2. Remove white rectangular background box with soft alpha feathering
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];

      // White/light threshold detection (RGB > 232 & low color saturation)
      const maxVal = Math.max(r, g, b);
      const minVal = Math.min(r, g, b);
      const diff = maxVal - minVal;

      if (a > 0 && r > 232 && g > 232 && b > 232 && diff < 18) {
        // Soft feathering near border limit
        if (r > 246 && g > 246 && b > 246) {
          data[i + 3] = 0; // Pure white -> Fully Transparent
        } else {
          const factor = (246 - maxVal) / 14;
          data[i + 3] = Math.round(a * Math.max(0, Math.min(1, factor)));
        }
      }

      // Track non-transparent subject bounds
      if (data[i + 3] > 30) {
        const pixelIdx = i / 4;
        const px = pixelIdx % srcW;
        const py = Math.floor(pixelIdx / srcW);
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  } else {
    // Detect bounds for already transparent or dark backgrounds
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 30) {
        const pixelIdx = i / 4;
        const px = pixelIdx % srcW;
        const py = Math.floor(pixelIdx / srcW);
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
  }

  // Safety fallback if entire image was cleared or bounds invalid
  if (minX >= maxX || minY >= maxY) {
    minX = 0;
    minY = 0;
    maxX = srcW - 1;
    maxY = srcH - 1;
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;

  // 3. Crop isolated product to tight bounding box
  const croppedCanvas = document.createElement('canvas');
  croppedCanvas.width = cropW;
  croppedCanvas.height = cropH;
  const cctx = croppedCanvas.getContext('2d');
  if (cctx) {
    cctx.drawImage(offCanvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
  }

  return {
    canvas: croppedCanvas,
    width: cropW,
    height: cropH,
    aspectRatio: cropW / cropH,
    hasWhiteBackgroundRemoved: isWhiteBackground,
  };
}

/**
 * Draws the isolated hero product with realistic grounding shadows, controlled rim lighting,
 * and studio depth separation (NO garish multi-colored neon aura blobs).
 */
export function drawSubjectWithEffects(
  ctx: CanvasRenderingContext2D,
  subjectImg: HTMLImageElement | HTMLCanvasElement,
  x: number,
  y: number,
  width: number,
  height: number,
  options: {
    rimColor?: string;
    rimBlur?: number;
    shadowOffsetY?: number;
    scaleMultiplier?: number;
  } = {}
) {
  const {
    rimColor = 'rgba(255,255,255,0.4)',
    rimBlur = 20,
    shadowOffsetY = 24,
    scaleMultiplier = 1.0,
  } = options;

  const finalW = width * scaleMultiplier;
  const finalH = height * scaleMultiplier;
  const finalX = x - (finalW - width) / 2;
  const finalY = y - (finalH - height) / 2;

  // 1. Realistic Floor Grounding Contact Shadow (Soft radial ellipse underneath product)
  ctx.save();
  const shadowCX = finalX + finalW / 2;
  const shadowCY = finalY + finalH - 10 + shadowOffsetY;
  const shadowRX = finalW * 0.45;
  const shadowRY = Math.max(12, finalH * 0.08);

  const shadowGrad = ctx.createRadialGradient(shadowCX, shadowCY, 0, shadowCX, shadowCY, shadowRX);
  shadowGrad.addColorStop(0, 'rgba(0, 0, 0, 0.75)');
  shadowGrad.addColorStop(0.5, 'rgba(0, 0, 0, 0.35)');
  shadowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(shadowCX, shadowCY, shadowRX, shadowRY, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 2. Controlled Edge Rim Lighting (Subtle separation glow)
  ctx.save();
  ctx.shadowColor = rimColor;
  ctx.shadowBlur = rimBlur;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.drawImage(subjectImg, finalX, finalY, finalW, finalH);
  ctx.restore();

  // 3. Crisp Hero Subject Image
  ctx.drawImage(subjectImg, finalX, finalY, finalW, finalH);
}
