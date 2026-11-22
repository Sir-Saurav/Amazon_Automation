/**
 * Pro Thumbnail Engine
 * ─────────────────────────────────────────────────────────────────────────────
 * Design rules (from CTR research + what top tech-review channels do):
 *  1. ONE hero subject: the real product, cut out from its white listing photo, filling
 *     most of the frame height, lit with a glow and a floor shadow.
 *  2. 3-4 words max, huge and heavy (Anton), >= 7:1 contrast. Line 1 = the product's
 *     strongest REAL spec ("240Hz", "20000mAh"); line 2 = an honest hook ("WORTH IT?").
 *     Text complements the title instead of repeating it, and is never invented.
 *  3. Vivid but controlled background: one brand hue per channel, spotlight behind the
 *     product, vignette. Reads as a clear shape at 168 px wide (mobile feed).
 *  4. Nothing important in the bottom-right corner (YouTube's duration badge).
 *  5. Each channel gets its own palette, layout side and hook, so the same product does
 *     not produce 11 identical thumbnails.
 */
import { loadSubjectImage } from './subject_processor';

const W = 1280;
const H = 720;
const FONT_HEAD = 'Anton, "Arial Black", Impact, sans-serif';
const FONT_UI = '"Plus Jakarta Sans", Outfit, "Segoe UI", sans-serif';

export interface ProThumbnailInput {
  productTitle: string;
  imageSrcs: string[];
  specs?: string[];
  bullets?: string[];
  channelName?: string;
  /** Overrides the auto hook text, e.g. ["240Hz", "WORTH IT?"] (must already be grounded). */
  lines?: [string, string];
  /** Buying guides: up to 2 more product photos shown as smaller cards behind the hero. */
  extraImageSrcs?: string[];
}

export interface ProThumbnailResult {
  blob: Blob;
  dataUrl: string;
  meta: {
    imageUsed: string;
    cutout: boolean;
    studioPlate?: boolean;
    whiteShare?: number;
    droppedSpecks?: number;
    lines: [string, string];
    palette: string;
    mirrored: boolean;
    mobileTextPx: number;
  };
}

// ── Palettes: deep backgrounds with one saturated hue; text accent chosen for contrast ──
interface Palette { name: string; bg0: string; bg1: string; glow: string; accent: string; accentText: string; }
const PALETTES: Palette[] = [
  { name: 'electric-blue', bg0: '#020617', bg1: '#0b2a6b', glow: '#3b82f6', accent: '#FACC15', accentText: '#111827' },
  { name: 'violet', bg0: '#0b0420', bg1: '#3b1a78', glow: '#8b5cf6', accent: '#22D3EE', accentText: '#0b1020' },
  { name: 'emerald', bg0: '#01140f', bg1: '#065f46', glow: '#10b981', accent: '#FACC15', accentText: '#111827' },
  { name: 'crimson', bg0: '#160204', bg1: '#7f1d1d', glow: '#ef4444', accent: '#FFFFFF', accentText: '#7f1d1d' },
  { name: 'sunset', bg0: '#1a0701', bg1: '#9a3412', glow: '#f97316', accent: '#FFFFFF', accentText: '#9a3412' },
  { name: 'cyan', bg0: '#011318', bg1: '#155e75', glow: '#06b6d4', accent: '#FACC15', accentText: '#111827' },
  { name: 'magenta', bg0: '#180214', bg1: '#831843', glow: '#ec4899', accent: '#FFFFFF', accentText: '#831843' },
  { name: 'gold', bg0: '#120d01', bg1: '#713f12', glow: '#eab308', accent: '#FFFFFF', accentText: '#713f12' },
];
// Focus channels each own one palette, one layout side and one hook set, so a viewer can recognise
// the channel from the thumbnail alone (paused channels keep their old palettes).
const CHANNEL_PALETTE: Record<string, string> = {
  'gadget verse': 'electric-blue', 'gadget scope': 'emerald', 'gadget bits': 'cyan', 'tech space': 'violet',
  'lyrics tope': 'magenta', 'tech states': 'electric-blue', 'gadget labs': 'gold', 'gadget adda': 'sunset',
  'tech buddie': 'gold', 'review states': 'cyan', 'tech authority': 'crimson', 'tech verdict': 'crimson', 'review galaxy': 'violet',
};
/** true = product on the left, text on the right (channels sharing a palette sit on opposite sides). */
const CHANNEL_MIRRORED: Record<string, boolean> = {
  'gadget verse': false, 'tech states': true, 'gadget scope': false, 'gadget bits': true, 'review states': false,
  'tech space': true, 'review galaxy': false, 'lyrics tope': true, 'gadget labs': false, 'tech buddie': true,
  'gadget adda': false, 'tech authority': true, 'tech verdict': false,
};

