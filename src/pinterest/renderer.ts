/**
 * Frame-perfect renderer: a headless browser (Playwright bundled Chromium → installed Edge → Chrome)
 * loads a template page, pauses every CSS animation and seeks it to each frame time; each frame is
 * screenshotted and piped into ffmpeg (H.264 High, yuv420p, faststart — what Pinterest recommends).
 */
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import axios from 'axios';
import ffmpegStatic from 'ffmpeg-static';
import type { Browser } from 'playwright';
import type { RenderImage } from './templates';
import { wsMusicDir } from './store';
import { musicBed } from './musicBed';

const FFMPEG = (ffmpegStatic as unknown as string) || 'ffmpeg';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

let browserPromise: Promise<Browser> | null = null;

async function launchBrowser(): Promise<Browser> {
  const { chromium } = await import('playwright');
  const attempts: Array<Record<string, unknown>> = [{}, { channel: 'msedge' }, { channel: 'chrome' }];
  let lastErr: any;
  for (const opts of attempts) {
    try {
      const b = await chromium.launch({ ...opts, headless: true, args: ['--force-color-profile=srgb', '--hide-scrollbars', '--disable-lcd-text'] });
      console.log(`[Pinterest] Renderer browser ready (${(opts as any).channel || 'bundled chromium'} ${b.version()})`);
      return b;
    } catch (e) { lastErr = e; }
  }
  throw new Error(`No browser for rendering. Install Microsoft Edge or run "npx playwright install chromium". (${lastErr?.message?.split('\n')[0]})`);
}

export async function getBrowser(): Promise<Browser> {
  if (!browserPromise) browserPromise = launchBrowser();
  try {
    const b = await browserPromise;
    if (!b.isConnected()) throw new Error('disconnected');
    return b;
  } catch {
    browserPromise = launchBrowser();
    return browserPromise;
  }
}

// One render at a time keeps memory flat and frame timing stable.
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

/** Amazon serves any size from the same image id; ask for the 1500px master. */
export function upgradeAmazonImage(url: string): string {
  return url.replace(/\._[A-Z0-9,_]+_\.(jpg|jpeg|png|webp)(\?.*)?$/i, '._AC_SL1500_.$1');
}

function unproxy(url: string): string {
  try {
    if (url.startsWith('/api/proxy-image')) {
      const u = new URL(url, 'http://x');
      return u.searchParams.get('url') || url;
    }
  } catch { /* keep */ }
  return url;
}

/** Download, de-duplicate and classify product photos (studio white background vs lifestyle). */
export async function loadImages(urls: string[], max = 7): Promise<RenderImage[]> {
  const seen = new Set<string>();
  const datas: string[] = [];
  for (const raw of urls) {
    if (datas.length >= max) break;
    const url = upgradeAmazonImage(unproxy(raw));
    const key = url.replace(/\._[^/]+_\./, '.');
    if (seen.has(key) || !/^https?:/i.test(url)) continue;
    seen.add(key);
    try {
      const r = await axios.get(url, { responseType: 'arraybuffer', timeout: 15000, headers: { 'User-Agent': UA, Accept: 'image/avif,image/webp,image/*' } });
      const buf = Buffer.from(r.data);
      if (buf.length < 12_000) continue; // thumbnails / sprites
      const type = String(r.headers['content-type'] || 'image/jpeg').split(';')[0];
      datas.push(`data:${type};base64,${buf.toString('base64')}`);
    } catch (e: any) {
      try {
        // Upgraded size may not exist for every id — retry the original URL once.
        const orig = unproxy(raw);
        if (orig === url) throw e;
        const r = await axios.get(orig, { responseType: 'arraybuffer', timeout: 15000, headers: { 'User-Agent': UA } });
        const buf = Buffer.from(r.data);
        if (buf.length >= 12_000) datas.push(`data:${String(r.headers['content-type'] || 'image/jpeg').split(';')[0]};base64,${buf.toString('base64')}`);
      } catch { /* skip image */ }
    }
  }
  if (!datas.length) return [];

  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    const info: Array<{ w: number; h: number; studio: boolean; ok: boolean }> = await page.evaluate(async (list: string[]) => {
      const out: Array<{ w: number; h: number; studio: boolean; ok: boolean }> = [];
      for (const src of list) {
        try {
          const img = new Image();
          img.src = src;
          await img.decode();
          const c = document.createElement('canvas');
          const S = 96;
          c.width = S; c.height = S;
          const g = c.getContext('2d')!;
          g.drawImage(img, 0, 0, S, S);
          const d = g.getImageData(0, 0, S, S).data;
          let white = 0, total = 0;
          for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
            if (x > 4 && x < S - 5 && y > 4 && y < S - 5) continue; // border ring only
            const i = (y * S + x) * 4;
            total++;
            if (d[i] > 236 && d[i + 1] > 236 && d[i + 2] > 236) white++;
          }
          out.push({ w: img.naturalWidth, h: img.naturalHeight, studio: white / total > 0.5, ok: img.naturalWidth >= 400 });
        } catch {
          out.push({ w: 0, h: 0, studio: false, ok: false });
        }
      }
      return out;
    }, datas);
    return datas.map((dataUrl, i) => ({ dataUrl, ...info[i] })).filter((x) => x.ok).map(({ ok, ...rest }) => rest);
  } finally {
    await page.close().catch(() => {});
  }
}

