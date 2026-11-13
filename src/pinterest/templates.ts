/**
 * BelleBliss visual templates.
 *
 * Every template is a self-contained HTML page (1080×1920 video, 1000×1500 static) built from CSS
 * animations. The renderer pauses every animation (and any <video> clip) and seeks them frame by
 * frame, so output is deterministic and frame-perfect.
 *
 * Design rules (what makes women stop scrolling on Pinterest, and what stops it looking "AI made"):
 *  - editorial/moodboard feel, not an ad: soft palettes, serif headlines, air;
 *  - pacing follows a warm female voiceover: each scene lasts as long as its spoken line, with captions;
 *  - human texture: handheld camera drift, film grain, warm grade, vignette, light leaks, hand-drawn
 *    doodles, marker highlights, a handwritten note with a REAL buyer quote, mixed cuts (not one
 *    crossfade everywhere), optional real motion from the listing's own video clip;
 *  - text inside the centre 2:3 safe area; first frame already shows the hook;
 *  - end card: cute QR code of the direct affiliate link + "tap the link" (the pin's own link);
 *  - no prices (they change daily, and Amazon forbids stale prices).
 */
import { BRAND, PALETTES, type Palette } from './brand';
import type { PinPack } from './copyEngine';

export interface RenderImage {
  dataUrl: string;
  w: number;
  h: number;
  /** White/very light background product shot (gets the blend treatment). */
  studio: boolean;
}

export type VideoTemplateKey = 'editorial' | 'threeways' | 'moodboard' | 'details';
export type ImageTemplateKey = 'hero' | 'collage' | 'notes';

export const VIDEO_TEMPLATES: Record<VideoTemplateKey, { label: string; blurb: string }> = {
  editorial: { label: 'Editorial Lookbook', blurb: 'Hook → details → a real buyer quote → how to style → QR shop card.' },
  threeways: { label: 'Style It 3 Ways', blurb: 'Three occasions, three outfits. The most saved fashion format on Pinterest.' },
  moodboard: { label: 'Moodboard Collage', blurb: 'Polaroids drop onto textured paper with handwritten notes.' },
  details: { label: 'Close-up Details', blurb: 'Slow macro pans over fabric, finished with fact captions.' },
};

export const IMAGE_TEMPLATES: Record<ImageTemplateKey, { label: string }> = {
  hero: { label: 'Hero arch pin' },
  collage: { label: 'Collage pin' },
  notes: { label: 'Style notes pin' },
};

export interface ClipRef { src: string; seconds: number }

export interface TemplateCtx {
  pack: PinPack;
  images: RenderImage[];
  fontCss: string;
  /** Rotates the hook / layout choice so two videos of one product differ. */
  variant: number;
  /** Voiceover: one line per scene (from voiceScript) and its measured length in seconds (null = silent). */
  voice?: { lines: string[]; seconds: (number | null)[] };
  captions?: boolean;
  /** Inline SVG of the cute QR code for the affiliate link. */
  qrSvg?: string;
  /** Real product video clips (served to the render page by the renderer). */
  clips?: ClipRef[];
}

export interface BuiltVideo { html: string; duration: number; coverTime: number; voiceStarts: number[] }

// ── helpers ──────────────────────────────────────────────────────────────────────────────────
const esc = (s: string) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const EASE = 'cubic-bezier(.22,.8,.24,1)';
const r2 = (n: number) => Math.round(n * 100) / 100;

function a(name: string, dur: number, delay: number, ease = EASE, fill = 'both'): string {
  return `${name} ${r2(dur)}s ${ease} ${r2(delay)}s ${fill}`;
}

type Trans = 'fade' | 'zoom' | 'slide' | 'cut' | 'wipe';
const TRANS_DUR: Record<Trans, number> = { fade: 0.45, zoom: 0.42, slide: 0.5, cut: 0.01, wipe: 0.55 };
const TRANS_KF: Record<Trans, string> = { fade: 'inFade', zoom: 'inZoom', slide: 'inSlide', cut: 'inCut', wipe: 'inWipe' };

/**
 * Scene visibility. The incoming scene sits on top (later in the DOM) and enters with its own
 * transition; the outgoing one is hidden once the next has fully arrived. First scene is visible
 * on frame 0 (autoplay is muted and the first frame decides the scroll).
 */
function sceneAnim(start: number, end: number | undefined, kind: Trans = 'fade'): string {
  const parts: string[] = [];
  if (start > 0) parts.push(a(TRANS_KF[kind], TRANS_DUR[kind], start, kind === 'slide' ? 'cubic-bezier(.7,0,.2,1)' : EASE));
  if (end !== undefined) parts.push(`hide 0.01s linear ${r2(end + 0.6)}s forwards`);
  if (start === 0) return `${parts.join(', ') || 'none'};opacity:1`;
  return parts.join(', ');
}

function fit(text: string, base: number, comfortableChars: number, min = 0.55): number {
  const len = Math.max(1, text.length);
  return Math.round(base * Math.max(min, Math.min(1, Math.sqrt(comfortableChars / len))));
}

/** Word-by-word reveal (no blur: blur-in text is a tell-tale of template/AI video). Last word can get a marker swipe. */
function words(text: string, start: number, step = 0.06, opts: { highlight?: string; cls?: string } = {}): string {
  const list = esc(text).split(/\s+/).filter(Boolean);
  return list.map((w, i) => {
    const isLast = i === list.length - 1;
    const mark = opts.highlight && isLast ? ` mark" style="--hl:${opts.highlight};animation:${a('wordPop', 0.5, start + i * step)}, ${a('marker', 0.45, start + i * step + 0.35, 'ease-out')}` : `" style="animation:${a('wordPop', 0.5, start + i * step)}`;
    return `<span class="w ${opts.cls || ''}${mark}">${w}</span>`;
  }).join(' ');
}

function pick<T>(arr: T[], i: number): T { return arr[((i % arr.length) + arr.length) % arr.length]; }

interface Box { x: number; y: number; w: number; h: number }
interface PhotoOpts {
  box: Box;
  shape?: 'rect' | 'arch' | 'round' | 'polaroid';
  radius?: number;
  pos?: string;
  kb?: { start: number; dur: number; s0?: number; s1?: number; x0?: number; x1?: number; y0?: number; y1?: number };
  extraStyle?: string;
  enter?: string;
  photoBg: string;
}

