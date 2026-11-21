/**
 * editorialFx.ts — motion-design layer for long-form videos, the things a video editor adds:
 * a living set (bokeh, light rays, floor reflection), a product glint, spec showcases with
 * kinetic typography, chapter bumpers, an animated hook title and a verdict board.
 * All pure canvas drawing; timing comes from the script timeline.
 */

const FONT = 'Inter, "Segoe UI", system-ui, sans-serif';
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const easeInOut = (x: number) => { const t = clamp01(x); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};
const scaleOf = (W: number, H: number) => (H > W ? W / 1080 : H / 1080);

/** 0..1 envelope: rises over `fadeIn` after start, falls over `fadeOut` before end. */
export function envelope(t: number, start: number, end: number, fadeIn = 0.45, fadeOut = 0.45): number {
  if (t < start || t > end) return 0;
  return Math.min(easeInOut((t - start) / fadeIn), easeInOut((end - t) / fadeOut));
}

// ── Living set ───────────────────────────────────────────────────────────────

/** Slow drifting bokeh orbs (accent + white), very low alpha. */
export function drawBokeh(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, accent: string, seed: number): void {
  const s = scaleOf(W, H);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 11; i++) {
    const k = (seed * 31 + i * 97) % 1000 / 1000;
    const k2 = (seed * 17 + i * 53) % 1000 / 1000;
    const r = (50 + 110 * k2) * s;
    const x = ((k * 1.3 + t * (0.006 + 0.01 * k2)) % 1.2 - 0.1) * W;
    const y = (0.12 + 0.6 * ((k2 * 1.7) % 1) + Math.sin(t * 0.3 + i) * 0.02) * H;
    const a = 0.035 + 0.045 * ((i * 7) % 5) / 5;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const col = i % 3 === 0 ? '#FFFFFF' : accent;
    g.addColorStop(0, rgba(col, a));
    g.addColorStop(0.7, rgba(col, a * 0.5));
    g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Soft volumetric light rays from the top (slow sway). */
export function drawLightRays(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, lightX: number): void {
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 3; i++) {
    const cx = W * (lightX + (i - 1) * 0.12) + Math.sin(t * 0.12 + i * 2) * W * 0.02;
    const spread = W * (0.07 + i * 0.025);
    const g = ctx.createLinearGradient(0, 0, 0, H * 0.85);
    g.addColorStop(0, `rgba(255,255,255,${0.05 - i * 0.012})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx - spread * 0.25, 0);
    ctx.lineTo(cx + spread * 0.25, 0);
    ctx.lineTo(cx + spread * 1.6, H * 0.85);
    ctx.lineTo(cx - spread * 1.6, H * 0.85);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Mirror reflection of a cut-out product on the studio floor (fades out downwards). */
export function drawFloorReflection(
  c: CanvasRenderingContext2D, tmp: HTMLCanvasElement, bmp: CanvasImageSource,
  r: { x: number; y: number; w: number; h: number }, bottomFrac: number, alpha = 0.22,
): void {
  const tctx = tmp.getContext('2d');
  if (!tctx) return;
  const floorY = r.y + r.h * bottomFrac;
  const reflH = Math.min(r.h * 0.45, tmp.height - floorY);
  if (reflH <= 4) return;
  tctx.setTransform(1, 0, 0, 1, 0, 0);
  tctx.globalCompositeOperation = 'source-over';
  tctx.clearRect(0, floorY, tmp.width, reflH + 2);
  tctx.save();
  // Mirror around the product's bottom edge.
  tctx.translate(0, floorY * 2);
  tctx.scale(1, -1);
  tctx.drawImage(bmp, r.x, r.y, r.w, r.h);
  tctx.restore();
  tctx.globalCompositeOperation = 'destination-in';
  const g = tctx.createLinearGradient(0, floorY, 0, floorY + reflH);
  g.addColorStop(0, `rgba(0,0,0,${alpha})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  tctx.fillStyle = g;
  tctx.fillRect(0, floorY, tmp.width, reflH);
  tctx.globalCompositeOperation = 'source-over';
  c.drawImage(tmp, 0, floorY, tmp.width, reflH, 0, floorY, tmp.width, reflH);
}

/** Diagonal light sweep across the product only (clipped to its alpha), progress 0..1. */
export function drawProductGlint(
  c: CanvasRenderingContext2D, tmp: HTMLCanvasElement, bmp: CanvasImageSource,
  r: { x: number; y: number; w: number; h: number }, progress: number,
): void {
  if (progress <= 0 || progress >= 1) return;
  const tctx = tmp.getContext('2d');
  if (!tctx) return;
  const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y));
  const w = Math.min(tmp.width - x0, Math.ceil(r.w)), h = Math.min(tmp.height - y0, Math.ceil(r.h));
  if (w <= 0 || h <= 0) return;
  tctx.setTransform(1, 0, 0, 1, 0, 0);
  tctx.globalCompositeOperation = 'source-over';
  tctx.clearRect(x0, y0, w, h);
  tctx.drawImage(bmp, r.x, r.y, r.w, r.h);
  tctx.globalCompositeOperation = 'source-atop';
  const p = easeInOut(progress);
  const cx = r.x - r.w * 0.4 + p * r.w * 1.8;
  const g = tctx.createLinearGradient(cx - r.w * 0.18, r.y, cx + r.w * 0.18, r.y + r.h * 0.35);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.32)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  tctx.fillStyle = g;
  tctx.fillRect(x0, y0, w, h);
  tctx.globalCompositeOperation = 'destination-in';
  // keep only the sweep (remove the product copy underneath the band)
  tctx.fillStyle = g;
  tctx.fillRect(x0, y0, w, h);
  tctx.globalCompositeOperation = 'source-over';
  c.save();
  c.globalCompositeOperation = 'screen';
  c.drawImage(tmp, x0, y0, w, h, x0, y0, w, h);
  c.restore();
}

