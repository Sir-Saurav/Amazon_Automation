/**
 * Gadget Space visual templates (image pins 1000×1500, video pins 1080×1920).
 *
 * Look: a product-launch studio. The product is cut out of its white Amazon photo and floats under a
 * soft spotlight, with a contact shadow and a faint floor reflection. Crisp grotesk headlines, mono
 * spec labels, glass cards, one accent colour per product. No prices (they change daily).
 *
 * Why these designs (what gets tech pins saved and clicked on Pinterest):
 *  - spotlight  : one big benefit headline + the hero product + 3 spec chips. The "stop the scroll" pin.
 *  - anatomy    : product in the centre, 4 labelled call-outs. Infographic pins are the most-saved tech format.
 *  - reasons    : "4 reasons to get it" numbered list. List pins get saved as checklists.
 *  - verdict    : "Is it for you?" buy-if / skip-if + good to know. Honesty earns the click.
 *  - specsheet  : clean light spec card (Apple-style), different look in the grid.
 *  - lifestyle  : the listing's real-life photo full-bleed with a glass caption (only when one exists).
 * Videos: 'launch' (≈30-40 s story: hook → reveal → features → specs → for you → good to know → quote
 * → QR end card) and 'quick3' (≈18-22 s: hook → 3 features → end card). Every scene lasts as long as
 * its voice line; captions follow the voice.
 *
 * Every page is static HTML + CSS animations; the renderer seeks them frame by frame (deterministic).
 */
import { GADGET_BRAND, TECH_PALETTES, type TechPalette } from './brand';
import type { TechPack, FeatureCard, IconKey } from './techCopy';
import { heroOf, anglesOf, lifestyleOf, type TechImage } from './imageFx';

export type TechVideoKey = 'launch' | 'quick3';
export type TechImageKey = 'spotlight' | 'anatomy' | 'reasons' | 'verdict' | 'specsheet' | 'lifestyle';

export const TECH_VIDEO_TEMPLATES: Record<TechVideoKey, { label: string; blurb: string }> = {
  launch: { label: 'Product Launch', blurb: 'Hook → reveal → feature cards with real numbers → specs → who it\'s for → honest note → QR end card (30-40 s).' },
  quick3: { label: '3 Reasons, Fast', blurb: 'Hook → 3 feature cards → end card. Short and punchy (18-24 s).' },
};

export const TECH_IMAGE_TEMPLATES: Record<TechImageKey, { label: string }> = {
  spotlight: { label: 'Spotlight hero' },
  anatomy: { label: 'Feature call-outs (infographic)' },
  reasons: { label: '4 reasons list' },
  verdict: { label: 'Is it for you? (buy if / skip if)' },
  specsheet: { label: 'Spec sheet card' },
  lifestyle: { label: 'Lifestyle photo' },
};

export interface TechCtx {
  pack: TechPack;
  images: TechImage[];
  fontCss: string;
  variant: number;
  voice?: { lines: string[]; seconds: (number | null)[] };
  captions?: boolean;
  qrSvg?: string;
  clips?: { src: string; seconds: number }[];
}
export interface BuiltVideo { html: string; duration: number; coverTime: number; voiceStarts: number[] }

// ── helpers ──────────────────────────────────────────────────────────────────────────────────
const esc = (s: string) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r2 = (n: number) => Math.round(n * 100) / 100;
const EASE = 'cubic-bezier(.2,.8,.2,1)';
const a = (name: string, dur: number, delay: number, ease = EASE, fill = 'both') => `${name} ${r2(dur)}s ${ease} ${r2(delay)}s ${fill}`;
const fit = (text: string, base: number, comfy: number, min = 0.55) => Math.round(base * Math.max(min, Math.min(1, Math.sqrt(comfy / Math.max(1, text.length)))));
const pick = <T,>(arr: T[], i: number): T => arr[((i % arr.length) + arr.length) % arr.length];
const pal = (ctx: TechCtx): TechPalette => TECH_PALETTES[ctx.pack.palette] || TECH_PALETTES.midnight;

/** Headline with the last 1-2 words in the accent gradient (or the number, when there is one). */
function accentHeadline(text: string, p: TechPalette, start?: number, step = 0.055): string {
  const words = esc(text).split(/\s+/).filter(Boolean);
  const numIdx = words.findIndex((w) => /\d/.test(w));
  // Accent the number, else the last two words that carry meaning (never "it does", "for you").
  const weak = /^(it|is|does|do|you|your|the|a|an|to|of|for|and|or|in|on|with|what|this|that|be|are|get|buy)\??[.:!?]?$/i;
  const strong = words.map((w, i) => i).filter((i) => !weak.test(words[i]));
  const lastTwo = strong.slice(-2).filter((i, k, arr) => k === 0 ? arr.length < 2 || arr[1] === i + 1 : true);
  const hi = new Set(numIdx >= 0 ? [numIdx, ...(words[numIdx + 1] && words[numIdx + 1].length <= 5 ? [numIdx + 1] : [])] : lastTwo.length ? lastTwo : [words.length - 1]);
  return words.map((w, i) => {
    const anim = start !== undefined ? `animation:${a('wordUp', 0.5, start + i * step)};` : '';
    return `<span class="w${hi.has(i) ? ' hl' : ''}" style="${anim}">${w}</span>`;
  }).join(' ');
}

