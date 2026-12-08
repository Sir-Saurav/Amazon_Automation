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
import { deriveVoice, buyerInfo, type BuyerInfo, type PinPack, type DetailLine, type StylingLine } from './copyEngine';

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
@keyframes floatUp{0%{opacity:0;transform:translateY(0)}20%{opacity:1}100%{opacity:0;transform:translateY(-420px)}}
@keyframes spin{to{transform:rotate(360deg)}}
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
const TAIL = 0.42;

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

/** Hands out photos in order (hero = index 0 is kept for the hook, reveal and end card) so neighbours never repeat. */
function imageCursor(I: RenderImage[], reserved?: RenderImage): () => RenderImage | undefined {
  const pool = I.slice(1).filter((x) => x !== reserved);
  const list = pool.length ? pool : I.slice(1).length ? I.slice(1) : I;
  let k = 0;
  return () => list[k++ % list.length];
}

/** Best "wearing it" shot for full-bleed moments: first lifestyle (non white-background) photo, else the hero. */
function lifestyle(I: RenderImage[], skip = -1): RenderImage | undefined {
  return I.find((x, i) => i !== skip && !x.studio) || I[0];
}

// ── story plan: one beat = one scene = one spoken line ──────────────────────────────────────
// A 35-45 s story built like a stylish friend's recommendation, so she can picture herself in it:
// hook (desire) → meet it → what it feels like (details) → a real buyer → where she'd wear it →
// why she'll love it → save it / shop it. The plan drives BOTH the voiceover and the scenes.
export type BeatKind = 'hook' | 'reveal' | 'detail' | 'quote' | 'look' | 'style' | 'gallery' | 'checklist' | 'triptych' | 'fit' | 'colors' | 'foryou' | 'end';
export interface Beat { kind: BeatKind; i: number; voice: string; min: number }

const PICK_ONE = ['So which look is yours? One, two, or three?', 'Which one would you wear first? One, two, or three?', 'Okay, tell me. One, two, or three?'];
const SAVE_LEAD = ['Save this for later.', 'Pin it so you can find it again.', 'Save it for your next outfit.'];

export function storyPlan(key: VideoTemplateKey, pack: PinPack, variant: number): Beat[] {
  const v = pack.voice || deriveVoice(pack);
  const det = v.details.length ? v.details : pack.details.map((d) => `${d.headline}. ${d.sub}.`);
  const nDet = Math.min(pack.details.length, det.length);
  const quote = pack.reviewQuote ? `${v.quoteIntro} "${pack.reviewQuote}."`.replace(/\."\.$/, '."').replace(/!"\.$/, '!"').replace(/\?"\.$/, '?"') : '';
  const shortLower = pack.shortName.replace(/\b([A-Z])([a-z]+)/g, (_m, a, b) => a.toLowerCase() + b);
  const reveal = v.reveal || `Meet the ${shortLower}.`;
  const feel = v.feel || 'Here it is from every angle.';
  const recap = v.recap || "Here's why it's worth a save.";
  const cta = /\bsave|pin it\b/i.test(v.cta) ? v.cta : `${pick(SAVE_LEAD, variant)} ${v.cta}`;
  const B = (kind: BeatKind, voice: string, min: number, i = 0): Beat => ({ kind, i, voice, min });
  const D = (i: number) => B('detail', det[i] || '', 3.2, i);
  const hasQ = !!quote;
  const Q = (fallbackDetail: number) => (hasQ ? B('quote', quote, 4.0) : D(fallbackDetail));
  const L = (i: number) => B('look', v.looks[i] || '', 3.0, i);
  // Buyer questions (will it fit / which colour / is it for me) — only when the listing answers them.
  const info = buyerInfo(pack);
  const hasFit = info.sizes.length >= 2 || (!!info.fitText && !info.fitInDetails);
  const fitVoice = v.fit && !info.fitInDetails ? v.fit
    : info.sizeRange ? `It comes in sizes ${info.sizeRange.replace(' – ', ' to ')}${info.fitWord ? `, with a ${info.fitWord} fit` : ''}.`
    : v.fit || (info.fitText ? `The fit: ${info.fitText.charAt(0).toLowerCase()}${info.fitText.slice(1)}.` : '');
  const named = info.colors.filter((c) => c.length <= 16).slice(0, 3);
  const colorVoice = `It comes in ${info.colors.length} colours${named.length >= 2 ? `, like ${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}` : ''}.`;
  const F = hasFit && fitVoice ? B('fit', fitVoice, 3.6) : null;
  const C = info.colors.length >= 2 ? B('colors', colorVoice, 3.8) : null;
  const Y = B('foryou', v.forYou || "If that sounds like you, this one's for you.", 4.4);
  let raw: (Beat | null)[];
  switch (key) {
    case 'threeways':
      raw = [B('hook', v.threeWaysIntro, 3.0), B('reveal', pick(v.hooks, variant), 3.2), D(0), F, L(0), L(1), L(2), hasQ ? Q(1) : null, C, B('triptych', pick(PICK_ONE, variant), 3.6), Y];
      break;
    case 'moodboard':
      raw = [B('hook', pick(v.hooks, variant + 1), 3.2), D(0), D(1), B('reveal', reveal, 3.4), Q(2), F, C, B('style', v.styleSummary, 3.8), B('gallery', feel, 3.6), Y];
      break;
    case 'details':
      raw = [B('hook', pick(v.hooks, variant + 2), 3.2), B('reveal', reveal, 3.4), D(0), D(1), D(2), F, Q(3), B('gallery', feel, 3.6), C, Y];
      break;
    default:
      raw = [B('hook', pick(v.hooks, variant), 3.2), B('reveal', reveal, 3.2), D(0), D(1), F, Q(2), C, B('style', v.styleSummary, 3.6), Y];
  }
  let beats = raw.filter((x): x is Beat => !!x);
  // With a size & fit scene, a detail scene about the same fit fact would repeat it.
  if (F && info.fitFactId) beats = beats.filter((b) => b.kind !== 'detail' || !pack.details[b.i]?.factIds.includes(info.fitFactId!));
  // Drop detail beats the listing can't fill (thin listings) rather than repeating a line.
  beats = beats.filter((b) => b.kind !== 'detail' || (b.i < nDet && b.voice));
  beats.push(B('end', cta, 5.6));
  // Spoken questions end with "?" (older packs sometimes stored "Do you need ….").
  for (const b of beats) if (/^(do|does|did|is|are|would|could|can|have|what|who|why|how|which|ever|looking for)\b/i.test(b.voice) && /\.$/.test(b.voice) && !/,/.test(b.voice)) b.voice = b.voice.replace(/\.$/, '?');
  return beats;
}

// ── voice scripts: one spoken line per scene ────────────────────────────────────────────────
export function voiceScript(key: VideoTemplateKey, pack: PinPack, variant: number): string[] {
  if (!pack.voice) return [];
  return storyPlan(key, pack, variant).map((b) => b.voice);
}

// ── scenes ──────────────────────────────────────────────────────────────────────────────────
type SceneFn = (s: number, e: number, kind: Trans) => string;

function hookEditorial(ctx: TemplateCtx, p: Palette, I: RenderImage[], e: number): string {
  const hook = pick(ctx.pack.hooks, ctx.variant);
  return `<div class="scene" style="animation:${sceneAnim(0, e)}">
    <div class="paper"></div><div class="grain"></div>
    ${topLabel(p, 'The BelleBliss edit', 0)}
    <div class="abs center serif" style="top:270px;padding:0 80px;font-size:${fit(hook, 92, 30)}px;line-height:1.06;font-weight:500">${words(hook, -0.45, 0.05, { highlight: `${p.accent}55` })}</div>
    ${photo(pick(I, 0), { box: { x: 90, y: 640, w: 900, h: 1180 }, shape: 'arch', photoBg: photoBgFor(p), kb: { start: 0, dur: e + 0.6, s0: 1.02, s1: 1.1, y1: -16 } })}
    ${doodleHeart(p.accent, 850, 560, 110, 1.2)}
  </div>`;
}

