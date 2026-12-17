/**
 * Zernio publisher (zernio.com, unified social posting API; free plan covers 2 connected accounts).
 *
 * You connect Pinterest once in the Zernio dashboard and paste a Zernio API key here, so there's no
 * Pinterest developer approval to wait for. Flow per pin:
 *   POST /v1/media/presign → PUT file to uploadUrl → POST /v1/posts (platform "pinterest", boardId,
 *   title, link, coverImageUrl) with scheduledFor (Zernio posts it at that time) or publishNow.
 * Status is synced with GET /v1/posts/{id}; stats with GET /v1/analytics?postId=…
 *
 * Limits this client respects (docs.zernio.com/guides/rate-limits + openapi.json, checked 2026-11-13):
 *  - API requests: 60/min per team on the free plan (sliding window). We self-limit to 40/min.
 *  - 429 → wait Retry-After. Account cooldowns also answer 429 (with a long wait): surfaced, not retried.
 *  - Publishing: 25 posts/hour and 25 Pinterest posts/day per account (enforced in scheduler.ts).
 *  - Account cooldown: one `user_abuse` failure, or 10+ failed posts in an hour, blocks the account
 *    10→20→40… min (≤24 h) and FAILS pending posts scheduled inside it (handled in scheduler.ts).
 *  - Duplicate content+media to one account within 24 h → 409 with existingPostId (we adopt it).
 *  - Idempotency-Key: same key replays the first answer for 24 h, so every attempt gets its own key.
 *  - Presigned upload URL lives 1 h; uploaded temp media auto-deletes after 7 days.
 *  - POST /v1/posts can answer 207 (created, but the platform failed): always check post.status.
 */
import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { readJson, writeJson, wsFile, ws } from './store';

const BASE = process.env.ZERNIO_BASE_URL || 'https://zernio.com/api/v1'; // override only for tests
const MAX_REQ_PER_MIN = 40;

export interface ZernioConf { accountId?: string; username?: string; displayName?: string; connectedAt?: string }

// Each brand workspace has its own Zernio login → its own API key (.env) and account file.
export function loadZernio(): ZernioConf { return readJson<ZernioConf>(wsFile('zernio.json'), {}); }
export function saveZernio(c: ZernioConf): void { writeJson(wsFile('zernio.json'), c); }
export function zernioKeyEnv(): string { return ws().zernioKeyEnv; }
export function zernioKey(): string { return (process.env[ws().zernioKeyEnv] || '').trim(); }
export function zernioReady(): boolean { return !!zernioKey() && !!loadZernio().accountId; }

export type ErrorCategory = 'auth_expired' | 'user_content' | 'user_abuse' | 'account_issue' | 'platform_rejected' | 'platform_error'
  | 'platform_rate_limit' | 'quota_exhausted' | 'system_error' | 'unknown' | 'preflight' | 'network';

/** A Zernio failure with enough detail for the scheduler to decide: retry, reschedule, pause or give up. */
export class ZernioError extends Error {
  status?: number;
  code?: string;
  category: ErrorCategory;
  retryAfterSec?: number;
  existingPostId?: string;
  postId?: string;
  constructor(message: string, o: Partial<ZernioError> = {}) {
    super(message);
    this.name = 'ZernioError';
    Object.assign(this, o);
    this.category = o.category || 'unknown';
  }
}

// ── request pacing (sliding window) ──────────────────────────────────────────────────────────
// One window per API key: each Zernio team has its own request limit.
const stampsByKey = new Map<string, number[]>();
async function pace(key: string): Promise<void> {
  if (!stampsByKey.has(key)) stampsByKey.set(key, []);
  const stamps = stampsByKey.get(key)!;
  for (;;) {
    const now = Date.now();
    while (stamps.length && now - stamps[0] > 60_000) stamps.shift();
    if (stamps.length < MAX_REQ_PER_MIN) { stamps.push(now); return; }
    await new Promise((r) => setTimeout(r, 60_000 - (now - stamps[0]) + 50));
  }
}

