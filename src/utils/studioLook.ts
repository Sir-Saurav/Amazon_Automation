/**
 * studioLook.ts — makes long-form product videos look produced, not like a slideshow:
 * - product cutouts from white listing photos, placed on a soft-lit studio backdrop with a floor
 *   shadow (tinted per channel, slightly varied per video so channels don't share one template look),
 * - subtle procedural sound design (whoosh on section changes, tick when a spec card appears).
 */

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

/**
 * Cut a product out of a plain white listing background (flood fill from the border, soft edge).
 * Returns null when the photo is not a clean product shot: no white border, the subject fills the
 * frame, or the foreground is many separate pieces (infographics / text panels), which would be
 * unreadable on a dark backdrop.
 */
export interface ProductCutout {
  bitmap: ImageBitmap;
  /** Visible product box as fractions of the image (0..1). */
  bounds: { x0: number; y0: number; x1: number; y1: number };
}

export async function makeProductCutout(src: CanvasImageSource & { width: number; height: number }): Promise<ProductCutout | null> {
  const w = src.width, h = src.height;
  if (w < 64 || h < 64) return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  try {
    ctx.drawImage(src, 0, 0);
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const isWhite = (i: number) => d[i + 3] > 200 && d[i] > 236 && d[i + 1] > 236 && d[i + 2] > 236
      && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) < 14;

    // 1. The border must be (almost) all white.
    let border = 0, borderWhite = 0;
    const step = Math.max(1, Math.floor(Math.min(w, h) / 200));
    for (let x = 0; x < w; x += step) for (const y of [0, 1, h - 2, h - 1]) { border++; if (isWhite((y * w + x) * 4)) borderWhite++; }
    for (let y = 0; y < h; y += step) for (const x of [0, 1, w - 2, w - 1]) { border++; if (isWhite((y * w + x) * 4)) borderWhite++; }
    if (borderWhite / border < 0.93) return null;

    // 2. Flood fill the background from the border.
    const bg = new Uint8Array(w * h);
    const stack: number[] = [];
    for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
    for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
    while (stack.length) {
      const p = stack.pop()!;
      if (bg[p] || !isWhite(p * 4)) continue;
      bg[p] = 1;
      const x = p % w, y = (p - x) / w;
      if (x > 0) stack.push(p - 1);
      if (x < w - 1) stack.push(p + 1);
      if (y > 0) stack.push(p - w);
      if (y < h - 1) stack.push(p + w);
    }

    // 3. Foreground must be compact: one main piece with >= 80% of the foreground (coarse grid).
    const cell = Math.max(1, Math.floor(Math.max(w, h) / 96));
    const cols = Math.ceil(w / cell), rows = Math.ceil(h / cell);
    const fg = new Uint8Array(cols * rows);
    let fgCells = 0;
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
      let n = 0, t = 0;
      for (let y = cy * cell; y < Math.min(h, (cy + 1) * cell); y += 2) for (let x = cx * cell; x < Math.min(w, (cx + 1) * cell); x += 2) { t++; if (!bg[y * w + x]) n++; }
      if (t && n / t > 0.3) { fg[cy * cols + cx] = 1; fgCells++; }
    }
    if (fgCells < 20) return null;
    if (fgCells / (cols * rows) > 0.82) return null; // the subject fills the frame: nothing to cut
    const seen = new Uint8Array(cols * rows);
    let largest = 0;
    let pieces = 0; // separate pieces of 2+ cells: headings, badges and labels each add one
    for (let i = 0; i < fg.length; i++) {
      if (!fg[i] || seen[i]) continue;
      let size = 0;
      const q = [i];
      seen[i] = 1;
      while (q.length) {
        const p = q.pop()!;
        size++;
        const x = p % cols, y = (p - x) / cols;
        const nb = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
        for (const [nx, ny] of nb) {
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const np = ny * cols + nx;
          if (fg[np] && !seen[np]) { seen[np] = 1; q.push(np); }
        }
      }
      largest = Math.max(largest, size);
      if (size >= 2) pieces++;
    }
    // A clean product shot is one object (two at most, e.g. a laptop and its charger). Infographics
    // with headings or labels have many pieces, and their dark text would vanish on the dark set.
    if (largest / fgCells < 0.85 || pieces > 2) return null;

    // 4. Transparent background with a soft 1-px edge (and the product's bounding box).
    let bx0 = w, by0 = h, bx1 = 0, by1 = 0;
    for (let p = 0; p < w * h; p++) {
      if (bg[p]) { d[p * 4 + 3] = 0; continue; }
      const x = p % w;
      const y = (p - x) / w;
      if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
      const edge = (x > 0 && bg[p - 1]) || (x < w - 1 && bg[p + 1]) || (p >= w && bg[p - w]) || (p < w * (h - 1) && bg[p + w]);
      if (edge) d[p * 4 + 3] = Math.round(d[p * 4 + 3] * 0.55);
    }
    ctx.putImageData(img, 0, 0);
    const bitmap = await createImageBitmap(c);
    return { bitmap, bounds: { x0: bx0 / w, y0: by0 / h, x1: (bx1 + 1) / w, y1: (by1 + 1) / h } };
  } catch {
    return null;
  } finally {
    c.width = 0; c.height = 0;
  }
}