function hookThreeways(ctx: TemplateCtx, p: Palette, I: RenderImage[], e: number): string {
  const type = ctx.pack.productType;
  return `<div class="scene" style="animation:${sceneAnim(0, e)}">
    <div class="paper"></div><div class="grain"></div>
    ${topLabel(p, 'Style notes', 0)}
    <div class="abs center serif" style="top:260px;font-size:120px;line-height:1;font-weight:500">${words('3 ways to wear', -0.5, 0.06)}</div>
    <div class="abs center script" style="top:400px;font-size:${fit(`the ${type}`, 120, 14)}px;line-height:1.1;color:${p.accent};animation:${a('riseSm', 0.8, -0.3)}">${esc(`the ${type}`)}</div>
    ${underline(p.accent, 330, 545, 420, 0.3)}
    ${photo(pick(I, 0), { box: { x: 150, y: 650, w: 780, h: 1100 }, shape: 'arch', photoBg: photoBgFor(p), kb: { start: 0, dur: e + 0.6, s0: 1.0, s1: 1.1 } })}
  </div>`;
}

function hookDetails(ctx: TemplateCtx, p: Palette, I: RenderImage[], e: number): string {
  const hook = pick(ctx.pack.hooks, ctx.variant + 2);
  const pb = photoBgFor(p);
  return `<div class="scene" style="animation:${sceneAnim(0, e)}">
    <div class="paper"></div><div class="grain"></div>
    ${topLabel(p, 'Up close', 0)}
    <div class="abs center serif" style="top:260px;padding:0 80px;font-size:${fit(hook, 90, 30)}px;line-height:1.06;font-weight:500">${words(hook, -0.5, 0.05, { highlight: `${p.accent}55` })}</div>
    ${ctx.clips?.length
      ? `<div class="frame" style="left:90px;top:640px;width:900px;height:1160px;border-radius:36px;background:${pb}">${clip(ctx.clips[0], 0)}</div>`
      : photo(pick(I, 0), { box: { x: 90, y: 640, w: 900, h: 1160 }, shape: 'round', radius: 36, photoBg: pb, kb: { start: 0, dur: e + 0.5, s0: 1.0, s1: 1.22, y1: -40 } })}
  </div>`;
}

/** Moodboard: one textured board for the first three beats; a polaroid + note drops on each beat. */
function moodBoard(ctx: TemplateCtx, p: Palette, I: RenderImage[], S: number[], end: number): string {
  const hook = pick(ctx.pack.hooks, ctx.variant + 1);
  const det = ctx.pack.details;
  const cards = [
    { x: 70, y: 560, w: 560, h: 700, r0: '-14deg', r1: '-5deg', t: -0.9 },
    { x: 470, y: 760, w: 540, h: 680, r0: '12deg', r1: '4deg', t: S[1] - 0.2 },
    { x: 150, y: 1130, w: 520, h: 600, r0: '-8deg', r1: '-2deg', t: S[2] - 0.2 },
  ];
  const tape = (c: string) => `<div style="position:absolute;top:-26px;left:50%;width:170px;height:54px;margin-left:-85px;background:${c};opacity:.75;transform:rotate(-3deg);box-shadow:0 2px 6px rgba(0,0,0,.08)"></div>`;
  let body = `<div class="scene" style="animation:${sceneAnim(0, end)}">
    <div class="paper"></div><div class="grain"></div>
    <div class="abs hand" style="top:140px;left:90px;font-size:96px;color:${p.accent};transform:rotate(-6deg);animation:${a('riseSm', 0.7, -0.4)}">ok, obsessed</div>
    <div class="abs serif" style="top:290px;left:90px;right:90px;font-size:${fit(hook, 82, 30)}px;line-height:1.05;font-weight:500">${words(hook, -0.5, 0.05, { highlight: `${p.accent}55` })}</div>`;
  cards.forEach((c, i) => {
    const img = pick(I, i);
    const cap = det[i]?.headline || ctx.pack.styling[i]?.occasion || '';
    body += `<div class="abs" style="left:${c.x}px;top:${c.y}px;width:${c.w}px;height:${c.h + 110}px;background:#FFFDF9;padding:22px 22px 0 22px;box-shadow:0 18px 40px rgba(40,25,20,.18);--r0:${c.r0};--r1:${c.r1};animation:${a('drop', 1.0, c.t, 'cubic-bezier(.2,.9,.25,1.1)')}">
      ${tape(i === 1 ? p.accent : p.bg2)}
      <div class="frame" style="position:relative;width:100%;height:${c.h - 22}px;background:${photoBgFor(p)}"><div class="ph" style="background-image:url('${img?.dataUrl || ''}');background-position:center 22%;${img?.studio ? 'mix-blend-mode:multiply;' : ''}animation:${a('kb', end - c.t + 1, c.t, 'cubic-bezier(.45,.05,.35,1)')};--s0:1.08;--s1:1.0;--x0:0px;--x1:0px;--y0:0px;--y1:0px"></div></div>
      <div class="hand" style="font-size:${fit(cap, 50, 22)}px;text-align:center;padding-top:18px;color:#3a2a28;animation:${a('fadeIn', 0.6, c.t + 0.7)}">${esc(cap)}</div></div>`;
  });
  body += `${det[0]?.sub ? `<div class="abs" style="left:640px;top:600px;max-width:360px;background:${p.ink};color:${p.bg};border-radius:22px;padding:20px 26px;font-size:28px;line-height:1.3;animation:${a('popIn', 0.5, S[1] + 0.9)}">${esc(det[0].sub)}</div>` : ''}
    ${det[1]?.sub ? `<div class="abs" style="right:60px;top:1290px;max-width:380px;background:${p.ink};color:${p.bg};border-radius:22px;padding:20px 26px;font-size:28px;line-height:1.3;transform:rotate(2deg);animation:${a('popIn', 0.5, S[2] + 0.6)}">${esc(det[1].sub)}</div>` : ''}
    ${doodleHeart(p.accent, 700, 1600, 110, S[2] + 1.2)}
  </div>`;
  return body;
}

/** "Meet the …": the product's big moment, full-bleed when there is a lifestyle shot, else in an arch. */
function revealScene(ctx: TemplateCtx, p: Palette, img: RenderImage | undefined, s: number, e: number, kind: Trans, label: string): string {
  const name = ctx.pack.shortName;
  const pb = photoBgFor(p);
  if (img && !img.studio) {
    return `<div class="scene" style="animation:${sceneAnim(s, e, kind)}">
      <div class="frame" style="inset:0;background:${pb}"><div class="ph" style="background-image:url('${img.dataUrl}');background-position:center 25%;animation:${a('kb', e - s + 0.6, s, 'cubic-bezier(.45,.05,.35,1)')};--s0:1.16;--s1:1.03;--x0:0px;--x1:0px;--y0:20px;--y1:-10px"></div></div>
      <div class="abs" style="inset:auto 0 0 0;height:1000px;background:linear-gradient(rgba(0,0,0,0) 0%, ${p.scrim} 62%, ${p.scrim} 100%)"></div>
      <div class="abs center label onphoto" style="top:1150px;color:${p.onPhoto};opacity:.9;animation:${a('riseSm', 0.6, s + 0.15)}">${esc(label)}</div>
      <div class="abs center script onphoto" style="top:1200px;font-size:120px;line-height:1;color:${p.onPhoto};animation:${a('riseSm', 0.7, s + 0.25)}">meet the</div>
      <div class="abs center serif onphoto" style="top:1330px;padding:0 70px;font-size:${fit(name, 100, 16)}px;line-height:1.04;color:${p.onPhoto};font-weight:500">${words(name, s + 0.5, 0.07)}</div>
      ${underline(p.onPhoto, 330, 1560, 420, s + 1.1)}
      ${brandStamp(p, 830, 190, s + 0.6, true)}
      ${bokeh(s + 0.2, e - s, 1)}
    </div>`;
  }
  return `<div class="scene" style="animation:${sceneAnim(s, e, kind)}">
    <div class="paper"></div><div class="grain"></div>
    ${photo(img, { box: { x: 130, y: 150, w: 820, h: 1120 }, shape: 'arch', photoBg: pb, enter: a('archIn', 0.9, s), kb: { start: s, dur: e - s + 0.6, s0: 1.12, s1: 1.0 } })}
    <div class="abs center label" style="top:1310px;color:${p.accent};animation:${a('riseSm', 0.6, s + 0.15)}">${esc(label)}</div>
    <div class="abs center script" style="top:1350px;font-size:110px;line-height:1;color:${p.accent};animation:${a('riseSm', 0.7, s + 0.25)}">meet the</div>
    <div class="abs center serif" style="top:1470px;padding:0 70px;font-size:${fit(name, 92, 18)}px;line-height:1.04;font-weight:500">${words(name, s + 0.5, 0.07)}</div>
    <div class="abs" style="top:190px;left:120px;font-size:46px;color:${p.accent};animation:twinkle 1.7s ease-in-out ${r2(s + 0.8)}s infinite">✦</div>
    <div class="abs" style="top:330px;left:900px;font-size:34px;color:${p.accent};animation:twinkle 1.4s ease-in-out ${r2(s + 1.1)}s infinite">✧</div>
    ${brandStamp(p, 800, 1080, s + 0.6)}
  </div>`;
}