// ── icons (24×24 line icons) ─────────────────────────────────────────────────────────────────
const ICON_PATHS: Record<IconKey, string> = {
  battery: '<rect x="2" y="7" width="17" height="10" rx="2.5"/><path d="M22 11v2"/><path d="M6 10.5v3M9.5 10.5v3M13 10.5v3"/>',
  bolt: '<path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12L13 2z"/>',
  wifi: '<path d="M2.5 8.8a14 14 0 0 1 19 0"/><path d="M5.8 12.3a9 9 0 0 1 12.4 0"/><path d="M9.2 15.8a4 4 0 0 1 5.6 0"/><circle cx="12" cy="19" r="1"/>',
  bluetooth: '<path d="m7 7 10 10-5 5V2l5 5L7 17"/>',
  voice: '<rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21.5"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5"/><path d="M9.5 2.5h5"/>',
  shield: '<path d="M12 2.5 4 5.5v6c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10v-6l-8-3z"/><path d="m8.8 12 2.2 2.2 4.3-4.4"/>',
  water: '<path d="M12 2.8s6.5 7.2 6.5 11.7a6.5 6.5 0 0 1-13 0C5.5 10 12 2.8 12 2.8z"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18.5 6.5a8 8 0 0 1 0 11"/>',
  light: '<path d="M9 18h6M10 21.5h4"/><path d="M12 2.5a6.5 6.5 0 0 0-4 11.6c.7.6 1 1.4 1 2.4h6c0-1 .3-1.8 1-2.4A6.5 6.5 0 0 0 12 2.5z"/>',
  speed: '<path d="M3.5 16a8.5 8.5 0 1 1 17 0"/><path d="m12 16 4.5-5"/><circle cx="12" cy="16" r="1.2"/>',
  weight: '<path d="M7 7.5h10l2.5 13h-15L7 7.5z"/><circle cx="12" cy="5" r="2.2"/>',
  size: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  home: '<path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5h4v5"/>',
  camera: '<rect x="2.5" y="6.5" width="19" height="13" rx="2.5"/><path d="M8.5 6.5 10 4h4l1.5 2.5"/><circle cx="12" cy="13" r="3.5"/>',
  plug: '<path d="M9 2.5v5M15 2.5v5"/><path d="M6 7.5h12v3a6 6 0 0 1-12 0v-3z"/><path d="M12 16.5v5"/>',
  check: '<circle cx="12" cy="12" r="9.5"/><path d="m7.8 12.2 2.8 2.8 5.6-5.8"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 17l-5.4 2.8 1.1-6.1L3.2 9.4l6.1-.8L12 3z"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v2.6M12 18.9v2.6M21.5 12h-2.6M5.1 12H2.5M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8M18.7 18.7l-1.8-1.8M7.1 7.1 5.3 5.3"/>',
  temp: '<path d="M10 14.5V5a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0z"/><path d="M12 9v7"/>',
  screen: '<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8.5 21h7M12 17v4"/>',
  cable: '<path d="M7 3v4M11 3v4"/><path d="M5 7h8v4a4 4 0 0 1-8 0V7z"/><path d="M9 15v2a4 4 0 0 0 4 4h2a4 4 0 0 0 4-4V5"/>',
  leaf: '<path d="M5 19c0-9 6-14 15-14 0 9-5 15-14 15"/><path d="M5 19c3-4 6-6 10-8"/>',
  hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10V4a1.5 1.5 0 0 1 3 0v6"/><path d="M14 10V5.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L3 15.5a1.5 1.5 0 0 1 2.4-1.8L8 16"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4 7 7 0 0 0 20 14.5z"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13"/><path d="M12 8C9 8 7 6.5 8 5s3 0 4 3c1-3 3-4.5 4-3s-1 3-4 3z"/>',
  app: '<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/>',
};
export function iconSvg(key: IconKey, color: string, size = 40, stroke = 1.8): string {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[key] || ICON_PATHS.check}</svg>`;
}

/** Gadget Space mark: a rounded tile with an orbit and a moon. */
export function logoSvg(p: TechPalette, size = 56): string {
  const id = `g${Math.round(size)}${p.key}`;
  return `<svg viewBox="0 0 64 64" width="${size}" height="${size}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.accent}"/><stop offset="1" stop-color="${p.accent2}"/></linearGradient></defs>
    <rect x="2" y="2" width="60" height="60" rx="17" fill="url(#${id})"/>
    <ellipse cx="32" cy="32" rx="22" ry="9" fill="none" stroke="#fff" stroke-width="3.2" transform="rotate(-28 32 32)" opacity=".95"/>
    <circle cx="32" cy="32" r="8.5" fill="#fff"/><circle cx="49" cy="20" r="3.4" fill="#fff"/></svg>`;
}

// ── shared CSS ───────────────────────────────────────────────────────────────────────────────
const NOISE = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  0 0 0 .8 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")`;

function css(p: TechPalette, fontCss: string, w: number, h: number): string {
  const glass = p.dark ? 'rgba(255,255,255,.055)' : 'rgba(255,255,255,.78)';
  const glassLine = p.dark ? 'rgba(255,255,255,.12)' : 'rgba(13,20,36,.08)';
  return `${fontCss}
@property --num{syntax:'<integer>';inherits:false;initial-value:0}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${w}px;height:${h}px;overflow:hidden;background:${p.bg};color:${p.ink};-webkit-font-smoothing:antialiased;text-rendering:geometricPrecision}
body{font-family:'Inter','Segoe UI',sans-serif}
.d{font-family:'Space Grotesk','Inter',sans-serif;letter-spacing:-.02em}
.m{font-family:'JetBrains Mono',Consolas,monospace;letter-spacing:.08em;text-transform:uppercase}
.abs{position:absolute}
.center{left:0;right:0;text-align:center}
.scene{position:absolute;inset:0;opacity:0;overflow:hidden}
.w{display:inline-block}
.hl{background:linear-gradient(100deg,${p.accent},${p.accent2});-webkit-background-clip:text;background-clip:text;color:transparent;padding-right:.04em}
.glass{background:${glass};border:1.5px solid ${glassLine};border-radius:28px;${p.dark ? 'box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 20px 50px rgba(0,0,0,.35);' : 'box-shadow:0 18px 50px rgba(13,20,36,.10);'}backdrop-filter:blur(8px)}
.chip{display:flex;flex-direction:column;gap:6px;padding:18px 22px;min-width:0}
.chip .k{font:600 19px 'JetBrains Mono',monospace;letter-spacing:.12em;text-transform:uppercase;color:${p.soft}}
.chip .v{font:700 34px 'Space Grotesk',sans-serif;letter-spacing:-.01em;color:${p.ink};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.clamp2{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.bgbase{position:absolute;inset:0;background:${p.dark ? `radial-gradient(120% 80% at 50% 0%, ${p.bg2} 0%, ${p.bg} 62%)` : `linear-gradient(180deg, ${p.bg2} 0%, ${p.bg} 70%)`}}
.grid{position:absolute;inset:0;opacity:${p.dark ? '.5' : '.55'};background-image:linear-gradient(${p.line} 1px,transparent 1px),linear-gradient(90deg,${p.line} 1px,transparent 1px);background-size:60px 60px;-webkit-mask-image:radial-gradient(ellipse 70% 55% at 50% 45%,#000 10%,transparent 75%);mask-image:radial-gradient(ellipse 70% 55% at 50% 45%,#000 10%,transparent 75%)}
.noise{position:absolute;inset:-40px;background-image:${NOISE};opacity:${p.dark ? '.07' : '.05'};mix-blend-mode:overlay;pointer-events:none}
.vig{position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at 50% 45%,rgba(0,0,0,0) 55%,${p.dark ? 'rgba(0,0,0,.55)' : 'rgba(13,20,36,.08)'} 100%)}
.spot{position:absolute;border-radius:50%;filter:blur(40px);pointer-events:none}
.prodwrap{position:absolute}
.prod{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 ${p.dark ? '34px 38px rgba(0,0,0,.55)' : '30px 34px rgba(13,20,36,.22)'})}
.refl{position:absolute;left:0;width:100%;object-fit:contain;transform:scaleY(-1);opacity:${p.dark ? '.16' : '.10'};-webkit-mask-image:linear-gradient(to top,rgba(0,0,0,.9),transparent 38%);mask-image:linear-gradient(to top,rgba(0,0,0,.9),transparent 38%)}
.floor{position:absolute;border-radius:50%;background:radial-gradient(closest-side,${p.dark ? 'rgba(0,0,0,.75)' : 'rgba(13,20,36,.28)'},transparent);filter:blur(6px)}
.card{position:absolute;overflow:hidden;border-radius:34px;background:#fff;${p.dark ? 'box-shadow:0 30px 70px rgba(0,0,0,.5);' : 'box-shadow:0 24px 60px rgba(13,20,36,.16);'}}
.card .ph{position:absolute;inset:0;background-size:contain;background-position:center;background-repeat:no-repeat}
.card .ph.cover{background-size:cover}
.iconbox{display:flex;align-items:center;justify-content:center;border-radius:22px;background:linear-gradient(140deg,${p.accent}33,${p.accent2}22);border:1.5px solid ${p.accent}55}
.pill{display:inline-flex;align-items:center;gap:12px;border-radius:999px;padding:16px 30px;font:700 28px 'Space Grotesk',sans-serif;letter-spacing:.01em}
.pill.solid{background:linear-gradient(100deg,${p.accent},${p.accent2});color:${p.dark ? '#061021' : '#fff'};box-shadow:0 14px 40px ${p.glow}}
.pill.line{border:2px solid ${p.line};color:${p.ink}}
.count{counter-reset:n var(--num)}
.count::after{content:counter(n)}
.cap{position:absolute;left:0;right:0;top:1600px;display:flex;justify-content:center;opacity:0}
.cap span{max-width:920px;text-align:center;background:${p.dark ? 'rgba(4,8,18,.72)' : 'rgba(13,20,36,.82)'};color:#fff;font:600 44px/1.22 'Inter',sans-serif;padding:14px 30px;border-radius:20px;border:1.5px solid rgba(255,255,255,.10)}
@keyframes wordUp{0%{opacity:0;transform:translateY(.45em)}100%{opacity:1;transform:none}}
@keyframes fadeIn{from{opacity:0}to{opacity:1}}
@keyframes rise{from{opacity:0;transform:translateY(50px)}to{opacity:1;transform:none}}
@keyframes riseSm{from{opacity:0;transform:translateY(22px)}to{opacity:1;transform:none}}
@keyframes popIn{0%{opacity:0;transform:scale(.86)}100%{opacity:1;transform:scale(1)}}
@keyframes slideL{from{opacity:0;transform:translateX(80px)}to{opacity:1;transform:none}}
@keyframes slideR{from{opacity:0;transform:translateX(-80px)}to{opacity:1;transform:none}}
@keyframes heroIn{0%{opacity:0;transform:translateY(80px) scale(.84)}100%{opacity:1;transform:none}}
@keyframes float{0%,100%{transform:translateY(0)}50%{transform:translateY(-14px)}}
@keyframes push{from{transform:scale(var(--s0,1)) translate(var(--x0,0),var(--y0,0))}to{transform:scale(var(--s1,1.12)) translate(var(--x1,0),var(--y1,0))}}
@keyframes glowPulse{0%,100%{opacity:.75;transform:scale(1)}50%{opacity:1;transform:scale(1.06)}}
@keyframes sweep{0%{transform:translateX(-140%) rotate(18deg);opacity:0}15%{opacity:.55}100%{transform:translateX(140%) rotate(18deg);opacity:0}}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes grow{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes drawIn{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
@keyframes countUp{from{--num:0}to{--num:var(--to)}}
@keyframes hide{to{opacity:0}}
@keyframes inFade{from{opacity:0}to{opacity:1}}
@keyframes inZoom{from{opacity:0;transform:scale(1.12)}to{opacity:1;transform:none}}
@keyframes inSlide{from{opacity:1;transform:translateX(100%)}to{opacity:1;transform:none}}
@keyframes inUp{from{opacity:1;transform:translateY(100%)}to{opacity:1;transform:none}}
@keyframes inCut{0%{opacity:0}1%{opacity:1}100%{opacity:1}}
@keyframes capIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
`;
}

