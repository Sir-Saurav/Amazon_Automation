/**
 * Product photo finishing for Gadget Space: turns Amazon's white-background product shots into clean
 * transparent cut-outs, so the product can float in a lit studio scene (glow, soft shadow, floor
 * reflection) instead of sitting in a white box.
 *
 * How (in the headless browser, canvas only, no AI service):
 *  1. Only photos whose border is PURE white (Amazon main-image style) are cut. Infographic tiles with
 *     coloured backgrounds keep their frame and are shown as cards.
 *  2. Flood fill from the border through near-white pixels (so white areas INSIDE the product are kept).
 *  3. Anti-aliased edge: a 1-px feathered alpha ring, de-fringed (white halo removed from edge colours).
 *  4. Trim to the product + 3% padding. Sanity checks (product covers 4-96% of the frame, the border was
 *     mostly background) — otherwise the original photo is used.
 * Also measures the product's average colour, so the spotlight can be tinted to match it.
 */
import type { RenderImage } from '../templates';
import { getBrowser } from '../renderer';

export interface TechImage extends RenderImage {
  /** Transparent PNG/WebP data URL of the product alone (studio shots only). */
  cutout?: string;
  /** Cut-out aspect ratio (w/h) and how much of the original frame the product covered. */
  cutAspect?: number;
  coverage?: number;
  /** Average product colour (hex) and whether the product itself is very light. */
  tone?: string;
  light?: boolean;
  /** Amazon infographic slide (product + baked-in text/badges): never used as a product shot. */
  busy?: boolean;
}

