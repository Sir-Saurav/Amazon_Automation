/**
 * Pinterest API v5 client.
 *
 * - OAuth 2 (authorization code + refresh) using PINTEREST_APP_ID / PINTEREST_APP_SECRET from .env,
 *   or a pasted access token (Trial apps can generate one on the developer portal).
 * - Trial access only allows writes on the SANDBOX host (pins are not public). Once Pinterest approves
 *   Standard access, switch sandbox off in the studio and the same queue publishes for real.
 * - Video pins: register media → multipart upload to the returned S3 URL → poll until "succeeded" →
 *   create the pin with our designed cover frame.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import axios, { AxiosError } from 'axios';
import { PIN_ROOT, readJson, writeJson } from './store';

const AUTH_FILE = path.join(PIN_ROOT, 'auth.json');
const PROD = 'https://api.pinterest.com/v5';
const SANDBOX = 'https://api-sandbox.pinterest.com/v5';
export const SCOPES = ['boards:read', 'boards:write', 'pins:read', 'pins:write', 'user_accounts:read'];

export interface PinterestAuth {
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  refreshExpiresAt?: number;
  scope?: string;
  sandbox: boolean;
  user?: { username?: string; account_type?: string; profile_image?: string; website_url?: string; business_name?: string };
  connectedAt?: string;
  source?: 'oauth' | 'manual';
}

export function loadAuth(): PinterestAuth {
  return readJson<PinterestAuth>(AUTH_FILE, { sandbox: true });
}
export function saveAuth(a: PinterestAuth): void {
  writeJson(AUTH_FILE, a);
}

export function appCreds() {
  return {
    appId: process.env.PINTEREST_APP_ID || '',
    appSecret: process.env.PINTEREST_APP_SECRET || '',
  };
}

export function redirectUri(port: number): string {
  return process.env.PINTEREST_REDIRECT_URI || `http://localhost:${port}/api/pinterest/oauth/callback`;
}

const pendingStates = new Map<string, number>();

export function buildAuthUrl(port: number): string {
  const { appId } = appCreds();
  if (!appId) throw new Error('Add PINTEREST_APP_ID and PINTEREST_APP_SECRET first (Pinterest studio → Connect).');
  const state = crypto.randomBytes(16).toString('hex');
  pendingStates.set(state, Date.now());
  const q = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri(port),
    response_type: 'code',
    scope: SCOPES.join(','),
    state,
  });
  return `https://www.pinterest.com/oauth/?${q.toString()}`;
}

async function tokenRequest(body: Record<string, string>): Promise<any> {
  const { appId, appSecret } = appCreds();
  if (!appId || !appSecret) throw new Error('PINTEREST_APP_ID / PINTEREST_APP_SECRET missing in .env');
  const basic = Buffer.from(`${appId}:${appSecret}`).toString('base64');
  const r = await axios.post(`${PROD}/oauth/token`, new URLSearchParams(body).toString(), {
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    timeout: 20000,
  });
  return r.data;
}

function applyToken(auth: PinterestAuth, t: any): PinterestAuth {
  const now = Date.now();
  return {
    ...auth,
    accessToken: t.access_token,
    refreshToken: t.refresh_token || auth.refreshToken,
    expiresAt: t.expires_in ? now + t.expires_in * 1000 : auth.expiresAt,
    refreshExpiresAt: t.refresh_token_expires_in ? now + t.refresh_token_expires_in * 1000 : auth.refreshExpiresAt,
    scope: t.scope || auth.scope,
  };
}

export async function exchangeCode(code: string, state: string, port: number): Promise<PinterestAuth> {
  const issued = pendingStates.get(state);
  pendingStates.delete(state);
  if (!issued || Date.now() - issued > 15 * 60_000) throw new Error('OAuth state expired or unknown — start the connection again.');
  const t = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(port) });
  let auth = applyToken(loadAuth(), t);
  auth.source = 'oauth';
  auth.connectedAt = new Date().toISOString();
  saveAuth(auth);
  try { auth.user = await getUser(); saveAuth(auth); } catch { /* user info optional */ }
  return auth;
}

export async function setManualToken(token: string, sandbox: boolean): Promise<PinterestAuth> {
  let auth: PinterestAuth = { ...loadAuth(), accessToken: token.trim(), refreshToken: undefined, expiresAt: undefined, sandbox, source: 'manual', connectedAt: new Date().toISOString() };
  saveAuth(auth);
  auth.user = await getUser(); // throws if the token is wrong → UI shows the error
  saveAuth(auth);
  return auth;
}

async function ensureFreshToken(): Promise<PinterestAuth> {
  let auth = loadAuth();
  if (!auth.accessToken) throw new Error('Pinterest is not connected.');
  if (auth.refreshToken && auth.expiresAt && auth.expiresAt - Date.now() < 3 * 86_400_000) {
    try {
      const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: auth.refreshToken });
      auth = applyToken(auth, t);
      saveAuth(auth);
      console.log('[Pinterest] Access token refreshed.');
    } catch (e: any) {
      console.warn('[Pinterest] Token refresh failed:', describeError(e));
    }
  }
  return auth;
}

export function describeError(e: any): string {
  const ax = e as AxiosError<any>;
  const d = ax?.response?.data;
  if (d) return `${ax.response?.status} ${d.message || d.error || JSON.stringify(d).slice(0, 300)}`;
  return e?.message || String(e);
}

