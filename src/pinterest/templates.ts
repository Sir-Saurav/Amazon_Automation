/**
 * BelleBliss visual templates.
 *
 * Every template is a self-contained HTML page (1080×1920 video, 1000×1500 static) built from CSS
 * animations. The renderer pauses every animation and seeks them frame by frame, so output is
 * deterministic and frame-perfect. Design rules (what makes women stop scrolling on Pinterest):
 *  - feels like an editorial/moodboard, not an ad: soft palettes, serif headlines, lots of air;
 *  - text sits in the centre 2:3 safe area (Pinterest may crop 9:16 to 2:3 and draws UI at the bottom);
 *  - studio (white-background) Amazon photos are multiplied onto a brand-colour backdrop, so the model
 *    appears shot on blush/linen paper instead of a catalogue page;
 *  - first frame already shows the hook (autoplay is muted and decides the scroll in ~1 second);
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
  editorial: { label: 'Editorial Lookbook', blurb: 'Hook → 3 details → how to style → shop card. Calm, magazine feel.' },
  threeways: { label: 'Style It 3 Ways', blurb: 'Three occasions, three outfits. The most saved fashion format on Pinterest.' },
  moodboard: { label: 'Moodboard Collage', blurb: 'Polaroids drop onto textured paper with handwritten-style notes.' },
  details: { label: 'Close-up Details', blurb: 'Slow macro pans over fabric and finish with fact captions.' },
};

export const IMAGE_TEMPLATES: Record<ImageTemplateKey, { label: string }> = {
  hero: { label: 'Hero arch pin' },
  collage: { label: 'Collage pin' },
  notes: { label: 'Style notes pin' },
};

export interface TemplateCtx {
  pack: PinPack;
  images: RenderImage[];
  fontCss: string;
  /** Rotates the hook / layout choice so two videos of one product differ. */
  variant: number;
}

export interface BuiltVideo { html: string; duration: number; coverTime: number }

// ── helpers ──────────────────────────────────────────────────────────────────────────────────
const esc = (s: string) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const EASE = 'cubic-bezier(.22,.8,.24,1)';
const r2 = (n: number) => Math.round(n * 100) / 100;

function a(name: string, dur: number, delay: number, ease = EASE, fill = 'both'): string {
  return `${name} ${r2(dur)}s ${ease} ${r2(delay)}s ${fill}`;
}

/** Scene visibility: fade in at `start`, fade out at `end` (omit end for the final scene). */
function sceneAnim(start: number, end?: number, fade = 0.55): string {
  // The opening scene is visible on frame 0: autoplay is muted and the first frame decides the scroll.
  const parts = start === 0 ? [] : [a('fadeIn', fade, start, 'ease-out')];
  if (end !== undefined) parts.push(a('fadeOut', fade, end - fade, 'ease-in', 'forwards'));
  if (start === 0) return `${parts.join(', ') || 'none'};opacity:1`;
  return parts.join(', ');
}

function fit(text: string, base: number, comfortableChars: number, min = 0.55): number {
  const len = Math.max(1, text.length);
  return Math.round(base * Math.max(min, Math.min(1, Math.sqrt(comfortableChars / len))));
}

/** Word-by-word reveal. */
function words(text: string, start: number, step = 0.07, cls = ''): string {
  return esc(text).split(/\s+/).filter(Boolean).map((w, i) =>
    `<span class="w ${cls}" style="animation:${a('wordUp', 0.75, start + i * step)}">${w}</span>`).join(' ');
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
  enter?: string; // animation for the frame itself
  photoBg: string;
}

function photo(img: RenderImage | undefined, o: PhotoOpts): string {
  if (!img) return '';
  const { x, y, w, h } = o.box;
  const radius = o.shape === 'arch' ? `${w / 2}px ${w / 2}px 18px 18px` : o.shape === 'round' ? `${o.radius ?? 28}px` : `${o.radius ?? 0}px`;
  const kb = o.kb ? `animation:${a('kb', o.kb.dur, o.kb.start, 'linear')};--s0:${o.kb.s0 ?? 1.03};--s1:${o.kb.s1 ?? 1.12};--x0:${o.kb.x0 ?? 0}px;--x1:${o.kb.x1 ?? 0}px;--y0:${o.kb.y0 ?? 0}px;--y1:${o.kb.y1 ?? 0}px;` : '';
  const blend = img.studio ? 'mix-blend-mode:multiply;' : '';
  return `<div class="frame" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;border-radius:${radius};background:${o.photoBg};${o.enter ? `animation:${o.enter};` : ''}${o.extraStyle || ''}">
    <div class="ph" style="background-image:url('${img.dataUrl}');background-position:${o.pos || 'center 22%'};${blend}${kb}"></div></div>`;
}