function categoryFromHttp(status: number | undefined, code?: string): ErrorCategory {
  if (status === 401 || code === 'invalid_credentials' || code === 'missing_credentials') return 'auth_expired';
  if (status === 403 || status === 402 || code === 'ads_connection_required' || code === 'ACCOUNT_DISCONNECTED') return 'account_issue';
  if (status === 400 || status === 422) return 'user_content';
  if (status === 429) return 'platform_rate_limit';
  if (status && status >= 500) return 'platform_error';
  return status ? 'unknown' : 'network';
}

function toError(e: any, method: string, p: string): ZernioError {
  const res = e?.response;
  const d = res?.data || {};
  const status: number | undefined = res?.status;
  const retryAfter = Number(res?.headers?.['retry-after']) || Number(d?.details?.retryAfterSeconds) || undefined;
  const msg = d.error || d.message || e?.message || String(e);
  return new ZernioError(`Zernio ${method} ${p} failed: ${status ? `${status} ` : ''}${msg}${d.code ? ` (${d.code})` : ''}`, {
    status, code: d.code, category: categoryFromHttp(status, d.code), retryAfterSec: retryAfter, existingPostId: d.existingPostId,
  });
}

async function z<T = any>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', p: string, body?: unknown, params?: Record<string, any>, idem?: string): Promise<{ data: T; status: number }> {
  const key = zernioKey();
  if (!key) throw new ZernioError(`${ws().zernioKeyEnv} is missing. Paste the ${ws().label} Zernio API key in Connect & brand.`, { category: 'auth_expired' });
  let last: ZernioError | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    await pace(key);
    try {
      const r = await axios.request({
        method, url: `${BASE}${p}`, data: body, params, timeout: 90_000,
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(idem ? { 'Idempotency-Key': idem } : {}) },
      });
      return { data: r.data as T, status: r.status };
    } catch (e: any) {
      last = toError(e, method, p);
      const st = last.status;
      // Short waits (request window, brief platform hiccup): retry here. Long waits = account cooldown → caller decides.
      if (st === 429 && (last.retryAfterSec ?? 5) <= 90) { await new Promise((r) => setTimeout(r, ((last!.retryAfterSec ?? 5) + 1) * 1000)); continue; }
      if (st === 429) throw last;
      // 503 / timeouts on a write may have completed: only GETs are retried blindly; POSTs rely on Idempotency-Key.
      if ((st && st >= 500) || !st) {
        if (method === 'GET' || idem) { await new Promise((r) => setTimeout(r, 3000 * (attempt + 1) ** 2)); continue; }
      }
      throw last;
    }
  }
  throw last || new ZernioError(`Zernio ${method} ${p} failed after retries`, { category: 'platform_error' });
}

export interface ZAccount { _id: string; platform: string; username?: string; displayName?: string; isActive?: boolean; rateLimitedUntil?: string | null }

export async function listPinterestAccounts(): Promise<ZAccount[]> {
  const { data } = await z<any>('GET', '/accounts');
  return (data.accounts || []).filter((a: ZAccount) => a.platform === 'pinterest');
}

export interface AccountState { ok: boolean; canPost: boolean; needsReconnect: boolean; cooldownUntil?: string; issues: string[]; checkedAt: string }

/** Can this account post right now? (connection health + publishing cooldown) */
export async function accountState(): Promise<AccountState> {
  const accountId = loadZernio().accountId;
  const issues: string[] = [];
  let canPost = true;
  let needsReconnect = false;
  let cooldownUntil: string | undefined;
  const accounts = await listPinterestAccounts();
  const acc = accounts.find((a) => a._id === accountId);
  if (!acc) return { ok: false, canPost: false, needsReconnect: true, issues: ['The selected Pinterest account is no longer connected in Zernio'], checkedAt: new Date().toISOString() };
  if (acc.isActive === false) { canPost = false; needsReconnect = true; issues.push('Account is inactive in Zernio (reconnect it there)'); }
  if (acc.rateLimitedUntil && new Date(acc.rateLimitedUntil).getTime() > Date.now()) { canPost = false; cooldownUntil = acc.rateLimitedUntil; issues.push(`Zernio publishing cooldown until ${acc.rateLimitedUntil}`); }
  try {
    const { data } = await z<any>('GET', '/accounts/health', undefined, { platform: 'pinterest' });
    const h = (data.accounts || []).find((a: any) => a.accountId === accountId);
    if (h) {
      if (h.canPost === false) canPost = false;
      if (h.needsReconnect) { needsReconnect = true; canPost = false; }
      for (const i of h.issues || []) issues.push(typeof i === 'string' ? i : i?.message || JSON.stringify(i));
    }
  } catch { /* health is advisory; the accounts read above is authoritative */ }
  return { ok: canPost && !needsReconnect, canPost, needsReconnect, cooldownUntil, issues, checkedAt: new Date().toISOString() };
}

