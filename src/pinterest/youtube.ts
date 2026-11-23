/**
 * BelleBliss Fashions on YouTube: every Pinterest video (9:16, 38-57 s) is also published as a Short.
 *
 * Publishing goes through Zernio (the same workspace that posts the pins). Zernio uploads with its
 * own verified Google app, so this channel needs NO Google Cloud project of ours. It never uses the
 * shared Gadget Verse project, so it cannot eat the 13 tech channels' quota, and it adds no extra
 * Cloud project (Google flagged "many projects acting as one" in Nov 2026).
 *
 * Flow:
 *   1. autoAdd: every rendered Pinterest video that is not in the YouTube queue yet gets a slot.
 *   2. Slots: `perDay` fixed US-Eastern peak times for Shorts; one product per day at most, so the
 *      two designs of a product go out on different days (two chances in the feed, no self-competition).
 *   3. Hand-off: an item is uploaded to Zernio up to `handoffHours` before its slot with scheduledFor;
 *      YouTube keeps it private and releases it at that time, so the PC may be off.
 *   4. Sync: post status + public URL, then views/likes for the studio.
 *
 * SEO (all from the pack, nothing invented): keyword-first title + #shorts; description opens with
 * the hook and the search phrase, lists the real listing details, styling ideas, sizes and colours,
 * the affiliate link + the QR hint (Shorts description links are not clickable), the Amazon
 * disclosure, then 3-5 hashtags (YouTube shows the first 3 above the title). Tags from the pin
 * keywords, category 26 (Howto & Style), one playlist per Pinterest board, a first comment that
 * invites replies.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { PIN_ROOT, readJson, writeJson, safeResolve, publicRel } from './store';
import { BRAND, DISCLOSURE, BANNED_WORDS, boardByKey } from './brand';
import { buyerInfo, type PinPack } from './copyEngine';
import * as Z from './zernio';
import { tzParts, zonedToUtc, localDayKey } from './scheduler';

const SETTINGS_FILE = path.join(PIN_ROOT, 'youtube.json');
const QUEUE_FILE = path.join(PIN_ROOT, 'youtube_queue.json');
const HOUR = 3600_000;

/** Ceiling on Shorts per day (new channel safety: YouTube limits fresh channels' API uploads). */
export const YT_MAX_PER_DAY = 6;

export interface YtSettings {
  enabled: boolean;
  /** Queue every Pinterest video automatically (new and existing). */
  autoAdd: boolean;
  perDay: number;
  timezone: string;
  handoffHours: number;
  accountId?: string;
  username?: string;
  displayName?: string;
  connectedAt?: string;
  /** Pinterest board key → YouTube playlist id (created on first use). */
  playlists: Record<string, string>;
  /** Uploads stop until this time (ISO) after an account problem or YouTube's upload limit. */
  pausedUntil?: string;
  pausedReason?: string;
}

export const DEFAULT_YT: YtSettings = { enabled: false, autoAdd: true, perDay: 3, timezone: 'America/New_York', handoffHours: 36, playlists: {} };

export function loadYt(): YtSettings {
  const s = { ...DEFAULT_YT, ...readJson<Partial<YtSettings>>(SETTINGS_FILE, {}) };
  s.perDay = Math.max(1, Math.min(YT_MAX_PER_DAY, Math.round(Number(s.perDay) || DEFAULT_YT.perDay)));
  s.handoffHours = Math.max(1, Math.min(72, Number(s.handoffHours) || DEFAULT_YT.handoffHours));
  s.playlists = s.playlists || {};
  return s;
}
export function saveYt(patch: Partial<YtSettings>): YtSettings {
  const next = { ...loadYt(), ...patch };
  writeJson(SETTINGS_FILE, next);
  return loadYt();
}
export function ytReady(s = loadYt()): boolean { return !!Z.zernioKey() && !!s.accountId; }

export type YtStatus = 'scheduled' | 'uploading' | 'remote' | 'published' | 'failed' | 'skipped';
export interface YtItem {
  id: string;
  packId: string;
  assetId: string;
  file: string;
  title: string;
  description: string;
  tags: string[];
  boardKey: string;
  firstComment: string;
  scheduledAt: string;
  status: YtStatus;
  attempts: number;
  error?: string;
  postId?: string;
  url?: string;
  publishedAt?: string;
  stats?: { views: number; likes: number; comments: number };
  statsAt?: string;
  createdAt: string;
}