function pickMusic(seed: number, bed = false): string | null {
  try {
    const MUSIC_DIR = wsMusicDir(); // the active brand's music folder
    let files: string[] = [];
    try { files = fs.readdirSync(MUSIC_DIR).filter((f) => /\.(mp3|m4a|wav|aac|ogg)$/i.test(f)).sort(); } catch { /* no folder */ }
    if (!files.length) return bed ? musicBed(seed) : null;
    return path.join(MUSIC_DIR, files[Math.abs(seed) % files.length]);
  } catch {
    return null;
  }
}

/** Local files the page may load (e.g. product clips) are served from https://assets.local/<name>. */
export const ASSET_ORIGIN = 'https://assets.local/';

async function preparePage(html: string, width: number, height: number, assets: Record<string, string> = {}) {
  const browser = await getBrowser();
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  // tsx/esbuild wraps named functions in __name(); code passed to page.evaluate needs that helper in the page.
  await page.addInitScript('window.__name = function (f) { return f; };');
  if (Object.keys(assets).length) {
    await page.route(`${ASSET_ORIGIN}**`, async (route) => {
      const name = decodeURIComponent(route.request().url().slice(ASSET_ORIGIN.length).split('?')[0]);
      const file = assets[name];
      if (!file || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'missing' });
      await route.fulfill({ status: 200, contentType: file.endsWith('.mp4') ? 'video/mp4' : 'application/octet-stream', body: fs.readFileSync(file) });
    });
  }
  await page.setContent(html, { waitUntil: 'load', timeout: 60_000 });
  await page.evaluate('window.__name = window.__name || function (f) { return f; };');
  await page.evaluate(async () => {
    // Product clips: wait until each can be seeked, then drive them manually (no real-time playback).
    const vids = Array.from(document.querySelectorAll<HTMLVideoElement>('video.clip'));
    await Promise.all(vids.map((v) => new Promise<void>((res) => {
      if (v.readyState >= 2) return res();
      const done = () => res();
      v.addEventListener('loadeddata', done, { once: true });
      v.addEventListener('error', done, { once: true });
      setTimeout(done, 15000);
    })));
    vids.forEach((v) => { v.pause(); v.muted = true; });
    (window as any).__vids = vids;
    await (document as any).fonts.ready;
    // Decode every background image up front so no frame paints a blank photo.
    const urls = new Set<string>();
    document.querySelectorAll<HTMLElement>('*').forEach((el) => {
      const bg = getComputedStyle(el).backgroundImage;
      const m = bg && bg.match(/url\("?(.*?)"?\)/);
      if (m && m[1].startsWith('data:image')) urls.add(m[1]);
    });
    await Promise.all(Array.from(urls).map((u) => { const i = new Image(); i.src = u; return i.decode().catch(() => {}); }));
    const anims = document.getAnimations();
    anims.forEach((an) => an.pause());
    (window as any).__anims = anims;
    (window as any).__seek = async (ms: number) => {
      for (const an of (window as any).__anims as Animation[]) an.currentTime = ms;
      const t = ms / 1000;
      await Promise.all(((window as any).__vids as HTMLVideoElement[]).map((v) => {
        if (!v.duration || Number.isNaN(v.duration)) return Promise.resolve();
        const start = Number(v.dataset.start || 0);
        const off = Number(v.dataset.offset || 0);
        const local = Math.max(0, Math.min(v.duration - 0.05, t - start + off));
        if (Math.abs(v.currentTime - local) < 0.004) return Promise.resolve();
        return new Promise<void>((res) => {
          const done = () => res();
          v.addEventListener('seeked', done, { once: true });
          setTimeout(done, 2000);
          v.currentTime = local;
        });
      }));
    };
  });
  return page;
}

