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
import { PIN_ROOT, readJson, writeJson } from './store';

const BASE = process.env.ZERNIO_BASE_URL || 'https://zernio.com/api/v1'; // override only for tests
const CONF_FILE = path.join(PIN_ROOT, 'zernio.json');
const MAX_REQ_PER_MIN = 40;

export interface ZernioConf { accountId?: string; username?: string; displayName?: string; connectedAt?: string }

export function loadZernio(): ZernioConf { return readJson<ZernioConf>(CONF_FILE, {}); }
export function saveZernio(c: ZernioConf): void { writeJson(CONF_FILE, c); }
export function zernioKey(): string { return (process.env.ZERNIO_API_KEY || '').trim(); }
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
const stamps: number[] = [];
async function pace(): Promise<void> {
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
  if (!key) throw new ZernioError('ZERNIO_API_KEY is missing. Paste your Zernio API key in Connect & brand.', { category: 'auth_expired' });
  let last: ZernioError | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    await pace();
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
  const { data } = await z<any>('POST', `/accounts/${accountId}/pinterest-boards`, { name, description: description.slice(0, 500), privacy: 'PUBLIC' }, undefined, `bellebliss-board-${accountId}-${name}`);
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

function stateOf(post: any): ZPostState {
  const pl = (post?.platforms || []).find((p: any) => p.platform === 'pinterest') || post?.platforms?.[0] || {};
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
    tags: ['bellebliss'],
  };
  if (p.scheduledFor && new Date(p.scheduledFor).getTime() > Date.now() + 2 * 60_000) body.scheduledFor = p.scheduledFor;
  else body.publishNow = true;
  try {
    const { data, status } = await z<any>('POST', '/posts', body, undefined, `bellebliss-${p.queueId}-a${p.attempt}`);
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

export async function getPost(postId: string): Promise<ZPostState> {
  const { data } = await z<any>('GET', `/posts/${postId}`);
  return stateOf(data.post || data);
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