export function loadYtQueue(): YtItem[] { return readJson<YtItem[]>(QUEUE_FILE, []); }
function saveYtQueue(q: YtItem[]): void { writeJson(QUEUE_FILE, q); }
function patchItem(id: string, patch: Partial<YtItem>): YtItem | null {
  const q = loadYtQueue();
  const i = q.find((x) => x.id === id);
  if (!i) return null;
  Object.assign(i, patch);
  saveYtQueue(q);
  return i;
}

// ── SEO copy ─────────────────────────────────────────────────────────────────────────────────
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const noBanned = (s: string) => !BANNED_WORDS.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(s));
const sentence = (s: string) => { const t = clean(s); return /[.!?]$/.test(t) ? t : `${t}.`; };
const cap1 = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** "4#burnt Orange", "P-black-2" → "Burnt Orange", "Black" (deduped). */
export function cleanColors(raw: string[] = []): string[] {
  const out: string[] = [];
  for (const r of raw) {
    const c = clean(String(r).replace(/^[A-Z0-9]{1,3}[#-]/i, '').replace(/[-_ ]\d+$/, '').replace(/[-_]+/g, ' '))
      .toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase());
    if (c.length < 3 || c.length > 28 || /^\d+$/.test(c)) continue;
    if (!out.some((o) => o.toLowerCase() === c.toLowerCase())) out.push(c);
  }
  return out;
}

export function sanitizeTags(input: string[], budget = 450): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let used = 0;
  for (const r of input) {
    const t = clean(String(r ?? '').replace(/[<>"#,]/g, ' ')).slice(0, 60);
    if (t.length < 2 || seen.has(t.toLowerCase())) continue;
    const cost = t.length + (/\s/.test(t) ? 2 : 0) + (out.length ? 1 : 0);
    if (used + cost > budget) continue;
    seen.add(t.toLowerCase());
    out.push(t);
    used += cost;
  }
  return out;
}

const END_NOUNS = /\b(look|night|wedding|day|days|party|office|work|brunch|date|weekend|dinner|trip|vacation|event|occasion|outfit|events|season|nights|evening|errands|travel)$/i;
/** Overlay lines were clipped to fit the video; drop a dangling "… for a soft, elegant" tail. */
export function finishLine(line: string): string {
  let t = clean(line).replace(/[.,;:]+$/, '');
  const m = t.match(/^(.{12,})\s+for\s+((?:\S+\s*){1,3})$/i);
  if (m && !END_NOUNS.test(t)) t = m[1].replace(/[,;]+$/, '');
  return t.replace(/\s+(?:a|an|the|and|with|for|to|of|in)$/i, '');
}

function hashtagify(s: string): string { return `#${s.toLowerCase().replace(/[^a-z0-9]/g, '')}`; }

export interface YtCopy { title: string; description: string; tags: string[]; firstComment: string }

/**
 * YouTube copy for one video of a pack. `variant` = the asset's pin-copy index, so the two designs
 * of a product get different titles and lead with different hooks.
 */
export function buildYoutubeCopy(pack: PinPack, variant: number, boardKey: string, usedTitles: string[] = []): YtCopy {
  const pins = pack.pins.length ? pack.pins : [{ title: pack.shortName, description: '', altText: '', keywords: [] }];
  const used = new Set(usedTitles.map((t) => t.toLowerCase()));
  const strip = (t: string) => clean(t.replace(/\s*#shorts\b/i, ''));
  // Keyword-first titles from the pin copy (already grounded + banned-word checked), never repeated.
  let base = '';
  for (let k = 0; k < pins.length; k++) {
    const t = clean(pins[(variant + k) % pins.length].title || '');
    if (t && noBanned(t) && !used.has(`${t} #shorts`.toLowerCase())) { base = t; break; }
  }
  if (!base) base = `${pack.shortName} Outfit Ideas ${variant + 1}`;
  const title = `${base.length > 92 ? base.slice(0, 92).replace(/\s+\S*$/, '') : base} #shorts`;

  const info = buyerInfo(pack);
  const board = boardByKey(boardKey);
  const hook = pack.hooks.length ? pack.hooks[variant % pack.hooks.length] : '';
  const kw = pins[variant % pins.length].keywords?.[0] || `${pack.productType} outfit ideas`;
  const colors = cleanColors(info.colors);
  const lines: string[] = [];
  const h = clean(hook.replace(/^POV:\s*/i, '')).replace(/[.!]+$/, '');
  const isQ = /\?$/.test(h) || /^(do|does|is|are|can|could|need|want|looking for|ever|who|what|how|why|tired|still)\b/i.test(h);
  const intro = `this ${pack.shortName.toLowerCase()} is the one to see`;
  lines.push(h ? `${cap1(h.replace(/\?$/, ''))}${isQ ? '?' : '.'} ${cap1(intro)}.` : `${cap1(intro)}.`);
  lines.push(sentence(`${cap1(kw)}: how it looks, what it's made of and how to wear it`));
  lines.push('');
  const details = pack.details.filter((d) => d.headline && d.sub).slice(0, 4);
  if (details.length) {
    lines.push('✨ What you should know');
    for (const d of details) lines.push(`• ${clean(d.headline)}: ${clean(d.sub).replace(/\.$/, '')}`);
    lines.push('');
  }
  if (pack.styling.length) {
    lines.push('👗 How to style it');
    for (const s of pack.styling.slice(0, 3)) lines.push(`• ${clean(s.occasion)}: ${finishLine(s.line)}`);
    lines.push('');
  }
  const fitBits: string[] = [];
  if (info.sizeRange) fitBits.push(`📏 Sizes ${info.sizeRange.replace(/\s*–\s*/, ' to ')}`);
  if (info.fitHeadline && !/size (guide|chart)|^sizes?$/i.test(info.fitHeadline)) fitBits.push(info.fitHeadline);
  if (fitBits.length) lines.push(fitBits.join(' · '));
  if (colors.length) lines.push(`🎨 ${colors.length} colours, including ${colors.slice(0, 5).join(', ')}`);
  if (info.forYou.length) lines.push(`💕 For you if: ${info.forYou.slice(0, 3).map((x) => x.replace(/^you\s+/i, '').replace(/\.$/, '').toLowerCase()).join(' · ')}`);
  if (info.goodToKnow) lines.push(`📝 Good to know: ${info.goodToKnow.replace(/\.$/, '')}`);
  if (fitBits.length || colors.length || info.forYou.length || info.goodToKnow) lines.push('');
  lines.push(`🛍️ Shop this exact piece on Amazon: ${pack.link}`);
  lines.push('Links in Shorts are not tappable, so scan the QR code at the end of the video, or copy the link above.');
  lines.push('');
  lines.push(`New everyday outfit ideas from ${BRAND.name} every day. Subscribe so you never miss a find.`);
  lines.push('');
  const tagWords = [pack.productType, 'outfit ideas', 'amazon fashion'].map(hashtagify);
  const extra = (pack.hashtags || []).map((h) => hashtagify(h)).filter((h) => h.length > 3 && !tagWords.includes(h));
  // First three hashtags show above the title: brand niche first, then the product. ≤ 6 total (15+ voids them all).
  lines.push(['#womensfashion', ...tagWords, ...extra].filter((h, i, a) => a.indexOf(h) === i).slice(0, 5).join(' '));
  lines.push(DISCLOSURE.replace(/\s*#CommissionsEarned/, ''));
  const description = lines.join('\n').replace(/\n{3,}/g, '\n\n').slice(0, 4900);

  const keywords = pack.pins.flatMap((p) => p.keywords || []);
  const tags = sanitizeTags([
    ...keywords, pack.shortName, pack.productType, `${pack.productType} outfit`, `how to style ${pack.productType}`,
    board?.name || '', 'outfit ideas for women', 'womens fashion', 'amazon fashion finds', 'amazon fashion', 'fashion shorts',
    'outfit inspo', BRAND.name, 'bellebliss',
  ].filter(Boolean));

  const firstComment = colors.length >= 2
    ? `Which colour would you pick: ${colors[0]} or ${colors[1]}? 💕 Shop it here: ${pack.link}`
    : `Would you wear this for ${(pack.styling[0]?.occasion || 'everyday').toLowerCase()}? 💕 Shop it here: ${pack.link}`;
  return { title, description, tags, firstComment };
}

// ── schedule ─────────────────────────────────────────────────────────────────────────────────
/** US-Eastern times when Shorts views peak for this audience (lunch, after work, evening scroll). */
const SLOT_SETS: Record<number, string[]> = {
  1: ['19:30'],
  2: ['12:30', '19:30'],
  3: ['12:00', '17:00', '20:00'],
  4: ['11:00', '14:00', '17:30', '20:30'],
  5: ['09:30', '12:00', '15:00', '18:00', '20:30'],
  6: ['09:00', '11:30', '14:00', '16:30', '19:00', '21:00'],
};
export function slotTimes(perDay: number): string[] { return SLOT_SETS[Math.max(1, Math.min(YT_MAX_PER_DAY, perDay))]; }

const ACTIVE: YtStatus[] = ['scheduled', 'uploading', 'remote', 'published'];

/** Next free slot: one item per slot, ≤ perDay per local day, one product per day. */
export function findYtSlot(q: YtItem[], packId: string, s = loadYt(), notBefore = Date.now() + 20 * 60_000): Date {
  const live = q.filter((i) => ACTIVE.includes(i.status));
  const taken = new Set(live.map((i) => new Date(i.scheduledAt).getTime()));
  const times = slotTimes(s.perDay).map((t) => t.split(':').map(Number));
  const start = tzParts(new Date(notBefore), s.timezone);
  for (let d = 0; d < 400; d++) {
    const day = new Date(Date.UTC(start.y, start.m - 1, start.d + d, 12));
    const dayKey = localDayKey(zonedToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), 12, 0, s.timezone), s.timezone);
    const sameDay = live.filter((i) => localDayKey(new Date(i.scheduledAt), s.timezone) === dayKey);
    if (sameDay.length >= s.perDay || sameDay.some((i) => i.packId === packId)) continue;
    for (const [h, m] of times) {
      const t = zonedToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), h, m, s.timezone);
      if (t.getTime() < notBefore || taken.has(t.getTime())) continue;
      return t;
    }
  }
  return new Date(notBefore);
}

interface PackLike extends PinPack { assets: { id: string; kind: string; file: string; copyIndex: number; boardKey: string; createdAt: string }[] }

export function enqueueVideo(pack: PackLike, assetId: string): YtItem | null {
  const a = pack.assets.find((x) => x.id === assetId && x.kind === 'video');
  if (!a) return null;
  const q = loadYtQueue();
  if (q.some((i) => i.assetId === assetId && i.status !== 'skipped')) return null;
  const file = safeResolve(a.file);
  if (!file || !fs.existsSync(file)) return null;
  const copy = buildYoutubeCopy(pack, a.copyIndex, a.boardKey, q.map((i) => i.title));
  const item: YtItem = {
    id: crypto.randomBytes(5).toString('hex'), packId: pack.id, assetId, file, ...copy, boardKey: a.boardKey,
    scheduledAt: findYtSlot(q, pack.id).toISOString(), status: 'scheduled', attempts: 0, createdAt: new Date().toISOString(),
  };
  q.push(item);
  saveYtQueue(q);
  return item;
}

/**
 * Queue every Pinterest video not on YouTube yet. Newest products first (they match the season),
 * alternating designs so one product's videos land on different days.
 */
export function autoAddAll(packs: PackLike[]): number {
  const have = new Set(loadYtQueue().filter((i) => i.status !== 'skipped').map((i) => i.assetId));
  const todo: { pack: PackLike; assetId: string; rank: number; t: string }[] = [];
  for (const p of packs) {
    const vids = p.assets.filter((a) => a.kind === 'video' && !have.has(a.id)).sort((x, y) => x.createdAt.localeCompare(y.createdAt));
    vids.forEach((a, rank) => todo.push({ pack: p, assetId: a.id, rank, t: p.assets.find((x) => x.kind === 'video')?.createdAt || a.createdAt }));
  }
  todo.sort((x, y) => x.rank - y.rank || y.t.localeCompare(x.t));
  let n = 0;
  for (const t of todo) if (enqueueVideo(t.pack, t.assetId)) n++;
  return n;
}

/** Re-plan every not-yet-uploaded item (after changing Shorts per day). */
export function replanYt(): number {
  const q = loadYtQueue();
  const keep = q.filter((i) => i.status !== 'scheduled');
  const todo = q.filter((i) => i.status === 'scheduled').sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const placed = [...keep];
  for (const i of todo) placed.push({ ...i, scheduledAt: findYtSlot(placed, i.packId).toISOString() });
  saveYtQueue(placed);
  return todo.length;
}

export function removeYtItem(id: string): boolean {
  const q = loadYtQueue();
  const i = q.find((x) => x.id === id);
  if (!i || !['scheduled', 'failed'].includes(i.status)) return false;
  i.status = 'skipped';
  saveYtQueue(q);
  return true;
}

// ── publishing ───────────────────────────────────────────────────────────────────────────────
async function playlistFor(boardKey: string, s: YtSettings): Promise<string | undefined> {
  if (!s.accountId) return undefined;
  if (s.playlists[boardKey]) return s.playlists[boardKey];
  const board = boardByKey(boardKey);
  if (!board) return undefined;
  try {
    const existing = (await Z.listYoutubePlaylists(s.accountId)).find((p) => p.title.toLowerCase() === board.name.toLowerCase());
    const pl = existing || await Z.createYoutubePlaylist(s.accountId, board.name, `${board.description} New Shorts from ${BRAND.name} every day.`);
    if (!pl?.id) return undefined;
    saveYt({ playlists: { ...loadYt().playlists, [boardKey]: pl.id } });
    return pl.id;
  } catch (e: any) {
    console.warn(`[YouTube Shorts] playlist "${board.name}" unavailable: ${e?.message || e}`);
    return undefined; // a playlist is a bonus: never block the upload for it
  }
}

const UPLOAD_LIMIT_RE = /upload ?limit|uploadLimitExceeded|exceeded the number of videos/i;

export async function publishYtItem(id: string, opts: { now?: boolean } = {}): Promise<YtItem> {
  const s = loadYt();
  const item = loadYtQueue().find((i) => i.id === id);
  if (!item) throw new Error('Not in the YouTube queue');
  if (!['scheduled', 'failed'].includes(item.status)) throw new Error(`Already ${item.status}`);
  if (!ytReady(s)) throw new Error('Connect the BelleBliss YouTube channel first');
  if (!fs.existsSync(item.file)) { patchItem(id, { status: 'skipped', error: 'Video file was deleted' }); throw new Error('Video file was deleted'); }
  patchItem(id, { status: 'uploading', attempts: item.attempts + 1, error: undefined });
  try {
    const playlistId = await playlistFor(item.boardKey, s);
    const st = await Z.createYoutubePost({
      queueId: item.id, attempt: item.attempts + 1, accountId: s.accountId!, filePath: item.file, title: item.title,
      description: item.description, tags: item.tags, categoryId: '26', playlistId, firstComment: item.firstComment,
      scheduledFor: opts.now ? undefined : item.scheduledAt, timezone: s.timezone,
    });
    const published = st.status === 'published' || st.platformStatus === 'published';
    return patchItem(id, {
      status: published ? 'published' : 'remote', postId: st.postId, url: st.platformPostUrl,
      ...(published ? { publishedAt: new Date().toISOString() } : {}), ...(opts.now ? { scheduledAt: new Date().toISOString() } : {}),
    })!;
  } catch (e: any) {
    const msg = String(e?.message || e);
    const cat = e instanceof Z.ZernioError ? e.category : 'unknown';
    const attempts = item.attempts + 1;
    if (UPLOAD_LIMIT_RE.test(msg)) {
      saveYt({ pausedUntil: new Date(Date.now() + 24 * HOUR).toISOString(), pausedReason: 'YouTube upload limit reached for today' });
      patchItem(id, { status: 'scheduled', error: msg, scheduledAt: findYtSlot(loadYtQueue().filter((x) => x.id !== id), item.packId, s, Date.now() + 24 * HOUR).toISOString() });
    } else if (cat === 'auth_expired' || cat === 'account_issue') {
      saveYt({ pausedUntil: new Date(Date.now() + 6 * HOUR).toISOString(), pausedReason: msg });
      patchItem(id, { status: 'scheduled', error: msg });
    } else if (cat === 'user_content' || attempts >= 4) {
      patchItem(id, { status: 'failed', error: msg });
    } else {
      const wait = (e?.retryAfterSec ? e.retryAfterSec * 1000 : 0) || 30 * 60_000 * attempts;
      patchItem(id, { status: 'scheduled', error: msg, scheduledAt: findYtSlot(loadYtQueue().filter((x) => x.id !== id), item.packId, s, Date.now() + wait).toISOString() });
    }
    throw e;
  }
}

export async function syncYtRemote(max = 6): Promise<number> {
  const q = loadYtQueue().filter((i) => i.status === 'remote' && i.postId).slice(0, max);
  let n = 0;
  for (const i of q) {
    try {
      const st = await Z.getPost(i.postId!, 'youtube');
      if (st.status === 'published' || st.platformStatus === 'published') { patchItem(i.id, { status: 'published', url: st.platformPostUrl || i.url, publishedAt: new Date().toISOString() }); n++; }
      else if (st.status === 'failed' || st.platformStatus === 'failed') {
        const msg = st.error || 'YouTube publishing failed';
        if (UPLOAD_LIMIT_RE.test(msg)) saveYt({ pausedUntil: new Date(Date.now() + 24 * HOUR).toISOString(), pausedReason: 'YouTube upload limit reached for today' });
        patchItem(i.id, { status: i.attempts >= 4 ? 'failed' : 'scheduled', error: msg, scheduledAt: findYtSlot(loadYtQueue().filter((x) => x.id !== i.id), i.packId, loadYt(), Date.now() + 2 * HOUR).toISOString() });
      }
    } catch { /* next tick */ }
  }
  return n;
}

export async function refreshYtStats(max = 30): Promise<number> {
  const q = loadYtQueue().filter((i) => i.status === 'published' && i.postId)
    .sort((a, b) => (a.statsAt || '').localeCompare(b.statsAt || '')).slice(0, max);
  let n = 0;
  for (const i of q) {
    const st = await Z.youtubePostStats(i.postId!);
    if (st) { patchItem(i.id, { stats: st, statsAt: new Date().toISOString() }); n++; }
  }
  return n;
}

let ticking = false;
/** Called every minute by the studio: queue new videos, hand off due items, sync statuses. */
export async function ytTick(packs: () => PackLike[]): Promise<void> {
  const s = loadYt();
  if (!s.enabled || !ytReady(s) || ticking) return;
  ticking = true;
  try {
    if (s.autoAdd) autoAddAll(packs());
    await syncYtRemote();
    if (s.pausedUntil && new Date(s.pausedUntil).getTime() > Date.now()) return;
    if (s.pausedUntil) saveYt({ pausedUntil: undefined, pausedReason: undefined });
    const now = Date.now();
    // Missed slots (PC was off): anything > 2 h late moves to the next free slot instead of bursting.
    const q = loadYtQueue();
    let moved = false;
    for (const i of q) {
      if (i.status === 'scheduled' && new Date(i.scheduledAt).getTime() < now - 2 * HOUR) {
        i.scheduledAt = findYtSlot(q.filter((x) => x.id !== i.id), i.packId, s).toISOString();
        moved = true;
      }
    }
    if (moved) saveYtQueue(q);
    const due = loadYtQueue().filter((i) => i.status === 'scheduled' && new Date(i.scheduledAt).getTime() <= now + s.handoffHours * HOUR)
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)).slice(0, 2);
    for (const i of due) {
      try { await publishYtItem(i.id); }
      catch (e: any) { console.warn(`[YouTube Shorts] ${i.title}: ${e?.message || e}`); if (loadYt().pausedUntil) break; }
    }
  } finally { ticking = false; }
}

export function ytStatus() {
  const s = loadYt();
  const q = loadYtQueue();
  const dayKey = localDayKey(new Date(), s.timezone);
  const count = (st: YtStatus) => q.filter((i) => i.status === st).length;
  const published = q.filter((i) => i.status === 'published');
  return {
    settings: s, ready: ytReady(s), hasZernioKey: !!Z.zernioKey(), slots: slotTimes(s.perDay), maxPerDay: YT_MAX_PER_DAY,
    counts: { scheduled: count('scheduled'), remote: count('remote') + count('uploading'), published: published.length, failed: count('failed') },
    today: q.filter((i) => ACTIVE.includes(i.status) && localDayKey(new Date(i.scheduledAt), s.timezone) === dayKey).length,
    views: published.reduce((a, i) => a + (i.stats?.views || 0), 0),
    lastPlannedAt: q.filter((i) => i.status === 'scheduled').map((i) => i.scheduledAt).sort().pop() || null,
    items: q.filter((i) => i.status !== 'skipped').sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
      .filter((i, _, arr) => i.status !== 'published' || arr.filter((x) => x.status === 'published').slice(-15).includes(i)).slice(0, 60)
      .map((i) => { const cover = i.file.replace(/\.mp4$/, '_cover.jpg'); return { ...i, file: undefined, coverRel: fs.existsSync(cover) ? publicRel(cover) : null }; }),
  };
}