const page = (style: string, body: string, w: number, h: number) =>
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=${w},height=${h}"><style>${style}</style></head><body>${body}</body></html>`;

/** Background: base gradient, spotlight glow behind the product, faint grid, grain, vignette. */
function stage(p: TechPalette, spot: { x: number; y: number; r: number }, opts: { grid?: boolean; pulse?: number } = {}): string {
  return `<div class="bgbase"></div>${opts.grid !== false ? '<div class="grid"></div>' : ''}
  <div class="spot" style="left:${spot.x - spot.r}px;top:${spot.y - spot.r}px;width:${spot.r * 2}px;height:${spot.r * 2}px;background:radial-gradient(closest-side,${p.glow},transparent 72%);${opts.pulse !== undefined ? `animation:glowPulse 4s ease-in-out ${r2(opts.pulse)}s infinite;` : ''}"></div>
  <div class="spot" style="left:${spot.x - spot.r * 0.45}px;top:${spot.y - spot.r * 0.9}px;width:${spot.r * 0.9}px;height:${spot.r * 0.9}px;background:radial-gradient(closest-side,${p.accent2}44,transparent 70%)"></div>`;
}
const finish = (p: TechPalette) => `<div class="vig"></div><div class="noise"></div>`;

interface Box { x: number; y: number; w: number; h: number }

/**
 * The product: cut-out with shadow, floor and reflection when available, else a white product card.
 * `motion` adds a slow push-in (video); `enter` an entrance animation.
 */
function product(img: TechImage | undefined, box: Box, p: TechPalette, o: { enter?: string; motion?: { start: number; dur: number; s0?: number; s1?: number; y1?: number }; reflect?: boolean; float?: number; cardCover?: boolean } = {}): string {
  if (!img) return '';
  const enter = o.enter ? `animation:${o.enter};` : '';
  const motion = o.motion ? `animation:${a('push', o.motion.dur, o.motion.start, 'cubic-bezier(.45,.05,.35,1)')};--s0:${o.motion.s0 ?? 1};--s1:${o.motion.s1 ?? 1.08};--y1:${o.motion.y1 ?? 0}px;` : '';
  const flo = o.float !== undefined ? `animation:float 5.5s ease-in-out ${r2(o.float)}s infinite;` : '';
  if (img.cutout) {
    const ar = img.cutAspect || img.w / img.h;
    let w = box.w, h = box.w / ar;
    if (h > box.h) { h = box.h; w = h * ar; }
    const x = box.x + (box.w - w) / 2, y = box.y + (box.h - h) / 2;
    const floorW = w * 0.82;
    return `<div class="prodwrap" style="left:${r2(x)}px;top:${r2(y)}px;width:${r2(w)}px;height:${r2(h)}px;${enter}">
      <div class="floor" style="left:${r2((w - floorW) / 2)}px;top:${r2(h - 26)}px;width:${r2(floorW)}px;height:54px"></div>
      <div style="position:absolute;inset:0;transform-origin:50% 60%;${motion}"><div style="position:absolute;inset:0;${flo}">
        ${o.reflect !== false ? `<img class="refl" src="${img.cutout}" style="top:${r2(h + 6)}px;height:${r2(h)}px">` : ''}
        <img class="prod" src="${img.cutout}">
      </div></div></div>`;
  }
  return `<div class="card" style="left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;${enter}">
    <div class="ph${o.cardCover ? ' cover' : ''}" style="background-image:url('${img.dataUrl}');${o.cardCover ? '' : 'margin:22px;'}transform-origin:50% 50%;${motion}"></div></div>`;
}

function brandBar(p: TechPalette, y: number, start?: number, label = 'Tech find'): string {
  return `<div class="abs" style="left:64px;right:64px;top:${y}px;display:flex;align-items:center;gap:16px;${start !== undefined ? `animation:${a('fadeIn', 0.6, start)};` : ''}">
    ${logoSvg(p, 50)}<div class="d" style="font:700 30px 'Space Grotesk';letter-spacing:.01em">${esc(GADGET_BRAND.name)}</div>
    <div style="flex:1;height:1.5px;background:${p.line};margin:0 6px"></div>
    <div class="m" style="font-size:20px;color:${p.soft}">${esc(label)}</div></div>`;
}

