import { generateQRCode } from './qrUtils';
import { VIDEO_THEMES, OVERLAY_LAYOUTS, type VideoTheme, type OverlayLayout, type CTAVariant } from './contentDNA';
import { Muxer as WebMMuxer, ArrayBufferTarget as WebMTarget, FileSystemWritableFileStreamTarget as WebMFileTarget } from 'webm-muxer';
import { Muxer as MP4Muxer, ArrayBufferTarget as MP4Target, FileSystemWritableFileStreamTarget as MP4FileTarget } from 'mp4-muxer';
import { FrameSequence, prepareFrameSequence, resolveMediaBlob, decodeAudioAtRate, yieldToEventLoop, finalizeRecordedVideo, type MediaInput } from './frameSequence';
export type { MediaInput } from './frameSequence';
import { buildLongformTimeline, planShots, captionZoneTop, drawLongformCaptions, drawSectionCard, drawLongformProgressBar, drawRankBadge, type LongformRenderOptions, type Shot } from './longformOverlays';
import { makeProductCutout, studioStyle, drawStudioBackdrop, drawContactShadow, mixWhoosh, mixTick } from './studioLook';
import { envelope, drawBokeh, drawLightRays, drawFloorReflection, drawProductGlint, drawHookTitle, drawChapterBumper, drawSpecShowcase, drawVerdictBoard, extractBuySkip, type ShowcaseItem } from './editorialFx';
export type { LongformRenderOptions, LongformSection, LongformSegment } from './longformOverlays';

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

// Film grain is DISABLED. Measured on this machine: per-frame random noise cut H.264 encode speed
// from 56 fps to 22 fps (it was ~75% of total render time) and wasted bitrate that YouTube's
// re-encode turns into blotches over product shots. Flip to true only for a deliberate film look.
const FILM_GRAIN_ENABLED = false;

const drawFilmGrain = (ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, elapsed: number) => {
  if (!FILM_GRAIN_ENABLED) return;
  const noise = getNoiseCanvases(canvas.width, canvas.height);
  if (!noise || noise.length === 0) return;
  const idx = Math.floor(elapsed * 15 + 1e-6) % noise.length;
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
 * Amazon lists the same product video several times (…mp4.480.mp4 / .720.mp4 / .1080.mp4),
 * and the higher-resolution links frequently 404. Group the URLs per distinct video
 * (first-seen order) with candidates sorted highest resolution first; the renderer
 * tries each candidate until one actually loads.
 */
export const groupBrollCandidates = (urls: string[], max: number): string[][] => {
  const groups = new Map<string, { url: string; res: number }[]>();
  for (const u of urls) {
    if (!u) continue;
    const decoded = (() => { try { return decodeURIComponent(u); } catch { return u; } })();
    const m = decoded.match(/\.(\d{3,4})\.mp4(?:$|[?&#])/i);
    const res = m ? parseInt(m[1], 10) : 0;
    const key = m ? decoded.slice(0, m.index) : decoded;
    const list = groups.get(key) || [];
    if (!list.some(x => x.url === u)) list.push({ url: u, res });
    groups.set(key, list);
  }
  return [...groups.values()].slice(0, max).map(list => list.sort((a, b) => b.res - a.res).map(x => x.url));
};

/** Maximum zoom the motion engine applies (images are pre-scaled to this size). */
export const KEN_BURNS_MAX_ZOOM = 1.1;

/**
 * Continuous camera motion for product shots, varied per slide so consecutive scenes never move
 * the same way: push-in, pull-out, drifting push and drifting pull, each with one of eight pan
 * directions (deterministic per slide index).
 * - Eased (zero velocity at slide start/end) so cross-dissolves never show a jump.
 * - Max 10% zoom and <=3% pan keeps the product sharp and fully in frame.
 * - `area` fits the shot into a sub-rectangle (split screens, caption-safe framing).
 */
export const getKenBurnsTransform = (
  imgIndex: number,
  timeIntoSlide: number,
  timePerImage: number,
  canvasWidth: number,
  canvasHeight: number,
  imgWidth: number,
  imgHeight: number,
  area?: KenBurnsRect
): KenBurnsRect => {
  const A = area || { x: 0, y: 0, w: canvasWidth, h: canvasHeight };
  const baseScale = Math.min((A.w * 0.86) / imgWidth, (A.h * 0.86) / imgHeight);
  const p = easeInOutSine(timePerImage > 0 ? timeIntoSlide / timePerImage : 0);
  const h32 = (Math.imul((imgIndex | 0) + 0x9e37, 2654435761) >>> 0);
  const mode = h32 % 4;
  const M = KEN_BURNS_MAX_ZOOM;
  const [z0, z1, panAmt] =
    mode === 0 ? [1.0, M, 0.012] :
    mode === 1 ? [M, 1.0, 0.012] :
    mode === 2 ? [1.03, M - 0.01, 0.03] :
                 [M - 0.01, 1.03, 0.03];
  const zoom = z0 + (z1 - z0) * p;

  // Deterministic pan direction per slide (one of eight compass directions)
  const ang = (((h32 >>> 3) % 8) / 8) * Math.PI * 2 + Math.PI / 8;
  const panX = Math.cos(ang) * A.w * panAmt * (p - 0.5);
  const panY = Math.sin(ang) * A.h * panAmt * 0.8 * (p - 0.5);

  const w = imgWidth * baseScale * zoom;
  const h = imgHeight * baseScale * zoom;
  return { x: A.x + (A.w - w) / 2 + panX, y: A.y + (A.h - h) / 2 + panY, w, h };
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
    if (((Math.floor(elapsed * 30) * 9301 + 49297) % 233280) / 233280 > 0.85) {
      ctx.save();
      ctx.fillStyle = 'rgba(99, 102, 241, 0.2)'; // Indigo Glitch Slice
      ctx.fillRect(0, (((Math.floor(elapsed * 30) * 7919) % 1000) / 1000) * canvas.height, canvas.width, 20);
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
    ctx.arc(px, py, ((i * 37) % 4) + 1, 0, Math.PI * 2);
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

// ── Trust QR card (shared by the main video overlay and Shorts) ─────────────
// Trust comes from transparency, not fake badges: it shows exactly where the code leads
// (the real short-link domain) and labels it as an affiliate link. It never claims
// "verified", "Prime" or "official deal", which Amazon's rules forbid and viewers distrust.

/** Human-readable destination for the QR card, e.g. "amzn.to/3xYzAb" or "amazon.com/dp/B0CWL14K13". */
export const formatLinkLabel = (url: string): string => {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    if (/^(amzn\.to|a\.co|amzn\.eu|amzn\.asia|geni\.us)$/i.test(host)) return `${host}${u.pathname.replace(/\/$/, '')}`.slice(0, 32);
    const asin = u.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
    if (asin) return `${host}/dp/${asin[1].toUpperCase()}`;
    return host;
  } catch {
    return '';
  }
};

const rr = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
};

// ── Shared overlay design system ─────────────────────────────────────────────
// One look for every on-video card: deep frosted glass, white type, ONE refined accent per
// video. Theme accents are snapped to a curated palette of soft, standard UI tones so the
// overlays never clash with each other or look neon.
const OVERLAY_FONT = 'Inter, "Segoe UI", system-ui, sans-serif';
const REFINED_ACCENTS = [
  { hue: 0, color: '#FB7185' },    // rose
  { hue: 38, color: '#FBBF24' },   // amber
  { hue: 150, color: '#34D399' },  // emerald
  { hue: 175, color: '#2DD4BF' },  // teal
  { hue: 199, color: '#38BDF8' },  // sky
  { hue: 234, color: '#818CF8' },  // indigo
  { hue: 262, color: '#A78BFA' },  // violet
  { hue: 330, color: '#F472B6' },  // pink
];

export function refinedAccent(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return '#38BDF8';
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 0.08) return '#38BDF8'; // greys/whites: default sky
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  let best = REFINED_ACCENTS[0], bestD = 999;
  for (const a of REFINED_ACCENTS) {
    const dist = Math.min(Math.abs(a.hue - h), 360 - Math.abs(a.hue - h));
    if (dist < bestD) { bestD = dist; best = a; }
  }
  return best.color;
}

const withAlpha = (hex: string, a: number): string => {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

/** Frosted dark glass panel with a soft drop shadow and hairline border. */
function drawGlassPanel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, s: number, opts: { accent?: string; active?: boolean; topLine?: boolean } = {}) {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
  ctx.shadowBlur = 36 * s;
  ctx.shadowOffsetY = 12 * s;
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, opts.active ? 'rgba(30, 41, 59, 0.94)' : 'rgba(17, 24, 39, 0.88)');
  g.addColorStop(1, opts.active ? 'rgba(15, 23, 42, 0.96)' : 'rgba(9, 13, 24, 0.90)');
  ctx.fillStyle = g;
  rr(ctx, x, y, w, h, r);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  // inner top sheen
  const sheen = ctx.createLinearGradient(x, y, x, y + h * 0.5);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.07)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fill();
  ctx.lineWidth = 1.5 * s;
  ctx.strokeStyle = opts.active && opts.accent ? withAlpha(opts.accent, 0.55) : 'rgba(255, 255, 255, 0.12)';
  ctx.stroke();
  if (opts.topLine && opts.accent) {
    ctx.save();
    rr(ctx, x, y, w, h, r);
    ctx.clip();
    const line = ctx.createLinearGradient(x, 0, x + w, 0);
    line.addColorStop(0, withAlpha(opts.accent, 0));
    line.addColorStop(0.5, withAlpha(opts.accent, 0.95));
    line.addColorStop(1, withAlpha(opts.accent, 0));
    ctx.fillStyle = line;
    ctx.fillRect(x, y, w, 3 * s);
    ctx.restore();
  }
  ctx.restore();
}

const drawLock = (ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, color: string) => {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = size * 0.16;
  const bodyW = size * 0.78, bodyH = size * 0.56;
  rr(ctx, cx - bodyW / 2, cy - bodyH * 0.15, bodyW, bodyH, size * 0.12);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy - bodyH * 0.15, size * 0.26, Math.PI, 0);
  ctx.stroke();
  ctx.restore();
};

// ── Minimal line icons for feature cards ────────────────────────────────────
type FeatureIcon = 'display' | 'chip' | 'memory' | 'battery' | 'bolt' | 'wireless' | 'audio' | 'camera' | 'shield' | 'ports' | 'weight' | 'check';

export function pickFeatureIcon(text: string): FeatureIcon {
  const t = text.toLowerCase();
  if (/battery|mah|\bhours?\b|\bhrs?\b|all[- ]day/.test(t)) return 'battery';
  if (/display|screen|monitor|oled|ips|\bhz\b|\d+\s*hz|inch|resolution|4k|fhd|qhd|uhd|1080p|nits|bezel/.test(t)) return 'display';
  if (/processor|cpu|\bcores?\b|ryzen|intel|\bi[3579]\b|snapdragon|\bchip|gpu|rtx|geforce|radeon|graphics/.test(t)) return 'chip';
  if (/\bram\b|ssd|nvme|storage|memory|\b\d+\s*(gb|tb)\b/.test(t)) return 'memory';
  if (/charg|\b\d+\s*w\b|watt|power delivery|\bpd\b|fast[- ]charg/.test(t)) return 'bolt';
  if (/wi-?fi|bluetooth|wireless|\b5g\b|\blte\b|cellular/.test(t)) return 'wireless';
  if (/speaker|audio|sound|bass|\bmic|noise|dolby|headphone|earbud/.test(t)) return 'audio';
  if (/camera|webcam|lens|\bmp\b|megapixel|night vision|video record/.test(t)) return 'camera';
  if (/warranty|protect|secur|waterproof|water[- ]resist|\bip\d\d|durab|rugged|lock/.test(t)) return 'shield';
  if (/\bports?\b|hdmi|thunderbolt|\bdock|usb|ethernet|displayport|\bsd\b/.test(t)) return 'ports';
  if (/lightweight|\bweighs?\b|\blbs?\b|\bkg\b|thin|slim|portable|compact/.test(t)) return 'weight';
  return 'check';
}