function photo(img: RenderImage | undefined, o: PhotoOpts): string {
  if (!img) return '';
  const { x, y, w, h } = o.box;
  const radius = o.shape === 'arch' ? `${w / 2}px ${w / 2}px 18px 18px` : o.shape === 'round' ? `${o.radius ?? 28}px` : `${o.radius ?? 0}px`;
  // Ease-in-out push (not linear): real camera moves accelerate and settle.
  const kb = o.kb ? `animation:${a('kb', o.kb.dur, o.kb.start, 'cubic-bezier(.45,.05,.35,1)')};--s0:${o.kb.s0 ?? 1.03};--s1:${o.kb.s1 ?? 1.12};--x0:${o.kb.x0 ?? 0}px;--x1:${o.kb.x1 ?? 0}px;--y0:${o.kb.y0 ?? 0}px;--y1:${o.kb.y1 ?? 0}px;` : '';
  const blend = img.studio ? 'mix-blend-mode:multiply;' : '';
  return `<div class="frame" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;border-radius:${radius};background:${o.photoBg};${o.enter ? `animation:${o.enter};` : ''}${o.extraStyle || ''}">
    <div class="ph" style="background-image:url('${img.dataUrl}');background-position:${o.pos || 'center 22%'};${blend}${kb}"></div></div>`;
}

/** Real product clip (seeked per frame by the renderer). Full-bleed, muted. */
function clip(c: ClipRef, start: number, extraStyle = ''): string {
  return `<video class="clip" muted playsinline preload="auto" data-start="${r2(start)}" data-offset="0.4" src="${esc(c.src)}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;${extraStyle}"></video>`;
}

const NOISE = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  0 0 0 .9 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")`;

function baseCss(p: Palette, fontCss: string, w: number, h: number): string {
  return `${fontCss}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${w}px;height:${h}px;overflow:hidden;background:${p.bg};color:${p.ink};-webkit-font-smoothing:antialiased;text-rendering:geometricPrecision}
body{font-family:'Jost','Segoe UI',sans-serif}
.serif{font-family:'Cormorant Garamond',Georgia,serif}
.script{font-family:'Pinyon Script','Segoe Script',cursive;font-weight:400}
.hand{font-family:'Caveat','Segoe Print',cursive;font-weight:600}
.scene{position:absolute;inset:0;opacity:0;overflow:hidden}
.frame{position:absolute;overflow:hidden;isolation:isolate}
.ph{position:absolute;inset:-2px;background-size:cover;background-repeat:no-repeat;will-change:transform;filter:contrast(1.03) saturate(.96)}
.abs{position:absolute}
.w{display:inline-block;opacity:0}
.mark{background-image:linear-gradient(transparent 58%, var(--hl) 58%, var(--hl) 88%, transparent 88%);background-repeat:no-repeat;background-size:0% 100%}
.onphoto{text-shadow:0 2px 18px rgba(0,0,0,.45),0 1px 3px rgba(0,0,0,.35)}
.label{font-family:'Jost',sans-serif;font-weight:500;letter-spacing:.32em;text-transform:uppercase;font-size:26px;color:${p.soft}}
.rule{height:2px;background:${p.accent};transform-origin:left center}
.center{text-align:center;left:0;right:0}
.paper{position:absolute;inset:0;background:${p.bg};}
.grain{position:absolute;inset:0;opacity:.18;mix-blend-mode:multiply;background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='260' height='260'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .5  0 0 0 0 .42  0 0 0 0 .38  0 0 0 .55 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")}
.cam{position:absolute;inset:0;transform-origin:50% 45%;animation:handheld 11s ease-in-out 0s infinite}
.film{position:absolute;inset:-60px;pointer-events:none;background-image:${NOISE};opacity:.075;mix-blend-mode:overlay;animation:grainShift .5s steps(5) 0s infinite}
.grade{position:absolute;inset:0;pointer-events:none;background:#ffb486;mix-blend-mode:soft-light;opacity:.13}
.vignette{position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at 50% 46%, rgba(0,0,0,0) 58%, rgba(40,18,10,.22) 100%)}
.leak{position:absolute;width:1300px;height:1300px;border-radius:50%;pointer-events:none;mix-blend-mode:screen;opacity:0;background:radial-gradient(circle, rgba(255,190,150,.85) 0%, rgba(255,140,150,.45) 35%, rgba(255,140,150,0) 70%);filter:blur(30px)}
.doodle path{stroke-dasharray:1;stroke-dashoffset:1}
.cap{position:absolute;left:0;right:0;top:1585px;display:flex;justify-content:center;opacity:0}
.cap span{max-width:900px;text-align:center;background:rgba(28,18,15,.62);color:#FFF8F2;font:500 42px/1.25 'Jost',sans-serif;padding:14px 28px;border-radius:22px;letter-spacing:.01em}
@keyframes kb{from{transform:scale(var(--s0)) translate(var(--x0),var(--y0))}to{transform:scale(var(--s1)) translate(var(--x1),var(--y1))}}
@keyframes handheld{0%{transform:scale(1.025) translate(0,0) rotate(0deg)}17%{transform:scale(1.025) translate(-5px,3px) rotate(-.18deg)}36%{transform:scale(1.025) translate(4px,-4px) rotate(.12deg)}55%{transform:scale(1.025) translate(-3px,-2px) rotate(.2deg)}74%{transform:scale(1.025) translate(5px,4px) rotate(-.1deg)}100%{transform:scale(1.025) translate(0,0) rotate(0deg)}}
@keyframes grainShift{0%{transform:translate(0,0)}20%{transform:translate(-23px,17px)}40%{transform:translate(19px,-31px)}60%{transform:translate(-11px,-9px)}80%{transform:translate(29px,23px)}100%{transform:translate(0,0)}}
@keyframes leakSweep{0%{opacity:0;transform:translate(-500px,-200px)}35%{opacity:.55}100%{opacity:0;transform:translate(500px,250px)}}
@keyframes inFade{from{opacity:0}to{opacity:1}}
@keyframes inZoom{from{opacity:0;transform:scale(1.14)}to{opacity:1;transform:scale(1)}}
@keyframes inSlide{from{opacity:1;transform:translateX(100%)}to{opacity:1;transform:none}}
@keyframes inCut{0%{opacity:0}1%{opacity:1}100%{opacity:1}}
@keyframes inWipe{from{opacity:1;clip-path:inset(0 0 100% 0)}to{opacity:1;clip-path:inset(0 0 0 0)}}
@keyframes hide{to{opacity:0}}
@keyframes fadeIn{from{opacity:0}to{opacity:1}}
@keyframes rise{from{opacity:0;transform:translateY(46px)}to{opacity:1;transform:none}}
@keyframes riseSm{from{opacity:0;transform:translateY(22px)}to{opacity:1;transform:none}}
@keyframes wordPop{0%{opacity:0;transform:translateY(.35em)}70%{opacity:1;transform:translateY(-.03em)}100%{opacity:1;transform:none}}
@keyframes marker{to{background-size:100% 100%}}
@keyframes draw{to{stroke-dashoffset:0}}
@keyframes grow{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes archIn{from{opacity:0;transform:translateY(60px) scale(.96)}to{opacity:1;transform:none}}
@keyframes revealUp{from{clip-path:inset(100% 0 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes drop{0%{opacity:0;transform:translateY(-120px) rotate(var(--r0)) scale(1.08)}70%{opacity:1}100%{opacity:1;transform:translateY(0) rotate(var(--r1)) scale(1)}}
@keyframes popIn{0%{opacity:0;transform:scale(.85)}100%{opacity:1;transform:scale(1)}}
@keyframes stickerIn{0%{opacity:0;transform:scale(.6) rotate(-9deg)}60%{opacity:1;transform:scale(1.05) rotate(2deg)}100%{opacity:1;transform:scale(1) rotate(-1.5deg)}}
@keyframes twinkle{0%,100%{opacity:.25;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}
@keyframes slideL{from{opacity:0;transform:translateX(70px)}to{opacity:1;transform:none}}
@keyframes capIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
`;
}

