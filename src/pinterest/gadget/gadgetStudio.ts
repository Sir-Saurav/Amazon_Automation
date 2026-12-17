/**
 * Gadget Space Pinterest studio (tech products) — orchestration + HTTP routes under /api/gadget-pins.
 *
 *   Amazon URL ─► scrape ─► fact sheet + AI copy, gated against the listing (techCopy)
 *              ─► photos ─► studio cut-outs (imageFx) ─► 1 video + 2 image designs (techTemplates)
 *              ─► queue: unique search title per design, board per design, earned daily pace
 *              ─► Zernio (its own key + account) ─► Pinterest ─► stats ─► template weights
 *
 * It shares the engine with BelleBliss (scheduler, Zernio client, renderer, preflight) but runs in
 * its own WORKSPACE (data/pinterest_gadget/), so the two accounts never share a queue, a key, boards
 * or a daily cap.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import axios from 'axios';
import express, { type Express, type Request, type Response } from 'express';
import { runInWorkspace, workspaceMiddleware, readJson, writeJson, productDir, safeResolve, publicRel, slugify, wsProductsDir, wsBrandDir, wsMusicDir, wsFile, type Workspace } from '../store';
import * as S from '../scheduler';
import * as Z from '../zernio';
import { synthScript } from '../voice';
import { loadImages, renderVideo, renderStill, fetchClip, ASSET_ORIGIN, type VoicePlacement } from '../renderer';
import { getTechFontCss } from '../fonts';
import { fixCase } from '../pinSeo';
import { searchAmazonProducts } from '../../utils/amazonDiscoveryServer';
import { DEFAULT_OWN_TAG, fixAmazonComUrl } from '../../utils/affiliateGuard';
import { GADGET_BOARDS, GADGET_BRAND, GADGET_DISCLOSURE, GADGET_PROFILE_KIT, TECH_PALETTES, TECH_VOICES, TECH_DEFAULT_VOICE, activeTechThemes, gadgetBoardByKey, techDiscoveryTerms, type TechPaletteKey } from './brand';
import { buildTechPack, techNoun, type TechPack, type TechScraped } from './techCopy';
import { techSeoTitle, techSeoDescription } from './techSeo';
import { finishImages, heroOf, type TechImage } from './imageFx';
import { techQrSvg } from './techQr';
import {
  buildTechImage, buildTechVideo, buildTechVideoCover, techVoiceScript, availableImageTemplates, buildTechProfilePicture, buildTechProfileCover, buildTechBoardCover,
  TECH_VIDEO_TEMPLATES, TECH_IMAGE_TEMPLATES, type TechVideoKey, type TechImageKey, type TechCtx,
} from './techTemplates';

/** The Gadget Space Pinterest account the user connected in their (separate) Zernio workspace. */
export const GADGET_ZERNIO_ACCOUNT_ID = '6b23d6bcd9ece35975c4181b';

export const GADGET_WS: Workspace = {
  id: 'gadgetspace',
  label: 'Gadget Space',
  root: path.resolve(process.cwd(), 'data', 'pinterest_gadget'),
  musicDir: path.resolve(process.cwd(), 'channel_assets', 'gadgetspace', 'music'),
  zernioKeyEnv: 'ZERNIO_API_KEY_GADGETSPACE',
  tag: 'gadgetspace',
  boards: GADGET_BOARDS,
  voices: TECH_VOICES.map((v) => v.id),
};

export interface Asset {
  id: string;
  kind: 'video' | 'image';
  template: string;
  file: string;
  cover?: string;
  coverTime?: number;
  seconds?: number;
  copyIndex: number;
  boardKey: string;
  queueId?: string;
  createdAt: string;
}
export interface StoredTechPack extends TechPack { url: string; imageCount: number; assets: Asset[] }

