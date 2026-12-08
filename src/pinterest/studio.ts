/**
 * BelleBliss Pinterest Studio — orchestration + HTTP routes.
 *
 *   Amazon URL ─► scrape (app's own /api/scrape) ─► fact sheet + AI copy (copyEngine)
 *              ─► photos (selected colour only, hi-res, studio/lifestyle classified)
 *              ─► N video designs + M static pin designs (templates + renderer)
 *              ─► queue: each design gets its own title/description variant + board, spread over days
 *              ─► background publisher (Pinterest API v5) ─► analytics ─► template weights
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import axios from 'axios';
import type { Express, Request, Response } from 'express';
import { BRAND, BOARDS, PALETTES, PROFILE_KIT, DISCLOSURE, boardByKey } from './brand';
import { activeThemes, discoverySearches } from './seasonal';
import { buildPinPack, deriveVoice, detectProductType, type PinPack, type ScrapedFashion } from './copyEngine';
import { cuteQrSvg } from './qr';
import { synthScript, FEMALE_VOICES, DEFAULT_VOICE } from './voice';
import { buildVideoTemplate, voiceScript, buildImageTemplate, buildVideoCover, buildProfilePicture, buildProfileCover, buildBoardCover, VIDEO_TEMPLATES, IMAGE_TEMPLATES, type VideoTemplateKey, type ImageTemplateKey, type RenderImage } from './templates';
import { loadImages, renderVideo, renderStill, fetchClip, ASSET_ORIGIN, type VoicePlacement } from './renderer';
import { getFontCss } from './fonts';
import { PIN_ROOT, PRODUCTS_DIR, BRAND_DIR, MUSIC_DIR, productDir, readJson, writeJson, safeResolve, publicRel, slugify } from './store';
import * as P from './api';
import * as S from './scheduler';
import * as Z from './zernio';
import * as Y from './youtube';
import { seoTitle, seoDescription, searchPhrases, descriptor, fixCase } from './pinSeo';
import { searchAmazonProducts } from '../utils/amazonDiscoveryServer';
import { DEFAULT_OWN_TAG, fixAmazonComUrl } from '../utils/affiliateGuard';

export interface Asset {
  id: string;
  kind: 'video' | 'image';
  template: string;
  file: string;          // relative to data/pinterest
  cover?: string;
  coverTime?: number;
  seconds?: number;
  copyIndex: number;     // which pin copy variant
  boardKey: string;
  queueId?: string;
  createdAt: string;
}

export interface StoredPack extends PinPack {
  url: string;
  imageCount: number;
  assets: Asset[];
}

interface Job {
  id: string;
  url: string;
  status: 'running' | 'done' | 'error';
  step: string;
  pct: number;
  log: string[];
  packId?: string;
  error?: string;
  startedAt: number;
}

const jobs = new Map<string, Job>();
let PORT = 4000;

// ── helpers ──────────────────────────────────────────────────────────────────────────────────
function extractAsin(url: string): string | null {
  const m = url.match(/(?:dp|gp\/product|gp\/aw\/d|product|asin)\/([A-Z0-9]{10})/i) || url.match(/[?&]asin=([A-Z0-9]{10})/i);
  return m ? m[1].toUpperCase() : null;
}

async function resolveShort(url: string): Promise<string> {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    if (!/^(amzn\.to|a\.co|amzn\.com|amzn\.eu)$/.test(host)) return url;
    const r = await axios.get(url, { maxRedirects: 0, timeout: 8000, validateStatus: (s) => s >= 300 && s < 400 });
    return r.headers.location ? new URL(r.headers.location, url).href : url;
  } catch {
    return url;
  }
}

function ownTag(): string {
  return process.env.AMAZON_ASSOCIATE_TAG || DEFAULT_OWN_TAG;
}

/** Clean, tagged amazon.com link (full links are safer on Pinterest than shorteners). */
export function affiliateLink(asin: string): string {
  return `https://www.amazon.com/dp/${asin}?tag=${encodeURIComponent(ownTag())}`;
}

async function aiCall(prompt: string): Promise<string> {
  const r = await axios.post(`http://127.0.0.1:${PORT}/api/generate-text`, { prompt }, { timeout: 160_000 });
  if (!r.data?.text) throw new Error(r.data?.error || 'empty AI reply');
  return r.data.text;
}

async function scrape(url: string): Promise<ScrapedFashion & { colorImages?: string[] }> {
  const r = await axios.post(`http://127.0.0.1:${PORT}/api/scrape`, { url }, { timeout: 180_000, validateStatus: () => true });
  if (r.status >= 400 || r.data?.error) throw new Error(r.data?.error || `scrape failed (HTTP ${r.status})`);
  return r.data;
}

function chooseImageUrls(p: ScrapedFashion & { colorImages?: string[] }): string[] {
  const bad = (u: string) => /play-button|PKmb|sprite|transparent-pixel|_SR75|_US40_|_SS40_|icon|logo/i.test(u);
  const color = (p.colorImages || []).filter((u) => !bad(u));
  const main = (p.mainImages || []).filter((i: any) => !i.isCustomerPhoto && !bad(i.src)).map((i) => i.src);
  // Large-image ids (61…/71…/81…/91…) are the gallery; 31…/41… ids are usually colour swatches.
  const big = main.filter((u) => /\/I\/[6-9]\d/.test(u));
  return Array.from(new Set([...color, ...big, ...main]));
}

function packFile(id: string) { return path.join(productDir(id), 'pack.json'); }
export function loadPack(id: string): StoredPack | null { return readJson<StoredPack | null>(packFile(id), null); }
function savePack(p: StoredPack) { writeJson(packFile(p.id), p); }