export interface VideoRenderResult { videoPath: string; coverPath: string; seconds: number; frames: number; renderMs: number; music: string | null; voiceLines: number }

export interface VoicePlacement { file: string; at: number }

/**
 * Audio graph: voice lines placed at their scene times; optional music ducked under the voice
 * (sidechain compression) at a low bed level; one loudness pass; fades; exact video length.
 */
function audioArgs(duration: number, voice: VoicePlacement[], music: string | null): { inputs: string[]; filter: string } {
  const D = duration.toFixed(3);
  const fadeOutStart = Math.max(0, duration - 1.2).toFixed(2);
  const inputs: string[] = [];
  const f: string[] = [];
  let idx = 1;
  const vLabels: string[] = [];
  for (const v of voice) {
    inputs.push('-i', v.file);
    const ms = Math.max(0, Math.round(v.at * 1000));
    f.push(`[${idx}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms}|${ms}[v${idx}]`);
    vLabels.push(`[v${idx}]`);
    idx++;
  }
  let musicLabel = '';
  if (music) {
    inputs.push('-stream_loop', '-1', '-i', music);
    f.push(`[${idx}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${D},asetpts=N/SR/TB,volume=${voice.length ? 0.22 : 0.8}[mus]`);
    musicLabel = '[mus]';
    idx++;
  }
  if (vLabels.length) {
    f.push(`${vLabels.join('')}amix=inputs=${vLabels.length}:normalize=0:duration=longest[vox]`);
    if (musicLabel) {
      f.push('[vox]asplit=2[vox1][vox2]');
      f.push('[mus][vox2]sidechaincompress=threshold=0.04:ratio=7:attack=25:release=450[duck]');
      f.push('[vox1][duck]amix=inputs=2:normalize=0:duration=longest[mix]');
    } else f.push('[vox]anull[mix]');
  } else if (musicLabel) f.push('[mus]anull[mix]');
  if (!vLabels.length && !musicLabel) {
    inputs.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
    f.push(`[${idx}:a]atrim=0:${D}[a]`);
  } else {
    f.push(`[mix]loudnorm=I=-15:TP=-1.5:LRA=11,apad=whole_dur=${D},atrim=0:${D},afade=t=in:d=0.15,afade=t=out:st=${fadeOutStart}:d=1.2[a]`);
  }
  return { inputs, filter: f.join(';') };
}

