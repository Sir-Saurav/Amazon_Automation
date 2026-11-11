import type { ThumbnailStrategyConcept } from './strategy';
import type { VideoAnalysis } from './analyzer';
import type { ChannelBranding } from './config';
import { isolateProductSubject, drawSubjectWithEffects } from './subject_processor';
import { renderThumbnailText, SAFE_MARGINS } from './typography';

export interface RenderCompositionParams {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  subjectImg: HTMLImageElement;
  strategy: ThumbnailStrategyConcept;
  analysis: VideoAnalysis;
  branding: ChannelBranding;
}

/** Sanitize channel branding to guarantee ZERO internal automation information leaks. */
function sanitizeChannelMark(name?: string): string {
  if (!name) return '';
  return name
    .replace(/\(.*?\)/g, '')
    .replace(/ALL\s*CHANNELS|\d+\s*CHANNELS|CHANNEL\s*\d+|GENERATED|UPLOAD|VIDEO\s*ID|API|AUTOMATION|MASTER|TEST|DEBUG|VERSION|PROCESSING/gi, '')
    .trim();
}

/**
 * Professional YouTube Thumbnail Composition Engine (1280x720 16:9).
 */
export function renderComposition(params: RenderCompositionParams): void {
  const { canvas, ctx, subjectImg, strategy, branding } = params;
  const W = canvas.width;  // 1280
  const H = canvas.height; // 720

  // 0. Isolate product subject from white rectangular background box
  const isolated = isolateProductSubject(subjectImg);
  const heroElement = isolated.canvas;

  // 1. Background Setup — Restrained, high-end YouTube Dark Tech Studio environment
  ctx.fillStyle = '#090D16'; // Deep charcoal/navy studio background
  ctx.fillRect(0, 0, W, H);

  // Soft ambient spotlight behind product position
  const spotX = strategy.layoutVariant === 'product_hero' ? W * 0.68 : W * 0.55;
  const spotY = H * 0.5;
  const bgSpot = ctx.createRadialGradient(spotX, spotY, 40, spotX, spotY, 600);
  bgSpot.addColorStop(0, `${strategy.accentColor}28`); // 15% opacity tint
  bgSpot.addColorStop(0.5, '#0F172A55');
  bgSpot.addColorStop(1, '#05070D');
  ctx.fillStyle = bgSpot;
  ctx.fillRect(0, 0, W, H);

  // Subtle dark vignette for cinematic depth
  const vig = ctx.createRadialGradient(W / 2, H / 2, 350, W / 2, H / 2, 800);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.75)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  // 2. Layout Composition Variants
  if (strategy.layoutVariant === 'feature_hero') {
    // ──── VARIANT B: FEATURE HERO COMPOSITION ────
    // Isolated Hero Product occupying ~55% of canvas area (positioned Right)
    const maxW = 620, maxH = 520;
    const scale = Math.min(maxW / isolated.width, maxH / isolated.height);
    const pW = isolated.width * scale;
    const pH = isolated.height * scale;
    const pX = W * 0.68 - pW / 2;
    const pY = H / 2 - pH / 2 + 15;

    // Draw Hero Product with realistic grounding shadow
    drawSubjectWithEffects(ctx, heroElement, pX, pY, pW, pH, {
      rimColor: strategy.accentColor,
      rimBlur: 16,
      shadowOffsetY: 20,
    });

    // Short 2-4 Word Hook Text (positioned Left)
    renderThumbnailText(ctx, strategy.hookText, SAFE_MARGINS.minX + 20, H * 0.44, {
      maxFontSize: 72,
      minFontSize: 42,
      textColor: '#FFFFFF',
      gradientColors: ['#FFFFFF', strategy.accentColor],
      strokeColor: '#05070D',
      strokeWidth: 8,
      align: 'left',
      maxWidth: W * 0.42,
    });

  } else if (strategy.layoutVariant === 'curiosity_verdict') {
    // ──── VARIANT C: CURIOSITY / VERDICT COMPOSITION ────
    // Isolated Hero Product centered-right
    const maxW = 640, maxH = 540;
    const scale = Math.min(maxW / isolated.width, maxH / isolated.height);
    const pW = isolated.width * scale;
    const pH = isolated.height * scale;
    const pX = W * 0.66 - pW / 2;
    const pY = H / 2 - pH / 2 + 10;

    drawSubjectWithEffects(ctx, heroElement, pX, pY, pW, pH, {
      rimColor: 'rgba(255,255,255,0.3)',
      rimBlur: 14,
      shadowOffsetY: 24,
    });

    // 2-4 Word Verdict Question Hook (positioned Left)
    renderThumbnailText(ctx, strategy.hookText, SAFE_MARGINS.minX + 20, H * 0.46, {
      maxFontSize: 74,
      minFontSize: 44,
      textColor: '#FFFFFF',
      gradientColors: ['#FFFFFF', '#38BDF8'],
      strokeColor: '#000000',
      strokeWidth: 10,
      align: 'left',
      maxWidth: W * 0.44,
    });

  } else {
    // ──── VARIANT A: PRODUCT HERO COMPOSITION (Default) ────
    // Product occupies ~60% of useful canvas area
    const maxW = 680, maxH = 550;
    const scale = Math.min(maxW / isolated.width, maxH / isolated.height);
    const pW = isolated.width * scale;
    const pH = isolated.height * scale;
    const pX = W * 0.65 - pW / 2;
    const pY = H / 2 - pH / 2 + 10;

    drawSubjectWithEffects(ctx, heroElement, pX, pY, pW, pH, {
      rimColor: 'rgba(255,255,255,0.35)',
      rimBlur: 18,
      shadowOffsetY: 22,
    });

    // Short 2-4 Word Curiosity Hook (positioned Left)
    renderThumbnailText(ctx, strategy.hookText, SAFE_MARGINS.minX + 20, H * 0.45, {
      maxFontSize: 76,
      minFontSize: 44,
      textColor: '#FFFFFF',
      gradientColors: ['#FFFFFF', '#F59E0B'],
      strokeColor: '#000000',
      strokeWidth: 10,
      align: 'left',
      maxWidth: W * 0.44,
    });
  }

  // 3. Small, Integrated Spec Badge (Max 1 badge, sleek pill design)
  if (strategy.badgeText && strategy.badgeText.trim()) {
    ctx.save();
    ctx.font = '800 24px "Montserrat", sans-serif';
    const cleanBadge = strategy.badgeText.toUpperCase().slice(0, 16);
    const textMetrics = ctx.measureText(cleanBadge);
    const bW = textMetrics.width + 28;
    const bH = 42;
    const bX = SAFE_MARGINS.minX + 20;
    const bY = SAFE_MARGINS.minY + 10;

    // Sleek Badge Container
    ctx.fillStyle = strategy.accentColor;
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
    ctx.beginPath();
    ctx.roundRect(bX, bY, bW, bH, 8);
    ctx.fill();

    // Badge Text
    ctx.fillStyle = '#090D16';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(cleanBadge, bX + 14, bY + bH / 2 + 1);
    ctx.restore();
  }

  // 4. Subtle Channel Mark (Bottom-Right, sanitized clean public name only)
  const cleanChannelName = sanitizeChannelMark(branding.name);
  if (cleanChannelName) {
    ctx.save();
    ctx.font = '600 18px "Montserrat", sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(cleanChannelName.toUpperCase(), SAFE_MARGINS.maxX - 10, SAFE_MARGINS.maxY - 8);
    ctx.restore();
  }
}