/** Detail on a full-bleed lifestyle photo (or the listing's real clip). */
function detailFull(ctx: TemplateCtx, p: Palette, d: DetailLine, n: number, img: RenderImage | undefined, s: number, e: number, kind: Trans, useClip: boolean): string {
  const pb = photoBgFor(p);
  return `<div class="scene" style="animation:${sceneAnim(s, e, kind)}">
    <div class="frame" style="inset:0;background:${pb}">${useClip ? clip(ctx.clips![0], s) : `<div class="ph" style="background-image:url('${img?.dataUrl || ''}');background-position:center 30%;${img?.studio ? 'mix-blend-mode:multiply;' : ''}animation:${a('kb', e - s + 0.6, s, 'cubic-bezier(.45,.05,.35,1)')};--s0:1.12;--s1:1.02;--x0:0px;--x1:0px;--y0:-20px;--y1:10px"></div>`}</div>
    <div class="abs" style="inset:0 0 auto 0;height:1050px;background:linear-gradient(${p.scrim} 0%, ${p.scrim} 45%, rgba(0,0,0,0) 100%)"></div>
    <div class="abs center" style="top:200px;padding:0 90px;display:flex;flex-direction:column;align-items:center">
      <div class="serif onphoto" style="font-style:italic;font-size:64px;color:${p.onPhoto};opacity:.9;animation:${a('riseSm', 0.6, s + 0.1)}">0${n}</div>
      <div class="serif onphoto" style="margin-top:10px;font-size:${fit(d.headline, 96, 20)}px;line-height:1.05;color:${p.onPhoto};font-weight:500">${words(d.headline, s + 0.2)}</div>
      ${underline(p.onPhoto, 0, 0, 460, s + 0.75).replace('class="abs doodle" style="left:0px;top:0px;', 'class="doodle" style="position:relative;display:block;margin-top:14px;')}
      <div class="onphoto" style="margin-top:22px;font-size:${fit(d.sub, 42, 60, 0.75)}px;line-height:1.35;color:${p.onPhoto};font-weight:400;animation:${a('riseSm', 0.8, s + 0.6)}">${esc(d.sub)}</div>
    </div>
  </div>`;
}

const PAPER_NOTES = ['look closer', 'love this ♡', 'the details ♡', 'so pretty', 'yes please'];

/** Detail on paper: big numeral, headline with marker swipe, photo card below, handwritten note. */
function detailPaper(ctx: TemplateCtx, p: Palette, d: DetailLine, n: number, img: RenderImage | undefined, s: number, e: number, kind: Trans): string {
  const left = n % 2 === 0;
  return `<div class="scene" style="animation:${sceneAnim(s, e, kind)}">
    <div class="paper"></div><div class="grain"></div>
    <div class="abs serif" style="top:200px;${left ? 'left:90px' : 'right:90px'};font-style:italic;font-size:150px;line-height:1;color:${p.accent}99;animation:${a('riseSm', 0.7, s)}">0${n}</div>
    <div class="abs serif" style="top:250px;${left ? 'left:300px;right:80px' : 'left:80px;right:300px'};font-size:${fit(d.headline, 80, 18)}px;line-height:1.05;font-weight:500;${left ? '' : 'text-align:right'}">${words(d.headline, s + 0.15, 0.06, { highlight: `${p.accent}44` })}</div>
    <div class="abs" style="top:500px;left:110px;right:110px;text-align:center;font-size:${fit(d.sub, 38, 60, 0.8)}px;line-height:1.38;color:${p.soft};font-weight:400;animation:${a('riseSm', 0.8, s + 0.55)}">${esc(d.sub)}</div>
    ${photo(img, { box: { x: 80, y: 690, w: 920, h: 1130 }, shape: 'round', radius: 34, photoBg: photoBgFor(p), enter: a('rise', 0.9, s), kb: { start: s, dur: e - s + 0.6, s0: 1.1, s1: 1.02, x0: left ? -16 : 16, x1: 0 } })}
    <div class="abs hand" style="top:640px;${left ? 'right:120px' : 'left:120px'};font-size:54px;color:${p.accent};transform:rotate(${left ? 4 : -5}deg);animation:${a('popIn', 0.4, s + 1.0)}">${pick(PAPER_NOTES, n + ctx.variant)}</div>
  </div>`;
}

/** Detail as a slow macro pan over the photo with a floating fact card. */
function detailMacro(ctx: TemplateCtx, p: Palette, d: DetailLine, n: number, img: RenderImage | undefined, s: number, e: number, kind: Trans): string {
  const pans = [{ y0: 220, y1: 120, pos: 'center 15%' }, { y0: 40, y1: -60, pos: 'center 45%' }, { y0: -120, y1: -220, pos: 'center 75%' }, { y0: 120, y1: 20, pos: 'center 30%' }];
  const pan = pick(pans, n - 1);
  const odd = n % 2 === 0;
  return `<div class="scene" style="animation:${sceneAnim(s, e, kind)}">
    <div class="frame" style="inset:0;background:${photoBgFor(p)}"><div class="ph" style="background-image:url('${img?.dataUrl || ''}');background-position:${pan.pos};${img?.studio ? 'mix-blend-mode:multiply;' : ''}animation:${a('kb', e - s + 0.6, s, 'cubic-bezier(.45,.05,.35,1)')};--s0:2.0;--s1:2.15;--x0:0px;--x1:${odd ? 30 : -30}px;--y0:${pan.y0}px;--y1:${pan.y1}px"></div></div>
    <div class="abs" style="left:80px;right:80px;top:250px;background:${p.bg}EE;border-radius:30px;padding:40px 48px;box-shadow:0 20px 60px rgba(0,0,0,.12);transform:rotate(${odd ? 1 : -1}deg);animation:${a('rise', 0.7, s + 0.1)}">
      <div class="label" style="color:${p.accent}">Detail 0${n}</div>
      <div class="serif" style="margin-top:12px;font-size:${fit(d.headline, 70, 20)}px;line-height:1.05;font-weight:500">${words(d.headline, s + 0.25, 0.05, { highlight: `${p.accent}44` })}</div>
      <div style="margin-top:14px;font-size:${fit(d.sub, 34, 60, 0.8)}px;line-height:1.35;color:${p.soft}">${esc(d.sub)}</div></div>
    <div class="abs hand" style="top:1180px;left:${odd ? 600 : 140}px;font-size:58px;color:#FFF8F0;text-shadow:0 2px 12px rgba(0,0,0,.5);transform:rotate(${odd ? 5 : -6}deg);animation:${a('popIn', 0.4, s + 0.9)}">${pick(['see that?', 'so good', 'swoon', 'the details ♡'], n - 1)}</div>
  </div>`;
}

