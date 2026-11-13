/**
 * Zernio publisher (zernio.com, unified social posting API; free plan covers 2 connected accounts).
 *
 * You connect Pinterest once in the Zernio dashboard and paste a Zernio API key here, so there's no
 * Pinterest developer approval to wait for. Flow per pin:
 *   POST /v1/media/presign → PUT file to uploadUrl → POST /v1/posts (platform "pinterest", boardId,
 *   title, link, coverImageUrl) with scheduledFor (Zernio posts it at that time) or publishNow.
 * Status is synced with GET /v1/posts/{id}; stats with GET /v1/analytics?postId=…
 * Field names verified against https://zernio.com/openapi.json (2026-11-13).
 */
import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { PIN_ROOT, readJson, writeJson } from './store';

const BASE = process.env.ZERNIO_BASE_URL || 'https://zernio.com/api/v1'; // override only for tests
const CONF_FILE = path.join(PIN_ROOT, 'zernio.json');

export interface ZernioConf { accountId?: string; username?: string; displayName?: string; connectedAt?: string }

export function loadZernio(): ZernioConf { return readJson<ZernioConf>(CONF_FILE, {}); }
export function saveZernio(c: ZernioConf): void { writeJson(CONF_FILE, c); }
export function zernioKey(): string { return (process.env.ZERNIO_API_KEY || '').trim(); }
export function zernioReady(): boolean { return !!zernioKey() && !!loadZernio().accountId; }

function describe(e: any): string {
  const d = e?.response?.data;
  if (d) return `${e.response.status} ${d.error || d.message || JSON.stringify(d).slice(0, 300)}${d.code ? ` (${d.code})` : ''}`;
  return e?.message || String(e);
}

async function z<T = any>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', p: string, body?: unknown, params?: Record<string, any>, idem?: string): Promise<T> {
  const key = zernioKey();
  if (!key) throw new Error('ZERNIO_API_KEY is missing. Paste your Zernio API key in Connect & brand.');
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await axios.request({
        method, url: `${BASE}${p}`, data: body, params, timeout: 60_000,
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(idem ? { 'Idempotency-Key': idem } : {}) },
      });
      return r.data as T;
    } catch (e: any) {
      const st = e?.response?.status;
      if (st === 429 || (st >= 500 && st < 600)) { await new Promise((r) => setTimeout(r, 2500 * (attempt + 1) ** 2)); continue; }
      throw new Error(`Zernio ${method} ${p} failed: ${describe(e)}`);
    }
  }
  throw new Error(`Zernio ${method} ${p} failed after retries (rate limited or server error).`);
}

export interface ZAccount { _id: string; platform: string; username?: string; displayName?: string; isActive?: boolean }

export async function listPinterestAccounts(): Promise<ZAccount[]> {
  const r: any = await z('GET', '/accounts');
  return (r.accounts || []).filter((a: ZAccount) => a.platform === 'pinterest');
}

export async function listBoards(accountId: string): Promise<{ id: string; name: string }[]> {
  const r: any = await z('GET', `/accounts/${accountId}/pinterest-boards`);
  return r.boards || [];
}

export async function createBoard(accountId: string, name: string, description: string): Promise<{ id: string; name: string }> {
  const r: any = await z('POST', `/accounts/${accountId}/pinterest-boards`, { name, description: description.slice(0, 500), privacy: 'PUBLIC' });
  return r.board || r;
}

export async function uploadFile(filePath: string, contentType: string): Promise<string> {
  const size = fs.statSync(filePath).size;
  const pre: any = await z('POST', '/media/presign', { filename: path.basename(filePath), contentType, size });
  const put = await fetch(pre.uploadUrl, { method: 'PUT', body: fs.readFileSync(filePath), headers: { 'Content-Type': contentType } });
  if (!put.ok) throw new Error(`Upload to Zernio storage failed: HTTP ${put.status} ${(await put.text()).slice(0, 200)}`);
  return pre.publicUrl;
}

export interface ZPinInput {
  queueId: string;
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

export interface ZPostState { postId: string; status: string; platformStatus?: string; platformPostId?: string; platformPostUrl?: string; error?: string }

function stateOf(post: any): ZPostState {
  const pl = (post?.platforms || []).find((p: any) => p.platform === 'pinterest') || post?.platforms?.[0] || {};
  return {
    postId: post?._id,
    status: post?.status,
    platformStatus: pl.status,
    platformPostId: pl.platformPostId || undefined,
    platformPostUrl: pl.platformPostUrl || undefined,
    error: pl.errorMessage || undefined,
  };
}

export async function createPinPost(p: ZPinInput): Promise<ZPostState> {
  const conf = loadZernio();
  if (!conf.accountId) throw new Error('Pick your Pinterest account in Connect & brand (Zernio).');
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
  // Idempotency key = queue item id, so a retry after a timeout never creates a duplicate pin.
  const r: any = await z('POST', '/posts', body, undefined, `bellebliss-${p.queueId}`);
  return stateOf(r.post || r);
}

export async function getPost(postId: string): Promise<ZPostState> {
  const r: any = await z('GET', `/posts/${postId}`);
  return stateOf(r.post || r);
}

export async function deletePost(postId: string): Promise<void> {
  await z('DELETE', `/posts/${postId}`);
}

/** Map Zernio post analytics onto the Pinterest metric names the rest of the studio uses. */
export async function postStats(postId: string): Promise<Record<string, number> | null> {
  try {
    const r: any = await z('GET', '/analytics', undefined, { postId });
    const a = r?.analytics || r?.platformAnalytics?.[0]?.analytics;
    if (!a) return null;
    return {
      IMPRESSION: a.impressions || 0,
      SAVE: a.saves || 0,
      OUTBOUND_CLICK: a.clicks || 0,
      VIDEO_MRC_VIEW: a.views || 0,
    };
  } catch {
    return null; // 202 sync pending / not yet published
  }
}