function drawFeatureIcon(ctx: CanvasRenderingContext2D, icon: FeatureIcon, cx: number, cy: number, size: number, color: string) {
  const u = size / 24;
  ctx.save();
  ctx.translate(cx - 12 * u, cy - 12 * u);
  ctx.scale(u, u);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  switch (icon) {
    case 'display':
      ctx.roundRect(2.5, 4, 19, 12.5, 2); ctx.moveTo(8.5, 20.5); ctx.lineTo(15.5, 20.5); ctx.moveTo(12, 16.5); ctx.lineTo(12, 20.5);
      break;
    case 'chip':
      ctx.roundRect(6, 6, 12, 12, 2); ctx.rect(9.5, 9.5, 5, 5);
      for (const p of [9, 12, 15]) { ctx.moveTo(p, 2.5); ctx.lineTo(p, 6); ctx.moveTo(p, 18); ctx.lineTo(p, 21.5); ctx.moveTo(2.5, p); ctx.lineTo(6, p); ctx.moveTo(18, p); ctx.lineTo(21.5, p); }
      break;
    case 'memory':
      ctx.roundRect(3, 7, 18, 10, 1.8); for (const p of [7, 10.5, 14, 17.5]) { ctx.moveTo(p, 10); ctx.lineTo(p, 14); } ctx.moveTo(6, 17); ctx.lineTo(6, 20); ctx.moveTo(18, 17); ctx.lineTo(18, 20);
      break;
    case 'battery':
      ctx.roundRect(2.5, 7, 17, 10, 2.2); ctx.moveTo(21.5, 10.5); ctx.lineTo(21.5, 13.5); ctx.stroke(); ctx.beginPath(); ctx.roundRect(5, 9.5, 9, 5, 1); ctx.fill(); ctx.beginPath();
      break;
    case 'bolt':
      ctx.moveTo(13.5, 2.5); ctx.lineTo(5, 13.5); ctx.lineTo(11.5, 13.5); ctx.lineTo(10.5, 21.5); ctx.lineTo(19, 10.5); ctx.lineTo(12.5, 10.5); ctx.closePath();
      break;
    case 'wireless':
      ctx.arc(12, 18, 1.2, 0, Math.PI * 2); ctx.moveTo(8.2, 14.6); ctx.quadraticCurveTo(12, 11, 15.8, 14.6); ctx.moveTo(5, 11.5); ctx.quadraticCurveTo(12, 5, 19, 11.5); ctx.moveTo(2, 8.4); ctx.quadraticCurveTo(12, 0, 22, 8.4);
      break;
    case 'audio':
      ctx.moveTo(3, 9.5); ctx.lineTo(7, 9.5); ctx.lineTo(12, 5); ctx.lineTo(12, 19); ctx.lineTo(7, 14.5); ctx.lineTo(3, 14.5); ctx.closePath(); ctx.moveTo(15.5, 9); ctx.quadraticCurveTo(17.5, 12, 15.5, 15); ctx.moveTo(18.5, 6.5); ctx.quadraticCurveTo(22.5, 12, 18.5, 17.5);
      break;
    case 'camera':
      ctx.roundRect(2.5, 7, 19, 13, 2.5); ctx.moveTo(8, 7); ctx.lineTo(9.5, 4.5); ctx.lineTo(14.5, 4.5); ctx.lineTo(16, 7); ctx.moveTo(15.6, 13.5); ctx.arc(12, 13.5, 3.6, 0, Math.PI * 2);
      break;
    case 'shield':
      ctx.moveTo(12, 2.5); ctx.lineTo(20, 5.5); ctx.lineTo(20, 11.5); ctx.quadraticCurveTo(20, 18, 12, 21.5); ctx.quadraticCurveTo(4, 18, 4, 11.5); ctx.lineTo(4, 5.5); ctx.closePath(); ctx.moveTo(8.5, 12); ctx.lineTo(11, 14.5); ctx.lineTo(15.5, 9.5);
      break;
    case 'ports':
      ctx.roundRect(3, 8, 18, 8, 3); ctx.moveTo(7, 12); ctx.lineTo(17, 12);
      break;
    case 'weight':
      ctx.moveTo(4.5, 20.5); ctx.lineTo(7, 9); ctx.lineTo(17, 9); ctx.lineTo(19.5, 20.5); ctx.closePath(); ctx.moveTo(14.4, 6); ctx.arc(12, 6, 2.4, 0, Math.PI * 2);
      break;
    default:
      ctx.moveTo(6, 12.5); ctx.lineTo(10.2, 16.5); ctx.lineTo(18, 7.5);
  }
  ctx.stroke();
  ctx.restore();
}

/** Wrap text into at most `maxLines` lines, shrinking the font down to `minSize` before truncating. */
function fitTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, weight: number, size: number, minSize: number, maxLines: number): { lines: string[]; size: number } {
  for (let fs = size; fs >= minSize; fs -= 1) {
    ctx.font = `${weight} ${fs}px ${OVERLAY_FONT}`;
    const words = text.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(test).width <= maxWidth) cur = test;
      else { if (cur) lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    if (lines.length <= maxLines && lines.every(l => ctx.measureText(l).width <= maxWidth)) return { lines, size: fs };
  }
  ctx.font = `${weight} ${minSize}px ${OVERLAY_FONT}`;
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth || !cur) cur = test;
    else { lines.push(cur); cur = w; if (lines.length === maxLines) break; }
  }
  if (lines.length < maxLines && cur) lines.push(cur);
  const last = lines.length - 1;
  while (last >= 0 && ctx.measureText(lines[last] + '…').width > maxWidth && lines[last].length > 1) lines[last] = lines[last].slice(0, -1);
  if (lines.join(' ').length < text.length && last >= 0) lines[last] = lines[last].replace(/[\s,.;:-]+$/, '') + '…';
  return { lines, size: minSize };
}