/** One styling look (occasion, pairing line, photo, 3-step progress). */
function lookScene(ctx: TemplateCtx, p: Palette, st: StylingLine, i: number, img: RenderImage | undefined, s: number, e: number, kind: Trans): string {
  return `<div class="scene" style="animation:${sceneAnim(s, e, kind)}">
    <div class="paper"></div><div class="grain"></div>
    <div class="abs serif" style="top:150px;right:50px;font-style:italic;font-size:300px;line-height:1;color:${p.accent}2E;animation:${a('fadeIn', 0.8, s)}">0${i + 1}</div>
    <div class="abs label" style="top:230px;left:100px;color:${p.accent};animation:${a('riseSm', 0.6, s + 0.05)}">Look 0${i + 1}</div>
    <div class="abs serif" style="top:280px;left:96px;right:330px;font-size:${fit(st.occasion, 120, 9)}px;line-height:1;font-weight:500">${words(st.occasion, s + 0.1, 0.06, { highlight: `${p.accent}44` })}</div>
    <div class="abs serif" style="top:450px;left:100px;right:120px;font-style:italic;font-size:${fit(st.line, 54, 36)}px;line-height:1.15;color:${p.soft};animation:${a('riseSm', 0.8, s + 0.45)}">${esc(st.line)}</div>
    ${photo(img, { box: { x: 100, y: formulaItems(st.line).length ? 730 : 660, w: 880, h: formulaItems(st.line).length ? 940 : 1010 }, shape: 'round', radius: 30, photoBg: photoBgFor(p), enter: a('revealUp', 0.9, s, EASE), kb: { start: s, dur: e - s + 0.6, s0: 1.12, s1: 1.02, y0: 20, y1: 0 } })}
    ${(() => { const items = formulaItems(st.line); if (!items.length) return ''; const chip = (t: string, hi: boolean, d: number) => `<div style="padding:12px 22px;border-radius:30px;background:${hi ? p.accent : '#FFFDF8'};color:${hi ? '#FFFDF8' : '#3A2A28'};font:500 26px 'Jost',sans-serif;box-shadow:0 4px 12px rgba(0,0,0,.10);white-space:nowrap;animation:${a('popIn', 0.35, d)}">${esc(t)}</div>`;
      return `<div class="abs" style="top:640px;left:100px;right:100px;display:flex;flex-wrap:nowrap;gap:10px;align-items:center;overflow:hidden">${chip(`the ${ctx.pack.productType}`, true, s + 0.7)}${items.map((it, j) => `<span style="font:500 34px 'Jost';color:${p.accent};animation:${a('popIn', 0.3, s + 0.8 + j * 0.15)}">+</span>${chip(it, false, s + 0.85 + j * 0.15)}`).join('')}</div>`; })()}
    <div class="abs" style="top:1720px;left:100px;width:880px;display:flex;gap:16px">${[0, 1, 2].map((k) => `<div style="flex:1;height:6px;border-radius:6px;background:${k <= i ? p.accent : p.bg2}"></div>`).join('')}</div>
  </div>`;
}

/** Editorial "How to style it": tall photo + the three occasions arriving one by one. */
function styleSummary(ctx: TemplateCtx, p: Palette, img: RenderImage | undefined, s: number, e: number, kind: Trans): string {
  const st = ctx.pack.styling;
  const step = Math.max(0.6, (e - s - 1) / 3);
  return `<div class="scene" style="animation:${sceneAnim(s, e, kind)}">
    <div class="paper"></div><div class="grain"></div>
    ${topLabel(p, 'How to style it', s + 0.05)}
    ${photo(img, { box: { x: 70, y: 300, w: 450, h: 1240 }, shape: 'round', radius: 240, photoBg: photoBgFor(p), enter: a('rise', 0.9, s), kb: { start: s, dur: e - s + 0.6, s0: 1.04, s1: 1.14 } })}
    ${st.map((x, i) => `<div class="abs" style="left:575px;right:70px;top:${360 + i * 400}px;animation:${a('slideL', 0.6, s + 0.1 + i * step)}">
        <div class="label" style="color:${p.accent};font-size:25px">${esc(x.occasion)}</div>
        <div class="serif" style="margin-top:14px;font-size:${fit(x.line, 52, 34)}px;line-height:1.12;font-style:italic">${esc(x.line)}</div>
        ${underline(p.accent, 0, 0, 160, s + 0.75 + i * step, 0).replace('class="abs doodle" style="left:0px;top:0px;', 'class="doodle" style="position:relative;display:block;margin-top:18px;')}</div>`).join('')}
  </div>`;
}

/** Moodboard flavour of the styling beat: three taped polaroids, one per occasion. */
function styleBoard(ctx: TemplateCtx, p: Palette, pics: (RenderImage | undefined)[], s: number, e: number, kind: Trans): string {
  const st = ctx.pack.styling.slice(0, 3);
  const step = Math.max(0.55, (e - s - 0.9) / 3);
  const spots = [{ x: 70, y: 380, r0: '-12deg', r1: '-4deg' }, { x: 560, y: 520, r0: '10deg', r1: '3deg' }, { x: 250, y: 1080, r0: '-6deg', r1: '-1deg' }];
  return `<div class="scene" style="animation:${sceneAnim(s, e, kind)}">
    <div class="paper"></div><div class="grain"></div>
    <div class="abs hand" style="top:150px;left:90px;font-size:92px;color:${p.accent};transform:rotate(-4deg);animation:${a('riseSm', 0.6, s + 0.05)}">where to wear it</div>
    ${underline(p.accent, 100, 270, 520, s + 0.5)}
    ${st.map((x, i) => {
      const c = spots[i];
      const img = pics[i];
      return `<div class="abs" style="left:${c.x}px;top:${c.y}px;width:450px;height:640px;background:#FFFDF9;padding:20px 20px 0;box-shadow:0 18px 40px rgba(40,25,20,.18);--r0:${c.r0};--r1:${c.r1};animation:${a('drop', 0.9, s + i * step, 'cubic-bezier(.2,.9,.25,1.1)')}">
        <div style="position:absolute;top:-24px;left:50%;width:150px;height:50px;margin-left:-75px;background:${i === 1 ? p.accent : p.bg2};opacity:.75;transform:rotate(3deg)"></div>
        <div class="frame" style="position:relative;width:100%;height:470px;background:${photoBgFor(p)}"><div class="ph" style="background-image:url('${img?.dataUrl || ''}');background-position:center 22%;${img?.studio ? 'mix-blend-mode:multiply;' : ''}animation:${a('kb', e - s + 0.6, s, 'cubic-bezier(.45,.05,.35,1)')};--s0:1.1;--s1:1.0;--x0:0px;--x1:0px;--y0:0px;--y1:0px"></div></div>
        <div class="hand" style="font-size:54px;text-align:center;padding-top:10px;color:#3a2a28;line-height:1">${esc(x.occasion.toLowerCase())}</div>
        <div style="font-size:24px;text-align:center;padding:6px 14px 0;color:#6a5a55;line-height:1.25">${esc(x.line)}</div></div>`;
    }).join('')}
    ${doodleHeart(p.accent, 800, 1250, 130, s + 0.25 + 3 * step)}
  </div>`;
}

