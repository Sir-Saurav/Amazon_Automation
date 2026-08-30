import { generateQRCode } from './qrUtils';
import { VIDEO_THEMES, OVERLAY_LAYOUTS, type VideoTheme, type OverlayLayout, type CTAVariant } from './contentDNA';
import { Muxer as WebMMuxer, ArrayBufferTarget as WebMTarget, FileSystemWritableFileStreamTarget as WebMFileTarget } from 'webm-muxer';
import { Muxer as MP4Muxer, ArrayBufferTarget as MP4Target, FileSystemWritableFileStreamTarget as MP4FileTarget } from 'mp4-muxer';

// --- SHARED RENDERING UTILITIES ---
let noiseCanvases: HTMLCanvasElement[] = [];
const getNoiseCanvases = (width: number, height: number) => {
  if (noiseCanvases.length > 0 && noiseCanvases[0].width === width && noiseCanvases[0].height === height) {
    return noiseCanvases;
  }
  noiseCanvases = [];
  // Pre-generate 4 full-screen noise frames for instant 1-call overlay
  for (let f = 0; f < 4; f++) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const nCtx = c.getContext('2d');
    if (nCtx) {
      const idata = nCtx.createImageData(width, height);
      const data = idata.data;
      const len = data.length;
      for (let i = 0; i < len; i += 4) {
        const val = (Math.random() * 255) | 0;
        data[i] = val;
        data[i+1] = val;
        data[i+2] = val;
        data[i+3] = 18; // Subtle cinematic grain
      }
      nCtx.putImageData(idata, 0, 0);
    }
    noiseCanvases.push(c);
  }
  return noiseCanvases;
};

const drawFilmGrain = (ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, elapsed: number) => {
  const noise = getNoiseCanvases(canvas.width, canvas.height);
  if (!noise || noise.length === 0) return;
  const idx = Math.floor(elapsed * 24) % noise.length;
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(noise[idx], 0, 0);
  ctx.restore();
};

export const easeInOutSine = (x: number): number => {
  return -(Math.cos(Math.PI * Math.max(0, Math.min(1, x))) - 1) / 2;
};

export interface KenBurnsRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * High-End, Rock-Solid Ken Burns Motion Engine
 * Generates silky-smooth, subtle camera motion without jerky orbital wobble or jarring cuts.
 * - Normalized progress across the slide duration with smooth easing.
 * - Subtle, controlled zoom (max 3.5%) to maintain maximum product sharpness.
 * - Deterministic, linear motion trajectories per slide index.
 */
/**
 * Rock-Solid, Stable Studio Framing Engine
 * Renders crisp, perfectly-proportioned product images without annoying zoom, drift, or distortion.
 */
export const getKenBurnsTransform = (
  _imgIndex: number,
  _timeIntoSlide: number,
  _timePerImage: number,
  canvasWidth: number,
  canvasHeight: number,
  imgWidth: number,
  imgHeight: number
): KenBurnsRect => {
  // Perfectly centered, rock-solid, clean studio framing (0% artificial zoom, 0% drift)
  const baseScale = Math.min((canvasWidth * 0.86) / imgWidth, (canvasHeight * 0.86) / imgHeight);
  const w = imgWidth * baseScale;
  const h = imgHeight * baseScale;
  const x = (canvasWidth - w) / 2;
  const y = (canvasHeight - h) / 2;

  return { x, y, w, h };
};

/**
 * Ultra-Fast Sequential Video Frame Pre-Decoder
 * Extracts up to maxFrames from a video source into GPU ImageBitmaps in a single forward pass.
 * Completely eliminates the 500ms-2000ms seek penalty per frame during video rendering.
 */
export const predecodeVideoFrames = async (
  source: File | string,
  targetWidth: number,
  targetHeight: number,
  fps: number = 30,
  maxDurationSec: number = 10
): Promise<ImageBitmap[]> => {
  const isFile = source instanceof File;
  const url = isFile ? URL.createObjectURL(source) : source;

  return new Promise<ImageBitmap[]>((resolve) => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    // Must be in DOM with tiny opacity to guarantee GPU decode in Chromium
    video.style.position = 'fixed';
    video.style.top = '0';
    video.style.left = '0';
    video.style.width = '16px';
    video.style.height = '16px';
    video.style.opacity = '0.02';
    video.style.pointerEvents = 'none';
    video.style.zIndex = '-9999';
    document.body.appendChild(video);

    const frames: ImageBitmap[] = [];
    let isFinished = false;

    const cleanup = () => {
      if (isFinished) return;
      isFinished = true;
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
        video.remove();
      } catch (e) {}
      if (isFile) URL.revokeObjectURL(url);
      resolve(frames);
    };

    const timeoutTimer = setTimeout(() => {
      console.warn("Video predecode timeout, extracted frames:", frames.length);
      cleanup();
    }, 12000);

    video.onerror = (e) => {
      console.warn("Video predecode error:", e);
      clearTimeout(timeoutTimer);
      cleanup();
    };

    video.onloadedmetadata = async () => {
      try {
        const duration = Math.min(video.duration || 5, maxDurationSec);
        const totalFrames = Math.max(1, Math.min(300, Math.ceil(duration * fps)));
        const frameInterval = duration / totalFrames;

        const offscreen = document.createElement('canvas');
        offscreen.width = targetWidth;
        offscreen.height = targetHeight;
        const offCtx = offscreen.getContext('2d', { alpha: false });

        const captureFrame = async () => {
          if (!offCtx || video.videoWidth === 0) return null;
          const s = Math.max(targetWidth / video.videoWidth, targetHeight / video.videoHeight);
          const w = video.videoWidth * s;
          const h = video.videoHeight * s;
          offCtx.drawImage(video, (targetWidth - w) / 2, (targetHeight - h) / 2, w, h);
          return await createImageBitmap(offscreen);
        };

        if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
          video.playbackRate = 4.0;
          let lastTime = -1;
          const onFrame = async (_now: DOMHighResTimeStamp, meta: VideoFrameCallbackMetadata) => {
            if (isFinished) return;
            if (meta.mediaTime >= lastTime + (frameInterval * 0.8) || frames.length === 0) {
              lastTime = meta.mediaTime;
              const bmp = await captureFrame();
              if (bmp) frames.push(bmp);
            }
            if (frames.length >= totalFrames || video.currentTime >= duration || video.ended) {
              clearTimeout(timeoutTimer);
              cleanup();
            } else {
              video.requestVideoFrameCallback(onFrame);
            }
          };
          video.requestVideoFrameCallback(onFrame);
          await video.play().catch(() => {});
        } else {
          for (let f = 0; f < totalFrames; f++) {
            if (isFinished) break;
            video.currentTime = Math.min(f * frameInterval, duration - 0.05);
            await new Promise<void>((r) => {
              const onSeek = () => { video.removeEventListener('seeked', onSeek); r(); };
              video.addEventListener('seeked', onSeek, { once: true });
              setTimeout(onSeek, 150);
            });
            const bmp = await captureFrame();
            if (bmp) frames.push(bmp);
          }
          clearTimeout(timeoutTimer);
          cleanup();
        }
      } catch (err) {
        console.warn("Predecode exception:", err);
        clearTimeout(timeoutTimer);
        cleanup();
      }
    };

    video.src = url;
    video.load();
  });
};

