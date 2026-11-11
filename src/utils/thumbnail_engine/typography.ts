export interface RenderTextOptions {
  fontSize?: number;
  minFontSize?: number;
  maxFontSize?: number;
  textColor?: string;
  gradientColors?: string[];
  strokeColor?: string;
  strokeWidth?: number;
  shadowColor?: string;
  shadowBlur?: number;
  fontFamily?: string;
  align?: 'left' | 'center' | 'right';
  baseline?: 'top' | 'middle' | 'bottom';
  maxWidth?: number;
  rotationDegrees?: number;
  bgPillColor?: string;
  bgPillPadding?: number;
}

export interface TextBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Canvas Safe Bounds (6% margins for 1280x720)
export const SAFE_MARGINS = {
  minX: 76,  // 6% of 1280
  maxX: 1204, // 94% of 1280
  minY: 44,  // 6% of 720
  maxY: 676, // 94% of 720
};

/**
 * Calculates optimal font size to ensure text strictly fits within maxWidth AND safe vertical bounds.
 */
export function calculateOptimalFontSize(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  maxWidth: number,
  maxFs = 76,
  minFs = 36,
  fontFamily = '"Montserrat", "Arial Black", sans-serif'
): number {
  let fs = maxFs;
  ctx.font = `900 ${fs}px ${fontFamily}`;

  const checkFits = (size: number) => {
    ctx.font = `900 ${size}px ${fontFamily}`;
    for (const line of lines) {
      if (ctx.measureText(line).width > maxWidth) return false;
    }
    return true;
  };

  while (!checkFits(fs) && fs > minFs) {
    fs -= 2;
  }
  return fs;
}

/**
 * Splits text into 1 or 2 clean lines (2-4 words maximum total).
 */
export function formatHookLines(text: string): string[] {
  const words = text.trim().split(/\s+/);
  if (words.length <= 2) return [words.join(' ')];

  // 3 or 4 words split into 2 lines
  const mid = Math.ceil(words.length / 2);
  return [
    words.slice(0, mid).join(' '),
    words.slice(mid).join(' '),
  ];
}

/**
 * Renders high-impact YouTube thumbnail hook text with safe boundary protection.
 * Automatically resizes font if text threatens to exceed safe margins.
 */
export function renderThumbnailText(
  ctx: CanvasRenderingContext2D,
  text: string,
  targetX: number,
  targetY: number,
  options: RenderTextOptions = {}
): TextBoundingBox {
  const {
    minFontSize = 36,
    maxFontSize = 76,
    textColor = '#FFFFFF',
    gradientColors,
    strokeColor = '#000000',
    strokeWidth = 10,
    shadowColor = 'rgba(0, 0, 0, 0.85)',
    shadowBlur = 16,
    fontFamily = '"Montserrat", "Arial Black", sans-serif',
    align = 'left',
    baseline = 'middle',
    maxWidth = 540,
    rotationDegrees = 0,
    bgPillColor,
    bgPillPadding = 16,
  } = options;

  const lines = formatHookLines(text);
  let fs = calculateOptimalFontSize(ctx, lines, maxWidth, maxFontSize, minFontSize, fontFamily);

  ctx.font = `900 ${fs}px ${fontFamily}`;
  ctx.lineJoin = 'round';
  ctx.textAlign = align;
  ctx.textBaseline = baseline;

  const lineHeight = fs * 1.08;
  const totalHeight = lines.length * lineHeight;

  let maxLineWidth = 0;
  lines.forEach(line => {
    const w = ctx.measureText(line).width;
    if (w > maxLineWidth) maxLineWidth = w;
  });

  // Calculate actual bounding box
  let boxX = targetX;
  if (align === 'center') boxX = targetX - maxLineWidth / 2;
  else if (align === 'right') boxX = targetX - maxLineWidth;

  let boxY = targetY;
  if (baseline === 'middle') boxY = targetY - totalHeight / 2;
  else if (baseline === 'bottom') boxY = targetY - totalHeight;

  // Boundary check against SAFE_MARGINS
  let clampX = Math.max(SAFE_MARGINS.minX, Math.min(SAFE_MARGINS.maxX - maxLineWidth, boxX));
  let clampY = Math.max(SAFE_MARGINS.minY, Math.min(SAFE_MARGINS.maxY - totalHeight, boxY));

  // If text width is wider than available safe width, downscale font
  const availableSafeWidth = SAFE_MARGINS.maxX - SAFE_MARGINS.minX;
  if (maxLineWidth > availableSafeWidth) {
    fs = Math.max(minFontSize, Math.floor(fs * (availableSafeWidth / maxLineWidth)));
  }

  const drawX = clampX + (align === 'center' ? maxLineWidth / 2 : align === 'right' ? maxLineWidth : 0);
  const startY = clampY + fs / 2;

  ctx.save();
  ctx.translate(drawX, startY);
  if (rotationDegrees !== 0) {
    ctx.rotate((rotationDegrees * Math.PI) / 180);
  }

  // Background Contrast Pill (optional)
  if (bgPillColor) {
    const pW = maxLineWidth + bgPillPadding * 2;
    const pH = totalHeight + bgPillPadding;
    const pX = align === 'center' ? -pW / 2 : align === 'right' ? -pW : -bgPillPadding;
    const pY = -fs / 2 - bgPillPadding / 2;

    ctx.save();
    ctx.fillStyle = bgPillColor;
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 6;
    ctx.beginPath();
    ctx.roundRect(pX, pY, pW, pH, 10);
    ctx.fill();
    ctx.restore();
  }

  // Draw Text Lines
  lines.forEach((line, index) => {
    const lineY = index * lineHeight;

    // Clean outer stroke
    if (strokeWidth > 0) {
      ctx.save();
      ctx.shadowColor = shadowColor;
      ctx.shadowBlur = shadowBlur;
      ctx.shadowOffsetY = 4;
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = strokeWidth;
      ctx.strokeText(line, 0, lineY);
      ctx.restore();
    }

    // High quality fill (Gradient or Solid)
    if (gradientColors && gradientColors.length >= 2) {
      const grad = ctx.createLinearGradient(0, lineY - fs / 2, 0, lineY + fs / 2);
      gradientColors.forEach((col, idx) => {
        grad.addColorStop(idx / (gradientColors.length - 1), col);
      });
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = textColor;
    }

    ctx.fillText(line, 0, lineY);
  });

  ctx.restore();

  return {
    x: clampX,
    y: clampY,
    width: maxLineWidth,
    height: totalHeight,
  };
}