/** "Every angle": one big frame flipping through the gallery, thumbnails underneath light up in turn. */
function galleryScene(ctx: TemplateCtx, p: Palette, I: RenderImage[], s: number, e: number, kind: Trans): string {
  const pool = I.length > 1 ? I.slice(1, 5) : I;
  const crops = ['center 22%', 'center 55%', 'center 80%', 'center 35%'];
  const pics = pool.length >= 3 ? pool : [0, 1, 2].map((k) => pool[k % Math.max(1, pool.length)]);
  const n = pics.length;
  const step = (e - s - 0.2) / n;
  const pb = photoBgFor(p);
  const tw = Math.min(200, Math.floor((900 - (n - 1) * 24) / n));
  const thumbs = pics.map((img, k) => `<div style="position:relative;width:${tw}px;height:${Math.round(tw * 1.3)}px;border-radius:18px;overflow:hidden;background:${pb};box-shadow:0 8px 20px rgba(40,25,20,.12);animation:${a('riseSm', 0.5, s + 0.15 + k * 0.08)}">
      <div class="ph" style="background-image:url('${img?.dataUrl || ''}');background-position:${pool.length >= 3 ? 'center 22%' : crops[k]};${img?.studio ? 'mix-blend-mode:multiply;' : ''}"></div>
      <div style="position:absolute;inset:0;border:5px solid ${p.accent};border-radius:18px;opacity:0;animation:${a('fadeIn', 0.2, s + k * step, 'linear')}${k < n - 1 ? `, hide 0.01s linear ${r2(s + (k + 1) * step)}s forwards` : ''}"></div></div>`).join('');
  const big = pics.map((img, k) => `<div class="frame" style="left:90px;top:300px;width:900px;height:1150px;border-radius:36px;background:${pb};opacity:${k === 0 ? 1 : 0};${k > 0 ? `animation:${a('inFade', 0.35, s + k * step)}` : ''}">
      <div class="ph" style="background-image:url('${img?.dataUrl || ''}');background-position:${pool.length >= 3 ? 'center 22%' : crops[k]};${img?.studio ? 'mix-blend-mode:multiply;' : ''}animation:${a('kb', step + 0.8, s + k * step, 'cubic-bezier(.45,.05,.35,1)')};--s0:1.12;--s1:1.02;--x0:${k % 2 ? 14 : -14}px;--x1:0px;--y0:0px;--y1:0px"></div></div>`).join('');
  return `<div class="scene" style="animation:${sceneAnim(s, e, kind)}">
    <div class="paper"></div><div class="grain"></div>
    ${topLabel(p, 'Every angle', s + 0.05, 180)}
    ${big}
    <div class="abs" style="top:1490px;left:90px;width:900px;display:flex;justify-content:space-between">${thumbs}</div>
    <div class="abs hand" style="top:225px;right:110px;font-size:52px;color:${p.accent};transform:rotate(5deg);animation:${a('popIn', 0.4, s + 0.8)}">swipe-worthy</div>
  </div>`;
}

/** "Why you'll love it": three reasons checked off by hand, photo below, a nudge to save. */
function checklistScene(ctx: TemplateCtx, p: Palette, img: RenderImage | undefined, s: number, e: number, kind: Trans): string {
  const items = ctx.pack.details.slice(0, 3);
  const step = Math.max(0.55, (e - s - 1.2) / Math.max(1, items.length));
  const box = (t: number) => `<svg style="width:74px;height:74px;flex:none;overflow:visible" viewBox="0 0 100 100">
      <rect x="8" y="10" width="82" height="80" rx="14" fill="none" stroke="${p.ink}" stroke-width="5" opacity=".75"/>
      <path class="doodle" d="M22 52 L 43 72 L 86 20" pathLength="1" fill="none" stroke="${p.accent}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" style="stroke-dasharray:1;stroke-dashoffset:1;animation:${a('draw', 0.45, t, 'ease-out', 'forwards')}"/></svg>`;
  return `<div class="scene" style="animation:${sceneAnim(s, e, kind)}">
    <div class="paper"></div><div class="grain"></div>
    ${topLabel(p, "Why you'll love it", s + 0.05, 180)}
    ${items.map((d, i) => `<div class="abs" style="left:110px;right:100px;top:${290 + i * 215}px;display:flex;gap:34px;align-items:flex-start;animation:${a('slideL', 0.5, s + 0.05 + i * step)}">
        ${box(s + 0.4 + i * step)}
        <div><div class="serif" style="font-size:${fit(d.headline, 60, 22)}px;line-height:1.05;font-weight:500">${esc(d.headline)}</div>
        <div style="margin-top:8px;font-size:${fit(d.sub, 30, 56, 0.8)}px;line-height:1.3;color:${p.soft}">${esc(d.sub)}</div></div></div>`).join('')}
    ${photo(img, { box: { x: 250, y: 965, w: 580, h: 720 }, shape: 'arch', photoBg: photoBgFor(p), enter: a('archIn', 0.8, s), kb: { start: s, dur: e - s + 0.6, s0: 1.1, s1: 1.0 } })}
    <div class="abs hand" style="top:1180px;left:60px;font-size:60px;color:${p.accent};transform:rotate(-8deg);animation:${a('popIn', 0.4, e - 1.3)}">save this ♡</div>
    ${doodleArrow(p.accent, 90, 1260, 130, e - 1.1)}
  </div>`;
}

/** "Which one's you?": the three looks side by side, asking her to pick (comments help reach). */
function triptychScene(ctx: TemplateCtx, p: Palette, pics: (RenderImage | undefined)[], s: number, e: number, kind: Trans): string {
  const st = ctx.pack.styling.slice(0, 3);
  return `<div class="scene" style="animation:${sceneAnim(s, e, kind)}">
    <div class="paper"></div><div class="grain"></div>
    <div class="abs center serif" style="top:230px;font-size:104px;line-height:1;font-weight:500">${words("Which one's you?", s + 0.1, 0.07, { highlight: `${p.accent}55` })}</div>
    ${st.map((x, i) => `<div class="abs" style="left:${60 + i * 330}px;top:470px;width:300px;animation:${a('rise', 0.7, s + 0.35 + i * 0.25)}">
        <div class="frame" style="position:relative;width:300px;height:760px;border-radius:150px 150px 22px 22px;background:${photoBgFor(p)}"><div class="ph" style="background-image:url('${pics[i]?.dataUrl || ''}');background-position:center 22%;${pics[i]?.studio ? 'mix-blend-mode:multiply;' : ''}animation:${a('kb', e - s + 0.6, s, 'cubic-bezier(.45,.05,.35,1)')};--s0:1.12;--s1:1.0;--x0:0px;--x1:0px;--y0:0px;--y1:0px"></div></div>
        <div style="margin:-46px auto 0;position:relative;width:92px;height:92px;border-radius:50%;background:${p.ink};color:${p.bg};display:flex;align-items:center;justify-content:center;font:500 46px 'Cormorant Garamond',serif">${i + 1}</div>
        <div class="label" style="margin-top:16px;text-align:center;font-size:24px;letter-spacing:.2em;color:${p.accent}">${esc(x.occasion)}</div></div>`).join('')}
    <div class="abs center hand" style="top:1480px;font-size:66px;color:${p.accent};animation:${a('popIn', 0.5, s + 1.3)}">tell me in the comments ♡</div>
  </div>`;
}

// ── buyer-question scenes: will it fit, which colour, is it for me ─────────────────────────