export interface StudioStyle { accent: string; lightX: number; floor: number }

/** Seeded variation: light position and floor height differ per video/channel. */
export function studioStyle(accent: string, seed: number): StudioStyle {
  const s = Math.abs(seed | 0);
  const offsets = [-0.14, 0.1, 0, 0.18, -0.06];
  return { accent, lightX: 0.5 + offsets[s % offsets.length], floor: 0.77 + ((s >> 3) % 3) * 0.025 };
}

/** Soft-lit studio backdrop: dark gradient, accent-tinted key light, neutral fill, floor glow. */
export function drawStudioBackdrop(ctx: CanvasRenderingContext2D, W: number, H: number, style: StudioStyle, t: number): void {
  const base = ctx.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0, '#0d1018');
  base.addColorStop(style.floor, '#161b28');
  base.addColorStop(1, '#0a0c12');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);
  const lx = W * style.lightX + Math.sin(t * 0.15) * W * 0.03;
  const key = ctx.createRadialGradient(lx, H * 0.38, 0, lx, H * 0.38, W * 0.62);
  key.addColorStop(0, rgba(style.accent, 0.22));
  key.addColorStop(0.45, rgba(style.accent, 0.07));
  key.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = key;
  ctx.fillRect(0, 0, W, H);
  const fill = ctx.createRadialGradient(W * 0.5, H * 0.45, 0, W * 0.5, H * 0.45, W * 0.45);
  fill.addColorStop(0, 'rgba(255,255,255,0.08)');
  fill.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, W, H);
  const fy = H * style.floor;
  const floor = ctx.createLinearGradient(0, fy, 0, fy + H * 0.14);
  floor.addColorStop(0, 'rgba(255,255,255,0.06)');
  floor.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = floor;
  ctx.fillRect(0, fy, W, H * 0.14);
}

/** Soft elliptical contact shadow under a product. */
export function drawContactShadow(ctx: CanvasRenderingContext2D, cx: number, by: number, width: number, alpha: number): void {
  const rx = Math.max(10, width * 0.42), ry = Math.max(5, width * 0.045);
  ctx.save();
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'transparent';
  ctx.shadowOffsetY = 0;
  ctx.globalAlpha *= alpha;
  ctx.translate(cx, by);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, 'rgba(0,0,0,0.6)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Soft whoosh (filtered noise swell, ~0.55 s, gentle stereo pan) mixed in at sample `at`. */
export function mixWhoosh(L: Float32Array, R: Float32Array, at: number, sr: number, gain = 0.05): void {
  const n = Math.round(sr * 0.55);
  let lp = 0, lp2 = 0, seed = (at * 7 + 13) & 0x7fffffff;
  for (let i = 0; i < n; i++) {
    const k = at + i;
    if (k < 0 || k >= L.length) continue;
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const white = seed / 0x3fffffff - 1;
    const p = i / n;
    const cutoff = 0.02 + 0.22 * Math.sin(Math.PI * p);
    lp += (white - lp) * cutoff;
    lp2 += (lp - lp2) * cutoff;
    const env = Math.pow(Math.sin(Math.PI * Math.min(1, p * 1.1)), 2);
    const s = lp2 * env * gain * 4;
    const pan = 0.5 + 0.3 * Math.sin(Math.PI * (p - 0.5));
    L[k] += s * (1 - pan) * 1.4;
    R[k] += s * pan * 1.4;
  }
}

/** Soft UI tick (short damped sine) mixed in at sample `at`. */
export function mixTick(L: Float32Array, R: Float32Array, at: number, sr: number, gain = 0.04): void {
  const n = Math.round(sr * 0.09);
  for (let i = 0; i < n; i++) {
    const k = at + i;
    if (k < 0 || k >= L.length) continue;
    const t = i / sr;
    const f = 1400 - 600 * (i / n);
    const s = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 55) * gain;
    L[k] += s;
    R[k] += s;
  }
}