interface Job { id: string; url: string; status: 'running' | 'done' | 'error'; step: string; pct: number; log: string[]; packId?: string; error?: string; startedAt: number }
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
  } catch { return url; }
}
/** Direct tagged amazon.com link (the pin's own destination). Same Associates tag as every channel. */
export function affiliateLink(asin: string): string {
  return `https://www.amazon.com/dp/${asin}?tag=${encodeURIComponent(process.env.AMAZON_ASSOCIATE_TAG || DEFAULT_OWN_TAG)}`;
}
async function aiCall(prompt: string): Promise<string> {
  const r = await axios.post(`http://127.0.0.1:${PORT}/api/generate-text`, { prompt }, { timeout: 160_000 });
  if (!r.data?.text) throw new Error(r.data?.error || 'empty AI reply');
  return r.data.text;
}
async function scrape(url: string): Promise<TechScraped & { productVideos?: string[] }> {
  const r = await axios.post(`http://127.0.0.1:${PORT}/api/scrape`, { url }, { timeout: 180_000, validateStatus: () => true });
  if (r.status >= 400 || r.data?.error) throw new Error(r.data?.error || `scrape failed (HTTP ${r.status})`);
  return r.data;
}
function chooseImageUrls(p: TechScraped): string[] {
  const bad = (u: string) => /play-button|PKmb|sprite|transparent-pixel|grey-pixel|\.gif(?:$|\?)|_SR75|_US40_|_SS40_|icon|logo/i.test(u);
  const main = Array.from(new Set((p.mainImages || []).filter((i) => !i.isCustomerPhoto && !bad(i.src)).map((i) => i.src)));
  // Gallery photos (/images/I/) are the clean product shots; "A+" banners (aplus-media) are marketing
  // graphics with their own text baked in — they look like ads inside our design, so last resort only.
  const gallery = main.filter((u) => !/aplus-media|\/S\/aplus/i.test(u));
  const aplus = main.filter((u) => /aplus-media|\/S\/aplus/i.test(u));
  return gallery.length >= 3 ? gallery : [...gallery, ...aplus];
}
const seedOf = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

function packFile(id: string) { return path.join(productDir(id), 'pack.json'); }
export function loadPack(id: string): StoredTechPack | null { return readJson<StoredTechPack | null>(packFile(id), null); }
function savePack(p: StoredTechPack) { writeJson(packFile(p.id), p); }
export function listPacks(): StoredTechPack[] {
  const dir = wsProductsDir();
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).map((d) => readJson<StoredTechPack | null>(path.join(dir, d, 'pack.json'), null))
    .filter((p): p is StoredTechPack => !!p).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const imageCache = new Map<string, TechImage[]>();
async function imagesFor(pack: StoredTechPack, urls?: string[]): Promise<TechImage[]> {
  const cached = imageCache.get(pack.id);
  if (cached) return cached;
  const file = path.join(productDir(pack.id), 'images.json');
  const list = urls || readJson<string[]>(file, []);
  const imgs = await finishImages(await loadImages(list, 12));
  if (urls) writeJson(file, urls);
  imageCache.set(pack.id, imgs);
  if (imageCache.size > 5) imageCache.delete(imageCache.keys().next().value as string);
  return imgs;
}

/** On-image headline: the words on a pin count for Pinterest search too, so they carry the keyword. */
function imageHeadline(pack: TechPack, t: TechImageKey, variant: number): string {
  const noun = pack.productType;
  const n = Math.min(4, pack.features.length);
  switch (t) {
    case 'spotlight': return pack.hooks[variant % pack.hooks.length] || pack.hooks[0];
    case 'anatomy': return `${fixCase(noun)}: ${n} features that matter`;
    case 'reasons': return `${n} reasons to get this ${noun}`;
    case 'verdict': return `Is this ${noun} right for you?`;
    case 'specsheet': return `${fixCase(noun)} specs at a glance`;
    default: return pack.hooks[(variant + 1) % pack.hooks.length] || pack.hooks[0];
  }
}