/** Fashion colour names → swatch colours (patterns get a two-tone swatch). Unknown names use the palette. */
const COLOR_WORDS: Array<[RegExp, string]> = [
  [/leopard|cheetah/, 'linear-gradient(135deg,#C89B5E 0 30%,#3A2A1E 30% 40%,#C89B5E 40% 70%,#3A2A1E 70% 80%,#C89B5E 80%)'],
  [/floral|flower|print/, 'radial-gradient(circle at 30% 30%,#F2A7B5 0 18%,transparent 19%),radial-gradient(circle at 70% 65%,#F7D27A 0 16%,transparent 17%),#8DAA91'],
  [/stripe/, 'repeating-linear-gradient(90deg,#F5EFE6 0 8px,#2E3A59 8px 14px)'],
  [/plaid|check/, 'repeating-linear-gradient(0deg,rgba(120,30,40,.6) 0 6px,transparent 6px 14px),repeating-linear-gradient(90deg,rgba(120,30,40,.6) 0 6px,#E9DCC8 6px 14px)'],
  [/black|onyx|jet/, '#1E1B1A'], [/charcoal/, '#3B3B3D'], [/(dark|heather) gr[ae]y/, '#5E5E62'], [/gr[ae]y|grey|silver|ash/, '#A7A6A8'],
  [/off.?white|ivory|cream|vanilla|ecru/, '#F3EBDD'], [/white|snow/, '#FAFAF7'], [/oatmeal|oat|sand|nude/, '#D9C7AE'], [/beige|khaki|stone|taupe/, '#C8B49A'],
  [/camel|caramel|tan|toffee/, '#B98A57'], [/hazel|mocha|coffee|cocoa|chocolate|brown|espresso/, '#6B4A35'], [/rust|cinnamon|terracotta|brick/, '#A9532E'],
  [/burgundy|wine|maroon|merlot|claret/, '#6E1F2E'], [/red|cherry|scarlet/, '#B3262E'], [/hot pink|fuchsia|magenta/, '#D1307A'], [/blush|light pink|baby pink/, '#F1C6C6'],
  [/pink|rose/, '#E39AA6'], [/mauve|dusty/, '#B88A92'], [/lavender|lilac/, '#C3B1DA'], [/purple|plum|violet|grape/, '#6D3F7A'],
  [/navy|midnight/, '#1F2A44'], [/royal|cobalt/, '#2C4BA0'], [/sky|light blue|baby blue|powder/, '#A9C8E6'], [/denim|blue/, '#4F6F96'],
  [/teal|turquoise/, '#2E7C7B'], [/mint/, '#B5DDC8'], [/sage/, '#A8B79A'], [/olive|army|khaki green/, '#6F7046'], [/emerald|hunter|dark green|forest/, '#24563F'], [/green/, '#4D8B5C'],
  [/mustard|ochre/, '#C9A13B'], [/yellow|lemon|butter/, '#F0D67A'], [/apricot|peach/, '#F2B38E'], [/coral/, '#EE7F6B'], [/orange/, '#E07B39'], [/gold|champagne/, '#CBAE76'],
];
function swatchFor(name: string, p: Palette): string {
  const n = name.toLowerCase();
  for (const [re, c] of COLOR_WORDS) if (re.test(n)) return c;
  return p.bg2;
}

/** Soft out-of-focus light dots drifting upwards (used on the reveal and the end card). */
function bokeh(start: number, dur: number, seed: number, color = 'rgba(255,236,214,.55)'): string {
  let out = '';
  for (let i = 0; i < 9; i++) {
    const r = ((seed * 31 + i * 97) % 100) / 100;
    const x = Math.round(60 + ((i * 113 + seed * 7) % 960));
    const y = Math.round(900 + r * 900);
    const size = Math.round(18 + r * 46);
    out += `<div class="abs" style="left:${x}px;top:${y}px;width:${size}px;height:${size}px;border-radius:50%;background:radial-gradient(circle, ${color} 0%, rgba(255,255,255,0) 70%);filter:blur(${(r * 3).toFixed(1)}px);animation:${a('floatUp', dur + 1, start + r * 0.8, 'linear')}"></div>`;
  }
  return out;
}

/** A small rotating brand stamp ("BELLEBLISS PICK"), like a sticker on a lookbook page. */
function brandStamp(p: Palette, x: number, y: number, start: number, onPhoto = false): string {
  const ink = onPhoto ? p.onPhoto : p.accent;
  const text = 'BELLEBLISS PICK · BELLEBLISS PICK · ';
  return `<div class="abs" style="left:${x}px;top:${y}px;width:190px;height:190px;animation:${a('stickerIn', 0.6, start, 'cubic-bezier(.2,.9,.25,1.2)')}">
    <svg viewBox="0 0 200 200" style="width:190px;height:190px;animation:spin 14s linear ${r2(start)}s infinite;overflow:visible">
      <defs><path id="stampPath" d="M100,100 m-74,0 a74,74 0 1,1 148,0 a74,74 0 1,1 -148,0"/></defs>
      <circle cx="100" cy="100" r="96" fill="${onPhoto ? 'rgba(0,0,0,.18)' : '#FFFDF8'}" stroke="${ink}" stroke-width="2.5"/>
      <text font-family="Jost, sans-serif" font-size="19" font-weight="500" letter-spacing="4.2" fill="${ink}"><textPath href="#stampPath">${text}</textPath></text>
    </svg>
    <div class="abs" style="inset:0;display:flex;align-items:center;justify-content:center;font-size:54px;color:${ink}">♡</div></div>`;
}

/** "Will it fit?": fit headline, every listed size as a chip, the fit sentence, photo with a drawn tape measure. */
function fitScene(ctx: TemplateCtx, p: Palette, info: BuyerInfo, img: RenderImage | undefined, s: number, e: number, kind: Trans): string {
  const head = info.fitHeadline || (info.sizeRange ? 'Find your size' : 'The fit');
  const sizes = info.sizes.length ? info.sizes.slice(0, 10) : [];
  const chipW = sizes.length > 7 ? 104 : 124;
  const chips = sizes.length
    ? `<div class="abs" style="top:500px;left:90px;right:90px;display:flex;flex-wrap:wrap;justify-content:center;gap:16px">${sizes.map((z, i) => `<div style="min-width:${chipW}px;padding:16px 18px;border-radius:40px;border:2px solid ${p.ink}33;background:#FFFDF8;text-align:center;font:500 ${z.length > 4 ? 26 : 34}px 'Jost',sans-serif;color:#3A2A28;box-shadow:0 6px 16px rgba(40,25,20,.08);animation:${a('popIn', 0.35, s + 0.35 + i * 0.07)}">${esc(z)}</div>`).join('')}</div>`
    : info.sizeRange ? `<div class="abs center serif" style="top:500px;font-size:84px;font-weight:500;animation:${a('popIn', 0.5, s + 0.35)}">Sizes ${esc(info.sizeRange)}</div>` : '';
  const textTop = sizes.length > 6 ? 720 : 640;
  const tape = Array.from({ length: 13 }, (_, i) => `<line x1="0" y1="${i * 60}" x2="${i % 2 ? 22 : 38}" y2="${i * 60}" stroke="${p.ink}" stroke-width="3" opacity=".55"/>`).join('');
  return `<div class="scene" style="animation:${sceneAnim(s, e, kind)}">
    <div class="paper"></div><div class="grain"></div>
    ${topLabel(p, 'Size & fit', s + 0.05, 180)}
    <div class="abs center serif" style="top:255px;padding:0 90px;font-size:${fit(head, 104, 16)}px;line-height:1.02;font-weight:500">${words(head, s + 0.15, 0.07, { highlight: `${p.accent}55` })}</div>
    ${chips}
    ${info.fitText ? `<div class="abs" style="top:${textTop}px;left:120px;right:120px;text-align:center;font-size:${fit(info.fitText, 38, 60, 0.8)}px;line-height:1.36;color:${p.soft};animation:${a('riseSm', 0.7, s + 0.8)}">${esc(info.fitText)}</div>` : ''}
    ${photo(img, { box: { x: 210, y: textTop + 170, w: 660, h: 1720 - textTop - 170 }, shape: 'round', radius: 30, photoBg: photoBgFor(p), enter: a('rise', 0.8, s + 0.2), kb: { start: s, dur: e - s + 0.6, s0: 1.1, s1: 1.0 } })}
    <div class="abs" style="left:120px;top:${textTop + 170}px;width:56px;height:${1720 - textTop - 170}px;border-radius:8px;background:#F4D9A8;box-shadow:0 6px 14px rgba(40,25,20,.12);transform-origin:top;animation:${a('revealUp', 0.9, s + 0.5)}">
      <svg style="position:absolute;left:0;top:20px;width:56px;height:100%;overflow:visible">${tape}</svg></div>
    <div class="abs hand" style="top:${textTop + 120}px;right:120px;font-size:52px;color:${p.accent};transform:rotate(5deg);animation:${a('popIn', 0.4, s + 1.1)}">${sizes.length ? 'find yours ♡' : 'good to know'}</div>
  </div>`;
}