// ── Hook title ───────────────────────────────────────────────────────────────

/** Product name revealed with a sliding mask during the first seconds. */
export function drawHookTitle(ctx: CanvasRenderingContext2D, W: number, H: number, name: string, sub: string, t: number, accent: string, end = 3.4): void {
  if (!name || t > end + 0.5) return;
  const s = scaleOf(W, H);
  const inP = easeOut((t - 0.25) / 0.6);
  const out = clamp01((end + 0.5 - t) / 0.5);
  if (inP <= 0 || out <= 0) return;
  const x = 64 * s, y = H * 0.16;
  ctx.save();
  ctx.globalAlpha = out;
  ctx.font = `800 ${Math.round(72 * s)}px ${FONT}`;
  const tw = Math.min(ctx.measureText(name).width, W * 0.62);
  // Frosted plate so the title stays readable over any photo.
  ctx.save();
  ctx.globalAlpha = out * inP;
  ctx.fillStyle = 'rgba(8, 11, 20, 0.72)';
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 30 * s;
  ctx.beginPath();
  ctx.roundRect(x - 14 * s, y - 84 * s, (tw + 74 * s) * inP + 20 * s, 150 * s, 20 * s);
  ctx.fill();
  ctx.restore();
  // accent bar grows first, then the text slides out of it
  ctx.fillStyle = accent;
  ctx.fillRect(x, y - 58 * s, 8 * s, (108 * s) * inP);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 20 * s, y - 80 * s, tw + 40 * s, 160 * s);
  ctx.clip();
  const slide = (1 - inP) * -(tw + 60 * s);
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 24 * s;
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(name, x + 30 * s + slide, y, W * 0.62);
  ctx.shadowBlur = 0;
  ctx.font = `700 ${Math.round(26 * s)}px ${FONT}`;
  ctx.letterSpacing = `${4 * s}px`;
  ctx.fillStyle = accent;
  ctx.fillText(sub.toUpperCase(), x + 32 * s + slide * 0.8, y + 42 * s);
  ctx.letterSpacing = '0px';
  ctx.restore();
  ctx.restore();
}

// ── Chapter bumper ───────────────────────────────────────────────────────────

/** Full-frame chapter transition: accent streak + big title, ~1.5 s from `start`. */
export function drawChapterBumper(ctx: CanvasRenderingContext2D, W: number, H: number, title: string, eyebrow: string, t: number, start: number, accent: string): void {
  const D = 1.55;
  const k = t - start;
  if (!title || k < 0 || k > D) return;
  const s = scaleOf(W, H);
  const dim = Math.min(easeOut(k / 0.25), clamp01((D - k) / 0.3));
  ctx.save();
  // dark glass wash
  ctx.fillStyle = `rgba(6, 8, 14, ${0.58 * dim})`;
  ctx.fillRect(0, 0, W, H);
  // diagonal accent streak sweeping across
  const p = easeInOut(k / 0.7);
  const sx = -W * 0.4 + p * W * 1.8;
  ctx.globalAlpha = dim;
  const streak = ctx.createLinearGradient(sx - W * 0.25, 0, sx + W * 0.05, 0);
  streak.addColorStop(0, rgba(accent, 0));
  streak.addColorStop(0.8, rgba(accent, 0.55));
  streak.addColorStop(1, rgba(accent, 0));
  ctx.fillStyle = streak;
  ctx.beginPath();
  ctx.moveTo(sx - W * 0.3, H);
  ctx.lineTo(sx, 0);
  ctx.lineTo(sx + W * 0.06, 0);
  ctx.lineTo(sx - W * 0.24, H);
  ctx.closePath();
  ctx.fill();
  // title: rises in, letter-spaced, with a growing underline
  const tp = easeOut((k - 0.18) / 0.45);
  const to = clamp01((D - k) / 0.28);
  ctx.globalAlpha = Math.min(tp, to);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = accent;
  ctx.font = `800 ${Math.round(24 * s)}px ${FONT}`;
  ctx.letterSpacing = `${8 * s}px`;
  ctx.fillText(eyebrow.toUpperCase(), W / 2 + 4 * s, H * 0.42 + (1 - tp) * 20 * s);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `900 ${Math.round(104 * s)}px ${FONT}`;
  ctx.letterSpacing = `${2 * s}px`;
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 30 * s;
  ctx.fillText(title.toUpperCase(), W / 2, H * 0.53 + (1 - tp) * 30 * s, W * 0.86);
  ctx.shadowBlur = 0;
  ctx.letterSpacing = '0px';
  const lw = W * 0.16 * easeOut((k - 0.35) / 0.5);
  ctx.fillStyle = accent;
  ctx.fillRect(W / 2 - lw / 2, H * 0.575, lw, 6 * s);
  ctx.restore();
}