export function renderVideo(html: string, opts: { duration: number; coverTime: number; outPath: string; fps?: number; musicSeed?: number; musicBed?: boolean; voice?: VoicePlacement[]; assets?: Record<string, string>; onProgress?: (pct: number) => void }): Promise<VideoRenderResult> {
  return serial(async () => {
    const fps = opts.fps || 30;
    const total = Math.round(opts.duration * fps);
    const coverFrame = Math.min(total - 1, Math.round(opts.coverTime * fps));
    const coverPath = opts.outPath.replace(/\.mp4$/i, '_cover.jpg');
    const music = pickMusic(opts.musicSeed ?? 0, !!opts.musicBed);
    const t0 = Date.now();
    const page = await preparePage(html, 1080, 1920, opts.assets);

    const voice = (opts.voice || []).filter((v) => v.file && fs.existsSync(v.file));
    const audio = audioArgs(opts.duration, voice, music);
    const args = ['-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(fps), '-i', 'pipe:0', ...audio.inputs];
    args.push('-filter_complex', audio.filter,
      '-map', '0:v', '-map', '[a]', '-t', opts.duration.toFixed(3),
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-profile:v', 'high', '-level', '4.1', '-pix_fmt', 'yuv420p',
      '-r', String(fps), '-g', String(fps * 2), '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', opts.outPath);

    const ff = spawn(FFMPEG, args, { windowsHide: true });
    let ffErr = '';
    ff.stderr.on('data', (d) => { ffErr += d.toString(); });
    const done = new Promise<void>((resolve, reject) => {
      ff.on('error', reject);
      ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${ffErr.slice(-600)}`))));
    });
    let pipeErr: Error | null = null;
    ff.stdin.on('error', (e) => { pipeErr = e; });
    const write = (buf: Buffer) => new Promise<void>((resolve, reject) => {
      if (pipeErr) return reject(pipeErr);
      if (!ff.stdin.write(buf)) ff.stdin.once('drain', resolve); else resolve();
    });

    try {
      for (let f = 0; f < total; f++) {
        await page.evaluate((ms) => (window as any).__seek(ms), (f / fps) * 1000);
        const shot = await page.screenshot({ type: 'jpeg', quality: 94, animations: 'allow', caret: 'initial' });
        if (f === coverFrame) fs.writeFileSync(coverPath, shot);
        await write(shot);
        if (opts.onProgress && f % 15 === 0) opts.onProgress(Math.round((f / total) * 100));
      }
      ff.stdin.end();
      await done;
    } catch (e) {
      try { ff.kill('SIGKILL'); } catch { /* ignore */ }
      throw e;
    } finally {
      await page.close().catch(() => {});
    }
    return { videoPath: opts.outPath, coverPath, seconds: opts.duration, frames: total, renderMs: Date.now() - t0, music: music ? path.basename(music) : null, voiceLines: voice.length };
  });
}

export function renderStill(html: string, opts: { width: number; height: number; outPath: string }): Promise<string> {
  return serial(async () => {
    const page = await preparePage(html, opts.width, opts.height);
    try {
      const shot = await page.screenshot({ type: opts.outPath.endsWith('.png') ? 'png' : 'jpeg', ...(opts.outPath.endsWith('.png') ? {} : { quality: 93 }) });
      fs.writeFileSync(opts.outPath, shot);
      return opts.outPath;
    } finally {
      await page.close().catch(() => {});
    }
  });
}

/**
 * Cut a short, muted, 1080-wide H.264 clip from a listing video URL (mp4 or HLS) for use as real motion.
 * Returns null when the video can't be read. Cached per URL.
 */
export async function fetchClip(url: string, outDir: string, opts: { start?: number; seconds?: number } = {}): Promise<{ file: string; seconds: number } | null> {
  const src = unproxyVideo(url);
  if (!/^https:\/\//i.test(src)) return null;
  fs.mkdirSync(outDir, { recursive: true });
  const crypto = await import('crypto');
  const file = path.join(outDir, `clip_${crypto.createHash('sha1').update(src).digest('hex').slice(0, 12)}.mp4`);
  const seconds = opts.seconds ?? 4.5;
  if (!fs.existsSync(file) || fs.statSync(file).size < 50_000) {
    // Amazon often lists renditions (1080/720) that don't exist: check quickly before running ffmpeg.
    try {
      const head = await axios.get(src, { headers: { Range: 'bytes=0-1', 'User-Agent': UA }, timeout: 8000, responseType: 'arraybuffer', validateStatus: () => true });
      if (head.status >= 400) return null;
    } catch { return null; }
    const ok = await new Promise<boolean>((resolve) => {
      const ff = spawn(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-user_agent', UA, '-ss', String(opts.start ?? 1.2), '-i', src, '-t', String(seconds),
        '-an', '-vf', 'scale=1080:-2:flags=lanczos,unsharp=5:5:0.55:5:5:0,fps=30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file], { windowsHide: true });
      const timer = setTimeout(() => { try { ff.kill('SIGKILL'); } catch { /* ignore */ } resolve(false); }, 90_000);
      ff.on('close', (code) => { clearTimeout(timer); resolve(code === 0); });
      ff.on('error', () => { clearTimeout(timer); resolve(false); });
    });
    if (!ok || !fs.existsSync(file) || fs.statSync(file).size < 50_000) { try { fs.rmSync(file, { force: true }); } catch { /* ignore */ } return null; }
  }
  return { file, seconds };
}

function unproxyVideo(url: string): string {
  try {
    if (url.startsWith('/api/proxy-video')) return new URL(url, 'http://x').searchParams.get('url') || url;
  } catch { /* keep */ }
  return url;
}