/** "Pick your colour": swatches for every listed colour, the one shown is circled by hand. */
function colorsScene(ctx: TemplateCtx, p: Palette, info: BuyerInfo, img: RenderImage | undefined, s: number, e: number, kind: Trans): string {
  const list = info.colors.slice(0, 12);
  const n = info.colors.length;
  const cols = list.length <= 6 ? 3 : 4;
  const cell = cols === 3 ? 260 : 200;
  const dot = cols === 3 ? 130 : 108;
  const sel = info.selectedColor ? list.findIndex((c) => c.toLowerCase() === info.selectedColor!.toLowerCase()) : -1;
  const step = Math.min(0.12, (e - s - 1.4) / Math.max(1, list.length));
  const grid = list.map((c, i) => `<div style="width:${cell}px;display:flex;flex-direction:column;align-items:center;gap:12px;animation:${a('popIn', 0.35, s + 0.5 + i * step)}">
      <div style="position:relative;width:${dot}px;height:${dot}px;border-radius:50%;background:${swatchFor(c, p)};box-shadow:inset 0 0 0 2px rgba(0,0,0,.08), 0 0 0 3px ${p.ink}33, 0 8px 18px rgba(40,25,20,.14)">
        ${i === sel ? `<svg class="doodle" style="position:absolute;left:-18px;top:-18px;width:${dot + 36}px;height:${dot + 36}px;overflow:visible" viewBox="0 0 100 100"><path d="M50 4 C 80 4, 97 24, 96 50 C 95 78, 74 96, 48 96 C 20 95, 4 76, 5 49 C 6 22, 26 6, 55 7" pathLength="1" fill="none" stroke="${p.accent}" stroke-width="3.5" stroke-linecap="round" style="animation:${a('draw', 0.6, s + 1.3, 'ease-out', 'forwards')}"/></svg>` : ''}
      </div>
      <div style="font-size:${c.length > 14 ? 22 : 26}px;line-height:1.15;text-align:center;color:${p.ink};max-width:${cell - 10}px">${esc(c)}</div></div>`).join('');
  return `<div class="scene" style="animation:${sceneAnim(s, e, kind)}">
    <div class="paper"></div><div class="grain"></div>
    ${photo(img, { box: { x: 300, y: 150, w: 480, h: 600 }, shape: 'arch', photoBg: photoBgFor(p), enter: a('archIn', 0.8, s), kb: { start: s, dur: e - s + 0.6, s0: 1.1, s1: 1.0 } })}
    <div class="abs center label" style="top:790px;color:${p.accent};animation:${a('riseSm', 0.5, s + 0.15)}">Pick your colour</div>
    <div class="abs center serif" style="top:840px;font-size:92px;line-height:1;font-weight:500">${words(`Comes in ${n} colours`, s + 0.2, 0.07, { highlight: `${p.accent}55` })}</div>
    <div class="abs" style="top:1000px;left:60px;right:60px;display:flex;flex-wrap:wrap;justify-content:center;row-gap:26px">${grid}</div>
    ${sel >= 0 ? `<div class="abs hand" style="top:200px;right:90px;font-size:50px;color:${p.accent};transform:rotate(6deg);animation:${a('popIn', 0.4, s + 1.5)}">shown here ↓</div>` : ''}
  </div>`;
}

/** "It's for you if…": three reasons she recognises herself in, plus an honest sticky note. */
function forYouScene(ctx: TemplateCtx, p: Palette, info: BuyerInfo, img: RenderImage | undefined, s: number, e: number, kind: Trans): string {
  const lines = info.forYou.slice(0, 3);
  const step = Math.min(0.6, Math.max(0.4, (e - s - 2) / Math.max(1, lines.length)));
  return `<div class="scene" style="animation:${sceneAnim(s, e, kind)}">
    <div class="paper"></div><div class="grain"></div>
    <div class="abs center script" style="top:150px;font-size:118px;line-height:1;color:${p.accent};animation:${a('riseSm', 0.6, s + 0.05)}">it's for you if…</div>
    ${lines.map((l, i) => `<div class="abs" style="left:110px;right:100px;top:${330 + i * 150}px;display:flex;gap:26px;align-items:center;animation:${a('slideL', 0.5, s + 0.25 + i * step)}">
        <div style="flex:none;font-size:52px;color:${p.accent}">♡</div>
        <div class="serif" style="font-size:${fit(l, 60, 28)}px;line-height:1.1;font-weight:500">${esc(l)}</div></div>`).join('')}
    ${photo(img, { box: { x: 110, y: 820, w: 520, h: 700 }, shape: 'arch', photoBg: photoBgFor(p), enter: a('archIn', 0.8, s + 0.2), kb: { start: s, dur: e - s + 0.6, s0: 1.1, s1: 1.0 } })}
    ${info.goodToKnow ? `<div class="abs" style="left:560px;top:1030px;width:430px;padding:46px 34px 34px;background:#FFF6D8;box-shadow:0 16px 34px rgba(50,35,20,.18);transform:rotate(3deg);animation:${a('stickerIn', 0.6, s + 0.45 + lines.length * step)}">
        <div style="position:absolute;top:-20px;left:50%;margin-left:-70px;width:140px;height:42px;background:${p.accent};opacity:.5;transform:rotate(-3deg)"></div>
        <div class="label" style="font-size:22px;color:${p.accent};letter-spacing:.24em">Good to know</div>
        <div class="hand" style="margin-top:10px;font-size:${fit(info.goodToKnow, 50, 40, 0.65)}px;line-height:1.08;color:#3A2A28">${esc(info.goodToKnow)}</div></div>` : ''}
  </div>`;
}

/** "Pair it with A and B" → ["A", "B"] for the outfit-formula chips. */
function formulaItems(line: string): string[] {
  const rest = line.replace(/^.*?\b(?:with|over|into|under)\s+/i, '');
  if (rest === line) return [];
  return rest.split(/,\s*|\s+and\s+|\s*&\s*/i).map((x) => x.replace(/^(a|an|the|your|some)\s+/i, '').replace(/\s+(for|to|at|on|in|so)\b.*$/i, '').replace(/[.,;]+$/, '').trim()).filter((x) => x && x.length <= 22).slice(0, 2);
}


// ── story builder ───────────────────────────────────────────────────────────────────────────
const TRANS_BY_TEMPLATE: Record<VideoTemplateKey, Trans[]> = {
  editorial: ['cut', 'zoom', 'slide', 'cut', 'wipe', 'fade', 'slide', 'fade', 'zoom'],
  threeways: ['cut', 'zoom', 'fade', 'wipe', 'slide', 'slide', 'wipe', 'fade', 'zoom'],
  moodboard: ['cut', 'cut', 'cut', 'wipe', 'slide', 'fade', 'fade', 'zoom'],
  details: ['cut', 'zoom', 'cut', 'slide', 'wipe', 'fade', 'slide', 'fade', 'zoom'],
};