function page(css: string, body: string, w: number, h: number): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=${w},height=${h}"><style>${css}</style></head><body>${body}</body></html>`;
}

function photoBgFor(p: Palette): string {
  return p.key === 'noir' ? '#D8C6AC' : p.bg2;
}

function signature(p: Palette, y: number, start: number, size = 112): string {
  return `<div class="abs center" style="top:${y}px;animation:${a('riseSm', 0.9, start)}">
    <div class="script" style="font-size:${size}px;line-height:1;color:${p.ink}">${esc(BRAND.signature)}</div>
    <div class="label" style="margin-top:6px;font-size:${Math.round(size * 0.22)}px;letter-spacing:.6em;color:${p.accent}">${esc(BRAND.signatureSub)}</div></div>`;
}

function topLabel(p: Palette, text: string, start: number, y = 190): string {
  if (start === 0) start = -0.6;
  return `<div class="abs center" style="top:${y}px;display:flex;align-items:center;justify-content:center;gap:26px">
    <div class="rule" style="width:90px;animation:${a('grow', 0.8, start)}"></div>
    <div class="label" style="animation:${a('fadeIn', 0.8, start + 0.1)}">${esc(text)}</div>
    <div class="rule" style="width:90px;transform-origin:right center;animation:${a('grow', 0.8, start)}"></div></div>`;
}

/** Hand-drawn underline (a slightly wobbly marker stroke drawn on). */
function underline(color: string, x: number, y: number, w: number, start: number, rot = -1.5): string {
  return `<svg class="abs doodle" style="left:${x}px;top:${y}px;width:${w}px;height:40px;overflow:visible;transform:rotate(${rot}deg)" viewBox="0 0 300 30" preserveAspectRatio="none">
    <path d="M4 19 C 55 9, 105 26, 160 15 S 255 7, 296 16" pathLength="1" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" style="animation:${a('draw', 0.65, start, 'ease-out', 'forwards')}"/></svg>`;
}

function doodleHeart(color: string, x: number, y: number, size: number, start: number): string {
  return `<svg class="abs doodle" style="left:${x}px;top:${y}px;width:${size}px;height:${size}px;overflow:visible" viewBox="0 0 100 100">
    <path d="M50 86 C 18 64, 6 44, 14 28 C 22 12, 44 14, 50 32 C 56 14, 80 12, 87 28 C 95 46, 80 66, 50 86 Z" pathLength="1" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" style="animation:${a('draw', 0.9, start, 'ease-out', 'forwards')}"/></svg>`;
}

function doodleArrow(color: string, x: number, y: number, w: number, start: number, flip = false): string {
  return `<svg class="abs doodle" style="left:${x}px;top:${y}px;width:${w}px;height:${w * 0.7}px;overflow:visible;${flip ? 'transform:scaleX(-1)' : ''}" viewBox="0 0 140 100">
    <path d="M8 12 C 40 8, 92 22, 112 78" pathLength="1" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" style="animation:${a('draw', 0.6, start, 'ease-out', 'forwards')}"/>
    <path d="M92 70 L 113 82 L 124 58" pathLength="1" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" style="animation:${a('draw', 0.3, start + 0.55, 'ease-out', 'forwards')}"/></svg>`;
}

function leak(at: number, top: number, left: number): string {
  return `<div class="leak" style="top:${top}px;left:${left}px;animation:${a('leakSweep', 1.1, at - 0.25, 'ease-in-out', 'both')}"></div>`;
}

/** Film layer on top of everything: grain, warm grade, vignette (+ light leaks at chosen cuts). */
function filmLayer(leaks: number[]): string {
  return `<div class="grade"></div><div class="vignette"></div>${leaks.map((t, i) => leak(t, i % 2 ? 500 : -200, i % 2 ? -300 : -100)).join('')}<div class="film"></div>`;
}

// ── timing from the voiceover ───────────────────────────────────────────────────────────────
interface Timeline { starts: number[]; ends: number[]; total: number; voiceAt: number[] }
const LEAD = 0.15;
const TAIL = 0.28;

function timeline(mins: number[], secs?: (number | null)[]): Timeline {
  const starts: number[] = [];
  const ends: number[] = [];
  const voiceAt: number[] = [];
  let t = 0;
  mins.forEach((m, i) => {
    const lead = LEAD + (i === 0 ? 0.12 : 0);
    const v = secs?.[i] || 0;
    const d = Math.max(m, v ? v + lead + TAIL : m);
    starts.push(r2(t));
    voiceAt.push(r2(t + lead));
    t += d;
    ends.push(r2(t));
  });
  return { starts, ends, total: r2(t + 0.25), voiceAt };
}

/** Spoken-line captions, chunked like a real creator's subtitles (≤5 words, break at commas). */
function captions(ctx: TemplateCtx, tl: Timeline, skipLast = true): string {
  if (!ctx.captions || !ctx.voice) return '';
  const out: string[] = [];
  ctx.voice.lines.forEach((line, i) => {
    const secs = ctx.voice!.seconds[i];
    if (!line || !secs || (skipLast && i === ctx.voice!.lines.length - 1)) return;
    const chunks: string[] = [];
    let cur: string[] = [];
    for (const w of line.split(/\s+/).filter(Boolean)) {
      cur.push(w);
      if (cur.length >= 5 || /[,.;:!?]$/.test(w)) { chunks.push(cur.join(' ')); cur = []; }
    }
    if (cur.length) chunks.push(cur.join(' '));
    const total = chunks.reduce((n, c) => n + c.length, 0) || 1;
    let t = tl.voiceAt[i];
    for (const c of chunks) {
      const d = (c.length / total) * secs;
      out.push(`<div class="cap" style="animation:${a('capIn', 0.12, t, 'ease-out')}, hide 0.01s linear ${r2(t + d - 0.02)}s forwards"><span>${esc(c.replace(/[.,;:]$/, '').toLowerCase())}</span></div>`);
      t += d;
    }
  });
  return out.join('');
}