async function renderAsset(pack: StoredTechPack, kind: 'video' | 'image', template: string, variant: number, onProgress?: (pct: number) => void): Promise<Asset> {
  const images = await imagesFor(pack);
  if (!images.length) throw new Error('No usable product photos (need at least one 380px+ image).');
  const fontCss = await getTechFontCss();
  const dir = productDir(pack.id);
  const id = crypto.randomBytes(4).toString('hex');
  const ctx: TechCtx = { pack, images, fontCss, variant };
  const boardKey = pack.boards[pack.assets.length % pack.boards.length] || 'cool_gadgets';
  const copyIndex = pack.assets.length % Math.max(1, pack.pins.length);
  if (kind === 'video') {
    const settings = S.loadSettings();
    if (settings.qrCode && pack.link) ctx.qrSvg = techQrSvg(pack.link, TECH_PALETTES[pack.palette], 340);
    const assets: Record<string, string> = {};
    if (settings.useClips) {
      const urls = readJson<string[]>(path.join(dir, 'videos.json'), []).map((u) => ({ raw: u, d: decodeURIComponent(u) }));
      const res = (d: string) => Number((d.match(/\.(\d{3,4})\.mp4(?:$|\?)/) || [])[1] || 0);
      for (const cand of urls.filter((u) => /\.mp4(?:$|\?)/i.test(u.d)).sort((x, y) => res(y.d) - res(x.d)).slice(0, 6)) {
        const c = await fetchClip(cand.raw, path.join(dir, 'clips')).catch(() => null);
        if (c) { const name = path.basename(c.file); assets[name] = c.file; ctx.clips = [{ src: `${ASSET_ORIGIN}${name}`, seconds: c.seconds }]; break; }
      }
    }
    let placements: VoicePlacement[] = [];
    let lines: string[] = [];
    let vo: Awaited<ReturnType<typeof synthScript>> = [];
    if (settings.voiceEnabled) {
      lines = techVoiceScript(template as TechVideoKey, pack, variant);
      vo = await synthScript(lines, settings.voice || TECH_DEFAULT_VOICE, path.join(dir, 'voice'), PORT, (m) => console.warn('[GadgetSpace]', m));
      ctx.voice = { lines, seconds: vo.map((c) => c.seconds) };
      ctx.captions = settings.captions;
    }
    const built = buildTechVideo(template as TechVideoKey, ctx);
    placements = vo.map((c, i) => (c.file ? { file: c.file, at: built.voiceStarts[i] } : null)).filter((x): x is VoicePlacement => !!x);
    const out = path.join(dir, `video_${template}_${id}.mp4`);
    const r = await renderVideo(built.html, { duration: built.duration, coverTime: built.coverTime, outPath: out, musicSeed: seedOf(pack.id) + variant, musicBed: settings.musicBed, voice: placements, assets, onProgress });
    try {
      const phrase = pack.searchPhrases[variant % Math.max(1, Math.min(3, pack.searchPhrases.length))] || pack.keyword;
      await renderStill(buildTechVideoCover(ctx, fixCase(phrase), pack.shortName), { width: 1080, height: 1920, outPath: r.coverPath });
    } catch (e: any) { console.warn('[GadgetSpace] cover render failed, keeping the video frame:', e?.message || e); }
    console.log(`[GadgetSpace] Rendered ${template} video for ${pack.shortName}: ${built.duration.toFixed(1)}s, ${r.frames} frames in ${(r.renderMs / 1000).toFixed(1)}s, voice ${r.voiceLines}/${lines.length}${r.music ? `, music ${r.music}` : ''}`);
    return { id, kind, template, file: publicRel(out), cover: publicRel(r.coverPath), coverTime: built.coverTime, seconds: built.duration, copyIndex, boardKey, createdAt: new Date().toISOString() };
  }
  const html = buildTechImage(template as TechImageKey, ctx, imageHeadline(pack, template as TechImageKey, variant));
  const out = path.join(dir, `pin_${template}_${id}.jpg`);
  await renderStill(html, { width: 1000, height: 1500, outPath: out });
  return { id, kind, template, file: publicRel(out), copyIndex, boardKey, createdAt: new Date().toISOString() };
}

export interface CreateOptions { url: string; videoTemplates?: TechVideoKey[]; imageTemplates?: TechImageKey[]; autoSchedule?: boolean }