const drawAutoIntro = (
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  elapsed: number,
  channelName: string,
  videoFormat: 'landscape' | 'portrait'
) => {
  const isPortrait = videoFormat === 'portrait';
  const duration = 5; 
  const progress = Math.min(1, elapsed / duration);
  
  // Custom Easing: Spring-like entrance for the first 1s
  const springProgress = elapsed < 1.2 
    ? 1 - Math.cos((elapsed / 1.2) * (Math.PI * 0.5)) * Math.exp(-elapsed * 2) 
    : 1;

  // 1. High-Energy Visual Glitch (First 0.4s only)
  let glitchOffset = 0;
  if (elapsed < 0.4) {
    glitchOffset = Math.sin(elapsed * 40) * 15 * (1 - elapsed / 0.4);
    if (Math.random() > 0.85) {
      ctx.save();
      ctx.fillStyle = 'rgba(99, 102, 241, 0.2)'; // Indigo Glitch Slice
      ctx.fillRect(0, Math.random() * canvas.height, canvas.width, 20);
      ctx.restore();
    }
  }

  // 2. Dynamic Mesh-Gradient Background
  ctx.save();
  const bgGrad = ctx.createRadialGradient(
    canvas.width / 2 + Math.sin(elapsed * 0.5) * 100, canvas.height / 2 + Math.cos(elapsed * 0.3) * 100, 0,
    canvas.width / 2, canvas.height / 2, canvas.width * 1.1
  );
  bgGrad.addColorStop(0, '#1e1b4b'); // indigo-950
  bgGrad.addColorStop(0.5, '#0f172a'); // slate-900
  bgGrad.addColorStop(1, '#020617'); // slate-950
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Floating Particles
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 40; i++) {
    const seed = i * 1.5;
    const px = (Math.sin(elapsed * 0.2 + seed) * 0.5 + 0.5) * canvas.width;
    const py = (Math.cos(elapsed * 0.15 + seed * 2) * 0.5 + 0.5) * canvas.height;
    ctx.fillStyle = 'rgba(129, 140, 248, 0.1)';
    ctx.beginPath();
    ctx.arc(px, py, Math.random() * 4 + 1, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 3. Central Branding
  ctx.save();
  const introFade = Math.min(1, elapsed * 2);
  const outroFade = Math.max(0, Math.min(1, (duration - elapsed) * 2.5));
  ctx.globalAlpha = introFade * outroFade;

  // Glitch horizontal offset
  ctx.translate(canvas.width / 2 + glitchOffset, canvas.height / 2);
  
  const scale = 0.85 + (springProgress * 0.15) + (progress * 0.05); 
  ctx.scale(scale, scale);

  const text = (channelName ? channelName : "PRODUCT REVIEW").toUpperCase();
  
  // Background Shadow Text for Depth
  ctx.save();
  ctx.globalAlpha = 0.04 * introFade;
  ctx.font = `900 ${isPortrait ? '220px' : '300px'} Montserrat, sans-serif`;
  ctx.fillStyle = 'white';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, Math.sin(elapsed * 0.2) * 40, Math.cos(elapsed * 0.1) * 20);
  ctx.restore();

  // Premium Glow
  ctx.shadowColor = 'rgba(99, 102, 241, 0.9)';
  ctx.shadowBlur = 40 * springProgress;
  
  // Premium Gradient Text
  const textGrad = ctx.createLinearGradient(-400, 0, 400, 0);
  textGrad.addColorStop(0, '#818cf8'); 
  textGrad.addColorStop(0.5, '#f8fafc'); 
  textGrad.addColorStop(1, '#818cf8'); 
  
  ctx.fillStyle = textGrad;
  ctx.font = `900 ${isPortrait ? '110px' : '150px'} Montserrat, Segoe UI, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.letterSpacing = '14px';
  ctx.fillText(text, 0, 0);

  // Shimmer Sweep Effect
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  const shimmerX = -1200 + (elapsed * 650) % 2400;
  const sweepGrad = ctx.createLinearGradient(shimmerX, 0, shimmerX + 300, 0);
  sweepGrad.addColorStop(0, 'transparent');
  sweepGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.5)');
  sweepGrad.addColorStop(1, 'transparent');
  ctx.fillStyle = sweepGrad;
  ctx.fillRect(-1000, -200, 2000, 400);
  ctx.restore();

  // Subtitle with premium styling
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(148, 163, 184, 0.9)';
  ctx.font = `bold ${isPortrait ? '34px' : '42px'} Segoe UI, sans-serif`;
  ctx.letterSpacing = '20px';
  ctx.fillText("EXCLUSIVE PREVIEW", 0, isPortrait ? 130 : 160);

  // Underline Glow
  const lineW = (isPortrait ? 280 : 380) * springProgress;
  ctx.lineWidth = 4;
  const lineGrad = ctx.createLinearGradient(-lineW, 0, lineW, 0);
  lineGrad.addColorStop(0, 'transparent');
  lineGrad.addColorStop(0.5, '#6366f1');
  lineGrad.addColorStop(1, 'transparent');
  ctx.strokeStyle = lineGrad;
  ctx.beginPath();
  ctx.moveTo(-lineW, isPortrait ? 190 : 220);
  ctx.lineTo(lineW, isPortrait ? 190 : 220);
  ctx.stroke();

  ctx.restore();

  // Cinematic Vignette
  const vignette = ctx.createRadialGradient(
    canvas.width / 2, canvas.height / 2, canvas.width * 0.4,
    canvas.width / 2, canvas.height / 2, canvas.width * 0.75
  );
  vignette.addColorStop(0, 'transparent');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.6)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  drawFilmGrain(ctx, canvas, elapsed);
};

export const drawRichOverlay = (
  ctx: CanvasRenderingContext2D, 
  canvas: HTMLCanvasElement, 
  elapsed: number, 
  timePerSlide: number,
  videoFormat: 'landscape' | 'portrait',
  productFeatures: string[],
  qrCodeImage: HTMLImageElement | null,
  showSocialOverlay: boolean,
  slideshowDuration: number,
  channelName: string,
  theme: VideoTheme = VIDEO_THEMES[0],
  ctaVariant: CTAVariant = { main: 'GET THE LINK', sub: 'Check description below' },
  overlayLayout: OverlayLayout = 'classic'
) => {
  const isPortrait = videoFormat === 'portrait';
  
  // Apply film grain texture
  drawFilmGrain(ctx, canvas, elapsed);

  ctx.save();
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'transparent';
  
  // 1. Draw Product Features (Right Side)
  if (productFeatures && productFeatures.length > 0) {
    const featuresToDraw = productFeatures.slice(0, 4);
    const featureX = isPortrait ? canvas.width * 0.75 : canvas.width * 0.82;
    const startY = isPortrait ? canvas.height * 0.28 : canvas.height * 0.35;
    const spacing = isPortrait ? 160 : 135;

    featuresToDraw.forEach((feature, idx) => {
      const entryDelay = idx * 0.15 + 0.1;
      const entryProgress = Math.min(1, Math.max(0, (elapsed - entryDelay) * 2.5));
      if (entryProgress <= 0) return;

      // Easing: bounce effect
      const easedProgress = entryProgress < 1 ? 1 - Math.pow(1 - entryProgress, 3) : 1;

      ctx.save();
      ctx.globalAlpha = entryProgress;
      const animOffset = (1 - easedProgress) * 40;
      
      const boxWidth = isPortrait ? 380 : 460;
      const boxHeight = isPortrait ? 120 : 100;
      const bx = featureX - boxWidth / 2 + animOffset;
      const by = startY + idx * spacing - boxHeight / 2;

      // Premium Glassmorphism Box
      // Main background
      ctx.fillStyle = 'rgba(15, 23, 42, 0.7)'; // Deep slate
      ctx.beginPath();
      ctx.roundRect(bx, by, boxWidth, boxHeight, 20);
      ctx.fill();

      // Frosted Highlight
      const highlightGrad = ctx.createLinearGradient(bx, by, bx + boxWidth, by + boxHeight);
      highlightGrad.addColorStop(0, 'rgba(255, 255, 255, 0.1)');
      highlightGrad.addColorStop(0.5, 'transparent');
      highlightGrad.addColorStop(1, 'rgba(255, 255, 255, 0.05)');
      ctx.fillStyle = highlightGrad;
      ctx.fill();

      // Border
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Accent Bar with Glow — use theme palette
      const accentColors = theme.featureAccents;
      const accentColor = accentColors[idx % accentColors.length];
      ctx.fillStyle = accentColor;
      ctx.save();
      ctx.shadowColor = accentColor;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.roundRect(bx + 10, by + 20, 5, boxHeight - 40, 2.5);
      ctx.fill();
      ctx.restore();

      // Icon / Bullet (Diamond shape)
      ctx.save();
      ctx.translate(bx + 38, by + boxHeight / 2);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.fillRect(-6, -6, 12, 12);
      ctx.restore();

      // Typography
      ctx.fillStyle = 'white';
      ctx.font = `900 ${isPortrait ? '28px' : '26px'} Inter, Segoe UI, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.letterSpacing = '0.5px';
      
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;
      
      const paddingLeft = 65;
      const paddingRight = 25;
      const maxWidth = boxWidth - paddingLeft - paddingRight;
      
      ctx.fillText(feature.toUpperCase(), bx + paddingLeft, by + boxHeight / 2 + 1, maxWidth);
      
      ctx.restore();
    });
  }

  // 2 & 4. Unified Left Purchase Panel — CTA text stacked above QR code, anchored bottom-left
  {
    const ctaDelay    = 0.15;
    const ctaProgress = Math.min(1, Math.max(0, (elapsed - ctaDelay) * 2));
    const ctaEased    = ctaProgress < 1 ? 1 - Math.pow(1 - ctaProgress, 3) : 1;
    const ctaSlideIn  = Math.round((1 - ctaEased) * -55); // slides in from left

    const hasQR = !!(qrCodeImage && qrCodeImage.complete && qrCodeImage.naturalWidth > 0);

    // ── Panel geometry ─────────────────────────────────────────────────────────
    const pML   = isPortrait ? 36 : 50;           // panel left margin
    const pW    = isPortrait ? 405 : 335;          // panel width
    const pCX   = pML + pW / 2 + ctaSlideIn;     // panel center-X

    // Row measurements
    const mainFS  = isPortrait ? 76 : 64;
    const subFS   = isPortrait ? 33 : 28;
    const qrSz    = isPortrait ? 222 : 178;
    const badgeH  = isPortrait ? 35 : 29;
    const badgePB = isPortrait ? 26 : 20;
    const mainH   = mainFS + 10;
    const mainPB  = isPortrait ? 18 : 14;
    const subH    = subFS + 8;
    const subPB   = isPortrait ? 14 : 10;
    const arrowH  = isPortrait ? 56 : 46;
    const sepH    = isPortrait ? 26 : 20;
    const qrBlockH = hasQR
      ? (qrSz + 20 + (isPortrait ? 46 : 38) + (isPortrait ? 14 : 10))
      : 0;

    const contentH = badgeH + badgePB + mainH + mainPB + subH + subPB + arrowH + sepH + qrBlockH;
    const pPad  = isPortrait ? 26 : 20;
    const pH    = contentH + pPad * 2;
    const pMB   = isPortrait ? 60 : 52;
    const pY    = canvas.height - pMB - pH;
    const pX    = pML + ctaSlideIn;

    ctx.save();
    ctx.globalAlpha = ctaProgress;

    // ── Left-side readability wash (improves text legibility over product images) ──
    const leftWash = ctx.createLinearGradient(0, 0, pML + pW + 80, 0);
    leftWash.addColorStop(0,   'rgba(0,0,0,0.52)');
    leftWash.addColorStop(0.65, 'rgba(0,0,0,0.14)');
    leftWash.addColorStop(1,   'transparent');
    ctx.fillStyle = leftWash;
    ctx.fillRect(0, 0, pML + pW + 80, canvas.height);

    // ── Glassmorphism panel shadow + fill ─────────────────────────────────────
    ctx.save();
    ctx.shadowColor = theme.accentColor + '38';
    ctx.shadowBlur  = 40;
    ctx.fillStyle   = 'rgba(4, 8, 20, 0.80)';
    ctx.beginPath();
    ctx.roundRect(pX, pY, pW, pH, 22);
    ctx.fill();
    ctx.restore();

    // Panel inner top gleam
    const gleam = ctx.createLinearGradient(pX, pY, pX, pY + pH * 0.5);
    gleam.addColorStop(0, 'rgba(255,255,255,0.065)');
    gleam.addColorStop(1, 'transparent');
    ctx.fillStyle = gleam;
    ctx.beginPath();
    ctx.roundRect(pX, pY, pW, pH, 22);
    ctx.fill();

    // Panel border
    ctx.strokeStyle = theme.accentColor + '30';
    ctx.lineWidth   = 1.5;
    ctx.beginPath();
    ctx.roundRect(pX, pY, pW, pH, 22);
    ctx.stroke();

    // Animated left accent bar (pulsing glow)
    const barPulse = 0.75 + Math.sin(elapsed * 2.5) * 0.25;
    ctx.save();
    ctx.shadowColor  = theme.accentColor;
    ctx.shadowBlur   = 16 * barPulse;
    const accentBar  = ctx.createLinearGradient(0, pY + 25, 0, pY + pH - 25);
    accentBar.addColorStop(0, theme.accentColor);
    accentBar.addColorStop(1, theme.ctaGradient[2]);
    ctx.fillStyle    = accentBar;
    ctx.globalAlpha  = 0.85 + 0.15 * barPulse;
    ctx.beginPath();
    ctx.roundRect(pX + 2, pY + 25, 5, pH - 50, 2.5);
    ctx.fill();
    ctx.restore();

    // ── "HOT DEAL" badge ──────────────────────────────────────────────────────
    let curY = pY + pPad;
    const badgeW = isPortrait ? 152 : 128;
    const badgeX = pCX - badgeW / 2;
    const bdGrad = ctx.createLinearGradient(badgeX, 0, badgeX + badgeW, 0);
    bdGrad.addColorStop(0, theme.accentColor);
    bdGrad.addColorStop(1, theme.ctaGradient[2]);
    ctx.save();
    ctx.fillStyle    = bdGrad;
    ctx.shadowColor  = theme.accentColor + '80';
    ctx.shadowBlur   = 16;
    ctx.beginPath();
    ctx.roundRect(badgeX, curY, badgeW, badgeH, badgeH / 2);
    ctx.fill();
    ctx.shadowBlur   = 0;
    ctx.fillStyle    = 'white';
    ctx.font         = `800 ${isPortrait ? '16px' : '13px'} Inter, Segoe UI, sans-serif`;
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.letterSpacing = '1.2px';
    ctx.fillText('🔥 HOT DEAL', pCX, curY + badgeH / 2 + 1);
    ctx.restore();
    curY += badgeH + badgePB;

    // ── Main CTA Text ─────────────────────────────────────────────────────────
    const ctaGrad = ctx.createLinearGradient(pCX - 170, curY, pCX + 170, curY);
    ctaGrad.addColorStop(0,   theme.ctaGradient[0]);
    ctaGrad.addColorStop(0.5, theme.ctaGradient[1]);
    ctaGrad.addColorStop(1,   theme.ctaGradient[2]);
    ctx.fillStyle     = ctaGrad;
    ctx.font          = `900 ${mainFS}px Montserrat, Segoe UI, sans-serif`;
    ctx.textAlign     = 'center';
    ctx.textBaseline  = 'middle';
    ctx.shadowColor   = theme.ctaGradient[2] + '55';
    ctx.shadowBlur    = 26;
    ctx.shadowOffsetY = 5;
    ctx.letterSpacing = '1px';
    ctx.fillText(ctaVariant.main, pCX, curY + mainH / 2, pW - 32);
    curY += mainH + mainPB;

    // Shimmer sweep over CTA text
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const shimPos = -280 + (elapsed * 500) % 1100;
    const sweep   = ctx.createLinearGradient(pCX + shimPos, 0, pCX + shimPos + 150, 0);
    sweep.addColorStop(0,   'transparent');
    sweep.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    sweep.addColorStop(1,   'transparent');
    ctx.fillStyle = sweep;
    ctx.fillRect(pX + 8, curY - mainH - mainPB - 2, pW - 16, mainH + 4);
    ctx.restore();

    // ── Sub text ──────────────────────────────────────────────────────────────
    ctx.save();
    ctx.shadowBlur    = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle     = 'rgba(220, 230, 242, 0.85)';
    ctx.font          = `600 ${subFS}px Segoe UI, Roboto, sans-serif`;
    ctx.textAlign     = 'center';
    ctx.textBaseline  = 'middle';
    ctx.letterSpacing = '0.3px';
    ctx.fillText(ctaVariant.sub, pCX, curY + subH / 2, pW - 32);
    ctx.restore();
    curY += subH + subPB;

    // ── Animated arrow (pointing down toward QR code) ─────────────────────────
    const bounce = Math.sin(elapsed * 4) * 5;
    ctx.save();
    ctx.shadowBlur    = 0;
    ctx.shadowOffsetY = 0;
    ctx.translate(pCX, curY + arrowH / 2 + bounce);
    ctx.strokeStyle = theme.accentColor;
    ctx.lineWidth   = 9;
    ctx.lineCap     = 'round';
    ctx.lineJoin    = 'round';
    ctx.shadowBlur  = 12;
    ctx.shadowColor = theme.accentColor + '80';
    ctx.beginPath();
    ctx.moveTo(-19, -9);
    ctx.lineTo(0, 11);
    ctx.lineTo(19, -9);
    ctx.stroke();
    ctx.restore();
    curY += arrowH;

    // ── Separator line ────────────────────────────────────────────────────────
    const sepGrd = ctx.createLinearGradient(pX + 22, 0, pX + pW - 22, 0);
    sepGrd.addColorStop(0,   'transparent');
    sepGrd.addColorStop(0.5, theme.accentColor + '77');
    sepGrd.addColorStop(1,   'transparent');
    ctx.shadowBlur    = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle   = sepGrd;
    ctx.lineWidth     = 1.5;
    ctx.beginPath();
    ctx.moveTo(pX + 22, curY);
    ctx.lineTo(pX + pW - 22, curY);
    ctx.stroke();
    curY += sepH;

    // ── QR Code ───────────────────────────────────────────────────────────────
    if (hasQR && qrCodeImage) {
      const qrFade = Math.min(1, Math.max(0, (elapsed - 0.3) * 2.5));
      ctx.save();
      ctx.globalAlpha *= qrFade;

      const qx = pML + Math.floor((pW - qrSz) / 2) + ctaSlideIn;
      const qy = curY + 4;

      // QR white card
      ctx.fillStyle   = 'rgba(255,255,255,0.97)';
      ctx.shadowBlur  = 22;
      ctx.shadowColor = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.roundRect(qx - 9, qy - 9, qrSz + 18, qrSz + 18, 16);
      ctx.fill();
      ctx.strokeStyle = theme.accentColor + '28';
      ctx.lineWidth   = 1;
      ctx.stroke();

      ctx.drawImage(qrCodeImage, qx, qy, qrSz, qrSz);

      // "SCAN TO BUY" pill button (theme-colored)
      const btnW  = isPortrait ? 185 : 155;
      const btnH  = isPortrait ? 44 : 36;
      const btnX  = qx + (qrSz - btnW) / 2;
      const btnY  = qy + qrSz + (isPortrait ? 12 : 8);
      const bsGrd = ctx.createLinearGradient(btnX, 0, btnX + btnW, 0);
      bsGrd.addColorStop(0, theme.accentColor);
      bsGrd.addColorStop(1, theme.ctaGradient[2]);
      ctx.fillStyle   = bsGrd;
      ctx.shadowBlur  = 15;
      ctx.shadowColor = theme.accentColor + '50';
      ctx.beginPath();
      ctx.roundRect(btnX, btnY, btnW, btnH, btnH / 2);
      ctx.fill();
      ctx.fillStyle    = 'white';
      ctx.font         = `900 ${isPortrait ? '19px' : '16px'} Inter, Segoe UI, sans-serif`;
      ctx.textAlign    = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowBlur   = 0;
      ctx.letterSpacing = '1px';
      ctx.fillText('SCAN TO BUY', btnX + btnW / 2, btnY + btnH / 2 + 1);
      ctx.restore();
    }

    ctx.restore();
  }

  // 5. Social Overlay - Modern YouTube style
  if (showSocialOverlay) {
    const startShow = slideshowDuration * 0.45;
    const endShow = slideshowDuration * 0.75;
    
    if (elapsed >= startShow && elapsed <= endShow) {
      ctx.save();
      const animTime = 0.6;
      const alpha = elapsed < startShow + animTime ? (elapsed - startShow) / animTime :
                   elapsed > endShow - animTime ? (endShow - elapsed) / animTime : 1;
      
      const easedAlpha = alpha < 1 ? 1 - Math.pow(1 - alpha, 3) : 1;
      ctx.globalAlpha = easedAlpha;
      
      const bannerW = 480;
      const bannerH = 90;
      const bannerX = (canvas.width - bannerW) / 2;
      const bannerY = canvas.height - (isPortrait ? 220 : 180);
      
      // Shadow layer
      ctx.shadowBlur = 50;
      ctx.shadowColor = 'rgba(0,0,0,0.3)';
      ctx.fillStyle = 'rgba(255, 255, 255, 1)';
      ctx.beginPath();
      ctx.roundRect(bannerX, bannerY, bannerW, bannerH, 45);
      ctx.fill();
      
      // Channel Avatart Circle (Placeholder)
      ctx.fillStyle = theme.accentColor;
      ctx.beginPath();
      ctx.arc(bannerX + 45, bannerY + 45, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'white';
      ctx.font = 'bold 30px Inter';
      ctx.textAlign = 'center';
      ctx.fillText(channelName ? channelName[0].toUpperCase() : 'P', bannerX + 45, bannerY + 56);
      
      // Subscribe Button
      const btnW = 180;
      const btnH = 54;
      const btnX = bannerX + bannerW - btnW - 18;
      const btnY = bannerY + (bannerH - btnH) / 2;
      
      ctx.fillStyle = '#ff0000';
      ctx.beginPath();
      ctx.roundRect(btnX, btnY, btnW, btnH, 27);
      ctx.fill();
      
      ctx.fillStyle = 'white';
      ctx.font = '900 20px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SUBSCRIBE', btnX + btnW/2, btnY + 34);
      
      // Channel Name
      ctx.fillStyle = '#0f172a';
      ctx.font = '900 24px Inter, sans-serif';
      ctx.textAlign = 'left';
      const displayName = channelName ? `@${channelName}` : 'Join the Channel';
      ctx.fillText(displayName.toUpperCase(), bannerX + 90, bannerY + 55);
      
      ctx.restore();
    }
  }

  // 6. Global Cinematic Effects
  // Subtle Ambient Light Leak / Wash
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const washX = Math.sin(elapsed * 0.2) * 200;
  const washGrad = ctx.createRadialGradient(
    canvas.width * 0.8 + washX, 0, 0,
    canvas.width * 0.8 + washX, 0, canvas.width * 0.4
  );
  // Use theme accent for the ambient light wash
  washGrad.addColorStop(0, theme.accentColor + '14'); // 8% opacity
  washGrad.addColorStop(1, 'transparent');
  ctx.fillStyle = washGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();

  // Persistent Cinematic Vignette
  ctx.save();
  const vignette = ctx.createRadialGradient(
    canvas.width / 2, canvas.height / 2, canvas.width * 0.45,
    canvas.width / 2, canvas.height / 2, canvas.width * 0.85
  );
  vignette.addColorStop(0, 'transparent');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.4)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();

  // 7. Dynamic Neon Bottom Progress Bar
  if (slideshowDuration > 0) {
    const barH = isPortrait ? 8 : 6;
    const barY = canvas.height - barH;
    const progressRatio = Math.min(1, Math.max(0, elapsed / slideshowDuration));

    // Dim background track
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(0, barY, canvas.width, barH);

    // Glowing active bar
    if (progressRatio > 0) {
      ctx.save();
      const barGrad = ctx.createLinearGradient(0, 0, canvas.width, 0);
      barGrad.addColorStop(0, '#6366f1');   // Indigo
      barGrad.addColorStop(0.5, '#8b5cf6'); // Violet
      barGrad.addColorStop(1, '#ec4899');   // Pink
      ctx.shadowColor = '#818cf8';
      ctx.shadowBlur = 10;
      ctx.fillStyle = barGrad;
      ctx.fillRect(0, barY, canvas.width * progressRatio, barH);
      ctx.restore();
    }
  }

  ctx.restore();
};