function chips(p: TechPalette, specs: { label: string; value: string }[], box: Box, start?: number, cols = 3): string {
  const list = specs.slice(0, cols * Math.max(1, Math.round(box.h / 130)));
  if (!list.length) return '';
  const gap = 16;
  const cw = (box.w - gap * (cols - 1)) / cols;
  return list.map((s, i) => {
    const col = i % cols, row = Math.floor(i / cols);
    const anim = start !== undefined ? `animation:${a('riseSm', 0.5, start + i * 0.09)};` : '';
    return `<div class="abs glass chip" style="left:${r2(box.x + col * (cw + gap))}px;top:${box.y + row * 128}px;width:${r2(cw)}px;height:112px;${anim}">
      <div class="k">${esc(s.label)}</div><div class="v" style="font-size:${Math.min(34, fit(s.value, Math.round(cw / 7.6), 12, 0.55))}px">${esc(s.value)}</div></div>`;
  }).join('');
}

function statBlock(p: TechPalette, f: FeatureCard, size: number, start?: number): string {
  if (!f.stat) return '';
  const intVal = /^\d+$/.test(f.stat.value) && Number(f.stat.value) <= 100_000;
  const num = intVal && start !== undefined
    ? `<span class="count hl" style="--to:${f.stat.value};animation:${a('countUp', 1.1, start, 'cubic-bezier(.2,.7,.2,1)')}"></span>`
    : `<span class="hl">${esc(f.stat.value)}</span>`;
  return `<div class="d" style="font-size:${size}px;font-weight:700;line-height:.9;letter-spacing:-.04em">${num}<span style="font-size:${Math.round(size * 0.38)}px;color:${p.soft};margin-left:10px;letter-spacing:0">${esc(f.stat.unit)}</span></div>`;
}

// ── image pins (1000 × 1500) ─────────────────────────────────────────────────────────────────
const IW = 1000, IH = 1500;

export function availableImageTemplates(images: TechImage[]): TechImageKey[] {
  const all: TechImageKey[] = ['spotlight', 'anatomy', 'reasons', 'verdict', 'specsheet'];
  if (lifestyleOf(images).length) all.push('lifestyle');
  return all;
}