/** Clean, readable feature text: no shouting caps, no trailing punctuation. */
export function tidyFeatureText(raw: string): string {
  let t = String(raw || '').replace(/[*#•▪►✓✔]/g, '').replace(/\s+/g, ' ').trim().replace(/[.;,:]+$/, '');
  const letters = t.replace(/[^A-Za-z]/g, '');
  if (letters.length > 6 && letters === letters.toUpperCase()) {
    t = t.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase());
  }
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export interface FeatureCardsOptions {
  x: number;
  y: number;
  width: number;
  features: string[];
  accent: string;
  elapsed: number;
  scale: number;
  heading?: string;
}

/** Stacked glass feature cards with icons; the highlighted card cycles to guide the eye. */
export function drawFeatureCards(ctx: CanvasRenderingContext2D, o: FeatureCardsOptions): void {
  const feats = o.features.map(tidyFeatureText).filter(Boolean).slice(0, 4);
  if (feats.length === 0) return;
  const s = o.scale;
  const accent = refinedAccent(o.accent);
  const pad = 20 * s;
  const iconBox = 52 * s;
  const textX = pad + iconBox + 18 * s;
  const textW = o.width - textX - pad;
  const gap = 16 * s;
  const activeIdx = Math.floor(Math.max(0, o.elapsed - 1.2) / 4.5) % feats.length;

  ctx.save();
  // Heading
  const headAppear = Math.min(1, Math.max(0, (o.elapsed - 0.35) * 2.5));
  let y = o.y;
  if (headAppear > 0) {
    ctx.save();
    ctx.globalAlpha *= headAppear;
    ctx.font = `800 ${17 * s}px ${OVERLAY_FONT}`;
    ctx.letterSpacing = `${2.2 * s}px`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 10 * s;
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.arc(o.x + 6 * s, y + 10 * s, 5 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    const heading = (o.heading || 'Key features').toUpperCase();
    ctx.fillText(heading, o.x + 20 * s, y + 11 * s);
    ctx.letterSpacing = '0px';
    ctx.restore();
  }
  y += 36 * s;

  feats.forEach((feature, idx) => {
    const fitted = fitTextLines(ctx, feature, textW, 700, 27 * s, 21 * s, 2);
    const lineH = fitted.size * 1.22;
    const cardH = Math.max(84 * s, fitted.lines.length * lineH + 2 * 22 * s);
    const delay = 0.55 + idx * 0.14;
    const p = Math.min(1, Math.max(0, (o.elapsed - delay) * 2.4));
    if (p <= 0) { y += cardH + gap; return; }
    const ease = 1 - Math.pow(1 - p, 3);
    const active = idx === activeIdx && o.elapsed > 1.2;
    const cx = o.x + (1 - ease) * 46 * s;

    ctx.save();
    ctx.globalAlpha *= p * (active ? 1 : 0.9);
    drawGlassPanel(ctx, cx, y, o.width, cardH, 20 * s, s, { accent, active });

    // Accent rail on the highlighted card
    if (active) {
      ctx.fillStyle = accent;
      rr(ctx, cx + 1.5 * s, y + 16 * s, 4 * s, cardH - 32 * s, 2 * s);
      ctx.fill();
    }

    // Icon badge
    const ib = { x: cx + pad, y: y + (cardH - iconBox) / 2 };
    ctx.fillStyle = withAlpha(accent, active ? 0.22 : 0.14);
    rr(ctx, ib.x, ib.y, iconBox, iconBox, 15 * s);
    ctx.fill();
    ctx.strokeStyle = withAlpha(accent, 0.35);
    ctx.lineWidth = 1.2 * s;
    ctx.stroke();
    drawFeatureIcon(ctx, pickFeatureIcon(feature), ib.x + iconBox / 2, ib.y + iconBox / 2, 26 * s, accent);

    // Text
    ctx.font = `700 ${fitted.size}px ${OVERLAY_FONT}`;
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const blockH = fitted.lines.length * lineH;
    fitted.lines.forEach((line, li) => {
      ctx.fillText(line, cx + textX, y + (cardH - blockH) / 2 + lineH * (li + 0.5) + 1 * s);
    });
    ctx.restore();
    y += cardH + gap;
  });
  ctx.restore();
}

// ── Spoken-spec callouts (long-form) ────────────────────────────────────────
// One card at a time, shown while the sentence that mentions the spec is spoken.

export interface SpecCallout { start: number; end: number; value: string; label: string; icon: FeatureIcon }

const SPEC_UNITS: Array<[RegExp, string]> = [
  [/^(?:-\s?)?inch(?:es)?$|^(?:-\s?)?in$|^"$/i, '"'], [/^gb$/i, 'GB'], [/^tb$/i, 'TB'], [/^mb$/i, 'MB'],
  [/^ghz$/i, 'GHz'], [/^mhz$/i, 'MHz'], [/^khz$/i, 'kHz'], [/^hz$/i, 'Hz'], [/^mah$/i, 'mAh'], [/^wh$/i, 'Wh'],
  [/^w$|^watts?$/i, 'W'], [/^hours?$|^hrs?$/i, ' hours'], [/^minutes?$|^mins?$/i, ' min'], [/^mm$/i, 'mm'],
  [/^cm$/i, 'cm'], [/^kg$/i, 'kg'], [/^g$|^grams?$/i, 'g'], [/^lbs?$|^pounds?$/i, ' lb'], [/^oz$|^ounces?$/i, ' oz'],
  [/^nits$/i, ' nits'], [/^mp$|^megapixels?$/i, 'MP'], [/^fps$/i, ' fps'], [/^db$/i, 'dB'], [/^v$|^volts?$/i, 'V'],
  [/^a$|^amps?$/i, 'A'], [/^cores?$/i, ' cores'], [/^threads?$/i, ' threads'], [/^%$/i, '%'], [/^ft$|^feet$/i, ' ft'],
  [/^ports?$/i, ' ports'], [/^k$/i, 'K'], [/^p$/i, 'p'], [/^speakers?$/i, ' speakers'], [/^drivers?$/i, ' drivers'],
  [/^years?$/i, '-year'], [/^rpm$/i, ' rpm'], [/^liters?$|^l$/i, ' L'], [/^quarts?$|^qt$/i, ' qt'], [/^x$/i, 'x'],
  [/^ms$/i, ' ms'], [/^m$|^meters?$/i, ' m'], [/^levels?$/i, ' levels'], [/^modes?$/i, ' modes'], [/^°$|^degrees?$/i, '°'],
];
const SPEC_RE = /(^|[^$\w.#])(\d+(?:[.,]\d+)?)\s?(-\s?inch(?:es)?|inch(?:es)?|"|in\b|gb|tb|mb|ghz|mhz|khz|hz|mah|wh|watts?|w\b|hours?|hrs?\b|minutes?|mins?\b|mm|cm|kg|grams?|g\b|lbs?\b|pounds?|oz\b|ounces?|nits|megapixels?|mp\b|fps|db\b|volts?|v\b|amps?|a\b|cores?|threads?|%|feet|ft\b|ports?|k\b|p\b|speakers?|drivers?|years?|rpm|liters?|l\b|quarts?|qt\b|x\b|ms\b|meters?|m\b|levels?|modes?|degrees?|°)(?![a-z])/i;
const CALLOUT_STOP = new Set(['the', 'a', 'an', 'of', 'and', 'with', 'for', 'to', 'in', 'on', 'at', 'is', 'it', 'that', 'this', 'your', 'you', 'so', 'which', 'its', 'are', 'can', 'up', 'from', 'about']);
const sigTokens = (t: string) => t.toLowerCase().replace(/[^a-z0-9.\s]/g, ' ').split(/\s+/).filter(w => w.length >= 5 && !CALLOUT_STOP.has(w));

/** The spec a sentence speaks about ("16GB" + "RAM"), or a matching listing feature. */
export function extractSpecCallout(sentence: string, features: string[]): { value: string; label: string; icon: FeatureIcon } | null {
  const m = SPEC_RE.exec(sentence);
  const tidyFeats = features.map(tidyFeatureText).filter(Boolean);
  if (m && !/dollars?|bucks|price|\$/i.test(sentence.slice(m.index, m.index + m[0].length + 10))) {
    const num = m[2];
    const unitRaw = m[3].trim();
    const unit = (SPEC_UNITS.find(([re]) => re.test(unitRaw.replace(/\s/g, '')))?.[1]) ?? unitRaw;
    const value = `${num}${unit}`.trim();
    const numRe = new RegExp(`(^|[^\\d.])${num.replace('.', '\\.')}(?![\\d])`);
    const feat = tidyFeats.find(f => numRe.test(f));
    let label = '';
    if (feat) {
      // Listing bullets are long: keep the few words right after the number ("FHD Display Experience").
      const nm = numRe.exec(feat);
      const rest = nm ? feat.slice(nm.index + nm[0].length).replace(/^\S*/, '') : '';
      const words = rest.split(/[,.;:!?()]/)[0].trim().split(/\s+/).filter(Boolean)
        .filter((w, i) => !(i === 0 && /^(of|in|on|with)$/i.test(w))).slice(0, 3);
      while (words.length && CALLOUT_STOP.has(words[words.length - 1].toLowerCase())) words.pop();
      if (words.length >= 2) label = words.join(' ');
      else {
        const parts = feat.split(/\s[-–—|:]\s|;\s|,\s(?=[A-Z])/).map(x => x.trim()).filter(Boolean);
        label = (parts.find(p => numRe.test(p)) || parts[0] || feat).slice(0, 48);
      }
    } else {
      const after = sentence.slice(m.index + m[0].length).replace(/^[\s-]+/, '').split(/[,.;:!?]/)[0].split(/\s+/)
        .filter(Boolean).filter((w, i) => !(i === 0 && /^(of|in|on|with)$/i.test(w))).slice(0, 4)
        .filter((w, i, arr) => !(i === arr.length - 1 && CALLOUT_STOP.has(w.toLowerCase())));
      label = after.join(' ');
      if (label.length < 3) label = sentence.slice(0, m.index + m[1].length).split(/\s+/).slice(-4).join(' ');
    }
    // A label with no real content word ("as little as") says nothing: use the spoken clause around
    // the number instead ("The battery charges to 60% in about 49 minutes").
    const WEAK = new Set(['little', 'about', 'just', 'only', 'than', 'more', 'less', 'much', 'very', 'like', 'also', 'even', 'with', 'from', 'that', 'this', 'your']);
    const contentWords = label.split(/\s+/).filter(w => /[a-z]{3,}/i.test(w) && !WEAK.has(w.toLowerCase()) && !CALLOUT_STOP.has(w.toLowerCase()));
    if (contentWords.length === 0) {
      const clause = sentence.split(/[,;:]/).find(c => c.includes(num)) || sentence;
      const ws = clause.trim().split(/\s+/);
      const ni = Math.max(0, ws.findIndex(w => w.includes(num)));
      label = ws.slice(Math.max(0, ni - 3), ni + 5).join(' ').replace(/[.!?]+$/, '');
    }
    // Keep acronyms as written (LPDDR5 RAM, not "Lpddr5 Ram"); only capitalise the first letter.
    label = label.replace(/[*#•▪►✓✔]/g, '').replace(/\s+/g, ' ').trim().replace(/[.;,:]+$/, '');
    label = (label.charAt(0).toUpperCase() + label.slice(1)).slice(0, 90);
    return { value, label, icon: pickFeatureIcon(`${value} ${label}`) };
  }
  const toks = new Set(sigTokens(sentence));
  let best = '', bestN = 0;
  for (const f of tidyFeats) {
    const n = sigTokens(f).filter(w => toks.has(w)).length;
    if (n > bestN) { bestN = n; best = f; }
  }
  if (bestN >= 2) {
    const label = best.split(/\s[-–—|:]\s|;\s/)[0].slice(0, 90);
    return { value: '', label, icon: pickFeatureIcon(best) };
  }
  return null;
}

/**
 * Callout windows: one per spoken spec (consecutive sentences about the same spec merge), each
 * held >= 2 s. Without a script, listing features cycle one at a time instead.
 */
export function buildSpecCallouts(
  sentences: { text: string; start: number; end: number; section?: string }[],
  features: string[],
  duration: number
): SpecCallout[] {
  const out: SpecCallout[] = [];
  if (sentences.length > 0) {
    for (const s of sentences) {
      if (s.section && /hook|intro|closing|cta|outro/i.test(s.section)) continue;
      const c = extractSpecCallout(s.text, features);
      if (!c) continue;
      const prev = out[out.length - 1];
      if (prev && prev.value === c.value && prev.label === c.label && s.start - prev.end < 1.5) { prev.end = s.end; continue; }
      out.push({ start: s.start, end: s.end, ...c });
    }
  } else {
    const feats = features.map(tidyFeatureText).filter(Boolean).slice(0, 8);
    if (feats.length === 0) return out;
    let t = 3, i = 0;
    while (t + 4 < duration - 4) {
      const f = feats[i % feats.length];
      const c = extractSpecCallout(f, [f]);
      out.push({ start: t, end: t + 4.5, value: c?.value || '', label: c?.label || f.slice(0, 90), icon: c?.icon || pickFeatureIcon(f) });
      t += 6.5; i++;
    }
  }
  for (let i = 0; i < out.length; i++) {
    const nextStart = i + 1 < out.length ? out[i + 1].start : duration;
    out[i].end = Math.min(nextStart, Math.max(out[i].end, out[i].start + 2.2));
  }
  return out;
}

/** Glass callout card (right side): icon, the spoken value large, the listing wording below. */
export function drawSpecCallout(ctx: CanvasRenderingContext2D, W: number, H: number, callouts: SpecCallout[], t: number, accent: string): void {
  const c = callouts.find(x => t >= x.start && t < x.end);
  if (!c) return;
  const portrait = H > W;
  const s = portrait ? W / 1080 : H / 1080;
  const acc = refinedAccent(accent);
  const local = t - c.start;
  const inP = Math.min(1, local / 0.32);
  const outP = Math.min(1, Math.max(0, (c.end - t) / 0.25));
  const a = Math.min(1 - Math.pow(1 - inP, 3), outP);
  if (a <= 0) return;
  const w = (portrait ? 760 : 520) * s;
  const pad = 26 * s;
  const iconBox = 64 * s;
  const textX = pad + iconBox + 22 * s;
  const textW = w - textX - pad;
  ctx.save();
  const valueSize = (c.value.length > 9 ? 50 : 62) * s;
  const fitted = fitTextLines(ctx, c.label, c.value ? textW : textW, c.value ? 600 : 700, (c.value ? 25 : 29) * s, 19 * s, c.value ? 2 : 3);
  const lineH = fitted.size * 1.25;
  const h = Math.max(iconBox + pad * 2, (c.value ? valueSize * 1.1 + 8 * s : 0) + fitted.lines.length * lineH + pad * 2);
  const x = portrait ? (W - w) / 2 + (1 - inP) * 60 * s : W - w - 64 * s + (1 - (1 - Math.pow(1 - inP, 3))) * 70 * s;
  const y = portrait ? H * 0.16 : H * 0.22;
  ctx.globalAlpha *= a;
  drawGlassPanel(ctx, x, y, w, h, 24 * s, s, { accent: acc, active: true, topLine: true });
  const ib = { x: x + pad, y: y + pad };
  ctx.fillStyle = withAlpha(acc, 0.2);
  rr(ctx, ib.x, ib.y, iconBox, iconBox, 18 * s);
  ctx.fill();
  drawFeatureIcon(ctx, c.icon, ib.x + iconBox / 2, ib.y + iconBox / 2, 32 * s, acc);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  let ty = y + pad;
  if (c.value) {
    ctx.font = `800 ${valueSize}px ${OVERLAY_FONT}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(c.value, x + textX, ty + valueSize * 0.86, textW);
    ty += valueSize * 1.1 + 8 * s;
  } else {
    ty += (iconBox - Math.min(iconBox, fitted.lines.length * lineH)) / 2;
  }
  ctx.font = `${c.value ? 600 : 700} ${fitted.size}px ${OVERLAY_FONT}`;
  ctx.fillStyle = c.value ? 'rgba(226, 232, 240, 0.86)' : '#F8FAFC';
  fitted.lines.forEach((line, li) => ctx.fillText(line, x + textX, ty + lineH * li + fitted.size * 0.9));
  ctx.restore();
}

export interface TrustQrCardOptions {
  x: number;
  y: number;
  width: number;          // card width in px (height is derived)
  qr: CanvasImageSource;
  linkLabel: string;      // e.g. "amzn.to/3xYz"
  accent: string;         // theme accent colour (snapped to the refined palette)
  appear: number;         // 0..1 entrance progress
  t: number;              // seconds, for the gentle pulse
  title?: string;
  subtitle?: string;
}

/** Height of the trust card for a given width (for layout). */
export const trustQrCardHeight = (width: number) => 178 * (width / 470);

/** Returns the card height so callers can position around it. */
export function drawTrustQrCard(ctx: CanvasRenderingContext2D, o: TrustQrCardOptions): number {
  const s = o.width / 470;
  const w = o.width;
  const h = trustQrCardHeight(w);
  const a = Math.max(0, Math.min(1, o.appear));
  if (a <= 0) return h;
  const ease = 1 - Math.pow(1 - a, 3);
  const accent = refinedAccent(o.accent);

  ctx.save();
  ctx.globalAlpha *= a;
  ctx.translate(o.x, o.y + (1 - ease) * 24 * s);

  drawGlassPanel(ctx, 0, 0, w, h, 26 * s, s, { accent, topLine: true });

  // QR tile: pure white with a generous quiet zone so phones lock on instantly
  const pad = 17 * s;
  const tile = h - pad * 2;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 14 * s;
  ctx.shadowOffsetY = 4 * s;
  ctx.fillStyle = '#FFFFFF';
  rr(ctx, pad, pad, tile, tile, 16 * s);
  ctx.fill();
  ctx.restore();
  const qInset = 11 * s;
  ctx.imageSmoothingEnabled = false; // keep QR modules razor sharp
  ctx.drawImage(o.qr, pad + qInset, pad + qInset, tile - qInset * 2, tile - qInset * 2);
  ctx.imageSmoothingEnabled = true;

  // Scan-frame corner brackets with a gentle breathing pulse
  const pulse = 0.5 + 0.5 * Math.sin(o.t * 2.6);
  const off = 6 * s + pulse * 2.5 * s;
  const len = 20 * s;
  const bx0 = pad - off, by0 = pad - off;
  const bx1 = pad + tile + off, by1 = pad + tile + off;
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3.5 * s;
  ctx.lineCap = 'round';
  ctx.globalAlpha *= 0.7 + 0.3 * pulse;
  ctx.beginPath();
  ctx.moveTo(bx0, by0 + len); ctx.lineTo(bx0, by0); ctx.lineTo(bx0 + len, by0);
  ctx.moveTo(bx1 - len, by0); ctx.lineTo(bx1, by0); ctx.lineTo(bx1, by0 + len);
  ctx.moveTo(bx0, by1 - len); ctx.lineTo(bx0, by1); ctx.lineTo(bx0 + len, by1);
  ctx.moveTo(bx1 - len, by1); ctx.lineTo(bx1, by1); ctx.lineTo(bx1, by1 - len);
  ctx.stroke();
  ctx.restore();

  // Text column
  const tx = pad + tile + 24 * s;
  const tw = w - tx - pad;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // Eyebrow with a small phone glyph
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.8 * s;
  rr(ctx, tx, pad + 3 * s, 11 * s, 17 * s, 2.5 * s);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = accent;
  ctx.font = `800 ${12.5 * s}px ${OVERLAY_FONT}`;
  ctx.letterSpacing = `${1.6 * s}px`;
  ctx.fillText('SCAN WITH YOUR PHONE', tx + 19 * s, pad + 16.5 * s, tw - 19 * s);
  ctx.letterSpacing = '0px';

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${29 * s}px ${OVERLAY_FONT}`;
  ctx.fillText(o.title || "See today's price", tx, pad + 54 * s, tw);

  ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
  ctx.font = `500 ${14.5 * s}px ${OVERLAY_FONT}`;
  ctx.fillText(o.subtitle || 'Amazon product page · affiliate link', tx, pad + 80 * s, tw);

  // Destination pill: shows exactly where the code goes
  if (o.linkLabel) {
    const pillH = 36 * s;
    const pillY = h - pad - pillH;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    rr(ctx, tx, pillY, tw, pillH, pillH / 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.lineWidth = 1 * s;
    ctx.stroke();
    drawLock(ctx, tx + 19 * s, pillY + pillH / 2, 14 * s, '#4ADE80');
    ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
    ctx.font = `600 ${14.5 * s}px ${OVERLAY_FONT}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(o.linkLabel, tx + 35 * s, pillY + pillH / 2 + 0.5 * s, tw - 48 * s);
  }

  ctx.restore();
  return h;
}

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
  overlayLayout: OverlayLayout = 'classic',
  linkLabel: string = '',
  layoutOpts: { longform?: boolean; captionTop?: number; bannerRight?: boolean } = {}
) => {
  const isPortrait = videoFormat === 'portrait';
  // Long-form retention layout: spec callouts replace the static feature stack, the QR card sits
  // above the caption zone, the subscribe banner moves to the top and the renderer draws its own
  // sectioned progress bar.
  const longform = !!layoutOpts.longform;
  
  // Apply film grain texture
  drawFilmGrain(ctx, canvas, elapsed);

  ctx.save();
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'transparent';
  
  // 1. Product feature cards (right side): glass cards with icons, one refined accent.
  if (!longform && productFeatures && productFeatures.length > 0) {
    const fScale = isPortrait ? 1.1 : canvas.height / 1080;
    const cardsW = (isPortrait ? 620 : 560) * (isPortrait ? 1 : fScale);
    drawFeatureCards(ctx, {
      x: canvas.width - cardsW - (isPortrait ? 40 : 64 * fScale),
      y: canvas.height * (isPortrait ? 0.2 : 0.2),
      width: cardsW,
      features: productFeatures,
      accent: theme.accentColor,
      elapsed,
      scale: fScale,
    });
  }

  // 2 & 4. Clean trust QR card (bottom-left). Replaces the old "HOT DEAL / SCAN TO BUY" panel.
  {
    const hasQR = !!(qrCodeImage && qrCodeImage.complete && qrCodeImage.naturalWidth > 0);
    const appear = Math.min(1, Math.max(0, (elapsed - 0.4) * 1.6));
    if (hasQR && qrCodeImage) {
      const qScale = isPortrait ? 1 : canvas.height / 1080;
      const cardW = (isPortrait ? 660 : longform ? 370 : 470) * qScale;
      const margin = 48 * qScale;
      const cardH = trustQrCardHeight(cardW);
      // Long-form landscape: bottom-left, beside the (narrow, centred) captions and clear of the shots.
      const qrY = longform && !isPortrait
        ? canvas.height - 66 * qScale - cardH
        : longform && layoutOpts.captionTop
          ? layoutOpts.captionTop - 26 * qScale - cardH
          : canvas.height - margin - cardH - (isPortrait ? 140 : 18);
      drawTrustQrCard(ctx, {
        x: margin,
        y: qrY,
        width: cardW,
        qr: qrCodeImage,
        linkLabel,
        accent: theme.accentColor,
        appear,
        t: elapsed,
        subtitle: ctaVariant?.sub && /description/i.test(ctaVariant.sub) ? 'Link also in the description' : undefined,
      });
    } else if (appear > 0) {
      // No QR: a small, tidy "link in description" chip instead of a big panel.
      ctx.save();
      ctx.globalAlpha *= appear;
      const chipW = isPortrait ? 420 : 300, chipH = isPortrait ? 64 : 48;
      const cx = 44, cy = longform && !isPortrait ? canvas.height - 66 - chipH : longform && layoutOpts.captionTop ? layoutOpts.captionTop - 26 - chipH : canvas.height - 44 - chipH - (isPortrait ? 140 : 18);
      ctx.shadowColor = 'rgba(2,6,23,0.35)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.roundRect(cx, cy, chipW, chipH, chipH / 2); ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = theme.accentColor;
      ctx.beginPath(); ctx.arc(cx + chipH / 2, cy + chipH / 2, chipH * 0.18, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0F172A';
      ctx.font = `700 ${isPortrait ? 24 : 18}px Inter, "Segoe UI", sans-serif`;
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText("Today's price: link in description", cx + chipH * 0.9, cy + chipH / 2 + 1, chipW - chipH * 1.1);
      ctx.restore();
    }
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
      // Long-form: top-right corner (clear of the product, which is centred or on the left).
      const bannerX = longform && !isPortrait && layoutOpts.bannerRight ? canvas.width - bannerW - 48 : (canvas.width - bannerW) / 2;
      const bannerY = longform ? (isPortrait ? 200 : 40) : canvas.height - (isPortrait ? 220 : 180);
      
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
      const displayName = channelName ? `@${channelName.replace(/\s+/g, '')}` : 'Join the Channel';
      ctx.fillText(displayName.toUpperCase(), bannerX + 90, bannerY + 55, btnX - (bannerX + 90) - 14); // never runs under SUBSCRIBE
      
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
  if (!longform && slideshowDuration > 0) {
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


/**
 * Creates an isolated AudioContext for rendering operations.
 */
export const createIsolatedAudioContext = async (): Promise<AudioContext> => {
  const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }
  return ctx;
};

/**
 * Safely closes an AudioContext.
 */
export const closeAudioContextSafe = async (ctx: AudioContext | null): Promise<void> => {
  if (!ctx) return;
  try {
    if (ctx.state !== 'closed') {
      await ctx.close();
    }
  } catch (e) {
    console.warn('Failed to close AudioContext:', e);
  }
};

/**
 * Converts linear volume to perceptual gain.
 */
export const getPerceptualGain = (linearVolume: number): number => {
  return Math.pow(Math.max(0, Math.min(1, linearVolume)), 2);
};

/**
 * Measures audio Blob duration.
 */
export const getAudioBlobDuration = async (audioBlob: Blob): Promise<number> => {
  const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
  try {
    const arrayBuffer = await audioBlob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    return audioBuffer.duration;
  } finally {
    try {
      await ctx.close();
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

// ── GPU / thermal helpers ────────────────────────────────────────────────────
let cachedGpuName = '';
/** The GPU the browser is actually rendering on (from WebGL), e.g. "NVIDIA GeForce RTX 3050". */
export const getGpuName = (): string => {
  if (cachedGpuName) return cachedGpuName;
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
    const raw = dbg ? String(gl!.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'unknown';
    const m = raw.match(/ANGLE \([^,]+,\s*([^(,]+)/);
    cachedGpuName = (m ? m[1] : raw).trim();
  } catch { cachedGpuName = 'unknown'; }
  return cachedGpuName;
};
export const isDedicatedGpu = (): boolean => /nvidia|geforce|rtx|gtx|radeon rx|arc a\d/i.test(getGpuName());

/**
 * Render intensity (thermal guard):
 *  - 'max':      unthrottled, no cool-down between videos.
 *  - 'balanced': unthrottled per video, short cool-down between videos (default).
 *  - 'cool':     caps rendering at 1.5x realtime (lower sustained heat/fan noise) + longer cool-down.
 */
export type RenderIntensity = 'max' | 'balanced' | 'cool';
let renderIntensity: RenderIntensity = (() => {
  try { const v = localStorage.getItem('renderIntensity'); if (v === 'max' || v === 'balanced' || v === 'cool') return v; } catch {}
  return 'balanced';
})();
export const getRenderIntensity = () => renderIntensity;

/** 'cpu' (default) or 'gpu' canvas backing for the WebCodecs renderer; override via localStorage 'renderCanvasMode'. */
export const getRenderCanvasMode = (): 'cpu' | 'gpu' => {
  try { const v = localStorage.getItem('renderCanvasMode'); if (v === 'cpu' || v === 'gpu') return v; } catch {}
  return 'gpu'; // measured faster for real renders (drawing photos/shadows on the CPU costs more)
};
export const setRenderIntensity = (v: RenderIntensity) => {
  renderIntensity = v;
  try { localStorage.setItem('renderIntensity', v); } catch {}
};
/** Seconds to rest between consecutive renders in a batch (lets the laptop shed heat). */
export const getCooldownSeconds = () => (renderIntensity === 'max' ? 0 : renderIntensity === 'cool' ? 45 : 12);

async function applyRenderPacing(frameIndex: number, fps: number, t0: number) {
  if (renderIntensity !== 'cool' || frameIndex % 30 !== 0) return;
  const maxSpeed = 1.5; // x realtime
  const targetMs = ((frameIndex + 1) / fps / maxSpeed) * 1000;
  const ahead = targetMs - (performance.now() - t0);
  if (ahead > 15) await new Promise(r => setTimeout(r, Math.min(ahead, 1000)));
}

function reportRenderStats(line: string) {
  console.log('[Render] ' + line);
  try {
    fetch('/api/client-log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tag: 'Render', message: line }) }).catch(() => {});
  } catch {}
}
export const setGlobalConcurrency = (n: number) => renderMutex.setMaxConcurrent(n);

export const renderVideoBlob = async (
  allImages: any[], 
  audioUrl: string, 
  introVideoInput: MediaInput, 
  outroVideoInput: MediaInput,
  bgMusicInput: MediaInput,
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
  _targetFps: number = 30,
  bgMusicVolume: number = 0.25
): Promise<Blob | null> => {
  // Batch mode passes channel-asset URLs; normalise everything to Blobs (404 → null).
  const [introVideo, outroVideo, bgMusic] = await Promise.all([
    resolveMediaBlob(introVideoInput),
    resolveMediaBlob(outroVideoInput),
    resolveMediaBlob(bgMusicInput),
  ]);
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

    const getVideoDuration = (file: Blob): Promise<number> => {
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
          console.error('Video chunk write error:', err);
          // CRITICAL FIX: If OPFS write fails, switch to RAM immediately
          if (opfsWritable) {
            console.warn('OPFS write failed, switching to RAM accumulation');
            try { await opfsWritable.close(); } catch {}
            opfsWritable = null;
            opfsFile = null;
          }
          if (data) chunks.push(data);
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
            const file = await opfsFile.getFile();
            resolve(file);
          } catch(e) {
            console.error('OPFS finalization failed, using RAM fallback:', e);
            if (chunks.length > 0) {
              resolve(new Blob(chunks, { type: extension }));
            } else {
              reject(new Error('OPFS failed and no RAM chunks available'));
            }
          }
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
  
  const decodeFileAudio = async (file: Blob | null) => {
    if (!file) return null;
    try {
      const buffer = await file.arrayBuffer();
      return await decodeAudioDataSafe(audioCtx, buffer);
    } catch (e) {
      console.warn("Failed to pre-decode audio for intro/outro", e);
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

  const playVideo = async (file: Blob, preDecodedAudio?: AudioBuffer | null) => {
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
            console.warn("Forcing intro/outro video end due to timeout");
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
          bgGainNode.gain.value = Math.max(0, Math.min(1, bgMusicVolume)); 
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

        drawRichOverlay(ctx!, canvas!, elapsed, timePerImage, videoFormat, productFeatures, preloadedQrImage, showSocialOverlay, duration, channelName, VIDEO_THEMES[videoThemeIndex % VIDEO_THEMES.length], ctaVariant, overlayLayout, formatLinkLabel(affiliateLink));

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
  // Live recordings have no duration/seek index; remux so they play and seek immediately.
  const recorded = await recordingPromise;
  return await finalizeRecordedVideo(recorded);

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

/**
 * Smooth WebCodecs renderer (default "cpu"/export path).
 *
 * Timeline (all boundaries snapped to whole frames so audio and video never drift):
 *   [ intro ]──xfade──[ slideshow + voiceover + ducked music ]──xfade──[ outro ]
 *
 * - Intro/outro/B-roll come from exact constant-frame-rate sequences (see frameSequence.ts),
 *   so they play at true speed with no freezes or skipped frames.
 * - Audio is decoded at the encoder's sample rate (no pitch/speed shift), with de-click fades,
 *   music fade in/out, automatic ducking under the voice, and a soft limiter.
 */
export const renderVideoWebCodecs = async (
  allImages: any[],
  audioUrl: string,
  introVideo: MediaInput,
  outroVideo: MediaInput,
  bgMusic: MediaInput,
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
  targetFps: number = 30,
  bgMusicVolume: number = 0.2,
  /** Script/sections (+ optional timings and Top-5 segments) for captions, spec callouts, section cards and rank badges. */
  longform?: LongformRenderOptions
): Promise<Blob | null> => {
  const releaseLock = await renderMutex.acquire();

  let encoderError: any = null;
  let videoEncoder: VideoEncoder | null = null;
  let audioEncoder: AudioEncoder | null = null;
  let muxer: any = null;
  let keepAliveOsc: OscillatorNode | null = null;
  const sequences: FrameSequence[] = [];
  const slideBitmaps: ImageBitmap[] = [];
  const cutoutBitmaps: ImageBitmap[] = [];
  const extraCanvases: HTMLCanvasElement[] = [];

  let canvas: HTMLCanvasElement | null = null;
  let bgCanvas1: HTMLCanvasElement | null = null;
  let bgCanvas2: HTMLCanvasElement | null = null;
  let layerCanvas: HTMLCanvasElement | null = null;

  try {
    if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') {
      throw new Error("WebCodecs is not supported in this browser. Please use 'Live Recording' instead.");
    }

    const isPortrait = videoFormat === 'portrait';
    const width = isPortrait ? 1080 : 1920;
    const height = isPortrait ? 1920 : 1080;
    const fps = targetFps === 60 ? 60 : 30;
    const VIDEO_BITRATE = fps === 60 ? 15_000_000 : 10_000_000;

    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    // Canvas backing: GPU by default (fastest drawing). Frames reach the encoder via ImageBitmap
    // snapshots, which avoids Chrome's slow VideoFrame(canvas) path. See getRenderCanvasMode().
    const cpuCanvas = getRenderCanvasMode() === 'cpu';
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: cpuCanvas });
    if (!ctx) throw new Error('Failed to get canvas context');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    onProgress(0, 'pre-processing');

    // Near-silent oscillator keeps Chrome from freezing/throttling the tab while it renders in the background.
    try {
      const liveCtx = getAudioContext();
      if (liveCtx.state === 'suspended') await liveCtx.resume().catch(() => {});
      keepAliveOsc = liveCtx.createOscillator();
      const g = liveCtx.createGain();
      g.gain.value = 0.0001;
      keepAliveOsc.connect(g);
      g.connect(liveCtx.destination);
      keepAliveOsc.start();
    } catch {}

    // ── 1. Codec selection (decides audio sample rate before we decode anything) ──
    const avcCandidates = ['avc1.640028', 'avc1.64002a', 'avc1.4d002a', 'avc1.420028', 'avc1.42001f', 'avc1.42e01f'];
    let selectedVideoCodec = '';
    let selectedHwAccel: HardwareAcceleration = 'no-preference';
    let isMP4 = false;
    let audioSampleRate = 48000;

    for (const rate of [48000, 44100]) {
      try {
        const check = await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', numberOfChannels: 2, sampleRate: rate, bitrate: 192_000 });
        if (check.supported) { audioSampleRate = rate; isMP4 = true; break; }
      } catch {}
    }
    if (isMP4) {
      isMP4 = false;
      outer: for (const codec of avcCandidates) {
        for (const hw of ['prefer-hardware', 'no-preference', 'prefer-software'] as const) {
          try {
            const check = await VideoEncoder.isConfigSupported({ codec, width, height, bitrate: VIDEO_BITRATE, framerate: fps, hardwareAcceleration: hw });
            if (check.supported) { selectedVideoCodec = codec; selectedHwAccel = hw; isMP4 = true; break outer; }
          } catch {}
        }
      }
    }
    if (!isMP4) {
      audioSampleRate = 48000; // Opus is always 48 kHz
      for (const codec of ['vp09.00.41.08', 'vp09.00.10.08', 'vp8']) {
        try {
          const check = await VideoEncoder.isConfigSupported({ codec, width, height, bitrate: VIDEO_BITRATE, framerate: fps });
          if (check.supported) { selectedVideoCodec = codec; break; }
        } catch {}
      }
      if (!selectedVideoCodec) selectedVideoCodec = 'vp09.00.41.08';
    }

    // ── 2. Resolve media + decode audio at the encoder's sample rate ──
    const [voiceBlob, introBlob, outroBlob, musicBlob] = await Promise.all([
      resolveMediaBlob(audioUrl),
      resolveMediaBlob(introVideo),
      resolveMediaBlob(outroVideo),
      resolveMediaBlob(bgMusic),
    ]);
    if (!voiceBlob) throw new Error('Voiceover audio could not be loaded');

    const trimCtx = new OfflineAudioContext(2, 1, audioSampleRate);
    const [voiceRaw, introAudio, outroAudio, musicAudio] = await Promise.all([
      decodeAudioAtRate(voiceBlob, audioSampleRate),
      decodeAudioAtRate(introBlob, audioSampleRate),
      decodeAudioAtRate(outroBlob, audioSampleRate),
      decodeAudioAtRate(musicBlob, audioSampleRate),
    ]);
    if (!voiceRaw) throw new Error('Voiceover audio could not be decoded');
    const voiceAudio = trimSilence(trimCtx as unknown as AudioContext, voiceRaw);

    // ── 3. Load product images, pre-scaled once (sharper + much cheaper per frame) ──
    const loadedImages = (await Promise.all(allImages.map(img => new Promise<HTMLImageElement | null>((resolve) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => resolve(image.width > 0 && image.height > 0 ? image : null);
      image.onerror = () => resolve(null);
      const src = typeof img === 'string' ? img : img?.src;
      if (!src) return resolve(null);
      image.src = src.startsWith('data:') || src.startsWith('blob:') ? src : `/api/proxy-image?url=${encodeURIComponent(src)}`;
    })))).map((img, i) => ({ img, i })).filter((x): x is { img: HTMLImageElement; i: number } => x.img !== null);
    // Original index into `allImages` of each loaded bitmap (failed images are dropped), so a
    // segment's imageRange keeps pointing at the right product photos.
    const bitmapSourceIndex: number[] = loadedImages.map(x => x.i);

    for (const { img } of loadedImages) {
      // Largest size the motion engine will ever draw this image at.
      const s = Math.min((width * 0.86) / img.width, (height * 0.86) / img.height) * KEN_BURNS_MAX_ZOOM;
      const rw = Math.max(1, Math.round(img.width * s));
      const rh = Math.max(1, Math.round(img.height * s));
      try {
        slideBitmaps.push(await createImageBitmap(img, { resizeWidth: rw, resizeHeight: rh, resizeQuality: 'high' }));
      } catch {
        slideBitmaps.push(await createImageBitmap(img));
      }
    }

    // Studio look: cut products out of plain white listing photos (infographics stay as cards).
    const cutouts: ({ bitmap: ImageBitmap; bounds: { x0: number; y0: number; x1: number; y1: number } } | null)[] = [];
    for (const b of slideBitmaps) {
      const cut = await makeProductCutout(b);
      cutouts.push(cut);
      if (cut) cutoutBitmaps.push(cut.bitmap);
    }
    console.log(`[Render] Studio cutouts: ${cutouts.filter(Boolean).length}/${slideBitmaps.length} product photos`);

    // ── 4. Frame-exact timeline ──
    const slideDurationRaw = voiceAudio.duration;
    const NS = Math.max(1, Math.round(slideDurationRaw * fps));
    const slideDuration = NS / fps;

    // Script timeline (captions / section cards / spec callouts), timed against the real voice.
    const timeline = buildLongformTimeline(longform, slideDuration, { samples: voiceAudio.getChannelData(0), sampleRate: voiceAudio.sampleRate });
    const specCallouts = buildSpecCallouts(
      (timeline?.sentences || []).map(x => ({ text: x.text, start: x.start, end: x.end, section: timeline!.sections.find(sec => x.start >= sec.start - 0.01 && x.start <= sec.end)?.name })),
      productFeatures,
      slideDuration
    );
    const sectionStarts = (timeline?.sections || []).map(sec => sec.start);

    // B-roll: up to 4 clips, each covering an equal share of the slideshow.
    const brollGroups = groupBrollCandidates(bgVideoUrls || [], 4);
    const brollIsMain = slideBitmaps.length === 0;
    const brollScale = brollIsMain ? 1 : 2 / 3; // B-roll behind product shots is dimmed — 720p is plenty
    const brollW = Math.round((width * brollScale) / 2) * 2;
    const brollH = Math.round((height * brollScale) / 2) * 2;
    // (B-roll clips are extracted at a fixed 20 s and loop seamlessly to fill each segment.)

    onProgress(0, 'preparing footage');
    const [introSeq, outroSeq, ...brollSeqsRaw] = await Promise.all([
      introBlob ? prepareFrameSequence(typeof introVideo === 'string' ? introVideo : introBlob, { width, height, fps, maxDuration: 60, fit: 'contain-blur' }, introBlob) : Promise.resolve(null),
      outroBlob ? prepareFrameSequence(typeof outroVideo === 'string' ? outroVideo : outroBlob, { width, height, fps, maxDuration: 60, fit: 'contain-blur' }, outroBlob) : Promise.resolve(null),
      ...brollGroups.map(async (candidates) => {
        // Highest resolution first; fall back when a variant 404s or fails to decode.
        for (const u of candidates) {
          const seq = await prepareFrameSequence(u, { width: brollW, height: brollH, fps, maxDuration: 20 /* fixed so the server cache hits across videos & channels (was per-video -> re-extracted every render) */, fit: 'cover', quality: brollIsMain ? 3 : 4, maxCache: 24 }).catch(() => null);
          if (seq && seq.frameCount > 1) return seq;
          seq?.close();
        }
        return null;
      }),
    ]);
    if (introSeq) sequences.push(introSeq);
    if (outroSeq) sequences.push(outroSeq);
    const brollSeqs = brollSeqsRaw.filter((s): s is FrameSequence => !!s && s.frameCount > 1);
    sequences.push(...brollSeqs);

    // Intro = a short brand sting (4.5 s), never a long wait before the hook. With a script the
    // video COLD-OPENS on the hook and the sting plays right after it (viewers decide in seconds).
    // Brand intros reveal the channel name near the END, so the sting is the intro's LAST 4.5 s
    // (stopping 0.5 s before its final fade): the build-up leads straight into the name, which holds.
    const INTRO_MAX_SEC = 4.5;
    const introFull = introBlob ? Math.max(introSeq?.duration || 0, introAudio?.duration || 0) : 0;
    const introDur = Math.min(introFull, INTRO_MAX_SEC);
    const introOffsetSec = introFull > INTRO_MAX_SEC + 0.5 ? introFull - 0.5 - INTRO_MAX_SEC : Math.max(0, introFull - INTRO_MAX_SEC);
    const introOffsetFrames = Math.round(introOffsetSec * fps);
    const outroDur = outroBlob ? Math.max(outroSeq?.duration || 0, outroAudio?.duration || 0) : 0;
    const NI = Math.round(introDur * fps);
    const NO = Math.round(outroDur * fps);
    const totalFrames = NI + NS + NO;
    const XF_INTRO = NI > 0 ? Math.min(Math.round(fps * 0.4), Math.floor(NI / 4)) : 0;
    const XF_OUTRO = NO > 0 ? Math.min(Math.round(fps * 0.5), Math.floor(NO / 4)) : 0;
    const hookSection = timeline?.sections[0] && !timeline.sections[0].label && timeline.sections.length > 1 ? timeline.sections[1].start : 0;
    const coldOpen = NI > 0 && hookSection >= 3 && hookSection <= 30;
    /** Frame where the intro starts (0 = classic intro first). */
    const HF = coldOpen ? Math.min(NS - 1, Math.round(hookSection * fps)) : 0;
    const introStartSec = HF / fps;
    /** Voice/slideshow time -> position in the final video (seconds). */
    const toVideoSec = (v: number) => (v < introStartSec ? v : v + NI / fps);

    // ── 5. Audio master mix ──
    const sr = audioSampleRate;
    const masterLength = Math.max(1, Math.ceil((totalFrames / fps) * sr));
    const masterL = new Float32Array(masterLength);
    const masterR = new Float32Array(masterLength);
    const introStartSample = Math.round(introStartSec * sr);
    const introSamples = Math.round((NI / fps) * sr);
    const outroStartSample = Math.round(((NI + NS) / fps) * sr);

    /** Mix src[srcStart, srcStart+len) into the master at `offset`, with de-click (and optional fade-out). */
    const mixIn = (src: AudioBuffer | null, offset: number, maxLen: number, gain = 1, srcStart = 0, fadeOutSec = 0) => {
      if (!src) return;
      const L = src.getChannelData(0);
      const R = src.getChannelData(src.numberOfChannels > 1 ? 1 : 0);
      const n = Math.max(0, Math.min(src.length - srcStart, maxLen, masterLength - offset));
      const fade = Math.min(Math.round(sr * 0.015), Math.floor(n / 2)); // 15 ms de-click
      const fo = Math.min(n, Math.round(sr * fadeOutSec));
      for (let i = 0; i < n; i++) {
        let g = gain;
        if (i < fade) g *= i / fade;
        else if (i > n - fade) g *= (n - i) / fade;
        if (fo > 0 && i > n - fo) g *= (n - i) / fo;
        masterL[offset + i] += L[srcStart + i] * g;
        masterR[offset + i] += R[srcStart + i] * g;
      }
    };

    // Voice is split around the intro sting when cold-opening (hook -> sting -> rest).
    mixIn(introAudio, introStartSample, introSamples, 1, Math.round(introOffsetSec * sr), introFull > introDur ? 0.45 : 0);
    if (coldOpen) {
      mixIn(voiceAudio, 0, introStartSample);
      mixIn(voiceAudio, introStartSample + introSamples, outroStartSample - introStartSample - introSamples, 1, introStartSample);
    } else {
      mixIn(voiceAudio, introSamples, outroStartSample - introSamples);
    }
    mixIn(outroAudio, outroStartSample, masterLength - outroStartSample);

    // Sound design: soft whoosh on section changes and around the sting, a tick when a spec card appears.
    {
      const at = (videoSec: number) => Math.round(videoSec * sr);
      for (const st of sectionStarts.slice(1)) mixWhoosh(masterL, masterR, at(toVideoSec(st)) - Math.round(sr * 0.28), sr, 0.045);
      if (NI > 0 && coldOpen) { mixWhoosh(masterL, masterR, introStartSample - Math.round(sr * 0.3), sr, 0.05); mixWhoosh(masterL, masterR, introStartSample + introSamples - Math.round(sr * 0.3), sr, 0.045); }
      if (timeline) for (const c of specCallouts) mixTick(masterL, masterR, at(toVideoSec(c.start)) + Math.round(sr * 0.05), sr, 0.035);
    }

    if (musicAudio && bgMusicVolume > 0) {
      // Voice envelope (10 ms blocks) → smooth ducking curve so music never fights the narration.
      const vL = voiceAudio.getChannelData(0);
      const block = Math.round(sr * 0.01);
      const nBlocks = Math.ceil(voiceAudio.length / block);
      const duck = new Float32Array(nBlocks);
      let env = 0;
      for (let b = 0; b < nBlocks; b++) {
        let sum = 0;
        const s0 = b * block, s1 = Math.min(voiceAudio.length, s0 + block);
        for (let i = s0; i < s1; i++) sum += vL[i] * vL[i];
        const active = Math.sqrt(sum / Math.max(1, s1 - s0)) > 0.02 ? 1 : 0;
        env = active > env ? env + (active - env) * 0.35 : env + (active - env) * 0.04; // fast attack, slow release
        duck[b] = env;
      }
      const mL = musicAudio.getChannelData(0);
      const mR = musicAudio.getChannelData(musicAudio.numberOfChannels > 1 ? 1 : 0);
      const mLen = musicAudio.length;
      // Music runs under the whole programme (not under the intro sting, which has its own audio).
      const musicStart = coldOpen ? 0 : introSamples;
      const span = outroStartSample - musicStart;
      const fadeIn = Math.round(sr * 1.5);
      const fadeOut = Math.min(Math.round(sr * 3), Math.floor(span / 3));
      const gapFade = Math.round(sr * 0.3);
      const base = Math.max(0, Math.min(1, bgMusicVolume));
      for (let i = 0; i < span; i++) {
        const m = musicStart + i;
        let gate = 1;
        if (coldOpen && introSamples > 0) {
          if (m >= introStartSample && m < introStartSample + introSamples) continue;
          const dIn = introStartSample - m, dOut = m - (introStartSample + introSamples);
          if (dIn > 0 && dIn < gapFade) gate = dIn / gapFade;
          if (dOut >= 0 && dOut < gapFade) gate = dOut / gapFade;
        }
        const v = coldOpen && m >= introStartSample + introSamples ? m - introSamples : (coldOpen ? m : m - introSamples);
        let g = gate * base * (1 - 0.55 * duck[Math.max(0, Math.min(nBlocks - 1, Math.floor(v / block)))]);
        if (i < fadeIn) g *= i / fadeIn;
        if (i > span - fadeOut) g *= (span - i) / fadeOut;
        const mi = i % mLen;
        masterL[m] += mL[mi] * g;
        masterR[m] += mR[mi] * g;
      }
    }

    // Soft limiter: transparent below 0.8, smooth knee up to a -1 dBFS ceiling
    // (headroom so AAC encoding never overshoots into clipping).
    const limit = (x: number) => {
      const a = Math.abs(x);
      if (a <= 0.8) return x;
      return Math.sign(x) * (0.8 + 0.09 * Math.tanh((a - 0.8) / 0.09));
    };
    for (let i = 0; i < masterLength; i++) {
      masterL[i] = limit(masterL[i]);
      masterR[i] = limit(masterR[i]);
    }

    // ── 6. Encoders + muxer ──
    let muxerTarget: any;
    if (isMP4) {
      muxerTarget = directStream ? new MP4FileTarget(directStream as any) : new MP4Target();
      muxer = new MP4Muxer({
        target: muxerTarget,
        video: { codec: 'avc', width, height, frameRate: fps },
        audio: { codec: 'aac', sampleRate: audioSampleRate, numberOfChannels: 2 },
        fastStart: 'in-memory',
        firstTimestampBehavior: 'offset',
      });
    } else {
      muxerTarget = directStream ? new WebMFileTarget(directStream as any) : new WebMTarget();
      muxer = new WebMMuxer({
        target: muxerTarget,
        video: { codec: 'V_VP9', width, height, frameRate: fps },
        audio: { codec: 'A_OPUS', sampleRate: audioSampleRate, numberOfChannels: 2 },
        firstTimestampBehavior: 'offset',
      });
    }

    videoEncoder = new VideoEncoder({
      output: (chunk, metadata) => muxer.addVideoChunk(chunk, metadata),
      error: (e) => { console.error('VideoEncoder error:', e); encoderError = e; },
    });
    videoEncoder.configure({
      codec: selectedVideoCodec,
      width,
      height,
      bitrate: VIDEO_BITRATE,
      framerate: fps,
      latencyMode: 'quality',
      hardwareAcceleration: selectedHwAccel,
      ...(isMP4 ? { avc: { format: 'avc' as const } } : {}),
    });

    audioEncoder = new AudioEncoder({
      output: (chunk, metadata) => muxer.addAudioChunk(chunk, metadata),
      error: (e) => { console.error('AudioEncoder error:', e); encoderError = e; },
    });
    audioEncoder.configure({
      codec: isMP4 ? 'mp4a.40.2' : 'opus',
      numberOfChannels: 2,
      sampleRate: audioSampleRate,
      bitrate: 192_000,
    });

    // ── 7. Overlay assets ──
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
    const theme = VIDEO_THEMES[videoThemeIndex % VIDEO_THEMES.length];
    // Studio light colour = channel accent; light position/floor vary per product (no single template look).
    let studioSeed = 0;
    for (const ch of `${channelName}|${affiliateLink}|${slideBitmaps.length}`) studioSeed = (studioSeed * 31 + ch.charCodeAt(0)) | 0;
    const studio = studioStyle(refinedAccent(theme.accentColor), studioSeed);

    // Blurred-image backgrounds (used when there is no B-roll)
    bgCanvas1 = document.createElement('canvas');
    bgCanvas1.width = width; bgCanvas1.height = height;
    bgCanvas2 = document.createElement('canvas');
    bgCanvas2.width = width; bgCanvas2.height = height;
    layerCanvas = document.createElement('canvas');
    layerCanvas.width = width; layerCanvas.height = height;
    const layerCtx = layerCanvas.getContext('2d', { willReadFrequently: cpuCanvas });
    if (layerCtx) { layerCtx.imageSmoothingEnabled = true; layerCtx.imageSmoothingQuality = 'high'; }
    const bgCtx1 = bgCanvas1.getContext('2d', { alpha: false, willReadFrequently: cpuCanvas })!;
    const bgCtx2 = bgCanvas2.getContext('2d', { alpha: false, willReadFrequently: cpuCanvas })!;
    let cachedBg1: ImageBitmap | null = null;
    let cachedBg2: ImageBitmap | null = null;
    const paintBlurBg = (bctx: CanvasRenderingContext2D, img: ImageBitmap) => {
      bctx.fillStyle = '#18181b';
      bctx.fillRect(0, 0, width, height);
      bctx.filter = 'blur(28px) brightness(0.35)';
      const s = Math.max(width / img.width, height / img.height) * 1.1;
      bctx.drawImage(img, (width - img.width * s) / 2, (height - img.height * s) / 2, img.width * s, img.height * s);
      bctx.filter = 'none';
    };

    // ── 8. Frame composition ──
    // ~2.25 s per scene (retention: a visual change every 2-2.5 s), with varied camera moves and
    // split screens wherever an image would otherwise repeat back-to-back.
    const timePerImage = 2.25;
    const fadeDuration = 0.4;
    const shots: Shot[] = (() => {
      const count = Math.ceil(slideDuration / timePerImage) + 2;
      const ranged = (longform?.segments || []).filter(sg => sg.imageRange && Number.isFinite(sg.start) && Number.isFinite(sg.end) && sg.end > sg.start);
      if (ranged.length === 0) return planShots(slideBitmaps.length, count);
      // Each shot uses the image pool of the segment playing at its midpoint; runs of shots with the
      // same pool are planned together (no repeats, split screens) and mapped back to bitmap indices.
      const allIdx = slideBitmaps.map((_, b) => b);
      const poolFor = (t: number): { key: string; idx: number[] } => {
        const sg = ranged.find(x => t >= x.start && t < x.end);
        if (!sg) return { key: 'all', idx: allIdx };
        const { from, to } = sg.imageRange!;
        const idx = allIdx.filter(b => bitmapSourceIndex[b] >= from && bitmapSourceIndex[b] < to);
        return idx.length ? { key: `${from}-${to}`, idx } : { key: 'all', idx: allIdx }; // no loadable images in range
      };
      const out: Shot[] = [];
      let k = 0;
      while (k < count) {
        const pool = poolFor((k + 0.5) * timePerImage);
        let end = k + 1;
        while (end < count && poolFor((end + 0.5) * timePerImage).key === pool.key) end++;
        for (const sh of planShots(pool.idx.length, end - k)) {
          out.push(sh.b === undefined ? { a: pool.idx[sh.a] } : { a: pool.idx[sh.a], b: pool.idx[sh.b] });
        }
        k = end;
      }
      return out;
    })();
    const captionTop = timeline?.captions ? captionZoneTop(width, height) : height - 40;
    // Single shots sit a little higher so the caption box covers less of the product.
    const shotArea: KenBurnsRect = { x: 0, y: 0, w: width, h: isPortrait ? height * 0.8 : Math.max(height * 0.8, captionTop + 40) };
    const splitArea: KenBurnsRect = isPortrait
      ? { x: width * 0.05, y: height * 0.1, w: width * 0.9, h: height * 0.62 }
      : { x: width * 0.04, y: height * 0.07, w: width * 0.92, h: Math.min(height * 0.76, captionTop - height * 0.07 - 18) };
    const SPLIT_GAP = Math.round(width * 0.018);
    const splitPanels: KenBurnsRect[] = isPortrait
      ? [{ x: splitArea.x, y: splitArea.y, w: splitArea.w, h: (splitArea.h - SPLIT_GAP) / 2 }, { x: splitArea.x, y: splitArea.y + (splitArea.h + SPLIT_GAP) / 2, w: splitArea.w, h: (splitArea.h - SPLIT_GAP) / 2 }]
      : [{ x: splitArea.x, y: splitArea.y, w: (splitArea.w - SPLIT_GAP) / 2, h: splitArea.h }, { x: splitArea.x + (splitArea.w + SPLIT_GAP) / 2, y: splitArea.y, w: (splitArea.w - SPLIT_GAP) / 2, h: splitArea.h }];

    // ── Editorial layer: spec showcases, verdict board, chapter bumpers, hook title ──
    const sectionOf = (t: number) => timeline?.sections.find(sec => t >= sec.start - 0.01 && t <= sec.end + 0.01)?.name || '';
    // Chapter bumpers own the screen for ~1.55 s; anything that starts under one waits until it ends.
    const BUMPER_SEC = 1.55;
    const bumperStarts = timeline
      ? [...timeline.sections.filter(sec => sec.label && sec.start > 1).map(sec => sec.start), ...timeline.segments.filter(sg => sg.title && sg.start > 1).map(sg => sg.start)]
      : [];
    const afterBumper = (t: number) => {
      const b = bumperStarts.find(bs => t >= bs - 0.2 && t < bs + BUMPER_SEC);
      return b !== undefined ? b + BUMPER_SEC - 0.1 : t;
    };
    const showcase: ShowcaseItem[] = timeline
      ? specCallouts
        .map(c => ({ value: c.value, label: c.label, start: afterBumper(c.start), end: c.end, tone: /drawback|limit|downside|honest|con\b/i.test(sectionOf(c.start + 0.05)) ? 'tradeoff' as const : 'spec' as const }))
        .filter(c => c.end - c.start >= 1.2)
      : [];
    const verdictSec = timeline?.sections.find(sec => /verdict|should you buy|which one/i.test(sec.name));
    const buySkip = verdictSec && timeline
      ? extractBuySkip(timeline.sentences.filter(x => x.start >= verdictSec.start - 0.01 && x.start <= verdictSec.end).map(x => x.text))
      : { buy: '', skip: '' };
    const verdictWin = verdictSec && (buySkip.buy || buySkip.skip) ? { start: afterBumper(verdictSec.start + 0.2), end: verdictSec.end } : null;
    // While a spec or the verdict is on screen, the product glides into the left 56% of the frame.
    const sideAmount = (t: number) => {
      let a = 0;
      for (const it of showcase) if (t >= it.start - 0.1 && t <= it.end + 0.5) a = Math.max(a, envelope(t, it.start, it.end, 0.45, 0.45));
      if (verdictWin) a = Math.max(a, envelope(t, verdictWin.start, verdictWin.end, 0.5, 0.45));
      return isPortrait ? 0 : a;
    };
    const sideArea: KenBurnsRect = { x: 0, y: shotArea.y, w: width * 0.56, h: shotArea.h };
    const areaAt = (side: number): KenBurnsRect => side <= 0 ? shotArea : {
      x: shotArea.x + (sideArea.x - shotArea.x) * side,
      y: shotArea.y,
      w: shotArea.w + (sideArea.w - shotArea.w) * side,
      h: shotArea.h,
    };
    const bumpers: { title: string; eyebrow: string; start: number }[] = [];
    if (timeline) {
      const titled = timeline.sections.filter(sec => sec.label && sec.start > 1);
      titled.forEach((sec, i) => bumpers.push({ title: sec.label!, eyebrow: `Part ${i + 1}`, start: sec.start }));
      for (const seg of timeline.segments) if (seg.title && seg.start > 1) bumpers.push({ title: seg.title, eyebrow: seg.rank ? `Number ${seg.rank}` : 'Next up', start: seg.start });
    }
    const hookName = (longform?.productName || '').trim();
    const hookSub = (longform?.productSub || 'Honest review').trim();
    const reflCanvas = document.createElement('canvas'); reflCanvas.width = width; reflCanvas.height = height;
    const glintCanvas = document.createElement('canvas'); glintCanvas.width = width; glintCanvas.height = height;
    extraCanvases.push(reflCanvas, glintCanvas);
    let frameSide = 0; // side amount of the frame being drawn (set in drawSlideshow)

    /**
     * Paint one shot (single image or split pair) with its camera move. Cut-out products stand on the
     * studio floor with a contact shadow (drawn on `shadowCtx`, so dissolves can weight it) and a
     * floor reflection; other photos are shown as rounded cards. In the side layout a split shot
     * shows only its first image.
     */
    const paintShot = (c: CanvasRenderingContext2D, shot: Shot, index: number, t: number, shadowCtx?: CanvasRenderingContext2D, shadowAlpha = 1, glint = false) => {
      const a = slideBitmaps[shot.a];
      if (shot.b === undefined || !slideBitmaps[shot.b] || frameSide > 0.05) {
        const r = getKenBurnsTransform(index, t, timePerImage, width, height, a.width / KEN_BURNS_MAX_ZOOM, a.height / KEN_BURNS_MAX_ZOOM, areaAt(frameSide));
        const cut = cutouts[shot.a];
        if (cut) {
          const b = cut.bounds;
          if (shadowCtx) drawContactShadow(shadowCtx, r.x + r.w * (b.x0 + b.x1) / 2, r.y + r.h * b.y1, r.w * (b.x1 - b.x0), shadowAlpha);
          c.save();
          c.shadowBlur = 0; c.shadowColor = 'transparent'; c.shadowOffsetY = 0;
          drawFloorReflection(c, reflCanvas, cut.bitmap, r, b.y1, 0.2);
          c.restore();
          c.drawImage(cut.bitmap, r.x, r.y, r.w, r.h);
          // A light sweep across the product on every third hero shot (commercial-style glint).
          if (glint && index % 3 === 0) {
            c.save();
            c.shadowBlur = 0; c.shadowColor = 'transparent'; c.shadowOffsetY = 0;
            drawProductGlint(c, glintCanvas, cut.bitmap, r, (t - 0.3) / 1.1);
            c.restore();
          }
        } else {
          c.save();
          c.beginPath();
          c.roundRect(r.x, r.y, r.w, r.h, Math.round(Math.min(r.w, r.h) * 0.025));
          c.clip();
          c.drawImage(a, r.x, r.y, r.w, r.h);
          c.restore();
        }
        return;
      }
      const imgs = [a, slideBitmaps[shot.b]];
      splitPanels.forEach((pnl, k) => {
        const bmp = imgs[k];
        c.save();
        c.beginPath();
        c.roundRect(pnl.x, pnl.y, pnl.w, pnl.h, 22);
        c.fillStyle = '#FFFFFF'; // listing photos are white-background: a white panel makes them read as one card
        c.fill();
        c.clip();
        const inner = { x: pnl.x + pnl.w * 0.03, y: pnl.y + pnl.h * 0.03, w: pnl.w * 0.94, h: pnl.h * 0.94 };
        const r = getKenBurnsTransform(index * 2 + k + 7, t, timePerImage, width, height, bmp.width / KEN_BURNS_MAX_ZOOM, bmp.height / KEN_BURNS_MAX_ZOOM, inner);
        c.drawImage(bmp, r.x, r.y, r.w, r.h);
        c.restore();
      });
    };

    /** Frames needed from a looping clip at local time t, with a crossfaded loop seam. */
    const loopLayers = (seq: FrameSequence, t: number): { idx: number; alpha: number }[] => {
      const L = seq.frameCount;
      const n = Math.max(0, Math.floor(t * fps + 1e-6));
      if (n < L && L < fps * 2) return [{ idx: n, alpha: 1 }];
      const X = Math.max(1, Math.min(Math.round(fps * 0.8), Math.floor(L / 3)));
      const P = Math.max(1, L - X);
      if (n < P) return [{ idx: n, alpha: 1 }];
      const pass = Math.floor(n / P);
      const m = n % P;
      if (pass > 0 && m < X) {
        return [{ idx: m, alpha: 1 }, { idx: P + m, alpha: 1 - (m + 1) / (X + 1) }];
      }
      return [{ idx: m, alpha: 1 }];
    };

    const brollLayers = (elapsed: number): { seq: FrameSequence; idx: number; alpha: number }[] => {
      if (brollSeqs.length === 0) return [];
      const seg = slideDuration / brollSeqs.length;
      const c = Math.min(brollSeqs.length - 1, Math.floor(elapsed / seg));
      const local = elapsed - c * seg;
      const layers = loopLayers(brollSeqs[c], local).map(l => ({ seq: brollSeqs[c], ...l }));
      const CF = 0.8;
      if (c > 0 && local < CF) {
        // Crossfade from the previous clip, which keeps playing underneath.
        const prev = brollSeqs[c - 1];
        const a = easeInOutSine(local / CF);
        const prevLayers = loopLayers(prev, local + seg).map(l => ({ seq: prev, ...l }));
        // previous at full, current fading in on top
        return [...prevLayers, ...layers.map(l => ({ ...l, alpha: l.alpha * a }))];
      }
      return layers;
    };

    const drawBitmapCover = (bmp: ImageBitmap, alpha: number) => {
      ctx.globalAlpha = alpha;
      ctx.drawImage(bmp, 0, 0, width, height);
      ctx.globalAlpha = 1;
    };

    const ensureSlideshow = async (elapsed: number) => {
      const layers = brollLayers(elapsed);
      const bySeq = new Map<FrameSequence, number[]>();
      layers.forEach(l => bySeq.set(l.seq, [...(bySeq.get(l.seq) || []), l.idx]));
      await Promise.all([...bySeq.entries()].map(([s, ids]) => s.ensure(ids)));
      return layers;
    };

    const drawSlideshow = (elapsed: number, layers: { seq: FrameSequence; idx: number; alpha: number }[]) => {
      ctx.globalAlpha = 1;
      ctx.filter = 'none';
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';

      const n = shots.length;
      const slideIdx = Math.floor(elapsed / timePerImage);
      const timeIntoSlide = elapsed - slideIdx * timePerImage;
      const shot = n > 0 ? shots[Math.min(slideIdx, n - 1)] : null;
      const nextShot = n > 1 && slideBitmaps.length > 1 ? shots[Math.min(slideIdx + 1, n - 1)] : null;
      const img = shot ? slideBitmaps[shot.a] : null;
      const nextImg = nextShot ? slideBitmaps[nextShot.a] : null;
      const inFade = !!nextShot && timeIntoSlide >= timePerImage - fadeDuration && elapsed + (timePerImage - timeIntoSlide) < slideDuration;
      const fadeA = inFade ? easeInOutSine((timeIntoSlide - (timePerImage - fadeDuration)) / fadeDuration) : 0;

      // Background
      if (layers.length > 0) {
        for (const l of layers) {
          const bmp = l.seq.get(l.idx);
          if (bmp) drawBitmapCover(bmp, l.alpha);
        }
        ctx.fillStyle = brollIsMain ? 'rgba(0,0,0,0.12)' : 'rgba(0,0,0,0.38)';
        ctx.fillRect(0, 0, width, height);
      } else if (img) {
        // Lit studio set (channel accent, varied per video) with slow light rays and bokeh.
        drawStudioBackdrop(ctx, width, height, studio, elapsed);
        drawLightRays(ctx, width, height, elapsed, studio.lightX);
        drawBokeh(ctx, width, height, elapsed, studio.accent, studioSeed & 0xffff);
      } else {
        ctx.fillStyle = '#0b0f19';
        ctx.fillRect(0, 0, width, height);
      }

      frameSide = timeline ? sideAmount(elapsed) : 0;

      // Product shot(s) with continuous camera motion + cross-dissolve
      if (shot && img && inFade && nextShot && layerCtx) {
        // True dissolve: out*(1-a) + in*a, composed on a transparent layer so the outgoing
        // shot's edges also fade instead of vanishing in a single frame.
        layerCtx.globalCompositeOperation = 'source-over';
        layerCtx.globalAlpha = 1;
        layerCtx.clearRect(0, 0, width, height);
        layerCtx.globalAlpha = 1 - fadeA;
        paintShot(layerCtx, shot, slideIdx, timeIntoSlide, ctx, 1 - fadeA);
        layerCtx.globalCompositeOperation = 'lighter';
        layerCtx.globalAlpha = fadeA;
        paintShot(layerCtx, nextShot, slideIdx + 1, 0, ctx, fadeA);
        layerCtx.globalCompositeOperation = 'source-over';
        layerCtx.globalAlpha = 1;
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = 28;
        ctx.shadowOffsetY = 8;
        ctx.drawImage(layerCanvas!, 0, 0);
        ctx.restore();
      } else if (shot && img) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = 28;
        ctx.shadowOffsetY = 8;
        paintShot(ctx, shot, slideIdx, timeIntoSlide, ctx, 1, true);
        ctx.restore();
      }

      drawRichOverlay(ctx, canvas!, elapsed, timePerImage, videoFormat, [], preloadedQrImage, showSocialOverlay, slideDuration, channelName, theme, ctaVariant, overlayLayout, formatLinkLabel(affiliateLink), { longform: true, captionTop, bannerRight: !timeline?.segments.some(sg => sg.rank) });
      const accent = refinedAccent(theme.accentColor);
      if (timeline && !isPortrait) {
        // Kinetic spec typography / verdict board in the right column (product is on the left).
        const item = showcase.find(it => elapsed >= it.start && elapsed <= it.end);
        if (item) drawSpecShowcase(ctx, width, height, item, elapsed, accent, (x, y, size, color) => drawFeatureIcon(ctx, pickFeatureIcon(`${item.value} ${item.label}`), x, y, size, color));
        if (verdictWin) drawVerdictBoard(ctx, width, height, buySkip.buy, buySkip.skip, elapsed, verdictWin.start, verdictWin.end);
      } else {
        drawSpecCallout(ctx, width, height, specCallouts, elapsed, theme.accentColor);
      }
      if (timeline) {
        drawRankBadge(ctx, width, height, timeline, elapsed, accent);
        for (const b of bumpers) drawChapterBumper(ctx, width, height, b.title, b.eyebrow, elapsed, b.start, accent);
        if (hookName) drawHookTitle(ctx, width, height, hookName, hookSub, elapsed, accent, Math.min(3.6, introStartSec > 0 ? introStartSec - 0.4 : 3.6));
        drawLongformCaptions(ctx, width, height, timeline, elapsed, '#FDE047', coldOpen ? introStartSec : undefined);
      }
      drawLongformProgressBar(ctx, width, height, elapsed, slideDuration, accent, sectionStarts);
    };

    // ── 9. Encode loop ──
    onProgress(0, 'rendering');
    const AUDIO_CHUNK = 1024;
    const totalAudioChunks = Math.ceil(masterLength / AUDIO_CHUNK);
    let sentAudio = 0;
    const sendAudioChunk = (k: number) => {
      const s0 = k * AUDIO_CHUNK;
      const s1 = Math.min(s0 + AUDIO_CHUNK, masterLength);
      const count = s1 - s0;
      if (count <= 0) return;
      // Planar f32: one copy, no interleave loop.
      const planar = new Float32Array(count * 2);
      planar.set(masterL.subarray(s0, s1), 0);
      planar.set(masterR.subarray(s0, s1), count);
      const ad = new AudioData({
        format: 'f32-planar',
        sampleRate: audioSampleRate,
        numberOfFrames: count,
        numberOfChannels: 2,
        timestamp: Math.round((s0 / audioSampleRate) * 1_000_000),
        data: planar,
      });
      audioEncoder!.encode(ad);
      ad.close();
    };

    const waitForEncoder = async () => {
      while ((videoEncoder!.encodeQueueSize > 12 || audioEncoder!.encodeQueueSize > 48) && !encoderError) {
        await new Promise<void>((resolve) => {
          let done = false;
          const finish = () => { if (!done) { done = true; resolve(); } };
          try { videoEncoder!.addEventListener('dequeue', finish, { once: true } as any); } catch {}
          yieldToEventLoop().then(() => setTimeout(finish, 4));
        });
      }
    };

    const frameDurationUs = Math.round(1_000_000 / fps);
    const finalSlideElapsed = Math.max(0, slideDuration - 1 / fps);

    // Performance accounting (printed to the server terminal when the render finishes).
    const perf = { io: 0, draw: 0, submit: 0, encWait: 0, t0: performance.now() };
    const io = async <T,>(p: Promise<T>): Promise<T> => { const t = performance.now(); const r = await p; perf.io += performance.now() - t; return r; };
    const ensureSlideshowTimed = (e: number) => io(ensureSlideshow(e));

    for (let i = 0; i < totalFrames; i++) {
      if (encoderError) throw encoderError;
      const tFrame = performance.now();
      const ioBefore = perf.io;

      if (i >= HF && i < HF + NI) {
        // INTRO STING (after the hook when cold-opening): dissolves in from and out to the slideshow.
        const k = i - HF;
        const kSrc = k + introOffsetFrames; // frame inside the intro file (sting = its last 4.5 s)
        if (introSeq) await io(introSeq.ensure([Math.min(kSrc, Math.max(0, introSeq.frameCount - 1))]));
        const aIn = coldOpen && k < XF_INTRO ? easeInOutSine((k + 1) / (XF_INTRO + 1)) : 1;
        const aOut = k >= NI - XF_INTRO ? 1 - easeInOutSine((k - (NI - XF_INTRO) + 1) / (XF_INTRO + 1)) : 1;
        const introAlpha = Math.min(aIn, aOut);
        if (introAlpha < 1) {
          const layers = await ensureSlideshowTimed(introStartSec);
          drawSlideshow(introStartSec, layers);
        }
        const bmp = introSeq?.get(Math.min(kSrc, Math.max(0, (introSeq?.frameCount || 1) - 1)));
        if (bmp) drawBitmapCover(bmp, introAlpha);
        else if (introAlpha === 1) drawAutoIntro(ctx, canvas, k / fps, channelName, videoFormat);
      } else if (i < NI + NS) {
        const elapsed = (i < HF ? i : i - NI) / fps;
        const layers = await ensureSlideshowTimed(elapsed);
        drawSlideshow(elapsed, layers);
      } else {
        // OUTRO (dissolving in over the last slideshow frame)
        const o = i - NI - NS;
        if (outroSeq) await io(outroSeq.ensure([o]));
        let outroAlpha = 1;
        if (XF_OUTRO > 0 && o < XF_OUTRO) {
          const layers = await ensureSlideshowTimed(finalSlideElapsed);
          drawSlideshow(finalSlideElapsed, layers);
          outroAlpha = easeInOutSine((o + 1) / (XF_OUTRO + 1));
        }
        const bmp = outroSeq?.get(o);
        if (bmp) drawBitmapCover(bmp, outroAlpha);
        else if (outroAlpha === 1) { ctx.fillStyle = '#0b0f19'; ctx.fillRect(0, 0, width, height); }
      }

      const tDrawn = performance.now();
      perf.draw += (tDrawn - tFrame) - (perf.io - ioBefore);
      // Snapshot the canvas into an ImageBitmap and encode THAT. Measured on this laptop:
      // VideoFrame(canvas) stalls Chrome's GPU->encoder path to ~18 fps under sustained load,
      // while VideoFrame(ImageBitmap) holds ~144 fps for thousands of frames.
      const snapshot = await createImageBitmap(canvas);
      const frame = new VideoFrame(snapshot, { timestamp: i * frameDurationUs, duration: frameDurationUs });
      videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
      snapshot.close();

      const targetAudio = Math.min(totalAudioChunks, Math.ceil(((i + 1) / totalFrames) * totalAudioChunks));
      while (sentAudio < targetAudio) sendAudioChunk(sentAudio++);
      const tSubmitted = performance.now();
      perf.submit += tSubmitted - tDrawn;

      await waitForEncoder();
      perf.encWait += performance.now() - tSubmitted;
      await applyRenderPacing(i, fps, perf.t0);

      if (i % 15 === 0 || i === totalFrames - 1) {
        onProgress(Math.round((i / totalFrames) * 100), 'rendering');
        await yieldToEventLoop();
      }
    }
    while (sentAudio < totalAudioChunks) sendAudioChunk(sentAudio++);

    if (encoderError) throw encoderError;
    onProgress(100, 'finalizing');
    {
      const wall = (performance.now() - perf.t0) / 1000;
      const pct = (ms: number) => `${Math.round((ms / 1000 / Math.max(wall, 0.001)) * 100)}%`;
      reportRenderStats(
        `${totalFrames} frames (${(totalFrames / fps).toFixed(0)}s video) in ${wall.toFixed(0)}s = ${(totalFrames / wall).toFixed(1)} fps (${((totalFrames / fps) / wall).toFixed(2)}x realtime) | ` +
        `drawing ${pct(perf.draw)}, frame loading ${pct(perf.io)}, encode submit ${pct(perf.submit)}, waiting on encoder ${pct(perf.encWait)} | ` +
        `encoder ${selectedVideoCodec} (${selectedHwAccel}) | canvas: ${cpuCanvas ? 'cpu' : 'gpu'} | GPU: ${getGpuName()} | intensity: ${renderIntensity}`
      );
    }

    const flushWithTimeout = (p: Promise<void>, label: string, ms = 60000) => Promise.race([
      p,
      new Promise<void>((_, reject) => setTimeout(() => reject(new Error(`${label} flush timed out after ${ms / 1000}s`)), ms)),
    ]);
    await Promise.all([
      flushWithTimeout(videoEncoder.flush(), 'VideoEncoder'),
      flushWithTimeout(audioEncoder.flush(), 'AudioEncoder'),
    ]);
    muxer.finalize();

    if (directStream) return null;
    return new Blob([muxerTarget.buffer], { type: isMP4 ? 'video/mp4' : 'video/webm' });
  } catch (err: any) {
    console.error('WebCodecs Export Error:', err);
    throw err;
  } finally {
    if (keepAliveOsc) { try { keepAliveOsc.stop(); keepAliveOsc.disconnect(); } catch {} }
    sequences.forEach(s => { try { s.close(); } catch {} });
    slideBitmaps.forEach(b => { try { b.close(); } catch {} });
    cutoutBitmaps.forEach(b => { try { b.close(); } catch {} });
    extraCanvases.forEach(c => { c.width = 0; c.height = 0; });
    if (videoEncoder && videoEncoder.state !== 'closed') { try { videoEncoder.close(); } catch {} }
    if (audioEncoder && audioEncoder.state !== 'closed') { try { audioEncoder.close(); } catch {} }
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    if (bgCanvas1) { bgCanvas1.width = 0; bgCanvas1.height = 0; }
    if (bgCanvas2) { bgCanvas2.width = 0; bgCanvas2.height = 0; }
    if (layerCanvas) { layerCanvas.width = 0; layerCanvas.height = 0; }
    releaseLock();
  }
};