export const createWavUrl = (base64Audio: string) => {
  const binaryString = atob(base64Audio);
  const pcmData = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    pcmData[i] = binaryString.charCodeAt(i);
  }

  // Check if it already has a RIFF header (starts with 'RIFF')
  if (binaryString.startsWith('RIFF')) {
    const blob = new Blob([pcmData], { type: 'audio/wav' });
    return URL.createObjectURL(blob);
  } else if (binaryString.startsWith('ID3') || binaryString.startsWith('\xFF\xFB') || binaryString.startsWith('\xFF\xF3') || binaryString.startsWith('\xFF\xF2')) {
    const blob = new Blob([pcmData], { type: 'audio/mpeg' });
    return URL.createObjectURL(blob);
  } else if (binaryString.startsWith('OggS')) {
    const blob = new Blob([pcmData], { type: 'audio/ogg' });
    return URL.createObjectURL(blob);
  }

  const createWavHeader = (dataLength: number, sampleRate: number, numChannels: number, bitsPerSample: number) => {
    const buffer = new ArrayBuffer(44);
    const view = new DataView(buffer);
    const writeString = (offset: number, string: string) => {
      for (let i = 0; i < string.length; i++) {
        view.setUint8(offset + i, string.charCodeAt(i));
      }
    };
    writeString(0, 'RIFF');
    view.setUint32(4, 36 + dataLength, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
    view.setUint16(32, numChannels * (bitsPerSample / 8), true);
    view.setUint16(34, bitsPerSample, true);
    writeString(36, 'data');
    view.setUint32(40, dataLength, true);
    return new Uint8Array(buffer);
  };

  const wavHeader = createWavHeader(pcmData.length, 24000, 1, 16);
  const wavBytes = new Uint8Array(wavHeader.length + pcmData.length);
  wavBytes.set(wavHeader, 0);
  wavBytes.set(pcmData, wavHeader.length);

  const blob = new Blob([wavBytes], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
};

let sharedAudioCtx: AudioContext | null = null;
export const getAudioContext = () => {
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
  }
  return sharedAudioCtx;
};

/**
 * Call this after each render completes to close the AudioContext and free all
 * decoded AudioBuffers from memory. A fresh context is created on the next
 * getAudioContext() call so the next render always starts clean.
 */
export const resetAudioContext = async () => {
  // We no longer close the singleton to prevent "max limit" issues.
  // Instead, we just suspend it to clear hardware state between runs.
  // The disconnect() and nulling in renderVideoBlob handles the actual memory.
  if (sharedAudioCtx && sharedAudioCtx.state === 'running') {
    try {
      await sharedAudioCtx.suspend();
    } catch (e) {}
  }
};

export const clearOldOpfsFiles = async () => {
  try {
    if ('storage' in navigator && 'getDirectory' in (navigator as any).storage) {
      const root = await (navigator as any).storage.getDirectory() as FileSystemDirectoryHandle;
      // @ts-ignore
      for await (const [name, handle] of root.entries()) {
        if (name.startsWith('_video_render_')) {
          await root.removeEntry(name);
        }
      }
    }
  } catch(e) {
    console.warn("Could not clear old OPFS files");
  }
};

export const decodeAudioDataSafe = (audioCtx: AudioContext, audioData: ArrayBuffer): Promise<AudioBuffer> => {
  return new Promise((resolve, reject) => {
    // 500 error JSONs returned as audio/mpeg are usually very small (< 1kb)
    // whereas even a 1s 48kbps mono MP3 is ~6kb.
    if (audioData.byteLength < 200) {
      const decoder = new TextDecoder();
      const text = decoder.decode(audioData);
      if (text.includes('"error"')) {
        try {
          const errJson = JSON.parse(text);
          return reject(new Error(errJson.error || "Server returned a TTS error"));
        } catch(e) {}
      }
      return reject(new Error(`Audio data too small to decode (${audioData.byteLength} bytes). The server might have returned an error.`));
    }

    const promise = audioCtx.decodeAudioData(
      audioData,
      (decoded) => resolve(decoded),
      (err) => {
        console.error("decodeAudioData internal error:", err);
        reject(new Error(`Unable to decode audio data (${audioData.byteLength} bytes). The format might be unsupported or corrupted.`));
      }
    );
    if (promise) {
      promise.catch((err) => {
        console.error("decodeAudioData promise error:", err);
        reject(new Error(`Unable to decode audio data (${audioData.byteLength} bytes): ${err.message || 'Unknown error'}`));
      });
    }
  });
};