export function buildTechImage(t: TechImageKey, ctx: TechCtx, headline: string): string {
  const base = pal(ctx);
  // The spec sheet is always light (a different look in a dark grid); lifestyle uses the photo.
  const p = t === 'specsheet' && base.dark ? TECH_PALETTES[ctx.variant % 2 ? 'sand' : 'arctic'] : base;
  const { pack } = ctx;
  const hero = heroOf(ctx.images);
  const style = css(p, ctx.fontCss, IW, IH);
  let body = '';
  const footer = (y = 1388) => `<div class="abs center" style="top:${y}px;display:flex;justify-content:center;gap:16px">
      <div class="pill solid">See it on Amazon <span style="font-size:30px">↗</span></div></div>`;

  if (t === 'spotlight') {
    const hs = fit(headline, 92, 26, 0.6);
    body = `${stage(p, { x: 500, y: 760, r: 470 })}
      ${brandBar(p, 66)}
      <div class="abs d" style="left:64px;right:64px;top:160px;font-size:${hs}px;line-height:1.02;font-weight:700">${accentHeadline(headline, p)}</div>
      ${product(hero, { x: 150, y: 470, w: 700, h: 560 }, p)}
      ${chips(p, pack.specs.length >= 2 ? pack.specs : pack.features.map((f) => ({ label: f.headline.split(' ').slice(0, 2).join(' '), value: f.stat ? `${f.stat.value} ${f.stat.unit}` : '✓' })), { x: 64, y: 1132, w: 872, h: 112 })}
      <div class="abs m" style="left:64px;top:1290px;font-size:22px;color:${p.soft}">${esc(pack.shortName)}</div>
      ${footer(1350)}${finish(p)}`;
  } else if (t === 'anatomy') {
    // Feature map: hero on a lit plinth, four numbered feature tiles in a 2×2 grid under it.
    const fs = pack.features.slice(0, 4);
    const cards = fs.map((f, i) => {
      const x = 64 + (i % 2) * 446, y = 860 + Math.floor(i / 2) * 236;
      return `<div class="abs glass" style="left:${x}px;top:${y}px;width:426px;height:216px;padding:24px 26px">
        <div style="display:flex;align-items:center;gap:14px"><div class="iconbox" style="width:58px;height:58px;flex:none">${iconSvg(f.icon, p.accent, 32)}</div>
        ${f.stat ? `<div class="d hl" style="font-size:40px;font-weight:700">${esc(f.stat.value)}<span style="font-size:22px"> ${esc(f.stat.unit)}</span></div>` : `<div class="m" style="font-size:19px;color:${p.accent}">0${i + 1}</div>`}</div>
        <div class="d" style="margin-top:12px;font-size:${fit(f.headline, 32, 22, 0.7)}px;font-weight:700;line-height:1.08">${esc(f.headline)}</div>
        ${f.sub ? `<div class="clamp2" style="margin-top:6px;font-size:20px;line-height:1.3;color:${p.soft}">${esc(f.sub)}</div>` : ''}</div>`;
    }).join('');
    body = `${stage(p, { x: 500, y: 560, r: 430 })}
      ${brandBar(p, 66, undefined, 'Feature map')}
      <div class="abs d center" style="top:150px;padding:0 70px;font-size:${fit(headline, 70, 30, 0.6)}px;line-height:1.04;font-weight:700">${accentHeadline(headline, p)}</div>
      <div class="abs" style="left:200px;top:760px;width:600px;height:60px;border-radius:50%;background:radial-gradient(closest-side,${p.accent}55,transparent);filter:blur(8px)"></div>
      ${product(hero, { x: 170, y: 330, w: 660, h: 450 }, p, { reflect: false })}
      ${cards}
      ${footer(1366)}${finish(p)}`;
  } else if (t === 'reasons') {
    const fs = pack.features.slice(0, 4);
    const rows = fs.map((f, i) => `<div class="abs glass" style="left:64px;right:64px;top:${730 + i * 150}px;height:136px;display:flex;align-items:center;gap:24px;padding:0 28px">
        <div class="d hl" style="font-size:58px;font-weight:700;width:76px">${String(i + 1).padStart(2, '0')}</div>
        <div class="iconbox" style="width:68px;height:68px;flex:none">${iconSvg(f.icon, p.accent, 36)}</div>
        <div style="min-width:0"><div class="d" style="font-size:${fit(f.headline, 36, 26, 0.7)}px;font-weight:700;line-height:1.08;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(f.headline)}</div>
        ${f.sub ? `<div class="clamp2" style="margin-top:4px;font-size:21px;line-height:1.3;color:${p.soft}">${esc(f.sub)}</div>` : ''}</div></div>`).join('');
    body = `${stage(p, { x: 640, y: 470, r: 380 })}
      ${brandBar(p, 66, undefined, `${fs.length} reasons`)}
      <div class="abs d" style="left:64px;width:520px;top:170px;font-size:${fit(headline, 74, 24, 0.6)}px;line-height:1.02;font-weight:700">${accentHeadline(headline, p)}</div>
      <div class="abs m" style="left:64px;top:620px;font-size:22px;color:${p.soft}">${esc(pack.shortName)}</div>
      ${product(hero, { x: 560, y: 190, w: 400, h: 470 }, p, { reflect: false })}
      ${rows}
      ${footer(1350)}${finish(p)}`;
  } else if (t === 'verdict') {
    const yes = pack.forYou.slice(0, 3);
    const no = pack.skipIf.slice(0, 1);
    const row = (txt: string, ok: boolean, y: number) => `<div class="abs" style="left:64px;right:64px;top:${y}px;display:flex;align-items:flex-start;gap:20px">
        <div style="width:52px;height:52px;flex:none;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${ok ? '#22C55E22' : '#F43F5E22'};border:2px solid ${ok ? '#22C55E' : '#F43F5E'}">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="${ok ? '#22C55E' : '#F43F5E'}" stroke-width="3" stroke-linecap="round">${ok ? '<path d="m5 12.5 4.5 4.5L19 7.5"/>' : '<path d="M6 6l12 12M18 6 6 18"/>'}</svg></div>
        <div style="font-size:${fit(txt, 34, 40, 0.75)}px;line-height:1.25;font-weight:500;padding-top:4px">${esc(txt.charAt(0).toUpperCase() + txt.slice(1))}</div></div>`;
    body = `${stage(p, { x: 760, y: 360, r: 330 })}
      ${brandBar(p, 66, undefined, 'Honest take')}
      <div class="abs d" style="left:64px;width:560px;top:170px;font-size:${fit(headline, 72, 26, 0.6)}px;line-height:1.03;font-weight:700">${accentHeadline(headline, p)}</div>
      ${product(hero, { x: 620, y: 170, w: 330, h: 400 }, p, { reflect: false })}
      <div class="abs m" style="left:64px;top:630px;font-size:24px;color:#22C55E">Get it if</div>
      ${yes.map((y, i) => row(y, true, 690 + i * (no.length ? 108 : 128))).join('')}
      ${no.length ? `<div class="abs m" style="left:64px;top:${720 + yes.length * 108}px;font-size:24px;color:#F43F5E">Skip it if</div>${row(no[0], false, 770 + yes.length * 108)}` : ''}
      <div class="abs glass" style="left:64px;right:64px;top:${no.length ? 1170 : 1130}px;padding:26px 30px;display:flex;gap:18px;align-items:center">
        ${iconSvg('light', p.accent, 40)}<div style="font-size:25px;line-height:1.3"><b class="d" style="font-size:26px">Good to know:</b> ${esc(pack.goodToKnow)}</div></div>
      ${footer(1370)}${finish(p)}`;
  } else if (t === 'specsheet') {
    const specs = pack.specs.length >= 3 ? pack.specs : [...pack.specs, ...pack.features.filter((f) => f.stat).map((f) => ({ label: f.headline.split(' ').slice(0, 2).join(' '), value: `${f.stat!.value} ${f.stat!.unit}` }))];
    body = `${stage(p, { x: 500, y: 520, r: 460 }, { grid: false })}
      <div class="abs center m" style="top:80px;font-size:22px;color:${p.soft}">${esc(GADGET_BRAND.name)} · spec sheet</div>
      <div class="abs center d" style="top:126px;padding:0 70px;font-size:${fit(headline, 72, 28, 0.6)}px;line-height:1.04;font-weight:700">${accentHeadline(headline, p)}</div>
      ${product(hero, { x: 200, y: 330, w: 600, h: 500 }, p)}
      <div class="abs center d" style="top:900px;font-size:${fit(pack.shortName, 46, 24, 0.7)}px;font-weight:700">${esc(pack.shortName)}</div>
      ${chips(p, specs.slice(0, 6), { x: 64, y: 990, w: 872, h: 240 }, undefined, 3)}
      ${footer(1370)}${finish(p)}`;
  } else {
    // lifestyle
    const photo = lifestyleOf(ctx.images)[ctx.variant % Math.max(1, lifestyleOf(ctx.images).length)] || hero;
    const f = pack.features.slice(0, 2);
    body = `<div class="abs" style="inset:0;background:url('${photo?.dataUrl}') center/cover no-repeat"></div>
      <div class="abs" style="inset:0;background:linear-gradient(180deg,rgba(0,0,0,.45) 0%,rgba(0,0,0,0) 26%,rgba(0,0,0,0) 52%,rgba(4,8,18,.88) 100%)"></div>
      <div class="abs" style="left:64px;top:66px;display:flex;align-items:center;gap:14px;color:#fff">${logoSvg(p, 48)}<span class="d" style="font:700 28px 'Space Grotesk'">${esc(GADGET_BRAND.name)}</span></div>
      ${hero?.cutout && hero !== photo ? `<div class="abs" style="right:70px;top:700px;width:250px;height:250px;border-radius:50%;background:radial-gradient(circle at 50% 40%,#ffffff,#dfe6f2);box-shadow:0 24px 60px rgba(0,0,0,.45),0 0 0 6px rgba(255,255,255,.25)"></div>${product(hero, { x: 700, y: 730, w: 190, h: 190 }, TECH_PALETTES.arctic, { reflect: false })}` : ''}
      <div class="abs" style="left:48px;right:48px;top:960px;padding:40px 40px 36px;border-radius:34px;background:rgba(8,12,24,.62);border:1.5px solid rgba(255,255,255,.14);backdrop-filter:blur(14px);color:#fff">
        <div class="m" style="font-size:21px;color:${p.accent2}">${esc(pack.keyword)}</div>
        <div class="d" style="margin-top:12px;font-size:${fit(headline, 64, 30, 0.6)}px;line-height:1.04;font-weight:700">${accentHeadline(headline, p)}</div>
        <div style="margin-top:22px;display:flex;flex-direction:column;gap:12px">${f.map((x) => `<div style="display:flex;gap:14px;align-items:center;font-size:25px">${iconSvg(x.icon, p.accent2, 32)}<span><b>${esc(x.headline)}</b></span></div>`).join('')}</div>
      </div>
      ${footer(1372)}<div class="noise"></div>`;
  }
  return page(style, body, IW, IH);
}

// ── video (1080 × 1920) ──────────────────────────────────────────────────────────────────────
const VW = 1080, VH = 1920;
type Trans = 'fade' | 'zoom' | 'slide' | 'up' | 'cut';
const TRANS: Record<Trans, [string, number]> = { fade: ['inFade', 0.4], zoom: ['inZoom', 0.42], slide: ['inSlide', 0.48], up: ['inUp', 0.5], cut: ['inCut', 0.01] };

function sceneAnim(start: number, end: number | undefined, kind: Trans): string {
  const parts: string[] = [];
  if (start > 0) parts.push(a(TRANS[kind][0], TRANS[kind][1], start, kind === 'slide' || kind === 'up' ? 'cubic-bezier(.7,0,.2,1)' : EASE));
  if (end !== undefined) parts.push(`hide 0.01s linear ${r2(end + 0.55)}s forwards`);
  if (start === 0) return `animation:${parts.join(', ') || 'none'};opacity:1`;
  return `animation:${parts.join(', ')}`;
}

interface Timeline { starts: number[]; ends: number[]; total: number; voiceAt: number[] }
function timeline(mins: number[], secs?: (number | null)[]): Timeline {
  const starts: number[] = [], ends: number[] = [], voiceAt: number[] = [];
  let t = 0;
  mins.forEach((m, i) => {
    const lead = 0.15 + (i === 0 ? 0.1 : 0);
    const v = secs?.[i] || 0;
    const d = Math.max(m, v ? v + lead + 0.4 : m);
    starts.push(r2(t)); voiceAt.push(r2(t + lead)); t += d; ends.push(r2(t));
  });
  return { starts, ends, total: r2(t + 0.3), voiceAt };
}