/** Closing card: hero in an arch, name, cute QR sticker of the affiliate link, "or tap the link". */
function endCard(ctx: TemplateCtx, p: Palette, start: number, img: RenderImage | undefined, kind: Trans): string {
  const { pack } = ctx;
  const name = pack.shortName;
  const qr = ctx.qrSvg
    ? `<div class="abs" style="top:1090px;left:0;right:0;display:flex;justify-content:center">
        <div style="position:relative;background:#FFFDF8;border-radius:34px;padding:26px 26px 18px;box-shadow:0 22px 50px rgba(50,25,20,.22);text-align:center;animation:${a('stickerIn', 0.7, start + 0.9, 'cubic-bezier(.2,.9,.25,1.2)')}">
          <div style="position:absolute;top:-24px;left:50%;margin-left:-80px;width:160px;height:48px;background:${p.accent};opacity:.55;transform:rotate(-4deg);border-radius:4px"></div>
          ${ctx.qrSvg}
          <div class="hand" style="font-size:58px;line-height:1;margin-top:8px;color:#3A2A28">scan to shop <span style="color:${p.accent}">♡</span></div>
        </div></div>
      <div class="abs" style="top:1080px;left:150px;font-size:44px;color:${p.accent};animation:twinkle 1.6s ease-in-out ${r2(start + 1.4)}s infinite">✦</div>
      <div class="abs" style="top:1420px;left:880px;font-size:36px;color:${p.accent};animation:twinkle 1.9s ease-in-out ${r2(start + 1.7)}s infinite">✦</div>
      <div class="abs" style="top:1250px;left:860px;font-size:28px;color:${p.accent};animation:twinkle 1.3s ease-in-out ${r2(start + 1.5)}s infinite">✧</div>
      ${doodleArrow(p.accent, 120, 1180, 150, start + 1.5)}
      <div class="abs center" style="top:1625px;font-size:30px;letter-spacing:.18em;text-transform:uppercase;font-weight:500;color:${p.ink};animation:${a('riseSm', 0.6, start + 1.6)}">or tap the link on this pin ↗</div>`
    : `<div class="abs" style="top:1340px;left:0;right:0;display:flex;justify-content:center;animation:${a('popIn', 0.6, start + 1.1)}">
        <div style="border:2px solid ${p.accent};color:${p.ink};border-radius:60px;padding:20px 46px;font-size:28px;letter-spacing:.24em;text-transform:uppercase;font-weight:500;white-space:nowrap">Tap the link to shop&nbsp;&nbsp;↗</div></div>
      ${signature(p, 1460, start + 1.4, 92)}`;
  return `<div class="scene" style="animation:${sceneAnim(start, undefined, kind)}">
    <div class="paper"></div><div class="grain"></div>
    ${topLabel(p, ctx.qrSvg ? 'BelleBliss · shop the look' : 'Shop the look', start + 0.1, 170)}
    ${photo(img, { box: ctx.qrSvg ? { x: 300, y: 240, w: 480, h: 620 } : { x: 250, y: 290, w: 580, h: 760 }, shape: 'arch', photoBg: photoBgFor(p), enter: a('archIn', 0.9, start + 0.05), kb: { start, dur: 5, s0: 1.08, s1: 1.0 } })}
    <div class="abs center serif" style="top:${ctx.qrSvg ? 890 : 1085}px;padding:0 90px;font-size:${fit(name, ctx.qrSvg ? 66 : 74, 22)}px;line-height:1.06;font-weight:500">${words(name, start + 0.3, 0.06)}</div>
    <div class="abs center serif" style="top:${ctx.qrSvg ? 990 : 1245}px;font-style:italic;font-size:${ctx.qrSvg ? 40 : 44}px;color:${p.soft};animation:${a('riseSm', 0.8, start + 0.7)}">${esc(pack.endLine)}</div>
    ${qr}
  </div>`;
}

/** Handwritten note with a REAL buyer quote (verbatim from an Amazon review). */
function quoteScene(ctx: TemplateCtx, p: Palette, s: number, e: number, kind: Trans, img: RenderImage | undefined): string {
  const q = ctx.pack.reviewQuote || '';
  return `<div class="scene" style="animation:${sceneAnim(s, e, kind)}">
    <div class="paper"></div><div class="grain"></div>
    ${photo(img, { box: { x: 560, y: 1080, w: 430, h: 560 }, shape: 'round', radius: 18, photoBg: photoBgFor(p), enter: a('drop', 0.9, s + 0.5), extraStyle: '--r0:10deg;--r1:4deg;box-shadow:0 18px 40px rgba(40,25,20,.2);', kb: { start: s, dur: e - s + 0.6, s0: 1.1, s1: 1.0 } })}
    <div class="abs label" style="top:220px;left:110px;color:${p.accent};animation:${a('riseSm', 0.5, s + 0.05)}">What buyers say</div>
    <div class="abs" style="top:290px;left:90px;width:820px;min-height:640px;padding:70px 64px 60px;background:#FFFDF6;background-image:repeating-linear-gradient(transparent 0 76px, ${p.accent}33 76px 78px);box-shadow:0 20px 50px rgba(50,30,20,.16);transform:rotate(-2deg);animation:${a('stickerIn', 0.6, s + 0.1)}">
      <div class="serif" style="position:absolute;top:-30px;left:34px;font-size:180px;line-height:1;color:${p.accent}">“</div>
      <div class="hand" style="font-size:${fit(q, 72, 60, 0.6)}px;line-height:1.08;color:#3A2A28">${words(q, s + 0.45, 0.05)}</div>
      <div class="label" style="margin-top:28px;font-size:22px;color:${p.soft};letter-spacing:.2em">— an Amazon reviewer</div>
    </div>
    ${doodleHeart(p.accent, 130, 1130, 140, s + 1.1)}
  </div>`;
}

function imgs(ctx: TemplateCtx): RenderImage[] {
  return ctx.images.length ? ctx.images : [];
}

const vline = (ctx: TemplateCtx) => ctx.pack.voice;