export const trimSilence = (audioCtx: AudioContext, buffer: AudioBuffer): AudioBuffer => {
  const channelData = buffer.getChannelData(0);
  let startOffset = 0;
  for (let i = 0; i < channelData.length; i++) {
    if (Math.abs(channelData[i]) > 0.05) { // Threshold increased from 0.01 to 0.05 to skip breath noise / MP3 header noise
      startOffset = Math.max(0, i - Math.floor(buffer.sampleRate * 0.05)); // keep 50ms of padding
      break;
    }
  }
  if (startOffset === 0) return buffer;
  const newLength = buffer.length - startOffset;
  const newBuffer = audioCtx.createBuffer(buffer.numberOfChannels, newLength, buffer.sampleRate);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    newBuffer.getChannelData(c).set(buffer.getChannelData(c).subarray(startOffset));
  }
  return newBuffer;
};

/**
 * Upmix a mono AudioBuffer to stereo by duplicating the single channel.
 * If the buffer already has 2+ channels it is returned unchanged.
 * This ensures the MediaRecorder always encodes proper stereo audio.
 */
export const ensureStereoBuffer = (audioCtx: AudioContext, buffer: AudioBuffer): AudioBuffer => {
  if (buffer.numberOfChannels >= 2) return buffer;
  const stereo = audioCtx.createBuffer(2, buffer.length, buffer.sampleRate);
  const src = buffer.getChannelData(0);
  stereo.getChannelData(0).set(src);
  stereo.getChannelData(1).set(src);
  return stereo;
};

/**
 * Connect `sourceNode` to `dest` through an explicit stereo splitter→merger chain.
 * This forces browsers (Chrome, Firefox, Edge) to route both L and R channels
 * into the MediaStreamAudioDestinationNode instead of silently collapsing to mono.
 *
 * @param sourceNode   - The audio node whose output should be routed stereo.
 * @param merger       - A shared ChannelMergerNode(2) already connected to `dest`.
 * @param audioCtx     - The active AudioContext.
 * @param leftInput    - Which merger input index to use for the left channel (default 0).
 * @param rightInput   - Which merger input index to use for the right channel (default 1).
 */
const connectStereo = (
  sourceNode: AudioNode,
  merger: ChannelMergerNode,
  audioCtx: AudioContext,
  leftInput: number = 0,
  rightInput: number = 1
): void => {
  const splitter = audioCtx.createChannelSplitter(2);
  sourceNode.connect(splitter);
  splitter.connect(merger, 0, leftInput);  // Left channel  → merger input 0
  splitter.connect(merger, 1, rightInput); // Right channel → merger input 1
};

class RenderSemaphore {
  private queue: Array<() => void> = [];
  private activeCount = 0;
  private maxConcurrent = 1;

  setMaxConcurrent(n: number) {
    this.maxConcurrent = n;
    // If we increased the limit, immediately drain as many as we can from the queue
    while (this.queue.length > 0 && this.activeCount < this.maxConcurrent) {
      this.activeCount++;
      const next = this.queue.shift();
      if (next) next();
    }
  }

  async acquire(): Promise<() => void> {
    if (this.activeCount < this.maxConcurrent) {
      this.activeCount++;
      return () => this.release();
    }
    return new Promise<() => void>((resolve) => {
      this.queue.push(() => {
        resolve(() => this.release());
      });
    });
  }

  private release() {
    if (this.queue.length > 0) {
      const next = this.queue.shift();
      if (next) next();
      // activeCount remains same: one finishes, one starts
    } else {
      this.activeCount = Math.max(0, this.activeCount - 1);
    }
  }
}

export const renderMutex = new RenderSemaphore();
export const setGlobalConcurrency = (n: number) => renderMutex.setMaxConcurrent(n);