export async function finishImages(images: RenderImage[], maxCutouts = 3): Promise<TechImage[]> {
  if (!images.length) return [];
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.addInitScript('window.__name = function (f) { return f; };');
    await page.setContent('<!doctype html><html><body></body></html>');
    await page.evaluate('window.__name = window.__name || function (f) { return f; };');
    const out: TechImage[] = [];
    let cut = 0;
    for (const img of images) {
      // Any photo may qualify (the browser check below demands a pure-white border); tiny ones don't.
      if (cut >= maxCutouts || img.w < 380) { out.push(img); continue; }
      const r = await page.evaluate(async (src: string) => {
        const im = new Image();
        im.src = src;
        await im.decode();
        const MAX = 1400;
        const k = Math.min(1, MAX / Math.max(im.naturalWidth, im.naturalHeight));
        const W = Math.round(im.naturalWidth * k), H = Math.round(im.naturalHeight * k);
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(im, 0, 0, W, H);
        const id = g.getImageData(0, 0, W, H);
        const d = id.data;
        const N = W * H;
        // 1. Border must be pure white (≥ 246 on every channel) for most of its length.
        let white = 0, border = 0;
        const isBg = (i: number, lim: number) => d[i * 4] >= lim && d[i * 4 + 1] >= lim && d[i * 4 + 2] >= lim;
        for (let x = 0; x < W; x++) { border += 2; if (isBg(x, 246)) white++; if (isBg((H - 1) * W + x, 246)) white++; }
        for (let y = 0; y < H; y++) { border += 2; if (isBg(y * W, 246)) white++; if (isBg(y * W + W - 1, 246)) white++; }
        if (white / border < 0.82) return { ok: false, why: 'border not pure white' };
        // 2. Flood fill from the border through PURE white only (≥ 250): white product parts stay intact.
        const LIM = 250;
        const bg = new Uint8Array(N);
        const stack: number[] = [];
        const push = (i: number) => { if (!bg[i] && isBg(i, LIM)) { bg[i] = 1; stack.push(i); } };
        for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
        for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
        while (stack.length) {
          const i = stack.pop()!;
          const x = i % W, y = (i / W) | 0;
          if (x > 0) push(i - 1);
          if (x < W - 1) push(i + 1);
          if (y > 0) push(i - W);
          if (y < H - 1) push(i + W);
        }
        // 2b. Amazon's soft grey floor shadow under the product: neutral light-grey pixels connected to
        //     the background in the bottom fifth of the product are background too (we draw our own shadow).
        {
          let y0 = H, y1 = 0;
          for (let i = 0; i < N; i++) if (!bg[i]) { const y = (i / W) | 0; if (y < y0) y0 = y; if (y > y1) y1 = y; }
          const yCut = y0 + (y1 - y0) * 0.8;
          const shadowy = (i: number) => {
            const p = i * 4, mn = Math.min(d[p], d[p + 1], d[p + 2]), mx = Math.max(d[p], d[p + 1], d[p + 2]);
            return mn >= 214 && mx - mn <= 12 && ((i / W) | 0) >= yCut;
          };
          const st: number[] = [];
          for (let i = 0; i < N; i++) if (bg[i]) {
            const x = i % W;
            for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && !bg[j] && shadowy(j)) { bg[j] = 1; st.push(j); }
          }
          while (st.length) {
            const i = st.pop()!;
            const x = i % W;
            for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && !bg[j] && shadowy(j)) { bg[j] = 1; st.push(j); }
          }
        }
        // 3. Edge ring (≤ 4 px from the background): JPEG noise and the white the edge was blended with.
        //    Alpha there follows how far the pixel is from white, then a 3×3 smoothing pass removes the
        //    8-px JPEG staircase. Pixels deeper inside are fully opaque.
        const ring = new Uint8Array(N); // 0 = interior / bg, 1..4 = distance from background
        let frontier: number[] = [];
        for (let i = 0; i < N; i++) if (!bg[i]) {
          const x = i % W, y = (i / W) | 0;
          if ((x > 0 && bg[i - 1]) || (x < W - 1 && bg[i + 1]) || (y > 0 && bg[i - W]) || (y < H - 1 && bg[i + W])) { ring[i] = 1; frontier.push(i); }
        }
        for (let dd = 2; dd <= 4; dd++) {
          const next: number[] = [];
          for (const i of frontier) {
            const x = i % W, y = (i / W) | 0;
            for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
              if (j >= 0 && !bg[j] && !ring[j]) { ring[j] = dd; next.push(j); }
            }
          }
          frontier = next;
        }
        const alpha = new Float32Array(N);
        for (let i = 0; i < N; i++) {
          if (bg[i]) { alpha[i] = 0; continue; }
          if (!ring[i]) { alpha[i] = 1; continue; }
          const p = i * 4;
          const w = Math.min(d[p], d[p + 1], d[p + 2]);
          const byColour = Math.max(0, Math.min(1, (255 - w) / 24));
          // only the outer 3 px are judged by colour (removes JPEG halo); deeper pixels are solid product
          alpha[i] = ring[i] >= 4 ? 1 : byColour;
        }
        const smooth = new Float32Array(alpha);
        for (let i = 0; i < N; i++) {
          if (!ring[i] && !(bg[i] && ((i % W > 0 && !bg[i - 1]) || (i % W < W - 1 && !bg[i + 1])))) continue;
          const x = i % W, y = (i / W) | 0;
          if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) continue;
          let sum = 0;
          for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) sum += alpha[i + yy * W + xx];
          smooth[i] = sum / 9;
        }
        let fg = 0, minX = W, minY = H, maxX = 0, maxY = 0, sr = 0, sg = 0, sb = 0;
        for (let i = 0; i < N; i++) {
          const p = i * 4;
          const al = smooth[i];
          d[p + 3] = Math.round(al * 255);
          if (al > 0 && al < 1) for (let ch = 0; ch < 3; ch++) d[p + ch] = Math.max(0, Math.min(255, Math.round((d[p + ch] - 255 * (1 - al)) / al)));
          if (al >= 0.5) {
            fg++;
            const x = i % W, y = (i / W) | 0;
            if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
            sr += d[p]; sg += d[p + 1]; sb += d[p + 2];
          }
        }
        const coverage = fg / N;
        if (coverage < 0.04 || coverage > 0.96) return { ok: false, why: `coverage ${coverage.toFixed(2)}` };
        // Infographic check: text, icons and badges are many separate small shapes; a product is one or a
        // few big ones. Count 8-connected foreground blobs bigger than a speck.
        {
          const lab = new Uint8Array(N);
          const st: number[] = [];
          let blobs = 0, small = 0;
          const minPx = Math.max(25, N * 0.00002);
          for (let s0 = 0; s0 < N; s0++) {
            if (lab[s0] || d[s0 * 4 + 3] < 128) continue;
            lab[s0] = 1; st.push(s0);
            let size = 0;
            while (st.length) {
              const i = st.pop()!;
              size++;
              const x = i % W, y = (i / W) | 0;
              for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) {
                const nx = x + xx, ny = y + yy;
                if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
                const j = ny * W + nx;
                if (!lab[j] && d[j * 4 + 3] >= 128) { lab[j] = 1; st.push(j); }
              }
            }
            if (size >= minPx) { blobs++; if (size < fg * 0.02) small++; }
          }
          if (small >= 10 || blobs >= 14) return { ok: false, busy: true, why: `infographic (${blobs} shapes, ${small} small)` };
        }
        g.putImageData(id, 0, 0);
        // 4. Trim + 3% padding.
        const pad = Math.round(Math.max(maxX - minX, maxY - minY) * 0.03);
        const x0 = Math.max(0, minX - pad), y0 = Math.max(0, minY - pad);
        const cw = Math.min(W, maxX + pad + 1) - x0, ch = Math.min(H, maxY + pad + 1) - y0;
        const o = document.createElement('canvas');
        o.width = cw; o.height = ch;
        o.getContext('2d')!.drawImage(c, x0, y0, cw, ch, 0, 0, cw, ch);
        const hex = (n: number) => Math.round(n / fg).toString(16).padStart(2, '0');
        const lum = (0.299 * sr + 0.587 * sg + 0.114 * sb) / fg;
        return { ok: true, url: o.toDataURL('image/webp', 0.94), aspect: cw / ch, coverage, tone: `#${hex(sr)}${hex(sg)}${hex(sb)}`, light: lum > 205 };
      }, img.dataUrl).catch((e: any) => ({ ok: false, why: String(e?.message || e) }));
      if ((r as any).ok) {
        const x = r as any;
        out.push({ ...img, cutout: x.url, cutAspect: x.aspect, coverage: x.coverage, tone: x.tone, light: x.light });
        cut++;
      } else out.push((r as any).busy ? { ...img, busy: true } : img);
    }
    return out;
  } finally {
    await page.close().catch(() => {});
  }
}