export async function listBoards(accountId: string): Promise<{ id: string; name: string }[]> {
  const { data } = await z<any>('GET', `/accounts/${accountId}/pinterest-boards`);
  return data.boards || [];
}

export async function createBoard(accountId: string, name: string, description: string): Promise<{ id: string; name: string }> {
  const { data } = await z<any>('POST', `/accounts/${accountId}/pinterest-boards`, { name, description: description.slice(0, 500), privacy: 'PUBLIC' }, undefined, `${ws().tag}-board-${accountId}-${name}`);
  return data.board || data;
}

export async function uploadFile(filePath: string, contentType: string): Promise<string> {
  const size = fs.statSync(filePath).size;
  const { data: pre } = await z<any>('POST', '/media/presign', { filename: path.basename(filePath), contentType, size });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const put = await fetch(pre.uploadUrl, { method: 'PUT', body: fs.readFileSync(filePath), headers: { 'Content-Type': contentType } });
      if (put.ok) return pre.publicUrl;
      if (put.status < 500) throw new ZernioError(`Upload to Zernio storage refused: HTTP ${put.status} ${(await put.text()).slice(0, 200)}`, { category: 'user_content', status: put.status });
    } catch (e: any) {
      if (e instanceof ZernioError) throw e;
    }
    await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
  }
  throw new ZernioError('Upload to Zernio storage failed after 3 tries (network).', { category: 'network' });
}

export interface ZPinInput {
  queueId: string;
  attempt: number;       // part of the Idempotency-Key: a new attempt must not replay the last answer
  boardId: string;
  title: string;
  description: string;
  link: string;
  altText: string;
  kind: 'video' | 'image';
  filePath: string;
  coverPath?: string;
  coverTime?: number;
  scheduledFor?: string; // ISO; omitted = publish now
  timezone: string;
}

export interface ZPostState {
  postId: string; status: string; platformStatus?: string; platformPostId?: string; platformPostUrl?: string;
  error?: string; errorCategory?: ErrorCategory; errorSource?: string;
}

function stateOf(post: any, platform = 'pinterest'): ZPostState {
  const pl = (post?.platforms || []).find((p: any) => p.platform === platform) || post?.platforms?.[0] || {};
  return {
    postId: post?._id,
    status: post?.status,
    platformStatus: pl.status,
    platformPostId: pl.platformPostId || undefined,
    platformPostUrl: pl.platformPostUrl || undefined,
    error: pl.errorMessage || undefined,
    errorCategory: pl.errorCategory || undefined,
    errorSource: pl.errorSource || undefined,
  };
}

export async function createPinPost(p: ZPinInput): Promise<ZPostState> {
  const conf = loadZernio();
  if (!conf.accountId) throw new ZernioError('Pick your Pinterest account in Connect & brand (Zernio).', { category: 'account_issue' });
  const mediaUrl = await uploadFile(p.filePath, p.kind === 'video' ? 'video/mp4' : 'image/jpeg');
  const psd: Record<string, unknown> = { title: p.title.slice(0, 100), boardId: p.boardId, link: p.link };
  if (p.kind === 'video') {
    if (p.coverPath && fs.existsSync(p.coverPath)) psd.coverImageUrl = await uploadFile(p.coverPath, 'image/jpeg');
    else psd.coverImageKeyFrameTime = Math.round(p.coverTime ?? 1);
  }
  const body: Record<string, unknown> = {
    content: p.description.slice(0, 800),
    mediaItems: [{ type: p.kind, url: mediaUrl, ...(p.kind === 'image' ? { altText: p.altText.slice(0, 500) } : {}) }],
    platforms: [{ platform: 'pinterest', accountId: conf.accountId, platformSpecificData: psd }],
    timezone: p.timezone,
    tags: [ws().tag],
  };
  if (p.scheduledFor && new Date(p.scheduledFor).getTime() > Date.now() + 2 * 60_000) body.scheduledFor = p.scheduledFor;
  else body.publishNow = true;
  try {
    const { data, status } = await z<any>('POST', '/posts', body, undefined, `${ws().tag}-${p.queueId}-a${p.attempt}`);
    const st = stateOf(data.post || data);
    // 207 = created, but Pinterest rejected it right away (publishNow). Surface as a failure with its category.
    if (status === 207 || st.status === 'failed' || st.platformStatus === 'failed') {
      throw new ZernioError(`Pinterest rejected the pin: ${st.error || data.error || 'publishing failed'}`, { category: st.errorCategory || 'unknown', postId: st.postId, status });
    }
    return st;
  } catch (e: any) {
    // Same content+media already scheduled/posted on this account in the last 24 h → adopt that post, don't fail.
    if (e instanceof ZernioError && e.status === 409 && e.existingPostId) return getPost(e.existingPostId);
    throw e;
  }
}