function baseCss(p: Palette, fontCss: string, w: number, h: number): string {
  return `${fontCss}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${w}px;height:${h}px;overflow:hidden;background:${p.bg};color:${p.ink};-webkit-font-smoothing:antialiased;text-rendering:geometricPrecision}
body{font-family:'Jost','Segoe UI',sans-serif}
.serif{font-family:'Cormorant Garamond',Georgia,serif}
.script{font-family:'Pinyon Script','Segoe Script',cursive;font-weight:400}
.scene{position:absolute;inset:0;opacity:0}
.frame{position:absolute;overflow:hidden;isolation:isolate}
.ph{position:absolute;inset:-2px;background-size:cover;background-repeat:no-repeat;will-change:transform}
.abs{position:absolute}
.w{display:inline-block;opacity:0}
.onphoto{text-shadow:0 2px 18px rgba(0,0,0,.45),0 1px 3px rgba(0,0,0,.35)}
.label{font-family:'Jost',sans-serif;font-weight:500;letter-spacing:.32em;text-transform:uppercase;font-size:26px;color:${p.soft}}
.rule{height:2px;background:${p.accent};transform-origin:left center}
.center{text-align:center;left:0;right:0}
.paper{position:absolute;inset:0;background:${p.bg};}
.grain{position:absolute;inset:0;opacity:.18;mix-blend-mode:multiply;background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='260' height='260'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .5  0 0 0 0 .42  0 0 0 0 .38  0 0 0 .55 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")}
@keyframes kb{from{transform:scale(var(--s0)) translate(var(--x0),var(--y0))}to{transform:scale(var(--s1)) translate(var(--x1),var(--y1))}}
@keyframes fadeIn{from{opacity:0}to{opacity:1}}
@keyframes fadeOut{from{opacity:1}to{opacity:0}}
@keyframes rise{from{opacity:0;transform:translateY(46px)}to{opacity:1;transform:none}}
@keyframes riseSm{from{opacity:0;transform:translateY(22px)}to{opacity:1;transform:none}}
@keyframes wordUp{from{opacity:0;transform:translateY(.45em);filter:blur(8px)}to{opacity:1;transform:none;filter:blur(0)}}
@keyframes grow{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes archIn{from{opacity:0;transform:translateY(60px) scale(.96)}to{opacity:1;transform:none}}
@keyframes revealUp{from{clip-path:inset(100% 0 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes zoomOut{from{transform:scale(1)}to{transform:scale(1.06)}}
@keyframes drop{0%{opacity:0;transform:translateY(-120px) rotate(var(--r0)) scale(1.08)}70%{opacity:1}100%{opacity:1;transform:translateY(0) rotate(var(--r1)) scale(1)}}
@keyframes popIn{0%{opacity:0;transform:scale(.85)}100%{opacity:1;transform:scale(1)}}
@keyframes slideL{from{opacity:0;transform:translateX(70px)}to{opacity:1;transform:none}}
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

/** Shared closing card: hero in an arch, name, soft CTA, signature. */
function endCard(ctx: TemplateCtx, p: Palette, start: number, img: RenderImage | undefined): string {
  const { pack } = ctx;
  const name = pack.shortName;
  return `<div class="scene" style="animation:${sceneAnim(start)}">
    <div class="paper"></div>
    ${topLabel(p, 'Shop the look', start + 0.1, 200)}
    ${photo(img, { box: { x: 250, y: 290, w: 580, h: 760 }, shape: 'arch', photoBg: photoBgFor(p), enter: a('archIn', 1, start + 0.05), kb: { start, dur: 4, s0: 1.08, s1: 1.0 } })}
    <div class="abs center serif" style="top:1085px;padding:0 90px;font-size:${fit(name, 74, 22)}px;line-height:1.08;font-weight:500">${words(name, start + 0.35, 0.06)}</div>
    <div class="abs center serif" style="top:1245px;font-style:italic;font-size:44px;color:${p.soft};animation:${a('riseSm', 0.8, start + 0.8)}">${esc(pack.endLine)}</div>
    <div class="abs" style="top:1340px;left:0;right:0;display:flex;justify-content:center;animation:${a('popIn', 0.6, start + 1.1)}">
      <div style="border:2px solid ${p.accent};color:${p.ink};border-radius:60px;padding:20px 46px;font-size:28px;letter-spacing:.24em;text-transform:uppercase;font-weight:500;white-space:nowrap">Tap the link to shop&nbsp;&nbsp;↗</div></div>
    ${signature(p, 1460, start + 1.4, 92)}
  </div>`;
}

/** Choose images: prefer distinct photos, cycling if the listing has few. */
function imgs(ctx: TemplateCtx): RenderImage[] {
  const list = ctx.images.length ? ctx.images : [];
  return list;
}

// ── T1 Editorial Lookbook (≈14 s) ───────────────────────────────────────────────────────────
function editorial(ctx: TemplateCtx): BuiltVideo {
  const p = PALETTES[ctx.pack.palette];
  const I = imgs(ctx);
  const pb = photoBgFor(p);
  const hook = pick(ctx.pack.hooks, ctx.variant);
  const det = ctx.pack.details.slice(0, 3);
  const T = { hook: 0, d: [2.8, 5.2, 7.6], style: 10.0, end: 12.6, total: 15.2 };
  let body = '';

  // Hook — text already visible at frame 0 (wordUp starts at 0 with tiny stagger).
  body += `<div class="scene" style="animation:${sceneAnim(T.hook, T.d[0])}">
    <div class="paper"></div>
    ${topLabel(p, 'The BelleBliss edit', 0)}
    <div class="abs center serif" style="top:270px;padding:0 80px;font-size:${fit(hook, 92, 30)}px;line-height:1.04;font-weight:500">${words(hook, -0.5, 0.05)}</div>
    ${photo(pick(I, 0), { box: { x: 90, y: 640, w: 900, h: 1180 }, shape: 'arch', photoBg: pb, kb: { start: 0, dur: 4, s0: 1.02, s1: 1.12, y1: -18 } })}
  </div>`;

  // Details — alternate layouts.
  det.forEach((d, i) => {
    const s = T.d[i];
    const e = i < det.length - 1 ? T.d[i + 1] : T.style;
    const img = pick(I, i + 1);
    const num = `0${i + 1}`;
    if (img && !img.studio && i % 2 === 0) {
      // Full-bleed lifestyle photo with top scrim.
      body += `<div class="scene" style="animation:${sceneAnim(s, e)}">
        <div class="frame" style="inset:0"><div class="ph" style="background-image:url('${img.dataUrl}');background-position:center 30%;animation:${a('kb', e - s + 0.6, s, 'linear')};--s0:1.12;--s1:1.02;--x0:0px;--x1:0px;--y0:-20px;--y1:10px"></div></div>
        <div class="abs" style="inset:0 0 auto 0;height:1050px;background:linear-gradient(${p.scrim} 0%, ${p.scrim} 45%, rgba(0,0,0,0) 100%)"></div>
        <div class="abs center serif onphoto" style="top:200px;font-style:italic;font-size:64px;color:${p.onPhoto};opacity:.9;animation:${a('riseSm', 0.6, s + 0.1)}">${num}</div>
        <div class="abs center serif onphoto" style="top:300px;padding:0 90px;font-size:${fit(d.headline, 96, 20)}px;line-height:1.05;color:${p.onPhoto};font-weight:500">${words(d.headline, s + 0.2)}</div>
        <div class="abs center onphoto" style="top:560px;padding:0 110px;font-size:42px;line-height:1.35;color:${p.onPhoto};font-weight:400;animation:${a('riseSm', 0.8, s + 0.6)}">${esc(d.sub)}</div>
      </div>`;
    } else {
      const left = i % 2 === 1;
      body += `<div class="scene" style="animation:${sceneAnim(s, e)}">
        <div class="paper"></div>
        <div class="abs serif" style="top:200px;${left ? 'left:90px' : 'right:90px'};font-style:italic;font-size:150px;line-height:1;color:${p.accent}99;animation:${a('riseSm', 0.7, s)}">${num}</div>
        <div class="abs serif" style="top:250px;${left ? 'left:300px;right:80px' : 'left:80px;right:300px'};font-size:${fit(d.headline, 80, 18)}px;line-height:1.05;font-weight:500;${left ? '' : 'text-align:right'}">${words(d.headline, s + 0.15)}</div>
        <div class="abs" style="top:500px;left:110px;right:110px;text-align:center;font-size:38px;line-height:1.38;color:${p.soft};font-weight:400;animation:${a('riseSm', 0.8, s + 0.55)}">${esc(d.sub)}</div>
        ${photo(img, { box: { x: 80, y: 690, w: 920, h: 1130 }, shape: 'round', radius: 34, photoBg: pb, enter: a('rise', 0.9, s), kb: { start: s, dur: e - s + 0.6, s0: 1.1, s1: 1.02, x0: left ? -16 : 16, x1: 0 } })}
      </div>`;
    }
  });

  // How to style it.
  const st = ctx.pack.styling;
  const simg = pick(I, det.length + 1);
  body += `<div class="scene" style="animation:${sceneAnim(T.style, T.end)}">
    <div class="paper"></div><div class="grain"></div>
    ${topLabel(p, 'How to style it', T.style + 0.05)}
    ${photo(simg, { box: { x: 70, y: 300, w: 450, h: 1240 }, shape: 'round', radius: 240, photoBg: pb, enter: a('rise', 0.9, T.style), kb: { start: T.style, dur: 3.6, s0: 1.04, s1: 1.14 } })}
    ${st.map((s, i) => `<div class="abs" style="left:575px;right:70px;top:${360 + i * 400}px;animation:${a('slideL', 0.75, T.style + 0.35 + i * 0.45)}">
        <div class="label" style="color:${p.accent};font-size:25px">${esc(s.occasion)}</div>
        <div class="serif" style="margin-top:14px;font-size:${fit(s.line, 52, 34)}px;line-height:1.12;font-style:italic">${esc(s.line)}</div>
        <div class="rule" style="margin-top:28px;width:120px;opacity:.6"></div></div>`).join('')}
  </div>`;

  body += endCard(ctx, p, T.end, pick(I, 0));
  return { html: page(baseCss(p, ctx.fontCss, 1080, 1920), body, 1080, 1920), duration: T.total, coverTime: 1.6 };
}

// ── T2 Style it 3 ways (≈13 s) ──────────────────────────────────────────────────────────────
function threeways(ctx: TemplateCtx): BuiltVideo {
  const p = PALETTES[ctx.pack.palette];
  const I = imgs(ctx);
  const pb = photoBgFor(p);
  const st = ctx.pack.styling.slice(0, 3);
  const T = { intro: 0, looks: [2.6, 5.0, 7.4], end: 9.8, total: 12.6 };
  const type = ctx.pack.productType;
  let body = `<div class="scene" style="animation:${sceneAnim(0, T.looks[0])}">
    <div class="paper"></div><div class="grain"></div>
    ${topLabel(p, 'Style notes', 0)}
    <div class="abs center serif" style="top:260px;font-size:120px;line-height:1;font-weight:500">${words('3 ways to wear', -0.5, 0.06)}</div>
    <div class="abs center script" style="top:400px;font-size:${fit(`the ${type}`, 120, 14)}px;line-height:1.1;color:${p.accent};animation:${a('riseSm', 0.8, -0.3)}">${esc(`the ${type}`)}</div>
    ${photo(pick(I, 0), { box: { x: 150, y: 650, w: 780, h: 1100 }, shape: 'arch', photoBg: pb, kb: { start: 0, dur: 3.5, s0: 1.0, s1: 1.1 } })}
  </div>`;
  st.forEach((s, i) => {
    const t0 = T.looks[i];
    const t1 = i < 2 ? T.looks[i + 1] : T.end;
    const img = pick(I, i + 1);
    body += `<div class="scene" style="animation:${sceneAnim(t0, t1)}">
      <div class="paper"></div>
      <div class="abs serif" style="top:150px;right:50px;font-style:italic;font-size:300px;line-height:1;color:${p.accent}2E;animation:${a('fadeIn', 0.8, t0)}">0${i + 1}</div>
      <div class="abs label" style="top:230px;left:100px;color:${p.accent};animation:${a('riseSm', 0.6, t0 + 0.05)}">Look 0${i + 1}</div>
      <div class="abs serif" style="top:280px;left:96px;right:330px;font-size:${fit(s.occasion, 120, 9)}px;line-height:1;font-weight:500">${words(s.occasion, t0 + 0.1)}</div>
      <div class="abs serif" style="top:450px;left:100px;right:120px;font-style:italic;font-size:${fit(s.line, 54, 36)}px;line-height:1.15;color:${p.soft};animation:${a('riseSm', 0.8, t0 + 0.45)}">${esc(s.line)}</div>
      ${photo(img, { box: { x: 100, y: 660, w: 880, h: 1010 }, shape: 'round', radius: 30, photoBg: pb, enter: a('revealUp', 0.9, t0, EASE), kb: { start: t0, dur: t1 - t0 + 0.6, s0: 1.12, s1: 1.02, y0: 20, y1: 0 } })}
      <div class="abs" style="top:1720px;left:100px;width:880px;display:flex;gap:16px">${[0, 1, 2].map((k) => `<div style="flex:1;height:6px;border-radius:6px;background:${k <= i ? p.accent : p.bg2}"></div>`).join('')}</div>
    </div>`;
  });
  body += endCard(ctx, p, T.end, pick(I, 0));
  return { html: page(baseCss(p, ctx.fontCss, 1080, 1920), body, 1080, 1920), duration: T.total, coverTime: 1.4 };
}

// ── T3 Moodboard collage (≈12.5 s) ──────────────────────────────────────────────────────────
function moodboard(ctx: TemplateCtx): BuiltVideo {
  const p = PALETTES[ctx.pack.palette];
  const I = imgs(ctx);
  const hook = pick(ctx.pack.hooks, ctx.variant + 1);
  const det = ctx.pack.details;
  const T = { end: 9.4, total: 12.2 };
  const cards = [
    { x: 70, y: 560, w: 560, h: 700, r0: '-14deg', r1: '-5deg', t: -0.9 },
    { x: 470, y: 760, w: 540, h: 680, r0: '12deg', r1: '4deg', t: 1.4 },
    { x: 150, y: 1130, w: 520, h: 600, r0: '-8deg', r1: '-2deg', t: 3.2 },
  ];
  const tape = (c: string) => `<div style="position:absolute;top:-26px;left:50%;width:170px;height:54px;margin-left:-85px;background:${c};opacity:.75;transform:rotate(-3deg);box-shadow:0 2px 6px rgba(0,0,0,.08)"></div>`;
  let body = `<div class="scene" style="animation:${sceneAnim(0, T.end)}">
    <div class="paper"></div><div class="grain"></div>
    <div class="abs script" style="top:150px;left:90px;font-size:96px;color:${p.accent};transform:rotate(-6deg);animation:${a('riseSm', 0.7, -0.4)}">obsessed</div>
    <div class="abs serif" style="top:290px;left:90px;right:90px;font-size:${fit(hook, 82, 30)}px;line-height:1.05;font-weight:500">${words(hook, -0.5, 0.05)}</div>`;
  cards.forEach((c, i) => {
    const img = pick(I, i);
    const cap = det[i]?.headline || ctx.pack.styling[i]?.occasion || '';
    body += `<div class="abs" style="left:${c.x}px;top:${c.y}px;width:${c.w}px;height:${c.h + 110}px;background:#FFFDF9;padding:22px 22px 0 22px;box-shadow:0 18px 40px rgba(40,25,20,.18);--r0:${c.r0};--r1:${c.r1};animation:${a('drop', 1.0, c.t, 'cubic-bezier(.2,.9,.25,1.1)')}">
      ${tape(i === 1 ? p.accent : p.bg2)}
      <div class="frame" style="position:relative;width:100%;height:${c.h - 22}px;background:${photoBgFor(p)}"><div class="ph" style="background-image:url('${img?.dataUrl || ''}');background-position:center 22%;${img?.studio ? 'mix-blend-mode:multiply;' : ''}animation:${a('kb', 6, c.t, 'linear')};--s0:1.08;--s1:1.0;--x0:0px;--x1:0px;--y0:0px;--y1:0px"></div></div>
      <div class="serif" style="font-style:italic;font-size:${fit(cap, 44, 22)}px;text-align:center;padding-top:22px;color:#3a2a28;animation:${a('fadeIn', 0.6, c.t + 0.7)}">${esc(cap)}</div></div>`;
  });
  // floating detail chips
  det.slice(0, 2).forEach((d, i) => {
    body += `<div class="abs" style="${i ? 'right:60px;top:1290px' : 'left:640px;top:600px'};max-width:360px;background:${p.ink};color:${p.bg};border-radius:22px;padding:20px 26px;font-size:28px;line-height:1.3;animation:${a('popIn', 0.5, 4.6 + i * 1.1)}">${esc(d.sub)}</div>`;
  });
  body += `</div>`;
  body += endCard(ctx, p, T.end, pick(I, 0));
  return { html: page(baseCss(p, ctx.fontCss, 1080, 1920), body, 1080, 1920), duration: T.total, coverTime: 4.8 };
}

// ── T4 Close-up details (≈12 s) ─────────────────────────────────────────────────────────────
function details(ctx: TemplateCtx): BuiltVideo {
  const p = PALETTES[ctx.pack.palette];
  const I = imgs(ctx);
  const pb = photoBgFor(p);
  const hero = pick(I, 0);
  const second = pick(I, 1);
  const facts = ctx.pack.details.slice(0, 3);
  const T = { intro: 0, pans: [2.6, 5.0, 7.4], end: 9.8, total: 12.6 };
  const hook = pick(ctx.pack.hooks, ctx.variant + 2);
  let body = `<div class="scene" style="animation:${sceneAnim(0, T.pans[0])}">
    <div class="paper"></div>
    ${topLabel(p, 'Up close', 0)}
    <div class="abs center serif" style="top:260px;padding:0 80px;font-size:${fit(hook, 90, 30)}px;line-height:1.04;font-weight:500">${words(hook, -0.5, 0.05)}</div>
    ${photo(hero, { box: { x: 90, y: 640, w: 900, h: 1160 }, shape: 'round', radius: 36, photoBg: pb, kb: { start: 0, dur: 3.2, s0: 1.0, s1: 1.25, y1: -40 } })}
  </div>`;
  // Macro pans travel down the garment: neckline → waist → hem.
  const pans = [{ y0: 220, y1: 120, pos: 'center 15%' }, { y0: 40, y1: -60, pos: 'center 45%' }, { y0: -120, y1: -220, pos: 'center 75%' }];
  facts.forEach((f, i) => {
    const t0 = T.pans[i];
    const t1 = i < 2 ? T.pans[i + 1] : T.end;
    const img = i === 1 && second ? second : hero;
    const pan = pans[i];
    body += `<div class="scene" style="animation:${sceneAnim(t0, t1)}">
      <div class="frame" style="inset:0;background:${pb}"><div class="ph" style="background-image:url('${img?.dataUrl || ''}');background-position:${pan.pos};${img?.studio ? 'mix-blend-mode:multiply;' : ''}animation:${a('kb', t1 - t0 + 0.6, t0, 'linear')};--s0:2.0;--s1:2.15;--x0:0px;--x1:-30px;--y0:${pan.y0}px;--y1:${pan.y1}px"></div></div>
      <div class="abs" style="left:80px;right:80px;top:250px;background:${p.bg}EE;border-radius:30px;padding:40px 48px;box-shadow:0 20px 60px rgba(0,0,0,.12);animation:${a('rise', 0.8, t0 + 0.15)}">
        <div class="label" style="color:${p.accent}">Detail 0${i + 1}</div>
        <div class="serif" style="margin-top:12px;font-size:${fit(f.headline, 70, 20)}px;line-height:1.05;font-weight:500">${esc(f.headline)}</div>
        <div style="margin-top:14px;font-size:34px;line-height:1.35;color:${p.soft}">${esc(f.sub)}</div></div>
    </div>`;
  });
  body += endCard(ctx, p, T.end, hero);
  return { html: page(baseCss(p, ctx.fontCss, 1080, 1920), body, 1080, 1920), duration: T.total, coverTime: 1.5 };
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