export const renderVideoBlob = async (
  allImages: any[], 
  audioUrl: string, 
  introVideo: File | null, 
  outroVideo: File | null,
  bgMusic: File | null,
  onProgress: (progress: number, phase: string) => void,
  videoFormat: 'landscape' | 'portrait' = 'landscape',
  directStream?: FileSystemWritableFileStream | null,
  productFeatures: string[] = [],
  showSocialOverlay: boolean = true,
  channelName: string = '',
  showQRCode: boolean = false,
  affiliateLink: string = '',
  bgVideoUrls?: string[],
  videoThemeIndex: number = 0,
  ctaVariant: CTAVariant = { main: 'GET THE LINK', sub: 'Check description below' },
  overlayLayout: OverlayLayout = 'classic'
): Promise<Blob | null> => {
  const releaseLock = await renderMutex.acquire();
  
  // Hoist variables for finally block scope
  let slideshowWorker: Worker | null = null;
  let slideshowWorkerUrl: string | null = null;
  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let bgAudioEl: HTMLAudioElement | null = null;
  let bgMediaSource: MediaElementAudioSourceNode | null = null;
  let bgMusicUrl: string | null = null;
  let mainSourceNode: AudioBufferSourceNode | null = null;
  let bgGainNode: GainNode | null = null;
  let dest: MediaStreamAudioDestinationNode | null = null;
  let audioBuffer: AudioBuffer | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let bgCanvas1: HTMLCanvasElement | null = null;
  let bgCanvas2: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let loadedImages: HTMLImageElement[] = [];
  let qrDataUrl: string = '';
  let bgVideoElement: HTMLVideoElement | null = null;

  try {
    // 0. Pre-generate QR Code if needed
    if (showQRCode && affiliateLink) {
      qrDataUrl = await generateQRCode(affiliateLink);
    }
    
    // 0.1 Load background video if provided
    let bgVideoSwaps = 0;
    if (bgVideoUrls && bgVideoUrls.length > 0) {
      bgVideoElement = document.createElement('video');
      bgVideoElement.crossOrigin = 'anonymous';
      bgVideoElement.src = bgVideoUrls[0];
      bgVideoElement.loop = true;
      bgVideoElement.muted = true;
      bgVideoElement.playsInline = true;
      
      // Off-screen rendering: Browsers need the element in the DOM to decode efficiently
      bgVideoElement.style.position = 'fixed';
      bgVideoElement.style.top = '0';
      bgVideoElement.style.left = '0';
      bgVideoElement.style.width = '10px';
      bgVideoElement.style.height = '10px';
      bgVideoElement.style.opacity = '0.05'; // Prevent aggressive throttling by setting > 0.01 opacity
      bgVideoElement.style.pointerEvents = 'none';
      bgVideoElement.style.zIndex = '-9999';
      document.body.appendChild(bgVideoElement);

      await new Promise((resolve) => {
        bgVideoElement!.onloadedmetadata = () => resolve(true);
        bgVideoElement!.onerror = () => resolve(false);
      });
      // Delay play() until slideshow actually starts to save CPU during intro
    }

    const isPortrait = videoFormat === 'portrait';
    canvas = document.createElement('canvas');
    canvas.width = isPortrait ? 1080 : 1920;
    canvas.height = isPortrait ? 1920 : 1080;
    ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error("Failed to get canvas context");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const getVideoDuration = (file: File): Promise<number> => {
      return new Promise((resolve) => {
        const video = document.createElement('video');
        video.onloadedmetadata = () => {
          resolve(video.duration);
          URL.revokeObjectURL(video.src);
        };
        video.onerror = () => {
          resolve(0);
          URL.revokeObjectURL(video.src);
        };
        video.src = URL.createObjectURL(file);
      });
    };

    let introDuration = 0;
    let outroDuration = 0;
    if (introVideo) {
      introDuration = await getVideoDuration(introVideo);
    } else {
      introDuration = 0; // AUTO-INTRO DURATION removed
    }
    if (outroVideo) outroDuration = await getVideoDuration(outroVideo);

    // Preload the QR code image for synchronous rendering
    let preloadedQrImage: HTMLImageElement | null = null;
    if (qrDataUrl) {
      preloadedQrImage = await new Promise<HTMLImageElement>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(img); // Handle error silently
        img.src = qrDataUrl;
      });
    }

  loadedImages = (await Promise.all(allImages.map(img => {
    return new Promise<HTMLImageElement | null>((resolve) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => {
        if (image.width === 0 || image.height === 0) {
          console.warn("Image has 0 dimensions, skipping:", img.src);
          resolve(null);
        } else {
          resolve(image);
        }
      };
      image.onerror = (e) => {
        console.error("Failed to load image:", img.src, e);
        resolve(null);
      };
      if (img.src.startsWith('data:')) {
        image.src = img.src;
      } else {
        image.src = `/api/proxy-image?url=${encodeURIComponent(img.src)}`;
      }
      
      // Use image.decode() to ensure the browser has already decoded the bitmap
      // and pushed it to the GPU/Cache before we ever try to draw it.
      image.decode()
        .then(() => {
          if (image.width > 0 && image.height > 0) {
            resolve(image);
          } else {
            console.warn("Decoded image has 0 dimensions:", img.src);
            resolve(null);
          }
        })
        .catch(() => {
          // Fallback if decode() fails on older browsers or weird images
          if (image.complete && image.width > 0) resolve(image);
          else image.onload = () => {
            if (image.width > 0) resolve(image);
            else resolve(null);
          };
        });
    });
  }))).filter((img): img is HTMLImageElement => img !== null);

  if (loadedImages.length === 0) {
    throw new Error("Failed to load any images for export");
  }

  // Two reusable canvases for blurred backgrounds (to avoid OOM from applying filter every frame)
  bgCanvas1 = document.createElement('canvas');
  bgCanvas1.width = canvas.width;
  bgCanvas1.height = canvas.height;
  const bgCtx1 = bgCanvas1.getContext('2d', { alpha: false });
  
  bgCanvas2 = document.createElement('canvas');
  bgCanvas2.width = canvas.width;
  bgCanvas2.height = canvas.height;
  const bgCtx2 = bgCanvas2.getContext('2d', { alpha: false });

  let cachedBgImg1: HTMLImageElement | null = null;
  let cachedBgImg2: HTMLImageElement | null = null;

  const updateCachedBg = (bgCtx: CanvasRenderingContext2D, img: HTMLImageElement) => {
    if (!bgCtx) return;
    bgCtx.fillStyle = '#18181b';
    bgCtx.fillRect(0, 0, canvas.width, canvas.height);
    bgCtx.filter = 'blur(25px) brightness(0.3)';
    const bgScale = Math.max(canvas.width / img.width, canvas.height / img.height);
    const bgW = img.width * bgScale;
    const bgH = img.height * bgScale;
    bgCtx.drawImage(img, (canvas.width - bgW) / 2, (canvas.height - bgH) / 2, bgW, bgH);
    bgCtx.filter = 'none';
  };

    const audioCtx = getAudioContext();
    if (audioCtx.state === 'suspended') {
      try {
        await audioCtx.resume();
      } catch (e) {
        console.warn("Could not resume AudioContext", e);
      }
    }
    dest = audioCtx.createMediaStreamDestination();
    // Force stereo on the destination node itself
    dest.channelCount = 2;
    dest.channelCountMode = 'explicit';
    dest.channelInterpretation = 'speakers';

    // Create a shared stereo ChannelMerger that sits between all audio sources and
    // the destination. Connecting sources through splitter→merger forces the browser
    // to write explicit L/R channel data rather than collapsing to mono.
    const stereoMerger = audioCtx.createChannelMerger(2);
    stereoMerger.channelCountMode = 'explicit';
    stereoMerger.channelInterpretation = 'speakers';
    stereoMerger.connect(dest);

    stream = canvas.captureStream(30);
    stream.addTrack(dest.stream.getAudioTracks()[0]);

  let mimeType = '';
  if (MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')) mimeType = 'video/webm;codecs=vp9,opus';
  else if (MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')) mimeType = 'video/webm;codecs=vp8,opus';
  else if (MediaRecorder.isTypeSupported('video/webm')) mimeType = 'video/webm';
  else if (MediaRecorder.isTypeSupported('video/mp4;codecs=avc1,mp4a.40.2')) mimeType = 'video/mp4;codecs=avc1,mp4a.40.2';
  else if (MediaRecorder.isTypeSupported('video/mp4')) mimeType = 'video/mp4';

  // 8 Mbps — matches YouTube's recommended upload bitrate for 1080p30.
  // Higher than the old 5 Mbps, giving sharper product image frames with less compression.
  const BIT_RATE = 8_000_000;
  // 192 kbps stereo Opus — ensures the encoder doesn't silently downmix to mono at lower bitrates
  const AUDIO_BIT_RATE = 192_000;
  const options = mimeType
    ? { mimeType, videoBitsPerSecond: BIT_RATE, audioBitsPerSecond: AUDIO_BIT_RATE }
    : { videoBitsPerSecond: BIT_RATE, audioBitsPerSecond: AUDIO_BIT_RATE };
  recorder = new MediaRecorder(stream, options);
  
  const extension = mimeType.includes('mp4') ? 'video/mp4' : 'video/webm';

  // --- Memory-safe recording ---
  // If the File System Access API is available, stream recorded chunks directly
  // to a temporary file on disk so we never accumulate hundreds of MB in RAM.
  // We write to a unique name in the Origin Private File System (OPFS) which
  // doesn't require a user prompt and is automatically cleaned up by the browser.
  let opfsFile: FileSystemFileHandle | null = null;
  let opfsWritable: FileSystemWritableFileStream | null = null;
  const chunks: Blob[] = []; // fallback when OPFS is unavailable

  try {
    if ('storage' in navigator && 'getDirectory' in (navigator as any).storage) {
      const root = await (navigator as any).storage.getDirectory() as FileSystemDirectoryHandle;
      opfsFile = await root.getFileHandle(`_video_render_${Date.now()}.${extension.split('/')[1]}`, { create: true });
      opfsWritable = await opfsFile.createWritable();
    }
  } catch (e) {
    console.warn('OPFS not available, accumulating chunks in RAM', e);
    opfsFile = null;
    opfsWritable = null;
  }

  let isWriting = false;
  const writeQueue: Blob[] = [];

  const processWriteQueue = async () => {
    if (isWriting) return;
    isWriting = true;
    try {
      while (writeQueue.length > 0) {
        const data = writeQueue.shift();
        if (!data) continue;
        try {
          if (directStream) {
            await directStream.write(data);
          } else if (opfsWritable) {
            await opfsWritable.write(data);
          } else {
            chunks.push(data);
          }
        } catch (err) {
          console.error('Video chunk write error', err);
        }
      }
    } finally {
      isWriting = false;
    }
  };

  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) {
      writeQueue.push(e.data);
      processWriteQueue();
    }
  };

  const recordingPromise = new Promise<Blob | null>((resolve, reject) => {
    // Safety timeout to prevent infinite UI hang at 100%
    const globalTimeout = setTimeout(() => {
       console.error("Recording promise timed out!");
       resolve(null);
    }, 600000); // 10 minute absolute max

    recorder.onstop = async () => {
      onProgress(100, 'finalizing');
      // Drain the write queue before resolving with a safety timeout (10s)
      const stopLimit = Date.now() + 10000;
      while ((isWriting || writeQueue.length > 0) && Date.now() < stopLimit) {
        await new Promise(r => setTimeout(r, 100));
      }
      clearTimeout(globalTimeout);

      try {
        if (directStream) {
          resolve(null);
        } else if (opfsWritable && opfsFile) {
          try {
            await opfsWritable.close();
          } catch(e) {
            console.error("Closing OPFS failed", e);
          }
          const file = await opfsFile.getFile();
          resolve(file);
        } else {
          resolve(new Blob(chunks, { type: extension }));
        }
      } catch (err) {
        console.error('Final blob generation failed', err);
        reject(err);
      }
    };
    recorder.onerror = (e) => reject(e);
  });

  // --- Pre-fetch and decode main audio ---
  // Moved to the pre-decoding phase below for consistency

  // Hoist audio nodes so they can be aggressively disconnected in the finally block
  // NOTE: these variables are already declared at the top of renderVideoBlob for the finally block.

  if (bgMusic) {
    try {
      bgMusicUrl = URL.createObjectURL(bgMusic);
      bgAudioEl = new Audio(bgMusicUrl);
      bgAudioEl.loop = true;
      bgMediaSource = audioCtx.createMediaElementSource(bgAudioEl);
    } catch (e) {
      console.error("Failed to set up background music", e);
    }
  }

  // Draw the first image (or black frame) synchronously onto the canvas BEFORE
  // starting the recorder, so the encoder never sees a blank frame at the start.
  // --- PRE-DECODING PHASE ---
  // Decode all audio upfront to avoid blocking the main thread during recording.
  // This is the single biggest fix for "FPS drops at beginning".
  onProgress(0, 'pre-processing');
  
  const decodeFileAudio = async (file: File | null) => {
    if (!file) return null;
    try {
      const buffer = await file.arrayBuffer();
      return await decodeAudioDataSafe(audioCtx, buffer);
    } catch (e) {
      console.warn("Failed to pre-decode audio for file", file.name, e);
      return null;
    }
  };

  const [mainAudioBuffer, introAudioBuffer, outroAudioBuffer] = await Promise.all([
    fetch(audioUrl).then(r => r.arrayBuffer()).then(b => decodeAudioDataSafe(audioCtx, b)).then(b => trimSilence(audioCtx, b)).then(b => ensureStereoBuffer(audioCtx, b)),
    decodeFileAudio(introVideo).then(b => b ? ensureStereoBuffer(audioCtx, b) : null),
    decodeFileAudio(outroVideo).then(b => b ? ensureStereoBuffer(audioCtx, b) : null)
  ]);

  audioBuffer = mainAudioBuffer;

  // High-Quality Warmup: Draw the first frame several times before the first timer tick.
  // This guarantees the first encoded chunk has a solid keyframe and prevents the
  // common "first 0.5s freeze" in browser MediaRecorder implementations.
  if (!introVideo && loadedImages.length > 0) {
    const firstImg = loadedImages[0];
    if (cachedBgImg1 !== firstImg) {
      updateCachedBg(bgCtx1!, firstImg);
      cachedBgImg1 = firstImg;
    }
    for (let i = 0; i < 5; i++) {
      ctx.drawImage(bgCanvas1, 0, 0);
      const s = Math.min(canvas.width / firstImg.width, canvas.height / firstImg.height);
      ctx.drawImage(firstImg, (canvas.width - firstImg.width * s) / 2, (canvas.height - firstImg.height * s) / 2, firstImg.width * s, firstImg.height * s);
      drawRichOverlay(ctx!, canvas!, 0, 4, videoFormat, productFeatures, preloadedQrImage, showSocialOverlay, audioBuffer?.duration || 0, channelName, VIDEO_THEMES[videoThemeIndex % VIDEO_THEMES.length], ctaVariant, overlayLayout);
    }
  } else {
    // If we have an intro video, warm up with a black frame to prevent slideshow flash
    ctx.fillStyle = '#18181b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < 5; i++) {
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  }

  // timeslice so ondataavailable fires every 1000ms, not only at stop() to reduce I/O overhead
  recorder.start(1000);

  // Give the encoder ~300 ms to stabilize before audio/animation start.
  await new Promise(r => setTimeout(r, 300));

  const playVideo = async (file: File, preDecodedAudio?: AudioBuffer | null) => {
    return new Promise<void>((resolve) => {
      const video = document.createElement('video');
      video.playsInline = true;
      video.muted = true;
      
      video.style.position = 'fixed';
      video.style.top = '0';
      video.style.left = '0';
      video.style.width = '200px';
      video.style.height = '200px';
      video.style.opacity = '0.05'; // Prevent aggressive throttling in Chrome for hidden background videos
      video.style.zIndex = '-9999';
      video.style.pointerEvents = 'none';
      document.body.appendChild(video);

      let sourceNode: AudioBufferSourceNode | MediaElementAudioSourceNode | null = null;
      let sourceStarted = false;
      let isDone = false; // Prevents double-resolve
      
      // Use pre-decoded audio if available, otherwise NO audio
      if (preDecodedAudio) {
        sourceNode = audioCtx.createBufferSource();
        (sourceNode as AudioBufferSourceNode).buffer = preDecodedAudio;
        // Route through splitter→merger to guarantee stereo into the dest node
        connectStereo(sourceNode, stereoMerger, audioCtx);
        video.muted = true; // Video audio is handled by the pre-decoded buffer
      } else {
        // DO NOT fallback to MediaElementSource. It causes the video to permanently stall 
        // in Chromium when connected to a MediaStreamDestination without speakers.
        // If pre-decoding failed, assume the intro/outro video has no audio track.
        console.warn("Pre-decoded audio is null. Playing video without audio track, avoiding Web Audio stalling.");
        video.muted = true;
      }

      // Small secondary canvas for high-performance "fast blur"
      const blurCanvas = document.createElement('canvas');
      blurCanvas.width = 128;
      blurCanvas.height = Math.round(128 * (canvas!.height / canvas!.width));
      const blurCtx = blurCanvas.getContext('2d', { alpha: false });

      let cleanupWorker: (() => void) | null = null;
      const cleanup = () => {
        if (cleanupWorker) cleanupWorker();
        video.onended = null;
        video.onerror = null;
        video.oncanplay = null;
        if (sourceNode && sourceStarted) {
          try { 
            if (sourceNode instanceof AudioBufferSourceNode) {
              sourceNode.stop(); 
            }
          } catch(e){}
        }
        URL.revokeObjectURL(video.src);
        video.remove();
        blurCanvas.width = 0; blurCanvas.height = 0;
      };

      const finishOnce = () => {
        if (isDone) return;
        isDone = true;
        cleanup();
        resolve();
      };
      
      video.onerror = (e) => {
        console.error("Intro/outro video error:", e);
        finishOnce();
      };

      const draw = () => {
        if (isDone) return;
        
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          // --- FAST BLUR BACKGROUND ---
          if (blurCtx) {
            blurCtx.drawImage(video, 0, 0, blurCanvas.width, blurCanvas.height);
            ctx.save();
            ctx.globalAlpha = 1;
            ctx.drawImage(blurCanvas, 0, 0, canvas.width, canvas.height);
            
            ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.restore();
          } else {
            ctx.fillStyle = '#18181b';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
          }

          const scale = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
          const w = video.videoWidth * scale;
          const h = video.videoHeight * scale;
          const x = (canvas.width - w) / 2;
          const y = (canvas.height - h) / 2;
          
          ctx.drawImage(video, x, y, w, h);
          drawFilmGrain(ctx!, canvas!, video.currentTime);
        }
      };
      
      video.addEventListener('play', () => {
        if (!sourceStarted && sourceNode) {
          if (sourceNode instanceof AudioBufferSourceNode) {
            // Start the audio buffer — let it play for its full duration
            sourceNode.start(0);
            
            // Explicitly resolve when the audio finishes playing
            sourceNode.onended = () => {
              if (video.ended) {
                 finishOnce();
              }
            };
          }
          sourceStarted = true;
        }

        // Determine the effective playback duration:
        // Use the LONGER of video duration and pre-decoded audio duration
        // so the intro audio is never cut short.
        const videoDuration = video.duration > 0 ? video.duration : 10;
        const audioDuration = preDecodedAudio ? preDecodedAudio.duration : 0;
        const effectiveDuration = Math.max(videoDuration, audioDuration);
        
        // When the video ends but audio is still playing, keep drawing the last frame
        video.onended = () => {
          if (preDecodedAudio && audioDuration > videoDuration) {
            // Video finished but audio still playing — keep drawing last frame
            // The failsafe timeout below will resolve when audio finishes
            console.log(`Intro video ended, but audio has ${(audioDuration - videoDuration).toFixed(1)}s remaining. Continuing...`);
          } else {
            finishOnce();
          }
        };

        // Failsafe timeout based on the effective (longer) duration
        const maxDurationMs = effectiveDuration * 1000 + 3000;
        setTimeout(() => {
          if (!isDone) {
            console.warn("Forcing intro/outro video end due to timeout:", file.name);
            finishOnce();
          }
        }, maxDurationMs);

        const workerBlob = new Blob([
          `let interval;
           self.onmessage = function(e) {
             if (e.data === 'start') {
               interval = setInterval(() => self.postMessage('tick'), 1000 / 30);
             } else if (e.data === 'stop') {
               clearInterval(interval);
               self.close();
             }
           };`
        ], { type: 'application/javascript' });
        const workerUrl = URL.createObjectURL(workerBlob);
        const ticker = new Worker(workerUrl);
        
        cleanupWorker = () => {
          ticker.postMessage('stop');
          ticker.terminate();
          URL.revokeObjectURL(workerUrl);
        };
        
        ticker.onmessage = () => draw();
        ticker.postMessage('start');
      });

      video.src = URL.createObjectURL(file);
      const attemptPlay = () => {
        video.play().catch(err => {
          console.error("Video play failed completely:", err);
          finishOnce();
        });
      };

      if (video.readyState >= 3) {
        attemptPlay();
      } else {
        video.oncanplay = attemptPlay;
      }
      video.load();
    });
  };



  // Slideshow worker references — already declared at the top of renderVideoBlob for the finally block.

  if (introVideo) {
    onProgress(0, 'intro');
    await playVideo(introVideo, introAudioBuffer);
    // Immediately draw first frame so canvas is never blank between phases
    if (loadedImages.length > 0) {
      const img = loadedImages[0];
      const scale = Math.min(canvas.width / img.width, canvas.height / img.height);
      ctx.fillStyle = '#18181b';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (cachedBgImg1 !== img) {
        updateCachedBg(bgCtx1!, img);
        cachedBgImg1 = img;
      }
      ctx.globalAlpha = 1;
      ctx.drawImage(bgCanvas1, 0, 0);
      ctx.drawImage(img, (canvas.width - img.width * scale) / 2, (canvas.height - img.height * scale) / 2, img.width * scale, img.height * scale);
      drawRichOverlay(ctx!, canvas!, 0, 4, videoFormat, productFeatures, preloadedQrImage, showSocialOverlay, audioBuffer?.duration || 0, channelName, VIDEO_THEMES[videoThemeIndex % VIDEO_THEMES.length], ctaVariant, overlayLayout);
    }
  } else {
    // AUTO INTRO PHASE REMOVED
    onProgress(0, 'intro');
  }

  onProgress(0, 'slideshow');
  
  if (bgVideoElement) {
    try { 
      await bgVideoElement.play(); 
    } catch(e) {
      console.warn("Auto-play failed for background video", e);
    }
  }

  const slideshowPromise = new Promise<void>((resolve, reject) => {
    try {
      mainSourceNode = audioCtx.createBufferSource();
      mainSourceNode.buffer = audioBuffer;
      // Route through splitter→merger to guarantee stereo into the dest node
      connectStereo(mainSourceNode, stereoMerger, audioCtx);
      const audioStartTime = audioCtx.currentTime;

      let playbackRate = 1.0;
      let duration = audioBuffer!.duration;

      if (videoFormat === 'portrait') {
        const MAX_TOTAL_TIME = 59.5;
        const availableSlideshowTime = MAX_TOTAL_TIME - (introDuration + outroDuration);
        const safeTime = Math.max(5.0, availableSlideshowTime);
        if (duration > safeTime) {
          playbackRate = duration / safeTime;
          duration = safeTime;
        }
      }

      mainSourceNode.playbackRate.value = playbackRate; // Played at natural frequency - resolved 'underwater' sound
      mainSourceNode.start(audioStartTime);

      if (bgAudioEl && bgMediaSource) {
        try {
          bgGainNode = audioCtx.createGain();
          // Adjust background music volume: lower it if there's a voiceover, otherwise keep it at 25%
          bgGainNode.gain.value = 0.25; 
          bgMediaSource.connect(bgGainNode);
          // Route through splitter→merger to guarantee stereo into the dest node
          connectStereo(bgGainNode, stereoMerger, audioCtx);
          bgAudioEl.play().catch(e => console.error("bg audio play error", e));
        } catch (e) {
          console.error("Failed to start background music", e);
        }
      }

      const timePerImage = 4;
      const fadeDuration = 0.5;
      const startTime = audioStartTime;
      const systemStartTime = performance.now() / 1000;
      let done = false;
      let lastProgressUpdate = -1;

      const easeInOutSine = (x: number) => -(Math.cos(Math.PI * x) - 1) / 2;

      const drawFrame = () => {
        if (done) return;
        ctx!.globalAlpha = 1;
        ctx!.shadowBlur = 0;
        ctx!.shadowColor = 'transparent';
        ctx!.filter = 'none';

        let elapsed = audioCtx.currentTime - startTime;
        if (audioCtx.state === 'suspended' || elapsed <= 0) {
           elapsed = ((performance.now() / 1000) - systemStartTime) * playbackRate;
        }
        const progress = Math.min(100, Math.round((elapsed / duration) * 100));
        
        if (progress !== lastProgressUpdate) {
          lastProgressUpdate = progress;
          onProgress(progress, 'slideshow');
        }

        if (elapsed >= duration) {
          done = true;
          try { mainSourceNode?.stop(); } catch(e) {}
          if (bgAudioEl) bgAudioEl.pause();
          resolve();
          return;
        }

        // --- DRAW BACKGROUND ---
        if (bgVideoElement) {
           // Direct B-Roll rendering
           ctx!.drawImage(bgVideoElement, 0, 0, canvas!.width, canvas!.height);
           
           if (bgVideoUrls && bgVideoUrls.length > 0) {
             const timePerClip = duration / bgVideoUrls.length;
             const expectedIndex = Math.min(Math.floor(elapsed / timePerClip), bgVideoUrls.length - 1);
             if (expectedIndex !== bgVideoSwaps) {
                 bgVideoSwaps = expectedIndex;
                 bgVideoElement.src = bgVideoUrls[expectedIndex];
                 bgVideoElement.load();
                 bgVideoElement.play().catch(() => {});
             }
           }
        } else {
           // Blurred background cross-fade
           if (loadedImages.length > 0) {
             const imgIndex = Math.floor(elapsed / timePerImage) % loadedImages.length;
             const img = loadedImages[imgIndex];
             if (cachedBgImg1 !== img) {
               updateCachedBg(bgCtx1!, img);
               cachedBgImg1 = img;
             }
             ctx!.drawImage(bgCanvas1!, 0, 0);
           }
        }

        if (loadedImages.length > 0) {
          const timeIntoSlide = elapsed % timePerImage;
          const imgIndex = Math.floor(elapsed / timePerImage) % loadedImages.length;
          const nextImgIndex = (imgIndex + 1) % loadedImages.length;
          const img = loadedImages[imgIndex];
          const nextImg = loadedImages[nextImgIndex];

          // Ultra-Smooth, Rock-Solid Ken Burns Motion
          const rect1 = getKenBurnsTransform(
            imgIndex,
            timeIntoSlide,
            timePerImage,
            canvas!.width,
            canvas!.height,
            img.width,
            img.height
          );
          // Draw crisp foreground product image with clean studio shadow for high-end depth
          ctx!.save();
          ctx!.shadowColor = 'rgba(0, 0, 0, 0.40)';
          ctx!.shadowBlur = 24;
          ctx!.shadowOffsetY = 6;
          ctx!.drawImage(img, rect1.x, rect1.y, rect1.w, rect1.h);
          ctx!.restore();

          let fadeAlpha = timeIntoSlide >= (timePerImage - fadeDuration)
            ? (timeIntoSlide - (timePerImage - fadeDuration)) / fadeDuration
            : 0;
          fadeAlpha = easeInOutSine(fadeAlpha); 

          if (fadeAlpha > 0 && loadedImages.length > 1) {
            if (!bgVideoElement) {
              if (cachedBgImg2 !== nextImg) {
                updateCachedBg(bgCtx2!, nextImg);
                cachedBgImg2 = nextImg;
              }
              ctx!.globalAlpha = fadeAlpha;
              ctx!.drawImage(bgCanvas2!, 0, 0);
            }
            
            ctx!.globalAlpha = fadeAlpha;
            // Cross-fade seamlessly into next image at slide start (zero motion jump)
            const rect2 = getKenBurnsTransform(
              nextImgIndex,
              0,
              timePerImage,
              canvas!.width,
              canvas!.height,
              nextImg.width,
              nextImg.height
            );
            ctx!.save();
            ctx!.shadowColor = 'rgba(0, 0, 0, 0.40)';
            ctx!.shadowBlur = 24;
            ctx!.shadowOffsetY = 6;
            ctx!.drawImage(nextImg, rect2.x, rect2.y, rect2.w, rect2.h);
            ctx!.restore();
            ctx!.globalAlpha = 1;
          }
        }

        drawRichOverlay(ctx!, canvas!, elapsed, timePerImage, videoFormat, productFeatures, preloadedQrImage, showSocialOverlay, duration, channelName, VIDEO_THEMES[videoThemeIndex % VIDEO_THEMES.length], ctaVariant, overlayLayout);

        // --- DRAW QR CODE (Final 15 seconds) ---
        // Handled inside drawRichOverlay for consistency and synchronous drawing
      };

      const workerBlob = new Blob([
        `let interval;
         self.onmessage = function(e) {
           if (e.data === 'start') {
             interval = setInterval(() => self.postMessage('tick'), 1000 / 30);
           } else if (e.data === 'stop') {
             clearInterval(interval);
             self.close();
           }
         };`
      ], { type: 'application/javascript' });
      slideshowWorkerUrl = URL.createObjectURL(workerBlob);
      slideshowWorker = new Worker(slideshowWorkerUrl);
      slideshowWorker.onmessage = () => {
        try { if (!done) drawFrame(); } catch(err) { done = true; reject(err); }
      };
      slideshowWorker.postMessage('start');
    } catch (err) {
      reject(err);
    }
  });

  await slideshowPromise;

  // Cleanup slideshow assets immediately so they don't consume CPU/GPU during outro
  if (slideshowWorker) {
    slideshowWorker.postMessage('stop');
    slideshowWorker.terminate();
    slideshowWorker = null;
  }
  if (slideshowWorkerUrl) {
    URL.revokeObjectURL(slideshowWorkerUrl);
    slideshowWorkerUrl = null;
  }
  if (bgVideoElement) {
    try { bgVideoElement.pause(); } catch (e) {}
  }

  if (outroVideo) {
    onProgress(0, 'outro');
    await playVideo(outroVideo, outroAudioBuffer);
  }

  if (recorder && recorder.state !== 'inactive') recorder.stop();
  return await recordingPromise; // returns whatever final blob comes from recorder

  } finally {
    if (slideshowWorker) {
      slideshowWorker.postMessage('stop');
      slideshowWorker.terminate();
    }
    if (slideshowWorkerUrl) URL.revokeObjectURL(slideshowWorkerUrl);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    if (stream) stream.getTracks().forEach(track => track.stop());
    loadedImages.forEach(img => { try { img.src = ''; } catch(e) {} });
    (loadedImages as any[]).length = 0;
    try { 
      if (ctx && canvas) {
        ctx.clearRect(0, 0, canvas.width, canvas.height); 
        canvas.width = 0; canvas.height = 0;
      }
      if (bgCanvas1) { bgCanvas1.width = 0; bgCanvas1.height = 0; }
      if (bgCanvas2) { bgCanvas2.width = 0; bgCanvas2.height = 0; }
    } catch(e) {}
    if (bgAudioEl) {
      bgGainNode = null; // Break circular ref
      bgAudioEl.pause();
      bgAudioEl.removeAttribute('src');
      bgAudioEl.load();
    }
    if (bgMusicUrl) URL.revokeObjectURL(bgMusicUrl);
    if (bgVideoElement) {
      try {
        bgVideoElement.pause();
        bgVideoElement.removeAttribute('src');
        bgVideoElement.load();
        bgVideoElement.remove(); // Remove from DOM!
      } catch(e) {}
      bgVideoElement = null;
    }

    try {
      if (mainSourceNode) {
        try { mainSourceNode.stop(); } catch(e) {}
        mainSourceNode.disconnect();
        mainSourceNode.buffer = null;
        mainSourceNode = null;
      }
      if (bgGainNode) { bgGainNode.disconnect(); bgGainNode = null; }
      if (bgMediaSource) { bgMediaSource.disconnect(); bgMediaSource = null; }
      if (dest) dest.disconnect();
    } catch(err) {
      console.warn('Audio cleanup warning', err);
    }
    (audioBuffer as any) = null;
    releaseLock();
  }
};