/** The hero: the best cut-out (Amazon's main image style), else the first studio shot, else the first photo. */
export function heroOf(images: TechImage[]): TechImage | undefined {
  // Sharpest cut-out wins (a 1500 px shot beats Amazon's 500 px thumbnail-sized main image).
  const cuts = images.filter((i) => i.cutout);
  if (cuts.length) return cuts.reduce((best, i) => (i.w >= 900 && best.w < 900 ? i : best), cuts[0]);
  const clean = images.filter((i) => !i.busy);
  return clean.find((i) => i.studio) || clean[0] || images[0];
}

/**
 * Extra angles for feature scenes. When the product was cut out at all, ONLY other cut-outs are used:
 * the uncut gallery images are mostly Amazon's text slides, which look like someone else's ad inside our
 * design (the hero is reused with a different framing instead). Without any cut-out, clean photos.
 */
export function anglesOf(images: TechImage[]): TechImage[] {
  const hero = heroOf(images);
  const cuts = images.filter((i) => i !== hero && i.cutout);
  if (hero?.cutout) return cuts;
  return images.filter((i) => i !== hero && !i.busy);
}

/** Real-world photos (not white studio shots): used full-bleed or as lifestyle cards. */
export function lifestyleOf(images: TechImage[]): TechImage[] {
  return images.filter((i) => !i.studio && !i.busy && i.w >= 700);
}