export async function getPost(postId: string, platform = 'pinterest'): Promise<ZPostState> {
  const { data } = await z<any>('GET', `/posts/${postId}`);
  return stateOf(data.post || data, platform);
}

// ── YouTube (BelleBliss Fashions channel, connected in the same Zernio workspace) ──────────────
// Zernio uploads through its own verified Google app, so this channel needs no Google Cloud project
// of ours and never touches the quota of the 13 tech channels. Free plan: 2 connected accounts in
// total (Pinterest + this YouTube channel). A 9:16 video ≤ 3 min becomes a Short automatically.

export interface ZAccountFull extends ZAccount { profileId?: string | { _id?: string } }

export async function listAccounts(platform?: string): Promise<ZAccountFull[]> {
  const { data } = await z<any>('GET', '/accounts');
  return (data.accounts || []).filter((a: ZAccount) => !platform || a.platform === platform);
}

/** Zernio profile the Pinterest account lives in (a new YouTube connection joins the same profile). */
export async function defaultProfileId(): Promise<string | null> {
  const all = await listAccounts();
  const pin = all.find((a) => a._id === loadZernio().accountId) || all[0];
  const p = pin?.profileId;
  if (typeof p === 'string') return p;
  if (p && typeof p === 'object' && p._id) return p._id;
  try {
    const { data } = await z<any>('GET', '/profiles');
    return data?.profiles?.[0]?._id || null;
  } catch { return null; }
}

/** Google sign-in link for connecting a YouTube channel to Zernio (user picks the channel there). */
export async function youtubeConnectUrl(redirectUrl?: string): Promise<string> {
  const profileId = await defaultProfileId();
  if (!profileId) throw new ZernioError('Could not find your Zernio profile. Connect YouTube in the Zernio dashboard instead (Accounts → Connect → YouTube).', { category: 'account_issue' });
  const { data } = await z<any>('GET', '/connect/youtube', undefined, { profileId, ...(redirectUrl ? { redirect_url: redirectUrl } : {}) });
  if (!data?.authUrl) throw new ZernioError('Zernio did not return a YouTube sign-in link.', { category: 'platform_error' });
  return data.authUrl;
}

export async function youtubeAccountState(accountId: string): Promise<AccountState> {
  const issues: string[] = [];
  let canPost = true;
  let needsReconnect = false;
  const acc = (await listAccounts('youtube')).find((a) => a._id === accountId);
  if (!acc) return { ok: false, canPost: false, needsReconnect: true, issues: ['The BelleBliss YouTube channel is no longer connected in Zernio'], checkedAt: new Date().toISOString() };
  if (acc.isActive === false) { canPost = false; needsReconnect = true; issues.push('YouTube account is inactive in Zernio (reconnect it there)'); }
  try {
    const { data } = await z<any>('GET', '/accounts/health', undefined, { platform: 'youtube' });
    const h = (data.accounts || []).find((a: any) => a.accountId === accountId);
    if (h) {
      if (h.canPost === false) canPost = false;
      if (h.needsReconnect) { needsReconnect = true; canPost = false; }
      for (const i of h.issues || []) issues.push(typeof i === 'string' ? i : i?.message || JSON.stringify(i));
    }
  } catch { /* advisory */ }
  return { ok: canPost && !needsReconnect, canPost, needsReconnect, issues, checkedAt: new Date().toISOString() };
}