export const downloadFile = (data: Blob | string, filename: string) => {
  const blob = typeof data === 'string' ? new Blob([data], { type: 'text/plain;charset=utf-8' }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
};

export const renderVideoWebCodecs = async (
  allImages: any[], 
  audioUrl: string, 
  introVideo: File | null, 
  outroVideo: File | null,
  bgMusic: File | null,
  onProgress: (progress: number, phase: string) => void,
  videoFormat: 'landscape' | 'portrait' = 'landscape',
  directStream?: FileSystemWritableFileStream | null,
  productFeatures: string[] = [],
  showSocialOverlay: boolean = true,
  channelName: string = '',
  showQRCode: boolean = false,
  affiliateLink: string = '',
  bgVideoUrls?: string[],
  videoThemeIndex: number = 0,
  ctaVariant: CTAVariant = { main: 'GET THE LINK', sub: 'Check description below' },
  overlayLayout: OverlayLayout = 'classic',
  targetFps: number = 30
): Promise<Blob | null> => {
  const releaseLock = await renderMutex.acquire();
  
  let encoderError: any = null;
  let videoEncoder: VideoEncoder | null = null;
  let audioEncoder: AudioEncoder | null = null;
  let audioCtx: AudioContext | null = null;
  let muxer: any = null;
  let keepAliveOsc: OscillatorNode | null = null;

  // Frame caches for zero-seek instant rendering
  let bgFrames: ImageBitmap[] = [];
  let introFrames: ImageBitmap[] = [];
  let outroFrames: ImageBitmap[] = [];

  let canvas: HTMLCanvasElement | null = null;
  let bgCanvas1: HTMLCanvasElement | null = null;
  let bgCanvas2: HTMLCanvasElement | null = null;
  let cachedBgImg1: HTMLImageElement | null = null;
  let cachedBgImg2: HTMLImageElement | null = null;

  try {
    if (typeof VideoEncoder === 'undefined') {
      throw new Error("WebCodecs (VideoEncoder) is not supported in this browser. Please use 'Live Recording' instead.");
    }

    const isPortrait = videoFormat === 'portrait';
    const width = isPortrait ? 1080 : 1920;
    const height = isPortrait ? 1920 : 1080;
    const fps = targetFps === 60 ? 60 : 30;
    const timePerFrame = 1 / fps;

    // 1. Setup Canvas with GPU compositing context
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) throw new Error("Failed to get canvas context");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Blurred background canvases for high-speed product slide cross-fading
    bgCanvas1 = document.createElement('canvas');
    bgCanvas1.width = width;
    bgCanvas1.height = height;
    const bgCtx1 = bgCanvas1.getContext('2d', { alpha: false });

    bgCanvas2 = document.createElement('canvas');
    bgCanvas2.width = width;
    bgCanvas2.height = height;
    const bgCtx2 = bgCanvas2.getContext('2d', { alpha: false });

    const updateCachedBg = (bgCtx: CanvasRenderingContext2D, img: HTMLImageElement) => {
      if (!bgCtx) return;
      bgCtx.fillStyle = '#18181b';
      bgCtx.fillRect(0, 0, width, height);
      bgCtx.filter = 'blur(25px) brightness(0.35)';
      const bgScale = Math.max(width / img.width, height / img.height);
      const bgW = img.width * bgScale;
      const bgH = img.height * bgScale;
      bgCtx.drawImage(img, (width - bgW) / 2, (height - bgH) / 2, bgW, bgH);
      bgCtx.filter = 'none';
    };

    // 2. Pre-fetch audio & parallel pre-decode video footage upfront
    onProgress(0, 'pre-processing');
    audioCtx = getAudioContext();
    if (audioCtx.state === 'suspended') {
      try { await audioCtx.resume(); } catch(e) {}
    }

    // Keep tab awake in background
    keepAliveOsc = audioCtx.createOscillator();
    const keepAliveGain = audioCtx.createGain();
    keepAliveGain.gain.value = 0.0001;
    keepAliveOsc.connect(keepAliveGain);
    keepAliveGain.connect(audioCtx.destination);
    keepAliveOsc.start();

    // Parallel pre-decoding of all audio buffers and video frame streams
    const [
      audioData, 
      bgMusicBuffer, 
      introAudioBuffer, 
      outroAudioBuffer,
      decodedBgFrames,
      decodedIntroFrames,
      decodedOutroFrames
    ] = await Promise.all([
      fetch(audioUrl).then(r => r.arrayBuffer()).then(b => audioCtx!.decodeAudioData(b)).then(b => trimSilence(audioCtx!, b)),
      bgMusic ? bgMusic.arrayBuffer().then(b => audioCtx!.decodeAudioData(b)).catch(() => null) : Promise.resolve(null),
      introVideo ? introVideo.arrayBuffer().then(b => audioCtx!.decodeAudioData(b)).catch(() => null) : Promise.resolve(null),
      outroVideo ? outroVideo.arrayBuffer().then(b => audioCtx!.decodeAudioData(b)).catch(() => null) : Promise.resolve(null),
      (bgVideoUrls && bgVideoUrls.length > 0) 
        ? predecodeVideoFrames(bgVideoUrls[0], width, height, fps, 12) 
        : Promise.resolve([] as ImageBitmap[]),
      introVideo ? predecodeVideoFrames(introVideo, width, height, fps, 10) : Promise.resolve([] as ImageBitmap[]),
      outroVideo ? predecodeVideoFrames(outroVideo, width, height, fps, 10) : Promise.resolve([] as ImageBitmap[])
    ]);

    bgFrames = decodedBgFrames;
    introFrames = decodedIntroFrames;
    outroFrames = decodedOutroFrames;

    const totalSlideshowDuration = audioData.duration;
    const introDuration = introVideo 
      ? Math.max(introAudioBuffer?.duration || 0, introFrames.length > 0 ? introFrames.length / fps : 0) 
      : 0;
    const outroDuration = outroVideo 
      ? Math.max(outroAudioBuffer?.duration || 0, outroFrames.length > 0 ? outroFrames.length / fps : 0) 
      : 0;
    
    const totalVideoFrames = Math.max(1, Math.ceil((introDuration + totalSlideshowDuration + outroDuration) * fps));

    // 3. Probing Supported Codecs for 100% Universal Playback (H.264/AAC for MP4, VP9/Opus for WebM)
    const avcCandidates = [
      'avc1.4d002a', // Main Profile, Level 4.2
      'avc1.640028', // High Profile, Level 4.0
      'avc1.64002a', // High Profile, Level 4.2
      'avc1.420028', // Baseline Profile, Level 4.0
      'avc1.42001f', // Baseline Profile, Level 3.1
      'avc1.42e01f'  // Constrained Baseline
    ];

    let selectedVideoCodec = '';
    let selectedHwAccel: 'prefer-hardware' | 'prefer-software' | 'no-preference' = 'prefer-hardware';
    let isMP4 = false;

    // Check AAC audio support
    let aacSupported = false;
    try {
      const aacCheck = await AudioEncoder.isConfigSupported({
        codec: 'mp4a.40.2',
        numberOfChannels: 2,
        sampleRate: 44100,
        bitrate: 128_000
      });
      aacSupported = !!aacCheck.supported;
    } catch {
      aacSupported = false;
    }

    if (aacSupported) {
      for (const codec of avcCandidates) {
        for (const hw of ['prefer-hardware', 'no-preference', 'prefer-software'] as const) {
          try {
            const check = await VideoEncoder.isConfigSupported({
              codec,
              width,
              height,
              bitrate: 8_000_000,
              framerate: fps,
              hardwareAcceleration: hw
            });
            if (check.supported) {
              selectedVideoCodec = codec;
              selectedHwAccel = hw;
              isMP4 = true;
              break;
            }
          } catch {}
        }
        if (isMP4) break;
      }
    }

    // Fallback to VP9 / WebM if MP4 / AVC is not supported
    if (!isMP4) {
      const vp9Candidates = ['vp09.00.41.08', 'vp09.00.10.08', 'vp8'];
      for (const codec of vp9Candidates) {
        try {
          const check = await VideoEncoder.isConfigSupported({
            codec,
            width,
            height,
            bitrate: 8_000_000,
            framerate: fps
          });
          if (check.supported) {
            selectedVideoCodec = codec;
            break;
          }
        } catch {}
      }
      if (!selectedVideoCodec) selectedVideoCodec = 'vp09.00.41.08';
    }

    const audioSampleRate = isMP4 ? 44100 : 48000;
    const audioCodecString = isMP4 ? 'mp4a.40.2' : 'opus';

    let muxerTarget: any;
    if (isMP4) {
      muxerTarget = directStream ? new MP4FileTarget(directStream as any) : new MP4Target();
      muxer = new MP4Muxer({
        target: muxerTarget,
        video: { codec: 'avc', width, height, frameRate: fps },
        audio: { codec: 'aac', sampleRate: 44100, numberOfChannels: 2 },
        fastStart: 'in-memory',
        firstTimestampBehavior: 'offset'
      });
    } else {
      muxerTarget = directStream ? new WebMFileTarget(directStream as any) : new WebMTarget();
      muxer = new WebMMuxer({
        target: muxerTarget,
        video: { codec: 'V_VP9', width, height, frameRate: fps },
        audio: { codec: 'A_OPUS', sampleRate: audioSampleRate, numberOfChannels: 2 },
        firstTimestampBehavior: 'offset'
      });
    }

    videoEncoder = new VideoEncoder({
      output: (chunk, metadata) => muxer.addVideoChunk(chunk, metadata),
      error: (e) => {
        console.error("VideoEncoder error:", e);
        encoderError = e;
      }
    });

    videoEncoder.configure({
      codec: selectedVideoCodec,
      width,
      height,
      bitrate: 8_000_000,
      framerate: fps,
      latencyMode: 'quality',
      hardwareAcceleration: selectedHwAccel
    });

    audioEncoder = new AudioEncoder({
      output: (chunk, metadata) => muxer.addAudioChunk(chunk, metadata),
      error: (e) => {
        console.error("AudioEncoder error:", e);
        encoderError = e;
      }
    });

    audioEncoder.configure({
      codec: audioCodecString,
      numberOfChannels: 2,
      sampleRate: audioSampleRate,
      bitrate: 128_000
    });

    // 4. Load Images & Prepare Assets
    const qrDataUrl = showQRCode && affiliateLink ? await generateQRCode(affiliateLink, true) : '';
    let preloadedQrImage: HTMLImageElement | null = null;
    if (qrDataUrl) {
      preloadedQrImage = await new Promise<HTMLImageElement>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(img);
        img.src = qrDataUrl;
      });
    }

    const loadedImages = (await Promise.all(allImages.map(img => {
      return new Promise<HTMLImageElement | null>((resolve) => {
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.onload = () => {
          if (image.width === 0 || image.height === 0) resolve(null);
          else resolve(image);
        };
        image.onerror = () => resolve(null);
        image.src = img.src.startsWith('data:') ? img.src : `/api/proxy-image?url=${encodeURIComponent(img.src)}`;
      });
    }))).filter((img): img is HTMLImageElement => img !== null);

    // Warm up first background blur canvas
    if (loadedImages.length > 0 && bgCtx1) {
      updateCachedBg(bgCtx1, loadedImages[0]);
      cachedBgImg1 = loadedImages[0];
    }

    // 5. Audio Master Mixing
    const masterLength = Math.max(1, Math.ceil((introDuration + totalSlideshowDuration + outroDuration) * audioSampleRate));
    const masterL = new Float32Array(masterLength);
    const masterR = new Float32Array(masterLength);

    const mixIntoBuffer = (source: AudioBuffer | null, offsetSeconds: number) => {
      if (!source) return;
      const offsetSamples = Math.floor(offsetSeconds * audioSampleRate);
      for (let channel = 0; channel < source.numberOfChannels; channel++) {
        const targetHalf = channel === 0 ? masterL : masterR;
        const sourceData = source.getChannelData(channel);
        for (let i = 0; i < masterLength - offsetSamples; i++) {
          if (i >= sourceData.length) break;
          targetHalf[i + offsetSamples] += sourceData[i];
        }
      }
    };

    mixIntoBuffer(introAudioBuffer, 0);
    mixIntoBuffer(audioData, introDuration);
    mixIntoBuffer(outroAudioBuffer, introDuration + totalSlideshowDuration);

    if (bgMusicBuffer) {
      const bgVol = 0.25;
      for (let i = 0; i < masterLength; i++) {
        const bgIdx = i % bgMusicBuffer.length;
        masterL[i] += bgMusicBuffer.getChannelData(0)[bgIdx] * bgVol;
        masterR[i] += bgMusicBuffer.getChannelData(1 % bgMusicBuffer.numberOfChannels)[bgIdx] * bgVol;
      }
    }

    // 6. Ultra-Reliable Frame & Audio Submission
    onProgress(0, 'rendering');

    const timePerImage = 4;
    const fadeDuration = 0.5;
    const easeInOutSine = (x: number) => -(Math.cos(Math.PI * x) - 1) / 2;

    const drawIntroFrame = (frameIdx: number, elapsed: number) => {
      if (introFrames.length > 0) {
        const bmp = introFrames[Math.min(frameIdx, introFrames.length - 1)];
        ctx.drawImage(bmp, 0, 0, width, height);
        drawFilmGrain(ctx, canvas!, elapsed);
      } else {
        drawAutoIntro(ctx, canvas!, elapsed, channelName, videoFormat);
      }
    };

    const drawOutroFrame = (frameIdx: number, elapsed: number) => {
      if (outroFrames.length > 0) {
        const bmp = outroFrames[Math.min(frameIdx, outroFrames.length - 1)];
        ctx.drawImage(bmp, 0, 0, width, height);
        drawFilmGrain(ctx, canvas!, elapsed);
      } else {
        ctx.fillStyle = '#18181b';
        ctx.fillRect(0, 0, width, height);
        drawFilmGrain(ctx, canvas!, elapsed);
      }
    };

    const drawSlideshowFrame = (frameIdx: number, elapsed: number) => {
      if (bgFrames.length > 0) {
        // Stock video footage background (instant texture lookup)
        const bgBmp = bgFrames[frameIdx % bgFrames.length];
        ctx.drawImage(bgBmp, 0, 0, width, height);
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(0, 0, width, height);
      } else {
        // High-speed cached blurred image background
        if (loadedImages.length > 0 && bgCanvas1) {
          const imgIndex = Math.floor(elapsed / timePerImage) % loadedImages.length;
          const currentImg = loadedImages[imgIndex];
          if (cachedBgImg1 !== currentImg) {
            updateCachedBg(bgCtx1!, currentImg);
            cachedBgImg1 = currentImg;
          }
          ctx.drawImage(bgCanvas1, 0, 0);
        } else {
          ctx.fillStyle = '#18181b';
          ctx.fillRect(0, 0, width, height);
        }
      }

      // Ultra-Smooth, Rock-Solid Ken Burns Motion
      if (loadedImages.length > 0) {
        const imgIndex = Math.floor(elapsed / timePerImage) % loadedImages.length;
        const nextImgIndex = (imgIndex + 1) % loadedImages.length;
        const img = loadedImages[imgIndex];
        const nextImg = loadedImages[nextImgIndex];

        const timeIntoSlide = elapsed % timePerImage;
        const rect1 = getKenBurnsTransform(
          imgIndex,
          timeIntoSlide,
          timePerImage,
          width,
          height,
          img.width,
          img.height
        );
        // Draw crisp foreground product image with clean studio shadow for high-end depth
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.40)';
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 6;
        ctx.drawImage(img, rect1.x, rect1.y, rect1.w, rect1.h);
        ctx.restore();

        // Cross-fade to next image at end of slide (seamless alignment at time 0)
        if (timeIntoSlide >= (timePerImage - fadeDuration) && loadedImages.length > 1) {
          let alpha = (timeIntoSlide - (timePerImage - fadeDuration)) / fadeDuration;
          alpha = easeInOutSine(alpha);

          if (bgFrames.length === 0 && bgCanvas2) {
            if (cachedBgImg2 !== nextImg) {
              updateCachedBg(bgCtx2!, nextImg);
              cachedBgImg2 = nextImg;
            }
            ctx.globalAlpha = alpha;
            ctx.drawImage(bgCanvas2, 0, 0);
          }

          ctx.globalAlpha = alpha;
          const rect2 = getKenBurnsTransform(
            nextImgIndex,
            0,
            timePerImage,
            width,
            height,
            nextImg.width,
            nextImg.height
          );
          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.40)';
          ctx.shadowBlur = 24;
          ctx.shadowOffsetY = 6;
          ctx.drawImage(nextImg, rect2.x, rect2.y, rect2.w, rect2.h);
          ctx.restore();
          ctx.globalAlpha = 1.0;
        }
      }

      drawRichOverlay(
        ctx, 
        canvas!, 
        elapsed, 
        timePerImage, 
        videoFormat, 
        productFeatures, 
        preloadedQrImage, 
        showSocialOverlay, 
        totalSlideshowDuration, 
        channelName, 
        VIDEO_THEMES[videoThemeIndex % VIDEO_THEMES.length], 
        ctaVariant, 
        overlayLayout
      );
    };

    // Sequential 1024-sample audio chunk encoder
    const AUDIO_CHUNK_SIZE = 1024;
    const totalAudioChunks = Math.ceil(masterLength / AUDIO_CHUNK_SIZE);
    let submittedAudioChunks = 0;

    const sendAudioChunk = (chunkIndex: number) => {
      const startSample = chunkIndex * AUDIO_CHUNK_SIZE;
      const endSample = Math.min(startSample + AUDIO_CHUNK_SIZE, masterLength);
      const frameCount = endSample - startSample;
      if (frameCount <= 0) return;

      const interleaved = new Float32Array(frameCount * 2);
      for (let j = 0; j < frameCount; j++) {
        interleaved[j * 2] = masterL[startSample + j] || 0;
        interleaved[j * 2 + 1] = masterR[startSample + j] || 0;
      }

      const timestampUs = Math.round((startSample / audioSampleRate) * 1_000_000);
      const audioDataChunk = new AudioData({
        format: 'f32',
        sampleRate: audioSampleRate,
        numberOfFrames: frameCount,
        numberOfChannels: 2,
        timestamp: timestampUs,
        data: interleaved
      });

      audioEncoder!.encode(audioDataChunk);
      audioDataChunk.close();
    };

    const frameDurationUs = Math.round(timePerFrame * 1_000_000);

    for (let i = 0; i < totalVideoFrames; i++) {
      if (encoderError) throw encoderError;

      const timestamp = i * timePerFrame;
      const timestampUs = Math.round(timestamp * 1_000_000);

      if (timestamp < introDuration) {
        drawIntroFrame(i, timestamp);
      } else if (timestamp < (introDuration + totalSlideshowDuration)) {
        const slideElapsed = timestamp - introDuration;
        const slideFrameIdx = i - Math.floor(introDuration * fps);
        drawSlideshowFrame(slideFrameIdx, slideElapsed);
      } else {
        const outroElapsed = timestamp - introDuration - totalSlideshowDuration;
        const outroFrameIdx = i - Math.floor((introDuration + totalSlideshowDuration) * fps);
        drawOutroFrame(outroFrameIdx, outroElapsed);
      }

      // Submit video frame
      const frame = new VideoFrame(canvas, { timestamp: timestampUs, duration: frameDurationUs });
      const keyFrame = i % (fps * 2) === 0; // Keyframe every 2 seconds
      videoEncoder.encode(frame, { keyFrame });
      frame.close();

      // Submit audio chunks proportionally
      const targetAudioChunks = Math.min(
        totalAudioChunks,
        Math.ceil(((i + 1) / totalVideoFrames) * totalAudioChunks)
      );
      while (submittedAudioChunks < targetAudioChunks) {
        sendAudioChunk(submittedAudioChunks);
        submittedAudioChunks++;
      }

      // Backpressure to prevent unbounded memory growth
      while (videoEncoder.encodeQueueSize > 30 || audioEncoder.encodeQueueSize > 30) {
        if (encoderError) throw encoderError;
        await new Promise(r => setTimeout(r, 1));
      }

      // Smooth progress update & UI yielding every 30 frames
      if (i % 30 === 0 || i === totalVideoFrames - 1) {
        onProgress(Math.round((i / totalVideoFrames) * 100), 'rendering');
        await new Promise(r => setTimeout(r, 0));
      }
    }

    // Submit any remaining audio chunks to guarantee 100% audio coverage
    while (submittedAudioChunks < totalAudioChunks) {
      sendAudioChunk(submittedAudioChunks);
      submittedAudioChunks++;
    }

    try { keepAliveOsc.stop(); } catch(e) {}

    if (encoderError) throw encoderError;

    onProgress(100, 'finalizing');

    const flushWithTimeout = (promise: Promise<void>, label: string, ms = 30000) => {
      return Promise.race([
        promise,
        new Promise<void>((_, reject) => setTimeout(() => reject(new Error(`${label} flush timed out after ${ms/1000}s`)), ms))
      ]);
    };

    await Promise.all([
      flushWithTimeout(videoEncoder.flush(), 'VideoEncoder'),
      flushWithTimeout(audioEncoder.flush(), 'AudioEncoder')
    ]);

    muxer.finalize();

    if (directStream) {
      return null;
    }

    return new Blob([muxerTarget.buffer], { type: isMP4 ? 'video/mp4' : 'video/webm' });

  } catch (err: any) {
    console.error("WebCodecs Export Error:", err);
    throw err;
  } finally {
    // Complete resource deallocation
    bgFrames.forEach(b => { try { b.close(); } catch(e) {} });
    introFrames.forEach(b => { try { b.close(); } catch(e) {} });
    outroFrames.forEach(b => { try { b.close(); } catch(e) {} });
    bgFrames.length = 0;
    introFrames.length = 0;
    outroFrames.length = 0;

    if (keepAliveOsc) {
      try { keepAliveOsc.stop(); } catch(e) {}
    }
    if (videoEncoder && videoEncoder.state !== 'closed') {
      try { videoEncoder.close(); } catch(e) {}
    }
    if (audioEncoder && audioEncoder.state !== 'closed') {
      try { audioEncoder.close(); } catch(e) {}
    }
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    if (bgCanvas1) {
      bgCanvas1.width = 0;
      bgCanvas1.height = 0;
    }
    if (bgCanvas2) {
      bgCanvas2.width = 0;
      bgCanvas2.height = 0;
    }
    if (audioCtx && audioCtx.state === 'running') {
      try { await audioCtx.suspend(); } catch(e) {}
    }
    releaseLock();
  }
};