function captionLayer(ctx: TechCtx, tl: Timeline): string {
  if (!ctx.captions || !ctx.voice) return '';
  const out: string[] = [];
  ctx.voice.lines.forEach((line, i) => {
    const secs = ctx.voice!.seconds[i];
    if (!line || !secs) return;
    const chunks: string[] = [];
    let cur: string[] = [];
    for (const w of line.split(/\s+/).filter(Boolean)) { cur.push(w); if (cur.length >= 5 || /[,.;:!?]$/.test(w)) { chunks.push(cur.join(' ')); cur = []; } }
    if (cur.length) chunks.push(cur.join(' '));
    const total = chunks.reduce((n, c) => n + c.length, 0) || 1;
    let t = tl.voiceAt[i];
    for (const c of chunks) {
      const d = (c.length / total) * secs;
      out.push(`<div class="cap" style="animation:${a('capIn', 0.12, t, 'ease-out')}, hide 0.01s linear ${r2(t + d - 0.02)}s forwards"><span>${esc(c.replace(/[.,;:]$/, ''))}</span></div>`);
      t += d;
    }
  });
  return out.join('');
}

/** One spoken line per scene, in scene order (the template's own plan). */
export function techVoiceScript(t: TechVideoKey, pack: TechPack, variant: number): string[] {
  const plan = scenePlan(t, pack);
  const v = pack.voice;
  return plan.map((s) => {
    if (s.kind === 'hook') return pick(v.hooks, variant);
    if (s.kind === 'reveal') return v.reveal;
    if (s.kind === 'feature') return v.features[s.i!] || `${pack.features[s.i!]?.headline}.`;
    if (s.kind === 'specs') return v.specs;
    if (s.kind === 'foryou') return v.forYou;
    if (s.kind === 'note') return v.goodToKnow;
    if (s.kind === 'quote') return `${v.quoteIntro.replace(/[.:]?$/, ':')} ${pack.reviewQuote}`;
    return v.cta;
  });
}

interface PlanStep { kind: 'hook' | 'reveal' | 'feature' | 'specs' | 'foryou' | 'note' | 'quote' | 'end'; i?: number; min: number }
function scenePlan(t: TechVideoKey, pack: TechPack): PlanStep[] {
  const n = Math.min(t === 'quick3' ? 3 : 4, pack.features.length);
  const feats: PlanStep[] = Array.from({ length: n }, (_, i) => ({ kind: 'feature', i, min: t === 'quick3' ? 2.6 : 3.1 }));
  if (t === 'quick3') return [{ kind: 'hook', min: 2.8 }, ...feats, { kind: 'end', min: 4.2 }];
  const out: PlanStep[] = [{ kind: 'hook', min: 3.0 }, { kind: 'reveal', min: 3.0 }, ...feats];
  if (pack.specs.length >= 2) out.push({ kind: 'specs', min: 3.2 });
  if (pack.forYou.length) out.push({ kind: 'foryou', min: 3.4 });
  if (pack.goodToKnow) out.push({ kind: 'note', min: 3.0 });
  if (pack.reviewQuote) out.push({ kind: 'quote', min: 3.8 });
  out.push({ kind: 'end', min: 4.6 });
  return out;
}