const HOOKS = ['WORTH IT?', 'BUY OR SKIP?', 'HONEST REVIEW', 'BEFORE YOU BUY', 'REAL VERDICT', 'WORTH THE HYPE?'];
const CHANNEL_HOOKS: Record<string, string[]> = {
  'gadget verse': ['WORTH IT?', 'BUY OR SKIP?', 'BEFORE YOU BUY'],
  'gadget scope': ['BUDGET PICK?', 'WORTH THE MONEY?', 'BUY OR SKIP?'],
  'gadget bits': ['UPGRADE OR SKIP?', 'WORTH IT?', 'BEFORE YOU BUY'],
  'tech space': ['MOVIE NIGHT?', 'WORTH IT?', 'BUY OR SKIP?'],
  'lyrics tope': ['HOW LOUD?', 'WORTH IT?', 'BUY OR SKIP?'],
  'tech states': ['WORTH IT?', 'BUY OR SKIP?', 'BEFORE YOU BUY'],
  'gadget labs': ['WORTH IT?', 'BUY OR SKIP?', 'BEFORE YOU BUY'],
  'gadget adda': ['WORTH IT?', 'BUY OR SKIP?', 'FOR STUDENTS?'],
  'tech buddie': ['HOW MANY CHARGES?', 'WORTH IT?', 'BUY OR SKIP?'],
  'review states': ['WORTH IT?', 'BUY OR SKIP?', 'BEFORE YOU BUY'],
  'tech authority': ['FOR CREATORS?', 'WORTH IT?', 'BUY OR SKIP?'],
  'tech verdict': ['WORTH IT?', 'BUY OR SKIP?', 'BEFORE YOU BUY'],
  'review galaxy': ['WORTH IT?', 'BUY OR SKIP?', 'BEFORE YOU BUY'],
};

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// ── Grounded hero text ───────────────────────────────────────────────────────
type Kind = 'monitor' | 'laptop' | 'power' | 'charger' | 'audio' | 'storage' | 'camera' | 'dock' | 'phone' | 'wearable' | 'kitchen' | 'other';
function detectKind(t: string): Kind {
  // Classify on the product noun at the start of the title, not on compatibility words later
  // ("USB hub ... with 4K display" is a hub, not a monitor).
  const s = t.toLowerCase();
  const head = s.split(/[,|(]/)[0];
  if (/\b(dock|docking|hub|kvm|adapter|splitter|switch)\b/.test(head)) return 'dock';
  if (/\b(power bank|portable charger|power station|battery pack|generator|battery)\b/.test(head)) return 'power';
  if (/\b(charger|charging station|gan)\b/.test(head)) return 'charger';
  if (/\b(air fryer|blender|coffee|espresso|kettle|cooker|oven|toaster|mixer|juicer|fryer)\b/.test(s)) return 'kitchen';
  if (/\b(laptop|notebook|chromebook|macbook|ultrabook)\b/.test(head)) return 'laptop';
  if (/\b(monitor|tv|television|projector)\b/.test(head)) return 'monitor';
  if (/\b(earbuds?|headphones?|headset|speaker|soundbar|earphones?)\b/.test(s)) return 'audio';
  if (/\b(ssd|hard drive|hdd|flash drive|memory card|micro ?sd)\b/.test(s)) return 'storage';
  if (/\b(camera|webcam|dash ?cam|drone|gopro)\b/.test(s)) return 'camera';
  if (/\b(phone|smartphone|tablet|ipad)\b/.test(s)) return 'phone';
  if (/\b(watch|smartwatch|fitness tracker|ring)\b/.test(s)) return 'wearable';
  return 'other';
}

interface SpecPick { label: string; key: string }
const SPEC_RULES: Record<string, (s: string) => SpecPick | null> = {
  hz: s => { const m = s.match(/\b(\d{2,3})\s?hz\b/i); return m && +m[1] >= 75 ? { label: `${m[1]}Hz`, key: 'hz' } : null; },
  inch: s => { const m = s.match(/\b(\d{2}(?:\.\d)?)\s?(?:"|”|-?\s?inch(?:es)?\b|in\b)/i); return m && +m[1] >= 10 && +m[1] <= 100 ? { label: `${m[1]}"`, key: 'inch' } : null; },
  res: s => { const m = s.match(/\b(8K|4K|5K|QHD|UHD|OLED)\b/i); return m ? { label: m[1].toUpperCase(), key: 'res' } : null; },
  ram: s => { const m = s.match(/\b(\d{1,3})\s?GB\s?(?:DDR\d\w*\s?)?(?:RAM|memory|unified memory)\b/i); return m && +m[1] >= 8 ? { label: `${m[1]}GB RAM`, key: 'ram' } : null; },
  tb: s => { const m = s.match(/\b(\d{1,2})\s?TB\b/i); return m ? { label: `${m[1]}TB`, key: 'tb' } : null; },
  mah: s => { const m = s.match(/\b(\d{1,3}[,.]?\d{3})\s?mAh\b/i); return m ? { label: `${m[1].replace(/[,.]/g, '')}mAh`, key: 'mah' } : null; },
  watt: s => { const m = s.match(/\b(\d{2,4})\s?W(?:att)?s?\b(?!h)/); return m && +m[1] >= 15 && +m[1] <= 3000 ? { label: `${m[1]}W`, key: 'watt' } : null; },
  wh: s => { const m = s.match(/\b(\d{2,4})\s?Wh\b/i); return m ? { label: `${m[1]}Wh`, key: 'wh' } : null; },
  hours: s => { const m = s.match(/\b(\d{1,3})\s?(?:\+\s?)?(?:hrs?|hours?)\b(?:\s?(?:of\s)?(?:playtime|battery|play))?/i); return m && +m[1] >= 5 && +m[1] <= 200 ? { label: `${m[1]}HR BATTERY`, key: 'hours' } : null; },
  ports: s => { const m = s.match(/\b(\d{1,2})[- ]?(?:in[- ]1|ports?)\b/i); return m && +m[1] >= 4 ? { label: `${m[1]}-IN-1`, key: 'ports' } : null; },
  mp: s => { const m = s.match(/\b(\d{2,3})\s?MP\b/i); return m ? { label: `${m[1]}MP`, key: 'mp' } : null; },
  qt: s => { const m = s.match(/\b(\d{1,2}(?:\.\d)?)\s?-?\s?(?:qt|quarts?)\b/i); return m ? { label: `${m[1]} QT`, key: 'qt' } : null; },
  cores: s => { const m = s.match(/\b(\d{1,2})[- ]core\b/i); return m && +m[1] >= 6 ? { label: `${m[1]}-CORE`, key: 'cores' } : null; },
};
const KIND_PRIORITY: Record<Kind, string[]> = {
  monitor: ['hz', 'res', 'inch'],
  laptop: ['ram', 'hz', 'tb', 'cores', 'inch'],
  power: ['mah', 'wh', 'watt'],
  charger: ['watt', 'ports'],
  audio: ['hours', 'watt'],
  storage: ['tb'],
  camera: ['res', 'mp'],
  dock: ['ports', 'watt', 'res'],
  phone: ['ram', 'tb', 'mah', 'inch'],
  wearable: ['hours', 'inch'],
  kitchen: ['qt', 'watt'],
  other: ['hz', 'mah', 'watt', 'ram', 'tb', 'hours', 'res', 'ports'],
};

export function pickHeroSpec(title: string, specs: string[] = [], bullets: string[] = []): string | null {
  const kind = detectKind(title);
  const sources = [title, ...specs.slice(0, 20), ...bullets.slice(0, 8)];
  const order = [...KIND_PRIORITY[kind], ...KIND_PRIORITY.other.filter(k => !KIND_PRIORITY[kind].includes(k))];
  for (const key of order) {
    for (const src of sources) {
      const hit = SPEC_RULES[key](src || '');
      if (hit) return hit.label;
    }
  }
  return null;
}

/** Brand + model, short enough for one line: "GOAL ZERO", "SHERPA 100AC". */
function shortName(title: string): string {
  const clean = title.replace(/[\[(].*?[\])]/g, ' ').split(/[,|–—:]/)[0].replace(/\s+/g, ' ').trim();
  let words = clean.split(' ').filter(w => !/^(new|the|with|for|and|of|\d{4})$/i.test(w));
  // The brand already sits in the chip above the headline, so lead with the model ("EARPODS").
  if (words.length > 1 && brandOf(title) && words[0].toUpperCase() === brandOf(title)) words = words.slice(1);
  let out = '';
  for (const w of words) { const next = out ? `${out} ${w}` : w; if (next.length > 12) break; out = next; }
  return (out || words[0] || 'REVIEW').toUpperCase();
}

export function buildThumbnailLines(title: string, specs: string[] = [], bullets: string[] = [], seed = ''): [string, string] {
  const hero = pickHeroSpec(title, specs, bullets);
  const hooks = CHANNEL_HOOKS[seed] || HOOKS;
  const hook = hooks[hashStr(seed + title) % hooks.length];
  return [hero || shortName(title), hook];
}

const TWO_WORD_BRANDS = /^(goal zero|western digital|cooler master|tp-?link deco|bang & olufsen|black \+ decker|black and decker|jackery explorer|amazon basics|eco ?flow|ring video|google pixel|samsung galaxy)\b/i;
function brandOf(title: string): string {
  const two = title.trim().match(TWO_WORD_BRANDS);
  if (two && !/pixel|galaxy|video|explorer|deco/i.test(two[1].split(/\s+/)[1] || '')) return two[1].toUpperCase();
  const first = title.trim().split(/\s+/)[0] || '';
  return /^[A-Za-z][A-Za-z0-9&-]{1,14}$/.test(first) ? first.toUpperCase() : '';
}

// ── Image analysis: pick the clean product shot ─────────────────────────────
interface ImageScore { img: HTMLImageElement; src: string; whiteBorder: number; fill: number; score: number }
function analyzeImage(img: HTMLImageElement, src: string, index: number): ImageScore {
  const S = 160;
  const c = document.createElement('canvas');
  const r = img.naturalWidth / img.naturalHeight || 1;
  c.width = r >= 1 ? S : Math.round(S * r);
  c.height = r >= 1 ? Math.round(S / r) : S;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(img, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  const isWhite = (i: number) => d[i] > 236 && d[i + 1] > 236 && d[i + 2] > 236;
  let border = 0, borderN = 0, minX = c.width, minY = c.height, maxX = 0, maxY = 0, colorful = 0;
  for (let yy = 0; yy < c.height; yy++) for (let xx = 0; xx < c.width; xx++) {
    const i = (yy * c.width + xx) * 4;
    const edge = xx < 4 || yy < 4 || xx >= c.width - 4 || yy >= c.height - 4;
    if (edge) { borderN++; if (isWhite(i)) border++; }
    if (!isWhite(i)) {
      if (xx < minX) minX = xx; if (yy < minY) minY = yy; if (xx > maxX) maxX = xx; if (yy > maxY) maxY = yy;
      const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
      if (mx - mn > 90) colorful++;
    }
  }
  const whiteBorder = borderN ? border / borderN : 0;
  const fill = maxX > minX ? ((maxX - minX) * (maxY - minY)) / (c.width * c.height) : 0;
  const colorRatio = colorful / (c.width * c.height);
  let score = whiteBorder * 3;
  if (fill > 0.2 && fill < 0.92) score += 1;
  score -= colorRatio > 0.35 ? 1 : 0;      // big coloured infographic panels
  score -= index * 0.12;                   // listing order: the main image is usually first
  if (img.naturalWidth < 400) score -= 1;  // too small to look sharp
  return { img, src, whiteBorder, fill, score };
}

export interface CutoutResult {
  canvas: HTMLCanvasElement;
  /** Share of the product's own pixels that are near-white (white/silver gadgets). */
  whiteShare: number;
  /** Small disconnected pieces that had to be dropped (signals a fragile cut-out). */
  droppedSpecks: number;
  /** The original photo (white background kept) cropped around the product with padding. */
  plate: HTMLCanvasElement;
}

/**
 * Removes the pure-white studio background without eating white or silver product parts.
 *  - Only near-pure white (>= 248 per channel, low saturation) can be background.
 *  - The fill cannot cross edges: a pixel next to a noticeable brightness step is a wall,
 *    so outlines and soft shadows around white plastic stop it.
 *  - Disconnected tiny pieces (JPEG specks) are dropped; the product keeps its main body
 *    plus any sizeable parts (e.g. a mouse beside a laptop).
 *  - The edge gets a 1-px soft alpha so there is no hard white halo.
 */
function cutoutWhiteBackground(img: HTMLImageElement): CutoutResult {
  const maxSide = 1400;
  const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(img, 0, 0, w, h);
  const id = x.getImageData(0, 0, w, h);
  const d = id.data;
  const N = w * h;

  const lum = new Float32Array(N);
  for (let p = 0; p < N; p++) { const i = p * 4; lum[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; }
  const isBgColor = (p: number) => {
    const i = p * 4;
    const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
    return mn >= 248 && mx - mn <= 6;
  };
  // Edge wall: brightness step to any 4-neighbour larger than ~4 levels (white plastic always has
  // some shading or an outline against a 255 backdrop; the backdrop itself is flat).
  const isWall = (p: number) => {
    const xx = p % w, yy = (p / w) | 0, v = lum[p];
    if (xx > 0 && Math.abs(v - lum[p - 1]) > 4.5) return true;
    if (xx < w - 1 && Math.abs(v - lum[p + 1]) > 4.5) return true;
    if (yy > 0 && Math.abs(v - lum[p - w]) > 4.5) return true;
    if (yy < h - 1 && Math.abs(v - lum[p + w]) > 4.5) return true;
    return false;
  };

  // 1. Flood the background from the image border
  const bg = new Uint8Array(N);
  const stack: number[] = [];
  for (let xx = 0; xx < w; xx++) { stack.push(xx, (h - 1) * w + xx); }
  for (let yy = 0; yy < h; yy++) { stack.push(yy * w, yy * w + w - 1); }
  while (stack.length) {
    const p = stack.pop()!;
    if (bg[p] || !isBgColor(p)) continue;
    bg[p] = 1;
    if (isWall(p)) continue; // background pixel at an edge: keep it, but don't spread past it
    const xx = p % w, yy = (p / w) | 0;
    if (xx > 0) stack.push(p - 1);
    if (xx < w - 1) stack.push(p + 1);
    if (yy > 0) stack.push(p - w);
    if (yy < h - 1) stack.push(p + w);
  }

  // 2. Connected foreground components: keep the main body and sizeable parts, drop specks
  const comp = new Int32Array(N).fill(-1);
  const sizes: number[] = [];
  for (let p = 0; p < N; p++) {
    if (bg[p] || comp[p] !== -1) continue;
    const label = sizes.length;
    let size = 0;
    const st = [p];
    comp[p] = label;
    while (st.length) {
      const q = st.pop()!;
      size++;
      const qx = q % w, qy = (q / w) | 0;
      const nb = [qx > 0 ? q - 1 : -1, qx < w - 1 ? q + 1 : -1, qy > 0 ? q - w : -1, qy < h - 1 ? q + w : -1];
      for (const r of nb) if (r >= 0 && !bg[r] && comp[r] === -1) { comp[r] = label; st.push(r); }
    }
    sizes.push(size);
  }
  const biggest = sizes.length ? Math.max(...sizes) : 0;
  const minKeep = Math.max(60, biggest * 0.004);
  let droppedSpecks = 0;
  const keepLabel = sizes.map(sz => { const keep = sz >= minKeep; if (!keep) droppedSpecks++; return keep; });

  // 3. Alpha: background 0, product 255, 1-px soft rim graded by how white the rim pixel is
  let minX = w, minY = h, maxX = 0, maxY = 0, fg = 0, fgWhite = 0;
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    const p = yy * w + xx, i = p * 4;
    if (bg[p] || !keepLabel[comp[p]]) { d[i + 3] = 0; continue; }
    fg++;
    if (lum[p] > 232) fgWhite++;
    const touches = (xx > 0 && bg[p - 1]) || (xx < w - 1 && bg[p + 1]) || (yy > 0 && bg[p - w]) || (yy < h - 1 && bg[p + w]);
    if (touches && lum[p] > 238) d[i + 3] = Math.round(255 * Math.max(0.35, (255 - lum[p]) / 17));
    if (xx < minX) minX = xx; if (yy < minY) minY = yy; if (xx > maxX) maxX = xx; if (yy > maxY) maxY = yy;
  }
  // studio-plate crop from the untouched photo (before alpha is written)
  const plate = document.createElement('canvas');
  {
    const pad = Math.round(Math.max(maxX - minX, maxY - minY) * 0.08);
    const px0 = Math.max(0, minX - pad), py0 = Math.max(0, minY - pad);
    const px1 = Math.min(w - 1, maxX + pad), py1 = Math.min(h - 1, maxY + pad);
    plate.width = Math.max(1, px1 - px0 + 1); plate.height = Math.max(1, py1 - py0 + 1);
    plate.getContext('2d')!.drawImage(img, px0 / k, py0 / k, plate.width / k, plate.height / k, 0, 0, plate.width, plate.height);
  }
  x.putImageData(id, 0, 0);
  const whiteShare = fg ? fgWhite / fg : 0;
  if (maxX <= minX || maxY <= minY) return { canvas: c, whiteShare, droppedSpecks, plate };
  const out = document.createElement('canvas');
  out.width = maxX - minX + 1; out.height = maxY - minY + 1;
  out.getContext('2d')!.drawImage(c, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  return { canvas: out, whiteShare, droppedSpecks, plate };
}

async function ensureFonts(): Promise<void> {
  try {
    if (!document.querySelector('link[data-thumb-fonts]')) {
      const l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?family=Anton&display=swap';
      l.setAttribute('data-thumb-fonts', '1');
      document.head.appendChild(l);
    }
    await Promise.race([
      Promise.all([document.fonts.load('400 120px Anton'), document.fonts.load('800 40px "Plus Jakarta Sans"')]),
      new Promise(r => setTimeout(r, 4000)),
    ]);
  } catch (_) { /* falls back to Arial Black / Impact */ }
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, family: string, weight: string, maxW: number, maxPx: number, minPx: number): number {
  for (let px = maxPx; px >= minPx; px -= 2) {
    ctx.font = `${weight} ${px}px ${family}`;
    if (ctx.measureText(text).width <= maxW) return px;
  }
  return minPx;
}

function rgba(hex: string, a: number) {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// ── Main ─────────────────────────────────────────────────────────────────────
export async function generateProThumbnail(input: ProThumbnailInput): Promise<ProThumbnailResult> {
  await ensureFonts();
  const channelKey = (input.channelName || '').trim().toLowerCase();
  const seed = channelKey || 'default';
  const palette = PALETTES.find(p => p.name === CHANNEL_PALETTE[channelKey]) || PALETTES[hashStr(seed) % PALETTES.length];
  const mirrored = channelKey in CHANNEL_MIRRORED ? CHANNEL_MIRRORED[channelKey] : hashStr(seed) % 2 === 1;
  const lines = input.lines || buildThumbnailLines(input.productTitle, input.specs, input.bullets, seed);

  // 1. Load candidates and choose the cleanest product photo
  const srcs = Array.from(new Set(input.imageSrcs.filter(Boolean))).slice(0, 7);
  const loaded = await Promise.all(srcs.map(async (src, i) => {
    try { const img = await loadSubjectImage(src); return analyzeImage(img, src, i); } catch { return null; }
  }));
  const candidates = loaded.filter(Boolean) as ImageScore[];
  if (candidates.length === 0) throw new Error('No product image could be loaded for the thumbnail');
  candidates.sort((a, b) => b.score - a.score);
  // Amazon's main image must be product-only on white, so it wins whenever it really is.
  const main = candidates.find(c => c.src === srcs[0]);
  const best = main && main.whiteBorder > 0.82 && main.img.naturalWidth >= 400 ? main : candidates[0];
  const canCutBg = best.whiteBorder > 0.82;
  const cut = canCutBg ? cutoutWhiteBackground(best.img) : null;
  // Mostly white/silver products are fragile to cut out: present them on a soft studio plate
  // (the original white-background photo) instead of risking holes.
  const studioPlate = Boolean(cut && cut.whiteShare > 0.45);
  const canCut = Boolean(cut) && !studioPlate;
  const subject: CanvasImageSource & { width: number; height: number } = canCut ? cut!.canvas : studioPlate ? cut!.plate : best.img as any;
  const sW = (subject as any).naturalWidth || subject.width, sH = (subject as any).naturalHeight || subject.height;

  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // 2. Background: deep gradient, spotlight behind the product, light streaks, vignette
  const prodCx = mirrored ? W * 0.31 : W * 0.69;
  const bgG = ctx.createLinearGradient(0, 0, W, H);
  bgG.addColorStop(0, mirrored ? palette.bg1 : palette.bg0);
  bgG.addColorStop(1, mirrored ? palette.bg0 : palette.bg1);
  ctx.fillStyle = bgG; ctx.fillRect(0, 0, W, H);
  const spot = ctx.createRadialGradient(prodCx, H * 0.48, 20, prodCx, H * 0.48, H * 0.75);
  spot.addColorStop(0, rgba(palette.glow, 0.85));
  spot.addColorStop(0.35, rgba(palette.glow, 0.35));
  spot.addColorStop(1, rgba(palette.glow, 0));
  ctx.fillStyle = spot; ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.globalAlpha = 0.07;
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 5; i++) {
    const x0 = (mirrored ? W * 0.05 : W * 0.45) + i * 120;
    ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x0 + 60, 0); ctx.lineTo(x0 - 160, H); ctx.lineTo(x0 - 220, H); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  const vig = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.75);
  vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = vig; ctx.fillRect(0, 0, W, H);

  // 2b. Buying guides: the runner-up products as smaller tilted cards behind the hero.
  const extras = (input.extraImageSrcs || []).filter(Boolean).slice(0, 2);
  for (let i = 0; i < extras.length; i++) {
    try {
      const im = await loadSubjectImage(extras[i]);
      const cw = W * 0.2, chh = cw * (im.naturalHeight / im.naturalWidth || 1);
      const ch2 = Math.min(chh, H * 0.42);
      const cw2 = ch2 * (im.naturalWidth / im.naturalHeight || 1);
      const side = i === 0 ? -1 : 1;
      const cx = prodCx + side * W * 0.19, cy = H * (i === 0 ? 0.36 : 0.66);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(side * 7 * Math.PI / 180);
      ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.roundRect(-cw2 / 2 - 8, -ch2 / 2 - 8, cw2 + 16, ch2 + 16, 16); ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.drawImage(im, -cw2 / 2, -ch2 / 2, cw2, ch2);
      ctx.restore();
    } catch { /* a missing runner-up photo is fine */ }
  }

  // 3. Product hero
  const boxW = W * (extras.length ? 0.42 : 0.54), boxH = H * (canCut ? 0.84 : 0.72);
  const k = Math.min(boxW / sW, boxH / sH);
  const dw = sW * k, dh = sH * k;
  const dx = prodCx - dw / 2, dy = H * 0.5 - dh / 2 + (canCut ? 10 : 0);
  // floor shadow
  ctx.save();
  const fl = ctx.createRadialGradient(prodCx, dy + dh, 5, prodCx, dy + dh, dw * 0.55);
  fl.addColorStop(0, 'rgba(0,0,0,0.55)'); fl.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fl;
  ctx.beginPath(); ctx.ellipse(prodCx, dy + dh - 4, dw * 0.55, 34, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (canCut) {
    ctx.save();
    ctx.shadowColor = rgba(palette.glow, 0.9); ctx.shadowBlur = 60;
    ctx.drawImage(subject, dx, dy, dw, dh);
    ctx.restore();
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 18;
    ctx.drawImage(subject, dx, dy, dw, dh);
    ctx.restore();
  } else {
    // Lifestyle photo: framed card with a slight tilt
    ctx.save();
    ctx.translate(prodCx, H * 0.5);
    ctx.rotate((mirrored ? 3 : -3) * Math.PI / 180);
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 50; ctx.shadowOffsetY = 20;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.roundRect(-dw / 2 - 12, -dh / 2 - 12, dw + 24, dh + 24, 26); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.save();
    ctx.beginPath(); ctx.roundRect(-dw / 2, -dh / 2, dw, dh, 18); ctx.clip();
    ctx.drawImage(subject, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
    ctx.restore();
  }

  // 4. Typography block
  const textX = mirrored ? W * 0.58 : W * 0.055;
  const textW = W * 0.39;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // brand chip (top of the text column)
  const brand = brandOf(input.productTitle);
  let y = H * 0.2;
  if (brand) {
    ctx.font = `800 30px ${FONT_UI}`;
    ctx.letterSpacing = '3px';
    const bw = ctx.measureText(brand).width + 40;
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.roundRect(textX, y - 38, bw, 52, 26); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(brand, textX + 20, y - 2);
    ctx.letterSpacing = '0px';
    y += 30;
  }

  // line 1: the big number / name
  const l1 = /\d/.test(lines[0]) ? lines[0] : lines[0].toUpperCase();
  const px1 = fitFont(ctx, l1, FONT_HEAD, '400', textW, 230, 72);
  ctx.font = `400 ${px1}px ${FONT_HEAD}`;
  y += px1 * 0.98;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = Math.max(10, px1 * 0.07);
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 10;
  ctx.strokeText(l1, textX, y);
  ctx.restore();
  const tg = ctx.createLinearGradient(0, y - px1, 0, y);
  tg.addColorStop(0, '#FFFFFF'); tg.addColorStop(1, '#E2E8F0');
  ctx.fillStyle = tg;
  ctx.fillText(l1, textX, y);

  // line 2: hook in an accent banner
  const l2 = lines[1].toUpperCase();
  const px2 = fitFont(ctx, l2, FONT_HEAD, '400', textW - 44, 96, 60);
  ctx.font = `400 ${px2}px ${FONT_HEAD}`;
  const l2w = ctx.measureText(l2).width;
  const by = y + 28;
  const bh = px2 * 1.22;
  ctx.save();
  ctx.translate(textX, by);
  ctx.rotate(-2 * Math.PI / 180);
  ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 8;
  ctx.fillStyle = palette.accent;
  ctx.beginPath(); ctx.roundRect(0, 0, l2w + 44, bh, 14); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = palette.accentText;
  ctx.fillText(l2, 22, bh * 0.82);
  ctx.restore();

  // channel mark: bottom-left (bottom-right is covered by YouTube's duration badge)
  if (input.channelName) {
    const name = input.channelName.toUpperCase();
    ctx.font = `800 24px ${FONT_UI}`;
    ctx.letterSpacing = '2px';
    const cx = mirrored ? W * 0.58 : W * 0.055;
    ctx.fillStyle = palette.glow;
    ctx.fillRect(cx, H - 62, 6, 30);
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.fillText(name, cx + 18, H - 38);
    ctx.letterSpacing = '0px';
  }

  // 5. Export (< 2 MB, YouTube's limit)
  let q = 0.92;
  let blob: Blob | null = null;
  for (let i = 0; i < 4; i++) {
    blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', q));
    if (blob && blob.size < 1_900_000) break;
    q -= 0.08;
  }
  if (!blob) throw new Error('Thumbnail export failed');
  return {
    blob,
    dataUrl: canvas.toDataURL('image/jpeg', 0.85),
    meta: { imageUsed: best.src, cutout: canCut, studioPlate, whiteShare: cut ? Math.round(cut.whiteShare * 100) / 100 : undefined, droppedSpecks: cut?.droppedSpecks, lines: [l1, l2], palette: palette.name, mirrored, mobileTextPx: Math.round(px1 * 168 / W) },
  };
}
