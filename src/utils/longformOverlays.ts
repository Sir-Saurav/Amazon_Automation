/**
 * Long-form (16:9) retention overlays for the WebCodecs renderer:
 * - script timeline (sentences + words timed against the real voice track),
 * - word-highlighted burned-in captions (lower third, max 2 lines),
 * - section title cards, a sectioned progress bar and an optional Top-5 rank badge,
 * - a shot plan that changes scene every ~2.25 s and uses split screens instead of repeats.
 *
 * Pure canvas helpers; no dependency on videoUtils (avoids an import cycle).
 */

export interface LongformSection { section: string; text: string }
export interface LongformTimedText { text: string; start: number; end: number }
export interface LongformSegment {
  /** Seconds from the start of the voice track. */
  start: number;
  end: number;
  /** 1..5 for a Top-5 guide; shows a "#n" badge while the segment plays. */
  rank?: number;
  /** Optional product/segment title shown with the badge and as a title card at segment start. */
  title?: string;
  /**
   * Indices into the renderer's `images` array (`to` exclusive). While this segment plays, the shot
   * planner only uses these images (Top-5 guides: one product's photos per segment).
   */
  imageRange?: { from: number; to: number };
}

export interface LongformRenderOptions {
  /** Script split into sections (e.g. from leanScript: Hook / Who It's For / ...). Preferred input. */
  sections?: LongformSection[];
  /** Raw script; "[[Section]]" markers are honoured. Used when `sections` is absent. */
  script?: string;
  /** Exact sentence timing (seconds from voice start), if the TTS step provides it. */
  sentenceTimings?: LongformTimedText[];
  /** Exact word timing (seconds from voice start), if the TTS step provides it. */
  wordTimings?: { word: string; start: number; end: number }[];
  /** Optional Top-5 style segments for rank badges. */
  segments?: LongformSegment[];
  /** Burn captions in (default true when a script is given). */
  captions?: boolean;
  /** Search name shown as the animated hook title, e.g. "ASUS Vivobook Go 15". */
  productName?: string;
  /** Line under the hook title, e.g. "Laptop review". */
  productSub?: string;
}

export interface TimedWord { text: string; start: number; end: number }
export interface TimedSentence {
  text: string;
  start: number;
  end: number;
  sectionIndex: number;
  words: TimedWord[];
}
export interface TimelineSection { name: string; label: string | null; start: number; end: number }
export interface LongformTimeline {
  duration: number;
  sentences: TimedSentence[];
  sections: TimelineSection[];
  segments: LongformSegment[];
  captions: boolean;
}

// ── Script parsing ──────────────────────────────────────────────────────────

export function parseScriptSections(script: string): LongformSection[] {
  const text = String(script || '').replace(/\r/g, '');
  const re = /^\s*\[\[\s*([^\]\n]{2,40}?)\s*\]\]\s*$/gm;
  const marks: { name: string; start: number; end: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) marks.push({ name: m[1].trim(), start: m.index, end: m.index + m[0].length });
  if (marks.length === 0) return text.trim() ? [{ section: 'Review', text: text.trim() }] : [];
  const out: LongformSection[] = [];
  const pre = text.slice(0, marks[0].start).trim();
  if (pre) out.push({ section: 'Intro', text: pre });
  marks.forEach((mk, i) => {
    const body = text.slice(mk.end, i + 1 < marks.length ? marks[i + 1].start : text.length).trim();
    if (body) out.push({ section: mk.name, text: body });
  });
  return out;
}