export async function runPipeline(job: Job, opts: CreateOptions): Promise<StoredTechPack> {
  const say = (step: string, pct: number) => { job.step = step; job.pct = pct; job.log.push(`${new Date().toLocaleTimeString()} ${step}`); };
  const settings = S.loadSettings();
  say('Reading the Amazon listing…', 3);
  const fullUrl = await resolveShort(opts.url.trim());
  const asin = extractAsin(fullUrl);
  const scraped = await scrape(asin ? `https://www.amazon.com/dp/${asin}` : fullUrl);
  const id = asin || slugify(scraped.productTitle);

  say('Writing the pin copy and checking every claim against the listing…', 12);
  const pack0 = await buildTechPack({ id, asin: asin || undefined, link: asin ? affiliateLink(asin) : (fixAmazonComUrl(fullUrl)?.url || fullUrl), product: scraped, aiCall });
  if (pack0.features.length < 2) throw new Error('The listing is too thin to make honest pins (fewer than 2 verifiable features). Pick another product.');
  const prev = loadPack(id);
  const pack: StoredTechPack = { ...pack0, url: fullUrl, imageCount: 0, assets: prev?.assets || [] };
  imageCache.delete(id);

  say('Downloading photos and cutting the product out of its white background…', 22);
  writeJson(path.join(productDir(id), 'videos.json'), (scraped.productVideos || []).slice(0, 10));
  const imgs = await imagesFor(pack, chooseImageUrls(scraped));
  pack.imageCount = imgs.length;
  if (!imgs.length) throw new Error('Could not download any product photos from the listing.');
  // A very light product (white plug, white earbuds) can lose white edges on a dark stage: keep it light.
  const hero = heroOf(imgs);
  if (hero?.light && TECH_PALETTES[pack.palette].dark) pack.palette = (seedOf(id) % 2 ? 'arctic' : 'sand') as TechPaletteKey;
  savePack(pack);

  const seed = seedOf(id) + pack.assets.length;
  const vts = opts.videoTemplates?.length ? opts.videoTemplates : S.chooseTemplates(Object.keys(TECH_VIDEO_TEMPLATES) as TechVideoKey[], settings.defaultVideoTemplates, seed);
  const its = opts.imageTemplates?.length ? opts.imageTemplates : S.chooseTemplates(availableImageTemplates(imgs), settings.defaultImageTemplates, seed + 1);
  const total = vts.length + its.length;
  let n = 0;
  for (const t of vts) {
    const base = 28 + Math.round((n / total) * 68);
    say(`Rendering video ${n + 1}/${total}: ${TECH_VIDEO_TEMPLATES[t].label}…`, base);
    pack.assets.push(await renderAsset(pack, 'video', t, n, (pct) => { job.pct = base + Math.round((pct / 100) * (68 / total)); }));
    savePack(pack);
    n++;
  }
  for (const t of its) {
    say(`Designing pin ${n + 1}/${total}: ${TECH_IMAGE_TEMPLATES[t].label}…`, 28 + Math.round((n / total) * 68));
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

export function scheduleAssets(pack: StoredTechPack, assetIds: string[], at?: Record<string, string>): S.QueueItem[] {
  const out: S.QueueItem[] = [];
  for (const aid of assetIds) {
    const a = pack.assets.find((x) => x.id === aid);
    if (!a || a.queueId) continue;
    const copy = pack.pins[a.copyIndex % pack.pins.length];
    const file = safeResolve(a.file);
    if (!file || !copy) continue;
    const used = S.loadQueue().map((i) => i.title);
    const title = techSeoTitle(pack, a.copyIndex, a.boardKey, used);
    const description = techSeoDescription(pack, a.copyIndex, title, a.boardKey, pack.link, S.loadSettings().linkInDescription);
    const item = S.enqueue({
      packId: pack.id, kind: a.kind, template: a.template, file, cover: a.cover ? safeResolve(a.cover) || undefined : undefined, coverTime: a.coverTime,
      title, description, altText: copy.altText, link: pack.link, boardKey: a.boardKey, at: at?.[aid],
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
  runInWorkspace(GADGET_WS, () => runPipeline(job, opts))
    .then((p) => { job.status = 'done'; job.packId = p.id; })
    .catch((e) => { job.status = 'error'; job.error = e?.message || String(e); job.log.push(`ERROR ${job.error}`); console.error('[GadgetSpace] pipeline error:', e?.message || e); });
  for (const [k, j] of jobs) if (Date.now() - j.startedAt > 6 * 3600_000) jobs.delete(k);
  return job;
}

// ── discovery + autopilot ───────────────────────────────────────────────────────────────────
/** Products people buy AND search for on Pinterest: rotating gadget searches + rising seasonal ones, best sellers first. */
export async function discoverTech(query?: string, page = 1) {
  const terms = query ? [query] : techDiscoveryTerms(new Date(), 6);
  const products: any[] = [];
  const errors: string[] = [];
  for (const term of terms) {
    try {
      const r = await searchAmazonProducts({ query: term, category: 'all', itemCount: 20, page });
      products.push(...r.products.map((p) => ({ ...p, searchedFor: term })));
    } catch (e: any) { errors.push(`${term}: ${e?.message || e}`); }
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
    const { products } = await discoverTech();
    // Demand first (Amazon sales rank), never two of one product type in a run, and types made a lot in the
    // last 10 days are pushed back: a varied feed reads as a curator, a repetitive one as spam.
    const recent = listPacks().filter((p) => Date.now() - new Date(p.createdAt).getTime() < 10 * 86_400_000);
    const recentTypes = new Map<string, number>();
    for (const p of recent) recentTypes.set(p.productType, (recentTypes.get(p.productType) || 0) + 1);
    const typeOf = (p: any) => techNoun(String(p.title || p.productTitle || ''));
    const ranked = products.filter((p) => !p.alreadyMade).map((p, i) => ({ p, score: i + 12 * (recentTypes.get(typeOf(p)) || 0) })).sort((a, b) => a.score - b.score).map((x) => x.p);
    const picks: any[] = [];
    for (const p of ranked) { if (picks.length >= count) break; if (!picks.some((x) => typeOf(x) === typeOf(p) && typeOf(p) !== 'gadget')) picks.push(p); }
    for (const p of picks) {
      const job = startJob({ url: p.canonicalUrl || `https://www.amazon.com/dp/${p.asin}`, autoSchedule: true });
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
  const fontCss = await getTechFontCss();
  const dir = wsBrandDir();
  fs.mkdirSync(dir, { recursive: true });
  const out: string[] = [];
  const pp = path.join(dir, 'profile_picture.png');
  await renderStill(buildTechProfilePicture(fontCss), { width: 1000, height: 1000, outPath: pp });
  out.push(pp);
  const imgs: TechImage[] = [];
  for (const p of listPacks().slice(0, 6)) { if (imgs.filter((i) => i.cutout).length >= 3) break; imgs.push(...(await imagesFor(p).catch(() => [] as TechImage[])).filter((i) => i.cutout).slice(0, 1)); }
  const cover = path.join(dir, 'profile_cover.jpg');
  await renderStill(buildTechProfileCover(fontCss, imgs), { width: 1920, height: 1080, outPath: cover });
  out.push(cover);
  const keys = Object.keys(TECH_PALETTES) as TechPaletteKey[];
  for (const [i, b] of GADGET_BOARDS.entries()) {
    const f = path.join(dir, `board_${b.key}.jpg`);
    await renderStill(buildTechBoardCover(fontCss, b.name, keys[i % keys.length]), { width: 1000, height: 1500, outPath: f });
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

/** First start: tech defaults (new account → earned pace from 5/day, male+female voices, Zernio publisher). */
function initWorkspace() {
  runInWorkspace(GADGET_WS, () => {
    if (!fs.existsSync(wsFile('settings.json'))) {
      S.saveSettings({
        publisher: 'zernio', autopublish: true, dailyCap: 'auto', accountStart: new Date().toISOString().slice(0, 10),
        voice: TECH_DEFAULT_VOICE, voiceEnabled: true, captions: true, qrCode: true, useClips: false, musicBed: true, linkInDescription: true,
        defaultVideoTemplates: 1, defaultImageTemplates: 2, oneProductPerDay: true, samePackGapMinutes: 60, minGapMinutes: 20,
        activeStart: '07:00', activeEnd: '23:00', autopilot: { enabled: true, perDay: 2 },
      });
    }
    if (!Z.loadZernio().accountId) Z.saveZernio({ accountId: GADGET_ZERNIO_ACCOUNT_ID, displayName: GADGET_BRAND.name, connectedAt: new Date().toISOString() });
    fs.mkdirSync(wsMusicDir(), { recursive: true });
  });
}

// ── routes ──────────────────────────────────────────────────────────────────────────────────
const wrap = (fn: (req: Request, res: Response) => Promise<any>) => (req: Request, res: Response) => {
  fn(req, res).catch((e) => { if (!res.headersSent) res.status(500).json({ error: e?.message || String(e) }); });
};

export function registerGadgetPinRoutes(app: Express, port: number) {
  PORT = port;
  initWorkspace();
  const r = express.Router();
  r.use(workspaceMiddleware(GADGET_WS));

  r.get('/status', wrap(async (_req, res) => {
    const q = S.loadQueue();
    const settings = S.loadSettings();
    let music: string[] = [];
    try { music = fs.readdirSync(wsMusicDir()).filter((f) => /\.(mp3|m4a|wav|aac|ogg)$/i.test(f)); } catch { /* none */ }
    res.json({
      brandKey: 'gadgetspace', brand: GADGET_BRAND, profileKit: GADGET_PROFILE_KIT, disclosure: GADGET_DISCLOSURE,
      publisher: 'zernio', ready: S.publisherReady(settings), guard: S.guardStatus(),
      zernio: { hasKey: !!Z.zernioKey(), keyEnv: Z.zernioKeyEnv(), expectedAccountId: GADGET_ZERNIO_ACCOUNT_ID, ...Z.loadZernio() },
      connected: false, sandbox: false, user: null, source: null, tokenExpiresAt: null, hasAppCreds: false, appId: '', redirectUri: '', scopes: [],
      settings, capToday: S.capForToday(settings), gapMinutes: S.effectiveGapMinutes(settings),
      queue: { scheduled: q.filter((i) => i.status === 'scheduled').length, published: q.filter((i) => i.status === 'published').length, failed: q.filter((i) => i.status === 'failed').length },
      musicFiles: music, musicDir: wsMusicDir(),
      themes: activeTechThemes().slice(0, 5).map((t) => ({ key: t.key, label: t.label, daysToPeak: t.daysToPeak, urgency: t.urgency, keywords: t.keywords, searches: t.searches })),
      videoTemplates: TECH_VIDEO_TEMPLATES, imageTemplates: TECH_IMAGE_TEMPLATES, voices: TECH_VOICES,
      boards: GADGET_BOARDS.map((b) => ({ key: b.key, name: b.name, description: b.description })), boardMap: S.loadBoardMap(),
    });
  }));

  r.post('/zernio/key', wrap(async (req, res) => {
    const apiKey = String(req.body?.apiKey || '').trim();
    if (!apiKey) return res.status(400).json({ error: 'Paste the Gadget Space Zernio API key' });
    const env = Z.zernioKeyEnv();
    const prev = process.env[env];
    process.env[env] = apiKey;
    let accounts: Z.ZAccount[];
    try { accounts = await Z.listPinterestAccounts(); } catch (e) { process.env[env] = prev || ''; throw e; }
    upsertEnv({ [env]: apiKey });
    const a = accounts.find((x) => x._id === GADGET_ZERNIO_ACCOUNT_ID) || (accounts.length === 1 ? accounts[0] : undefined);
    if (a) Z.saveZernio({ accountId: a._id, username: a.username, displayName: a.displayName, connectedAt: new Date().toISOString() });
    res.json({ ok: true, accounts, selected: Z.loadZernio().accountId || null, foundExpected: accounts.some((x) => x._id === GADGET_ZERNIO_ACCOUNT_ID) });
  }));
  r.get('/zernio/accounts', wrap(async (_req, res) => { res.json({ accounts: await Z.listPinterestAccounts(), selected: Z.loadZernio().accountId || null }); }));
  r.post('/zernio/account', wrap(async (req, res) => {
    const a = (await Z.listPinterestAccounts()).find((x) => x._id === req.body?.accountId);
    if (!a) return res.status(404).json({ error: 'That Pinterest account is not connected in this Zernio workspace' });
    Z.saveZernio({ accountId: a._id, username: a.username, displayName: a.displayName, connectedAt: new Date().toISOString() });
    res.json({ ok: true, account: a });
  }));
  r.post('/zernio/disconnect', wrap(async (_req, res) => { Z.saveZernio({}); res.json({ ok: true }); }));

  r.post('/voice/preview', wrap(async (req, res) => {
    const voice = String(req.body?.voice || TECH_DEFAULT_VOICE);
    const text = String(req.body?.text || "This little plug turns any lamp into a voice-controlled one. Tap the link on this pin to see it.").slice(0, 300);
    const [c] = await synthScript([text], voice, wsFile('voice_previews'), PORT, () => {});
    if (!c?.file) return res.status(502).json({ error: 'Voice preview failed (TTS service unreachable?)' });
    res.json({ file: publicRel(c.file), seconds: c.seconds });
  }));

  r.get('/guard', (_req, res) => { res.json(S.guardStatus()); });
  r.post('/guard/check', wrap(async (_req, res) => { res.json(await S.refreshAccountCheck()); }));
  r.post('/guard/resume', wrap(async (_req, res) => { S.resumeGuard(); res.json(await S.refreshAccountCheck()); }));

  r.post('/settings', wrap(async (req, res) => {
    const allowed: (keyof S.PinSettings)[] = ['samePackGapMinutes', 'activeStart', 'activeEnd', 'voiceEnabled', 'voice', 'captions', 'qrCode', 'useClips', 'linkInDescription', 'musicBed', 'handoffHours', 'autopublish', 'timezone', 'minGapMinutes', 'dailyCap', 'accountStart', 'autopilot', 'defaultVideoTemplates', 'defaultImageTemplates', 'oneProductPerDay'];
    const patch: any = {};
    for (const k of allowed) if (k in (req.body || {})) patch[k] = req.body[k];
    res.json(S.saveSettings(patch));
  }));

  r.post('/boards/setup', wrap(async (req, res) => {
    const keys: string[] = Array.isArray(req.body?.keys) && req.body.keys.length ? req.body.keys : GADGET_BOARDS.map((b) => b.key);
    res.json({ ok: true, boardMap: await S.ensureBoards(keys) });
  }));

  r.post('/create', wrap(async (req, res) => {
    const { url, videoTemplates, imageTemplates, autoSchedule } = req.body || {};
    if (!url || !/amazon\.|amzn\.|a\.co/i.test(String(url))) return res.status(400).json({ error: 'Paste an Amazon product link' });
    res.json({ jobId: startJob({ url: String(url), videoTemplates, imageTemplates, autoSchedule: !!autoSchedule }).id });
  }));
  r.get('/jobs/:id', (req, res) => { const j = jobs.get(req.params.id); if (!j) return res.status(404).json({ error: 'job not found' }); res.json(j); });

  r.get('/packs', (_req, res) => {
    const q = S.loadQueue();
    res.json({ packs: listPacks().map((p) => ({ ...p, assets: p.assets.map((a) => ({ ...a, queue: a.queueId ? q.find((i) => i.id === a.queueId) || null : null })) })) });
  });
  r.get('/packs/:id', (req, res) => { const p = loadPack(req.params.id); if (!p) return res.status(404).json({ error: 'not found' }); res.json(p); });
  r.put('/packs/:id', wrap(async (req, res) => {
    const p = loadPack(req.params.id);
    if (!p) return res.status(404).json({ error: 'not found' });
    const b = req.body || {};
    if (Array.isArray(b.pins)) p.pins = b.pins.map((x: any, i: number) => ({ ...p.pins[i], ...x }));
    if (Array.isArray(b.hooks)) p.hooks = b.hooks;
    if (typeof b.endLine === 'string') p.endLine = b.endLine;
    if (typeof b.shortName === 'string') p.shortName = b.shortName;
    if (typeof b.goodToKnow === 'string') p.goodToKnow = b.goodToKnow;
    if (typeof b.palette === 'string' && b.palette in TECH_PALETTES) p.palette = b.palette;
    if (Array.isArray(b.assets)) for (const upd of b.assets) {
      const a = p.assets.find((x) => x.id === upd.id);
      if (a && !a.queueId) { if (typeof upd.copyIndex === 'number') a.copyIndex = upd.copyIndex; if (upd.boardKey && gadgetBoardByKey(upd.boardKey)) a.boardKey = upd.boardKey; }
    }
    savePack(p);
    res.json(p);
  }));
  r.delete('/packs/:id', wrap(async (req, res) => {
    const root = wsProductsDir();
    const dir = path.join(root, req.params.id.replace(/[^a-zA-Z0-9_-]/g, '_'));
    for (const i of S.loadQueue()) if (i.packId === req.params.id && i.status === 'scheduled') S.removeItem(i.id);
    if (dir.startsWith(root + path.sep) && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    res.json({ ok: true });
  }));
  r.post('/packs/:id/render', wrap(async (req, res) => {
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
  r.delete('/packs/:id/assets/:assetId', wrap(async (req, res) => {
    const p = loadPack(req.params.id);
    if (!p) return res.status(404).json({ error: 'not found' });
    const a = p.assets.find((x) => x.id === req.params.assetId);
    if (a?.queueId) S.removeItem(a.queueId);
    p.assets = p.assets.filter((x) => x.id !== req.params.assetId);
    savePack(p);
    res.json({ ok: true });
  }));

  r.post('/schedule', wrap(async (req, res) => {
    const { packId, assetIds, at } = req.body || {};
    const p = loadPack(String(packId));
    if (!p) return res.status(404).json({ error: 'pack not found' });
    const ids: string[] = Array.isArray(assetIds) && assetIds.length ? assetIds : p.assets.filter((a) => !a.queueId).map((a) => a.id);
    res.json({ items: scheduleAssets(p, ids, at) });
  }));
  r.get('/queue', (_req, res) => {
    const packs = new Map(listPacks().map((p) => [p.id, p]));
    res.json({ items: S.loadQueue().sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)).map((i) => ({ ...i, productName: packs.get(i.packId)?.shortName || i.packId, boardName: gadgetBoardByKey(i.boardKey)?.name || i.boardKey, fileRel: i.file ? publicRel(i.file) : null, coverRel: i.cover ? publicRel(i.cover) : null })) });
  });
  r.post('/queue/compact', wrap(async (_req, res) => { res.json({ moved: S.compactSchedule() }); }));
  r.post('/queue/:id/publish', wrap(async (req, res) => { res.json(await S.publishItem(req.params.id, { now: true })); }));
  r.patch('/queue/:id', wrap(async (req, res) => {
    const allowed = ['scheduledAt', 'title', 'description', 'altText', 'boardKey', 'status'] as const;
    const patch: any = {};
    for (const k of allowed) if (k in (req.body || {})) patch[k] = req.body[k];
    if (patch.status && !['scheduled', 'paused'].includes(patch.status)) delete patch.status;
    const it = S.updateItem(req.params.id, patch);
    if (!it) return res.status(404).json({ error: 'not found' });
    res.json(it);
  }));
  r.delete('/queue/:id', wrap(async (req, res) => {
    const item = S.loadQueue().find((i) => i.id === req.params.id);
    await S.cancelItem(req.params.id);
    if (item) { const p = loadPack(item.packId); const a = p?.assets.find((x) => x.queueId === item.id); if (p && a) { a.queueId = undefined; savePack(p); } }
    res.json({ ok: true });
  }));

  r.get('/discover', wrap(async (req, res) => {
    const q = typeof req.query.q === 'string' && req.query.q.trim() ? req.query.q.trim() : undefined;
    res.json(await discoverTech(q, Number(req.query.page) || 1));
  }));
  r.post('/autopilot/run', wrap(async (req, res) => {
    const count = Math.max(1, Math.min(6, Number(req.body?.count) || 2));
    runInWorkspace(GADGET_WS, () => runAutopilot(count)).then((m) => console.log(`[GadgetSpace] Autopilot made ${m.length} product(s): ${m.join(', ')}`)).catch((e) => console.warn('[GadgetSpace] Autopilot:', e?.message || e));
    res.json({ ok: true, started: count });
  }));

  r.post('/analytics/refresh', wrap(async (_req, res) => { const x = await S.refreshAnalytics(); res.json({ ...x, templates: S.templateScores(), account: null }); }));
  r.get('/analytics', (_req, res) => { res.json({ templates: S.templateScores(), pins: S.loadQueue().filter((i) => i.stats), account: null }); });

  r.post('/brand-kit', wrap(async (_req, res) => { res.json({ files: await buildBrandKit() }); }));
  r.get('/brand-kit', (_req, res) => {
    const dir = wsBrandDir();
    res.json({ files: fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.(png|jpg)$/.test(f)).map((f) => publicRel(path.join(dir, f))) : [] });
  });
  r.get('/file', (req, res) => {
    const abs = safeResolve(String(req.query.p || ''));
    if (!abs) return res.status(404).send('not found');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (req.query.download) res.setHeader('Content-Disposition', `attachment; filename="${path.basename(abs)}"`);
    res.sendFile(abs);
  });

  app.use('/api/gadget-pins', r);

  // ── background jobs (each runs inside the Gadget Space workspace) ──
  if (process.env.DISABLE_BACKGROUND_JOBS !== 'true') {
    const inWs = <T,>(fn: () => Promise<T>) => runInWorkspace(GADGET_WS, fn).catch((e: any) => console.warn('[GadgetSpace]', e?.message || e));
    // Stagger against BelleBliss's tick so the two never call Zernio in the same second.
    setTimeout(() => setInterval(() => { inWs(() => S.tick()); }, 60_000), 25_000);
    const refreshStats = () => inWs(async () => { if (S.publisherReady()) await S.refreshAnalytics(); });
    setTimeout(refreshStats, 12 * 60_000);
    setInterval(refreshStats, 6 * 3600_000);
    // Autopilot: once per local day, only once the account can actually publish, and never piling up.
    setInterval(() => inWs(async () => {
      const s = S.loadSettings();
      if (!s.autopilot.enabled || autopilotRunning || !S.publisherReady(s)) return;
      const today = S.localDayKey(new Date(), s.timezone);
      if (s.autopilot.lastRun && S.localDayKey(new Date(s.autopilot.lastRun), s.timezone) === today) return;
      const waiting = S.loadQueue().filter((i) => i.status === 'scheduled' || i.status === 'remote').length;
      if (waiting >= S.capForToday(s) * 3) { S.saveSettings({ autopilot: { ...s.autopilot, lastRun: new Date().toISOString() } }); return; }
      await runAutopilot(s.autopilot.perDay);
    }), 30 * 60_000);
  }
  console.log('[GadgetSpace] Pinterest studio routes ready at /api/gadget-pins/*');
}
