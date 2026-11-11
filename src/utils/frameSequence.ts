/**
 * Frame Sequence Engine — smooth, exact-timing video sources for the WebCodecs renderer.
 *
 * Why this exists:
 *   The old renderer sampled intro/outro/B-roll by playing a hidden <video> at 4x speed
 *   and grabbing whatever frame the compositor showed. That produced unevenly spaced
 *   frames (clips played too fast, then froze on the last frame while audio kept going)
 *   and held hundreds of full-HD ImageBitmaps in memory.
 *
 *   Now ffmpeg (server side) converts each clip to an exact constant-frame-rate JPEG
 *   sequence at the render resolution. The renderer decodes only the frames it needs,
 *   with look-ahead prefetch and a small LRU cache — exact timing, low memory, and it
 *   keeps working when the browser tab is in the background.
 */

export type MediaInput = File | Blob | string | null | undefined;
export type FrameFit = 'cover' | 'contain-blur' | 'contain';

/** Resolve File / Blob / URL into a Blob. Returns null for missing assets (e.g. 404 channel intro). */
export const resolveMediaBlob = async (src: MediaInput): Promise<Blob | null> => {
  if (!src) return null;
  if (src instanceof Blob) return src.size > 0 ? src : null;
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size === 0) return null;
    const type = (blob.type || '').toLowerCase();
    if (type.includes('json') || type.includes('html')) return null; // error payloads, not media
    return blob;
  } catch {
    return null;
  }
};

/** Resolve after `ms` with `fallback` if the promise hasn't settled (never rejects). */
export const withTimeout = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
  new Promise<T>((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(fallback); });
  });

/**
 * Media duration in seconds that works while the tab is in the background.
 * (Chrome defers <video>/<audio> metadata loading in hidden tabs, which used to hang batches.)
 * Uses server-side ffmpeg; returns 0 if unknown. Never hangs: hard timeout.
 */
export const getMediaDurationSafe = async (src: MediaInput, timeoutMs = 20000): Promise<number> => {
  if (!src) return 0;
  const probe = async (): Promise<number> => {
    if (typeof src === 'string') {
      const r = await fetch(`/api/media/duration?source=${encodeURIComponent(src)}`);
      const d = await r.json();
      return Number(d.duration) || 0;
    }
    const r = await fetch('/api/media/duration', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: src });
    const d = await r.json();
    return Number(d.duration) || 0;
  };
  return withTimeout(probe(), timeoutMs, 0);
};

/**
 * Make a live MediaRecorder recording seekable (adds duration + index via server ffmpeg remux).
 * Returns the original blob unchanged if anything fails, so it can never break an export.
 */