export function listPacks(): StoredPack[] {
  if (!fs.existsSync(PRODUCTS_DIR)) return [];
  return fs.readdirSync(PRODUCTS_DIR)
    .map((d) => readJson<StoredPack | null>(path.join(PRODUCTS_DIR, d, 'pack.json'), null))
    .filter((p): p is StoredPack => !!p)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function seedOf(s: string): number { return [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7); }

function imageHeadline(pack: PinPack, t: ImageTemplateKey): string {
  if (t === 'hero') return pack.hooks[1] || pack.hooks[0];
  // Words on the image count too (Pinterest reads pin text): lead with the search phrase.
  const k = searchPhrases(pack, pack.boards[0] || 'amazon_finds')[0];
  if (t === 'collage') return k ? `${k.charAt(0).toUpperCase()}${k.slice(1)} idea` : `How to style the ${pack.productType}`;
  return fixCase(descriptor(pack));
}

const imageCache = new Map<string, RenderImage[]>();
async function imagesFor(pack: StoredPack, urls?: string[]): Promise<RenderImage[]> {
  const cached = imageCache.get(pack.id);
  if (cached) return cached;
  const file = path.join(productDir(pack.id), 'images.json');
  const list = urls || readJson<string[]>(file, []);
  const imgs = await loadImages(list, 7);
  if (urls) writeJson(file, urls);
  imageCache.set(pack.id, imgs);
  if (imageCache.size > 6) imageCache.delete(imageCache.keys().next().value as string);
  return imgs;
}

async function renderAsset(pack: StoredPack, kind: 'video' | 'image', template: string, variant: number, onProgress?: (pct: number) => void): Promise<Asset> {
  const images = await imagesFor(pack);
  if (!images.length) throw new Error('No usable product photos (need at least one 400px+ image).');
  const fontCss = await getFontCss();
  const dir = productDir(pack.id);
  const id = crypto.randomBytes(4).toString('hex');
  const ctx: Parameters<typeof buildVideoTemplate>[1] = { pack, images, fontCss, variant };
  const boardKey = pack.boards[(pack.assets.length) % pack.boards.length] || 'amazon_finds';
  const copyIndex = pack.assets.length % Math.max(1, pack.pins.length);
  if (kind === 'video') {
    const settings = S.loadSettings();
    const pal = PALETTES[pack.palette];
    // QR: the direct tagged amazon.com link (same as the pin's own link), in brand colours.
    if (settings.qrCode && pack.link) ctx.qrSvg = cuteQrSvg(pack.link, { ink: '#3A2A28', eye: pal.key === 'noir' ? '#B8955C' : pal.accent, bg: '#FFFDF8', heart: pal.key === 'noir' ? '#B8955C' : pal.accent }, 360);
    // Real motion from the listing's own video (opt-in).
    const assets: Record<string, string> = {};
    if (settings.useClips) {
      // Prefer real MP4 files (not HLS playlists), best resolution first, the listing's first video first.
      const urls = readJson<string[]>(path.join(dir, 'videos.json'), []).map((u) => ({ raw: u, d: decodeURIComponent(u) }));
      const res = (d: string) => Number((d.match(/\.(\d{3,4})\.mp4(?:$|\?)/) || [])[1] || 0);
      const score = (d: string) => (/vertical/i.test(d) ? 10_000 : 0) + res(d); // 9:16 first, then resolution
      const candidates = urls.filter((u) => /\.mp4(?:$|\?)/i.test(u.d)).sort((x, y) => score(y.d) - score(x.d)).slice(0, 8);
      let c: Awaited<ReturnType<typeof fetchClip>> = null;
      for (const cand of candidates) {
        c = await fetchClip(cand.raw, path.join(dir, 'clips')).catch((e) => { console.warn('[Pinterest] clip failed:', e?.message || e); return null; });
        if (c) break;
      }
      if (c) { const name = path.basename(c.file); assets[name] = c.file; ctx.clips = [{ src: `${ASSET_ORIGIN}${name}`, seconds: c.seconds }]; }
      else console.warn(`[Pinterest] No usable clip from ${candidates.length} listing video(s); using photos.`);
    }
    // Voiceover: one line per scene, scenes timed to the real audio length.
    let placements: VoicePlacement[] = [];
    let lines: string[] = [];
    let clipsVo: Awaited<ReturnType<typeof synthScript>> = [];
    if (settings.voiceEnabled) {
      const packV = pack.voice ? pack : { ...pack, voice: deriveVoice(pack) };
      lines = voiceScript(template as VideoTemplateKey, packV, variant);
      clipsVo = await synthScript(lines, settings.voice || DEFAULT_VOICE, path.join(dir, 'voice'), PORT, (m) => console.warn('[Pinterest]', m));
      ctx.voice = { lines, seconds: clipsVo.map((c) => c.seconds) };
      ctx.captions = settings.captions;
    }
    const built = buildVideoTemplate(template as VideoTemplateKey, ctx);
    placements = clipsVo.map((c, i) => (c.file ? { file: c.file, at: built.voiceStarts[i] } : null)).filter((x): x is VoicePlacement => !!x);
    const out = path.join(dir, `video_${template}_${id}.mp4`);
    const r = await renderVideo(built.html, { duration: built.duration, coverTime: built.coverTime, outPath: out, musicSeed: seedOf(pack.id) + variant, musicBed: settings.musicBed, voice: placements, assets, onProgress });
    // Search cover (replaces the extracted mid-animation frame): photo + search phrase + "tap to shop".
    try {
      const k = searchPhrases(pack, boardKey)[variant % 3] || `${pack.productType} outfit idea`;
      await renderStill(buildVideoCover(ctx, `${k} idea`, fixCase(descriptor(pack)), variant), { width: 1080, height: 1920, outPath: r.coverPath });
    } catch (e: any) { console.warn('[Pinterest] cover render failed, keeping the video frame:', e?.message || e); }
    console.log(`[Pinterest] Rendered ${template} video for ${pack.shortName}: ${built.duration.toFixed(1)}s, ${r.frames} frames in ${(r.renderMs / 1000).toFixed(1)}s, voice lines ${r.voiceLines}/${lines.length}${r.music ? `, music ${r.music}` : ''}${ctx.clips ? ', real clip' : ''}${ctx.qrSvg ? ', QR' : ''}`);
    return { id, kind, template, file: publicRel(out), cover: publicRel(r.coverPath), coverTime: built.coverTime, seconds: built.duration, copyIndex, boardKey, createdAt: new Date().toISOString() };
  }
  const html = buildImageTemplate(template as ImageTemplateKey, ctx, imageHeadline(pack, template as ImageTemplateKey));
  const out = path.join(dir, `pin_${template}_${id}.jpg`);
  await renderStill(html, { width: 1000, height: 1500, outPath: out });
  return { id, kind, template, file: publicRel(out), copyIndex, boardKey, createdAt: new Date().toISOString() };
}

export interface CreateOptions {
  url: string;
  videoTemplates?: VideoTemplateKey[];
  imageTemplates?: ImageTemplateKey[];
  autoSchedule?: boolean;
}

export async function runPipeline(job: Job, opts: CreateOptions): Promise<StoredPack> {
  const say = (step: string, pct: number) => { job.step = step; job.pct = pct; job.log.push(`${new Date().toLocaleTimeString()} ${step}`); };
  const settings = S.loadSettings();

  say('Reading the Amazon listing…', 3);
  const fullUrl = await resolveShort(opts.url.trim());
  const asin = extractAsin(fullUrl);
  const scraped = await scrape(asin ? `https://www.amazon.com/dp/${asin}` : fullUrl);
  const id = asin || slugify(scraped.productTitle);

  say('Writing on-brand copy and checking every claim against the listing…', 15);
  const pack0 = await buildPinPack({ id, asin: asin || undefined, link: asin ? affiliateLink(asin) : (fixAmazonComUrl(fullUrl)?.url || fullUrl), product: scraped, aiCall });
  const prev = loadPack(id);
  const pack: StoredPack = { ...pack0, url: fullUrl, imageCount: 0, assets: prev?.assets || [] };
  imageCache.delete(id);

  say('Collecting the hi-res photos for this colour…', 25);
  const urls = chooseImageUrls(scraped);
  writeJson(path.join(productDir(id), 'videos.json'), ((scraped as any).productVideos || []).slice(0, 12));
  const imgs = await imagesFor(pack, urls);
  pack.imageCount = imgs.length;
  if (!imgs.length) throw new Error('Could not download any product photos from the listing.');
  savePack(pack);

  const seed = seedOf(id) + pack.assets.length;
  const vts = opts.videoTemplates?.length ? opts.videoTemplates : S.chooseTemplates(Object.keys(VIDEO_TEMPLATES) as VideoTemplateKey[], settings.defaultVideoTemplates, seed);
  const its = opts.imageTemplates?.length ? opts.imageTemplates : S.chooseTemplates(Object.keys(IMAGE_TEMPLATES) as ImageTemplateKey[], settings.defaultImageTemplates, seed + 1);
  const total = vts.length + its.length;
  let n = 0;
  for (const t of vts) {
    const base = 30 + Math.round((n / total) * 65);
    say(`Rendering video ${n + 1}/${total}: ${VIDEO_TEMPLATES[t].label}…`, base);
    const asset = await renderAsset(pack, 'video', t, n, (pct) => { job.pct = base + Math.round((pct / 100) * (65 / total)); });
    pack.assets.push(asset);
    savePack(pack);
    n++;
  }
  for (const t of its) {
    say(`Designing pin image ${n + 1}/${total}: ${IMAGE_TEMPLATES[t].label}…`, 30 + Math.round((n / total) * 65));
    pack.assets.push(await renderAsset(pack, 'image', t, n));
    savePack(pack);
    n++;
  }

  if (opts.autoSchedule) {
    say('Scheduling pins at the best times…', 97);
    scheduleAssets(pack, pack.assets.filter((a) => !a.queueId).map((a) => a.id));
  }
  say(`Done — ${pack.assets.length} designs ready${pack.warnings.length ? ` (${pack.warnings.length} copy notes)` : ''}.`, 100);
  return pack;
}

/**
 * The pin's destination link (the clickable "Visit" button) is always the affiliate link. When enabled,
 * the same direct link is also written in the description, above the disclosure, for people who copy it.
 */
export function withShopLink(desc: string, link: string): string {
  if (!S.loadSettings().linkInDescription || !link || desc.includes(link)) return desc;
  const line = `Shop it here: ${link}`;
  const marker = desc.indexOf('\nShop the look through the link.');
  const body = marker >= 0 ? desc.slice(0, marker) : desc;
  const tail = marker >= 0 ? desc.slice(marker).replace('\nShop the look through the link.', '') : '';
  const room = 800 - line.length - tail.length - 4;
  const trimmed = body.length > room ? body.slice(0, Math.max(0, room)).replace(/\s+\S*$/, '') : body;
  return `${trimmed}\n${line}${tail}`.slice(0, 800);
}

export function scheduleAssets(pack: StoredPack, assetIds: string[], at?: Record<string, string>): S.QueueItem[] {
  const out: S.QueueItem[] = [];
  for (const aid of assetIds) {
    const a = pack.assets.find((x) => x.id === aid);
    if (!a || a.queueId) continue;
    const copy = pack.pins[a.copyIndex % pack.pins.length];
    const file = safeResolve(a.file);
    if (!file || !copy) continue;
    // Search copy: unique title per design (different search angle per design), keyword-first description.
    const used = S.loadQueue().map((i) => i.title);
    const title = seoTitle(pack, a.copyIndex, a.boardKey, used);
    const description = seoDescription(pack, a.copyIndex, title, a.boardKey, pack.link, S.loadSettings().linkInDescription);
    const item = S.enqueue({
      packId: pack.id, kind: a.kind, template: a.template, file, cover: a.cover ? safeResolve(a.cover) || undefined : undefined, coverTime: a.coverTime,
      title, description, altText: copy.altText, link: pack.link, boardKey: a.boardKey,
      extraBoards: pack.boards.filter((b) => b !== a.boardKey).slice(0, 2), at: at?.[aid],
    });
    a.queueId = item.id;
    out.push(item);
  }
  savePack(pack);
  return out;
}

function startJob(opts: CreateOptions): Job {
  const job: Job = { id: crypto.randomBytes(5).toString('hex'), url: opts.url, status: 'running', step: 'Queued', pct: 0, log: [], startedAt: Date.now() };
  jobs.set(job.id, job);
  runPipeline(job, opts)
    .then((p) => { job.status = 'done'; job.packId = p.id; })
    .catch((e) => { job.status = 'error'; job.error = e?.message || String(e); job.log.push(`ERROR ${job.error}`); console.error('[Pinterest] pipeline error:', e); });
  for (const [k, j] of jobs) if (Date.now() - j.startedAt > 6 * 3600_000) jobs.delete(k);
  return job;
}

// ── discovery + autopilot ───────────────────────────────────────────────────────────────────
export async function discoverFashion(query?: string, page = 1) {
  // Seasonal searches + rotating evergreen ones (only the first 3 were used before: 59 of 102 products were dresses).
  const terms = query ? [query] : discoverySearches(new Date(), 6);
  const products: any[] = [];
  const errors: string[] = [];
  for (const term of terms) {
    try {
      const r = await searchAmazonProducts({ query: term, category: 'women_fashion', itemCount: 20, page });
      products.push(...r.products.map((p) => ({ ...p, searchedFor: term })));
    } catch (e: any) {
      // FashionWomen index rejected → retry in All with the women keyword.
      try {
        const r = await searchAmazonProducts({ query: /women/i.test(term) ? term : `women ${term}`, category: 'all', itemCount: 20, page });
        products.push(...r.products.map((p) => ({ ...p, searchedFor: term })));
      } catch (e2: any) { errors.push(`${term}: ${e2?.message || e?.message}`); }
    }
  }
  const done = new Set(listPacks().map((p) => p.asin));
  const seen = new Set<string>();
  const out = products.filter((p) => !seen.has(p.asin) && seen.add(p.asin)).map((p) => ({ ...p, alreadyMade: done.has(p.asin) }));
  out.sort((a, b) => (a.websiteSalesRank || 9e9) - (b.websiteSalesRank || 9e9));
  return { products: out, terms, errors };
}

let autopilotRunning = false;
export async function runAutopilot(count: number): Promise<string[]> {
  if (autopilotRunning) throw new Error('Autopilot is already running');
  autopilotRunning = true;
  const made: string[] = [];
  try {
    const { products } = await discoverFashion();
    // Demand first (Amazon sales rank, already sorted), but never two of the same product type in a run and
    // avoid types made a lot in the last 10 days, so the feed doesn't look like one product repeated.
    const recent = listPacks().filter((p) => Date.now() - new Date(p.createdAt).getTime() < 10 * 86_400_000);
    const recentTypes = new Map<string, number>();
    for (const p of recent) recentTypes.set(p.productType, (recentTypes.get(p.productType) || 0) + 1);
    const typeOf = (p: any) => detectProductType(String(p.title || p.productTitle || ''));
    const fresh = products.filter((p) => !p.alreadyMade);
    const ranked = fresh.map((p, i) => ({ p, score: i + 12 * (recentTypes.get(typeOf(p)) || 0) })).sort((a, b) => a.score - b.score).map((x) => x.p);
    const picks: any[] = [];
    for (const p of ranked) { if (picks.length >= count) break; if (!picks.some((x) => typeOf(x) === typeOf(p))) picks.push(p); }
    for (const p of picks) {
      const job = startJob({ url: p.canonicalUrl || `https://www.amazon.com/dp/${p.asin}`, autoSchedule: true });
      // wait for completion before the next (renderer is serial anyway)
      while (job.status === 'running') await new Promise((r) => setTimeout(r, 3000));
      if (job.status === 'done' && job.packId) made.push(job.packId);
    }
    S.saveSettings({ autopilot: { ...S.loadSettings().autopilot, lastRun: new Date().toISOString() } });
    return made;
  } finally {
    autopilotRunning = false;
  }
}

// ── brand kit ───────────────────────────────────────────────────────────────────────────────
async function buildBrandKit(): Promise<string[]> {
  const fontCss = await getFontCss();
  const out: string[] = [];
  const pp = path.join(BRAND_DIR, 'profile_picture.png');
  await renderStill(buildProfilePicture(fontCss), { width: 1000, height: 1000, outPath: pp });
  out.push(pp);
  const recent = listPacks()[0];
  const imgs = recent ? await imagesFor(recent).catch(() => []) : [];
  const cover = path.join(BRAND_DIR, 'profile_cover.jpg');
  await renderStill(buildProfileCover(fontCss, imgs), { width: 1920, height: 1080, outPath: cover });
  out.push(cover);
  const palettes = Object.keys(PALETTES) as (keyof typeof PALETTES)[];
  for (const [i, b] of BOARDS.entries()) {
    const f = path.join(BRAND_DIR, `board_${b.key}.jpg`);
    await renderStill(buildBoardCover(fontCss, b.name, palettes[i % palettes.length] === 'noir' ? 'champagne' : palettes[i % palettes.length]), { width: 1000, height: 1500, outPath: f });
    out.push(f);
  }
  return out.map(publicRel);
}

function upsertEnv(entries: Record<string, string>) {
  const envPath = path.resolve(process.cwd(), '.env');
  let content = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  for (const [k, v] of Object.entries(entries)) {
    const clean = String(v).replace(/[\r\n]/g, '').trim();
    const re = new RegExp(`^${k}=.*$`, 'm');
    content = re.test(content) ? content.replace(re, `${k}=${clean}`) : `${content.trimEnd()}\n${k}=${clean}\n`;
    process.env[k] = clean;
  }
  fs.writeFileSync(envPath, content.endsWith('\n') ? content : `${content}\n`, 'utf8');
}

// ── routes ──────────────────────────────────────────────────────────────────────────────────
const wrap = (fn: (req: Request, res: Response) => Promise<any>) => (req: Request, res: Response) => {
  fn(req, res).catch((e) => { if (!res.headersSent) res.status(500).json({ error: e?.message || String(e) }); });
};

export function registerPinterestRoutes(app: Express, port: number) {
  PORT = port;

  app.get('/api/pinterest/status', wrap(async (_req, res) => {
    const auth = P.loadAuth();
    const creds = P.appCreds();
    const q = S.loadQueue();
    const settings = S.loadSettings();
    let music: string[] = [];
    try { music = fs.readdirSync(MUSIC_DIR).filter((f) => /\.(mp3|m4a|wav|aac|ogg)$/i.test(f)); } catch { /* none */ }
    res.json({
      brand: BRAND, profileKit: PROFILE_KIT, disclosure: DISCLOSURE,
      publisher: settings.publisher, ready: S.publisherReady(settings), guard: S.guardStatus(),
      zernio: { hasKey: !!Z.zernioKey(), ...Z.loadZernio() },
      connected: !!auth.accessToken, sandbox: auth.sandbox, user: auth.user || null, source: auth.source || null,
      tokenExpiresAt: auth.expiresAt || null,
      hasAppCreds: !!(creds.appId && creds.appSecret), appId: creds.appId ? `${creds.appId.slice(0, 4)}…` : '',
      redirectUri: P.redirectUri(port), scopes: P.SCOPES,
      settings, capToday: S.capForToday(settings), gapMinutes: S.effectiveGapMinutes(settings),
      queue: { scheduled: q.filter((i) => i.status === 'scheduled').length, published: q.filter((i) => i.status === 'published').length, failed: q.filter((i) => i.status === 'failed').length },
      musicFiles: music, musicDir: MUSIC_DIR,
      themes: activeThemes().slice(0, 5).map((t) => ({ key: t.key, label: t.label, daysToPeak: t.daysToPeak, urgency: t.urgency, keywords: t.keywords, searches: t.searches })),
      videoTemplates: VIDEO_TEMPLATES, imageTemplates: IMAGE_TEMPLATES, voices: FEMALE_VOICES,
      boards: BOARDS.map((b) => ({ key: b.key, name: b.name, description: b.description })),
      boardMap: S.loadBoardMap(),
    });
  }));

  app.post('/api/pinterest/credentials', wrap(async (req, res) => {
    const { appId, appSecret } = req.body || {};
    if (!appId || !appSecret) return res.status(400).json({ error: 'App ID and App secret are both required' });
    upsertEnv({ PINTEREST_APP_ID: appId, PINTEREST_APP_SECRET: appSecret });
    res.json({ ok: true });
  }));

  app.get('/api/pinterest/oauth/start', (req, res) => {
    try { res.redirect(P.buildAuthUrl(port)); } catch (e: any) { res.status(400).send(e.message); }
  });

  app.get('/api/pinterest/oauth/callback', wrap(async (req, res) => {
    const { code, state, error } = req.query as Record<string, string>;
    if (error) return res.status(400).send(`Pinterest returned an error: ${error}`);
    const auth = await P.exchangeCode(code, state, port);
    res.send(`<html><body style="font-family:Georgia;background:#F7EDE8;color:#3A2A28;text-align:center;padding:80px">
      <h1 style="font-weight:500">BelleBliss is connected to Pinterest 💕</h1>
      <p>Signed in as <b>${(auth.user?.username || 'your account').replace(/[<>]/g, '')}</b>${auth.sandbox ? ' (sandbox mode)' : ''}. You can close this tab.</p></body></html>`);
  }));

  app.post('/api/pinterest/token', wrap(async (req, res) => {
    const { accessToken, sandbox } = req.body || {};
    if (!accessToken) return res.status(400).json({ error: 'accessToken required' });
    const auth = await P.setManualToken(accessToken, sandbox !== false);
    res.json({ ok: true, user: auth.user, sandbox: auth.sandbox });
  }));

  // ── Zernio (default publisher: no Pinterest developer approval needed) ──
  app.post('/api/pinterest/zernio/key', wrap(async (req, res) => {
    const apiKey = String(req.body?.apiKey || '').trim();
    if (!apiKey) return res.status(400).json({ error: 'Paste your Zernio API key' });
    const prev = process.env.ZERNIO_API_KEY;
    process.env.ZERNIO_API_KEY = apiKey;
    let accounts: Z.ZAccount[];
    try { accounts = await Z.listPinterestAccounts(); } catch (e) { process.env.ZERNIO_API_KEY = prev || ''; throw e; }
    upsertEnv({ ZERNIO_API_KEY: apiKey });
    if (accounts.length === 1) Z.saveZernio({ accountId: accounts[0]._id, username: accounts[0].username, displayName: accounts[0].displayName, connectedAt: new Date().toISOString() });
    S.saveSettings({ publisher: 'zernio' });
    res.json({ ok: true, accounts, selected: Z.loadZernio().accountId || null });
  }));

  app.get('/api/pinterest/zernio/accounts', wrap(async (_req, res) => {
    res.json({ accounts: await Z.listPinterestAccounts(), selected: Z.loadZernio().accountId || null });
  }));

  app.post('/api/pinterest/zernio/account', wrap(async (req, res) => {
    const accounts = await Z.listPinterestAccounts();
    const a = accounts.find((x) => x._id === req.body?.accountId);
    if (!a) return res.status(404).json({ error: 'That Pinterest account is not connected in Zernio' });
    Z.saveZernio({ accountId: a._id, username: a.username, displayName: a.displayName, connectedAt: new Date().toISOString() });
    res.json({ ok: true, account: a });
  }));

  // ── YouTube Shorts (BelleBliss Fashions channel, published through the same Zernio workspace) ──
  app.get('/api/pinterest/youtube', (_req, res) => { res.json(Y.ytStatus()); });

  app.get('/api/pinterest/youtube/accounts', wrap(async (_req, res) => {
    res.json({ accounts: await Z.listAccounts('youtube'), selected: Y.loadYt().accountId || null });
  }));

  const pickYoutube = (a: Z.ZAccountFull) => Y.saveYt({ accountId: a._id, username: a.username, displayName: a.displayName, connectedAt: new Date().toISOString(), enabled: true, pausedUntil: undefined, pausedReason: undefined });

  app.post('/api/pinterest/youtube/account', wrap(async (req, res) => {
    const a = (await Z.listAccounts('youtube')).find((x) => x._id === req.body?.accountId);
    if (!a) return res.status(404).json({ error: 'That YouTube channel is not connected in Zernio' });
    pickYoutube(a);
    if (Y.loadYt().autoAdd) Y.autoAddAll(listPacks());
    res.json(Y.ytStatus());
  }));

  app.get('/api/pinterest/youtube/connect', wrap(async (_req, res) => {
    res.json({ authUrl: await Z.youtubeConnectUrl(`http://localhost:${port}/api/pinterest/youtube/connected`) });
  }));

  app.get('/api/pinterest/youtube/connected', wrap(async (req, res) => {
    const accountId = String(req.query.accountId || '');
    const list = await Z.listAccounts('youtube').catch(() => [] as Z.ZAccountFull[]);
    const a = list.find((x) => x._id === accountId) || (list.length === 1 ? list[0] : undefined);
    if (a) { pickYoutube(a); if (Y.loadYt().autoAdd) Y.autoAddAll(listPacks()); }
    const name = (a?.displayName || a?.username || '').replace(/[<>&"]/g, '');
    res.send(`<html><body style="font-family:Georgia;background:#F7EDE8;color:#3A2A28;text-align:center;padding:80px">
      <h1 style="font-weight:500">${a ? `YouTube connected 💕` : 'Almost there'}</h1>
      <p>${a ? `Shorts will go to <b>${name || 'your channel'}</b>. You can close this tab.` : 'Zernio did not report a YouTube channel yet. Go back to the studio and pick it under YouTube Shorts.'}</p></body></html>`);
  }));

  app.post('/api/pinterest/youtube/settings', wrap(async (req, res) => {
    const b = req.body || {};
    const before = Y.loadYt();
    const patch: Partial<Y.YtSettings> = {};
    if (typeof b.enabled === 'boolean') patch.enabled = b.enabled;
    if (typeof b.autoAdd === 'boolean') patch.autoAdd = b.autoAdd;
    if (b.perDay !== undefined) patch.perDay = Number(b.perDay);
    if (b.resume) { patch.pausedUntil = undefined; patch.pausedReason = undefined; }
    const s = Y.saveYt(patch);
    if (s.perDay !== before.perDay) Y.replanYt();
    if (s.enabled && s.autoAdd && Y.ytReady(s)) Y.autoAddAll(listPacks());
    res.json(Y.ytStatus());
  }));

  app.post('/api/pinterest/youtube/disconnect', wrap(async (_req, res) => {
    Y.saveYt({ accountId: undefined, username: undefined, displayName: undefined, enabled: false });
    res.json(Y.ytStatus());
  }));

  app.post('/api/pinterest/youtube/add-all', wrap(async (_req, res) => {
    const added = Y.autoAddAll(listPacks());
    res.json({ added, ...Y.ytStatus() });
  }));

  app.post('/api/pinterest/youtube/:id/publish', wrap(async (req, res) => {
    res.json({ item: await Y.publishYtItem(req.params.id, { now: true }) });
  }));

  app.post('/api/pinterest/youtube/:id/remove', wrap(async (req, res) => {
    if (!Y.removeYtItem(req.params.id)) return res.status(400).json({ error: 'Only waiting or failed Shorts can be removed' });
    res.json(Y.ytStatus());
  }));

  app.post('/api/pinterest/voice/preview', wrap(async (req, res) => {
    const voice = String(req.body?.voice || DEFAULT_VOICE);
    const text = String(req.body?.text || "Okay, this cardigan has pockets, and it's so soft. Tap the link on this pin, or scan the code, to shop it.").slice(0, 300);
    const [c] = await synthScript([text], voice, path.join(PIN_ROOT, 'voice_previews'), PORT, () => {});
    if (!c?.file) return res.status(502).json({ error: 'Voice preview failed (TTS service unreachable?)' });
    res.json({ file: publicRel(c.file), seconds: c.seconds });
  }));

  app.get('/api/pinterest/guard', (_req, res) => { res.json(S.guardStatus()); });

  app.post('/api/pinterest/guard/check', wrap(async (_req, res) => { res.json(await S.refreshAccountCheck()); }));

  app.post('/api/pinterest/guard/resume', wrap(async (_req, res) => {
    S.resumeGuard();
    res.json(await S.refreshAccountCheck());
  }));

  app.post('/api/pinterest/zernio/disconnect', wrap(async (_req, res) => {
    Z.saveZernio({});
    res.json({ ok: true });
  }));

  app.post('/api/pinterest/sandbox', wrap(async (req, res) => {
    const auth = P.loadAuth();
    auth.sandbox = !!req.body?.sandbox;
    P.saveAuth(auth);
    res.json({ ok: true, sandbox: auth.sandbox });
  }));

  app.post('/api/pinterest/disconnect', wrap(async (_req, res) => {
    const auth = P.loadAuth();
    P.saveAuth({ sandbox: auth.sandbox });
    res.json({ ok: true });
  }));

  app.post('/api/pinterest/settings', wrap(async (req, res) => {
    const allowed: (keyof S.PinSettings)[] = ['samePackGapMinutes', 'activeStart', 'activeEnd', 'voiceEnabled', 'voice', 'captions', 'qrCode', 'useClips', 'linkInDescription', 'musicBed', 'publisher', 'handoffHours', 'autopublish', 'timezone', 'slots', 'weekendSlots', 'minGapMinutes', 'dailyCap', 'accountStart', 'saveToExtraBoards', 'autopilot', 'defaultVideoTemplates', 'defaultImageTemplates'];
    const patch: any = {};
    for (const k of allowed) if (k in (req.body || {})) patch[k] = req.body[k];
    res.json(S.saveSettings(patch));
  }));

  app.post('/api/pinterest/boards/setup', wrap(async (req, res) => {
    const keys: string[] = Array.isArray(req.body?.keys) && req.body.keys.length ? req.body.keys : BOARDS.map((b) => b.key);
    res.json({ ok: true, boardMap: await S.ensureBoards(keys) });
  }));

  app.get('/api/pinterest/boards', wrap(async (_req, res) => {
    res.json({ boards: await P.listBoards() });
  }));

  app.post('/api/pinterest/create', wrap(async (req, res) => {
    const { url, videoTemplates, imageTemplates, autoSchedule } = req.body || {};
    if (!url || !/amazon\.|amzn\.|a\.co/i.test(String(url))) return res.status(400).json({ error: 'Paste an Amazon product link' });
    const job = startJob({ url: String(url), videoTemplates, imageTemplates, autoSchedule: !!autoSchedule });
    res.json({ jobId: job.id });
  }));

  app.get('/api/pinterest/jobs/:id', (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({ error: 'job not found' });
    res.json(job);
  });

  app.get('/api/pinterest/packs', (_req, res) => {
    const q = S.loadQueue();
    res.json({ packs: listPacks().map((p) => ({ ...p, assets: p.assets.map((a) => ({ ...a, queue: a.queueId ? q.find((i) => i.id === a.queueId) || null : null })) })) });
  });

  app.get('/api/pinterest/packs/:id', (req, res) => {
    const p = loadPack(req.params.id);
    if (!p) return res.status(404).json({ error: 'not found' });
    res.json(p);
  });

  app.put('/api/pinterest/packs/:id', wrap(async (req, res) => {
    const p = loadPack(req.params.id);
    if (!p) return res.status(404).json({ error: 'not found' });
    const body = req.body || {};
    if (Array.isArray(body.pins)) p.pins = body.pins.map((x: any, i: number) => ({ ...p.pins[i], ...x }));
    if (Array.isArray(body.hooks)) p.hooks = body.hooks;
    if (Array.isArray(body.details)) p.details = body.details;
    if (Array.isArray(body.styling)) p.styling = body.styling;
    if (typeof body.endLine === 'string') p.endLine = body.endLine;
    if (typeof body.shortName === 'string') p.shortName = body.shortName;
    if (typeof body.palette === 'string' && body.palette in PALETTES) p.palette = body.palette;
    if (Array.isArray(body.assets)) {
      for (const upd of body.assets) {
        const a = p.assets.find((x) => x.id === upd.id);
        if (a && !a.queueId) { if (typeof upd.copyIndex === 'number') a.copyIndex = upd.copyIndex; if (upd.boardKey && boardByKey(upd.boardKey)) a.boardKey = upd.boardKey; }
      }
    }
    savePack(p);
    res.json(p);
  }));

  app.delete('/api/pinterest/packs/:id', wrap(async (req, res) => {
    const dir = path.join(PRODUCTS_DIR, req.params.id.replace(/[^a-zA-Z0-9_-]/g, '_'));
    for (const i of S.loadQueue()) if (i.packId === req.params.id && i.status === 'scheduled') S.removeItem(i.id);
    if (dir.startsWith(PRODUCTS_DIR + path.sep) && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    res.json({ ok: true });
  }));

  app.post('/api/pinterest/packs/:id/render', wrap(async (req, res) => {
    const p = loadPack(req.params.id);
    if (!p) return res.status(404).json({ error: 'not found' });
    const { kind, template } = req.body || {};
    const job: Job = { id: crypto.randomBytes(5).toString('hex'), url: p.url, status: 'running', step: `Rendering ${template}…`, pct: 5, log: [], startedAt: Date.now(), packId: p.id };
    jobs.set(job.id, job);
    renderAsset(p, kind === 'image' ? 'image' : 'video', String(template), p.assets.length, (pct) => { job.pct = pct; })
      .then((a) => { const fresh = loadPack(p.id) || p; fresh.assets.push(a); savePack(fresh); job.status = 'done'; job.step = 'Done'; job.pct = 100; })
      .catch((e) => { job.status = 'error'; job.error = e?.message || String(e); });
    res.json({ jobId: job.id });
  }));

  app.delete('/api/pinterest/packs/:id/assets/:assetId', wrap(async (req, res) => {
    const p = loadPack(req.params.id);
    if (!p) return res.status(404).json({ error: 'not found' });
    const a = p.assets.find((x) => x.id === req.params.assetId);
    if (a?.queueId) S.removeItem(a.queueId);
    p.assets = p.assets.filter((x) => x.id !== req.params.assetId);
    savePack(p);
    res.json({ ok: true });
  }));

  app.post('/api/pinterest/schedule', wrap(async (req, res) => {
    const { packId, assetIds, at } = req.body || {};
    const p = loadPack(String(packId));
    if (!p) return res.status(404).json({ error: 'pack not found' });
    const ids: string[] = Array.isArray(assetIds) && assetIds.length ? assetIds : p.assets.filter((a) => !a.queueId).map((a) => a.id);
    res.json({ items: scheduleAssets(p, ids, at) });
  }));

  app.get('/api/pinterest/queue', (_req, res) => {
    const packs = new Map(listPacks().map((p) => [p.id, p]));
    res.json({ items: S.loadQueue().sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)).map((i) => ({ ...i, productName: packs.get(i.packId)?.shortName || i.packId, boardName: boardByKey(i.boardKey)?.name || i.boardKey, fileRel: i.file ? publicRel(i.file) : null, coverRel: i.cover ? publicRel(i.cover) : null })) });
  });

  app.post('/api/pinterest/queue/compact', wrap(async (_req, res) => {
    res.json({ moved: S.compactSchedule() });
  }));

  app.post('/api/pinterest/queue/:id/publish', wrap(async (req, res) => {
    res.json(await S.publishItem(req.params.id, { now: true }));
  }));

  app.patch('/api/pinterest/queue/:id', wrap(async (req, res) => {
    const allowed = ['scheduledAt', 'title', 'description', 'altText', 'boardKey', 'status'] as const;
    const patch: any = {};
    for (const k of allowed) if (k in (req.body || {})) patch[k] = req.body[k];
    if (patch.status && !['scheduled', 'paused'].includes(patch.status)) delete patch.status;
    const r = S.updateItem(req.params.id, patch);
    if (!r) return res.status(404).json({ error: 'not found' });
    res.json(r);
  }));

  app.delete('/api/pinterest/queue/:id', wrap(async (req, res) => {
    const item = S.loadQueue().find((i) => i.id === req.params.id);
    await S.cancelItem(req.params.id);
    if (item) {
      const p = loadPack(item.packId);
      const a = p?.assets.find((x) => x.queueId === item.id);
      if (p && a) { a.queueId = undefined; savePack(p); }
    }
    res.json({ ok: true });
  }));

  app.get('/api/pinterest/discover', wrap(async (req, res) => {
    const q = typeof req.query.q === 'string' && req.query.q.trim() ? req.query.q.trim() : undefined;
    res.json(await discoverFashion(q, Number(req.query.page) || 1));
  }));

  app.post('/api/pinterest/autopilot/run', wrap(async (req, res) => {
    const count = Math.max(1, Math.min(6, Number(req.body?.count) || 2));
    runAutopilot(count).then((made) => console.log(`[Pinterest] Autopilot made ${made.length} product(s): ${made.join(', ')}`)).catch((e) => console.warn('[Pinterest] Autopilot:', e?.message || e));
    res.json({ ok: true, started: count });
  }));

  app.post('/api/pinterest/analytics/refresh', wrap(async (_req, res) => {
    const r = await S.refreshAnalytics();
    let account: any = null;
    try { if (S.loadSettings().publisher === 'pinterest' && P.loadAuth().accessToken && !P.loadAuth().sandbox) account = await P.accountAnalytics(30); } catch (e: any) { r.errors.push(e?.message || String(e)); }
    if (account) writeJson(path.join(PIN_ROOT, 'account_analytics.json'), { at: new Date().toISOString(), data: account });
    res.json({ ...r, templates: S.templateScores(), account });
  }));

  app.get('/api/pinterest/analytics', (_req, res) => {
    const q = S.loadQueue().filter((i) => i.stats);
    res.json({ templates: S.templateScores(), pins: q, account: readJson(path.join(PIN_ROOT, 'account_analytics.json'), null) });
  });

  app.post('/api/pinterest/brand-kit', wrap(async (_req, res) => {
    res.json({ files: await buildBrandKit() });
  }));

  app.get('/api/pinterest/brand-kit', (_req, res) => {
    const files = fs.existsSync(BRAND_DIR) ? fs.readdirSync(BRAND_DIR).filter((f) => /\.(png|jpg)$/.test(f)).map((f) => publicRel(path.join(BRAND_DIR, f))) : [];
    res.json({ files });
  });

  app.get('/api/pinterest/file', (req, res) => {
    const abs = safeResolve(String(req.query.p || ''));
    if (!abs) return res.status(404).send('not found');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (req.query.download) res.setHeader('Content-Disposition', `attachment; filename="${path.basename(abs)}"`);
    res.sendFile(abs);
  });

  // ── background jobs ──
  if (process.env.DISABLE_BACKGROUND_JOBS !== 'true') {
    setInterval(() => { S.tick().catch(() => {}); }, 60_000);
    // YouTube Shorts for the BelleBliss channel (no-op until it is connected and switched on).
    setInterval(() => { Y.ytTick(listPacks).catch((e) => console.warn('[YouTube Shorts] tick:', e?.message || e)); }, 60_000);
    setInterval(() => { if (Y.ytReady()) Y.refreshYtStats().catch(() => {}); }, 12 * 3600_000);
    // Analytics once every 12 h (only real, non-sandbox pins have stats).
    // Stats drive the earned daily cap, so refresh soon after start (the app restarts often) and every 6 h.
    const refreshStats = () => { const st = S.loadSettings(); if (S.publisherReady(st) && !(st.publisher === 'pinterest' && P.loadAuth().sandbox)) S.refreshAnalytics().catch(() => {}); };
    setTimeout(refreshStats, 10 * 60_000);
    setInterval(refreshStats, 6 * 3600_000);
    // Autopilot: once per local day when enabled.
    setInterval(() => {
      const s = S.loadSettings();
      if (!s.autopilot.enabled || autopilotRunning) return;
      const today = S.localDayKey(new Date(), s.timezone);
      if (s.autopilot.lastRun && S.localDayKey(new Date(s.autopilot.lastRun), s.timezone) === today) return;
      // Enough fresh pins already waiting (≥ 3 days at today's pace): don't pile up more products.
      const waiting = S.loadQueue().filter((i) => i.status === 'scheduled' || i.status === 'remote').length;
      if (waiting >= S.capForToday(s) * 3) { S.saveSettings({ autopilot: { ...s.autopilot, lastRun: new Date().toISOString() } }); return; }
      runAutopilot(s.autopilot.perDay).catch((e) => console.warn('[Pinterest] Autopilot:', e?.message || e));
    }, 30 * 60_000);
  }
  console.log('[Pinterest] BelleBliss studio routes ready at /api/pinterest/*');
}