function buildStory(key: VideoTemplateKey, ctx: TemplateCtx): BuiltVideo {
  const p = PALETTES[ctx.pack.palette];
  const I = imgs(ctx);
  const plan = storyPlan(key, ctx.pack, ctx.variant);
  const info = buyerInfo(ctx.pack);
  const revealImg = plan.some((b) => b.kind === 'reveal') ? lifestyle(I) : undefined;
  const next = imageCursor(I, revealImg);
  const mins = plan.map((b) => (b.kind === 'end' && ctx.qrSvg ? Math.max(b.min, 5.6) : b.min));
  const secs = ctx.voice && ctx.voice.seconds.length === plan.length ? ctx.voice.seconds : undefined;
  const tl = timeline(mins, secs);
  const S = tl.starts, E = tl.ends;
  const trans = TRANS_BY_TEMPLATE[key];
  const tr = (i: number): Trans => (i === plan.length - 1 ? 'zoom' : pick(trans, i));
  let body = '';
  let detailNo = 0;
  let clipUsed = false;
  const lookPics: (RenderImage | undefined)[] = [];
  for (let i = 0; i < plan.length; i++) {
    const b = plan[i];
    const s = S[i], e = E[i], k = tr(i);
    switch (b.kind) {
      case 'hook':
        if (key === 'moodboard') {
          // The board stays up through the following two detail beats (cards drop on each).
          const span = plan[1]?.kind === 'detail' && plan[2]?.kind === 'detail' ? 2 : plan[1]?.kind === 'detail' ? 1 : 0;
          const t1 = span >= 1 ? S[1] : 1.2;
          const t2 = span >= 2 ? S[2] : t1 + 1.2;
          body += moodBoard(ctx, p, I, [0, t1, t2], E[span]);
          detailNo += span;
          i += span;
        } else if (key === 'threeways') body += hookThreeways(ctx, p, I, e);
        else if (key === 'details') body += hookDetails(ctx, p, I, e);
        else body += hookEditorial(ctx, p, I, e);
        break;
      case 'reveal':
        body += revealScene(ctx, p, revealImg, s, e, k, key === 'threeways' ? 'the find' : key === 'moodboard' ? 'on the board today' : `${BRAND.short} find`);
        break;
      case 'detail': {
        const d = ctx.pack.details[b.i];
        detailNo++;
        if (key === 'details') body += detailMacro(ctx, p, d, detailNo, next(), s, e, k);
        else if (key === 'editorial') {
          const useClip = !clipUsed && !!ctx.clips?.length;
          const img = next();
          if (useClip || (detailNo % 2 === 1 && img && !img.studio)) { body += detailFull(ctx, p, d, detailNo, img, s, e, k, useClip); clipUsed ||= useClip; }
          else body += detailPaper(ctx, p, d, detailNo, img, s, e, k);
        } else body += detailPaper(ctx, p, d, detailNo, next(), s, e, k);
        break;
      }
      case 'quote':
        body += quoteScene(ctx, p, s, e, k, next());
        break;
      case 'look': {
        const img = next();
        lookPics[b.i] = img;
        body += lookScene(ctx, p, ctx.pack.styling[b.i] || ctx.pack.styling[0], b.i, img, s, e, k);
        break;
      }
      case 'style':
        body += key === 'moodboard' ? styleBoard(ctx, p, [next(), next(), next()], s, e, k) : styleSummary(ctx, p, next(), s, e, k);
        break;
      case 'gallery':
        body += galleryScene(ctx, p, I, s, e, k);
        break;
      case 'checklist':
        body += checklistScene(ctx, p, lifestyle(I, 0), s, e, k);
        break;
      case 'triptych':
        body += triptychScene(ctx, p, [0, 1, 2].map((j) => lookPics[j] || pick(I, j + 1)), s, e, k);
        break;
      case 'fit':
        body += fitScene(ctx, p, info, next(), s, e, k);
        break;
      case 'colors':
        body += colorsScene(ctx, p, info, pick(I, 0), s, e, k);
        break;
      case 'foryou':
        body += forYouScene(ctx, p, info, lifestyle(I, 0), s, e, k);
        break;
      case 'end':
        body += endCard(ctx, p, s, pick(I, 0), k) + bokeh(s + 0.3, E[i] - s, 3);
        break;
    }
  }
  const leaks = [S[1], S[Math.floor(plan.length / 2)], S[plan.length - 1]].filter((x) => x !== undefined && x > 0);
  // "Where do I buy it?" answered while she's interested: a small tag from ~1/3 in until the end card.
  const endAt = S[plan.length - 1] ?? tl.total;
  const tagAt = Math.min(endAt - 4, Math.max(6, tl.total * 0.33));
  const shopTag = tagAt > 0 && endAt - tagAt > 4
    ? `<div class="abs" style="left:56px;top:1488px;opacity:0;animation:${a('riseSm', 0.5, tagAt, 'ease-out')}, hide 0.2s linear ${r2(endAt)}s forwards">
        <span style="display:inline-block;background:rgba(255,248,242,.94);color:#2A1C18;font:600 30px 'Jost',sans-serif;padding:12px 26px;border-radius:999px;box-shadow:0 6px 24px rgba(0,0,0,.18)">Shop the link on this pin ↗</span></div>`
    : '';
  const html = page(baseCss(p, ctx.fontCss, 1080, 1920), `<div class="cam">${body}</div>${shopTag}${captions({ ...ctx, voice: secs ? ctx.voice : undefined }, tl)}${filmLayer(leaks)}`, 1080, 1920);
  const coverTime = key === 'moodboard' ? Math.min(4.2, Math.max(1.5, S[2] ?? 1.5)) : 1.5;
  return { html, duration: tl.total, coverTime, voiceStarts: tl.voiceAt };
}

export function buildVideoTemplate(key: VideoTemplateKey, ctx: TemplateCtx): BuiltVideo {
  return buildStory(VIDEO_TEMPLATES[key] ? key : 'editorial', ctx);
}


// ── Static image pins (1000×1500, 2:3) ──────────────────────────────────────────────────────
const STATIC_CSS_OFF = `.w,.scene{opacity:1!important} *{animation:none!important}`;

/**
 * The video's cover (what shows in search and the home feed before anyone taps). Full-bleed best photo,
 * the search phrase as a big readable headline, the product, and a clear "tap to shop" cue. The old
 * cover was a mid-animation frame: small text on a flat top third and a caption fragment ("picture this").
 */
export function buildVideoCover(ctx: TemplateCtx, kicker: string, headline: string, imageIndex = 0): string {
  const p = PALETTES[ctx.pack.palette];
  const W = 1080, H = 1920;
  const css = baseCss(p, ctx.fontCss, W, H) + STATIC_CSS_OFF;
  const img = pick(ctx.images, imageIndex);
  const body = `<div class="paper"></div>
    ${photo(img, { box: { x: 0, y: 0, w: W, h: H }, shape: 'rect', photoBg: photoBgFor(p), pos: 'center 18%' })}
    <div class="abs" style="left:0;right:0;bottom:0;height:900px;background:linear-gradient(180deg,rgba(20,12,10,0) 0%,rgba(20,12,10,.55) 38%,rgba(20,12,10,.86) 100%)"></div>
    <div class="abs" style="left:0;right:0;top:0;height:260px;background:linear-gradient(180deg,rgba(20,12,10,.38),rgba(20,12,10,0))"></div>
    <div class="abs center" style="top:70px;font:500 30px 'Jost',sans-serif;letter-spacing:.34em;text-transform:uppercase;color:#FFF6EE" >${esc(BRAND.short)}</div>
    <div class="abs center label onphoto" style="top:1290px;color:#F3D9C8;font-size:30px">${esc(kicker)}</div>
    <div class="abs center serif onphoto" style="top:1345px;padding:0 70px;color:#FFFFFF;font-size:${fit(headline, 104, 26)}px;line-height:1.02;font-weight:600">${esc(headline)}</div>
    <div class="abs center" style="top:1735px;display:flex;justify-content:center">
      <span style="display:inline-block;background:#FFF8F2;color:#2A1C18;font:600 34px 'Jost',sans-serif;padding:18px 42px;border-radius:999px;letter-spacing:.02em">Tap to see colours &amp; price ↗</span>
    </div>`;
  return page(css, body, W, H);
}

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
      <div class="abs center serif" style="top:1085px;padding:0 100px;font-size:${fit(headline, 72, 30)}px;line-height:1.05;font-weight:500">${esc(headline)}</div>
      <div class="abs center" style="top:1195px;padding:0 110px;font-size:27px;line-height:1.45;color:${p.ink}">${ctx.pack.details.slice(0, 2).map((d) => `<div>✓ ${esc(d.headline)}</div>`).join('')}</div>
      <div class="abs center" style="top:1350px;font-size:24px;letter-spacing:.28em;text-transform:uppercase;color:${p.soft}">${ctx.pack.styling.map((s) => esc(s.occasion)).join(' · ')}</div>`;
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