export const finalizeRecordedVideo = async (blob: Blob | null): Promise<Blob | null> => {
  if (!blob || blob.size === 0) return blob;
  try {
    const type = blob.type || 'video/webm';
    const res = await fetch(`/api/video/remux?type=${encodeURIComponent(type)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: blob,
    });
    if (!res.ok) return blob;
    const fixed = await res.blob();
    if (fixed.size < blob.size * 0.5) return blob;
    return new Blob([fixed], { type: type.split(';')[0] });
  } catch {
    return blob;
  }
};

/** Decode audio from any media blob, resampled to the exact sample rate the encoder uses. */
export const decodeAudioAtRate = async (blob: Blob | null, sampleRate: number): Promise<AudioBuffer | null> => {
  if (!blob) return null;
  try {
    const data = await blob.arrayBuffer();
    // decodeAudioData on an OfflineAudioContext resamples to that context's rate.
    // (The old code decoded at the device rate — usually 48 kHz — and then wrote the
    // samples into a 44.1 kHz track, which made the voice ~9% slower and deeper.)
    const ctx = new OfflineAudioContext(2, 1, sampleRate);
    return await ctx.decodeAudioData(data);
  } catch {
    return null;
  }
};

const yieldToEventLoop = (() => {
  // MessageChannel callbacks are not throttled in background tabs (setTimeout is clamped to 1s+).
  let channel: MessageChannel | null = null;
  const queue: Array<() => void> = [];
  return () => new Promise<void>((resolve) => {
    if (typeof MessageChannel === 'undefined') { setTimeout(resolve, 0); return; }
    if (!channel) {
      channel = new MessageChannel();
      channel.port1.onmessage = () => { const fn = queue.shift(); if (fn) fn(); };
    }
    queue.push(resolve);
    channel.port2.postMessage(0);
  });
})();
export { yieldToEventLoop };

/**
 * A lazily decoded, randomly addressable sequence of frames.
 * `ensure()` must be awaited before `get()` for the frames you are about to draw.
 */
export class FrameSequence {
  readonly fps: number;
  readonly frameCount: number;
  private urls: string[] | null;
  private bitmaps: (ImageBitmap | null)[] | null; // in-memory mode (client fallback)
  private cache = new Map<number, ImageBitmap>();
  private pending = new Map<number, Promise<void>>();
  private readonly maxCache: number;
  private readonly prefetchAhead: number;
  private closed = false;

  constructor(opts: { fps: number; urls?: string[]; bitmaps?: ImageBitmap[]; maxCache?: number; prefetchAhead?: number }) {
    this.fps = opts.fps;
    this.urls = opts.urls || null;
    this.bitmaps = opts.bitmaps || null;
    this.frameCount = this.urls ? this.urls.length : (this.bitmaps ? this.bitmaps.length : 0);
    this.maxCache = opts.maxCache ?? 36;
    this.prefetchAhead = opts.prefetchAhead ?? 10;
  }

  get duration(): number {
    return this.frameCount / this.fps;
  }

  private clampIndex(i: number) {
    return Math.max(0, Math.min(this.frameCount - 1, i | 0));
  }

  private load(i: number): Promise<void> {
    if (this.closed || this.cache.has(i) || !this.urls) return Promise.resolve();
    const existing = this.pending.get(i);
    if (existing) return existing;
    const url = this.urls[i];
    const p = (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const bmp = await createImageBitmap(await res.blob());
          if (this.closed) { bmp.close(); return; }
          this.cache.set(i, bmp);
          return;
        } catch (e) {
          if (attempt === 2) console.warn('[FrameSequence] frame load failed', url, e);
        }
      }
    })().finally(() => this.pending.delete(i));
    this.pending.set(i, p);
    return p;
  }

  private evict(keep: Set<number>) {
    if (this.cache.size <= this.maxCache) return;
    // Evict frames furthest behind the current play position first.
    const min = Math.min(...keep);
    const keys = [...this.cache.keys()].sort((a, b) => {
      const da = a < min ? (min - a) + 1e6 : a - min;
      const db = b < min ? (min - b) + 1e6 : b - min;
      return db - da;
    });
    for (const k of keys) {
      if (this.cache.size <= this.maxCache) break;
      if (keep.has(k)) continue;
      const bmp = this.cache.get(k);
      this.cache.delete(k);
      try { bmp?.close(); } catch {}
    }
  }

  /** Load the given frame indices (and prefetch frames after them). */
  async ensure(indices: number[]): Promise<void> {
    if (this.closed || this.frameCount === 0 || !this.urls) return;
    const keep = new Set(indices.map(i => this.clampIndex(i)));
    const required = [...keep].map(i => this.load(i));
    // Fire-and-forget prefetch for upcoming frames (wraps for looping clips).
    for (const i of keep) {
      for (let k = 1; k <= this.prefetchAhead; k++) {
        const j = (i + k) % this.frameCount;
        if (!this.cache.has(j) && !this.pending.has(j) && this.cache.size + this.pending.size < this.maxCache) {
          this.load(j);
        }
      }
    }
    await Promise.all(required);
    this.evict(keep);
  }

  get(i: number): ImageBitmap | null {
    if (this.frameCount === 0) return null;
    const idx = this.clampIndex(i);
    if (this.bitmaps) return this.bitmaps[idx] || null;
    const hit = this.cache.get(idx);
    if (hit) return hit;
    // Graceful degradation: nearest earlier decoded frame (never a black flash).
    for (let d = 1; d < 8; d++) {
      const prev = this.cache.get(idx - d);
      if (prev) return prev;
    }
    return null;
  }

  close() {
    this.closed = true;
    this.cache.forEach(b => { try { b.close(); } catch {} });
    this.cache.clear();
    if (this.bitmaps) {
      const seen = new Set<ImageBitmap>();
      this.bitmaps.forEach(b => { if (b && !seen.has(b)) { seen.add(b); try { b.close(); } catch {} } });
      this.bitmaps = null;
    }
  }
}

/**
 * Client-side fallback: capture frames with requestVideoFrameCallback at 1x speed,
 * record their real media timestamps, then resample to an exact CFR timeline.
 * Used only if the server ffmpeg path fails.
 */
export const captureFramesInBrowser = async (
  blob: Blob,
  width: number,
  height: number,
  fps: number,
  maxDurationSec: number,
  fit: FrameFit
): Promise<FrameSequence | null> => {
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  Object.assign(video.style, { position: 'fixed', top: '0', left: '0', width: '16px', height: '16px', opacity: '0.02', pointerEvents: 'none', zIndex: '-9999' });
  document.body.appendChild(video);

  const captured: { t: number; bmp: ImageBitmap }[] = [];
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('video load error'));
      video.src = url;
    });
    const duration = Math.min(video.duration || maxDurationSec, maxDurationSec);
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return null;

    // Crop rect for 'cover'; for 'contain*' we draw the whole frame letterboxed later.
    const coverScale = Math.max(width / vw, height / vh);
    const sw = fit === 'cover' ? width / coverScale : vw;
    const sh = fit === 'cover' ? height / coverScale : vh;
    const sx = (vw - sw) / 2, sy = (vh - sh) / 2;
    const containScale = Math.min(width / vw, height / vh);
    const rw = fit === 'cover' ? width : Math.round(vw * containScale);
    const rh = fit === 'cover' ? height : Math.round(vh * containScale);

    const pendingCaptures: Promise<void>[] = [];
    await new Promise<void>((resolve) => {
      const hardStop = setTimeout(resolve, (duration + 6) * 1000);
      const finish = () => { clearTimeout(hardStop); resolve(); };
      if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) { finish(); return; }
      const onFrame = (_now: number, meta: VideoFrameCallbackMetadata) => {
        const t = meta.mediaTime;
        // createImageBitmap(video) snapshots synchronously at call time.
        pendingCaptures.push(
          createImageBitmap(video, sx, sy, sw, sh, { resizeWidth: rw, resizeHeight: rh, resizeQuality: 'high' })
            .then(bmp => { captured.push({ t, bmp }); })
            .catch(() => {})
        );
        if (t >= duration || video.ended) finish();
        else video.requestVideoFrameCallback(onFrame);
      };
      video.onended = finish;
      video.requestVideoFrameCallback(onFrame);
      video.play().catch(finish);
    });
    await Promise.all(pendingCaptures);
    if (captured.length === 0) return null;
    captured.sort((a, b) => a.t - b.t);

    // Compose contain-mode frames onto full canvas (black or blurred bars).
    let frames = captured.map(c => c.bmp);
    if (fit !== 'cover') {
      const c = document.createElement('canvas');
      c.width = width; c.height = height;
      const cx = c.getContext('2d', { alpha: false })!;
      const composed: ImageBitmap[] = [];
      for (const bmp of frames) {
        cx.fillStyle = '#000';
        cx.fillRect(0, 0, width, height);
        if (fit === 'contain-blur') {
          cx.filter = 'blur(28px) brightness(0.6)';
          const s = Math.max(width / bmp.width, height / bmp.height);
          cx.drawImage(bmp, (width - bmp.width * s) / 2, (height - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
          cx.filter = 'none';
        }
        cx.drawImage(bmp, (width - bmp.width) / 2, (height - bmp.height) / 2);
        composed.push(await createImageBitmap(c));
        bmp.close();
      }
      frames = composed;
    }

    // Resample to exact CFR: output frame k shows the latest source frame with t <= k/fps.
    const total = Math.max(1, Math.round(duration * fps));
    const cfr: ImageBitmap[] = [];
    let j = 0;
    for (let k = 0; k < total; k++) {
      const t = k / fps + 1e-4;
      while (j + 1 < captured.length && captured[j + 1].t <= t) j++;
      cfr.push(frames[j]);
    }
    return new FrameSequence({ fps, bitmaps: cfr });
  } catch (e) {
    console.warn('[FrameSequence] browser capture failed', e);
    captured.forEach(c => { try { c.bmp.close(); } catch {} });
    return null;
  } finally {
    try { video.pause(); video.removeAttribute('src'); video.load(); video.remove(); } catch {}
    URL.revokeObjectURL(url);
  }
};

/**
 * Prepare a smooth frame sequence for a video source.
 * Server ffmpeg path first (exact CFR), browser capture as fallback.
 */
export const prepareFrameSequence = async (
  source: MediaInput,
  opts: { width: number; height: number; fps: number; maxDuration: number; fit: FrameFit; quality?: number; maxCache?: number },
  preResolvedBlob?: Blob | null
): Promise<FrameSequence | null> => {
  if (!source) return null;
  const body = {
    width: opts.width,
    height: opts.height,
    fps: opts.fps,
    maxDuration: Math.max(0.5, opts.maxDuration),
    fit: opts.fit,
    quality: opts.quality ?? 3,
  };

  try {
    let res: Response;
    if (typeof source === 'string') {
      res = await fetch('/api/video/extract-frames', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, source }),
      });
    } else {
      const qs = new URLSearchParams(Object.entries(body).map(([k, v]) => [k, String(v)]));
      res = await fetch(`/api/video/extract-frames-upload?${qs.toString()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: source,
      });
    }
    if (res.ok) {
      const data = await res.json();
      if (data?.success && Array.isArray(data.frameUrls) && data.frameUrls.length > 0) {
        return new FrameSequence({ fps: opts.fps, urls: data.frameUrls, maxCache: opts.maxCache });
      }
    } else {
      const detail = await res.text().catch(() => '');
      // For web/channel URLs the server (ffmpeg) is the most capable reader we have: if it got a
      // definite answer (404, bad file), a browser retry through the proxy only repeats the failure.
      if (typeof source === 'string') {
        console.warn(`[FrameSequence] source unavailable (${res.status}), skipping:`, source.slice(0, 160));
        return null;
      }
      console.warn('[FrameSequence] server extraction failed:', res.status, detail.slice(0, 300));
    }
  } catch (e) {
    console.warn('[FrameSequence] server extraction error, using browser fallback', e);
  }

  const blob = preResolvedBlob !== undefined ? preResolvedBlob : await resolveMediaBlob(source);
  if (!blob) return null;
  return captureFramesInBrowser(blob, opts.width, opts.height, opts.fps, opts.maxDuration, opts.fit);
};