export async function api<T = any>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', p: string, body?: unknown, params?: Record<string, any>): Promise<T> {
  const auth = await ensureFreshToken();
  const base = auth.sandbox ? SANDBOX : PROD;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await axios.request({ method, url: `${base}${p}`, data: body, params, timeout: 60_000,
        headers: { Authorization: `Bearer ${auth.accessToken}`, 'Content-Type': 'application/json' } });
      return r.data as T;
    } catch (e: any) {
      const status = e?.response?.status;
      if (status === 429 || (status >= 500 && status < 600)) {
        await new Promise((r) => setTimeout(r, 2000 * (attempt + 1) ** 2));
        continue;
      }
      throw new Error(`Pinterest ${method} ${p} failed: ${describeError(e)}`);
    }
  }
  throw new Error(`Pinterest ${method} ${p} failed after retries (rate limited or server error).`);
}

export async function getUser() {
  return api('GET', '/user_account');
}

export interface PBoard { id: string; name: string; description?: string; privacy?: string; pin_count?: number }

export async function listBoards(): Promise<PBoard[]> {
  const out: PBoard[] = [];
  let bookmark: string | undefined;
  for (let i = 0; i < 20; i++) {
    const r: any = await api('GET', '/boards', undefined, { page_size: 100, ...(bookmark ? { bookmark } : {}) });
    out.push(...(r.items || []));
    bookmark = r.bookmark;
    if (!bookmark) break;
  }
  return out;
}

export async function createBoard(name: string, description: string): Promise<PBoard> {
  return api('POST', '/boards', { name, description: description.slice(0, 500), privacy: 'PUBLIC' });
}

async function uploadVideo(filePath: string): Promise<string> {
  const reg: any = await api('POST', '/media', { media_type: 'video' });
  const form = new FormData();
  for (const [k, v] of Object.entries(reg.upload_parameters || {})) form.append(k, String(v));
  const buf = fs.readFileSync(filePath);
  form.append('file', new Blob([buf], { type: 'video/mp4' }), path.basename(filePath));
  const up = await fetch(reg.upload_url, { method: 'POST', body: form });
  if (!up.ok && up.status !== 204) throw new Error(`Video upload to Pinterest storage failed: HTTP ${up.status} ${(await up.text()).slice(0, 200)}`);
  // Poll processing status (Pinterest transcodes before the pin can be created).
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, i < 5 ? 3000 : 6000));
    const st: any = await api('GET', `/media/${reg.media_id}`);
    if (st.status === 'succeeded') return reg.media_id;
    if (st.status === 'failed') throw new Error('Pinterest could not process the video (media status failed).');
  }
  throw new Error('Pinterest video processing timed out after ~9 minutes.');
}

export interface CreatePinInput {
  boardId: string;
  title: string;
  description: string;
  link: string;
  altText: string;
  kind: 'video' | 'image';
  filePath: string;
  coverPath?: string;
  coverTime?: number;
}

export async function createPin(p: CreatePinInput): Promise<{ id: string; mediaId?: string }> {
  let media_source: any;
  let mediaId: string | undefined;
  if (p.kind === 'video') {
    mediaId = await uploadVideo(p.filePath);
    media_source = { source_type: 'video_id', media_id: mediaId };
    if (p.coverPath && fs.existsSync(p.coverPath)) {
      media_source.cover_image_content_type = 'image/jpeg';
      media_source.cover_image_data = fs.readFileSync(p.coverPath).toString('base64');
    } else {
      media_source.cover_image_key_frame_time = Math.round(p.coverTime ?? 1);
    }
  } else {
    media_source = { source_type: 'image_base64', content_type: 'image/jpeg', data: fs.readFileSync(p.filePath).toString('base64') };
  }
  const pin: any = await api('POST', '/pins', {
    board_id: p.boardId,
    title: p.title.slice(0, 100),
    description: p.description.slice(0, 800),
    link: p.link,
    alt_text: p.altText.slice(0, 500),
    media_source,
  });
  return { id: pin.id, mediaId };
}

/** Save an existing pin to another board (spreads one pin across relevant boards over time). */
export async function savePinToBoard(pinId: string, boardId: string): Promise<void> {
  await api('POST', `/pins/${pinId}/save`, { board_id: boardId });
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

export async function pinAnalytics(pinId: string, isVideo: boolean, days = 89): Promise<Record<string, number>> {
  const end = new Date();
  const start = new Date(Date.now() - days * 86_400_000);
  const metrics = ['IMPRESSION', 'SAVE', 'PIN_CLICK', 'OUTBOUND_CLICK', ...(isVideo ? ['VIDEO_MRC_VIEW', 'VIDEO_START'] : [])];
  const r: any = await api('GET', `/pins/${pinId}/analytics`, undefined, {
    start_date: ymd(start), end_date: ymd(end), metric_types: metrics.join(','), app_types: 'ALL',
  });
  const all = r?.all || r;
  return all?.summary_metrics || all?.lifetime_metrics || {};
}

export async function accountAnalytics(days = 30): Promise<any> {
  const end = new Date();
  const start = new Date(Date.now() - days * 86_400_000);
  return api('GET', '/user_account/analytics', undefined, {
    start_date: ymd(start), end_date: ymd(end), metric_types: 'IMPRESSION,SAVE,PIN_CLICK,OUTBOUND_CLICK,ENGAGEMENT', from_claimed_content: 'BOTH',
  });
}