// ── Spec showcase (kinetic typography) ───────────────────────────────────────

export interface ShowcaseItem { value: string; label: string; start: number; end: number; tone: 'spec' | 'tradeoff' }

/** Split "15.6\"" / "60%" / "26.5-Hour" into number + unit for the count-up. */
function splitNumber(v: string): { num: number | null; decimals: number; prefix: string; suffix: string } {
  const m = v.match(/^([^\d]*)(\d+(?:\.\d+)?)(.*)$/);
  if (!m) return { num: null, decimals: 0, prefix: '', suffix: v };
  return { num: Number(m[2]), decimals: (m[2].split('.')[1] || '').length, prefix: m[1], suffix: m[3] };
}

/** Big spec in the right column while its sentence plays (product moves to the left). */
export function drawSpecShowcase(ctx: CanvasRenderingContext2D, W: number, H: number, item: ShowcaseItem, t: number, accent: string, drawIcon?: (x: number, y: number, size: number, color: string) => void): void {
  const env = envelope(t, item.start, item.end, 0.4, 0.3);
  if (env <= 0) return;
  const s = scaleOf(W, H);
  const k = t - item.start;
  const col = item.tone === 'tradeoff' ? '#FBBF24' : accent;
  const x = W * 0.585, maxW = W * 0.36;
  const baseY = H * 0.36;
  ctx.save();
  ctx.globalAlpha = env;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  // eyebrow with icon
  const ey = baseY - 4 * s;
  ctx.fillStyle = rgba(col, 0.16);
  ctx.beginPath();
  ctx.arc(x + 22 * s, ey - 9 * s, 22 * s, 0, Math.PI * 2);
  ctx.fill();
  if (item.tone === 'tradeoff') {
    ctx.fillStyle = col;
    ctx.fillRect(x + 12 * s, ey - 11 * s, 20 * s, 4 * s);
  } else if (drawIcon) drawIcon(x + 22 * s, ey - 9 * s, 24 * s, col);
  ctx.fillStyle = col;
  ctx.font = `800 ${Math.round(22 * s)}px ${FONT}`;
  ctx.letterSpacing = `${5 * s}px`;
  ctx.fillText(item.tone === 'tradeoff' ? 'TRADE-OFF' : 'KEY SPEC', x + 58 * s, ey);
  ctx.letterSpacing = '0px';

  let y = baseY + 40 * s;
  if (item.value) {
    // count-up for numbers, then hold
    const sp = splitNumber(item.value);
    const cp = easeOut(k / 0.7);
    const shown = sp.num !== null ? `${sp.prefix}${(sp.num * cp).toFixed(sp.decimals)}${sp.suffix}` : item.value;
    const size = Math.round((item.value.length > 8 ? 120 : 150) * s);
    ctx.font = `900 ${size}px ${FONT}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 26 * s;
    const rise = (1 - easeOut(k / 0.45)) * 40 * s;
    ctx.fillText(shown, x, y + size * 0.78 + rise, maxW);
    ctx.shadowBlur = 0;
    y += size * 0.95;
  }
  // underline draws in
  const lw = maxW * 0.38 * easeOut((k - 0.2) / 0.5);
  ctx.fillStyle = col;
  ctx.fillRect(x, y + 6 * s, lw, 6 * s);
  y += 44 * s;
  // label (wrapped, up to 3 lines)
  const labelSize = Math.round((item.value ? 40 : 54) * s);
  ctx.font = `${item.value ? 600 : 800} ${labelSize}px ${FONT}`;
  ctx.fillStyle = item.value ? 'rgba(226,232,240,0.92)' : '#FFFFFF';
  const words = item.label.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width > maxW && cur) { lines.push(cur); cur = w; } else cur = test;
  }
  if (cur) lines.push(cur);
  const lp = easeOut((k - 0.25) / 0.5);
  lines.slice(0, 3).forEach((ln, i) => {
    ctx.globalAlpha = env * clamp01(lp * 1.4 - i * 0.2);
    ctx.fillText(ln, x, y + labelSize * (i + 0.85) + (1 - lp) * 16 * s, maxW);
  });
  ctx.restore();
}

// ── Verdict board ───────────────────────────────────────────────────────────

/** "Buy if / Skip if" cards in the right column during the verdict. */
export function drawVerdictBoard(ctx: CanvasRenderingContext2D, W: number, H: number, buy: string, skip: string, t: number, start: number, end: number): void {
  const env = envelope(t, start, end, 0.5, 0.4);
  if (env <= 0 || (!buy && !skip)) return;
  const s = scaleOf(W, H);
  const x = W * 0.575, w = W * 0.375;
  const cards = [buy ? { head: 'BUY IT IF', text: buy, col: '#34D399', ok: true } : null, skip ? { head: 'SKIP IT IF', text: skip, col: '#FB7185', ok: false } : null].filter(Boolean) as { head: string; text: string; col: string; ok: boolean }[];
  let y = H * 0.17;
  cards.forEach((c, i) => {
    const k = t - start - i * 0.35;
    const p = easeOut(k / 0.5);
    if (p <= 0) return;
    ctx.save();
    ctx.globalAlpha = env * p;
    ctx.translate((1 - p) * 60 * s, 0);
    ctx.font = `600 ${Math.round(38 * s)}px ${FONT}`;
    const words = c.text.split(/\s+/);
    const lines: string[] = [];
    let cur = '';
    for (const wd of words) {
      const test = cur ? `${cur} ${wd}` : wd;
      if (ctx.measureText(test).width > w - 64 * s && cur) { lines.push(cur); cur = wd; } else cur = test;
    }
    if (cur) lines.push(cur);
    const shown = lines.slice(0, 3);
    const h = 90 * s + shown.length * 48 * s;
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 30 * s;
    ctx.fillStyle = 'rgba(12, 16, 28, 0.9)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 22 * s);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = c.col;
    ctx.fillRect(x, y + 20 * s, 6 * s, h - 40 * s);
    // icon
    ctx.strokeStyle = c.col;
    ctx.lineWidth = 5 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    const ix = x + 44 * s, iy = y + 44 * s;
    if (c.ok) { ctx.moveTo(ix - 11 * s, iy); ctx.lineTo(ix - 3 * s, iy + 8 * s); ctx.lineTo(ix + 12 * s, iy - 9 * s); }
    else { ctx.moveTo(ix - 9 * s, iy - 9 * s); ctx.lineTo(ix + 9 * s, iy + 9 * s); ctx.moveTo(ix + 9 * s, iy - 9 * s); ctx.lineTo(ix - 9 * s, iy + 9 * s); }
    ctx.stroke();
    ctx.fillStyle = c.col;
    ctx.font = `800 ${Math.round(22 * s)}px ${FONT}`;
    ctx.letterSpacing = `${5 * s}px`;
    ctx.textBaseline = 'middle';
    ctx.fillText(c.head, x + 74 * s, iy + 1 * s);
    ctx.letterSpacing = '0px';
    ctx.fillStyle = '#F8FAFC';
    ctx.font = `600 ${Math.round(38 * s)}px ${FONT}`;
    ctx.textBaseline = 'alphabetic';
    shown.forEach((ln, li) => ctx.fillText(ln, x + 34 * s, y + 110 * s + li * 48 * s, w - 56 * s));
    ctx.restore();
    y += h + 26 * s;
  });
}

/** Pull "buy it if …" / "skip it if …" phrases out of the verdict sentences. */
export function extractBuySkip(sentences: string[]): { buy: string; skip: string } {
  const clean = (s: string) => s.replace(/^(so,?\s*)?/i, '').replace(/[.!]+$/, '').trim();
  let buy = '', skip = '';
  for (const raw of sentences) {
    const s = clean(raw);
    const b = s.match(/\b(?:buy|get|grab|choose|pick) (?:it|this|one)?\s*if (.+?)(?:[.;]|,? (?:and |but )?skip|$)/i);
    const k = s.match(/\b(?:skip|avoid|pass on) (?:it|this|one)?\s*if (.+?)(?:[.;]|$)/i);
    if (b && !buy) buy = b[1].trim();
    if (k && !skip) skip = k[1].trim();
  }
  const cap = (x: string) => (x ? x.charAt(0).toUpperCase() + x.slice(1) : x);
  return { buy: cap(buy).slice(0, 140), skip: cap(skip).slice(0, 140) };
}