export async function listYoutubePlaylists(accountId: string): Promise<{ id: string; title: string }[]> {
  const { data } = await z<any>('GET', `/accounts/${accountId}/youtube-playlists`);
  return (data.playlists || data.items || []).map((p: any) => ({ id: p.id || p.playlistId || p._id, title: p.title || p.snippet?.title || '' }));
}

export async function createYoutubePlaylist(accountId: string, title: string, description: string): Promise<{ id: string; title: string }> {
  const { data } = await z<any>('POST', `/accounts/${accountId}/youtube-playlists`, { title: title.slice(0, 150), description: description.slice(0, 5000), privacy: 'public' }, undefined, `${ws().tag}-yt-pl-${accountId}-${title}`);
  const p = data.playlist || data;
  return { id: p.id || p.playlistId || p._id, title: p.title || title };
}

export interface ZYoutubeInput {
  queueId: string;
  attempt: number;
  accountId: string;
  filePath: string;
  title: string;          // ≤ 100
  description: string;    // ≤ 5000
  tags: string[];
  categoryId: string;
  playlistId?: string;
  firstComment?: string;
  scheduledFor?: string;  // ISO; YouTube keeps it private until then
  timezone: string;
}

export async function createYoutubePost(p: ZYoutubeInput): Promise<ZPostState> {
  const mediaUrl = await uploadFile(p.filePath, 'video/mp4');
  const psd: Record<string, unknown> = {
    title: p.title.slice(0, 100), visibility: 'public', madeForKids: false, containsSyntheticMedia: false, categoryId: p.categoryId,
    ...(p.playlistId ? { playlistId: p.playlistId } : {}), ...(p.firstComment ? { firstComment: p.firstComment.slice(0, 10_000) } : {}),
  };
  const body: Record<string, unknown> = {
    content: p.description.slice(0, 5000),
    tags: p.tags,
    mediaItems: [{ type: 'video', url: mediaUrl }],
    platforms: [{ platform: 'youtube', accountId: p.accountId, platformSpecificData: psd }],
    timezone: p.timezone,
  };
  if (p.scheduledFor && new Date(p.scheduledFor).getTime() > Date.now() + 2 * 60_000) body.scheduledFor = p.scheduledFor;
  else body.publishNow = true;
  try {
    const { data, status } = await z<any>('POST', '/posts', body, undefined, `${ws().tag}-yt-${p.queueId}-a${p.attempt}`);
    const st = stateOf(data.post || data, 'youtube');
    if (status === 207 || st.status === 'failed' || st.platformStatus === 'failed') {
      throw new ZernioError(`YouTube rejected the Short: ${st.error || data.error || 'publishing failed'}`, { category: st.errorCategory || 'unknown', postId: st.postId, status });
    }
    return st;
  } catch (e: any) {
    if (e instanceof ZernioError && e.status === 409 && e.existingPostId) return getPost(e.existingPostId, 'youtube');
    throw e;
  }
}

export async function youtubePostStats(postId: string): Promise<{ views: number; likes: number; comments: number } | null> {
  try {
    const { data, status } = await z<any>('GET', '/analytics', undefined, { postId });
    if (status === 202) return null;
    const a = data?.analytics || data?.platformAnalytics?.[0]?.analytics;
    if (!a) return null;
    return { views: a.views || a.impressions || 0, likes: a.likes || 0, comments: a.comments || 0 };
  } catch { return null; }
}

export async function deletePost(postId: string): Promise<void> {
  await z('DELETE', `/posts/${postId}`);
}

/** Map Zernio post analytics onto the Pinterest metric names the rest of the studio uses. */
export async function postStats(postId: string): Promise<Record<string, number> | null> {
  try {
    const { data, status } = await z<any>('GET', '/analytics', undefined, { postId });
    if (status === 202) return null; // still syncing
    const a = data?.analytics || data?.platformAnalytics?.[0]?.analytics;
    if (!a) return null;
    return { IMPRESSION: a.impressions || 0, SAVE: a.saves || 0, OUTBOUND_CLICK: a.clicks || 0, VIDEO_MRC_VIEW: a.views || 0 };
  } catch {
    return null;
  }
}