export function buildTechVideo(t: TechVideoKey, ctx: TechCtx): BuiltVideo {
  const p = pal(ctx);
  const { pack } = ctx;
  const plan = scenePlan(t, pack);
  const tl = timeline(plan.map((s) => s.min), ctx.voice?.seconds);
  const hero = heroOf(ctx.images);
  const angles = anglesOf(ctx.images);
  const style = css(p, ctx.fontCss, VW, VH);
  const n = plan.filter((s) => s.kind === 'feature').length;
  const trans: Trans[] = ['zoom', 'slide', 'up', 'fade', 'cut'];
  let body = '';

  plan.forEach((s, k) => {
    const st = tl.starts[k], en = k < plan.length - 1 ? tl.ends[k] : undefined;
    const kind: Trans = k === 0 ? 'cut' : pick(trans, k + ctx.variant);
    const dur = (en ?? tl.total) - st + 0.6;
    let inner = '';
    if (s.kind === 'hook') {
      const hook = pick(pack.hooks, ctx.variant);
      // Frame 0 already shows the hook text and the product (autoplay is muted; the first frame decides the scroll).
      inner = `${stage(p, { x: 540, y: 1020, r: 560 }, { pulse: 0 })}
        ${brandBar(p, 90, -0.6, pack.keyword)}
        <div class="abs center" style="top:1500px;display:flex;justify-content:center;animation:${a('riseSm', 0.5, 1.2)}"><div class="pill line" style="font-size:30px">${iconSvg('timer', p.accent, 30)} ${esc(pack.shortName)} · explained in 30 sec</div></div>
        <div class="abs d" style="left:72px;right:72px;top:210px;font-size:${fit(hook, 104, 22, 0.6)}px;line-height:1.0;font-weight:700">${accentHeadline(hook, p, -0.5, 0.05)}</div>
        ${product(hero, { x: 120, y: 640, w: 840, h: 760 }, p, { enter: a('heroIn', 0.9, -0.3), motion: { start: 0, dur, s0: 1, s1: 1.07 } })}
        <div class="abs" style="left:-200px;top:520px;width:520px;height:1100px;background:linear-gradient(90deg,transparent,rgba(255,255,255,${p.dark ? '.16' : '.5'}),transparent);mix-blend-mode:${p.dark ? 'screen' : 'soft-light'};animation:${a('sweep', 1.6, 0.6, 'ease-in-out')}"></div>`;
    } else if (s.kind === 'reveal') {
      inner = `${stage(p, { x: 540, y: 760, r: 520 }, { pulse: st })}
        <div class="abs" style="left:140px;top:300px;width:800px;height:800px;border-radius:50%;border:2px solid ${p.line};animation:spin 18s linear ${r2(st)}s infinite"><div style="position:absolute;top:-9px;left:391px;width:18px;height:18px;border-radius:50%;background:${p.accent2};box-shadow:0 0 24px ${p.accent2}"></div></div>
        <div class="abs" style="left:240px;top:400px;width:600px;height:600px;border-radius:50%;border:1.5px dashed ${p.line};animation:spin 24s linear ${r2(st)}s infinite reverse"></div>
        ${product(hero, { x: 200, y: 360, w: 680, h: 680 }, p, { enter: a('popIn', 0.7, st + 0.1), float: st })}
        <div class="abs center m" style="top:1150px;font-size:26px;color:${p.accent};animation:${a('fadeIn', 0.5, st + 0.25)}">Meet the</div>
        <div class="abs center d" style="top:1196px;padding:0 70px;font-size:${fit(pack.shortName, 92, 18, 0.55)}px;line-height:1.02;font-weight:700">${accentHeadline(pack.shortName, p, st + 0.35, 0.07)}</div>
        ${chips(p, pack.specs.slice(0, 3), { x: 72, y: 1420, w: 936, h: 112 }, st + 0.7)}`;
    } else if (s.kind === 'feature') {
      const f = pack.features[s.i!];
      const img = s.i! % 2 === 1 && angles[(s.i! - 1) / 2 | 0] ? angles[(s.i! - 1) / 2 | 0] : hero;
      const left = s.i! % 2 === 0;
      const zoomTo = [{ s1: 1.22, y1: -20 }, { s1: 1.16, y1: 30 }, { s1: 1.26, y1: 0 }, { s1: 1.18, y1: -40 }][s.i! % 4];
      const useClip = s.i === 0 && ctx.clips?.length;
      const visual = useClip
        ? `<div class="card" style="left:90px;top:230px;width:900px;height:900px;animation:${a('popIn', 0.6, st)}"><video class="clip" muted playsinline preload="auto" data-start="${r2(st)}" data-offset="0.4" src="${esc(ctx.clips![0].src)}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"></video></div>`
        : product(img, { x: 110, y: 250, w: 860, h: 860 }, p, { enter: a(left ? 'slideR' : 'slideL', 0.6, st), motion: { start: st, dur, s0: 1.02, ...zoomTo }, reflect: false, cardCover: !img?.cutout && !img?.studio });
      inner = `${stage(p, { x: 540, y: 680, r: 520 })}
        ${visual}
        <div class="abs m" style="left:72px;top:110px;font-size:26px;color:${p.soft};animation:${a('fadeIn', 0.4, st + 0.1)}"><span style="color:${p.accent}">${String(s.i! + 1).padStart(2, '0')}</span> / ${String(n).padStart(2, '0')}</div>
        <div class="abs" style="left:72px;right:72px;top:112px;height:6px;margin-left:150px;border-radius:3px;background:${p.line}"><div style="height:100%;width:${Math.round(((s.i! + 1) / n) * 100)}%;border-radius:3px;background:linear-gradient(90deg,${p.accent},${p.accent2});transform-origin:left;animation:${a('grow', 0.7, st + 0.1)}"></div></div>
        <div class="abs glass" style="left:60px;right:60px;top:1150px;padding:40px 44px 42px;animation:${a('rise', 0.6, st + 0.15)}">
          <div style="display:flex;align-items:center;gap:26px">
            <div class="iconbox" style="width:104px;height:104px;flex:none">${iconSvg(f.icon, p.accent, 58)}</div>
            ${f.stat ? statBlock(p, f, 120, st + 0.3) : `<div class="d" style="font-size:${fit(f.headline, 64, 18, 0.62)}px;font-weight:700;line-height:1.04">${accentHeadline(f.headline, p, st + 0.3)}</div>`}
          </div>
          ${f.stat ? `<div class="d" style="margin-top:22px;font-size:${fit(f.headline, 58, 22, 0.62)}px;font-weight:700;line-height:1.06">${accentHeadline(f.headline, p, st + 0.45)}</div>` : ''}
          ${f.sub ? `<div style="margin-top:16px;font-size:${fit(f.sub, 38, 60, 0.75)}px;line-height:1.3;color:${p.soft};animation:${a('fadeIn', 0.5, st + 0.6)}">${esc(f.sub)}</div>` : ''}
        </div>`;
    } else if (s.kind === 'specs') {
      inner = `${stage(p, { x: 540, y: 560, r: 440 })}
        <div class="abs center m" style="top:150px;font-size:28px;color:${p.accent};animation:${a('fadeIn', 0.4, st)}">Quick specs</div>
        <div class="abs center d" style="top:200px;padding:0 80px;font-size:${fit(pack.shortName, 72, 20, 0.6)}px;font-weight:700;line-height:1.04;animation:${a('riseSm', 0.5, st + 0.05)}">${esc(pack.shortName)}</div>
        ${product(hero, { x: 260, y: 400, w: 560, h: 520 }, p, { enter: a('popIn', 0.6, st + 0.1), float: st, reflect: false })}
        ${chips(p, pack.specs.slice(0, 6), { x: 72, y: 1010, w: 936, h: 380 }, st + 0.35, 2)}`;
    } else if (s.kind === 'foryou') {
      const rows = pack.forYou.slice(0, 3).map((x, i) => `<div class="abs glass" style="left:72px;right:72px;top:${720 + i * 190}px;height:166px;display:flex;align-items:center;gap:28px;padding:0 36px;animation:${a('slideL', 0.55, st + 0.35 + i * 0.35)}">
          <div style="width:78px;height:78px;flex:none;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#22C55E22;border:2.5px solid #22C55E">
            <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="#22C55E" stroke-width="3" stroke-linecap="round"><path pathLength="1" style="stroke-dasharray:1;stroke-dashoffset:1;animation:${a('drawIn', 0.4, st + 0.6 + i * 0.35, 'ease-out', 'forwards')}" d="m5 12.5 4.5 4.5L19 7.5"/></svg></div>
          <div style="font-size:${fit(x, 42, 34, 0.72)}px;line-height:1.22;font-weight:600">${esc(x.charAt(0).toUpperCase() + x.slice(1))}</div></div>`).join('');
      inner = `${stage(p, { x: 820, y: 420, r: 380 })}
        <div class="abs m" style="left:72px;top:200px;font-size:30px;color:${p.accent};animation:${a('fadeIn', 0.4, st)}">It's for you if</div>
        <div class="abs d" style="left:72px;width:600px;top:250px;font-size:84px;line-height:1;font-weight:700;animation:${a('riseSm', 0.5, st + 0.05)}">Is it <span class="hl">for you?</span></div>
        ${product(hero, { x: 660, y: 200, w: 360, h: 440 }, p, { enter: a('popIn', 0.6, st + 0.1), reflect: false })}
        ${rows}`;
    } else if (s.kind === 'note') {
      inner = `${stage(p, { x: 540, y: 700, r: 460 })}
        ${product(hero, { x: 290, y: 280, w: 500, h: 520 }, p, { enter: a('popIn', 0.6, st), reflect: false })}
        <div class="abs glass" style="left:72px;right:72px;top:930px;padding:46px 48px;animation:${a('rise', 0.6, st + 0.15)}">
          <div style="display:flex;align-items:center;gap:18px">${iconSvg('light', p.accent, 54)}<div class="m" style="font-size:30px;color:${p.accent}">Good to know</div></div>
          <div class="d" style="margin-top:22px;font-size:${fit(pack.goodToKnow, 54, 50, 0.7)}px;line-height:1.16;font-weight:600">${esc(pack.goodToKnow)}</div>
          ${pack.skipIf[0] ? `<div style="margin-top:26px;padding-top:24px;border-top:1.5px solid ${p.line};font-size:34px;line-height:1.3;color:${p.soft}"><span style="color:#F43F5E;font-weight:700">Skip it if</span> ${esc(pack.skipIf[0])}</div>` : ''}
        </div>`;
    } else if (s.kind === 'quote') {
      const q = pack.reviewQuote || '';
      inner = `${stage(p, { x: 540, y: 820, r: 480 })}
        <div class="abs m" style="left:90px;top:330px;font-size:28px;color:${p.accent};animation:${a('fadeIn', 0.4, st)}">What a buyer said</div>
        <div class="abs d hl" style="left:70px;top:340px;font-size:300px;line-height:1;font-weight:700;opacity:.9;animation:${a('popIn', 0.5, st)}">“</div>
        <div class="abs d" style="left:90px;right:90px;top:620px;font-size:${fit(q, 70, 60, 0.6)}px;line-height:1.14;font-weight:600">${accentHeadline(q, p, st + 0.3, 0.035)}</div>
        <div class="abs" style="left:90px;top:1180px;display:flex;gap:8px;animation:${a('fadeIn', 0.5, st + 0.8)}">${'★★★★★'.split('').map(() => iconSvg('star', p.accent2, 40, 2)).join('')}</div>
        <div class="abs m" style="left:90px;top:1250px;font-size:24px;color:${p.soft};animation:${a('fadeIn', 0.5, st + 0.9)}">— an Amazon reviewer</div>`;
    } else {
      // End card: product, name, QR of the affiliate link, tap / save.
      const qr = ctx.qrSvg
        ? `<div class="abs" style="left:0;right:0;top:1060px;display:flex;justify-content:center;animation:${a('popIn', 0.6, st + 0.6, 'cubic-bezier(.2,.9,.25,1.2)')}">
             <div style="background:#fff;border-radius:36px;padding:26px 26px 18px;text-align:center;box-shadow:0 26px 70px ${p.dark ? 'rgba(0,0,0,.55)' : 'rgba(13,20,36,.18)'},0 0 0 6px ${p.accent}55">
               ${ctx.qrSvg}<div class="d" style="margin-top:10px;font-size:34px;font-weight:700;color:#0D1424">Scan to see it on Amazon</div></div></div>`
        : '';
      inner = `${stage(p, { x: 540, y: 600, r: 520 }, { pulse: st })}
        ${brandBar(p, 90, st)}
        ${product(hero, { x: 290, y: 220, w: 500, h: ctx.qrSvg ? 500 : 640 }, p, { enter: a('heroIn', 0.8, st), float: st, reflect: !ctx.qrSvg })}
        <div class="abs center d" style="top:${ctx.qrSvg ? 760 : 960}px;padding:0 80px;font-size:${fit(pack.shortName, 74, 20, 0.6)}px;line-height:1.04;font-weight:700">${accentHeadline(pack.shortName, p, st + 0.25, 0.06)}</div>
        <div class="abs center" style="top:${ctx.qrSvg ? 870 + (pack.shortName.length > 20 ? 70 : 0) : 1100}px;padding:0 90px;font-size:38px;color:${p.soft};animation:${a('fadeIn', 0.5, st + 0.5)}">${esc(pack.endLine)}</div>
        ${qr}
        <div class="abs center" style="top:${ctx.qrSvg ? 1512 : 1300}px;display:flex;justify-content:center;gap:18px;animation:${a('riseSm', 0.5, st + 1.0)}">
          <div class="pill solid">Tap the link ↗</div><div class="pill line">${iconSvg('star', p.ink, 28)} Save for later</div></div>`;
    }
    body += `<div class="scene" style="${sceneAnim(st, en, kind)}">${inner}</div>`;
  });

  body += captionLayer(ctx, tl) + finish(p);
  const coverIdx = 0;
  return { html: page(style, body, VW, VH), duration: tl.total, coverTime: Math.min(tl.ends[coverIdx] - 0.4, 1.6), voiceStarts: tl.voiceAt };
}