// ── voice scripts: one spoken line per scene ────────────────────────────────────────────────
export function voiceScript(key: VideoTemplateKey, pack: PinPack, variant: number): string[] {
  const v = pack.voice;
  if (!v) return [];
  const det = v.details.length ? v.details : pack.details.map((d) => `${d.headline}. ${d.sub}.`);
  const quote = pack.reviewQuote ? `${v.quoteIntro} "${pack.reviewQuote}."`.replace(/\."\.$/, '."').replace(/!"\.$/, '!"') : '';
  switch (key) {
    case 'threeways': return [v.threeWaysIntro, ...v.looks.slice(0, 3), v.cta];
    case 'moodboard': return [pick(v.hooks, variant + 1), det[0] || '', quote || det[1] || '', v.cta];
    case 'details': return [pick(v.hooks, variant + 2), det[0] || '', quote || det[1] || '', v.cta];
    default: return [pick(v.hooks, variant), det[0] || '', quote || det[1] || '', v.styleSummary, v.cta];
  }
}

// ── T1 Editorial Lookbook ───────────────────────────────────────────────────────────────────
function editorial(ctx: TemplateCtx): BuiltVideo {
  const p = PALETTES[ctx.pack.palette];
  const I = imgs(ctx);
  const pb = photoBgFor(p);
  const hook = pick(ctx.pack.hooks, ctx.variant);
  const det = ctx.pack.details.slice(0, 3);
  const hasQuote = !!ctx.pack.reviewQuote;
  const tl = timeline([2.8, 2.6, hasQuote ? 3.0 : 2.6, 3.0, ctx.qrSvg ? 3.8 : 3.2], ctx.voice?.seconds);
  const S = tl.starts, E = tl.ends;
  const trans: Trans[] = ['cut', ctx.variant % 2 ? 'slide' : 'zoom', hasQuote ? 'wipe' : 'cut', 'fade', 'zoom'];
  let body = '';

  body += `<div class="scene" style="animation:${sceneAnim(0, E[0])}">
    <div class="paper"></div><div class="grain"></div>
    ${topLabel(p, 'The BelleBliss edit', 0)}
    <div class="abs center serif" style="top:270px;padding:0 80px;font-size:${fit(hook, 92, 30)}px;line-height:1.06;font-weight:500">${words(hook, -0.45, 0.05, { highlight: `${p.accent}55` })}</div>
    ${photo(pick(I, 0), { box: { x: 90, y: 640, w: 900, h: 1180 }, shape: 'arch', photoBg: pb, kb: { start: 0, dur: E[0] + 0.6, s0: 1.02, s1: 1.1, y1: -16 } })}
  </div>`;

  for (let i = 0; i < 2; i++) {
    const s = S[i + 1], e = E[i + 1];
    if (i === 1 && hasQuote) { body += quoteScene(ctx, p, s, e, trans[i + 1], pick(I, 3)); continue; }
    const d = det[i] || det[0];
    const img = pick(I, i + 1);
    const num = `0${i + 1}`;
    const useClip = i === 0 && ctx.clips?.length;
    if (useClip || (img && !img.studio && i % 2 === 0)) {
      body += `<div class="scene" style="animation:${sceneAnim(s, e, trans[i + 1])}">
        <div class="frame" style="inset:0;background:${pb}">${useClip ? clip(ctx.clips![0], s) : `<div class="ph" style="background-image:url('${img.dataUrl}');background-position:center 30%;animation:${a('kb', e - s + 0.6, s, 'cubic-bezier(.45,.05,.35,1)')};--s0:1.12;--s1:1.02;--x0:0px;--x1:0px;--y0:-20px;--y1:10px"></div>`}</div>
        <div class="abs" style="inset:0 0 auto 0;height:1050px;background:linear-gradient(${p.scrim} 0%, ${p.scrim} 45%, rgba(0,0,0,0) 100%)"></div>
        <div class="abs center" style="top:200px;padding:0 90px;display:flex;flex-direction:column;align-items:center">
          <div class="serif onphoto" style="font-style:italic;font-size:64px;color:${p.onPhoto};opacity:.9;animation:${a('riseSm', 0.6, s + 0.1)}">${num}</div>
          <div class="serif onphoto" style="margin-top:10px;font-size:${fit(d.headline, 96, 20)}px;line-height:1.05;color:${p.onPhoto};font-weight:500">${words(d.headline, s + 0.2)}</div>
          ${underline(p.onPhoto, 0, 0, 460, s + 0.75).replace('class="abs doodle" style="left:0px;top:0px;', 'class="doodle" style="position:relative;display:block;margin-top:14px;')}
          <div class="onphoto" style="margin-top:22px;font-size:42px;line-height:1.35;color:${p.onPhoto};font-weight:400;animation:${a('riseSm', 0.8, s + 0.6)}">${esc(d.sub)}</div>
        </div>
      </div>`;
    } else {
      const left = i % 2 === 1;
      body += `<div class="scene" style="animation:${sceneAnim(s, e, trans[i + 1])}">
        <div class="paper"></div><div class="grain"></div>
        <div class="abs serif" style="top:200px;${left ? 'left:90px' : 'right:90px'};font-style:italic;font-size:150px;line-height:1;color:${p.accent}99;animation:${a('riseSm', 0.7, s)}">${num}</div>
        <div class="abs serif" style="top:250px;${left ? 'left:300px;right:80px' : 'left:80px;right:300px'};font-size:${fit(d.headline, 80, 18)}px;line-height:1.05;font-weight:500;${left ? '' : 'text-align:right'}">${words(d.headline, s + 0.15, 0.06, { highlight: `${p.accent}44` })}</div>
        <div class="abs" style="top:500px;left:110px;right:110px;text-align:center;font-size:38px;line-height:1.38;color:${p.soft};font-weight:400;animation:${a('riseSm', 0.8, s + 0.55)}">${esc(d.sub)}</div>
        ${photo(img, { box: { x: 80, y: 690, w: 920, h: 1130 }, shape: 'round', radius: 34, photoBg: pb, enter: a('rise', 0.9, s), kb: { start: s, dur: e - s + 0.6, s0: 1.1, s1: 1.02, x0: left ? -16 : 16, x1: 0 } })}
        <div class="abs hand" style="top:640px;${left ? 'right:120px' : 'left:120px'};font-size:54px;color:${p.accent};transform:rotate(${left ? 4 : -5}deg);animation:${a('popIn', 0.4, s + 1.0)}">${i === 1 ? 'love this ♡' : 'look closer'}</div>
      </div>`;
    }
  }

  const st = ctx.pack.styling;
  const simg = pick(I, 4);
  const ss = S[3], se = E[3];
  body += `<div class="scene" style="animation:${sceneAnim(ss, se, trans[3])}">
    <div class="paper"></div><div class="grain"></div>
    ${topLabel(p, 'How to style it', ss + 0.05)}
    ${photo(simg, { box: { x: 70, y: 300, w: 450, h: 1240 }, shape: 'round', radius: 240, photoBg: pb, enter: a('rise', 0.9, ss), kb: { start: ss, dur: se - ss + 0.6, s0: 1.04, s1: 1.14 } })}
    ${st.map((s, i) => `<div class="abs" style="left:575px;right:70px;top:${360 + i * 400}px;animation:${a('slideL', 0.6, ss + 0.3 + i * ((se - ss - 1) / 3))}">
        <div class="label" style="color:${p.accent};font-size:25px">${esc(s.occasion)}</div>
        <div class="serif" style="margin-top:14px;font-size:${fit(s.line, 52, 34)}px;line-height:1.12;font-style:italic">${esc(s.line)}</div>
        ${underline(p.accent, 0, 0, 160, ss + 0.75 + i * ((se - ss - 1) / 3), 0).replace('class="abs doodle" style="left:0px;top:0px;', 'class="doodle" style="position:relative;display:block;margin-top:18px;')}</div>`).join('')}
  </div>`;

  body += endCard(ctx, p, S[4], pick(I, 0), trans[4]);
  const html = page(baseCss(p, ctx.fontCss, 1080, 1920), `<div class="cam">${body}</div>${captions(ctx, tl)}${filmLayer([S[1], S[3]])}`, 1080, 1920);
  return { html, duration: tl.total, coverTime: 1.5, voiceStarts: tl.voiceAt };
}

// ── T2 Style it 3 ways ──────────────────────────────────────────────────────────────────────
function threeways(ctx: TemplateCtx): BuiltVideo {
  const p = PALETTES[ctx.pack.palette];
  const I = imgs(ctx);
  const pb = photoBgFor(p);
  const st = ctx.pack.styling.slice(0, 3);
  const tl = timeline([2.6, 2.5, 2.5, 2.5, ctx.qrSvg ? 3.8 : 3.2], ctx.voice?.seconds);
  const S = tl.starts, E = tl.ends;
  const trans: Trans[] = ['cut', 'wipe', 'slide', 'slide', 'zoom'];
  const type = ctx.pack.productType;
  let body = `<div class="scene" style="animation:${sceneAnim(0, E[0])}">
    <div class="paper"></div><div class="grain"></div>
    ${topLabel(p, 'Style notes', 0)}
    <div class="abs center serif" style="top:260px;font-size:120px;line-height:1;font-weight:500">${words('3 ways to wear', -0.5, 0.06)}</div>
    <div class="abs center script" style="top:400px;font-size:${fit(`the ${type}`, 120, 14)}px;line-height:1.1;color:${p.accent};animation:${a('riseSm', 0.8, -0.3)}">${esc(`the ${type}`)}</div>
    ${underline(p.accent, 330, 545, 420, 0.3)}
    ${photo(pick(I, 0), { box: { x: 150, y: 650, w: 780, h: 1100 }, shape: 'arch', photoBg: pb, kb: { start: 0, dur: E[0] + 0.6, s0: 1.0, s1: 1.1 } })}
  </div>`;
  st.forEach((s, i) => {
    const t0 = S[i + 1], t1 = E[i + 1];
    const img = pick(I, i + 1);
    body += `<div class="scene" style="animation:${sceneAnim(t0, t1, trans[i + 1])}">
      <div class="paper"></div><div class="grain"></div>
      <div class="abs serif" style="top:150px;right:50px;font-style:italic;font-size:300px;line-height:1;color:${p.accent}2E;animation:${a('fadeIn', 0.8, t0)}">0${i + 1}</div>
      <div class="abs label" style="top:230px;left:100px;color:${p.accent};animation:${a('riseSm', 0.6, t0 + 0.05)}">Look 0${i + 1}</div>
      <div class="abs serif" style="top:280px;left:96px;right:330px;font-size:${fit(s.occasion, 120, 9)}px;line-height:1;font-weight:500">${words(s.occasion, t0 + 0.1, 0.06, { highlight: `${p.accent}44` })}</div>
      <div class="abs serif" style="top:450px;left:100px;right:120px;font-style:italic;font-size:${fit(s.line, 54, 36)}px;line-height:1.15;color:${p.soft};animation:${a('riseSm', 0.8, t0 + 0.45)}">${esc(s.line)}</div>
      ${photo(img, { box: { x: 100, y: 660, w: 880, h: 1010 }, shape: 'round', radius: 30, photoBg: pb, enter: a('revealUp', 0.9, t0, EASE), kb: { start: t0, dur: t1 - t0 + 0.6, s0: 1.12, s1: 1.02, y0: 20, y1: 0 } })}
      <div class="abs" style="top:1720px;left:100px;width:880px;display:flex;gap:16px">${[0, 1, 2].map((k) => `<div style="flex:1;height:6px;border-radius:6px;background:${k <= i ? p.accent : p.bg2}"></div>`).join('')}</div>
    </div>`;
  });
  body += endCard(ctx, p, S[4], pick(I, 0), trans[4]);
  const html = page(baseCss(p, ctx.fontCss, 1080, 1920), `<div class="cam">${body}</div>${captions(ctx, tl)}${filmLayer([S[2], S[4]])}`, 1080, 1920);
  return { html, duration: tl.total, coverTime: 1.4, voiceStarts: tl.voiceAt };
}

// ── T3 Moodboard collage ────────────────────────────────────────────────────────────────────
function moodboard(ctx: TemplateCtx): BuiltVideo {
  const p = PALETTES[ctx.pack.palette];
  const I = imgs(ctx);
  const hook = pick(ctx.pack.hooks, ctx.variant + 1);
  const det = ctx.pack.details;
  // 3 voice beats share one board (cards drop on each beat), then the end card.
  const tl = timeline([3.0, 2.6, ctx.pack.reviewQuote ? 3.0 : 2.6, ctx.qrSvg ? 3.8 : 3.2], ctx.voice?.seconds);
  const S = tl.starts, E = tl.ends;
  const cards = [
    { x: 70, y: 560, w: 560, h: 700, r0: '-14deg', r1: '-5deg', t: -0.9 },
    { x: 470, y: 760, w: 540, h: 680, r0: '12deg', r1: '4deg', t: S[1] - 0.2 },
    { x: 150, y: 1130, w: 520, h: 600, r0: '-8deg', r1: '-2deg', t: S[2] - 0.2 },
  ];
  const tape = (c: string) => `<div style="position:absolute;top:-26px;left:50%;width:170px;height:54px;margin-left:-85px;background:${c};opacity:.75;transform:rotate(-3deg);box-shadow:0 2px 6px rgba(0,0,0,.08)"></div>`;
  let body = `<div class="scene" style="animation:${sceneAnim(0, E[2])}">
    <div class="paper"></div><div class="grain"></div>
    <div class="abs hand" style="top:140px;left:90px;font-size:96px;color:${p.accent};transform:rotate(-6deg);animation:${a('riseSm', 0.7, -0.4)}">ok, obsessed</div>
    <div class="abs serif" style="top:290px;left:90px;right:90px;font-size:${fit(hook, 82, 30)}px;line-height:1.05;font-weight:500">${words(hook, -0.5, 0.05, { highlight: `${p.accent}55` })}</div>`;
  cards.forEach((c, i) => {
    const img = pick(I, i);
    const cap = det[i]?.headline || ctx.pack.styling[i]?.occasion || '';
    body += `<div class="abs" style="left:${c.x}px;top:${c.y}px;width:${c.w}px;height:${c.h + 110}px;background:#FFFDF9;padding:22px 22px 0 22px;box-shadow:0 18px 40px rgba(40,25,20,.18);--r0:${c.r0};--r1:${c.r1};animation:${a('drop', 1.0, c.t, 'cubic-bezier(.2,.9,.25,1.1)')}">
      ${tape(i === 1 ? p.accent : p.bg2)}
      <div class="frame" style="position:relative;width:100%;height:${c.h - 22}px;background:${photoBgFor(p)}"><div class="ph" style="background-image:url('${img?.dataUrl || ''}');background-position:center 22%;${img?.studio ? 'mix-blend-mode:multiply;' : ''}animation:${a('kb', 7, c.t, 'cubic-bezier(.45,.05,.35,1)')};--s0:1.08;--s1:1.0;--x0:0px;--x1:0px;--y0:0px;--y1:0px"></div></div>
      <div class="hand" style="font-size:${fit(cap, 50, 22)}px;text-align:center;padding-top:18px;color:#3a2a28;animation:${a('fadeIn', 0.6, c.t + 0.7)}">${esc(cap)}</div></div>`;
  });
  const chip2 = ctx.pack.reviewQuote ? `“${ctx.pack.reviewQuote}” <span style="opacity:.7;font-size:22px">— reviewer</span>` : esc(det[1]?.sub || '');
  body += `<div class="abs" style="left:640px;top:600px;max-width:360px;background:${p.ink};color:${p.bg};border-radius:22px;padding:20px 26px;font-size:28px;line-height:1.3;animation:${a('popIn', 0.5, S[1] + 0.9)}">${esc(det[0]?.sub || '')}</div>
    <div class="abs" style="right:60px;top:1290px;max-width:380px;background:${p.ink};color:${p.bg};border-radius:22px;padding:20px 26px;font-size:28px;line-height:1.3;transform:rotate(2deg);animation:${a('popIn', 0.5, S[2] + 0.6)}">${chip2}</div>
    ${doodleHeart(p.accent, 700, 1600, 110, S[2] + 1.2)}
  </div>`;
  body += endCard(ctx, p, S[3], pick(I, 0), 'zoom');
  const html = page(baseCss(p, ctx.fontCss, 1080, 1920), `<div class="cam">${body}</div>${captions(ctx, tl)}${filmLayer([S[3]])}`, 1080, 1920);
  return { html, duration: tl.total, coverTime: Math.min(4.2, S[2]), voiceStarts: tl.voiceAt };
}

// ── T4 Close-up details ─────────────────────────────────────────────────────────────────────
function details(ctx: TemplateCtx): BuiltVideo {
  const p = PALETTES[ctx.pack.palette];
  const I = imgs(ctx);
  const pb = photoBgFor(p);
  const hero = pick(I, 0);
  const second = pick(I, 1);
  const facts = ctx.pack.details.slice(0, 3);
  const hasQuote = !!ctx.pack.reviewQuote;
  const tl = timeline([2.8, 2.6, hasQuote ? 3.0 : 2.6, ctx.qrSvg ? 3.8 : 3.2], ctx.voice?.seconds);
  const S = tl.starts, E = tl.ends;
  const trans: Trans[] = ['cut', 'zoom', hasQuote ? 'wipe' : 'cut', 'fade'];
  const hook = pick(ctx.pack.hooks, ctx.variant + 2);
  let body = `<div class="scene" style="animation:${sceneAnim(0, E[0])}">
    <div class="paper"></div><div class="grain"></div>
    ${topLabel(p, 'Up close', 0)}
    <div class="abs center serif" style="top:260px;padding:0 80px;font-size:${fit(hook, 90, 30)}px;line-height:1.06;font-weight:500">${words(hook, -0.5, 0.05, { highlight: `${p.accent}55` })}</div>
    ${ctx.clips?.length
      ? `<div class="frame" style="left:90px;top:640px;width:900px;height:1160px;border-radius:36px;background:${pb}">${clip(ctx.clips[0], 0)}</div>`
      : photo(hero, { box: { x: 90, y: 640, w: 900, h: 1160 }, shape: 'round', radius: 36, photoBg: pb, kb: { start: 0, dur: E[0] + 0.5, s0: 1.0, s1: 1.22, y1: -40 } })}
  </div>`;
  const pans = [{ y0: 220, y1: 120, pos: 'center 15%' }, { y0: 40, y1: -60, pos: 'center 45%' }, { y0: -120, y1: -220, pos: 'center 75%' }];
  for (let i = 0; i < 2; i++) {
    const t0 = S[i + 1], t1 = E[i + 1];
    if (i === 1 && hasQuote) { body += quoteScene(ctx, p, t0, t1, trans[i + 1], pick(I, 2)); continue; }
    const f = facts[i] || facts[0];
    const img = i === 1 && second ? second : hero;
    const pan = pans[i];
    body += `<div class="scene" style="animation:${sceneAnim(t0, t1, trans[i + 1])}">
      <div class="frame" style="inset:0;background:${pb}"><div class="ph" style="background-image:url('${img?.dataUrl || ''}');background-position:${pan.pos};${img?.studio ? 'mix-blend-mode:multiply;' : ''}animation:${a('kb', t1 - t0 + 0.6, t0, 'cubic-bezier(.45,.05,.35,1)')};--s0:2.0;--s1:2.15;--x0:0px;--x1:-30px;--y0:${pan.y0}px;--y1:${pan.y1}px"></div></div>
      <div class="abs" style="left:80px;right:80px;top:250px;background:${p.bg}EE;border-radius:30px;padding:40px 48px;box-shadow:0 20px 60px rgba(0,0,0,.12);transform:rotate(${i % 2 ? 1 : -1}deg);animation:${a('rise', 0.7, t0 + 0.1)}">
        <div class="label" style="color:${p.accent}">Detail 0${i + 1}</div>
        <div class="serif" style="margin-top:12px;font-size:${fit(f.headline, 70, 20)}px;line-height:1.05;font-weight:500">${words(f.headline, t0 + 0.25, 0.05, { highlight: `${p.accent}44` })}</div>
        <div style="margin-top:14px;font-size:34px;line-height:1.35;color:${p.soft}">${esc(f.sub)}</div></div>
      <div class="abs hand" style="top:1180px;left:${i % 2 ? 600 : 140}px;font-size:58px;color:#FFF8F0;text-shadow:0 2px 12px rgba(0,0,0,.5);transform:rotate(${i % 2 ? 5 : -6}deg);animation:${a('popIn', 0.4, t0 + 0.9)}">${i === 0 ? 'see that?' : 'so good'}</div>
    </div>`;
  }
  body += endCard(ctx, p, S[3], hero, trans[3]);
  const html = page(baseCss(p, ctx.fontCss, 1080, 1920), `<div class="cam">${body}</div>${captions(ctx, tl)}${filmLayer([S[1], S[3]])}`, 1080, 1920);
  return { html, duration: tl.total, coverTime: 1.5, voiceStarts: tl.voiceAt };
}

export function buildVideoTemplate(key: VideoTemplateKey, ctx: TemplateCtx): BuiltVideo {
  switch (key) {
    case 'threeways': return threeways(ctx);
    case 'moodboard': return moodboard(ctx);
    case 'details': return details(ctx);
    default: return editorial(ctx);
  }
}

// ── Static image pins (1000×1500, 2:3) ──────────────────────────────────────────────────────
const STATIC_CSS_OFF = `.w,.scene{opacity:1!important} *{animation:none!important}`;

export function buildImageTemplate(key: ImageTemplateKey, ctx: TemplateCtx, headline: string): string {
  const p = PALETTES[ctx.pack.palette];
  const I = ctx.images;
  const pb = photoBgFor(p);
  const W = 1000, H = 1500;
  const css = baseCss(p, ctx.fontCss, W, H) + STATIC_CSS_OFF;
  let body = '<div class="paper"></div><div class="grain"></div>';
  if (key === 'hero') {
    body += photo(pick(I, 0), { box: { x: 90, y: 90, w: 820, h: 960 }, shape: 'arch', photoBg: pb });
    body += `<div class="abs center label" style="top:1090px;color:${p.accent}">${esc(ctx.pack.productType)} outfit idea</div>
      <div class="abs center serif" style="top:1140px;padding:0 70px;font-size:${fit(headline, 72, 34)}px;line-height:1.05;font-weight:500">${esc(headline)}</div>
      <div class="abs center script" style="top:1352px;font-size:66px;color:${p.ink}">${esc(BRAND.signature)}</div>`;
  } else if (key === 'collage') {
    body += photo(pick(I, 0), { box: { x: 50, y: 50, w: 520, h: 900 }, shape: 'round', radius: 26, photoBg: pb });
    body += photo(pick(I, 1), { box: { x: 590, y: 50, w: 360, h: 440 }, shape: 'round', radius: 26, photoBg: pb });
    body += photo(pick(I, 2), { box: { x: 590, y: 510, w: 360, h: 440 }, shape: 'round', radius: 26, photoBg: pb });
    body += `<div class="abs" style="left:50px;right:50px;top:990px;height:460px;background:${p.bg2};border-radius:26px"></div>
      <div class="abs center label" style="top:1040px;color:${p.accent}">Style notes · ${esc(BRAND.short)}</div>
      <div class="abs center serif" style="top:1095px;padding:0 100px;font-size:${fit(headline, 76, 30)}px;line-height:1.05;font-weight:500">${esc(headline)}</div>
      <div class="abs center" style="top:1330px;font-size:26px;letter-spacing:.28em;text-transform:uppercase;color:${p.soft}">${ctx.pack.styling.map((s) => esc(s.occasion)).join(' · ')}</div>`;
  } else {
    body += photo(pick(I, 0), { box: { x: 0, y: 0, w: 560, h: 1500 }, shape: 'rect', photoBg: pb });
    body += `<div class="abs label" style="top:110px;left:610px;color:${p.accent}">Style notes</div>
      <div class="abs serif" style="top:160px;left:606px;right:50px;font-size:${fit(headline, 62, 26)}px;line-height:1.05;font-weight:500">${esc(headline)}</div>
      ${ctx.pack.details.slice(0, 3).map((d, i) => `<div class="abs" style="left:610px;right:50px;top:${560 + i * 250}px">
        <div class="serif" style="font-style:italic;font-size:40px;color:${p.accent}">0${i + 1}</div>
        <div class="serif" style="font-size:38px;line-height:1.08;font-weight:500">${esc(d.headline)}</div>
        <div style="margin-top:8px;font-size:23px;line-height:1.35;color:${p.soft}">${esc(d.sub)}</div></div>`).join('')}
      <div class="abs script" style="top:1350px;left:610px;font-size:64px">${esc(BRAND.signature)}</div>`;
  }
  return page(css, body, W, H);
}

// ── Brand assets ────────────────────────────────────────────────────────────────────────────
export function buildProfilePicture(fontCss: string): string {
  const p = PALETTES.blush;
  const css = baseCss(p, fontCss, 1000, 1000) + STATIC_CSS_OFF;
  const body = `<div class="paper" style="background:radial-gradient(circle at 50% 40%, ${p.bg} 0%, ${p.bg2} 100%)"></div><div class="grain"></div>
    <div class="abs" style="left:110px;top:110px;width:780px;height:780px;border-radius:50%;border:3px solid ${p.accent}"></div>
    <div class="abs center serif" style="top:255px;font-size:400px;line-height:1;font-weight:500;letter-spacing:-.04em;color:${p.ink}">B<span style="font-style:italic;color:${p.accent}">B</span></div>
    <div class="abs center label" style="top:720px;font-size:38px;letter-spacing:.5em;color:${p.ink}">BelleBliss</div>`;
  return page(css, body, 1000, 1000);
}

export function buildProfileCover(fontCss: string, images: RenderImage[]): string {
  const p = PALETTES.blush;
  const W = 1920, H = 1080;
  const css = baseCss(p, fontCss, W, H) + STATIC_CSS_OFF;
  const tiles = [0, 1, 2, 3].map((i) => photo(images[i % Math.max(1, images.length)], { box: { x: 980 + (i % 2) * 450, y: 60 + Math.floor(i / 2) * 490, w: 420, h: 470 }, shape: i === 0 ? 'arch' : 'round', radius: 24, photoBg: p.bg2 })).join('');
  const body = `<div class="paper"></div><div class="grain"></div>
    <div class="abs script" style="left:120px;top:250px;font-size:200px;line-height:1">${esc(BRAND.signature)}</div>
    <div class="abs label" style="left:130px;top:500px;font-size:36px;letter-spacing:.6em;color:${p.accent}">${esc(BRAND.signatureSub)}</div>
    <div class="abs serif" style="left:126px;top:600px;font-size:64px;font-style:italic;color:${p.soft}">${esc(BRAND.tagline)}</div>
    ${images.length ? tiles : ''}`;
  return page(css, body, W, H);
}

/** Board cover (Pinterest lets you pick a board cover from its pins; this is a branded title pin). */
export function buildBoardCover(fontCss: string, boardName: string, paletteKey: keyof typeof PALETTES): string {
  const p = PALETTES[paletteKey];
  const css = baseCss(p, fontCss, 1000, 1500) + STATIC_CSS_OFF;
  const body = `<div class="paper"></div><div class="grain"></div>
    <div class="abs" style="left:70px;top:70px;right:70px;bottom:70px;border:2px solid ${p.accent};border-radius:500px 500px 24px 24px"></div>
    <div class="abs center label" style="top:440px;color:${p.accent}">${esc(BRAND.name)}</div>
    <div class="abs center serif" style="top:520px;padding:0 140px;font-size:${fit(boardName, 120, 16)}px;line-height:1.02;font-weight:500">${esc(boardName)}</div>
    <div class="abs center script" style="top:1080px;font-size:100px;color:${p.ink}">${esc(BRAND.signature)}</div>`;
  return page(css, body, 1000, 1500);
}