export function splitSentences(text: string): string[] {
  return String(text || '')
    .replace(/\[\[[^\]]*\]\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+(?=["'“(]?[A-Z0-9])/)
    .map(s => s.trim())
    .filter(s => /[A-Za-z0-9]/.test(s));
}

/** Viewer-facing title for a script section; null = no title card (the Hook opens the video). */
export function sectionDisplayLabel(name: string): string | null {
  const n = name.toLowerCase();
  if (/hook|intro|opening/.test(n)) return null;
  if (/who.*for|for you|persona/.test(n)) return "Who it's for";
  if (/feature|spec|what you get/.test(n)) return 'Key features';
  if (/drawback|limit|downside|con\b|cons\b|honest/.test(n)) return 'Honest drawbacks';
  if (/verdict|wrap|should you/.test(n)) return 'The verdict';
  if (/closing|cta|outro|call to action/.test(n)) return 'Price & link';
  if (/review/.test(n)) return null;
  return name.replace(/\b\w/g, c => c.toUpperCase());
}

// ── Voice pause detection (for snapping sentence boundaries) ─────────────────

interface Pause { start: number; end: number }

export function detectSpeechPauses(samples: Float32Array, sampleRate: number, minPause = 0.17): Pause[] {
  const block = Math.max(1, Math.round(sampleRate * 0.01));
  const nBlocks = Math.floor(samples.length / block);
  if (nBlocks < 10) return [];
  const rms = new Float32Array(nBlocks);
  for (let b = 0; b < nBlocks; b++) {
    let sum = 0;
    const s0 = b * block;
    for (let i = s0; i < s0 + block; i++) sum += samples[i] * samples[i];
    rms[b] = Math.sqrt(sum / block);
  }
  const sorted = Array.from(rms).sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.95)] || 0;
  const thr = Math.max(0.004, p95 * 0.07);
  const minBlocks = Math.round(minPause / 0.01);
  const pauses: Pause[] = [];
  let runStart = -1;
  for (let b = 0; b <= nBlocks; b++) {
    const quiet = b < nBlocks && rms[b] < thr;
    if (quiet && runStart < 0) runStart = b;
    else if (!quiet && runStart >= 0) {
      if (b - runStart >= minBlocks && runStart > 0 && b < nBlocks) pauses.push({ start: runStart * 0.01, end: b * 0.01 });
      runStart = -1;
    }
  }
  return pauses;
}

// ── Timeline ─────────────────────────────────────────────────────────────────

const wordWeight = (w: string) => w.replace(/[^A-Za-z0-9]/g, '').length + 2.2;

function timeWords(text: string, start: number, end: number): TimedWord[] {
  const words = text.split(/\s+/).filter(Boolean);
  const total = words.reduce((s, w) => s + wordWeight(w), 0) || 1;
  const span = Math.max(0.01, end - start);
  let acc = 0;
  return words.map(w => {
    const ws = start + (acc / total) * span;
    acc += wordWeight(w);
    return { text: w, start: ws, end: start + (acc / total) * span };
  });
}

/**
 * Build the caption/section timeline. Exact timings win; otherwise sentences are spread across
 * the voice by word count and each boundary is snapped to the nearest real pause in the audio
 * (re-proportioning the rest after every snap so errors never accumulate).
 */
export function buildLongformTimeline(
  opts: LongformRenderOptions | undefined,
  duration: number,
  voice?: { samples: Float32Array; sampleRate: number } | null,
): LongformTimeline | null {
  if (!opts) return null;
  const sections = (opts.sections && opts.sections.length ? opts.sections : parseScriptSections(opts.script || ''))
    .map(s => ({ section: String(s.section || ''), text: String(s.text || '') }))
    .filter(s => s.text.trim());
  const segments = (opts.segments || []).filter(s => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start);

  const flat: { text: string; sectionIndex: number }[] = [];
  sections.forEach((s, si) => splitSentences(s.text).forEach(text => flat.push({ text, sectionIndex: si })));

  let sentences: TimedSentence[] = [];
  if (flat.length > 0 && duration > 0) {
    if (opts.sentenceTimings && opts.sentenceTimings.length === flat.length) {
      sentences = flat.map((f, i) => {
        const t = opts.sentenceTimings![i];
        return { ...f, start: t.start, end: t.end, words: timeWords(f.text, t.start, t.end) };
      });
    } else if (opts.wordTimings && opts.wordTimings.length > 0) {
      const wt = opts.wordTimings;
      const counts = flat.map(f => f.text.split(/\s+/).filter(Boolean).length);
      const totalWords = counts.reduce((a, b) => a + b, 0) || 1;
      let cum = 0;
      sentences = flat.map((f, i) => {
        const i0 = Math.min(wt.length - 1, Math.floor((cum / totalWords) * wt.length));
        cum += counts[i];
        const i1 = Math.min(wt.length - 1, Math.max(i0, Math.ceil((cum / totalWords) * wt.length) - 1));
        const start = wt[i0].start, end = Math.max(wt[i1].end, start + 0.2);
        return { ...f, start, end, words: timeWords(f.text, start, end) };
      });
    } else {
      const weights = flat.map(f => f.text.split(/\s+/).reduce((s, w) => s + wordWeight(w), 0));
      const cumW: number[] = [0];
      weights.forEach(w => cumW.push(cumW[cumW.length - 1] + w));
      const totalW = cumW[cumW.length - 1] || 1;
      const pauses = voice ? detectSpeechPauses(voice.samples, voice.sampleRate) : [];
      const bounds: { end: number; nextStart: number }[] = [];
      let anchorT = 0, anchorW = 0;
      const avgDur = duration / flat.length;
      for (let k = 1; k < flat.length; k++) {
        const est = anchorT + ((cumW[k] - anchorW) / Math.max(1e-6, totalW - anchorW)) * (duration - anchorT);
        const window = Math.max(0.9, avgDur * 0.45);
        const prevEnd = bounds.length ? bounds[bounds.length - 1].nextStart : 0;
        let best: Pause | null = null, bestScore = Infinity;
        for (const p of pauses) {
          if (p.start <= prevEnd + 0.4) continue;
          const mid = (p.start + p.end) / 2;
          const dist = Math.abs(mid - est);
          if (dist > window) { if (mid > est + window) break; continue; }
          const score = dist - 1.4 * Math.min(p.end - p.start, 0.6);
          if (score < bestScore) { bestScore = score; best = p; }
        }
        if (best) {
          bounds.push({ end: best.start + 0.04, nextStart: best.end - 0.04 });
          anchorT = (best.start + best.end) / 2;
          anchorW = cumW[k];
        } else {
          bounds.push({ end: est, nextStart: est });
        }
      }
      sentences = flat.map((f, i) => {
        const start = i === 0 ? 0 : bounds[i - 1].nextStart;
        const end = i === flat.length - 1 ? duration : bounds[i].end;
        return { ...f, start, end: Math.max(end, start + 0.15), words: timeWords(f.text, start, Math.max(end, start + 0.15)) };
      });
    }
  }

  const timelineSections: TimelineSection[] = [];
  sections.forEach((s, si) => {
    const own = sentences.filter(x => x.sectionIndex === si);
    if (own.length === 0) return;
    timelineSections.push({ name: s.section, label: sectionDisplayLabel(s.section), start: own[0].start, end: own[own.length - 1].end });
  });

  if (sentences.length === 0 && segments.length === 0) return null;
  return { duration, sentences, sections: timelineSections, segments, captions: opts.captions !== false && sentences.length > 0 };
}

export function sentenceAt(tl: LongformTimeline, t: number): number {
  const s = tl.sentences;
  for (let i = 0; i < s.length; i++) {
    if (t < s[i].end || i === s.length - 1) return t >= s[i].start - 0.05 || i === 0 ? i : i - 1;
  }
  return -1;
}

// ── Shot planning (≈2.25 s cadence, split screens instead of repeats) ───────

export interface Shot { a: number; b?: number }

/** Deterministic shot list: no image twice in a row; split-screen pairs add variety for small image sets. */
export function planShots(n: number, count: number): Shot[] {
  if (n <= 0 || count <= 0) return [];
  if (n === 1) return Array.from({ length: count }, () => ({ a: 0 }));
  let seed = 1337 + n * 97;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const singles: number[] = [];
  let pass = 0;
  while (singles.length < count + 2) {
    const order = Array.from({ length: n }, (_, i) => i);
    if (pass > 0) {
      for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      if (order[0] === singles[singles.length - 1]) [order[0], order[1]] = [order[1], order[0]];
    }
    singles.push(...order);
    pass++;
  }
  const splitEvery = n <= 4 ? 4 : 6;
  const shots: Shot[] = [];
  for (let k = 0; k < count; k++) {
    const c = singles[k];
    const prevImgs = k > 0 ? [shots[k - 1].a, shots[k - 1].b] : [];
    const next = singles[k + 1];
    const repeat = prevImgs.includes(c);
    if (repeat || (k % splitEvery === splitEvery - 1)) {
      const avoid = new Set<number | undefined>([c, ...prevImgs, next]);
      let b = -1;
      for (let d = 1; d < n; d++) { const cand = (c + d) % n; if (!avoid.has(cand)) { b = cand; break; } }
      if (b < 0) b = (c + 1) % n;
      let a = c;
      if (repeat) { // pick a first image that is not on screen right now
        for (let d = 1; d < n; d++) { const cand = (c + d) % n; if (!prevImgs.includes(cand) && cand !== b) { a = cand; break; } }
      }
      shots.push(a === b ? { a } : { a, b });
    } else {
      shots.push({ a: c });
    }
  }
  return shots;
}

// ── Drawing helpers ───────────────────────────────────────────────────────────

const FONT = 'Inter, "Segoe UI", system-ui, sans-serif';
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

/** Caption pages (≤2 lines each) per sentence; cached per canvas size/font. */
const pageCache = new WeakMap<LongformTimeline, { key: string; pages: { sentence: number; lines: number[][] }[][] }>();

function captionLayout(W: number, H: number) {
  const portrait = H > W;
  const s = portrait ? W / 1080 : H / 1080;
  const fontSize = Math.round((portrait ? 58 : 48) * s);
  // Landscape: narrow enough that the QR card fits beside the captions in the bottom-left corner.
  const maxWidth = portrait ? W * 0.84 : Math.min(W * 0.52, 1000 * s);
  const lineH = Math.round(fontSize * 1.28);
  const padX = 30 * s, padY = 18 * s;
  const bottom = portrait ? H * 0.78 : H - 66 * s;
  return { portrait, s, fontSize, maxWidth, lineH, padX, padY, bottom };
}

/** Top edge of the caption box (2 lines) so other overlays can stay clear of it. */
export function captionZoneTop(W: number, H: number): number {
  const L = captionLayout(W, H);
  return L.bottom - (L.lineH * 2 + L.padY * 2);
}

const cleanCaptionWord = (w: string) => w.replace(/[“”"]/g, '').replace(/\s+/g, '');

export function drawLongformCaptions(ctx: CanvasRenderingContext2D, W: number, H: number, tl: LongformTimeline, t: number, accent: string): void {
  if (!tl.captions) return;
  const si = sentenceAt(tl, t);
  if (si < 0) return;
  const sent = tl.sentences[si];
  if (t < sent.start - 0.05 || t > sent.end + 0.6) return;
  const L = captionLayout(W, H);
  ctx.save();
  ctx.font = `800 ${L.fontSize}px ${FONT}`;
  const key = `${W}x${H}`;
  let cache = pageCache.get(tl);
  if (!cache || cache.key !== key) { cache = { key, pages: [] }; pageCache.set(tl, cache); }
  if (!cache.pages[si]) {
    const space = ctx.measureText(' ').width;
    const lines: number[][] = [];
    let cur: number[] = [], curW = 0;
    sent.words.forEach((w, wi) => {
      const ww = ctx.measureText(cleanCaptionWord(w.text)).width;
      if (cur.length && curW + space + ww > L.maxWidth) { lines.push(cur); cur = [wi]; curW = ww; }
      else { cur.push(wi); curW += (cur.length > 1 ? space : 0) + ww; }
    });
    if (cur.length) lines.push(cur);
    // Greedy pages of 2 lines, then rebalance so no page is a 1-3 word orphan: split the words
    // into P chunks of similar text length and wrap each chunk (keeps greedy if a chunk overflows).
    const greedy: { sentence: number; lines: number[][] }[] = [];
    for (let i = 0; i < lines.length; i += 2) greedy.push({ sentence: si, lines: lines.slice(i, i + 2) });
    let pages = greedy;
    const P = greedy.length;
    if (P > 1) {
      const lens = sent.words.map(w => ctx.measureText(cleanCaptionWord(w.text)).width + space);
      const total = lens.reduce((a, b) => a + b, 0);
      const chunks: number[][] = [];
      let acc = 0, chunk: number[] = [];
      sent.words.forEach((_, wi) => {
        chunk.push(wi);
        acc += lens[wi];
        if (chunks.length < P - 1 && acc >= (total * (chunks.length + 1)) / P) { chunks.push(chunk); chunk = []; }
      });
      if (chunk.length) chunks.push(chunk);
      const wrapped = chunks.map(ch => {
        const ls: number[][] = [];
        let c: number[] = [], cw = 0;
        ch.forEach(wi => {
          const ww = lens[wi] - space;
          if (c.length && cw + space + ww > L.maxWidth) { ls.push(c); c = [wi]; cw = ww; }
          else { c.push(wi); cw += (c.length > 1 ? space : 0) + ww; }
        });
        if (c.length) ls.push(c);
        return { sentence: si, lines: ls };
      });
      if (wrapped.every(p => p.lines.length <= 2 && p.lines.length > 0)) pages = wrapped;
    }
    cache.pages[si] = pages;
  }
  const pages = cache.pages[si];
  let page = pages[0];
  for (const p of pages) { if (sent.words[p.lines[0][0]].start <= t + 0.02) page = p; }

  const space = ctx.measureText(' ').width;
  const lineWidths = page.lines.map(line => line.reduce((s, wi, k) => s + ctx.measureText(cleanCaptionWord(sent.words[wi].text)).width + (k ? space : 0), 0));
  const boxW = Math.max(...lineWidths) + L.padX * 2;
  const boxH = page.lines.length * L.lineH + L.padY * 2;
  const boxX = (W - boxW) / 2;
  const boxY = L.bottom - boxH;
  const fadeIn = clamp01((t - sent.start + 0.05) / 0.12);
  const fadeOut = clamp01((sent.end + 0.6 - t) / 0.2);
  ctx.globalAlpha = Math.min(fadeIn, fadeOut);

  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 24 * L.s;
  ctx.shadowOffsetY = 6 * L.s;
  ctx.fillStyle = 'rgba(8, 11, 20, 0.78)';
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 18 * L.s);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  page.lines.forEach((line, li) => {
    let x = (W - lineWidths[li]) / 2;
    const y = boxY + L.padY + L.lineH * (li + 0.5) + 1 * L.s;
    line.forEach(wi => {
      const w = sent.words[wi];
      const txt = cleanCaptionWord(w.text);
      const ww = ctx.measureText(txt).width;
      const active = t >= w.start && t < w.end;
      const spoken = t >= w.end;
      if (active) {
        ctx.fillStyle = rgba(accent, 0.95);
        ctx.beginPath();
        ctx.roundRect(x - 8 * L.s, y - L.fontSize * 0.62, ww + 16 * L.s, L.fontSize * 1.24, 10 * L.s);
        ctx.fill();
        ctx.fillStyle = '#0B1020';
      } else {
        ctx.fillStyle = spoken ? '#FFFFFF' : 'rgba(255,255,255,0.62)';
      }
      ctx.fillText(txt, x, y);
      x += ww + space;
    });
  });
  ctx.restore();
}

/** Section title card (top-left) for ~2.6 s after each section boundary. */
export function drawSectionCard(ctx: CanvasRenderingContext2D, W: number, H: number, tl: LongformTimeline, t: number, accent: string): void {
  const SHOW = 2.6;
  const items: { label: string; start: number; eyebrow: string }[] = [];
  const titled = tl.sections.filter(s => s.label);
  titled.forEach((s, i) => items.push({ label: s.label!, start: s.start, eyebrow: `PART ${i + 1} OF ${titled.length}` }));
  tl.segments.forEach(seg => { if (seg.title) items.push({ label: seg.title, start: seg.start, eyebrow: seg.rank ? `NUMBER ${seg.rank}` : 'NEXT UP' }); });
  const item = items.filter(it => t >= it.start && t < it.start + SHOW).sort((a, b) => b.start - a.start)[0];
  if (!item) return;
  const local = t - item.start;
  const a = Math.min(easeOut(local / 0.35), clamp01((SHOW - local) / 0.35));
  if (a <= 0) return;
  const s = H > W ? W / 1080 : H / 1080;
  const x = 56 * s, y = 52 * s;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate((1 - easeOut(local / 0.35)) * -40 * s, 0);
  ctx.font = `800 ${58 * s}px ${FONT}`;
  const titleW = Math.min(ctx.measureText(item.label).width, W * 0.32);
  const w = Math.max(titleW, 260 * s) + 64 * s;
  const h = 132 * s;
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 30 * s;
  ctx.shadowOffsetY = 10 * s;
  ctx.fillStyle = 'rgba(10, 14, 26, 0.86)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 22 * s);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(x, y + 22 * s, 6 * s, h - 44 * s, 3 * s);
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = accent;
  ctx.font = `800 ${18 * s}px ${FONT}`;
  ctx.letterSpacing = `${3 * s}px`;
  ctx.fillText(item.eyebrow, x + 32 * s, y + 44 * s);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${58 * s}px ${FONT}`;
  ctx.fillText(item.label, x + 32 * s, y + 106 * s, W * 0.32);
  ctx.restore();
}

/** Thin progress bar along the bottom edge, with a notch at each section start. */
export function drawLongformProgressBar(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, duration: number, accent: string, sectionStarts: number[] = []): void {
  if (duration <= 0) return;
  const s = H > W ? W / 1080 : H / 1080;
  const barH = Math.max(4, Math.round(6 * s));
  const y = H - barH;
  const p = clamp01(t / duration);
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(0, y, W, barH);
  ctx.fillStyle = accent;
  ctx.fillRect(0, y, W * p, barH);
  ctx.fillStyle = 'rgba(0,0,0,0.7)';
  for (const st of sectionStarts) {
    if (st <= 0.5 || st >= duration - 0.5) continue;
    ctx.fillRect(Math.round((st / duration) * W) - Math.max(1, s * 1.5), y, Math.max(2, 3 * s), barH);
  }
  ctx.restore();
}

/** "#n" rank badge (top-right) while a ranked segment plays. */
export function drawRankBadge(ctx: CanvasRenderingContext2D, W: number, H: number, tl: LongformTimeline, t: number, accent: string): void {
  const seg = tl.segments.find(sg => sg.rank && t >= sg.start && t < sg.end);
  if (!seg || !seg.rank) return;
  const s = H > W ? W / 1080 : H / 1080;
  const local = t - seg.start;
  const a = Math.min(easeOut(local / 0.4), clamp01((seg.end - t) / 0.3));
  const r = 62 * s;
  const cx = W - 56 * s - r, cy = 52 * s + r;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(cx, cy);
  const pop = 0.85 + 0.15 * easeOut(local / 0.4);
  ctx.scale(pop, pop);
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 28 * s;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 4 * s;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.stroke();
  ctx.fillStyle = '#0B1020';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${58 * s}px ${FONT}`;
  ctx.fillText(`#${seg.rank}`, 0, 3 * s);
  ctx.restore();
}