/** Video cover (Pinterest shows it in search): hero product + search phrase + "watch" cue. */
export function buildTechVideoCover(ctx: TechCtx, phrase: string, sub: string): string {
  const p = pal(ctx);
  const hero = heroOf(ctx.images);
  const style = css(p, ctx.fontCss, VW, VH);
  const body = `${stage(p, { x: 540, y: 1000, r: 580 })}
    ${brandBar(p, 90, undefined, 'Video')}
    <div class="abs d" style="left:72px;right:72px;top:220px;font-size:${fit(phrase, 108, 20, 0.6)}px;line-height:1;font-weight:700">${accentHeadline(phrase, p)}</div>
    ${product(hero, { x: 120, y: 660, w: 840, h: 760 }, p)}
    <div class="abs center m" style="top:1540px;font-size:28px;color:${p.soft}">${esc(sub)}</div>
    <div class="abs center" style="top:1610px;display:flex;justify-content:center"><div class="pill solid">▶  Watch: explained in 30 sec</div></div>${finish(p)}`;
  return page(style, body, VW, VH);
}

// ── brand kit ────────────────────────────────────────────────────────────────────────────────
export function buildTechProfilePicture(fontCss: string): string {
  const p = TECH_PALETTES.midnight;
  const body = `<div class="bgbase"></div><div class="spot" style="left:100px;top:100px;width:800px;height:800px;background:radial-gradient(closest-side,${p.glow},transparent 70%)"></div>
    <div class="abs" style="left:250px;top:200px">${logoSvg(p, 500)}</div>
    <div class="abs center d" style="top:760px;font-size:84px;font-weight:700;color:#fff">Gadget<span class="hl"> Space</span></div>`;
  return page(css(p, fontCss, 1000, 1000), body, 1000, 1000);
}

export function buildTechProfileCover(fontCss: string, images: TechImage[]): string {
  const p = TECH_PALETTES.midnight;
  const cuts = images.filter((i) => i.cutout).slice(0, 3);
  const body = `${stage(p, { x: 1300, y: 560, r: 560 })}
    <div class="abs" style="left:120px;top:250px">${logoSvg(p, 120)}</div>
    <div class="abs d" style="left:120px;top:410px;font-size:120px;font-weight:700;line-height:1">Gadget <span class="hl">Space</span></div>
    <div class="abs" style="left:126px;top:560px;font-size:44px;color:${p.soft}">${esc(GADGET_BRAND.tagline)}</div>
    <div class="abs m" style="left:126px;top:660px;font-size:26px;color:${p.accent}">Desk setups · Smart home · Travel tech · Gift ideas</div>
    ${cuts.map((c, i) => product(c, { x: 1000 + i * 260, y: 300 + (i % 2) * 120, w: 420, h: 480 }, p, { reflect: false })).join('')}${finish(p)}`;
  return page(css(p, fontCss, 1920, 1080), body, 1920, 1080);
}

export function buildTechBoardCover(fontCss: string, boardName: string, paletteKey: keyof typeof TECH_PALETTES): string {
  const p = TECH_PALETTES[paletteKey];
  const icon: IconKey = /desk|office/i.test(boardName) ? 'screen' : /gaming/i.test(boardName) ? 'speed' : /smart home/i.test(boardName) ? 'home' : /earbud|headphone|audio/i.test(boardName) ? 'sound'
    : /phone|charger/i.test(boardName) ? 'phone' : /travel/i.test(boardName) ? 'size' : /kitchen/i.test(boardName) ? 'temp' : /fitness|watch/i.test(boardName) ? 'timer'
    : /car/i.test(boardName) ? 'bolt' : /camera|creator/i.test(boardName) ? 'camera' : /light|led/i.test(boardName) ? 'light' : /gift|stocking/i.test(boardName) ? 'gift' : /self care/i.test(boardName) ? 'hand' : /dorm|college/i.test(boardName) ? 'app' : 'star';
  const body = `${stage(p, { x: 500, y: 640, r: 460 })}
    <div class="abs center m" style="top:250px;font-size:26px;color:${p.soft}">${esc(GADGET_BRAND.name)}</div>
    <div class="abs" style="left:350px;top:420px;width:300px;height:300px" ><div class="iconbox" style="width:300px;height:300px;border-radius:80px">${iconSvg(icon, p.accent, 170, 1.5)}</div></div>
    <div class="abs center d" style="top:830px;padding:0 70px;font-size:${fit(boardName, 96, 18, 0.6)}px;line-height:1.02;font-weight:700">${accentHeadline(boardName, p)}</div>
    <div class="abs center" style="top:1230px">${logoSvg(p, 80)}</div>${finish(p)}`;
  return page(css(p, fontCss, 1000, 1500), body, 1000, 1500);
}
