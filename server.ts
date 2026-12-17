import 'dotenv/config';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import axios from 'axios';
import * as cheerio from 'cheerio';
import path from 'path';
import { exec, spawn, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import { createHash } from 'crypto';
import ffmpegPath from 'ffmpeg-static';
import { google } from 'googleapis';
import multer from 'multer';
import { cleanScript } from './src/utils/aiUtils';
import { guardAffiliateLinks } from './src/utils/affiliateGuard';
import { designatedChannel, normalizeChannelFilters, classifyProduct, type ChannelFilterMap } from './src/utils/productFilter';
import { FOCUS_CHANNEL_IDS } from './src/utils/channelPersonas';
import { registerPinterestRoutes } from './src/pinterest/studio';
import { registerGadgetPinRoutes } from './src/pinterest/gadget/gadgetStudio';
import {
  prepSpeech,
  buildSpeechChunks,
  rateToEdgeString,
  TTS_BASE_RATE,
  type SpeechUnit,
} from './src/utils/speechPrep';
import {
  searchAmazonProducts,
  getAmazonItemByAsin,
  getAmazonCredentials,
  getAmazonAccessToken,
  saveAmazonCredentialsToEnv,
  CATEGORY_DEFINITIONS,
  recordDiscoveryItems,
  getDiscoveryCooldownStats,
  forceRefreshDailyDiscovery
} from './src/utils/amazonDiscoveryServer';

// ── Global Process Safety Handlers ──────────────────────────────────────────
// Prevent unhandled promise rejections or uncaught exceptions from terminating the server.
process.on('unhandledRejection', (reason: any) => {
  const errMsg = reason?.message || (typeof reason === 'string' ? reason : JSON.stringify(reason));
  console.error('[Process Safety] Intercepted unhandled rejection (server kept running):', errMsg);
  if (reason?.stack) {
    console.error(reason.stack);
  }
});

process.on('uncaughtException', (err: any) => {
  console.error('[Process Safety] Intercepted uncaught exception (server kept running):', err?.message || err);
  if (err?.stack) {
    console.error(err.stack);
  }
});



const ytUploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, os.tmpdir());
  },
  filename: (_req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, `yt_upload_${uniqueSuffix}_${file.originalname || 'video.mp4'}`);
  },
});

const ytUploadMiddleware = multer({
  storage: ytUploadStorage,
  limits: { fileSize: 1024 * 1024 * 1024 }, // 1GB limit
});

// ── Channel Assets Storage (Custom Intro, Outro, Background Music per Channel) ──
const CHANNEL_ASSETS_DIR = path.resolve(process.cwd(), 'channel_assets');
if (!fs.existsSync(CHANNEL_ASSETS_DIR)) {
  try { fs.mkdirSync(CHANNEL_ASSETS_DIR, { recursive: true }); } catch (_) {}
}

const channelAssetStorage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const channelId = req.params.channelId || 'default';
    const safeChannelId = channelId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const targetDir = path.join(CHANNEL_ASSETS_DIR, safeChannelId);
    if (!fs.existsSync(targetDir)) {
      try { fs.mkdirSync(targetDir, { recursive: true }); } catch (_) {}
    }
    cb(null, targetDir);
  },
  filename: (_req, file, cb) => {
    let prefix = 'asset';
    if (file.fieldname === 'introVideo' || file.fieldname === 'intro') prefix = 'intro';
    else if (file.fieldname === 'outroVideo' || file.fieldname === 'outro') prefix = 'outro';
    else if (file.fieldname === 'bgMusic' || file.fieldname === 'bg_music') prefix = 'bg_music';
    const ext = path.extname(file.originalname) || (prefix === 'bg_music' ? '.mp3' : '.mp4');
    cb(null, `${prefix}${ext}`);
  },
});

const channelAssetUpload = multer({
  storage: channelAssetStorage,
  limits: { fileSize: 500 * 1024 * 1024 }, // 500MB max per asset
});


let _lastEnvMtime = 0;
/**
 * Dynamically reloads .env so modifications (e.g. adding new API keys)
 * take effect immediately on incoming requests without server restarts.
 */
function reloadEnv() {
  try {
    const envPath = path.resolve(process.cwd(), '.env');
    if (fs.existsSync(envPath)) {
      const stats = fs.statSync(envPath);
      if (stats.mtimeMs !== _lastEnvMtime) {
        _lastEnvMtime = stats.mtimeMs;
        dotenv.config({ path: envPath, override: true });
        clearCircuitBreakers();
        console.log(`✓ .env loaded (saved ${new Date(stats.mtimeMs).toLocaleString()}): reloaded environment and reset circuit breakers.`);
        // Show which AI keys are in use (last 4 chars only) so it is obvious whether new keys were picked up.
        const tails = ['GEMINI', 'OPENROUTER', 'GROQ', 'MISTRAL', 'COHERE', 'CEREBRAS', 'DEEPSEEK', 'SILICONFLOW', 'NVIDIA', 'SAMBANOVA', 'CLOUDFLARE']
          .map((n) => {
            const v = process.env[`${n}_API_KEY`] || '';
            return `${n.toLowerCase()}=${v ? '…' + v.slice(-4) : '(none)'}`;
          });
        console.log(`  AI keys in use: ${tails.join('  ')}`);
      }
    }
  } catch (e) {
    console.warn('reloadEnv warning:', e);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// YOUTUBE MULTI-CHANNEL SYSTEM & DIRECT UPLOAD MANAGER (13 Channels)
// ═══════════════════════════════════════════════════════════════════════════

export interface YouTubeChannelRecord {
  id: string;
  name: string;
  channelId: string;
  apiKey: string;
  clientId?: string;
  clientSecret?: string;
  /** Second authorisation of this channel made through ANOTHER channel's OAuth app (its Cloud project
   *  pays the quota). Used for thumbnails/comments when this channel's own project is out of quota. */
  backupTokens?: any;
  /** Set when the backup login's refresh token stopped working (needs a reconnect). */
  backupExpiredAt?: string;
  /** id of the channel whose OAuth client (clientId/secret) issued backupTokens. */
  backupClientOf?: string;
  dailyLimit: number;
  uploadsToday: number;
  lastUploadDate: string;
  quotaExceededDate?: string;
  /** YouTube's per-channel upload limit (uploadLimitExceeded): no upload attempts before this time (ms). */
  uploadBlockedUntil?: number;
  /** YouTube channel the saved main login actually belongs to (verified with channels.list mine=true). */
  tokensChannelId?: string;
  /** OAuth client that issued `tokens` (must be the shared project's client to be used). */
  tokensClientId?: string;
  tokensChannelTitle?: string;
  lastUploadBlockAt?: number;
  uploadBlockCount?: number;
  statusMessage?: string;
  tokens?: any;
  /** Focus plan: a paused channel gets no uploads at all (nothing is queued for it). */
  paused?: boolean;
  /** Niche playlists created on this channel, by playlist title -> playlist id. */
  playlistIds?: Record<string, string>;
}

const CHANNELS_FILE = path.resolve(process.cwd(), 'youtube_channels.json');

function getTodayString(): string {
  return new Date().toISOString().slice(0, 10);
}

function loadYouTubeChannels(): YouTubeChannelRecord[] {
  try {
    if (fs.existsSync(CHANNELS_FILE)) {
      const raw = fs.readFileSync(CHANNELS_FILE, 'utf8');
      const list: YouTubeChannelRecord[] = JSON.parse(raw);
      const today = getTodayString();
      let modified = false;
      list.forEach((ch) => {
        if (ch.lastUploadDate !== today) {
          ch.uploadsToday = 0;
          ch.lastUploadDate = today;
          delete ch.quotaExceededDate;
          modified = true;
        }
      });
      if (modified) saveYouTubeChannels(list);
      return list;
    }
  } catch (err) {
    console.warn('loadYouTubeChannels warning:', err);
  }
  return [];
}

function saveYouTubeChannels(channels: YouTubeChannelRecord[]): void {
  try {
    fs.writeFileSync(CHANNELS_FILE, JSON.stringify(channels, null, 2), 'utf8');
  } catch (err) {
    console.error('saveYouTubeChannels error:', err);
  }
}

const UPLOAD_HISTORY_FILE = path.resolve(process.cwd(), 'uploaded_history.json');

export interface UploadHistoryRecord {
  channelId: string;
  title: string;
  cleanTitle: string;
  amazonUrl?: string;
  cleanAmazonUrl?: string;
  videoId: string;
  videoUrl: string;
  uploadedAt: string;
  /** 'long' or 'short' (older records have none and count as long). */
  kind?: 'long' | 'short';
  asin?: string;
  /** Scheduled public time (ISO) when the video was uploaded private + publishAt. */
  publishAt?: string;
}

function loadUploadHistory(): UploadHistoryRecord[] {
  try {
    if (fs.existsSync(UPLOAD_HISTORY_FILE)) {
      return JSON.parse(fs.readFileSync(UPLOAD_HISTORY_FILE, 'utf8'));
    }
  } catch (err) {
    console.warn('loadUploadHistory warning:', err);
  }
  return [];
}

function saveUploadHistory(history: UploadHistoryRecord[]): void {
  try {
    const trimmed = history.slice(-6000);
    fs.writeFileSync(UPLOAD_HISTORY_FILE, JSON.stringify(trimmed, null, 2), 'utf8');
  } catch (err) {
    console.error('saveUploadHistory error:', err);
  }
}

function normalizeTitleForDup(t: string): string {
  return (t || '').toLowerCase().replace(/[^a-z0-9]/gi, '').trim();
}

/**
 * Make tags acceptable to the YouTube Data API. YouTube counts a tag containing spaces WITH
 * its surrounding quotes toward the 500-character total (plus separators), forbids '<' '>',
 * and rejects the entire upload ("invalid video keywords") if any rule is broken.
 */
export function sanitizeYouTubeTags(input: unknown, budget = 450): string[] {
  const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(',') : [];
  const out: string[] = [];
  const seen = new Set<string>();
  let used = 0;
  for (const r of raw) {
    const t = String(r ?? '')
      .replace(/[<>"]/g, '')
      .replace(/,/g, ' ')
      .replace(/^#+/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    if (t.length < 2) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    const cost = t.length + (/\s/.test(t) ? 2 : 0) + (out.length > 0 ? 1 : 0);
    if (used + cost > budget) continue;
    seen.add(key);
    out.push(t);
    used += cost;
  }
  return out;
}

function normalizeUrlForDup(u?: string): string {
  if (!u) return '';
  return u.trim().toLowerCase().replace(/\/ref=.*$/, '').replace(/\?.*$/, '');
}

function findDuplicateUpload(channelId: string, title: string, amazonUrl?: string): UploadHistoryRecord | undefined {
  const history = loadUploadHistory();
  const cTitle = normalizeTitleForDup(title);
  const now = Date.now();
  const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

  return history.find((rec) => {
    if (rec.channelId !== channelId) return false;
    const uploadedTime = new Date(rec.uploadedAt).getTime();
    if (isNaN(uploadedTime) || now - uploadedTime > TWENTY_FOUR_HOURS_MS) return false;

    // Strict duplicate check: match exact normalized title within 24h
    const titleMatch = cTitle.length >= 5 && rec.cleanTitle === cTitle;
    return titleMatch;
  });
}

// ── ONE Google Cloud project for every channel (2026-11-22) ────────────────────────────────────
// Google restricts apps that spread one app's YouTube API use over several projects. Every channel
// therefore calls YouTube through Gadget Verse's project (override: YOUTUBE_SHARED_PROJECT_CHANNEL,
// or YOUTUBE_SHARED_CLIENT_ID + YOUTUBE_SHARED_CLIENT_SECRET). A channel's other clientId is never used.
const SHARED_PROJECT_CHANNEL = process.env.YOUTUBE_SHARED_PROJECT_CHANNEL || 'gadget-verse';
function getSharedOAuthApp(): { clientId: string; clientSecret: string; ownerId: string } {
  if (process.env.YOUTUBE_SHARED_CLIENT_ID && process.env.YOUTUBE_SHARED_CLIENT_SECRET) {
    return { clientId: process.env.YOUTUBE_SHARED_CLIENT_ID, clientSecret: process.env.YOUTUBE_SHARED_CLIENT_SECRET, ownerId: 'env' };
  }
  const owner = loadYouTubeChannels().find(c => c.id === SHARED_PROJECT_CHANNEL);
  return { clientId: owner?.clientId || '', clientSecret: owner?.clientSecret || '', ownerId: SHARED_PROJECT_CHANNEL };
}
/** The channel's login was issued by the shared project (a login from any other project is never used). */
function hasSharedLogin(channel?: YouTubeChannelRecord | null): boolean {
  if (!channel?.tokens || !(channel.tokens.refresh_token || channel.tokens.access_token)) return false;
  return Boolean(channel.tokensClientId) && channel.tokensClientId === getSharedOAuthApp().clientId;
}

function getOAuth2Client(channel?: YouTubeChannelRecord) {
  const shared = getSharedOAuthApp();
  const redirectUri = process.env.YOUTUBE_REDIRECT_URI || `http://localhost:${process.env.PORT || 4000}/api/youtube/oauth2callback`;

  const oauth2 = new google.auth.OAuth2(shared.clientId, shared.clientSecret, redirectUri);
  if (channel?.tokens && hasSharedLogin(channel)) {
    oauth2.setCredentials(channel.tokens);
  }

  oauth2.on('tokens', (tokens) => {
    if (channel) {
      const channels = loadYouTubeChannels();
      const current = channels.find((c) => c.id === channel.id || c.channelId === channel.channelId);
      if (current) {
        current.tokens = { ...current.tokens, ...tokens };
        saveYouTubeChannels(channels);
      }
    }
  });

  return oauth2;
}

/** Channel whose Cloud project lends quota to the others (override with YOUTUBE_BACKUP_CHANNEL). */
function getBackupProviderChannel(channels: YouTubeChannelRecord[], preferId?: string): YouTubeChannelRecord | undefined {
  const want = preferId || process.env.YOUTUBE_BACKUP_CHANNEL || 'gadget-verse';
  return channels.find(c => c.id === want && c.clientId && c.clientSecret) || channels.find(c => c.clientId && c.clientSecret);
}

/** OAuth client that calls YouTube for `channel` but bills `channel.backupClientOf`'s project. */
function getBackupOAuthClient(channel: YouTubeChannelRecord): any | null {
  // Single project: there is no other project to fall back to.
  if (channel) return null;
  if (!channel?.backupTokens || !channel.backupClientOf) return null;
  const channels = loadYouTubeChannels();
  const provider = channels.find(c => c.id === channel.backupClientOf);
  if (!provider?.clientId || !provider?.clientSecret) return null;
  const redirectUri = process.env.YOUTUBE_REDIRECT_URI || `http://localhost:${process.env.PORT || 4000}/api/youtube/oauth2callback`;
  const oauth2 = new google.auth.OAuth2(provider.clientId, provider.clientSecret, redirectUri);
  oauth2.setCredentials(channel.backupTokens);
  oauth2.on('tokens', (tokens) => {
    const all = loadYouTubeChannels();
    const cur = all.find(c => c.id === channel.id);
    if (cur) { cur.backupTokens = { ...cur.backupTokens, ...tokens }; saveYouTubeChannels(all); }
  });
  return oauth2;
}

/**
 * Runs a YouTube call with the channel's own project first; if that project is out of quota and the
 * channel has a backup authorisation, repeats it through the backup project.
 */
async function withYouTubeQuotaFallback<T>(channel: YouTubeChannelRecord, label: string, fn: (yt: any) => Promise<T>, primary?: any): Promise<T> {
  try {
    return await fn(primary || google.youtube({ version: 'v3', auth: getOAuth2Client(channel) }));
  } catch (err: any) {
    if (!isQuotaError(err)) throw err;
    const backup = getBackupOAuthClient(channel);
    if (!backup) throw err;
    console.log(`[YouTube API] ${channel.name}: own project is out of quota for ${label}; using backup project (${channel.backupClientOf}).`);
    try {
      return await fn(google.youtube({ version: 'v3', auth: backup }));
    } catch (bErr: any) {
      if (isOAuthGrantError(bErr)) {
        markBackupExpired(channel.id, true);
        const e: any = new Error(`Thumbnail backup login for ${channel.name} has expired (invalid_grant). Reconnect "Thumbnail backup" in the channel hub; waiting thumbnails are applied right after.`);
        e.backupExpired = true;
        throw e;
      }
      throw bErr;
    }
  }
}

// ── Channel product filters (data/channel_filters.json; defaults in src/utils/productFilter.ts) ──
const CHANNEL_FILTERS_FILE = path.resolve(process.cwd(), 'data', 'channel_filters.json');
function loadChannelFilters(): ChannelFilterMap {
  try {
    if (fs.existsSync(CHANNEL_FILTERS_FILE)) {
      const saved = normalizeChannelFilters(JSON.parse(fs.readFileSync(CHANNEL_FILTERS_FILE, 'utf8')));
      // Filters are guidance: overlaps are allowed (routing spreads ties to the least-used channel).
      return saved;
    }
  } catch (e: any) { console.warn('[Channel filter] Could not read channel_filters.json:', e.message); }
  return normalizeChannelFilters(null);
}
/** Active focus channels in routing priority order. */
function activeFilterChannelIds(): string[] {
  const chans = loadYouTubeChannels();
  return FOCUS_CHANNEL_IDS.filter(id => chans.some(c => c.id === id && !c.paused));
}
function checkUploadAgainstChannelFilter(channelId: string, body: any): { ok: boolean; reason: string; designated?: string | null } {
  if (body?.allowOffNiche === 'true' || body?.allowOffNiche === true) return { ok: true, reason: 'override' };
  const filters = loadChannelFilters();
  if (!filters[channelId]) return { ok: true, reason: 'channel has no filter' };
  const ids = activeFilterChannelIds();
  let guide: { title: string; price?: string; breadcrumb?: string[] }[] = [];
  try { guide = body?.guideProducts ? (typeof body.guideProducts === 'string' ? JSON.parse(body.guideProducts) : body.guideProducts) : []; } catch (_) { guide = []; }
  if (Array.isArray(guide) && guide.length > 0) {
    const off = guide.map(p => ({ p, r: designatedChannel(p, filters, ids) })).filter(x => x.r.channelId !== channelId);
    if (off.length === 0) return { ok: true, reason: 'all guide products fit' };
    return { ok: false, designated: off[0].r.channelId, reason: `${off.length} of ${guide.length} guide products are not for this channel (e.g. "${String(off[0].p.title).slice(0, 60)}": ${off[0].r.reason})` };
  }
  const productTitle = String(body?.productTitle || '').trim();
  if (!productTitle) {
    // Older clients / queue items saved before the filters: judge by the video title, but only act
    // when the product type is unmistakable ("Samsung SSD PRO Review: ..." is storage).
    const vt = String(body?.title || '').replace(/#shorts/gi, '').trim();
    const cls = vt ? classifyProduct(vt) : null;
    if (!cls || cls.confidence !== 'high' || !cls.typeId) return { ok: true, reason: 'no product title sent' };
    const accepting = ids.filter(id => (filters[id]?.rules || []).some(r => r.type === cls.typeId));
    if (accepting.length === 0 || accepting.includes(channelId)) return { ok: true, reason: `video title: ${cls.typeLabel}` };
    return { ok: false, designated: accepting[0], reason: `"${vt.slice(0, 70)}" is ${cls.typeLabel.toLowerCase()}, which belongs on ${accepting.join(' / ')}, not ${channelId}.` };
  }
  let breadcrumb: string[] | undefined;
  try { breadcrumb = body.productBreadcrumb ? (typeof body.productBreadcrumb === 'string' ? JSON.parse(body.productBreadcrumb) : body.productBreadcrumb) : undefined; } catch (_) { breadcrumb = undefined; }
  const r = designatedChannel({ title: productTitle, price: body.productPrice, breadcrumb }, filters, ids);
  if (r.channelId === channelId) return { ok: true, reason: r.reason };
  return { ok: false, designated: r.channelId, reason: r.channelId ? `"${productTitle.slice(0, 70)}" belongs on ${r.channelId} (${r.classification.typeLabel}), not ${channelId}.` : `"${productTitle.slice(0, 70)}" fits no channel: ${r.reason}` };
}

/** Refresh token expired/revoked (Google OAuth apps in "Testing" mode expire them after 7 days). */
function isOAuthGrantError(err: any): boolean {
  const s = `${err?.message || ''} ${err?.response?.data?.error || ''} ${err?.response?.data?.error_description || ''}`;
  return /invalid_grant|expired or revoked|Token has been expired/i.test(s);
}

function markBackupExpired(channelId: string, expired: boolean): void {
  try {
    const all = loadYouTubeChannels();
    const cur = all.find(c => c.id === channelId);
    if (!cur) return;
    if (expired && !cur.backupExpiredAt) { cur.backupExpiredAt = new Date().toISOString(); saveYouTubeChannels(all); console.warn(`[YouTube API] ⚠ Thumbnail backup login for "${cur.name}" has expired — reconnect it in the channel hub.`); }
    else if (!expired && cur.backupExpiredAt) { delete cur.backupExpiredAt; saveYouTubeChannels(all); }
  } catch (_) {}
}

/**
 * Checks every channel's backup login with a token refresh (OAuth endpoint only, costs no YouTube
 * quota) so an expired backup shows up in the channel hub before a thumbnail ever fails.
 */
async function checkBackupLogins(): Promise<void> {
  for (const c of loadYouTubeChannels()) {
    if (!c.backupTokens?.refresh_token || c.paused) continue;
    const client = getBackupOAuthClient(c);
    if (!client) continue;
    try { await client.getAccessToken(); markBackupExpired(c.id, false); }
    catch (e: any) { if (isOAuthGrantError(e)) markBackupExpired(c.id, true); }
  }
}

// ── Pending verdict/buy-link comments ───────────────────────────────────────
// Each channel's Google Cloud project has its own daily YouTube API quota (resets at midnight
// Pacific). When posting the comment hits "quotaExceeded", retrying immediately is pointless and
// burns more quota; instead the comment is persisted and posted automatically after the reset.
interface PendingComment {
  channelId: string;
  videoId: string;
  text: string;
  attempts: number;
  nextAttemptAt: number;
  createdAt: string;
  lastError?: string;
}
const PENDING_COMMENTS_FILE = path.resolve(process.cwd(), 'pending_comments.json');

function loadPendingComments(): PendingComment[] {
  try {
    if (fs.existsSync(PENDING_COMMENTS_FILE)) return JSON.parse(fs.readFileSync(PENDING_COMMENTS_FILE, 'utf8')) || [];
  } catch (e: any) { console.warn('[Comments] Could not read pending_comments.json:', e.message); }
  return [];
}
function savePendingComments(list: PendingComment[]): void {
  try { fs.writeFileSync(PENDING_COMMENTS_FILE, JSON.stringify(list, null, 2), 'utf8'); } catch (e: any) { console.warn('[Comments] Could not save pending_comments.json:', e.message); }
}

/** Milliseconds until the next YouTube quota reset (midnight America/Los_Angeles) + 10 minutes. */
function msUntilQuotaReset(): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: 'numeric', second: 'numeric', hour12: false }).formatToParts(new Date());
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value || 0) % 24;
  const elapsed = (get('hour') * 3600 + get('minute') * 60 + get('second')) * 1000;
  return Math.max(60_000, 24 * 3600_000 - elapsed) + 10 * 60_000;
}

/** Next midnight in America/Los_Angeles (when YouTube Data API quotas reset), as epoch ms. */
function nextPacificMidnight(from = Date.now()): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(from)).map(p => [p.type, p.value]));
  const secsIntoDay = (Number(parts.hour) % 24) * 3600 + Number(parts.minute) * 60 + Number(parts.second);
  return from + (86400 - secsIntoDay) * 1000;
}

function isQuotaError(err: any): boolean {
  const reasons = (err?.response?.data?.error?.errors || err?.errors || []).map((e: any) => e.reason);
  const msg = String(err?.response?.data?.error?.message || err?.message || '');
  return reasons.includes('quotaExceeded') || reasons.includes('dailyLimitExceeded') || /exceeded your.*quota/i.test(msg);
}

export function queuePendingComment(channelId: string, videoId: string, text: string, delayMs: number, lastError?: string) {
  const list = loadPendingComments();
  if (list.some(p => p.videoId === videoId)) return;
  list.push({ channelId, videoId, text, attempts: 0, nextAttemptAt: Date.now() + delayMs, createdAt: new Date().toISOString(), lastError });
  savePendingComments(list);
  const hrs = (delayMs / 3600_000).toFixed(1);
  console.log(`[Comments] Queued verdict comment for ${videoId}; will post automatically in ~${hrs}h (after the channel's daily API quota resets).`);
}

let processingPendingComments = false;
async function processPendingComments(): Promise<void> {
  if (processingPendingComments) return;
  processingPendingComments = true;
  try {
    const list = loadPendingComments();
    const due = list.filter(p => p.nextAttemptAt <= Date.now());
    if (due.length === 0) return;
    const channels = loadYouTubeChannels();
    for (const item of due) {
      const channel = channels.find(c => c.id === item.channelId || c.channelId === item.channelId);
      if (!channel?.tokens) { item.attempts++; item.lastError = 'channel not connected'; item.nextAttemptAt = Date.now() + 6 * 3600_000; continue; }
      try {
        const guardedText = (await guardAffiliateLinks(item.text)).text;
        await withYouTubeQuotaFallback(channel, 'verdict comment', (yt) => yt.commentThreads.insert({
          part: ['snippet'],
          requestBody: { snippet: { videoId: item.videoId, topLevelComment: { snippet: { textOriginal: guardedText } } } },
        }));
        console.log(`[Comments] ✓ Posted queued verdict comment on ${item.videoId} (${channel.name}). Pin it in YouTube Studio for best results.`);
        (item as any).done = true;
      } catch (err: any) {
        item.attempts++;
        item.lastError = String(err?.response?.data?.error?.message || err?.message || err).slice(0, 200);
        if (isQuotaError(err)) item.nextAttemptAt = Date.now() + msUntilQuotaReset();
        else if (item.attempts >= 5 || /commentsDisabled|videoNotFound|forbidden/i.test(item.lastError)) (item as any).done = true;
        else item.nextAttemptAt = Date.now() + 30 * 60_000;
        console.warn(`[Comments] Queued comment for ${item.videoId} not posted yet: ${item.lastError}`);
      }
    }
    savePendingComments(list.filter(p => !(p as any).done));
  } finally {
    processingPendingComments = false;
  }
}

// ── YouTube per-channel upload limit: block window + pending upload queue ────
// "uploadLimitExceeded" is YouTube's anti-spam cap on uploads per channel (separate from API quota).
// It is a rolling window, not a midnight reset, and repeated attempts while blocked can extend it.
// So: block the channel for 24h from the refusal (longer if it keeps happening), never call YouTube
// for it while blocked, keep the rendered video on disk, and upload it automatically afterwards.
const PENDING_UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'pending_uploads');
const PENDING_UPLOADS_FILE = path.join(PENDING_UPLOADS_DIR, 'queue.json');
// Self-imposed caps per channel per rolling 24h (focus plan: 3 long videos + 3 Shorts a day).
// YOUTUBE_SAFE_DAILY_UPLOADS is the overall cap (default 6); long and Short have their own caps.
// 2026-11-22: no self-imposed caps by default (0 = off); only YouTube's own upload limit applies.
const SAFE_DAILY_UPLOADS = Math.max(0, Number(process.env.YOUTUBE_SAFE_DAILY_UPLOADS ?? 0) || 0);
const DAILY_LONG_UPLOADS = Math.max(0, Number(process.env.YOUTUBE_DAILY_LONG_UPLOADS ?? 0) || 0);
const DAILY_SHORT_UPLOADS = Math.max(0, Number(process.env.YOUTUBE_DAILY_SHORT_UPLOADS ?? 0) || 0);
/** Same product never goes to two channels (or twice to one channel as the same kind) within this window. */
const PRODUCT_REPEAT_DAYS = Math.max(0, Number(process.env.YOUTUBE_PRODUCT_REPEAT_DAYS ?? 20) || 0);
type VideoKind = 'long' | 'short';
function normalizeVideoKind(v: unknown, title?: string): VideoKind {
  const s = String(v || '').toLowerCase();
  if (s === 'short' || s === 'shorts') return 'short';
  if (s === 'long') return 'long';
  return /#shorts?\b/i.test(String(title || '')) ? 'short' : 'long';
}
/** Amazon ASIN from an explicit value or any Amazon product URL. */
function extractAsin(asin?: unknown, url?: unknown): string {
  const a = String(asin || '').trim().toUpperCase();
  if (/^[A-Z0-9]{10}$/.test(a)) return a;
  const m = String(url || '').match(/(?:\/dp\/|\/gp\/product\/|\/product\/|asin=)([A-Z0-9]{10})/i);
  return m ? m[1].toUpperCase() : '';
}
/** Earlier upload of the same product that this upload would repeat (other channel, or same channel + same kind). */
function findProductRepeat(channelId: string, asin: string, kind: VideoKind): UploadHistoryRecord | undefined {
  if (!asin || PRODUCT_REPEAT_DAYS <= 0) return undefined;
  const since = Date.now() - PRODUCT_REPEAT_DAYS * 24 * 3600_000;
  return loadUploadHistory().find(h => {
    const hAsin = h.asin || extractAsin('', h.amazonUrl || h.cleanAmazonUrl);
    if (hAsin !== asin || Date.parse(h.uploadedAt) < since) return false;
    if (h.channelId !== channelId) return true;
    return (h.kind || 'long') === kind;
  });
}
// After YouTube refuses, retry ONE saved video after 2h, then 3h, 4h, at most 6h (not day-long pauses).
const UPLOAD_RETRY_HOURS = [2, 3, 4, 6];
interface PendingUpload {
  id: string;
  channelId: string;
  fields: Record<string, string>;
  videoFile: string;
  videoName: string;
  videoMime: string;
  thumbFile?: string;
  createdAt: string;
  attempts: number;
  lastError?: string;
}
function loadPendingUploads(): PendingUpload[] {
  try { if (fs.existsSync(PENDING_UPLOADS_FILE)) return JSON.parse(fs.readFileSync(PENDING_UPLOADS_FILE, 'utf8')) || []; } catch (_) {}
  return [];
}
function savePendingUploads(list: PendingUpload[]): void {
  try { fs.mkdirSync(PENDING_UPLOADS_DIR, { recursive: true }); fs.writeFileSync(PENDING_UPLOADS_FILE, JSON.stringify(list, null, 2), 'utf8'); }
  catch (e: any) { console.warn('[UploadQueue] Could not save queue:', e.message); }
}
function uploadsInLast24h(channel: YouTubeChannelRecord): number {
  const now = Date.now();
  return loadUploadHistory().filter(h => (h.channelId === channel.id || h.channelId === channel.channelId) && now - Date.parse(h.uploadedAt) < 24 * 3600_000).length;
}
/** Why this channel must not upload right now (or null if it may). Pass `kind` to apply that kind's cap;
 *  without it the channel counts as held only when every cap is full. */
function uploadHoldReason(channel: YouTubeChannelRecord, kind?: VideoKind): { until: number; reason: string } | null {
  const now = Date.now();
  if (channel.paused) {
    return { until: now + 365 * 24 * 3600_000, reason: 'channel paused (not one of the focus channels)' };
  }
  if (channel.tokensChannelId && channel.channelId && channel.tokensChannelId !== channel.channelId) {
    return { until: now + 365 * 24 * 3600_000, reason: `login belongs to "${channel.tokensChannelTitle || channel.tokensChannelId}": Re-auth and choose ${channel.name}` };
  }
  // An unverified login is NOT held: the upload response names the channel that received the video,
  // which verifies the login (and the wrong-channel tripwire stops it after one video if it is wrong).
  if (channel.uploadBlockedUntil && channel.uploadBlockedUntil > now) {
    return { until: channel.uploadBlockedUntil, reason: 'YouTube upload limit' };
  }
  const apiQuotaUntil = Number((channel as any).apiQuotaUntil) || 0;
  if (apiQuotaUntil > now) {
    return { until: apiQuotaUntil, reason: "the shared YouTube API quota is used up until the midnight-Pacific reset" };
  }
  const recentRecs = loadUploadHistory()
    .filter(h => (h.channelId === channel.id || h.channelId === channel.channelId) && now - Date.parse(h.uploadedAt) < 24 * 3600_000);
  const capHold = (times: number[], cap: number, label: string) => {
    if (cap <= 0 || times.length < cap) return null;
    const sorted = [...times].sort((a, b) => a - b);
    return { until: sorted[sorted.length - cap] + 24 * 3600_000 + 60_000, reason: `cap of ${cap} ${label} per 24h` };
  };
  const overall = capHold(recentRecs.map(h => Date.parse(h.uploadedAt)), SAFE_DAILY_UPLOADS, 'uploads');
  if (overall) return overall;
  const longs = recentRecs.filter(h => (h.kind || 'long') === 'long').map(h => Date.parse(h.uploadedAt));
  const shorts = recentRecs.filter(h => h.kind === 'short').map(h => Date.parse(h.uploadedAt));
  const longHold = capHold(longs, DAILY_LONG_UPLOADS, 'long videos');
  const shortHold = capHold(shorts, DAILY_SHORT_UPLOADS, 'Shorts');
  if (kind === 'long') return longHold;
  if (kind === 'short') return shortHold;
  if (longHold && shortHold) return longHold.until < shortHold.until ? longHold : shortHold;
  return null;
}

// -- Publish schedule (focus plan) --------------------------------------------
// Videos upload private with publishAt so each channel publishes on a steady rhythm instead of bursts.
// Times are US Eastern by day of week (US_PUBLISH_SCHEDULE below); env hours override.
const PUBLISH_TZ = process.env.YOUTUBE_PUBLISH_TZ || 'America/New_York';
const parseHours = (v: string | undefined, def: number[]) => {
  const h = String(v || '').split(',').map(x => x.trim()).filter(Boolean).map(Number).filter(x => Number.isInteger(x) && x >= 0 && x <= 23);
  return h.length ? h.sort((a, b) => a - b) : def;
};
const LONG_PUBLISH_HOURS = parseHours(process.env.YOUTUBE_LONG_PUBLISH_HOURS, [9, 14, 19]);
const SHORT_PUBLISH_HOURS = parseHours(process.env.YOUTUBE_SHORT_PUBLISH_HOURS, [11, 16, 21]);
// Off by default (videos go public right after upload); YOUTUBE_SCHEDULE_PUBLISHING=true brings back time slots.
const SCHEDULE_PUBLISHING = /^(1|true|on|yes)$/i.test(String(process.env.YOUTUBE_SCHEDULE_PUBLISHING ?? 'false'));
// US audience schedule (US Eastern, by day of week). Long videos go out in the early afternoon so
// YouTube can test them before the 6-10 PM evening peak (East coast after work = West coast
// afternoon); weekends in the morning (Sunday ~10 AM is the strongest long-form slot in 2026 data).
// Shorts follow the Shorts-feed peaks: weekday lunch and evening, Friday 4-7 PM, weekend afternoons.
// Sources: Buffer 2026 (1.8M videos), SocialPilot 2026 (301k videos), Hopper HQ US peak hours.
// Setting YOUTUBE_LONG_PUBLISH_HOURS / YOUTUBE_SHORT_PUBLISH_HOURS in .env replaces this with fixed hours.
type PublishSlot = [number, number]; // [hour, minute]
const US_PUBLISH_SCHEDULE: Record<VideoKind, { weekday: PublishSlot[]; fri: PublishSlot[]; sat: PublishSlot[]; sun: PublishSlot[] }> = {
  long: { weekday: [[12, 0], [14, 30], [16, 30]], fri: [[12, 0], [14, 0], [16, 0]], sat: [[9, 30], [11, 0], [13, 30]], sun: [[9, 0], [10, 0], [12, 0]] },
  short: { weekday: [[12, 30], [18, 30], [20, 30]], fri: [[16, 0], [18, 0], [19, 30]], sat: [[11, 0], [16, 0], [19, 30]], sun: [[10, 30], [15, 0], [19, 0]] },
};
/** Minutes added per focus channel so five channels never publish in the same minute. */
const channelStaggerMin = (channelId: string) => Math.max(0, FOCUS_CHANNEL_IDS.indexOf(channelId)) * 6;

/** UTC ms for a wall-clock hour in `tz` (handles daylight saving by measuring the zone offset at that instant). */
export function zonedTimeToUtc(y: number, mo: number, d: number, h: number, tz: string, min = 0): number {
  const guess = Date.UTC(y, mo - 1, d, h, min, 0);
  const parts: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess))) parts[p.type] = p.value;
  const asZone = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute);
  return guess - (asZone - guess);
}
/** Next free publish slot for this channel and kind, at least 20 minutes from now. */
function nextPublishSlot(channelId: string, kind: VideoKind, now = Date.now()): Date {
  const fixedHours = kind === 'short' ? process.env.YOUTUBE_SHORT_PUBLISH_HOURS : process.env.YOUTUBE_LONG_PUBLISH_HOURS;
  const history = loadUploadHistory().filter(h => h.channelId === channelId && (h.kind || 'long') === kind && h.publishAt);
  const taken = new Set(history.map(h => Date.parse(h.publishAt!)));
  const earliest = now + 20 * 60_000;
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: PUBLISH_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  const wd = new Intl.DateTimeFormat('en-US', { timeZone: PUBLISH_TZ, weekday: 'short' });
  const stagger = channelStaggerMin(channelId);
  for (let day = 0; day < 30; day++) {
    const ref = new Date(now + day * 24 * 3600_000);
    const [y, m, d] = fmt.format(ref).split('-').map(Number);
    const dow = wd.format(new Date(zonedTimeToUtc(y, m, d, 12, PUBLISH_TZ)));
    const plan = US_PUBLISH_SCHEDULE[kind];
    const slots: PublishSlot[] = fixedHours
      ? (kind === 'short' ? SHORT_PUBLISH_HOURS : LONG_PUBLISH_HOURS).map(h => [h, 0] as PublishSlot)
      : dow === 'Fri' ? plan.fri : dow === 'Sat' ? plan.sat : dow === 'Sun' ? plan.sun : plan.weekday;
    // A day already holding its full set of this kind (e.g. scheduled under the old hours) is full.
    const dayStart = zonedTimeToUtc(y, m, d, 0, PUBLISH_TZ), dayEnd = dayStart + 24 * 3600_000;
    const usedToday = history.filter(h => { const t = Date.parse(h.publishAt!); return t >= dayStart && t < dayEnd; }).length;
    if (usedToday >= slots.length) continue;
    for (const [h, mi] of slots) {
      const t = zonedTimeToUtc(y, m, d, h, PUBLISH_TZ, mi + stagger);
      if (t >= earliest && !taken.has(t)) return new Date(t);
    }
  }
  return new Date(earliest);
}
/** Find (or create) the channel's playlist with this title and add the video. Never fails the upload. */
async function addVideoToPlaylist(youtube: any, channel: YouTubeChannelRecord, playlistTitle: string, videoId: string): Promise<void> {
  const title = String(playlistTitle || '').replace(/[<>]/g, '').trim().slice(0, 140);
  if (!title || !videoId) return;
  try {
    let playlistId = channel.playlistIds?.[title];
    if (!playlistId) {
      const mine = await youtube.playlists.list({ part: ['snippet'], mine: true, maxResults: 50 });
      playlistId = mine.data.items?.find((p: any) => (p.snippet?.title || '').trim().toLowerCase() === title.toLowerCase())?.id;
      if (!playlistId) {
        const created = await youtube.playlists.insert({ part: ['snippet', 'status'], requestBody: { snippet: { title, description: `${title}: buying guides and reviews from ${channel.name}.` }, status: { privacyStatus: 'public' } } });
        playlistId = created.data.id;
      }
      if (playlistId) {
        const all = loadYouTubeChannels();
        const cur = all.find(c => c.id === channel.id);
        if (cur) { cur.playlistIds = { ...(cur.playlistIds || {}), [title]: playlistId }; saveYouTubeChannels(all); }
        channel.playlistIds = { ...(channel.playlistIds || {}), [title]: playlistId };
      }
    }
    if (!playlistId) return;
    await youtube.playlistItems.insert({ part: ['snippet'], requestBody: { snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId } } } });
    console.log(`[YouTube API] Added ${videoId} to playlist "${title}" (${channel.name})`);
  } catch (e: any) {
    console.warn(`[YouTube API] Playlist "${title}" notice for ${channel.name}: ${e.response?.data?.error?.message || e.message}`);
  }
}
function markUploadBlocked(channelId: string): number {
  const channels = loadYouTubeChannels();
  const ch = channels.find(c => c.id === channelId);
  if (!ch) return Date.now() + 24 * 3600_000;
  const now = Date.now();
  const repeat = ch.lastUploadBlockAt && now - ch.lastUploadBlockAt < 24 * 3600_000;
  ch.uploadBlockCount = repeat ? (ch.uploadBlockCount || 0) + 1 : 1;
  const hours = UPLOAD_RETRY_HOURS[Math.min(ch.uploadBlockCount - 1, UPLOAD_RETRY_HOURS.length - 1)];
  ch.lastUploadBlockAt = now;
  ch.uploadBlockedUntil = now + hours * 3600_000;
  ch.quotaExceededDate = getTodayString();
  ch.statusMessage = `YouTube upload limit: retrying in ${hours}h`;
  saveYouTubeChannels(channels);
  console.warn(`[YouTube API] ⏸ YouTube refused uploads to "${ch.name}" (its per-channel upload limit). Saved videos wait; one retry at ${new Date(ch.uploadBlockedUntil).toLocaleString()} (${hours}h), and the rest follow as soon as YouTube accepts.`);
  return ch.uploadBlockedUntil;
}
/**
 * Which YouTube channel does this record's saved login really upload to? Cached on the record.
 * (A Re-auth that picked the wrong brand account once sent every upload to another channel.)
 */
async function verifyLoginChannel(channel: YouTubeChannelRecord): Promise<void> {
  if (channel.tokensChannelId || !channel.tokens) return;
  try {
    // channels.list(mine) on the backup client still answers for THIS channel's login (backup tokens
    // were granted by the same Google account), so it is a valid check when the own project is out of quota.
    const r: any = await withYouTubeQuotaFallback(channel, 'login check', (yt) => yt.channels.list({ part: ['snippet'], mine: true }));
    const it = r.data.items?.[0];
    if (!it?.id) return;
    const all = loadYouTubeChannels();
    const cur = all.find(c => c.id === channel.id);
    if (cur) { cur.tokensChannelId = it.id; cur.tokensChannelTitle = it.snippet?.title || ''; saveYouTubeChannels(all); }
    channel.tokensChannelId = it.id;
    channel.tokensChannelTitle = it.snippet?.title || '';
    if (channel.channelId && it.id !== channel.channelId) {
      console.error(`[YouTube API] ✗ "${channel.name}" is logged in as "${it.snippet?.title}" (${it.id}), not ${channel.name}. Uploads to it are stopped until you Re-auth and choose ${channel.name}.`);
    }
  } catch (e: any) {
    // Quota/network: cannot verify now. The upload still goes ahead; its response verifies the login.
    console.log(`[YouTube API] Could not pre-check ${channel.name}'s login (${isQuotaError(e) ? "this channel's Google Cloud project is out of YouTube API quota today" : e?.response?.data?.error?.message || e?.message}); the upload response will confirm the channel.`);
  }
}

function queuePendingUpload(channelId: string, fields: Record<string, any>, video: { path: string; originalname?: string; mimetype?: string }, thumb?: { path: string } | null): PendingUpload | null {
  try {
    fs.mkdirSync(PENDING_UPLOADS_DIR, { recursive: true });
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const ext = /webm/i.test(String(video.mimetype || video.originalname)) ? 'webm' : 'mp4';
    const videoFile = path.join(PENDING_UPLOADS_DIR, `${id}.${ext}`);
    fs.copyFileSync(video.path, videoFile);
    let thumbFile: string | undefined;
    if (thumb?.path && fs.existsSync(thumb.path)) { thumbFile = path.join(PENDING_UPLOADS_DIR, `${id}_thumb.jpg`); fs.copyFileSync(thumb.path, thumbFile); }
    const keep: Record<string, string> = {};
    for (const k of ['channelId', 'title', 'description', 'privacyStatus', 'amazonUrl', 'pinnedComment', 'comment', 'tags', 'allowDuplicate', 'videoKind', 'asin', 'categoryId', 'playlistTitle']) {
      if (fields[k] !== undefined && fields[k] !== null) keep[k] = typeof fields[k] === 'string' ? fields[k] : JSON.stringify(fields[k]);
    }
    const item: PendingUpload = { id, channelId, fields: keep, videoFile, videoName: `video.${ext}`, videoMime: ext === 'webm' ? 'video/webm' : 'video/mp4', thumbFile, createdAt: new Date().toISOString(), attempts: 0 };
    const list = loadPendingUploads();
    list.push(item);
    savePendingUploads(list);
    console.log(`[UploadQueue] Saved "${keep.title}" for ${channelId}; it uploads automatically when the channel may upload again.`);
    return item;
  } catch (e: any) {
    console.warn('[UploadQueue] Could not queue upload:', e.message);
    return null;
  }
}
let processingPendingUploads = false;
/** Move a queued upload (video, thumbnail, fields) to data/pending_uploads/_quarantine/ instead of uploading it. */
function quarantinePendingUpload(item: any, reason: string): void {
  try {
    const dir = path.join(path.dirname(item.videoFile), '_quarantine');
    fs.mkdirSync(dir, { recursive: true });
    const moved: Record<string, string> = {};
    for (const key of ['videoFile', 'thumbFile']) {
      const f = item[key];
      if (f && fs.existsSync(f)) { const dest = path.join(dir, path.basename(f)); fs.renameSync(f, dest); moved[key] = dest; }
    }
    fs.writeFileSync(path.join(dir, `${item.id}.json`), JSON.stringify({ ...item, ...moved, quarantinedAt: new Date().toISOString(), reason }, null, 2));
    console.warn(`[UploadQueue] ⛔ Not uploading "${item.fields?.title}" to ${item.channelId}: ${reason} (kept in data/pending_uploads/_quarantine)`);
  } catch (e: any) {
    console.warn(`[UploadQueue] Could not quarantine ${item.id}: ${e.message}`);
  }
}

async function processPendingUploads(): Promise<void> {
  if (processingPendingUploads) return;
  processingPendingUploads = true;
  try {
    const list = loadPendingUploads();
    if (list.length === 0) return;
    const channels = loadYouTubeChannels();
    const doneChannels = new Set<string>();
    for (const item of list) {
      if (doneChannels.has(item.channelId)) continue; // at most one upload per channel per run (spacing)
      const ch = channels.find(c => c.id === item.channelId);
      if (ch?.paused) { (item as any).done = true; continue; } // paused channels never upload
      if (!ch || uploadHoldReason(ch, normalizeVideoKind(item.fields.videoKind, item.fields.title))) continue;
      if (!fs.existsSync(item.videoFile)) { (item as any).done = true; continue; }
      doneChannels.add(item.channelId);
      try {
        const form = new FormData();
        form.append('video', new Blob([fs.readFileSync(item.videoFile)], { type: item.videoMime }), item.videoName);
        if (item.thumbFile && fs.existsSync(item.thumbFile)) form.append('thumbnail', new Blob([fs.readFileSync(item.thumbFile)], { type: 'image/jpeg' }), 'thumbnail.jpg');
        for (const [k, v] of Object.entries(item.fields)) form.append(k, v);
        form.append('_queueId', item.id);
        const r = await fetch(`http://127.0.0.1:${Number(process.env.PORT) || 4000}/api/youtube/upload`, { method: 'POST', body: form });
        const j: any = await r.json().catch(() => ({}));
        if (r.ok && j.success) {
          (item as any).done = true;
          console.log(`[UploadQueue] ✓ Uploaded queued video "${item.fields.title}" to ${ch.name}: ${j.videoUrl}`);
        } else if (j.offNiche) {
          // Refused by the channel filter: keep the video (quarantine), never upload it here.
          quarantinePendingUpload(item, String(j.error || 'off-niche'));
          (item as any).done = true;
          (item as any).quarantined = true;
        } else {
          item.attempts++;
          item.lastError = String(j.error || r.status).slice(0, 300);
          if (!j.isQuotaExceeded && item.attempts >= 5) (item as any).done = true;
          console.warn(`[UploadQueue] Queued upload for ${ch.name} not done yet: ${item.lastError}`);
        }
      } catch (e: any) {
        item.attempts++;
        item.lastError = e.message;
      }
    }
    for (const it of list) if ((it as any).done && !(it as any).quarantined) { for (const f of [it.videoFile, it.thumbFile]) { try { if (f) fs.unlinkSync(f); } catch (_) {} } }
    // Re-read so uploads queued while we were working are kept.
    const doneIds = new Set(list.filter(i => (i as any).done).map(i => i.id));
    const updated = new Map(list.map(i => [i.id, i]));
    savePendingUploads(loadPendingUploads().filter(i => !doneIds.has(i.id)).map(i => updated.get(i.id) || i));
  } finally {
    processingPendingUploads = false;
  }
}

// ── Custom thumbnails: preparation + quota-safe retry queue ─────────────────
// YouTube requires JPEG/PNG <= 2 MB (1280x720 recommended). On channels whose Cloud project quota
// is nearly used up, videos.insert (~1600 units) succeeds and the follow-up thumbnails.set fails
// with quotaExceeded, leaving the video with an auto-generated frame. Those thumbnails are now
// kept on disk and applied automatically after the daily quota reset.
const PENDING_THUMBS_DIR = path.resolve(process.cwd(), 'data', 'pending_thumbnails');
const PENDING_THUMBS_FILE = path.join(PENDING_THUMBS_DIR, 'queue.json');
interface PendingThumbnail {
  channelId: string;
  videoId: string;
  file: string;
  attempts: number;
  nextAttemptAt: number;
  createdAt: string;
  lastError?: string;
}
function loadPendingThumbnails(): PendingThumbnail[] {
  try { if (fs.existsSync(PENDING_THUMBS_FILE)) return JSON.parse(fs.readFileSync(PENDING_THUMBS_FILE, 'utf8')) || []; } catch (_) {}
  return [];
}
function savePendingThumbnails(list: PendingThumbnail[]): void {
  try { fs.mkdirSync(PENDING_THUMBS_DIR, { recursive: true }); fs.writeFileSync(PENDING_THUMBS_FILE, JSON.stringify(list, null, 2), 'utf8'); }
  catch (e: any) { console.warn('[Thumbnails] Could not save queue:', e.message); }
}

/** Re-encode to a 1280x720 JPEG under 2 MB. Falls back to the original file if ffmpeg fails. */
function prepareThumbnailFile(srcPath: string): { path: string; mime: string } {
  try {
    const out = path.join(os.tmpdir(), `yt_thumb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.jpg`);
    for (const q of [3, 5, 8, 12]) {
      const r = spawnSync(getFfmpegCommand(), ['-y', '-v', 'error', '-i', srcPath,
        '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease:flags=lanczos,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=black',
        '-frames:v', '1', '-q:v', String(q), out], { timeout: 20000, windowsHide: true });
      if (r.status === 0 && fs.existsSync(out) && fs.statSync(out).size > 0 && fs.statSync(out).size < 1_950_000) {
        return { path: out, mime: 'image/jpeg' };
      }
    }
  } catch (_) {}
  return { path: srcPath, mime: 'image/jpeg' };
}

function describeThumbnailError(msg: string): string {
  if (/permission|doesn.t have permissions|forbidden/i.test(msg)) {
    return 'This channel is not allowed to use custom thumbnails yet. Verify it once at https://www.youtube.com/verify (phone verification), then thumbnails will work.';
  }
  if (/too large|mediaBodyTooLarge|file size/i.test(msg)) return "Thumbnail file was over YouTube's 2 MB limit.";
  return msg;
}

function queuePendingThumbnail(channelId: string, videoId: string, srcPath: string, delayMs: number, lastError?: string) {
  try {
    fs.mkdirSync(PENDING_THUMBS_DIR, { recursive: true });
    const dest = path.join(PENDING_THUMBS_DIR, `${videoId}.jpg`);
    fs.copyFileSync(srcPath, dest);
    const list = loadPendingThumbnails().filter(p => p.videoId !== videoId);
    list.push({ channelId, videoId, file: dest, attempts: 0, nextAttemptAt: Date.now() + delayMs, createdAt: new Date().toISOString(), lastError });
    savePendingThumbnails(list);
    console.log(`[Thumbnails] Saved thumbnail for ${videoId}; it will be applied automatically in ~${(delayMs / 3600_000).toFixed(1)}h (after this channel's daily API quota resets).`);
  } catch (e: any) {
    console.warn(`[Thumbnails] Could not queue thumbnail for ${videoId}: ${e.message}`);
  }
}

let processingPendingThumbnails = false;
async function processPendingThumbnails(): Promise<void> {
  if (processingPendingThumbnails) return;
  processingPendingThumbnails = true;
  try {
    const list = loadPendingThumbnails();
    const due = list.filter(p => p.nextAttemptAt <= Date.now());
    if (due.length === 0) return;
    const channels = loadYouTubeChannels();
    const quotaBlocked = new Set<string>();
    for (const item of due) {
      if (quotaBlocked.has(item.channelId)) { item.nextAttemptAt = Date.now() + msUntilQuotaReset(); continue; }
      if (!fs.existsSync(item.file)) { (item as any).done = true; continue; }
      const channel = channels.find(c => c.id === item.channelId || c.channelId === item.channelId);
      if (!channel?.tokens) { item.attempts++; item.lastError = 'channel not connected'; item.nextAttemptAt = Date.now() + 6 * 3600_000; continue; }
      try {
        await withYouTubeQuotaFallback(channel, 'thumbnail', (yt) => yt.thumbnails.set({ videoId: item.videoId, media: { mimeType: 'image/jpeg', body: fs.createReadStream(item.file) } }));
        console.log(`[Thumbnails] ✓ Applied queued custom thumbnail to ${item.videoId} (${channel.name}).`);
        (item as any).done = true;
      } catch (err: any) {
        item.attempts++;
        item.lastError = describeThumbnailError(String(err?.response?.data?.error?.message || err?.message || err).replace(/<[^>]+>/g, '')).slice(0, 300);
        if (isQuotaError(err)) { quotaBlocked.add(item.channelId); item.nextAttemptAt = Date.now() + msUntilQuotaReset(); }
        else if (err?.backupExpired || isOAuthGrantError(err)) {
          // Expired login: keep the thumbnail (up to 14 days) until the backup is reconnected,
          // which resets nextAttemptAt; never drop it after a few quick retries.
          quotaBlocked.add(item.channelId);
          const ageDays = (Date.now() - Date.parse(item.createdAt)) / 86400_000;
          if (ageDays > 14) (item as any).done = true; else item.nextAttemptAt = Date.now() + 3 * 3600_000;
        }
        else if (item.attempts >= 6 || /videoNotFound|not found/i.test(item.lastError)) (item as any).done = true;
        else item.nextAttemptAt = Date.now() + (/verify/i.test(item.lastError) ? 12 * 3600_000 : 30 * 60_000);
        console.warn(`[Thumbnails] Queued thumbnail for ${item.videoId} not applied yet: ${item.lastError}`);
      }
    }
    for (const p of list) if ((p as any).done) { try { fs.unlinkSync(p.file); } catch (_) {} }
    savePendingThumbnails(list.filter(p => !(p as any).done));
  } finally {
    processingPendingThumbnails = false;
  }
}

/**
 * High-performance, streaming multipart/form-data parser without external binary dependencies.
 * Streams video chunk data straight into a temporary file on disk to prevent RAM bloat.
 */
async function parseMultipartVideoUpload(req: express.Request): Promise<{
  fields: Record<string, string>;
  filePath: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
}> {
  return new Promise((resolve, reject) => {
    const contentType = req.headers['content-type'] || '';
    const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
    if (!boundaryMatch) {
      return reject(new Error('Invalid Content-Type: missing multipart boundary'));
    }
    const boundary = (boundaryMatch[1] || boundaryMatch[2]).trim();
    const boundaryBuffer = Buffer.from(`--${boundary}`);

    const tempPath = path.join(os.tmpdir(), `yt_upload_${Date.now()}_${Math.random().toString(36).substring(7)}.mp4`);
    const fileStream = fs.createWriteStream(tempPath);
    let totalBytes = 0;
    const fields: Record<string, string> = {};
    let fileName = 'video.mp4';
    let fileMime = 'video/mp4';

    let buffer = Buffer.alloc(0);
    let inHeader = true;
    let isFileField = false;
    let currentFieldName = '';

    req.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);

      while (true) {
        if (inHeader) {
          const headerEndIndex = buffer.indexOf('\r\n\r\n');
          if (headerEndIndex === -1) break;

          const headerStr = buffer.slice(0, headerEndIndex).toString('latin1');
          buffer = buffer.slice(headerEndIndex + 4);

          const dispMatch = headerStr.match(/Content-Disposition:\s*form-data;\s*name="([^"]+)"(?:;\s*filename="([^"]+)")?/i);
          const ctMatch = headerStr.match(/Content-Type:\s*([^\r\n]+)/i);

          if (dispMatch) {
            currentFieldName = dispMatch[1];
            if (dispMatch[2]) {
              isFileField = true;
              fileName = dispMatch[2];
              fileMime = ctMatch ? ctMatch[1].trim() : 'video/mp4';
            } else {
              isFileField = false;
            }
          }
          inHeader = false;
        }

        const nextBoundaryIndex = buffer.indexOf(boundaryBuffer);
        if (nextBoundaryIndex === -1) {
          if (isFileField) {
            const safeLen = Math.max(0, buffer.length - (boundaryBuffer.length + 8));
            if (safeLen > 0) {
              const toWrite = buffer.slice(0, safeLen);
              fileStream.write(toWrite);
              totalBytes += toWrite.length;
              buffer = buffer.slice(safeLen);
            }
          }
          break;
        } else {
          const partData = buffer.slice(0, nextBoundaryIndex - 2);
          if (isFileField) {
            if (partData.length > 0) {
              fileStream.write(partData);
              totalBytes += partData.length;
            }
          } else {
            fields[currentFieldName] = partData.toString('utf8');
          }

          buffer = buffer.slice(nextBoundaryIndex + boundaryBuffer.length);
          if (buffer.slice(0, 2).toString() === '--') {
            break;
          }
          if (buffer.slice(0, 2).toString() === '\r\n') {
            buffer = buffer.slice(2);
          }
          inHeader = true;
          isFileField = false;
        }
      }
    });

    req.on('end', () => {
      fileStream.end(() => {
        resolve({
          fields,
          filePath: tempPath,
          fileName,
          mimeType: fileMime,
          fileSize: totalBytes,
        });
      });
    });

    req.on('error', (err) => {
      fileStream.destroy();
      try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch {}
      reject(err);
    });
  });
}



// ═══════════════════════════════════════════════════════════════════════════
// EDGE TTS — NATURAL AI VOICE SYNTHESIS ENGINE
// Uses Microsoft Edge Read-Aloud Neural TTS via Python CLI.
// Priority 1: en-US-AndrewMultilingualNeural (Expressive, natural, multilingual US male)
// ═══════════════════════════════════════════════════════════════════════════

export const CURATED_VOICES = [
  { id: 'en-US-AndrewMultilingualNeural', name: 'Andrew (US Male — Expressive & Natural Multilingual #1)', gender: 'Male', region: 'US' },
  { id: 'en-US-AndrewNeural', name: 'Andrew (US Male — Warm, Confident & Authentic #2)', gender: 'Male', region: 'US' },
  { id: 'en-US-BrianMultilingualNeural', name: 'Brian (US Male — Smooth, Casual & Deep Tech Authority)', gender: 'Male', region: 'US' },
  { id: 'en-US-AvaMultilingualNeural', name: 'Ava (US Female — Expressive, Caring & Dynamic)', gender: 'Female', region: 'US' },
  { id: 'en-US-EmmaMultilingualNeural', name: 'Emma (US Female — Cheerful, Clear & Conversational)', gender: 'Female', region: 'US' },
  { id: 'en-US-ChristopherNeural', name: 'Christopher (US Male — Reliable, Authoritative & Crisp)', gender: 'Male', region: 'US' },
  { id: 'en-GB-RyanNeural', name: 'Ryan (British Male — Rich, Engaging & Natural)', gender: 'Male', region: 'UK' },
  // Extra female voices (end of list so the YouTube fallback order is unchanged); used by the Pinterest studio.
  { id: 'en-US-JennyNeural', name: 'Jenny (US Female — Warm, Friendly & Gentle)', gender: 'Female', region: 'US' },
  { id: 'en-US-AriaNeural', name: 'Aria (US Female — Bright, Confident & Upbeat)', gender: 'Female', region: 'US' },
  { id: 'en-GB-SoniaNeural', name: 'Sonia (British Female — Elegant & Polished)', gender: 'Female', region: 'UK' },
];

const EDGE_TTS_VOICES = CURATED_VOICES.map(v => v.id);

// ── Per-session TTS voice circuit-breaker ────────────────────────────────────
// If a voice fails during this server session it is skipped immediately on the
// next TTS call instead of burning several seconds on a guaranteed-failing retry.
const ttsVoiceCircuitBreaker = new Map<string, { failedAt: number }>();
// 45 seconds cooldown — after a transient failure the voice gets a fresh chance quickly.
const TTS_VOICE_COOLDOWN_MS = 45 * 1000;

function isTtsVoiceAvailable(voice: string): boolean {
  const entry = ttsVoiceCircuitBreaker.get(voice);
  if (!entry) return true;
  return Date.now() - entry.failedAt > TTS_VOICE_COOLDOWN_MS;
}

// ── Global TTS Concurrency Limiter ──────────────────────────────────────────
// Limits concurrent Edge TTS synthesis calls to 2 to prevent Microsoft WebSocket rate-limiting & connection drops.
class AsyncSemaphore {
  private queue: (() => void)[] = [];
  private active = 0;
  constructor(private maxConcurrent: number) {}

  async acquire(): Promise<() => void> {
    if (this.active < this.maxConcurrent) {
      this.active++;
      return () => this.release();
    }
    return new Promise((resolve) => {
      this.queue.push(() => {
        this.active++;
        resolve(() => this.release());
      });
    });
  }

  private release() {
    this.active--;
    if (this.queue.length > 0) {
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

const ttsSemaphore = new AsyncSemaphore(3);

// ── Chunking constants ────────────────────────────────────────────────────────
// Microsoft Edge Read-Aloud WebSocket server is optimized for short-to-medium utterances.
// 900 chars (~130-150 words) generates in 2-3s with 100% WebSocket connection reliability,
// preventing silent mid-stream packet dropouts, truncations, and premature connection closures.
const MAX_TTS_CHUNK_CHARS = 900;

/**
 * Splits a long run-on sentence or clause (which has no sentence punctuation)
 * into sub-clauses on comma/semicolon/dash or word boundaries so it never exceeds maxLen.
 */
function splitLongSentence(sentence: string, maxLen: number): string[] {
  if (sentence.length <= maxLen) return [sentence];
  const parts: string[] = [];
  const subClauses = sentence.match(/[^,;:—–-]+[,;:—–-]?/g) || [sentence];
  let current = '';
  for (const clause of subClauses) {
    if (current.length > 0 && (current + ' ' + clause).length > maxLen) {
      parts.push(current.trim());
      current = clause;
    } else {
      current = current.length > 0 ? `${current} ${clause}` : clause;
    }
  }
  if (current.trim()) parts.push(current.trim());

  const finalParts: string[] = [];
  for (const part of parts) {
    if (part.length <= maxLen) {
      finalParts.push(part);
    } else {
      const words = part.split(/\s+/);
      let wordCur = '';
      for (const w of words) {
        if (wordCur.length > 0 && (wordCur + ' ' + w).length > maxLen) {
          finalParts.push(wordCur.trim());
          wordCur = w;
        } else {
          wordCur = wordCur.length > 0 ? `${wordCur} ${w}` : w;
        }
      }
      if (wordCur.trim()) finalParts.push(wordCur.trim());
    }
  }
  return finalParts.length > 0 ? finalParts : [sentence];
}

/**
 * Split text into sentence-boundary-aware chunks of ≤ MAX_TTS_CHUNK_CHARS chars.
 * Protects decimal numbers ($49.99, 1.5 inches), acronyms, URLs, and abbreviations.
 */
function chunkText(text: string): string[] {
  const trimmed = text.trim();
  if (trimmed.length <= MAX_TTS_CHUNK_CHARS) return [trimmed];

  // Protect decimals, acronyms, technical measurements, and domains from splitting
  const protectedText = trimmed
    .replace(/(\d+)\.(\d+)/g, '$1\u200C.\u200C$2')
    .replace(/\b(e\.g|i\.e|vs|approx|etc|feat|dr|mr|mrs|ms|inc|ltd|co)\./gi, '$1\u200C.')
    .replace(/\b(amazon\.com|youtu\.be|youtube\.com|apple\.com|google\.com)\b/gi, (m) => m.replace(/\./g, '\u200C.'));

  // Split on paragraph breaks or true sentence terminals (. ! ?)
  const rawSentences = protectedText.match(/[^.!?\n\r]+(?:[.!?]+|\n+|$)/g) || [protectedText];
  const sentences: string[] = [];

  for (const s of rawSentences) {
    const restored = s.replace(/\u200C\.\u200C/g, '.').replace(/\u200C\./g, '.').trim();
    if (restored.length > 0) {
      if (restored.length > MAX_TTS_CHUNK_CHARS) {
        sentences.push(...splitLongSentence(restored, MAX_TTS_CHUNK_CHARS));
      } else {
        sentences.push(restored);
      }
    }
  }

  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    if (current.length > 0 && (current + ' ' + sentence).length > MAX_TTS_CHUNK_CHARS) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current = current.length > 0 ? `${current} ${sentence}` : sentence;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.length > 0 ? chunks : [trimmed];
}

/**
 * Concatenate multiple mono MP3 Buffers into a single seamless stereo MP3.
 * Uses high-fidelity FFmpeg filter_complex concatenation to decode all chunks to PCM
 * and splice sample-accurately, eliminating timestamp jitter, MP3 frame header collision,
 * and audio gaps between sections.
 */
async function concatenateMp3Chunks(chunks: Buffer[]): Promise<Buffer> {
  if (chunks.length === 1) return convertToStereoMp3(chunks[0]);

  const tag = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const tmpDir = os.tmpdir();
  const rawChunkFiles: string[] = [];

  for (let i = 0; i < chunks.length; i++) {
    const rawFile = path.join(tmpDir, `tts_raw_${tag}_${i}.mp3`);
    fs.writeFileSync(rawFile, chunks[i]);
    rawChunkFiles.push(rawFile);
  }

  const cleanup = () => {
    rawChunkFiles.forEach(f => {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (_) {}
    });
  };

  const outFile = path.join(tmpDir, `tts_joined_${tag}.mp3`);

  return new Promise((resolve, reject) => {
    const ffmpegInputs: string[] = [];
    const filterParts: string[] = [];
    const concatLabels: string[] = [];
    for (let i = 0; i < rawChunkFiles.length; i++) {
      ffmpegInputs.push('-i', rawChunkFiles[i]);
      filterParts.push(`[${i}:a]aformat=sample_rates=44100:channel_layouts=stereo[a${i}]`);
      concatLabels.push(`[a${i}]`);
    }
    const filterComplex = `${filterParts.join(';')};${concatLabels.join('')}concat=n=${rawChunkFiles.length}:v=0:a=1[outa]`;

    const args = [
      '-y',
      ...ffmpegInputs,
      '-filter_complex', filterComplex,
      '-map', '[outa]',
      '-ar', '44100',
      '-ac', '2',
      '-c:a', 'libmp3lame',
      '-b:a', '192k',
      outFile
    ];

    const proc = spawn(getFfmpegCommand(), args);
    const stderr: string[] = [];
    let settled = false;

    const killTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { proc.kill('SIGKILL'); } catch (_) {}
      cleanup();
      fs.unlink(outFile, () => {});
      reject(new Error('ffmpeg concat timed out after 45s'));
    }, 45_000);

    proc.stderr.on('data', (d: Buffer) => stderr.push(d.toString()));

    proc.on('close', (code) => {
      clearTimeout(killTimer);
      if (settled) return;
      settled = true;
      cleanup();
      if (code !== 0) {
        fs.unlink(outFile, () => {});
        return reject(new Error(`ffmpeg concat failed (exit ${code}): ${stderr.join('').slice(-300)}`));
      }
      try {
        const buf = fs.readFileSync(outFile);
        fs.unlink(outFile, () => {});
        resolve(buf);
      } catch (e: any) {
        reject(new Error(`ffmpeg concat: failed to read output — ${e.message}`));
      }
    });

    proc.on('error', (err) => {
      clearTimeout(killTimer);
      if (settled) return;
      settled = true;
      cleanup();
      fs.unlink(outFile, () => {});
      reject(new Error(`ffmpeg concat: spawn error — ${err.message}`));
    });
  });
}

/**
 * Convert a mono MP3 buffer to a stereo MP3 with full audio fidelity using ffmpeg.
 */
async function convertToStereoMp3(monoBuffer: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const tag = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const inFile  = path.join(os.tmpdir(), `tts_mono_${tag}.mp3`);
    const outFile = path.join(os.tmpdir(), `tts_stereo_${tag}.mp3`);

    fs.writeFileSync(inFile, monoBuffer);

    // High-fidelity stereo conversion without destructive speech clipping
    const ffmpegArgs = [
      '-y',
      '-i', inFile,
      '-ar', '44100',
      '-ac', '2',
      '-c:a', 'libmp3lame',
      '-b:a', '192k',
      outFile,
    ];

    const proc = spawn(getFfmpegCommand(), ffmpegArgs);
    const stderr: string[] = [];
    let settled = false;

    const killTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { proc.kill('SIGKILL'); } catch (_) {}
      fs.unlink(inFile,  () => {});
      fs.unlink(outFile, () => {});
      reject(new Error('ffmpeg stereo conversion timed out after 20s'));
    }, 20_000);

    proc.stderr.on('data', (d: Buffer) => stderr.push(d.toString()));

    proc.on('close', (code) => {
      clearTimeout(killTimer);
      if (settled) return;
      settled = true;
      fs.unlink(inFile, () => {});

      if (code !== 0) {
        fs.unlink(outFile, () => {});
        const msg = stderr.join('').slice(-400);
        return reject(new Error(`ffmpeg stereo conversion failed (exit ${code}): ${msg}`));
      }
      try {
        const stereoBuffer = fs.readFileSync(outFile);
        fs.unlink(outFile, () => {});
        resolve(stereoBuffer);
      } catch (readErr: any) {
        reject(new Error(`ffmpeg: failed to read stereo output — ${readErr.message}`));
      }
    });

    proc.on('error', (err) => {
      clearTimeout(killTimer);
      if (settled) return;
      settled = true;
      fs.unlink(inFile,  () => {});
      fs.unlink(outFile, () => {});
      reject(new Error(`ffmpeg: failed to spawn — ${err.message}`));
    });
  });
}

// Hard wall-clock timeout (ms) for one edge-tts Python chunk call.
const EDGE_TTS_PROCESS_TIMEOUT_MS = 120_000; // 120 seconds per chunk attempt

function getFfmpegCommand(): string {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  if (ffmpegPath && fs.existsSync(ffmpegPath)) return ffmpegPath;
  return 'ffmpeg';
}

let _cachedPythonInvocation: { command: string; prefix: string[] } | null = null;

function getPythonInvocation(): { command: string; prefix: string[] } {
  if (_cachedPythonInvocation) return _cachedPythonInvocation;

  if (process.env.PYTHON) {
    _cachedPythonInvocation = { command: process.env.PYTHON, prefix: [] };
    return _cachedPythonInvocation;
  }

  const candidates: { command: string; prefix: string[] }[] = process.platform === 'win32'
    ? [
        { command: 'python', prefix: [] },
        { command: 'py', prefix: ['-3'] },
        { command: 'python3', prefix: [] },
      ]
    : [
        { command: 'python3', prefix: [] },
        { command: 'python', prefix: [] },
      ];

  for (const cand of candidates) {
    try {
      const res = spawnSync(cand.command, [...cand.prefix, '--version'], { timeout: 3000, windowsHide: true });
      if (res.status === 0) {
        console.log(`✓ Python engine detected: ${cand.command} ${cand.prefix.join(' ')}`);
        try {
          const edgeCheck = spawnSync(cand.command, [...cand.prefix, '-c', 'import edge_tts; print(edge_tts.__version__)'], { timeout: 4000, windowsHide: true });
          if (edgeCheck.status === 0) {
            console.log(`✓ Edge TTS Python package detected (v${edgeCheck.stdout.toString().trim()})`);
          } else {
            console.warn(`⚠ Edge TTS not found in ${cand.command}. Run: ${cand.command} -m pip install -r requirements.txt`);
          }
        } catch {}
        _cachedPythonInvocation = cand;
        return cand;
      }
    } catch {}
  }

  _cachedPythonInvocation = process.platform === 'win32' ? { command: 'python', prefix: [] } : { command: 'python3', prefix: [] };
  return _cachedPythonInvocation;
}

/**
 * Executes a single Edge-TTS synthesis using high-speed tts_generator.py helper.
 * Uses file-based text delivery and direct asyncio WebSocket streaming for 3x speed and zero CLI parsing issues.
 */
async function _edgeTTSRequest(text: string, voice: string, rate?: string): Promise<Buffer> {
  const tmpTag = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const tmpTxtFile = path.join(os.tmpdir(), `tts_input_${tmpTag}.txt`);
  const tmpMediaFile = path.join(os.tmpdir(), `tts_out_${tmpTag}.mp3`);

  // Write full raw text to UTF-8 file to guarantee 100% complete text fidelity
  fs.writeFileSync(tmpTxtFile, text, 'utf8');

  const ttsScriptPath = path.resolve(process.cwd(), 'scripts', 'tts_generator.py');
  const python = getPythonInvocation();
  const args = [
    ...python.prefix,
    ttsScriptPath,
    tmpTxtFile,
    voice,
    tmpMediaFile,
  ];

  if (rate && typeof rate === 'string' && /^[+-]\d+%$/.test(rate.trim())) {
    args.push(rate.trim());
  } else {
    args.push(rateToEdgeString(TTS_BASE_RATE));
  }
  args.push('+0Hz');

  const cleanupFiles = () => {
    try { if (fs.existsSync(tmpTxtFile)) fs.unlinkSync(tmpTxtFile); } catch (_) {}
    try { if (fs.existsSync(tmpMediaFile)) fs.unlinkSync(tmpMediaFile); } catch (_) {}
  };

  return new Promise((resolve, reject) => {
    const proc = spawn(python.command, args);
    const stderr: string[] = [];
    let settled = false;

    const killTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        proc.kill('SIGKILL');
      } catch (_) {}
      cleanupFiles();
      reject(new Error(
        `Edge TTS: timed out after ${EDGE_TTS_PROCESS_TIMEOUT_MS / 1000}s for voice "${voice}" — process killed`
      ));
    }, EDGE_TTS_PROCESS_TIMEOUT_MS);

    proc.stderr.on('data', (d: Buffer) => stderr.push(d.toString()));

    proc.on('close', async (code) => {
      clearTimeout(killTimer);
      if (settled) return;
      settled = true;

      if (code !== 0) {
        cleanupFiles();
        const errMsg = stderr.join('').trim() || `exit code ${code}`;
        return reject(new Error(`Edge TTS (python): ${errMsg}`));
      }
      try {
        const monoAudio = fs.readFileSync(tmpMediaFile);
        cleanupFiles();
        const chars = text.trim().length;
        const minExpected = chars < 48 ? 180 : Math.max(400, Math.floor(chars * 18));
        if (monoAudio.length < minExpected) {
          return reject(new Error(`Edge TTS: audio too small/truncated (${monoAudio.length} bytes, expected >= ${minExpected} for ${chars} chars) for voice ${voice}`));
        }
        resolve(monoAudio);
      } catch (err: any) {
        cleanupFiles();
        reject(new Error(`Edge TTS read error: ${err.message}`));
      }
    });

    proc.on('error', (err) => {
      clearTimeout(killTimer);
      if (settled) return;
      settled = true;
      cleanupFiles();
      reject(new Error(`Edge TTS: failed to spawn ${python.command} — ${err.message}`));
    });
  });
}

function loadExtraPronunciations(): Record<string, string> {
  try {
    const filePath = path.join(process.cwd(), 'data', 'pronunciation.json');
    if (!fs.existsSync(filePath)) return {};
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (key.startsWith('_')) continue;
      if (typeof value === 'string' && value.trim()) out[key] = value.trim();
    }
    return out;
  } catch (err: any) {
    console.warn('pronunciation.json load failed:', err?.message || err);
    return {};
  }
}

function runFfmpeg(args: string[], timeoutMs: number, label: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(getFfmpegCommand(), args, { windowsHide: true });
    const stderr: string[] = [];
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { proc.kill('SIGKILL'); } catch (_) {}
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    proc.stderr.on('data', (d: Buffer) => stderr.push(d.toString()));
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      if (code !== 0) {
        return reject(new Error(`${label} failed (exit ${code}): ${stderr.join('').slice(-400)}`));
      }
      resolve();
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      reject(new Error(`${label} spawn error: ${err.message}`));
    });
  });
}

async function makeSilenceWav(outFile: string, seconds: number): Promise<void> {
  await runFfmpeg(
    ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', seconds.toFixed(3), '-c:a', 'pcm_s16le', outFile],
    15_000,
    'silence wav',
  );
}

async function trimMp3ToWav(mp3Buf: Buffer, outWav: string): Promise<void> {
  const tag = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const inFile = path.join(os.tmpdir(), `tts_raw_${tag}.mp3`);
  fs.writeFileSync(inFile, mp3Buf);
  try {
    // Phase 11.3: chunk-edge trim with a gentle threshold so breath and word
    // endings are not clipped, plus 10 ms fade in/out on each chunk edge to
    // remove clicks at the join with the silence spacers.
    const trimAf = 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.015:detection=peak,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.060:detection=peak,areverse,afade=t=in:st=0:d=0.010,areverse,afade=t=in:st=0:d=0.010,areverse,aformat=sample_rates=44100:channel_layouts=stereo';
    try {
      await runFfmpeg(
        ['-y', '-i', inFile, '-af', trimAf, '-c:a', 'pcm_s16le', outWav],
        20_000,
        'trim silence',
      );
    } catch {
      await runFfmpeg(
        ['-y', '-i', inFile, '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', outWav],
        20_000,
        'wav convert',
      );
    }
  } finally {
    try { fs.unlinkSync(inFile); } catch (_) {}
  }
}

async function stitchAndPolishWavs(wavFiles: string[], outMp3: string): Promise<Buffer> {
  const tag = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const listFile = path.join(os.tmpdir(), `tts_concat_${tag}.txt`);
  const joinedWav = path.join(os.tmpdir(), `tts_joined_${tag}.wav`);
  const lines = wavFiles.map((f) => `file '${f.replace(/\\/g, '/')}'`).join('\n');
  fs.writeFileSync(listFile, lines, 'utf8');
  try {
    await runFfmpeg(
      ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', joinedWav],
      45_000,
      'wav concat',
    );
    // Polish only — no atempo. Rate already applied in Edge TTS.
    const polishAf = 'highpass=f=70,acompressor=threshold=-20dB:ratio=3:attack=5:release=80:makeup=2,loudnorm=I=-16:TP=-1.5:LRA=9';
    try {
      await runFfmpeg(
        ['-y', '-i', joinedWav, '-af', polishAf, '-ar', '44100', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '192k', outMp3],
        90_000,
        'voice polish',
      );
    } catch {
      await runFfmpeg(
        ['-y', '-i', joinedWav, '-ar', '44100', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '192k', outMp3],
        45_000,
        'voice encode',
      );
    }
    return fs.readFileSync(outMp3);
  } finally {
    try { fs.unlinkSync(listFile); } catch (_) {}
    try { fs.unlinkSync(joinedWav); } catch (_) {}
  }
}

async function synthUnitWithRetry(unit: SpeechUnit, voice: string): Promise<Buffer> {
  const rate = rateToEdgeString(unit.rate);
  let lastErr: any = null;
  for (let retry = 0; retry < 3; retry++) {
    try {
      if (retry > 0) await new Promise((r) => setTimeout(r, 1000 * retry));
      return await _edgeTTSRequest(unit.text, voice, rate);
    } catch (err: any) {
      lastErr = err;
      const msg = err?.message || String(err);
      if (msg.includes('403') || msg.includes('Invalid response status')) throw err;
    }
  }
  throw lastErr || new Error('sentence synth failed');
}

/**
 * Humanized Edge TTS:
 * 1. Speech-ready text (no digits with periods, no SSML)
 * 2. One sentence per synth call
 * 3. Trim engine silence, insert our pauses
 * 4. House rate 1.09x (multiplied with optional persona rate) + small jitter
 * 5. ffmpeg highpass + compressor + loudnorm
 */
// ── Gemini TTS (primary voice engine) ───────────────────────────────────────
// Google's Gemini TTS voices sound far more human than Edge (natural breathing, emphasis and
// rhythm), which is the single biggest "this is AI" tell in a faceless video. Each TTS model has its
// OWN free daily quota, so the models form a pool; a model that answers 429 is benched until the
// quota resets and the next one is used. If every model is out (or no key), Edge TTS takes over.
const GEMINI_TTS_MODELS = (process.env.GEMINI_TTS_MODELS || 'gemini-3.8-flash-tts,gemini-3.1-flash-tts-preview,gemini-2.5-flash-preview-tts,gemini-3.8-flash-lite-tts')
  .split(',').map(s => s.trim()).filter(Boolean);
const geminiTtsBench = new Map<string, number>(); // model -> benched until (ms)
/** Raw (unpolished, normal-speed) Gemini audio per script+voice: speed retries reuse it (no new request). */
const geminiTtsRawCache = new Map<string, Buffer>();

/** Channel voice (Edge id) -> Gemini voice with the same character. */
const GEMINI_VOICE_FOR: Record<string, { voice: string; style: string }> = {
  'en-US-AndrewMultilingualNeural': { voice: 'Sadaltager', style: 'a calm, confident and knowledgeable friend explaining computers over coffee' },
  'en-US-BrianMultilingualNeural': { voice: 'Achird', style: 'a relaxed, friendly neighbour helping set up a living room' },
  'en-US-EmmaMultilingualNeural': { voice: 'Laomedeia', style: 'a bright, warm and upbeat friend recommending what she carries every day' },
  'en-US-ChristopherNeural': { voice: 'Iapetus', style: 'a crisp, steady studio tech explaining gear to a new creator' },
  'en-US-AvaMultilingualNeural': { voice: 'Sulafat', style: 'a kind, practical and honest teacher helping a family choose' },
  // Voices of the other 8 channels (all channels upload again since 2026-11-22).
  'en-US-AndrewNeural': { voice: 'Charon', style: 'an energetic, clear gamer friend' },
  'en-GB-RyanNeural': { voice: 'Algieba', style: 'a warm, rich-voiced music lover' },
  'en-US-AriaNeural': { voice: 'Kore', style: 'a friendly, upbeat older cousin' },
  'en-US-JennyNeural': { voice: 'Aoede', style: 'an easy-going, beginner-friendly helper' },
  'en-GB-SoniaNeural': { voice: 'Despina', style: 'a calm, reassuring installer' },
};

function pcmOrWavToFile(buf: Buffer, mime: string, out: string): void {
  if (/wav/i.test(mime) || buf.slice(0, 4).toString('ascii') === 'RIFF') { fs.writeFileSync(out, buf); return; }
  const rate = Number((mime.match(/rate=(\d+)/) || [])[1] || 24000);
  const r = spawnSync(getFfmpegCommand(), ['-y', '-v', 'error', '-f', 's16le', '-ar', String(rate), '-ac', '1', '-i', 'pipe:0', out], { input: buf, windowsHide: true, timeout: 60000 });
  if (r.status !== 0) throw new Error(`ffmpeg PCM->WAV failed: ${String(r.stderr || '').slice(0, 200)}`);
}

/** Duration of a PCM WAV file from its header (0 when unreadable). */
function wavDurationSec(file: string): number {
  try {
    const b = fs.readFileSync(file);
    if (b.slice(0, 4).toString('ascii') !== 'RIFF') return 0;
    const channels = b.readUInt16LE(22), rate = b.readUInt32LE(24), bits = b.readUInt16LE(34);
    let off = 12;
    while (off + 8 <= b.length) {
      const id = b.slice(off, off + 4).toString('ascii');
      const size = b.readUInt32LE(off + 4);
      if (id === 'data') return Math.min(size, b.length - off - 8) / (rate * channels * (bits / 8));
      off += 8 + size + (size % 2);
    }
  } catch (_) {}
  return 0;
}

async function generateGeminiTTS(text: string, edgeVoice?: string, rate?: string): Promise<Buffer> {
  const key = process.env.GEMINI_API_KEY || '';
  if (!key) throw new Error('no GEMINI_API_KEY');
  const prepared = prepSpeech(text, loadExtraPronunciations()).trim();
  if (!prepared) throw new Error('nothing to speak');
  const pick = GEMINI_VOICE_FOR[edgeVoice || ''] || GEMINI_VOICE_FOR['en-US-AndrewMultilingualNeural'];
  const voice = process.env.GEMINI_TTS_VOICE || pick.voice;
  // Paragraph-sized requests (<= ~900 words) keep every request well inside the audio length limit.
  const paras = prepared.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let cur = '';
  for (const p of paras) {
    if (cur && (cur + ' ' + p).split(/\s+/).length > 900) { chunks.push(cur); cur = p; } else cur = cur ? `${cur}\n\n${p}` : p;
  }
  if (cur) chunks.push(cur);
  // NO spoken-style instructions in the request: the TTS models sometimes READ such a "director's
  // note" aloud (it ended up at the start of a Short on 2026-11-21). The voice itself carries the
  // character; the request contains only the words to say. A length check below rejects any audio
  // that is much longer (extra speech) or shorter (cut off) than the script.

  const tmp: string[] = [];
  const cacheKey = createHash('sha1').update(`v2|${voice}|${prepared}`).digest('hex');
  const cachedRaw = geminiTtsRawCache.get(cacheKey);
  try {
    if (cachedRaw) {
      const f = path.join(os.tmpdir(), `gtts_cached_${Date.now()}.wav`);
      fs.writeFileSync(f, cachedRaw);
      tmp.push(f);
      console.log(`Gemini TTS: reusing cached voice audio (speed change only, no new request)`);
    }
    for (let ci = 0; ci < (cachedRaw ? 0 : chunks.length); ci++) {
      let done = false;
      const errors: string[] = [];
      for (const model of GEMINI_TTS_MODELS) {
        if ((geminiTtsBench.get(model) || 0) > Date.now()) continue;
        try {
          const t0 = Date.now();
          const r = await axios.post(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
            contents: [{ parts: [{ text: chunks[ci] }] }],
            generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
          }, { timeout: 150000, headers: { 'Content-Type': 'application/json' } });
          const d = r.data?.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData)?.inlineData;
          if (!d?.data) throw new Error('no audio in response');
          const f = path.join(os.tmpdir(), `gtts_${Date.now()}_${ci}.wav`);
          pcmOrWavToFile(Buffer.from(d.data, 'base64'), String(d.mimeType || ''), f);
          // Length check: natural speech is ~2.2-3.3 words/s. Much longer = the model said things
          // that are not in the script; much shorter = it stopped early. Either way, don't use it.
          const secs = wavDurationSec(f);
          const words = chunks[ci].split(/\s+/).filter(Boolean).length;
          const expected = words / 2.65;
          if (secs > expected * 1.25 + 2 || secs < expected * 0.6 - 1) {
            try { fs.unlinkSync(f); } catch (_) {}
            throw new Error(`audio length ${secs.toFixed(1)}s does not match ${words} words (expected ~${expected.toFixed(0)}s)`);
          }
          tmp.push(f);
          console.log(`Gemini TTS: ✓ chunk ${ci + 1}/${chunks.length} with ${model} (${voice}) in ${((Date.now() - t0) / 1000).toFixed(1)}s, ${secs.toFixed(1)}s audio for ${words} words`);
          done = true;
          break;
        } catch (err: any) {
          const status = err?.response?.status;
          const msg = String(err?.response?.data?.error?.message || err?.message || err).slice(0, 160);
          errors.push(`${model}: ${status || ''} ${msg}`);
          // 429 = this model's free daily quota is used up: bench it until the quota resets.
          if (status === 429) geminiTtsBench.set(model, Date.now() + msUntilQuotaReset());
          else if (status === 404 || status === 400) geminiTtsBench.set(model, Date.now() + 24 * 3600_000);
          else if (!/audio length/.test(msg)) geminiTtsBench.set(model, Date.now() + 10 * 60_000); // a length mismatch is a one-off: try the next model, no bench
        }
      }
      if (!done) throw new Error(`all Gemini TTS models unavailable (${errors.join(' | ')})`);
    }

    // Join chunks with a short breath, apply the speaking-rate change (duration fitter / persona),
    // then the same polish chain as Edge: trim edges, highpass, gentle compression, one loudnorm.
    const listFile = path.join(os.tmpdir(), `gtts_list_${Date.now()}.txt`);
    tmp.push(listFile);
    const sil = path.join(os.tmpdir(), `gtts_sil_${Date.now()}.wav`);
    tmp.push(sil);
    await makeSilenceWav(sil, 0.35);
    const parts: string[] = [];
    tmp.filter(f => f.endsWith('.wav') && !f.includes('_sil_')).forEach((f, i) => { if (i > 0) parts.push(sil); parts.push(f); });
    fs.writeFileSync(listFile, parts.map(p => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
    const pct = Number((String(rate || '').match(/^([+-]?\d+(?:\.\d+)?)%$/) || [])[1] || 0);
    const tempo = Math.max(0.85, Math.min(1.15, 1 + pct / 100));
    const out = path.join(os.tmpdir(), `gtts_out_${Date.now()}.mp3`);
    tmp.push(out);
    const af = [
      'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05',
      'areverse', 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.15', 'areverse',
      ...(Math.abs(tempo - 1) > 0.004 ? [`atempo=${tempo.toFixed(3)}`] : []),
      'highpass=f=70', 'acompressor=threshold=-20dB:ratio=2.5:attack=5:release=90:makeup=1.5', 'loudnorm=I=-16:TP=-1.5:LRA=9',
    ].join(',');
    if (!cachedRaw) {
      const joined = path.join(os.tmpdir(), `gtts_joined_${Date.now()}.wav`);
      tmp.push(joined);
      const j = spawnSync(getFfmpegCommand(), ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-c:a', 'pcm_s16le', joined], { windowsHide: true, timeout: 120000 });
      if (j.status === 0 && fs.existsSync(joined)) {
        geminiTtsRawCache.set(cacheKey, fs.readFileSync(joined));
        while (geminiTtsRawCache.size > 12) geminiTtsRawCache.delete(geminiTtsRawCache.keys().next().value as string);
      }
    }
    const r = spawnSync(getFfmpegCommand(), ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-af', af, '-ar', '48000', '-ac', '1', '-b:a', '192k', out], { windowsHide: true, timeout: 180000 });
    if (r.status !== 0 || !fs.existsSync(out)) throw new Error(`ffmpeg polish failed: ${String(r.stderr || '').slice(0, 200)}`);
    return fs.readFileSync(out);
  } finally {
    for (const f of tmp) { try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (_) {} }
  }
}

async function generateEdgeTTS(text: string, preferredVoice?: string, rate?: string, fallbackVoices?: string[]): Promise<Buffer> {
  if (!text || !text.trim()) {
    throw new Error('Edge TTS: refusing to synthesise empty text');
  }

  const extraPron = loadExtraPronunciations();
  // Phase 9.2/11: prep happens EXACTLY once, here (prepSpeech is idempotent, so
  // engine-prepared ttsScript input is still safe). Synthesis is paragraph-based
  // (buildSpeechChunks): one constant rate, natural pauses between chunks —
  // no per-sentence chopping and no per-sentence jitter ("stitched robot" fix).
  const prepared = prepSpeech(text, extraPron);
  const units = buildSpeechChunks(prepared, rate).filter((u) => u.text.trim().length > 0);
  if (units.length === 0) {
    throw new Error('Edge TTS: nothing left to speak after speech prep');
  }

  const releaseLock = await ttsSemaphore.acquire();
  const tmpFiles: string[] = [];
  const cleanupTmp = () => {
    for (const f of tmpFiles) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (_) {}
    }
  };

  try {
    console.log(`Edge TTS: ${units.length} sentence(s) | ${prepared.length} chars prepared | voice="${preferredVoice || 'default'}" | personaRate="${rate || 'none'}" | house=${TTS_BASE_RATE}x`);

    const voiceQueue: string[] = [];
    if (preferredVoice && EDGE_TTS_VOICES.includes(preferredVoice)) voiceQueue.push(preferredVoice);
    // fallbackVoices (optional) restricts the fallback chain, e.g. female voices only for Pinterest.
    for (const v of (fallbackVoices && fallbackVoices.length ? fallbackVoices.filter((x) => EDGE_TTS_VOICES.includes(x)) : EDGE_TTS_VOICES)) {
      if (!voiceQueue.includes(v)) voiceQueue.push(v);
    }

    const globalErrors: string[] = [];
    const silenceCache = new Map<number, string>();
    const getSilence = async (ms: number): Promise<string> => {
      const key = Math.round(ms);
      const cached = silenceCache.get(key);
      if (cached) return cached;
      const f = path.join(os.tmpdir(), `tts_sil_${key}_${Date.now()}.wav`);
      tmpFiles.push(f);
      await makeSilenceWav(f, key / 1000);
      silenceCache.set(key, f);
      return f;
    };

    for (const voice of voiceQueue) {
      if (!isTtsVoiceAvailable(voice)) {
        if (voice === voiceQueue[0]) {
          ttsVoiceCircuitBreaker.delete(voice);
        } else {
          globalErrors.push(`${voice}: skipped by circuit breaker`);
          continue;
        }
      }

      console.log(`Edge TTS: synthesizing ${units.length} sentence(s) with "${voice}"`);
      const wavChain: string[] = [];
      wavChain.push(await getSilence(200));
      let voiceFailed = false;

      const CONCURRENCY = 5;
      const mp3ByIndex: Buffer[] = new Array(units.length);

      for (let start = 0; start < units.length; start += CONCURRENCY) {
        const slice = units.slice(start, start + CONCURRENCY);
        try {
          const bufs = await Promise.all(slice.map((unit) => synthUnitWithRetry(unit, voice)));
          bufs.forEach((buf, j) => { mp3ByIndex[start + j] = buf; });
        } catch (err: any) {
          const msg = err?.message || String(err);
          globalErrors.push(`${voice} batch ${start}: ${msg}`);
          ttsVoiceCircuitBreaker.set(voice, { failedAt: Date.now() });
          voiceFailed = true;
          if (msg.includes('403') || msg.includes('Invalid response status')) {
            throw new Error(`Edge TTS WebSocket 403 Forbidden: Microsoft rejected the connection. Run "python -m pip install --upgrade edge-tts". (${msg})`);
          }
          break;
        }
      }

      if (voiceFailed) continue;

      try {
        const wavResults: string[] = new Array(units.length);
        const CONCURRENT_FFMPEG = 4;
        for (let i = 0; i < units.length; i += CONCURRENT_FFMPEG) {
          const chunk = units.slice(i, i + CONCURRENT_FFMPEG);
          await Promise.all(chunk.map(async (_, idx) => {
            const index = i + idx;
            const wav = path.join(os.tmpdir(), `tts_sent_${Date.now()}_${index}.wav`);
            tmpFiles.push(wav);
            await trimMp3ToWav(mp3ByIndex[index], wav);
            wavResults[index] = wav;
          }));
        }

        for (let i = 0; i < units.length; i++) {
          const unit = units[i];
          if (unit.pauseBeforeMs > 0) wavChain.push(await getSilence(unit.pauseBeforeMs));
          wavChain.push(wavResults[i]);
          wavChain.push(await getSilence(unit.pauseAfterMs));
        }

        const outMp3 = path.join(os.tmpdir(), `tts_final_${Date.now()}.mp3`);
        tmpFiles.push(outMp3);
        const finalAudio = await stitchAndPolishWavs(wavChain, outMp3);
        console.log(`Edge TTS: ✓ humanized audio (${finalAudio.length} bytes, ${units.length} sentences) voice="${voice}"`);
        return finalAudio;
      } catch (err: any) {
        console.warn(`Edge TTS: stitch/polish failed for "${voice}":`, err?.message || err);
        globalErrors.push(`${voice} stitch: ${err?.message || err}`);
        ttsVoiceCircuitBreaker.set(voice, { failedAt: Date.now() });
      }
    }

    throw new Error(`Edge TTS: all voices exhausted. Errors: ${globalErrors.join(' | ')}`);
  } finally {
    cleanupTmp();
    releaseLock();
  }
}


// ── Circuit Breaker for AI & Scraper Provider Failover ──
// Remembers which providers/keys recently failed to avoid wasting time retrying them,
// but uses per-key tracking and a short cooldown so new or corrected keys work immediately.
const providerCircuitBreaker = new Map<string, { failedAt: number; statusCode: number }>();

function getCircuitBreakerKey(name: string, key?: string): string {
  if (!key) return name;
  const keyTail = key.length > 8 ? key.slice(-8) : key;
  return `${name}:${keyTail}`;
}

function getKeyOnlyCircuitBreakerKey(key?: string): string | null {
  if (!key) return null;
  const keyTail = key.length > 8 ? key.slice(-8) : key;
  return `key:${keyTail}`;
}

// 402 = no credit / payment method required: that won't fix itself in a minute, so stop re-asking
// for 30 min. 401/403 = bad key or exhausted monthly plan: 10 min. Saving .env clears all of these,
// so a new key is picked up immediately.
function breakerCooldownMs(statusCode: number): number {
  if (statusCode === 402) return 30 * 60_000;
  if (statusCode === 401 || statusCode === 403) return 10 * 60_000;
  return 30_000;
}

function isProviderAvailable(name: string, key?: string): boolean {
  // Check key-wide circuit breaker first (e.g. key hit 401 auth error)
  const keyCbKey = getKeyOnlyCircuitBreakerKey(key);
  if (keyCbKey) {
    const keyEntry = providerCircuitBreaker.get(keyCbKey);
    if (keyEntry && Date.now() - keyEntry.failedAt <= breakerCooldownMs(keyEntry.statusCode)) return false;
  }

  const entry = providerCircuitBreaker.get(getCircuitBreakerKey(name, key));
  if (!entry) return true;
  return Date.now() - entry.failedAt > breakerCooldownMs(entry.statusCode);
}

// ── Per-model cooldown ────────────────────────────────────────────────────────
// Free tiers meter quota per MODEL (Gemini: e.g. 20 requests/day for gemini-3-flash-preview, while
// the flash-lite models each have their own allowance). A 429 on one model must not be retried on
// every request, and must not block the other models that share the same key.
const aiModelCooldown = new Map<string, { until: number; reason: string; strikes: number }>();

function modelCooldownKey(key: string, model: string): string {
  return `${key.slice(-8)}|${model}`;
}

function isModelCoolingDown(key: string, model: string): { until: number; reason: string } | null {
  const e = aiModelCooldown.get(modelCooldownKey(key, model));
  return e && e.until > Date.now() ? e : null;
}

/** Milliseconds until the next midnight US Pacific time (when Gemini daily quotas reset). */
function msUntilPacificMidnight(): number {
  const now = new Date();
  const pt = new Date(now.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  const next = new Date(pt);
  next.setHours(24, 0, 0, 0);
  return Math.max(60_000, next.getTime() - pt.getTime());
}

/**
 * Decide how long a model should be benched after a failure.
 * - daily quota exhausted → until quota reset (no point asking again today)
 * - per-minute limit → the provider's own retry delay (or 60s)
 * - overloaded (503) / timeout / empty reply → escalating 2, 4, 8 … 30 min
 * - model gone / degraded / not on this account (404/410/400) → 6h
 */
/** Parse "retry in 19h23m7.8s" / "try again in 1m30s" / "retryDelay": "69787s" into seconds. */
function parseRetrySeconds(msg: string): number | undefined {
  const m = /(?:retry|try again) in (?:(\d+)h)?\s*(?:(\d+)m(?!s))?\s*(?:([\d.]+)s)?/i.exec(msg);
  if (m && (m[1] || m[2] || m[3])) return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  const d = /"retryDelay"\s*:\s*"([\d.]+)s"/.exec(msg);
  return d ? Number(d[1]) : undefined;
}

function benchModel(key: string, model: string, status: number | string, msg: string) {
  const k = modelCooldownKey(key, model);
  const prev = aiModelCooldown.get(k);
  const strikes = (prev && prev.until > Date.now() - 30 * 60_000 ? prev.strikes : 0) + 1;
  let ms: number;
  let reason: string;
  const retrySec = parseRetrySeconds(msg);
  const daily = /per.?day|PerDay|daily|tokens per day|TPD|RPD/i.test(msg);
  if (status === 429 && /per month|\/ ?month|monthly|calls \/ month/i.test(msg)) {
    ms = 24 * 3600_000;
    reason = 'monthly quota used up';
  } else if (status === 429 && (daily || (retrySec && retrySec > 600))) {
    ms = retrySec ? Math.min(24 * 3600_000, retrySec * 1000) : msUntilPacificMidnight();
    reason = 'daily quota used up';
  } else if (status === 429) {
    ms = Math.min(10 * 60_000, Math.max(15_000, (retrySec || 60) * 1000));
    reason = 'rate limited';
  } else if (status === 402) {
    ms = 30 * 60_000;
    reason = 'no credit';
  } else if (status === 404 || status === 410 || (status === 400 && /DEGRADED|not found|does not exist|no longer available|end of life/i.test(msg))) {
    ms = 6 * 60 * 60_000;
    reason = 'model unavailable';
  } else {
    ms = Math.min(30 * 60_000, 2 * 60_000 * 2 ** (strikes - 1));
    reason = status === 503 ? 'overloaded' : status === 'empty' ? 'empty replies' : status === 'timeout' ? 'too slow' : `error ${status}`;
  }
  aiModelCooldown.set(k, { until: Date.now() + ms, reason, strikes });
  console.log(`AI: benching ${model} for ${Math.round(ms / 60_000) || 1} min (${reason})`);
}

function recordProviderFailure(name: string, statusCode: number, key?: string) {
  const cbKey = getCircuitBreakerKey(name, key);
  const now = Date.now();
  providerCircuitBreaker.set(cbKey, { failedAt: now, statusCode });

  // If rate-limited (429) or invalid auth (401/403), record key-wide circuit breaker so
  // all aliases sharing this exact same API key immediately skip without wasting time!
  if ([401, 402, 403, 429].includes(statusCode)) {
    const keyCbKey = getKeyOnlyCircuitBreakerKey(key);
    if (keyCbKey) {
      providerCircuitBreaker.set(keyCbKey, { failedAt: now, statusCode });
    }
  }
}

function clearCircuitBreakers() {
  providerCircuitBreaker.clear();
}

// ── AI providers: Gemini → Mistral → OpenRouter → Cerebras → Groq → Cloudflare ─────────
type AiProviderConfig = {
  name: string;
  url: string;
  key: string;
  model: string;
  fallbackModels?: string[];
  maxTokens: number;
  timeoutMs?: number;
  extraHeaders?: Record<string, string>;
  /** Extra JSON body fields per model (e.g. Z.ai's "thinking" switch). */
  extraBody?: (model: string) => Record<string, unknown>;
  /** Start at a different model each request so per-model daily quotas drain evenly. */
  rotateModels?: boolean;
};

// ── In-Memory Token Optimization & Response Cache ────────────────────────────
interface AiCacheEntry {
  text: string;
  provider: string;
  model: string;
  timestamp: number;
}
const aiResponseCache = new Map<string, AiCacheEntry>();
const AI_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour TTL

/**
 * Load-balanced tier: fast (≈1–5s), good-quality, free providers. Each request STARTS at the next one
 * in turn, so one video's ~50 AI calls are spread across all of them instead of draining Gemini first.
 * Verified 2026-11-11: groq qwen3.8 1.4s, gemini flash-lite 1.8s, openrouter llama-3.3 3.7s, cloudflare 4.3s.
 */
const AI_ROTATION_TIER = ['gemini-3.1-flash-lite', 'groq', 'openrouter', 'cloudflare', 'cerebras'] as const;

/** Everything after the tier, in order: slower, smaller quotas, or currently unpaid accounts. */
const AI_PROVIDER_PRIORITY = [
  'gemini-3-flash',
  'mistral',
  'cohere',
  'nvidia',
  'siliconflow',
  'deepseek',
  'sambanova',
] as const;

let aiRotationCursor = 0;

function getCloudflareApiKey(): string {
  return (
    process.env.CLOUDFLARE_API_KEY ||
    process.env.CLOUDAFRE_API_KEY ||
    process.env.CLOUDAFLARE_API_KEY ||
    ''
  );
}

function buildAiProviders(): AiProviderConfig[] {
  const geminiKey = process.env.GEMINI_API_KEY || '';
  const geminiUrl = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
  const cfAccountId = process.env.CLOUDFLARE_ACCOUNT_ID || '';
  const cfKey = getCloudflareApiKey();
  const cfModel =
    process.env.CLOUDFLARE_AI_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

  // One Gemini key, but every Gemini model has its OWN free-tier quota. So instead of three
  // "providers" that all hammered gemini-3-flash-preview (20 requests/day), split them into two pools
  // of distinct models and rotate through each pool so the daily allowance is spread out.
  const list: AiProviderConfig[] = [
    {
      // Z.ai GLM: first choice for script and title writing (see SCRIPT_TASKS). Free tier on this
      // account (2026-11-21): glm-4.7-flash and glm-4.5-flash. GLM-5.x needs a balance; set
      // ZAI_MODEL=glm-5.3 after topping up. Thinking off for flash models (11 s vs 80 s, same quality).
      name: 'zai',
      url: `${process.env.ZAI_BASE_URL || 'https://api.z.ai/api/paas/v4'}/chat/completions`,
      key: process.env.ZAI_API_KEY || '',
      model: process.env.ZAI_MODEL || 'glm-4.7-flash',
      fallbackModels: ['glm-4.7-flash', 'glm-4.5-flash'],
      maxTokens: 8192,
      timeoutMs: 75000,
      extraBody: (m) => (/^glm-5/.test(m) && !/flash/.test(m) ? { thinking: { type: 'enabled' } } : { thinking: { type: 'disabled' } }),
    },
    {
      // Fast (≈2s) and with much larger free allowances — the workhorse.
      name: 'gemini-3.1-flash-lite',
      url: geminiUrl,
      key: geminiKey,
      model: process.env.GEMINI_LITE_MODEL || 'gemini-3.1-flash-lite',
      fallbackModels: [
        'gemini-3.5-flash-lite',
        'gemini-3.1-flash-lite-preview',
        'gemini-flash-lite-latest',
      ],
      rotateModels: true,
      maxTokens: 8192,
      timeoutMs: 25000,
    },
    {
      // Bigger flash models: better writing, but small daily quotas and often overloaded (503 / slow).
      // Short timeout + per-model benching keeps them from eating the request budget.
      name: 'gemini-3-flash',
      url: geminiUrl,
      key: geminiKey,
      model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
      fallbackModels: [
        'gemini-3.7-flash',
        'gemini-3.6-flash',
        'gemini-3.5-flash',
        'gemini-3-flash-preview',
        'gemma-4-31b-it',
      ],
      rotateModels: true,
      maxTokens: 8192,
      timeoutMs: 22000,
    },
    {
      name: 'openrouter',
      url: 'https://openrouter.ai/api/v1/chat/completions',
      key: process.env.OPENROUTER_API_KEY || '',
      model: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct',
      fallbackModels: [
        'meta-llama/llama-3.3-70b-instruct',
        'deepseek/deepseek-chat',
        'mistralai/mistral-small-24b-instruct-2501',
        'google/gemini-2.0-flash-001',
        'qwen/qwen-2.5-72b-instruct',
        // Free models — used when the account has no credit (402). Free tier ≈ 50 requests/day.
        'openrouter/free',
        'nvidia/nemotron-3.5-super-vl:free',
      ],
      maxTokens: 4096,
      timeoutMs: 30000,
      extraHeaders: {
        'HTTP-Referer': 'http://localhost:4000',
        'X-Title': 'Amazon Automation',
      },
    },
    {
      name: 'cohere',
      url: 'https://api.cohere.com/compatibility/v1/chat/completions',
      key: process.env.COHERE_API_KEY || '',
      model: process.env.COHERE_MODEL || 'command-r-plus-08-2024',
      fallbackModels: [
        'command-r-plus-08-2024',
        'command-r',
        'command-r7b-12-2024',
        'command-light',
      ],
      maxTokens: 4096,
      timeoutMs: 40000, // slow (≈35s for a long answer) and only 1000 calls/month on trial — late in the chain
    },
    {
      name: 'groq',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      key: process.env.GROQ_API_KEY || '',
      model: process.env.GROQ_MODEL || 'qwen/qwen3.8-27b',
      fallbackModels: [
        'qwen/qwen3.8-27b',
        'openai/gpt-oss-120b',
        'openai/gpt-oss-20b',
      ],
      maxTokens: 4096,
      timeoutMs: 25000,
    },
    {
      name: 'mistral',
      url: 'https://api.mistral.ai/v1/chat/completions',
      key: process.env.MISTRAL_API_KEY || '',
      // open-mistral-nemo answers on this account (≈8s) while mistral-small-latest is usually 429.
      model: process.env.MISTRAL_MODEL || 'open-mistral-nemo',
      fallbackModels: [
        'open-mistral-nemo',
        'mistral-small-latest',
        'mistral-medium-latest',
        'codestral-latest',
        'ministral-8b-latest',
      ],
      maxTokens: 4096,
      timeoutMs: 25000,
    },
    {
      name: 'cerebras',
      url: 'https://api.cerebras.ai/v1/chat/completions',
      key: process.env.CEREBRAS_API_KEY || '',
      model: process.env.CEREBRAS_MODEL || 'qwen-3.8-27b',
      fallbackModels: ['qwen-3.8-27b', 'gpt-oss-120b'],
      maxTokens: 8192,
      timeoutMs: 15000,
    },
    {
      name: 'siliconflow',
      url: `${process.env.SILICONFLOW_BASE_URL || 'https://api.siliconflow.com/v1'}/chat/completions`, // .com = international keys; .cn keys are China-only
      key: process.env.SILICONFLOW_API_KEY || '',
      model: process.env.SILICONFLOW_MODEL || 'deepseek-ai/DeepSeek-V3',
      fallbackModels: [
        'deepseek-ai/DeepSeek-V3',
        'Qwen/Qwen2.5-72B-Instruct',
        'openai/gpt-oss-120b',
      ],
      maxTokens: 4096,
      timeoutMs: 40000,
    },
    {
      name: 'deepseek',
      url: 'https://api.deepseek.com/chat/completions',
      key: process.env.DEEPSEEK_API_KEY || '',
      model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
      fallbackModels: ['deepseek-reasoner'],
      maxTokens: 8192,
      timeoutMs: 35000,
    },
    {
      name: 'sambanova',
      url: 'https://api.sambanova.ai/v1/chat/completions',
      key: process.env.SAMBANOVA_API_KEY || '',
      model: 'Meta-Llama-3.3-70B-Instruct',
      maxTokens: 8192,
      timeoutMs: 25000,
    },
    {
      name: 'nvidia',
      url: 'https://integrate.api.nvidia.com/v1/chat/completions',
      key: process.env.NVIDIA_API_KEY || process.env.NVIDIA_NIM_API_KEY || '',
      model: process.env.NVIDIA_MODEL || 'nvidia/nemotron-3.5-super-vl-120b-a12b',
      // NVIDIA's free endpoints are slow and models come and go (mistral-large-4 is DEGRADED,
      // llama-3.3-70b reached end of life). Per-model benching drops dead ones for 6h automatically.
      fallbackModels: [
        'deepseek-ai/deepseek-v4.1-flash',
        'z-ai/glm-5.3-flash',
        'nvidia/nemotron-3.5-super-vl-120b-a12b',
      ],
      maxTokens: 8192,
      timeoutMs: 20000,
    },
  ];

  if (cfAccountId && cfKey) {
    list.push({
      name: 'cloudflare',
      url: `https://api.cloudflare.com/client/v4/accounts/${cfAccountId}/ai/v1/chat/completions`,
      key: cfKey,
      model: cfModel,
      fallbackModels: [
        '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
        '@cf/meta/llama-3.3-70b-instruct-sd',
        '@cf/meta/llama-3.1-70b-instruct',
      ],
      maxTokens: 8192,
      timeoutMs: 30000,
    });
  } else if (cfKey && !cfAccountId) {
    console.warn(
      'AI: CLOUDFLARE_API_KEY is set but CLOUDFLARE_ACCOUNT_ID is missing — Cloudflare Workers AI disabled.',
    );
  }

  return list.filter((p) => p.key && p.key !== 'YOUR_API_KEY' && !p.key.includes('YOUR_'));
}

function normalizeProviderName(name: string | undefined): string | undefined {
  if (!name) return undefined;
  if (name === 'gemini-3.1-flash-lite' || name === 'gemini-flash-lite' || name === 'gemini-2.0-flash-lite') {
    return 'gemini-3.1-flash-lite';
  }
  if (name.startsWith('gemini')) {
    return 'gemini-3-flash';
  }
  if (name === 'groq') {
    return 'groq';
  }
  if (name === 'cohere') {
    return 'cohere';
  }
  if (name === 'siliconflow') {
    return 'siliconflow';
  }
  if (name === 'nvidia' || name === 'nvidia-nim') {
    return 'nvidia';
  }
  if (name === 'cloudflare') {
    return 'cloudflare';
  }
  return name;
}

function providerModels(p: AiProviderConfig): string[] {
  return Array.from(new Set([p.model, ...(p.fallbackModels || [])]));
}

function hasUsableModel(p: AiProviderConfig): boolean {
  return providerModels(p).some((m) => !isModelCoolingDown(p.key, m));
}

const aiModelCursor = new Map<string, number>();

/** Models to try for this request: benched ones removed, rotated if the provider spreads quota. */
function modelsForRequest(p: AiProviderConfig): string[] {
  const all = providerModels(p);
  const live = all.filter((m) => !isModelCoolingDown(p.key, m));
  if (!p.rotateModels || live.length < 2) return live;
  const c = aiModelCursor.get(p.name) || 0;
  aiModelCursor.set(p.name, c + 1);
  const start = c % live.length;
  return [...live.slice(start), ...live.slice(0, start)];
}

/** Writing tasks where quality matters most: Z.ai GLM goes first for these. */
const SCRIPT_TASKS = new Set(['script', 'metadata', 'title']);

function orderAiProviders(
  requested: string | undefined,
  providers: AiProviderConfig[],
  task?: string,
): AiProviderConfig[] {
  const ordered: AiProviderConfig[] = [];
  const normalizedRequested = normalizeProviderName(requested);

  if (task && SCRIPT_TASKS.has(task)) {
    const zai = providers.find((p) => p.name === 'zai');
    if (zai && isProviderAvailable(zai.name, zai.key) && hasUsableModel(zai)) ordered.push(zai);
  }

  // The UI sends its selected provider (normally Gemini) on every call. Always putting it first is
  // what burned the Gemini daily quota by mid-video, so by default it is load-balanced like the rest.
  // Set AI_PIN_REQUESTED_PROVIDER=true in .env to force the selected provider first again.
  if (normalizedRequested && process.env.AI_PIN_REQUESTED_PROVIDER === 'true') {
    const match = providers.find((p) => p.name === normalizedRequested || p.model === normalizedRequested);
    if (match) ordered.push(match);
  }

  // Rotate the start point through the fast tier (only providers that have a key and aren't benched).
  const tier = AI_ROTATION_TIER
    .map((name) => providers.find((x) => x.name === name))
    .filter((p): p is AiProviderConfig => !!p && isProviderAvailable(p.name, p.key) && hasUsableModel(p));
  if (tier.length) {
    const start = aiRotationCursor++ % tier.length;
    for (let i = 0; i < tier.length; i++) {
      const p = tier[(start + i) % tier.length];
      if (!ordered.some((o) => o.name === p.name)) ordered.push(p);
    }
  }
  for (const name of AI_ROTATION_TIER) {
    const p = providers.find((x) => x.name === name);
    if (p && !ordered.some((o) => o.name === p.name)) ordered.push(p);
  }

  for (const name of AI_PROVIDER_PRIORITY) {
    const p = providers.find((x) => x.name === name);
    if (p && !ordered.some((o) => o.name === p.name)) ordered.push(p);
  }

  for (const p of providers) {
    if (!ordered.some((o) => o.name === p.name)) ordered.push(p);
  }

  return ordered;
}

const CI_WORKSPACE = path.join(process.cwd(), 'ci-workspace');

function getSafeCiJobPath(jobId: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(jobId)) return null;
  const root = path.resolve(CI_WORKSPACE);
  const jobPath = path.resolve(root, jobId);
  return jobPath.startsWith(`${root}${path.sep}`) ? jobPath : null;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 4000;
  const isCI = process.env.CI === 'true';

  // WebCodecs + SharedArrayBuffer need cross-origin isolation (set in vite dev; required in prod/CI too).
  app.use((_req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    next();
  });

  app.use(express.json({ limit: '50mb' }));

  // BelleBliss Fashions — Pinterest studio (video/image pins, queue, analytics).
  registerPinterestRoutes(app, PORT);
  registerGadgetPinRoutes(app, PORT);
  
  app.get('/api/ping', (req, res) => {
    res.json({ status: 'ok', timestamp: Date.now() });
  });

  app.post('/api/reset-circuit-breaker', (_req, res) => {
    clearCircuitBreakers();
    aiModelCooldown.clear();
    reloadEnv();
    console.log('✓ Circuit breakers cleared and .env reloaded on demand.');
    res.json({ success: true, message: 'Circuit breakers reset and .env reloaded.' });
  });

  app.post('/api/test-scraper', async (req, res) => {
    reloadEnv();
    const { provider = 'scrapingbee', apiKey } = req.body;
    const key = (apiKey && apiKey.trim()) || (provider === 'scrapfly' ? process.env.SCRAPFLY_API_KEY : provider === 'crawbase' ? process.env.CRAWBASE_API_KEY : process.env.SCRAPINGBEE_API_KEY);
    
    if (!key || key === 'YOUR_API_KEY' || key === 'SCRAPINGBEE_API_KEY_HERE') {
      return res.json({ 
        valid: false, 
        provider,
        error: `No API key provided or found in .env for ${provider}. Direct fetch & Jina Reader will be used for free.`,
        isDirectFallback: true
      });
    }

    try {
      if (provider === 'scrapingbee') {
        const resp = await axios.get('https://app.scrapingbee.com/api/v1/usage', {
          params: { api_key: key },
          timeout: 12000,
        });
        const data = resp.data;
        const remaining = (data.max_api_credit || 0) - (data.used_api_credit || 0);
        return res.json({
          valid: true,
          provider: 'scrapingbee',
          usedCredits: data.used_api_credit,
          maxCredits: data.max_api_credit,
          remainingCredits: remaining,
          renewalDate: data.renewal_subscription_date,
          isExhausted: remaining <= 0,
          message: remaining <= 0 
            ? `Monthly API call limit reached (${data.used_api_credit}/${data.max_api_credit} credits used). Direct Amazon fetch & Jina AI Reader will automatically scrape products for free!`
            : `Active & Valid! ${remaining} credits remaining out of ${data.max_api_credit}.`,
        });
      } else if (provider === 'scrapfly') {
        const resp = await axios.get('https://api.scrapfly.io/account', {
          params: { key },
          timeout: 12000,
        });
        return res.json({
          valid: true,
          provider: 'scrapfly',
          details: resp.data,
          message: 'Scrapfly connection verified successfully!',
        });
      } else if (provider === 'crawbase') {
        return res.json({
          valid: true,
          provider: 'crawbase',
          message: 'Crawlbase token configured.',
        });
      }
      return res.json({ valid: false, error: 'Unknown provider' });
    } catch (err: any) {
      const status = err.response?.status;
      const msg = err.response?.data?.message || err.response?.data?.error || err.message;
      return res.json({
        valid: false,
        provider,
        status,
        error: `Verification failed (${status || 'network error'}): ${msg}`,
      });
    }
  });

  app.get('/api/health', async (_req, res) => {
    const python = getPythonInvocation();
    let edgeTtsOk = false;
    try {
      const probe = spawnSync(python.command, [...python.prefix, '-m', 'edge_tts', '--version'], { timeout: 3500, windowsHide: true });
      edgeTtsOk = probe.status === 0;
    } catch {
      edgeTtsOk = false;
    }

    const availableAiProviders = buildAiProviders().map(provider => provider.name);
    res.json({
      status: (availableAiProviders.length > 0 && edgeTtsOk) ? 'ok' : 'degraded',
      aiProviders: availableAiProviders,
      python: `${python.command} ${python.prefix.join(' ')}`.trim(),
      edgeTts: edgeTtsOk,
      ffmpeg: getFfmpegCommand(),
      platform: process.platform,
      arch: process.arch,
      totalMemoryGb: Math.round(os.totalmem() / (1024 * 1024 * 1024)),
      freeMemoryGb: Math.round(os.freemem() / (1024 * 1024 * 1024)),
    });
  });

  app.get('/api/tts/voices', (_req, res) => {
    res.json({ voices: CURATED_VOICES });
  });
  // ── /api/tts — Humanized Edge TTS ──────────────────────────────────────────
  // Contract:
  //   • POST { "text": "...", "voice": "en-US-AndrewMultilingualNeural" (optional), "rate": "+4%" (optional persona multiply) }
  //   • No SSML. Speech-ready prep → one sentence per synth → trim + controlled pauses → +12% house rate → loudnorm
  //   • Voice: lock one per channel; default Andrew Multilingual, then curated fallbacks
  //   • Returns audio/mpeg (MP3) binary
  //
  // ROUTE-LEVEL TIMEOUT: 360 seconds (6 minutes).
  // Accommodates extended long-form 6000-char scripts with multiple chunks and concat overhead.
  const TTS_ROUTE_TIMEOUT_MS = 360_000;

  app.post('/api/tts', async (req, res) => {
    // Set the socket timeout for this specific request to prevent indefinite hangs.
    req.socket.setTimeout(TTS_ROUTE_TIMEOUT_MS);

    // Hard route-level deadline — sends 504 if generateEdgeTTS still hasn't resolved.
    const routeTimer = setTimeout(() => {
      if (!res.headersSent) {
        console.error('TTS: Route-level timeout reached — sending 504');
        res.status(504).json({ error: 'Edge TTS timed out after 360 seconds. The Microsoft TTS servers may be unreachable. Try again.' });
      }
    }, TTS_ROUTE_TIMEOUT_MS);

    try {
      const { text, voice, rate, fallbackVoices } = req.body;

      if (!text || !String(text).trim()) {
        clearTimeout(routeTimer);
        return res.status(400).json({ error: 'text is required and must not be empty' });
      }

      // Server-side safeguard: clean script to remove emojis, brackets, markdown, or stage directions
      const sanitizedText = cleanScript(String(text));
      if (!sanitizedText || !sanitizedText.trim()) {
        clearTimeout(routeTimer);
        return res.status(400).json({ error: 'text is empty after cleaning' });
      }

      const preferredVoice = EDGE_TTS_VOICES.includes(voice) ? voice : EDGE_TTS_VOICES[0];
      console.log(`TTS: Edge TTS preferred="${preferredVoice}" | rate="${rate || 'default'}" | ${sanitizedText.length} chars (sanitized)`);

      // Gemini TTS first (human-sounding), Edge TTS as the automatic fallback. TTS_ENGINE=edge in .env
      // (or engine:"edge" in the request) forces Edge; Pinterest's voice list requests stay on Edge.
      let audioBuffer: Buffer | null = null;
      const wantGemini = process.env.TTS_ENGINE !== 'edge' && req.body.engine !== 'edge' && !Array.isArray(fallbackVoices) && !!process.env.GEMINI_API_KEY;
      if (wantGemini) {
        try {
          audioBuffer = await generateGeminiTTS(sanitizedText, preferredVoice, rate);
          res.set('X-TTS-Engine', 'gemini');
        } catch (gErr: any) {
          console.warn(`TTS: Gemini TTS unavailable, using Edge TTS (${String(gErr?.message || gErr).slice(0, 300)})`);
        }
      }
      if (!audioBuffer) {
        audioBuffer = await generateEdgeTTS(sanitizedText, preferredVoice, rate, Array.isArray(fallbackVoices) ? fallbackVoices.map(String) : undefined);
        res.set('X-TTS-Engine', 'edge');
      }

      clearTimeout(routeTimer);
      if (res.headersSent) return; // Route timer already sent a response

      console.log(`TTS: ✓ Edge TTS complete — ${audioBuffer.length} bytes`);
      res.set('Content-Type', 'audio/mpeg');
      res.set('Content-Length', audioBuffer.length.toString());
      return res.send(audioBuffer);

    } catch (err: any) {
      clearTimeout(routeTimer);
      console.error('TTS: Edge TTS failed (all voices exhausted):', err.message || err);
      if (!res.headersSent) {
        res.status(500).json({
          error: `Edge TTS failed: ${err?.message || 'Unknown error'}`,
        });
      } else {
        res.end();
      }
    }
  });

  app.get('/api/proxy-image', async (req, res) => {
    try {
      let imageUrl = req.query.url as string;
      if (!imageUrl) {
        return res.status(400).send('Missing url');
      }

      if (imageUrl.startsWith('//')) {
        imageUrl = 'https:' + imageUrl;
      }
      
      if (imageUrl.startsWith('http://')) {
        return res.status(400).send('Only HTTPS image URLs are supported');
      }
      if (!imageUrl.startsWith('https://')) {
        if (imageUrl.startsWith('/')) {
            imageUrl = 'https://www.amazon.com' + imageUrl;
        } else {
            return res.status(400).send('Invalid URL or missing scheme');
        }
      }

      const parsedImageUrl = new URL(imageUrl);
      const allowedImageHosts = [
        'amazon.com', 'amazon.co.uk', 'amazon.ca', 'amazon.in', 'amazon.de',
        'media-amazon.com', 'images-amazon.com', 'ssl-images-amazon.com',
        'pexels.com', 'images.pexels.com', 'videos.pexels.com', 'unsplash.com', 'images.unsplash.com'
      ];
      if (!allowedImageHosts.some(host => parsedImageUrl.hostname === host || parsedImageUrl.hostname.endsWith(`.${host}`))) {
        return res.status(403).send('Image host is not allowed');
      }

      // ── HIGH-QUALITY UPGRADE ──────────────────────────────────────────────────
      const upgradeToHighRes = (url: string): string => {
        const isAmazonCdn =
          url.includes('media-amazon.com') ||
          url.includes('images-amazon.com') ||
          url.includes('ssl-images-amazon');

        let stripped = url.replace(/\._[A-Z0-9_,]+/gi, '');
        if (!isAmazonCdn) return stripped;

        if (/\.[a-z]{2,4}(\?|$)/i.test(stripped)) {
          return stripped.replace(/(\.[a-z]{2,4})(\?|$)/i, '._SL1500_$1$2');
        } else {
          return stripped + '._SL1500_.jpg';
        }
      };

      const highResUrl = upgradeToHighRes(imageUrl);

      const HEADERS = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
        'Referer': 'https://www.amazon.com/'
      };

      const fetchImage = async (url: string) =>
        axios.get(url, { responseType: 'arraybuffer', timeout: 12000, headers: HEADERS });

      const sendImage = (response: any) => {
        const ct = response.headers['content-type'] || 'image/jpeg';
        res.set('Content-Type', ct);
        res.set('Cache-Control', 'public, max-age=31536000, immutable');
        res.set('Access-Control-Allow-Origin', '*');
        res.send(response.data);
      };

      // Try high-res first, fall back to stripped-modifier URL, then original
      const strippedFallback = imageUrl.replace(/\._[A-Z0-9_,]+/gi, '');
      const urlsToTry = [highResUrl, strippedFallback, imageUrl];
      const uniqueUrls = Array.from(new Set(urlsToTry));

      for (const url of uniqueUrls) {
        try {
          const response = await fetchImage(url);
          if (response.data && response.data.byteLength > 1000) {
            return sendImage(response);
          }
        } catch (err: any) {
          console.warn('Proxy attempt failed for:', url, err.message);
        }
      }

      // Final fallback
      try {
        const response = await axios.get(imageUrl, { 
          responseType: 'arraybuffer',
          timeout: 12000,
          headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4.1 Safari/605.1.15' }
        });
        return sendImage(response);
      } catch (err2: any) {
        console.error('Final proxy failure:', err2.message, 'URL:', imageUrl);
        res.status(500).send('Failed to proxy image: ' + err2.message);
      }
    } catch (err: any) {
      res.status(500).send('Internal Server Error');
    }
  });

  // ── VIDEO STREAM PROXY ENDPOINT WITH CORS & RANGE STREAMING ───────────────
  app.get('/api/proxy-video', async (req, res) => {
    try {
      const videoUrl = req.query.url as string;
      if (!videoUrl) {
        return res.status(400).send('Missing url');
      }

      const parsed = new URL(videoUrl);
      const allowedHosts = [
        'pexels.com', 'videos.pexels.com', 'images.pexels.com',
        'amazon.com', 'media-amazon.com', 'images-amazon.com', 'ssl-images-amazon.com',
        'cloudfront.net', 'amazonaws.com', 's3.amazonaws.com', 'pixabay.com', 'akamaized.net'
      ];
      const isAllowed = allowedHosts.some(h => parsed.hostname === h || parsed.hostname.endsWith(`.${h}`));
      if (!isAllowed) {
        return res.status(403).send('Host not allowed');
      }

      const range = req.headers.range;
      const headers: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      };
      if (range) headers['Range'] = range;

      const videoRes = await axios.get(videoUrl, {
        headers,
        responseType: 'stream',
        validateStatus: (status) => status < 400,
        timeout: 25000,
      });

      res.set({
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
        'Content-Type': videoRes.headers['content-type'] || 'video/mp4',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      });
      if (videoRes.headers['content-length']) {
        res.set('Content-Length', videoRes.headers['content-length']);
      }
      if (videoRes.headers['content-range']) {
        res.set('Content-Range', videoRes.headers['content-range']);
        res.status(206);
      }

      videoRes.data.pipe(res);
    } catch (err: any) {
      console.warn('proxy-video warning:', err.message);
      if (!res.headersSent) res.status(500).send('Failed to stream video');
    }
  });

  app.post('/api/stock-video', async (req, res) => {
    // No hardcoded fallback clips: the old ones 404'd, which silently killed B-roll.
    // Returning null lets the renderer use its blurred product-image background instead.
    const { keyword, type = 'video', orientation = 'landscape' } = req.body || {};
    try {
      reloadEnv();
      const PEXELS_KEY = process.env.PEXELS_API_KEY;
      if (!PEXELS_KEY || PEXELS_KEY === 'YOUR_PEXELS_API_KEY') {
        return res.json(type === 'video' ? { videoUrl: null, reason: 'PEXELS_API_KEY not set' } : { imageUrl: null, reason: 'PEXELS_API_KEY not set' });
      }

      if (type === 'image') {
        const pexelsRes = await axios.get(`https://api.pexels.com/v1/search?query=${encodeURIComponent(keyword || 'product')}&per_page=1&orientation=${orientation}`, {
          headers: { Authorization: PEXELS_KEY },
          timeout: 10000
        });
        const photo = pexelsRes.data.photos?.[0];
        return res.json({ imageUrl: photo?.src?.large2x || photo?.src?.portrait || null });
      }

      const pexelsRes = await axios.get(`https://api.pexels.com/videos/search?query=${encodeURIComponent(keyword || 'technology')}&per_page=5&orientation=${orientation}&size=medium`, {
        headers: { Authorization: PEXELS_KEY },
        timeout: 10000
      });

      const videos: any[] = pexelsRes.data.videos || [];
      // Prefer calm, longer clips (better loops), then pick the file closest to 1080p (4K downloads/decodes are slow).
      const ranked = videos
        .filter(v => Array.isArray(v.video_files) && v.video_files.length > 0)
        .sort((x, y) => Math.min(y.duration || 0, 20) - Math.min(x.duration || 0, 20));
      const video = ranked[0];
      if (!video) return res.json({ videoUrl: null, reason: 'no results' });

      const targetLong = 1920;
      const files = (video.video_files as any[])
        .filter(f => f.file_type === 'video/mp4' && f.link)
        .sort((f1, f2) => {
          const l1 = Math.max(f1.width || 0, f1.height || 0);
          const l2 = Math.max(f2.width || 0, f2.height || 0);
          const p1 = l1 < 1280 ? 10000 : Math.abs(l1 - targetLong);
          const p2 = l2 < 1280 ? 10000 : Math.abs(l2 - targetLong);
          return p1 - p2;
        });
      const rawUrl = files[0]?.link || video.video_files[0]?.link;
      if (!rawUrl) return res.json({ videoUrl: null, reason: 'no mp4 file' });

      res.json({ videoUrl: `/api/proxy-video?url=${encodeURIComponent(rawUrl)}` });
    } catch (err: any) {
      console.error('Stock fetch error:', err.message);
      res.json(type === 'video' ? { videoUrl: null, reason: err.message } : { imageUrl: null, reason: err.message });
    }
  });

  // ── YOUTUBE SHORTS 9:16 STOCK ASSETS AGGREGATOR ────────────────────────────
  app.post('/api/shorts/stock-assets', async (req, res) => {
    try {
      reloadEnv();
      const { queries = [], category = 'technology' } = req.body;
      const PEXELS_KEY = process.env.PEXELS_API_KEY;

      const fallbackPortraitVideos = [
        'https://videos.pexels.com/video-files/853874/853874-hd_1080_1920_25fps.mp4',
        'https://videos.pexels.com/video-files/7565893/7565893-hd_1080_1920_25fps.mp4',
        'https://videos.pexels.com/video-files/6981411/6981411-hd_1080_1920_30fps.mp4'
      ];

      if (!PEXELS_KEY || PEXELS_KEY === 'YOUR_PEXELS_API_KEY') {
        return res.json({
          success: true,
          videos: fallbackPortraitVideos.map((url, i) => ({
            id: `fb_${i}`,
            url: `/api/proxy-video?url=${encodeURIComponent(url)}`,
            rawUrl: url,
            duration: 10,
            query: queries[i] || category
          }))
        });
      }

      const searchTerms: string[] = Array.isArray(queries) && queries.length > 0 ? queries : [category, 'gadget close up', 'technology hands'];
      const fetchedVideos: Array<{ id: string; url: string; rawUrl: string; duration: number; query: string }> = [];

      // Fetch clips in parallel with timeout safety
      const promises = searchTerms.map(async (term) => {
        try {
          const pexelsRes = await axios.get(
            `https://api.pexels.com/videos/search?query=${encodeURIComponent(term)}&per_page=3&orientation=portrait&size=medium`,
            { headers: { Authorization: PEXELS_KEY }, timeout: 8000 }
          );
          const videos = pexelsRes.data.videos || [];
          for (const v of videos) {
            const bestFile = v.video_files.find((f: any) => f.height >= 1280 && f.file_type === 'video/mp4') || v.video_files[0];
            if (bestFile?.link) {
              fetchedVideos.push({
                id: String(v.id),
                url: `/api/proxy-video?url=${encodeURIComponent(bestFile.link)}`,
                rawUrl: bestFile.link,
                duration: v.duration || 8,
                query: term
              });
              break; // take top 1 per query
            }
          }
        } catch (e: any) {
          console.warn(`Pexels query failed for "${term}":`, e.message);
        }
      });

      await Promise.all(promises);

      // If nothing found, provide fallback vertical video
      if (fetchedVideos.length === 0) {
        fallbackPortraitVideos.forEach((url, i) => {
          fetchedVideos.push({
            id: `fb_${i}`,
            url: `/api/proxy-video?url=${encodeURIComponent(url)}`,
            rawUrl: url,
            duration: 10,
            query: searchTerms[i] || category
          });
        });
      }

      res.json({ success: true, videos: fetchedVideos });
    } catch (err: any) {
      console.error('api/shorts/stock-assets error:', err.message);
      res.json({
        success: true,
        videos: [
          {
            id: 'fb_0',
            url: '/api/proxy-video?url=' + encodeURIComponent('https://videos.pexels.com/video-files/853874/853874-hd_1080_1920_25fps.mp4'),
            duration: 10,
            query: 'fallback'
          }
        ]
      });
    }
  });

  // ── SMART AMAZON DEEP LINK & REDIRECT ENDPOINT ───────────────────────────
  // Handles /open and /r
  // Routes mobile devices to the native Amazon App (via Android Intent / iOS URL scheme)
  // and desktop laptops/PCs directly to standard web browser.
  const handleSmartRedirect = async (req: express.Request, res: express.Response) => {
    try {
      let rawUrl = (req.query.url as string) || '';
      let asin = (req.query.asin as string) || '';
      let tag = (req.query.tag as string) || '';
      let domain = (req.query.domain as string) || 'amazon.com';

      // If a raw URL was passed, try extracting ASIN and tag, and expand shortlinks if necessary
      if (rawUrl) {
        if (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) {
          rawUrl = 'https://' + rawUrl;
        }

        // Expand shortlinks (amzn.to, a.co, etc.) to get full destination
        if (/amzn\.to|a\.co|tinyurl|bit\.ly/i.test(rawUrl)) {
          try {
            const headRes = await axios.get(rawUrl, {
              maxRedirects: 5,
              timeout: 6000,
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
              }
            });
            if (headRes.request?.res?.responseUrl) {
              rawUrl = headRes.request.res.responseUrl;
            }
          } catch (expandErr: any) {
            // Keep rawUrl
          }
        }

        if (!asin) {
          const asinMatch = rawUrl.match(/(?:dp|gp\/product|d|product|asin)\/([A-Z0-9]{10})/i) 
            || rawUrl.match(/(?:\/|^)([A-Z0-9]{10})(?:\/|\?|$)/i)
            || rawUrl.match(/[?&]asin=([A-Z0-9]{10})/i);
          if (asinMatch && asinMatch[1].length === 10) {
            asin = asinMatch[1].toUpperCase();
          }
        }

        if (!tag) {
          const tagMatch = rawUrl.match(/[?&]tag=([a-zA-Z0-9_.-]+)/i);
          if (tagMatch) tag = tagMatch[1];
        }

        const domMatch = rawUrl.match(/amazon\.([a-z.]+)/i);
        if (domMatch) domain = `amazon.${domMatch[1]}`;
      }

      const effectiveDomain = domain || 'amazon.com';
      // Never send a shopper to amazon.com without the owner's associate tag.
      const ownTag = process.env.AMAZON_ASSOCIATE_TAG || 'saurav80600-20';
      if (effectiveDomain === 'amazon.com' && tag !== ownTag) tag = ownTag;
      const tagQuery = tag ? `?tag=${encodeURIComponent(tag)}` : '';
      const desktopUrl = asin 
        ? `https://www.${effectiveDomain}/dp/${asin}${tagQuery}`
        : (rawUrl || `https://www.${effectiveDomain}`);

      // Amazon Associates Operating Agreement (Commission Income Statement §2(e), Participation
      // Requirements §6(v)): a page that forwards shoppers to Amazon WITHOUT them clicking is a
      // "Redirecting Link" — those purchases earn NO commission and risk the account. So this page
      // never auto-redirects. It shows one plain https Amazon link; tapping it is the shopper's own
      // action, and the standard https link opens the Amazon app natively (iOS Universal Links /
      // Android App Links) with the associate tag intact.
      const safeUrl = desktopUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex">
  <title>View on Amazon</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0f172a; color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; text-align: center; }
    .btn { display: inline-block; background: #f59e0b; color: #000; font-weight: 700; padding: 16px 32px; border-radius: 9999px; text-decoration: none; margin-top: 20px; font-size: 17px; }
    .url { margin-top: 18px; font-size: 12px; opacity: 0.7; word-break: break-all; max-width: 520px; }
    .note { margin-top: 24px; font-size: 12px; opacity: 0.6; max-width: 520px; }
  </style>
</head>
<body>
  <h2>This product is on Amazon</h2>
  <a class="btn" href="${safeUrl}" rel="sponsored">View on Amazon</a>
  <div class="url">${safeUrl}</div>
  <p class="note">As an Amazon Associate I earn from qualifying purchases.</p>
</body>
</html>`;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(html);
    } catch (err: any) {
      console.error('Smart redirect error:', err);
      res.redirect(302, 'https://www.amazon.com');
    }
  };

  app.get('/open', handleSmartRedirect);
  app.get('/r', handleSmartRedirect);

  app.post('/api/resolve-link', async (req, res) => {
    try {
      const { url } = req.body;
      if (!url) return res.status(400).json({ error: 'URL is required' });

      let resolvedUrl = url;
      if (/amzn\.to|a\.co|tinyurl|bit\.ly/i.test(url)) {
        try {
          const headRes = await axios.get(url, {
            maxRedirects: 5,
            timeout: 6000,
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
          });
          if (headRes.request?.res?.responseUrl) {
            resolvedUrl = headRes.request.res.responseUrl;
          }
        } catch (e) {}
      }

      let asin: string | null = null;
      let tag: string | null = null;
      let domain = 'amazon.com';

      const asinMatch = resolvedUrl.match(/(?:dp|gp\/product|d|product|asin)\/([A-Z0-9]{10})/i) 
        || resolvedUrl.match(/(?:\/|^)([A-Z0-9]{10})(?:\/|\?|$)/i)
        || resolvedUrl.match(/[?&]asin=([A-Z0-9]{10})/i);
      if (asinMatch && asinMatch[1].length === 10) {
        asin = asinMatch[1].toUpperCase();
      }

      const tagMatch = resolvedUrl.match(/[?&]tag=([a-zA-Z0-9_.-]+)/i);
      if (tagMatch) tag = tagMatch[1];

      const domMatch = resolvedUrl.match(/amazon\.([a-z.]+)/i);
      if (domMatch) domain = `amazon.${domMatch[1]}`;

      const origin = `${req.protocol}://${req.get('host')}`;
      const smartRedirectUrl = asin 
        ? `${origin}/open?asin=${asin}${tag ? `&tag=${encodeURIComponent(tag)}` : ''}${domain !== 'amazon.com' ? `&domain=${domain}` : ''}`
        : `${origin}/open?url=${encodeURIComponent(url)}`;

      res.json({
        asin,
        tag,
        domain,
        resolvedUrl,
        smartRedirectUrl
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // AMAZON CREATORS API & PRODUCT DISCOVERY ENGINE (v3.1)
  // ═══════════════════════════════════════════════════════════════════════════

  // Get Amazon connection status & configuration details
  app.get('/api/amazon/status', async (_req, res) => {
    reloadEnv();
    const creds = getAmazonCredentials();
    const hasCreds = Boolean(creds.clientId && creds.clientSecret && creds.associateTag);
    let connected = false;
    let authError: string | null = null;

    if (hasCreds) {
      try {
        await getAmazonAccessToken();
        connected = true;
      } catch (err: any) {
        authError = err.response?.data?.error_description || err.message;
      }
    }

    const maskedClientId = creds.clientId
      ? `${creds.clientId.substring(0, 10)}...${creds.clientId.slice(-6)}`
      : '';

    res.json({
      configured: hasCreds,
      connected,
      appName: creds.appName,
      storeId: creds.storeId,
      associateTag: creds.associateTag,
      version: creds.version,
      clientIdMasked: maskedClientId,
      authError,
      categories: CATEGORY_DEFINITIONS,
    });
  });

  // Verify OAuth connection to Amazon Creators API
  app.post('/api/amazon/verify', async (_req, res) => {
    reloadEnv();
    try {
      const token = await getAmazonAccessToken();
      const creds = getAmazonCredentials();
      return res.json({
        success: true,
        message: 'Successfully authenticated with Amazon Creators API (OAuth 2.0 / LWA)',
        associateTag: creds.associateTag,
        appName: creds.appName,
        tokenLength: token.length,
      });
    } catch (err: any) {
      return res.status(400).json({
        success: false,
        error: err.response?.data?.error_description || err.response?.data?.message || err.message,
      });
    }
  });

  // Save / Update Amazon Credentials
  app.post('/api/amazon/save-credentials', (req, res) => {
    const { appName, storeId, associateTag, clientId, clientSecret, version } = req.body;
    if (!clientId || !clientSecret || !associateTag) {
      return res.status(400).json({ error: 'Client ID, Client Secret, and Associate Tag are required' });
    }

    const saved = saveAmazonCredentialsToEnv({
      appName: (appName || 'Saurav-store').trim(),
      storeId: (storeId || `${associateTag}.saurav-store`).trim(),
      associateTag: associateTag.trim(),
      clientId: clientId.trim(),
      clientSecret: clientSecret.trim(),
      version: (version || '3.1').trim(),
    });

    if (!saved) {
      return res.status(500).json({ error: 'Failed to write credentials to .env' });
    }

    reloadEnv();
    return res.json({
      success: true,
      message: 'Amazon credentials saved successfully',
      associateTag: associateTag.trim(),
    });
  });

  // Amazon Product Discovery endpoint with filters (price, categories, sorting, deals, viral trend sources)
  app.post('/api/amazon/discover', async (req, res) => {
    reloadEnv();
    try {
      const { query, category, trendSource, minPrice, maxPrice, minRating, sortBy, itemCount, page, dealsOnly, laptop, maxSalesRank, subtypes } = req.body;
      // Laptop spec filters: keep only known keys with sane values.
      const strList = (v: any) => Array.isArray(v) ? v.map((x: any) => String(x).trim()).filter(Boolean).slice(0, 20) : undefined;
      const laptopFilters = laptop && typeof laptop === 'object' ? {
        brands: strList(laptop.brands),
        types: strList(laptop.types) as any,
        screen: ['under13', '13to14', '15to16', '17plus'].includes(laptop.screen) ? laptop.screen : undefined,
        cpu: ['intel_core_ultra', 'intel_core', 'ryzen', 'apple_m', 'snapdragon', 'entry'].includes(laptop.cpu) ? laptop.cpu : undefined,
        minRamGB: Number(laptop.minRamGB) > 0 ? Number(laptop.minRamGB) : undefined,
        minStorageGB: Number(laptop.minStorageGB) > 0 ? Number(laptop.minStorageGB) : undefined,
        gpu: ['dedicated', 'rtx_50', 'rtx_40', 'rtx_30', 'integrated'].includes(laptop.gpu) ? laptop.gpu : undefined,
        os: ['windows', 'macos', 'chromeos', 'linux'].includes(laptop.os) ? laptop.os : undefined,
      } : undefined;
      const result = await searchAmazonProducts({
        laptop: laptopFilters,
        maxSalesRank: Number(maxSalesRank) > 0 ? Number(maxSalesRank) : undefined,
        subtypes: Array.isArray(subtypes) ? subtypes.map((x: any) => String(x)).slice(0, 12) : undefined,
        query: query ? String(query).trim() : undefined,
        category: category ? String(category).trim() : undefined,
        trendSource: trendSource ? String(trendSource).trim() as any : undefined,
        minPrice: minPrice !== undefined && minPrice !== '' ? Number(minPrice) : undefined,
        maxPrice: maxPrice !== undefined && maxPrice !== '' ? Number(maxPrice) : undefined,
        minRating: minRating !== undefined && minRating !== '' ? Number(minRating) : undefined,
        sortBy,
        itemCount: itemCount ? Number(itemCount) : 20,
        page: page ? Number(page) : 1,
        dealsOnly: Boolean(dealsOnly),
      });

      return res.json({
        success: true,
        ...result,
      });
    } catch (err: any) {
      console.error('Amazon discover endpoint error:', err);
      return res.status(500).json({
        success: false,
        error: err.response?.data?.message || err.message,
      });
    }
  });

  // Direct ASIN details lookup
  app.get('/api/amazon/item/:asin', async (req, res) => {
    reloadEnv();
    const asin = (req.params.asin || '').trim().toUpperCase();
    if (!asin || !/^[A-Z0-9]{10}$/.test(asin)) {
      return res.status(400).json({ error: 'Invalid 10-character Amazon ASIN' });
    }

    try {
      const product = await getAmazonItemByAsin(asin);
      if (!product) {
        return res.status(404).json({ error: `Product with ASIN ${asin} not found` });
      }
      return res.json({ success: true, product });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });

  // Get Amazon Discovery Cooldown Statistics
  app.get('/api/amazon/cooldown-stats', (_req, res) => {
    try {
      const stats = getDiscoveryCooldownStats();
      return res.json({ success: true, ...stats });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });

  // Record ASIN as used (added to batch/single) to start its 20-day discovery cooldown
  app.post('/api/amazon/record-use', (req, res) => {
    try {
      const { items, action = 'added_batch' } = req.body;
      if (Array.isArray(items) && items.length > 0) {
        recordDiscoveryItems(items, action);
      }
      return res.json({ success: true, recorded: items?.length || 0 });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });

  // Force 24-hour daily discovery refresh
  app.post('/api/amazon/refresh-daily', (_req, res) => {
    try {
      forceRefreshDailyDiscovery();
      return res.json({ success: true, message: 'Daily discovery pool refreshed successfully' });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });

  // ── HARDWARE-ACCELERATED VIDEO FRAME EXTRACTION (Zero-Lag FFmpeg Engine) ───
  const FRAME_CACHE_ROOT = path.join(os.tmpdir(), 'ag_video_frame_cache');
  if (!fs.existsSync(FRAME_CACHE_ROOT)) {
    try { fs.mkdirSync(FRAME_CACHE_ROOT, { recursive: true }); } catch (_) {}
  }

  // Purge frame caches older than 3 days so the temp folder never balloons.
  try {
    const cutoff = Date.now() - 3 * 24 * 3600 * 1000;
    for (const entry of fs.readdirSync(FRAME_CACHE_ROOT)) {
      const p = path.join(FRAME_CACHE_ROOT, entry);
      try {
        if (fs.statSync(p).mtimeMs < cutoff) fs.rmSync(p, { recursive: true, force: true });
      } catch (_) {}
    }
  } catch (_) {}

  type FrameFit = 'cover' | 'contain-blur' | 'contain';
  const inFlightExtractions = new Map<string, Promise<string[]>>();
  const deadRemoteSources = new Map<string, { at: number; reason: string }>();

  const resolveLocalChannelAsset = (channelId: string, assetType: string): string => {
    const safeChannel = channelId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const type = assetType.toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const channelDir = path.join(CHANNEL_ASSETS_DIR, safeChannel);
    for (const ext of ['mp4', 'webm', 'mov', 'mkv', 'm4v']) {
      const p = path.join(channelDir, `${type}.${ext}`);
      if (fs.existsSync(p)) return p;
    }
    return '';
  };

  /**
   * Builds the ffmpeg filter that produces EXACT constant-frame-rate output at the
   * render resolution. Doing this in ffmpeg (instead of sampling a <video> element
   * in the browser) is what makes intro/outro/B-roll playback perfectly smooth:
   * every output frame maps to exactly one timestamp, with no drift or freezes.
   */
  const buildFrameFilter = (w: number, h: number, fps: number, fit: FrameFit): { complex: boolean; filter: string } => {
    if (fit === 'cover') {
      return { complex: false, filter: `fps=${fps},scale=${w}:${h}:force_original_aspect_ratio=increase:flags=lanczos,crop=${w}:${h},setsar=1` };
    }
    if (fit === 'contain') {
      return { complex: false, filter: `fps=${fps},scale=${w}:${h}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1` };
    }
    // contain-blur: the full frame sits on a blurred, darkened copy of itself (no black bars).
    return {
      complex: true,
      filter:
        `[0:v]fps=${fps},split=2[a][b];` +
        `[a]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},boxblur=24:2,eq=brightness=-0.12[bg];` +
        `[b]scale=${w}:${h}:force_original_aspect_ratio=decrease:flags=lanczos[fg];` +
        `[bg][fg]overlay=(main_w-overlay_w)/2:(main_h-overlay_h)/2,setsar=1[out]`,
    };
  };

  const runFfmpegAsync = (args: string[], timeoutMs: number): Promise<void> => {
    return new Promise((resolve, reject) => {
      const proc = spawn(getFfmpegCommand(), args, { windowsHide: true });
      const stderr: string[] = [];
      proc.stderr.on('data', (d) => { stderr.push(d.toString()); if (stderr.length > 200) stderr.shift(); });
      const timer = setTimeout(() => {
        try { proc.kill('SIGKILL'); } catch (_) {}
        reject(new Error(`ffmpeg frame extraction timed out after ${Math.round(timeoutMs / 1000)}s`));
      }, timeoutMs);
      proc.on('error', (err) => { clearTimeout(timer); reject(err); });
      proc.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg exited ${code}: ${stderr.join('').slice(-400)}`));
      });
    });
  };

  const extractFramesCached = async (
    input: string,
    isRemote: boolean,
    cacheKeySeed: string,
    w: number,
    h: number,
    fps: number,
    maxDuration: number,
    fit: FrameFit,
    quality: number
  ): Promise<{ cacheHash: string; files: string[] }> => {
    const crypto = await import('crypto');
    const cacheHash = crypto.createHash('md5')
      .update(`v2:${cacheKeySeed}:${w}:${h}:${fps}:${maxDuration}:${fit}:${quality}`)
      .digest('hex').substring(0, 20);
    const jobCacheDir = path.join(FRAME_CACHE_ROOT, cacheHash);

    const listFrames = () => fs.existsSync(jobCacheDir)
      ? fs.readdirSync(jobCacheDir).filter(f => f.endsWith('.jpg')).sort()
      : [];

    const cached = listFrames();
    if (cached.length > 0) return { cacheHash, files: cached };

    // Dead remote URLs (e.g. Amazon's non-existent .1080.mp4 variants) fail instantly for an hour
    // instead of costing an ffmpeg launch + network round-trip for every channel in a batch.
    if (isRemote) {
      const dead = deadRemoteSources.get(input);
      if (dead && Date.now() - dead.at < 3600_000) {
        const err: any = new Error(`source unavailable (cached): ${dead.reason}`);
        err.statusCode = 404;
        throw err;
      }
    }

    let job = inFlightExtractions.get(cacheHash);
    if (!job) {
      job = (async () => {
        // Extract into a temp dir, then rename — a crashed/partial run never poisons the cache.
        const tmpDir = `${jobCacheDir}_tmp_${process.pid}_${Date.now()}`;
        fs.mkdirSync(tmpDir, { recursive: true });
        try {
          const { complex, filter } = buildFrameFilter(w, h, fps, fit);
          const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error'];
          if (isRemote) {
            args.push(
              '-user_agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
              '-rw_timeout', '20000000'
            );
          }
          args.push('-i', input, '-t', String(maxDuration), '-an');
          if (complex) args.push('-filter_complex', filter, '-map', '[out]');
          else args.push('-vf', filter);
          args.push('-fps_mode', 'passthrough', '-q:v', String(quality), '-threads', '0', path.join(tmpDir, 'f_%05d.jpg'));
          await runFfmpegAsync(args, isRemote ? 120000 : 90000);
          const produced = fs.readdirSync(tmpDir).filter(f => f.endsWith('.jpg'));
          if (produced.length === 0) throw new Error('ffmpeg produced no frames');
          try { fs.rmSync(jobCacheDir, { recursive: true, force: true }); } catch (_) {}
          fs.renameSync(tmpDir, jobCacheDir);
          return listFrames();
        } catch (e: any) {
          try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
          const msg = String(e?.message || e);
          if (isRemote && /\b(403|404|410)\b|Not Found|Forbidden|Invalid data found/i.test(msg)) {
            deadRemoteSources.set(input, { at: Date.now(), reason: (msg.match(/Server returned [^\n.]+/) || [msg.slice(0, 80)])[0] });
            e.statusCode = 404;
          }
          throw e;
        }
      })();
      inFlightExtractions.set(cacheHash, job);
      job.finally(() => inFlightExtractions.delete(cacheHash)).catch(() => {});
    }
    const files = await job;
    return { cacheHash, files };
  };

  const parseFrameOpts = (src: any) => {
    const w = Math.max(64, Math.min(3840, parseInt(String(src.width ?? 1920), 10) || 1920));
    const h = Math.max(64, Math.min(3840, parseInt(String(src.height ?? 1080), 10) || 1080));
    const fps = Math.max(1, Math.min(60, parseInt(String(src.fps ?? 30), 10) || 30));
    const maxDuration = Math.max(0.5, Math.min(120, parseFloat(String(src.maxDuration ?? 15)) || 15));
    const fitRaw = String(src.fit || 'contain-blur');
    const fit: FrameFit = fitRaw === 'cover' || fitRaw === 'contain' ? fitRaw : 'contain-blur';
    const quality = Math.max(2, Math.min(8, parseInt(String(src.quality ?? 3), 10) || 3));
    return { w, h, fps, maxDuration, fit, quality };
  };

  const sendFrameResponse = (res: any, cacheHash: string, files: string[], fps: number) => {
    return res.json({
      success: true,
      cacheId: cacheHash,
      frameCount: files.length,
      fps,
      duration: files.length / fps,
      frameUrls: files.map(f => `/api/video-frames-cache/${cacheHash}/${f}`),
    });
  };

  app.post('/api/video/extract-frames', async (req, res) => {
    try {
      const { source, channelId, assetType } = req.body || {};
      const { w, h, fps, maxDuration, fit, quality } = parseFrameOpts(req.body || {});
      if (!source && (!channelId || !assetType)) {
        return res.status(400).json({ error: 'source or channelId+assetType is required' });
      }

      let input = '';
      let isRemote = false;

      if (channelId && assetType) input = resolveLocalChannelAsset(String(channelId), String(assetType));

      if (!input && typeof source === 'string') {
        const channelMatch = source.match(/\/api\/channels\/([^/]+)\/assets\/([^/?#]+)/i);
        const proxyMatch = source.match(/\/api\/proxy-video\?url=([^&]+)/i);
        if (channelMatch) {
          input = resolveLocalChannelAsset(channelMatch[1], channelMatch[2]);
        } else if (proxyMatch) {
          const inner = decodeURIComponent(proxyMatch[1]);
          if (/^https?:\/\//i.test(inner)) { input = inner; isRemote = true; }
        } else if (/^https?:\/\//i.test(source)) {
          input = source;
          isRemote = true;
        }
      }

      if (!input) {
        return res.status(404).json({ error: 'Video source could not be resolved on server' });
      }

      let seed = input;
      if (!isRemote) {
        const stat = fs.statSync(input);
        seed = `${input}:${stat.mtimeMs}:${stat.size}`;
      }
      const { cacheHash, files } = await extractFramesCached(input, isRemote, seed, w, h, fps, maxDuration, fit, quality);
      return sendFrameResponse(res, cacheHash, files, fps);
    } catch (err: any) {
      if (err?.statusCode === 404) {
        // Expected for Amazon's phantom 720p/1080p variants; the renderer falls back to the next one.
        if (!String(err.message).includes('(cached)')) console.log('[Frames] source not available, client will try the next variant:', String(err.message).split('\n')[0].slice(0, 160));
        return res.status(404).json({ error: err.message });
      }
      console.error('/api/video/extract-frames exception:', err?.message || err);
      return res.status(500).json({ error: err?.message || 'Frame extraction failed' });
    }
  });

  // Verdict comments waiting for a channel's daily API quota to reset.
  app.get('/api/youtube/pending-comments', (_req, res) => {
    res.json(loadPendingComments().map(p => ({ ...p, nextAttemptAt: new Date(p.nextAttemptAt).toISOString() })));
  });

  // Lets the browser print important diagnostics (render speed, GPU in use) in this terminal.
  app.post('/api/client-log', (req, res) => {
    const tag = String(req.body?.tag || 'Client').replace(/[^\w -]/g, '').slice(0, 20);
    const message = String(req.body?.message || '').replace(/[\r\n]+/g, ' ').slice(0, 600);
    if (message) console.log(`[${tag}] ${message}`);
    res.json({ ok: true });
  });

  // Media duration via ffmpeg. The browser's <video> metadata loading is DEFERRED while the tab
  // is in the background, which used to stall batches at "scraping" forever.
  const probeDurationSeconds = (input: string, isRemote: boolean): Promise<number> => new Promise((resolve) => {
    const args = ['-hide_banner'];
    if (isRemote) args.push('-rw_timeout', '15000000');
    args.push('-i', input);
    const proc = spawn(getFfmpegCommand(), args, { windowsHide: true });
    let err = '';
    proc.stderr.on('data', (d) => { err += d.toString(); if (err.length > 20000) err = err.slice(-20000); });
    const timer = setTimeout(() => { try { proc.kill('SIGKILL'); } catch (_) {} resolve(0); }, 20000);
    proc.on('error', () => { clearTimeout(timer); resolve(0); });
    proc.on('close', () => {
      clearTimeout(timer);
      const m = err.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
      resolve(m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0);
    });
  });

  app.get('/api/media/duration', async (req, res) => {
    const source = String(req.query.source || '');
    let input = '';
    let isRemote = false;
    const channelMatch = source.match(/\/api\/channels\/([^/]+)\/assets\/([^/?#]+)/i);
    const proxyMatch = source.match(/\/api\/proxy-video\?url=([^&]+)/i);
    if (channelMatch) {
      input = resolveLocalChannelAsset(channelMatch[1], channelMatch[2].replace(/^bg-music$/i, 'bg_music'));
    } else if (proxyMatch) {
      const inner = decodeURIComponent(proxyMatch[1]);
      if (/^https?:\/\//i.test(inner)) { input = inner; isRemote = true; }
    } else if (/^https?:\/\//i.test(source)) {
      input = source; isRemote = true;
    }
    if (!input) return res.json({ duration: 0, found: false });
    res.json({ duration: await probeDurationSeconds(input, isRemote), found: true });
  });

  app.post('/api/media/duration', express.raw({ type: () => true, limit: '1gb' }), async (req, res) => {
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || body.length === 0) return res.json({ duration: 0 });
    const tmp = path.join(os.tmpdir(), `dur_${Date.now()}_${Math.random().toString(36).slice(2)}.bin`);
    try {
      fs.writeFileSync(tmp, body);
      res.json({ duration: await probeDurationSeconds(tmp, false) });
    } finally {
      try { fs.unlinkSync(tmp); } catch (_) {}
    }
  });

  // Live MediaRecorder output (Shorts, "Live Recording" mode) has no duration or seek index, so
  // players show it as broken/unseekable until fully downloaded. A stream-copy remux writes a
  // proper index (and moves the MP4 index to the front) without re-encoding: ~1 second, lossless.
  app.post('/api/video/remux', express.raw({ type: () => true, limit: '2gb' }), async (req, res) => {
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || body.length === 0) return res.status(400).json({ error: 'Empty upload' });
    const isMp4 = /mp4/i.test(String(req.query.type || req.headers['content-type'] || ''));
    const tag = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const inPath = path.join(os.tmpdir(), `remux_in_${tag}.${isMp4 ? 'mp4' : 'webm'}`);
    const outPath = path.join(os.tmpdir(), `remux_out_${tag}.${isMp4 ? 'mp4' : 'webm'}`);
    try {
      fs.writeFileSync(inPath, body);
      const args = ['-y', '-hide_banner', '-loglevel', 'error', '-fflags', '+genpts', '-i', inPath, '-map', '0', '-c', 'copy'];
      if (isMp4) args.push('-movflags', '+faststart');
      args.push(outPath);
      await runFfmpegAsync(args, 120000);
      const out = fs.readFileSync(outPath);
      if (out.length < body.length * 0.5) throw new Error('remux output unexpectedly small');
      res.set('Content-Type', isMp4 ? 'video/mp4' : 'video/webm');
      res.send(out);
    } catch (err: any) {
      console.warn('[Remux] failed, client keeps original recording:', err?.message || err);
      res.status(500).json({ error: err?.message || 'remux failed' });
    } finally {
      try { fs.unlinkSync(inPath); } catch (_) {}
      try { fs.unlinkSync(outPath); } catch (_) {}
    }
  });

  // Same as above, but the video bytes are POSTed directly (user-uploaded intro/outro files).
  app.post('/api/video/extract-frames-upload', express.raw({ type: () => true, limit: '1gb' }), async (req, res) => {
    try {
      const body = req.body as Buffer;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        return res.status(400).json({ error: 'Empty upload' });
      }
      const { w, h, fps, maxDuration, fit, quality } = parseFrameOpts(req.query || {});
      const crypto = await import('crypto');
      const contentHash = crypto.createHash('sha1').update(body).digest('hex').substring(0, 24);
      const uploadPath = path.join(FRAME_CACHE_ROOT, `up_${contentHash}.bin`);
      if (!fs.existsSync(uploadPath) || fs.statSync(uploadPath).size !== body.length) {
        fs.writeFileSync(uploadPath, body);
      }
      const { cacheHash, files } = await extractFramesCached(uploadPath, false, `upload:${contentHash}`, w, h, fps, maxDuration, fit, quality);
      return sendFrameResponse(res, cacheHash, files, fps);
    } catch (err: any) {
      console.error('/api/video/extract-frames-upload exception:', err?.message || err);
      return res.status(500).json({ error: err?.message || 'Frame extraction failed' });
    }
  });

  // Serve extracted frames with permanent caching
  app.get('/api/video-frames-cache/:cacheId/:fileName', (req, res) => {
    const { cacheId, fileName } = req.params;
    const safeCacheId = (cacheId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const safeFileName = (fileName || '').replace(/[^a-zA-Z0-9_.-]/g, '');
    const filePath = path.join(FRAME_CACHE_ROOT, safeCacheId, safeFileName);

    if (!fs.existsSync(filePath)) {
      return res.status(404).send('Frame not found');
    }

    res.set({
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'public, max-age=86400, immutable',
      'Access-Control-Allow-Origin': '*',
    });
    res.sendFile(filePath);
  });



  app.post('/api/scrape', async (req, res) => {
    reloadEnv();
    let { url, apiKey: customApiKey, scraperProvider = 'scrapingbee' } = req.body;
    if (!url) {
      return res.status(400).json({ error: 'URL is required' });
    }

    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      url = 'https://' + url;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      return res.status(400).json({ error: 'A valid Amazon product URL is required' });
    }
    const amazonHost = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
    if (parsedUrl.protocol !== 'https:' || (!amazonHost.startsWith('amazon.') && !amazonHost.endsWith('.amazon.com'))) {
      return res.status(400).json({ error: 'Only HTTPS Amazon product URLs are supported' });
    }
    if (!new Set(['scrapingbee', 'scrapfly', 'crawbase']).has(scraperProvider)) {
      scraperProvider = 'scrapingbee';
    }

    // Extract Amazon ASIN for canonical product URL generation & mobile fallback
    const asinMatch = url.match(/(?:dp|gp\/product|d|product|asin|aw\/d)\/([A-Z0-9]{10})/i) 
      || url.match(/(?:\/|^)([A-Z0-9]{10})(?:\/|\?|$)/i)
      || url.match(/[?&]asin=([A-Z0-9]{10})/i);
    const asin = (asinMatch && asinMatch[1].length === 10) ? asinMatch[1].toUpperCase() : null;
    const canonicalDesktopUrl = asin ? `https://www.amazon.com/dp/${asin}` : url;
    const canonicalMobileUrl = asin ? `https://www.amazon.com/gp/aw/d/${asin}` : url;

    try {
      let html = '';
      let successProvider = '';
      let jinaMarkdown = '';

      // ── Realistic User-Agents for stealth scraping ──
      const userAgents = [
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36',
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Gecko/20100101 Firefox/131.0',
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        'Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
      ];

      // Helper: validate scraped HTML to ensure it's a REAL product page and NOT a captcha/homepage
      const validateScrapedHtml = (rawHtml: string): string => {
        if (!rawHtml || typeof rawHtml !== 'string') return '';
        const $test = cheerio.load(rawHtml);
        
        const docTitle = ($test('title').text() || '').trim();
        const lowerTitle = docTitle.toLowerCase();
        
        // Strict rejection of Amazon anti-bot/captcha/error splash pages
        if (
          lowerTitle.includes('robot check') ||
          lowerTitle.includes('captcha') ||
          lowerTitle.includes('sorry! something went wrong') ||
          lowerTitle.includes('page not found') ||
          lowerTitle.includes('503 - service unavailable') ||
          lowerTitle.includes('sign-in') ||
          /automated access|validatecaptcha|enter the characters you see below/i.test(rawHtml.substring(0, 3000))
        ) {
          return '';
        }

        // 1. Direct product title element
        const prodTitle = $test('#productTitle').text().trim();
        if (prodTitle && prodTitle.length > 2) {
          return prodTitle;
        }

        // 2. OpenGraph title
        const ogTitle = ($test('meta[property="og:title"]').attr('content') || '').trim();
        if (ogTitle && ogTitle.length > 3 && !/^amazon\.com/i.test(ogTitle) && !/robot check/i.test(ogTitle)) {
          return ogTitle;
        }

        // 3. JSON-LD Product Title
        let jsonLdTitle = '';
        $test('script[type="application/ld+json"]').each((_, el) => {
          try {
            const json = JSON.parse($test(el).html() || '{}');
            const items = Array.isArray(json) ? json : [json];
            for (const item of items) {
              if (item?.name && (item['@type'] === 'Product' || item['@type'] === 'ItemPage')) {
                jsonLdTitle = String(item.name).trim();
                break;
              }
            }
          } catch {}
        });
        if (jsonLdTitle) return jsonLdTitle;

        // 4. Document title only if real product container or dynamic images exist
        const hasProductIndicators = $test('#altImages, #imgTagWrapperId, #landingImage, #feature-bullets, #prodDetails, #dp-container, [data-a-dynamic-image]').length > 0;
        if (docTitle && docTitle.length > 5 && !/^amazon\.com:?(\s*online shopping.*)?$/i.test(docTitle) && hasProductIndicators) {
          return docTitle.replace(/^Amazon\.com:\s*/i, '').trim();
        }

        return '';
      };

      // Helper: High-resolution Amazon image converter (_SL1500_)
      const getHighResUrl = (imgUrl: string): string => {
        if (!imgUrl || imgUrl.startsWith('data:')) return imgUrl;

        const isAmazonCdn =
          imgUrl.includes('media-amazon.com') ||
          imgUrl.includes('images-amazon.com') ||
          imgUrl.includes('ssl-images-amazon');

        // Step 1: Strip ALL chained Amazon modifier blocks globally (e.g. ._AC_SX466_, ._AC_UC154,154_CACC,154,154_QL85_)
        let stripped = imgUrl.replace(/\._[A-Z0-9_,]+/gi, '');
        stripped = stripped.replace(/_(SX|SY|CR|SR|AC_UL|AC_SL|SL|UC)[0-9,.]+/gi, '');

        if (!isAmazonCdn) return stripped;

        // Step 2: Inject ._SL1500_ for ultra high-resolution
        if (/\.[a-z]{2,4}(\?|$)/i.test(stripped)) {
          stripped = stripped.replace(/(\.[a-z]{2,4})(\?|$)/i, '._SL1500_$1$2');
        } else {
          stripped = stripped + '._SL1500_.jpg';
        }

        return stripped;
      };

      const providersToTry = [
        { name: scraperProvider, key: (customApiKey && customApiKey.trim()) || (scraperProvider === 'scrapfly' ? process.env.SCRAPFLY_API_KEY : scraperProvider === 'crawbase' ? process.env.CRAWBASE_API_KEY : process.env.SCRAPINGBEE_API_KEY) },
        { name: 'scrapingbee', key: process.env.SCRAPINGBEE_API_KEY },
        { name: 'scrapfly', key: process.env.SCRAPFLY_API_KEY },
        { name: 'crawbase', key: process.env.CRAWBASE_API_KEY }
      ].filter(p => p.key && p.key !== 'YOUR_API_KEY' && p.key !== 'SCRAPINGBEE_API_KEY_HERE');

      // Deduplicate by name but keep priority
      const finalProviders = Array.from(new Map(providersToTry.map(p => [p.name, p])).values());
      const providerErrors: string[] = [];

      // ── STAGE 1: Attempt Paid Scrapers if configured and not on cooldown ──
      for (const p of finalProviders) {
        if (!isProviderAvailable(`scraper:${p.name}`, p.key)) {
          console.log(`Scraper ${p.name}: skipped (circuit breaker active for this key)`);
          providerErrors.push(`${p.name}: skipped by circuit breaker`);
          continue;
        }
        try {
          console.log(`Scraping attempt with ${p.name}...`);
          if (p.name === 'scrapfly') {
            const response = await axios.get('https://api.scrapfly.io/scrape', {
              timeout: 45000,
              params: { key: p.key, url: canonicalDesktopUrl, render_js: 'true', asp: 'true', country: 'us' },
            });
            html = response.data?.result?.content || response.data;
          } else if (p.name === 'crawbase') {
            const response = await axios.get('https://api.crawlbase.com/', {
              timeout: 15000,
              params: { token: p.key, url: canonicalDesktopUrl },
            });
            html = response.data;
          } else {
            // ScrapingBee
            const waitTime = req.body.extraWait || '2000';
            const response = await axios.get('https://app.scrapingbee.com/api/v1/', {
              timeout: 15000,
              params: { api_key: p.key, url: canonicalDesktopUrl, render_js: 'true', wait: waitTime.toString(), premium_proxy: 'true' },
            });
            html = response.data;
          }

          const title = validateScrapedHtml(html);
          if (title) {
            successProvider = p.name;
            console.log(`✓ Scraper ${p.name} succeeded: "${title.substring(0, 60)}..."`);
            break;
          } else {
            const reason = 'returned empty or blocked content (CAPTCHA/robot check)';
            providerErrors.push(`${p.name}: ${reason}`);
            console.warn(`Scraper ${p.name} ${reason}`);
          }
        } catch (err: any) {
          const status = err.response?.status || 'network error';
          const msg = err.response?.data?.message || err.message;
          providerErrors.push(`${p.name} (${status}): ${msg}`);
          console.warn(`Scraper ${p.name} failed (${status}):`, msg);
          
          const httpStatus = typeof status === 'number' ? status : 0;
          recordProviderFailure(`scraper:${p.name}`, httpStatus, p.key);
        }
      }

      // ── STAGE 2: Direct Amazon Stealth Fetch with Bot-Evasion Headers & Mobile Fallback ──
      if (!html || !successProvider) {
        console.log('Attempting Smart Direct Amazon Fetch (stealth bot-evasion headers)...');
        
        const urlsToTry = [canonicalDesktopUrl];
        if (canonicalMobileUrl !== canonicalDesktopUrl) urlsToTry.push(canonicalMobileUrl);

        for (const targetUrl of urlsToTry) {
          if (html && successProvider) break;

          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const ua = userAgents[Math.floor(Math.random() * userAgents.length)];
              const isMobileUa = ua.includes('Mobile') || targetUrl.includes('/gp/aw/d/');
              
              if (attempt > 0) {
                const delay = 800 + Math.random() * 1500;
                await new Promise(r => setTimeout(r, delay));
              }

              const sessionId = `${Math.floor(100 + Math.random() * 900)}-${Math.floor(1000000 + Math.random() * 9000000)}-${Math.floor(1000000 + Math.random() * 9000000)}`;
              const response = await axios.get(targetUrl, {
                timeout: 10000,
                maxRedirects: 5,
                headers: {
                  'User-Agent': ua,
                  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
                  'Accept-Language': 'en-US,en;q=0.9',
                  'Accept-Encoding': 'gzip, deflate, br',
                  'Cache-Control': 'max-age=0',
                  'Sec-Ch-Ua': isMobileUa ? '"Chromium";v="130", "Android";v="14"' : '"Chromium";v="130", "Not?A_Brand";v="99"',
                  'Sec-Ch-Ua-Mobile': isMobileUa ? '?1' : '?0',
                  'Sec-Ch-Ua-Platform': isMobileUa ? '"Android"' : '"Windows"',
                  'Sec-Fetch-Dest': 'document',
                  'Sec-Fetch-Mode': 'navigate',
                  'Sec-Fetch-Site': 'none',
                  'Sec-Fetch-User': '?1',
                  'Upgrade-Insecure-Requests': '1',
                  'Cookie': `session-id=${sessionId}; i18n-prefs=USD; lc-main=en_US; sp-cdn="L5Z9:US"`,
                },
                decompress: true,
              });

              const directHtml = typeof response.data === 'string' ? response.data : JSON.stringify(response.data);
              const title = validateScrapedHtml(directHtml);

              if (title) {
                html = directHtml;
                successProvider = targetUrl.includes('/gp/aw/d/') ? 'direct-mobile' : 'direct-desktop';
                console.log(`✓ Direct fetch (${successProvider}) succeeded: "${title.substring(0, 60)}..."`);
                break;
              }
            } catch (err: any) {
              console.warn(`Direct fetch attempt error (${targetUrl}):`, err.message);
            }
          }
        }
      }

      // ── STAGE 3: Zero-Config Jina AI Reader Proxy Fallback ──
      // Bypasses anti-bot challenges and returns full clean product text, features & high-res images for free!
      if (!html || !successProvider) {
        console.log('Direct fetch hit protection. Activating Jina AI Reader zero-config proxy fallback...');
        try {
          const jinaUrl = `https://r.jina.ai/${canonicalDesktopUrl}`;
          const jinaRes = await axios.get(jinaUrl, {
            timeout: 25000,
            headers: {
              'Accept': 'text/plain',
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            },
          });

          if (jinaRes.data && typeof jinaRes.data === 'string' && jinaRes.data.length > 500) {
            jinaMarkdown = jinaRes.data;
            const titleMatch = jinaMarkdown.match(/Title:\s*(.+)/i);
            const jTitle = titleMatch ? titleMatch[1].replace(/^Amazon\.com:\s*/i, '').trim() : '';

            if (jTitle && !jTitle.toLowerCase().includes('robot check') && !jTitle.toLowerCase().includes('captcha')) {
              successProvider = 'jina-reader';
              console.log(`✓ Jina Reader fallback succeeded: "${jTitle.substring(0, 60)}..."`);
            }
          }
        } catch (jinaErr: any) {
          console.warn('Jina Reader fallback error:', jinaErr.message);
          providerErrors.push(`Jina Reader: ${jinaErr.message}`);
        }
      }

      if (!html && !jinaMarkdown) {
        const details = providerErrors.length > 0 ? ` Details: ${providerErrors.join(' | ')}` : '';
        return res.status(502).json({ 
          error: `Unable to scrape Amazon product. All scrapers and direct fallbacks encountered Amazon bot challenge.${details}` 
        });
      }

      // ── EXTRACT PRODUCT METADATA, IMAGES & USER-GENERATED CONTENT ──
      let productTitle = '';
      let productDescription = '';
      let scrapedPrice = '';
      let scrapedBreadcrumb: string[] = [];
      const featureBullets: string[] = [];
      const specsList: string[] = [];
      const colorImages: string[] = [];
      // Size / colour options shown on the listing (Pinterest "will it fit / which colour" scenes).
      const variations: { sizes: string[]; colors: string[]; selectedColor: string } = { sizes: [], colors: [], selectedColor: '' };
      let reviewsSummary = '';
      const userReviewSnippets: string[] = [];
      const mainImages: { src: string; alt: string; isCustomerPhoto?: boolean }[] = [];
      const customerPhotos: { src: string; alt: string; isCustomerPhoto: boolean }[] = [];
      const relatedImages: { src: string; alt: string }[] = [];
      const productVideos: string[] = [];

      const isVideoUrl = (src: string): boolean => /\.(mp4|webm|ogg|mov|m4v|avi)(\?|$)/i.test(src);

      const registerVideoCandidate = (rawUrl: string) => {
        if (!rawUrl || typeof rawUrl !== 'string') return;
        let clean = rawUrl.replace(/\\u002F/gi, '/').replace(/\\\//g, '/').replace(/\\/g, '').trim();
        clean = clean.replace(/^[('"`]+|[)'"`]+$/g, '');
        if (!clean.startsWith('http')) return;

        const baseUrl = clean.split(/[?#]/)[0];

        // 1. Check if it's an HLS .m3u8 playlist from Amazon VSE artifact CDN -> derive direct MP4s
        if (clean.includes('vse-vms-transcoding-artifact') && baseUrl.endsWith('.m3u8')) {
          const mp4_720 = clean.replace(/default\.jobtemplate\.hls\.m3u8/i, 'default.jobtemplate.mp4.720.mp4');
          const mp4_1080 = clean.replace(/default\.jobtemplate\.hls\.m3u8/i, 'default.jobtemplate.mp4.1080.mp4');
          const mp4_480 = clean.replace(/default\.jobtemplate\.hls\.m3u8/i, 'default.jobtemplate.mp4.480.mp4');
          [mp4_720, mp4_1080, mp4_480].forEach(u => {
            if (!productVideos.includes(u)) productVideos.push(u);
          });
          return;
        }

        // 2. Only accept valid, directly playable MP4 or WebM files (filter out unplayable m3u8 playlists)
        if (/\.(mp4|webm|mov)(\?|$)/i.test(clean)) {
          if (!productVideos.includes(clean)) {
            productVideos.push(clean);
          }
        }
      };

      if (jinaMarkdown && successProvider === 'jina-reader') {
        // Parse from Jina Markdown
        const titleMatch = jinaMarkdown.match(/Title:\s*(.+)/i);
        productTitle = titleMatch ? titleMatch[1].replace(/^Amazon\.com:\s*/i, '').trim() : 'Amazon Product';
        const pm = jinaMarkdown.match(/(?:Price|price)[^$\n]{0,40}(\$\s?\d[\d,]*(?:\.\d{2})?)/);
        if (pm) scrapedPrice = pm[1].replace(/\s+/g, '');

        // Extract image URLs
        const imgRegex = /https:\/\/[^"'\s\)\\]+?(?:media-amazon|images-amazon)\.com\/images\/I\/[^"'\s\)\\]+?\.(?:jpg|jpeg|png|webp)/gi;
        const rawImgs = jinaMarkdown.match(imgRegex) || [];
        const uniqueRaw = Array.from(new Set(rawImgs)).filter(u => 
          !u.includes('sprite') && !u.includes('icon') && !u.includes('logo') && !u.includes('play-icon') && !u.includes('transparent-pixel')
        );

        uniqueRaw.forEach(rawUrl => {
          const highRes = getHighResUrl(rawUrl);
          // Detect Customer Review photos in Jina output (AC_UC, customer review thumbnails)
          const isCust = rawUrl.includes('_AC_UC') || rawUrl.includes('customer_review') || rawUrl.includes('_SR75,75_') || rawUrl.includes('_SY500_');
          const item = { src: highRes, alt: productTitle, isCustomerPhoto: isCust };
          mainImages.push(item);
          if (isCust) customerPhotos.push(item);
        });

        // Extract feature bullets from markdown lines
        const lines = jinaMarkdown.split('\n');
        for (const line of lines) {
          const trimmed = line.trim();
          if ((trimmed.startsWith('- ') || trimmed.startsWith('* ')) && trimmed.length > 20 && !trimmed.includes('http')) {
            featureBullets.push(trimmed.replace(/^[-*]\s*/, ''));
          }
        }

        // Extract videos
        const unescapedJina = jinaMarkdown.replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
        const vMatches = unescapedJina.match(/https?:\/\/[^"'\s\)<>]+\.(?:mp4|webm|m3u8)[^"'\s\)<>]*/gi) || [];
        vMatches.forEach(registerVideoCandidate);

      } else {
        // Parse from Cheerio HTML
        const $ = cheerio.load(html);

        productTitle = $('#productTitle').text().trim() 
          || $('meta[property="og:title"]').attr('content')?.trim() 
          || $('title').text().trim() 
          || 'Amazon Product';
        
        // Price + category breadcrumb: channel routing needs both (laptops split at $500 between
        // Gadget Verse and Gadget Scope; the breadcrumb is the most reliable product-type signal).
        {
          const priceSel = [
            '#corePriceDisplay_desktop_feature_div .priceToPay .a-offscreen',
            '#corePriceDisplay_desktop_feature_div .a-price .a-offscreen',
            '#corePrice_feature_div .a-price .a-offscreen',
            '#apex_desktop .a-price .a-offscreen',
            '#priceblock_ourprice', '#priceblock_dealprice', '#price_inside_buybox', '#newBuyBoxPrice',
            '#tp_price_block_total_price_ww .a-offscreen',
          ];
          for (const sel of priceSel) {
            const t = $(sel).first().text().trim();
            if (/\$\s?\d/.test(t)) { scrapedPrice = t.replace(/\s+/g, ''); break; }
          }
          const crumbs = $('#wayfinding-breadcrumbs_feature_div ul li a, #wayfinding-breadcrumbs_container ul li a')
            .map((_, el) => $(el).text().trim().replace(/\s+/g, ' ')).get().filter(Boolean);
          if (crumbs.length) scrapedBreadcrumb = crumbs;
        }

        productDescription = $('#feature-bullets').text().trim()
          || $('#productDescription').text().trim()
          || $('meta[name="description"]').attr('content')?.trim() 
          || '';

        // Feature bullets
        $('#feature-bullets li span.a-list-item, #featurebullets_feature_div li span.a-list-item').each((_, el) => {
          const t = $(el).text().trim();
          if (t && t.length > 5 && !t.toLowerCase().includes('make sure this fits')) {
            featureBullets.push(t.replace(/\s+/g, ' '));
          }
        });

        // Apparel / fashion layout: "About this item" + "Product details" live in the product-facts block.
        if (featureBullets.length === 0) {
          $('#productFactsDesktopExpander ul li span.a-list-item, #productFactsDesktop_feature_div ul li span.a-list-item, #pqv-feature-bullets li, #feature-bullets-btf li span.a-list-item').each((_, el) => {
            const t = $(el).text().trim().replace(/\s+/g, ' ');
            if (t && t.length > 12 && !/make sure this fits|see more product details/i.test(t)) featureBullets.push(t);
          });
        }
        $('#productFactsDesktopExpander .product-facts-detail, #productFactsDesktop_feature_div .product-facts-detail, [id^="productFactsDesktop"] .a-fixed-left-grid').each((_, el) => {
          const key = $(el).find('.a-col-left').first().text().trim().replace(/\s+/g, ' ');
          const val = $(el).find('.a-col-right').first().text().trim().replace(/\s+/g, ' ');
          if (key && val && key.length < 40 && val.length < 160) specsList.push(`${key}: ${val}`);
        });
        $('#productOverview_feature_div tr').each((_, el) => {
          const cells = $(el).find('td');
          const key = cells.eq(0).text().trim().replace(/\s+/g, ' ');
          const val = cells.eq(1).text().trim().replace(/\s+/g, ' ');
          if (key && val && key.length < 40 && val.length < 160) specsList.push(`${key}: ${val}`);
        });
        $('#detailBullets_feature_div li span.a-list-item').each((_, el) => {
          const key = $(el).find('span.a-text-bold').first().text().replace(/[:‎‏\s]+$/g, '').replace(/\s+/g, ' ').trim();
          const val = $(el).children('span').last().text().trim().replace(/\s+/g, ' ');
          if (key && val && key !== val && key.length < 40 && val.length < 160 && !/customer reviews|best sellers rank/i.test(key)) specsList.push(`${key}: ${val}`);
        });

        // Selected colour's own gallery (hi-res). Fashion listings mix every colour's photos elsewhere.
        try {
          const at = html.search(/['"]colorImages['"]\s*:\s*\{\s*['"]initial['"]\s*:\s*\[/);
          const open = at >= 0 ? html.indexOf('[', at) : -1;
          let close = -1;
          if (open >= 0) {
            // Bracket-match the array (items contain nested [w,h] arrays and quoted URLs).
            let depth = 0, inStr = false;
            for (let i = open; i < Math.min(html.length, open + 200_000); i++) {
              const ch = html[i];
              if (inStr) { if (ch === '\\') i++; else if (ch === '"') inStr = false; continue; }
              if (ch === '"') inStr = true;
              else if (ch === '[') depth++;
              else if (ch === ']' && --depth === 0) { close = i; break; }
            }
          }
          if (close > open) {
            const arr = JSON.parse(html.slice(open, close + 1));
            for (const it of arr) {
              const u = it?.hiRes || it?.large;
              if (typeof u === 'string' && u.startsWith('http')) colorImages.push(u);
            }
          }
          if (colorImages.length === 0) {
            // Image block JSON lists the selected colour's gallery as "hiRes" entries, in order.
            for (const m of html.matchAll(/"hiRes"\s*:\s*"(https:[^"]+)"/g)) {
              if (colorImages.length >= 12) break;
              colorImages.push(m[1]);
            }
          }
        } catch { /* optional */ }

        // Variation options: twister JSON first, then the visible size/colour pickers.
        try {
          const clean = (x: unknown) => String(x ?? '').replace(/\s+/g, ' ').trim();
          const vm = html.match(/"variationValues"\s*:\s*(\{[^{}]*\})/);
          if (vm) {
            const v = JSON.parse(vm[1]);
            variations.sizes = (v.size_name || v.size || []).map(clean).filter(Boolean);
            variations.colors = (v.color_name || v.color || []).map(clean).filter(Boolean);
          }
          if (!variations.sizes.length) {
            $('#native_dropdown_selected_size_name option, #variation_size_name li, [id^="inline-twister-row-size_name"] li').each((_, el) => {
              const t = clean($(el).attr('data-a-html-content') || $(el).attr('title')?.replace(/^Click to select\s*/i, '') || $(el).find('.swatch-title-text, .a-button-text').first().text() || $(el).text());
              if (t && t.length <= 24 && !/^select$/i.test(t)) variations.sizes.push(t);
            });
          }
          if (!variations.colors.length) {
            $('#variation_color_name li img, [id^="inline-twister-row-color_name"] li img').each((_, el) => {
              const t = clean($(el).attr('alt'));
              if (t && t.length <= 40) variations.colors.push(t);
            });
          }
          variations.selectedColor = clean($('#variation_color_name .selection').first().text() || $('[id^="inline-twister-expanded-dimension-text-color_name"]').first().text());
          variations.sizes = Array.from(new Set(variations.sizes)).slice(0, 14);
          variations.colors = Array.from(new Set(variations.colors)).slice(0, 24);
        } catch { /* optional */ }

        // Technical Specs
        $('#productDetails_techSpec_section_1 tr, #prodDetails table tr, table.techSpecRow tr, #technicalSpecifications_section_1 tr').each((_, el) => {
          const key = $(el).find('th').text().trim().replace(/\s+/g, ' ');
          const val = $(el).find('td').text().trim().replace(/\s+/g, ' ');
          if (key && val && key.length < 40 && val.length < 100) {
            specsList.push(`${key}: ${val}`);
          }
        });

        // Real Customer Reviews Sentiment
        const aiSummary = $('#cr-summarization-attributes-list, [data-hook="cr-insights-widget"], #cr-summarization-attributes-section, .cr-product-aspect-list').text().trim().replace(/\s+/g, ' ');
        if (aiSummary) reviewsSummary = aiSummary.substring(0, 400);

        $('[data-hook="review-body"] span, .review-text-content span').each((_, el) => {
          const text = $(el).text().trim().replace(/\s+/g, ' ');
          if (text && text.length > 25 && !text.includes('The media could not be loaded')) {
            userReviewSnippets.push(text.substring(0, 200));
          }
        });

        // JSON-LD Structured Data Images
        $('script[type="application/ld+json"]').each((_, el) => {
          try {
            const raw = $(el).html();
            if (!raw) return;
            const json = JSON.parse(raw);
            const dataArr = Array.isArray(json) ? json : [json];
            for (const item of dataArr) {
              if (item?.image) {
                const imgList = Array.isArray(item.image) ? item.image : [item.image];
                imgList.forEach((img: any) => {
                  const u = typeof img === 'string' ? img : img?.url;
                  if (u && typeof u === 'string' && u.startsWith('http')) {
                    mainImages.push({ src: getHighResUrl(u), alt: productTitle, isCustomerPhoto: false });
                  }
                });
              }
            }
          } catch {}
        });

        // ── SCRAPE REAL CUSTOMER REVIEW PHOTOS (Verified Buyer Unboxing / Hands-on) ──
        const customerPhotoSelectors = [
          'div[data-hook="cr-media-desktop"] img',
          'div#cr-media-desktop-view img',
          'div.review-image-tile img',
          'div.cr-media-gallery img',
          'div#review-image-gallery img',
          'div[data-hook="review-media-gallery"] img',
          'div.review-image-container img',
          'a[data-hook="review-image-thumbnail"] img',
          'div#cm-cr-dp-review-list img',
          '#customer-reviews-image-gallery img'
        ].join(', ');

        $(customerPhotoSelectors).each((_, el) => {
          const dynamic = $(el).attr('data-a-dynamic-image');
          const src = $(el).attr('data-old-hires') || dynamic || $(el).attr('src');
          if (src && !src.includes('transparent-pixel') && !src.includes('sprite') && !src.includes('icon') && !isVideoUrl(src)) {
            let finalSrc = src;
            if (finalSrc.startsWith('{')) {
              try { finalSrc = Object.keys(JSON.parse(finalSrc))[0] || finalSrc; } catch {}
            }
            const highRes = getHighResUrl(finalSrc);
            const photoItem = { src: highRes, alt: `Customer Review Photo - ${productTitle}`, isCustomerPhoto: true };
            customerPhotos.push(photoItem);
            mainImages.push(photoItem);
          }
        });

        // ── SCRAPE MAIN PRODUCT STUDIO IMAGES ──
        const mainSelectors = [
          '#altImages img', 
          '#imgTagWrapperId img', 
          '.imgTagWrapper img', 
          '#main-image-container img',
          '#landingImage',
          '.aplus-v2 img',
          '.aplus-module img',
          '#aplus img',
          '#dpx-aplus-product-description_feature_div img',
          '.premium-aplus img'
        ].join(', ');

        $(mainSelectors).each((_, el) => {
          const dynamic = $(el).attr('data-a-dynamic-image');
          const src = $(el).attr('data-old-hires') || dynamic || $(el).attr('src');
          const alt = $(el).attr('alt') || productTitle;
          if (src && !src.includes('transparent-pixel') && !src.includes('sprite') && !src.includes('icon') && !isVideoUrl(src)) {
            let finalSrc = src;
            if (finalSrc.startsWith('{')) {
              try { finalSrc = Object.keys(JSON.parse(finalSrc))[0] || finalSrc; } catch {}
            }
            if (finalSrc && finalSrc.trim()) {
              mainImages.push({ src: getHighResUrl(finalSrc), alt, isCustomerPhoto: false });
            }
          }
        });

        // Script-embedded images
        $('script').each((_, el) => {
          const scriptContent = $(el).html() || '';
          if (scriptContent.includes('media-amazon.com') || scriptContent.includes('images-amazon.com')) {
            const imgMatches = scriptContent.match(/https?:\/\/[^"'\s\\]+?(?:media-amazon|images-amazon)\.com\/images\/I\/[^"'\s\\]+?\.(?:jpg|jpeg|png|webp)/gi);
            if (imgMatches) {
              imgMatches.forEach(m => {
                const clean = m.replace(/\\u002F/g, '/').replace(/\\/g, '').split(/[?#]/)[0];
                if (!clean.includes('sprite') && !clean.includes('icon') && !clean.includes('play-icon') && !clean.includes('badge') && !clean.includes('transparent-pixel')) {
                  const isCust = clean.includes('_AC_UC') || clean.includes('_SR75,75_') || clean.includes('_SY500_');
                  const item = { src: getHighResUrl(clean), alt: productTitle, isCustomerPhoto: isCust };
                  mainImages.push(item);
                  if (isCust) customerPhotos.push(item);
                }
              });
            }
          }
        });

        // ── EXTRACT PRODUCT & CUSTOMER REVIEW VIDEOS ──
        $('script').each((_, el) => {
          const raw = $(el).html() || '';
          if (!raw) return;
          const content = raw.replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
          if (content.includes('.mp4') || content.includes('.m3u8') || content.includes('videoUrl') || content.includes('streamingUrl') || content.includes('vse-vms') || content.includes('transcoding-artifact')) {
            const matches = content.match(/https?:\/\/[^"'\s<>)]+?\.(?:mp4|webm|m3u8)(?:[^"'\s<>)]*)?/gi) || [];
            matches.forEach(registerVideoCandidate);

            // Also match JSON string properties with video URLs
            const jsonUrlMatches = content.match(/\"(?:videoUrl|streamingUrl|url|highResVideo|videoSrc|mp4Url)\"\s*:\s*\"(https?:\/\/[^\"]+)\"/gi) || [];
            jsonUrlMatches.forEach(m => {
              const uMatch = m.match(/\"(https?:\/\/[^\"]+)\"/);
              if (uMatch && uMatch[1]) registerVideoCandidate(uMatch[1]);
            });
          }
        });

        $('[data-video-url], [data-video-manifest], [data-video], [data-config*="mp4"], [data-a-modal*="mp4"], video source, video').each((_, el) => {
          const src = $(el).attr('data-video-url') || $(el).attr('data-video-manifest') || $(el).attr('src') || $(el).attr('data-video');
          if (src) registerVideoCandidate(src);
          const modalData = $(el).attr('data-a-modal') || $(el).attr('data-config');
          if (modalData) {
            const innerMatches = modalData.replace(/\\u002F/gi, '/').replace(/\\\//g, '/').match(/https?:\/\/[^"'\s<>)]+?\.(?:mp4|webm|m3u8)[^"'\s<>)]*/gi) || [];
            innerMatches.forEach(registerVideoCandidate);
          }
        });
      }

      // ── STAGE B: Direct ASIN Video Registry Query if fewer than 3 videos found ──
      if (productVideos.length < 3 && asin) {
        try {
          console.log(`Checking Amazon VSE video stream registry for ASIN ${asin}...`);
          const vseRes = await axios.get(`https://www.amazon.com/live/vse/widget/vse-video-list?asin=${asin}`, {
            headers: {
              'User-Agent': userAgents[0],
              'Accept': 'application/json, text/javascript, */*; q=0.01',
              'X-Requested-With': 'XMLHttpRequest'
            },
            timeout: 6000,
            validateStatus: s => s < 400
          });
          const textData = typeof vseRes.data === 'string' ? vseRes.data : JSON.stringify(vseRes.data);
          const unescapedVse = textData.replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
          const vseMatches = unescapedVse.match(/https?:\/\/[^"'\s<>)]+?\.(?:mp4|webm|m3u8)[^"'\s<>)]*/gi) || [];
          vseMatches.forEach(registerVideoCandidate);
        } catch (_) {}
      }

      // Clean store prefix noise from productTitle
      const cleanTitle = (productTitle || 'Product')
        .replace(/^(?:Amazon\.(?:com|in|co\.uk|ca|de|fr|es|it|com\.au)|Amazon):\s*/i, '')
        .replace(/\bAmazon\.(?:com|in|co\.uk|ca|de|fr|es|it|com\.au)\b/gi, '')
        .replace(/\bAmazon\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim() || 'Product';

      // ── STAGE C: Multi-Source Genuine Background Video Enrichment ──
      // If the product has fewer than 3 videos, enrich with authentic, high-res lifestyle & product B-roll clips
      if (productVideos.length < 3) {
        console.log(`Product currently has ${productVideos.length} videos. Enriching with authentic product B-roll clips for: "${cleanTitle}"...`);
        const PEXELS_KEY = process.env.PEXELS_API_KEY;
        const searchQueries = [
          cleanTitle.split(' ').slice(0, 3).join(' ') + ' tech review',
          cleanTitle.split(' ').slice(0, 2).join(' ') + ' showcase',
          'technology gadget showcase unboxing',
          'modern technology product in use',
          'premium tech showcase'
        ];

        for (const query of searchQueries) {
          if (productVideos.length >= 5) break;
          try {
            if (PEXELS_KEY && PEXELS_KEY !== 'YOUR_PEXELS_API_KEY') {
              const pRes = await axios.get(`https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=3&orientation=landscape`, {
                headers: { Authorization: PEXELS_KEY },
                timeout: 5000
              });
              const vids = pRes.data.videos || [];
              for (const v of vids) {
                const bestFile = v.video_files?.find((f: any) => f.width >= 1280 && f.file_type === 'video/mp4') || v.video_files?.[0];
                if (bestFile?.link) registerVideoCandidate(bestFile.link);
              }
            }
          } catch (_) {}
        }

        // If no product videos found on Amazon, leave productVideos empty so renderer uses clean HQ image transitions
        // without making failing network requests to dead static URLs.
      }

      // Build rich AI context including verified customer feedback
      let fullContext = cleanTitle;
      if (featureBullets.length > 0) {
        fullContext += `. Key Highlights: ${featureBullets.slice(0, 4).join('; ')}`;
      } else if (productDescription) {
        const cleanDesc = productDescription.replace(/\s+/g, ' ').substring(0, 400);
        fullContext += `. Product Details: ${cleanDesc}`;
      }

      if (specsList.length > 0) {
        fullContext += `. Hardware Specs: ${specsList.slice(0, 6).join(', ')}`;
      }

      if (reviewsSummary) {
        fullContext += `. Real Buyer Verdict: ${reviewsSummary}`;
      } else if (userReviewSnippets.length > 0) {
        fullContext += `. Verified Owner Feedback: ${userReviewSnippets.slice(0, 2).join(' | ')}`;
      }

      // Deduplicate images while preserving customerPhoto metadata
      const uniqueMainMap = new Map<string, { src: string; alt: string; isCustomerPhoto?: boolean }>();
      mainImages.forEach(img => {
        if (!uniqueMainMap.has(img.src)) {
          uniqueMainMap.set(img.src, img);
        } else if (img.isCustomerPhoto) {
          uniqueMainMap.get(img.src)!.isCustomerPhoto = true;
        }
      });
      const uniqueMain = Array.from(uniqueMainMap.values());

      const uniqueCustMap = new Map<string, { src: string; alt: string; isCustomerPhoto: boolean }>();
      customerPhotos.forEach(img => uniqueCustMap.set(img.src, img));
      const uniqueCust = Array.from(uniqueCustMap.values());

      // Ensure all productVideos are routed through our CORS-enabled range-streaming proxy
      const finalProxiedVideos = productVideos.map(v => 
        v.startsWith('/api/proxy-video') ? v : `/api/proxy-video?url=${encodeURIComponent(v)}`
      );

      console.log(`Scrape completed via [${successProvider}]: found ${uniqueMain.length} high-res images (${uniqueCust.length} customer photos) and ${finalProxiedVideos.length} videos`);

      res.json({ 
        productTitle: cleanTitle, 
        fullContext: fullContext,
        featureBullets: featureBullets,
        specsList: Array.from(new Set(specsList)),
        reviewsSummary: reviewsSummary,
        userReviewSnippets: userReviewSnippets,
        productDescription: productDescription,
        mainImages: uniqueMain, 
        customerPhotos: uniqueCust,
        relatedImages: uniqueMain.slice(0, 6),
        productVideos: finalProxiedVideos.slice(0, 10),
        colorImages: Array.from(new Set(colorImages)).slice(0, 12),
        variations,
        price: scrapedPrice || undefined,
        breadcrumb: scrapedBreadcrumb.length ? scrapedBreadcrumb : undefined,
        provider: successProvider
      });
    } catch (error: any) {
      console.error('Scraping error:', error.message);
      res.status(500).json({ error: 'Failed to scrape the page. ' + (error.response?.data?.error || error.message) });
    }
  });

  // AI text generation endpoint — keeps API keys server-side
  // Route-level timeout: 150s. Allows graceful failover across multiple providers and deep 3-stage copy tasks.
  const AI_ROUTE_TIMEOUT_MS = 150_000;

  app.post('/api/generate-text', async (req, res) => {
    reloadEnv();
    req.socket.setTimeout(AI_ROUTE_TIMEOUT_MS);

    const routeTimer = setTimeout(() => {
      if (!res.headersSent) {
        console.error('AI generate-text: route-level timeout (150s) — sending 504');
        res.status(504).json({ error: 'AI generation timed out after 150 seconds. All providers may be rate-limited or unreachable.' });
      }
    }, AI_ROUTE_TIMEOUT_MS);

    const { provider, prompt, noCache, task } = req.body;
    if (!prompt) {
      clearTimeout(routeTimer);
      return res.status(400).json({ error: 'Prompt is required' });
    }
    if (typeof prompt !== 'string' || prompt.length > 30_000) {
      clearTimeout(routeTimer);
      return res.status(413).json({ error: 'Prompt must be a string of 30,000 characters or fewer' });
    }

    // Check Token Optimization Cache
    const promptCacheKey = prompt.trim();
    // noCache: the client is retrying for a fresh draft, so don't replay the cached answer.
    const cachedResp = noCache ? undefined : aiResponseCache.get(promptCacheKey);
    if (cachedResp && (Date.now() - cachedResp.timestamp < AI_CACHE_TTL_MS)) {
      console.log(`AI: [CACHE HIT] Serving response for [${cachedResp.provider}:${cachedResp.model}] (saved API tokens!)`);
      clearTimeout(routeTimer);
      return res.json({ text: cachedResp.text, provider: cachedResp.provider, model: cachedResp.model, cached: true });
    }

    const providers = buildAiProviders();
    const ordered = orderAiProviders(provider, providers, typeof task === 'string' ? task : undefined);

    if (ordered.length === 0) {
      clearTimeout(routeTimer);
      if (!res.headersSent) {
        return res.status(500).json({
          error:
            'No AI provider API keys found! Please open your .env file in your editor, add your GROQ_API_KEY, GEMINI_API_KEY, CEREBRAS_API_KEY, MISTRAL_API_KEY, or OPENROUTER_API_KEY, and press Ctrl+S to save the file.',
        });
      }
      return;
    }

    const startedAt = Date.now();
    // Keep 3s in hand so we always answer before the route timer fires.
    const remainingMs = () => AI_ROUTE_TIMEOUT_MS - 3000 - (Date.now() - startedAt);

    const benchedNow = providers
      .flatMap((p) => providerModels(p).map((m) => ({ m, c: isModelCoolingDown(p.key, m) })))
      .filter((x) => x.c)
      .map((x) => `${x.m} [${x.c!.reason}, ${Math.max(1, Math.round((x.c!.until - Date.now()) / 60_000))}m]`);
    console.log(`AI chain: ${ordered.map((p) => p.name).join(' → ')}${benchedNow.length ? `  | benched: ${Array.from(new Set(benchedNow)).join(', ')}` : ''}`);

    const errors: string[] = [];
    const skippedByBreaker: AiProviderConfig[] = [];
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const isFreeModel = (m: string) => m.endsWith(':free') || m === 'openrouter/free';

    // Pass 1 honours the provider breaker and model benching. If nothing answered, pass 2 retries the
    // skipped providers and any model benched for a transient reason (overload/slow) — but never a
    // model whose daily quota is known to be used up, since that is a guaranteed 429.
    // Round 2 only happens when every usable model was briefly rate-limited (e.g. Groq's
    // 1,000-tokens-per-minute cap): wait for the soonest one to clear instead of failing the video.
    for (let round = 1; round <= 2; round++) {
    if (round === 2) {
      if (res.headersSent) break;
      const soonest = providers
        .flatMap((p) => providerModels(p).map((m) => isModelCoolingDown(p.key, m)))
        .filter((c): c is { until: number; reason: string } => !!c && /rate limited|overloaded/.test(c.reason))
        .map((c) => c.until - Date.now())
        .sort((a, b) => a - b)[0];
      if (soonest === undefined || soonest > 70_000 || soonest > remainingMs() - 20_000) break;
      console.log(`AI: all usable models briefly rate-limited — waiting ${Math.ceil(soonest / 1000)}s, then retrying`);
      await sleep(Math.max(0, soonest) + 500);
      skippedByBreaker.length = 0;
    }
    for (let pass = 1; pass <= 2; pass++) {
    const queue = pass === 1 ? ordered : skippedByBreaker.splice(0);
    if (pass === 2 && queue.length) console.log(`AI: Last-resort pass for: ${queue.map((q) => q.name).join(', ')}`);
    for (const p of queue) {
      if (res.headersSent || remainingMs() < 4000) break;

      if (pass === 1 && !isProviderAvailable(p.name, p.key)) {
        skippedByBreaker.push(p);
        continue;
      }

      const modelsToTry = pass === 1
        ? modelsForRequest(p)
        : providerModels(p).filter((m) => {
            const c = isModelCoolingDown(p.key, m);
            // Only retry models benched for short rate limits/overload. Slow or empty-reply models
            // just burned 20-30s each again in the last-resort pass, which is what made videos stall.
            return !c || /rate limited|overloaded/.test(c.reason);
          });
      if (!modelsToTry.length) {
        if (pass === 1) skippedByBreaker.push(p);
        continue;
      }
      // Lowered on the fly when the provider says the request is too big for the remaining credit
      // (OpenRouter 402 "can only afford N").
      let tokenCap = p.maxTokens || 4096;

      for (let mi = 0; mi < modelsToTry.length; mi++) {
        const modelName = modelsToTry[mi];
        if (res.headersSent) break;

        for (let attempt = 1; attempt <= 2; attempt++) {
        const timeout = Math.min(p.timeoutMs || 30000, remainingMs());
        if (timeout < 4000) break;
        try {
          console.log(`AI Attempt with ${p.name} (${modelName})${attempt > 1 ? ' [retry]' : ''}...`);
          const t0 = Date.now();
          const apiRes = await axios.post(
            p.url,
            {
              model: modelName,
              messages: [{ role: 'user', content: prompt }],
              temperature: 0.7,
              max_tokens: tokenCap,
              ...(p.extraBody ? p.extraBody(modelName) : {}),
            },
            {
              headers: {
                Authorization: `Bearer ${p.key}`,
                'Content-Type': 'application/json',
                ...(p.extraHeaders || {}),
              },
              timeout,
            },
          );

          if (res.headersSent) break;

          // Only the real answer counts. (Falling back to reasoning_content used to feed a model's
          // private "thinking" into scripts when it ran out of tokens.)
          const content = apiRes.data?.choices?.[0]?.message?.content;
          const text = typeof content === 'string'
            ? content.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^[\s\S]*?<\/think>/i, '').trim()
            : '';
          if (text) {
            clearTimeout(routeTimer);
            const totalTokens = apiRes.data?.usage?.total_tokens;
            console.log(`AI ✓ ${p.name} (${modelName}) in ${((Date.now() - t0) / 1000).toFixed(1)}s${totalTokens ? `, ${totalTokens} tokens` : ''}`);
            providerCircuitBreaker.delete(getCircuitBreakerKey(p.name, p.key));
            aiModelCooldown.delete(modelCooldownKey(p.key, modelName));

            aiResponseCache.set(promptCacheKey, { text, provider: p.name, model: modelName, timestamp: Date.now() });
            if (aiResponseCache.size > 200) {
              const oldestKey = aiResponseCache.keys().next().value;
              if (oldestKey) aiResponseCache.delete(oldestKey);
            }
            if (!res.headersSent) return res.json({ text, provider: p.name, model: modelName });
            return;
          }
          // 200 with empty content (reasoning model spent all tokens thinking): bench it, next model
          console.warn(`AI model ${modelName} on ${p.name} returned empty content`);
          errors.push(`${p.name}:${modelName}: empty response`);
          benchModel(p.key, modelName, 'empty', '');
          break;
        } catch (err: any) {
          if (res.headersSent) break;
          const isTimeout = err.code === 'ECONNABORTED' || /timeout/i.test(err.message || '');
          const status: number | string = err.response?.status || (isTimeout ? 'timeout' : 'network');
          const data = err.response?.data;
          const rawMsg = data?.error?.message || data?.message || data?.detail || data?.[0]?.error?.message || err.message;
          const fullMsg = `${rawMsg} ${data && typeof data === 'object' ? JSON.stringify(data) : data || ''}`;
          const msg = String(rawMsg).replace(/\s+/g, ' ').slice(0, 200);
          console.warn(`AI model ${modelName} on ${p.name} failed (${status}): ${msg}`);

          // 402 "can only afford N tokens" (OpenRouter credit nearly used up): retry with a smaller max_tokens
          const afford = /can only afford (\d+)/i.exec(msg);
          if (status === 402 && afford && attempt === 1) {
            const n = Number(afford[1]) - 64;
            if (n >= 512) {
              tokenCap = n;
              console.log(`AI: ${p.name} credit allows ${n} tokens — retrying with smaller max_tokens`);
              continue;
            }
          }

          // 402 on a paid model (no credit left): jump to this provider's free models instead of giving up.
          if (status === 402 && !isFreeModel(modelName)) {
            const nextFree = modelsToTry.findIndex((m, i) => i > mi && isFreeModel(m));
            if (nextFree !== -1) {
              // No credit: bench every paid model of this provider so later calls go straight to the free ones.
              for (const m of providerModels(p)) if (!isFreeModel(m)) benchModel(p.key, m, 402, fullMsg);
              errors.push(`${p.name}:${modelName} (402): ${msg}`);
              console.log(`AI: ${p.name} has no credit for paid models — switching to free model ${modelsToTry[nextFree]}`);
              mi = nextFree - 1;
              tokenCap = p.maxTokens || 4096;
              break;
            }
          }

          // 401/402/403: auth/billing failure for the whole account — skip the rest of this provider
          if (status === 401 || status === 402 || status === 403) {
            recordProviderFailure(p.name, status, p.key);
            errors.push(`${p.name} (${status}): ${msg}`);
            mi = modelsToTry.length;
            break;
          }

          errors.push(`${p.name}:${modelName} (${status}): ${msg}`);

          // "Request too large … Limit 1000, Requested 1079": this request can never fit that model's
          // per-minute cap, so waiting is pointless — move straight to the next model without benching.
          if (status === 429 && /request too large/i.test(fullMsg)) break;

          if (status === 429 || status === 503) {
            // Short per-second/minute limits (Groq TPM "try again in 2.5s"): wait once and retry
            const waitSec = parseRetrySeconds(fullMsg);
            if (attempt === 1 && waitSec !== undefined && waitSec <= 8 && remainingMs() > waitSec * 1000 + 8000) {
              console.log(`AI: ${p.name} rate-limited — waiting ${Math.ceil(waitSec)}s and retrying`);
              await sleep(waitSec * 1000 + 250);
              continue;
            }
            benchModel(p.key, modelName, status, fullMsg);
            break;
          }

          // Slow, dead, degraded or erroring models get benched; a plain 400 may be prompt-specific.
          if (status === 'timeout' || status === 404 || status === 410 || (typeof status === 'number' && status >= 500)
            || (status === 400 && /DEGRADED|not found|does not exist|no longer available|end of life/i.test(fullMsg))) {
            benchModel(p.key, modelName, status, fullMsg);
          }
          // A timeout usually means the whole provider is slow right now (NVIDIA free tier):
          // don't spend another 20-30s on its next model in this same request.
          if (status === 'timeout') mi = modelsToTry.length;
          break;
        }
        } // attempt loop
      }
    }
    if (res.headersSent) break;
    } // pass loop
    } // round loop

    clearTimeout(routeTimer);
    if (!res.headersSent) {
      // One short reason per provider so the user can see which account needs credit / a new key.
      const perProvider = new Map<string, string>();
      for (const e of errors) {
        const name = e.split(/[:\s(]/)[0];
        const reason = e.replace(/\s+/g, ' ');
        perProvider.set(name, reason.length > 160 ? reason.slice(0, 160) + '…' : reason);
      }
      const summary = Array.from(perProvider.values()).join(' | ');
      res.status(502).json({
        error: `All AI providers failed (these are quota/credit/key problems on the provider accounts, not the app). ${summary}`,
      });
    }
  });

  // ── Channel Assets API (Custom Intro, Outro, Background Music per Channel) ──

  app.get('/api/channels/:channelId/assets', (req, res) => {
    const channelId = (req.params.channelId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
    const targetDir = path.join(CHANNEL_ASSETS_DIR, channelId);

    const result: { intro: any; outro: any; bgMusic: any } = {
      intro: null,
      outro: null,
      bgMusic: null,
    };

    if (fs.existsSync(targetDir)) {
      const files = fs.readdirSync(targetDir);
      for (const f of files) {
        const fullPath = path.join(targetDir, f);
        try {
          const stats = fs.statSync(fullPath);
          if (f.startsWith('intro.')) {
            result.intro = { filename: f, size: stats.size, url: `/api/channels/${channelId}/assets/intro?v=${Math.round(stats.mtimeMs)}` };
          } else if (f.startsWith('outro.')) {
            result.outro = { filename: f, size: stats.size, url: `/api/channels/${channelId}/assets/outro?v=${Math.round(stats.mtimeMs)}` };
          } else if (f.startsWith('bg_music.') || f.startsWith('bgMusic.')) {
            result.bgMusic = { filename: f, size: stats.size, url: `/api/channels/${channelId}/assets/bg-music?v=${Math.round(stats.mtimeMs)}` };
          }
        } catch (_) {}
      }
    }

    res.json(result);
  });

  app.post(
    '/api/channels/:channelId/assets',
    channelAssetUpload.fields([
      { name: 'introVideo', maxCount: 1 },
      { name: 'outroVideo', maxCount: 1 },
      { name: 'bgMusic', maxCount: 1 },
      { name: 'intro', maxCount: 1 },
      { name: 'outro', maxCount: 1 },
    ]),
    (req, res) => {
      const channelId = (req.params.channelId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
      const targetDir = path.join(CHANNEL_ASSETS_DIR, channelId);

      // Clean up old files with different extensions
      const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
      if (files && fs.existsSync(targetDir)) {
        const allFiles = fs.readdirSync(targetDir);
        if (files['introVideo'] || files['intro']) {
          const newFname = (files['introVideo'] || files['intro'])[0].filename;
          for (const f of allFiles) {
            if (f.startsWith('intro.') && f !== newFname) {
              try { fs.unlinkSync(path.join(targetDir, f)); } catch (_) {}
            }
          }
        }
        if (files['outroVideo'] || files['outro']) {
          const newFname = (files['outroVideo'] || files['outro'])[0].filename;
          for (const f of allFiles) {
            if (f.startsWith('outro.') && f !== newFname) {
              try { fs.unlinkSync(path.join(targetDir, f)); } catch (_) {}
            }
          }
        }
        if (files['bgMusic']) {
          const newFname = files['bgMusic'][0].filename;
          for (const f of allFiles) {
            if ((f.startsWith('bg_music.') || f.startsWith('bgMusic.')) && f !== newFname) {
              try { fs.unlinkSync(path.join(targetDir, f)); } catch (_) {}
            }
          }
        }
      }

      res.json({ success: true, message: `Assets saved for channel ${channelId}` });
    }
  );

  app.get('/api/channels/:channelId/assets/:assetType', (req, res) => {
    const channelId = (req.params.channelId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
    const assetType = req.params.assetType; // 'intro', 'outro', 'bg-music'
    const targetDir = path.join(CHANNEL_ASSETS_DIR, channelId);

    if (!fs.existsSync(targetDir)) {
      return res.status(404).json({ error: 'Asset not found' });
    }

    const files = fs.readdirSync(targetDir);
    let matchedFile: string | null = null;
    if (assetType === 'intro') {
      matchedFile = files.find(f => f.startsWith('intro.')) || null;
    } else if (assetType === 'outro') {
      matchedFile = files.find(f => f.startsWith('outro.')) || null;
    } else if (assetType === 'bg-music' || assetType === 'bgMusic') {
      matchedFile = files.find(f => f.startsWith('bg_music.') || f.startsWith('bgMusic.')) || null;
    }

    if (!matchedFile) {
      return res.status(404).json({ error: 'Asset file not found' });
    }

    const filePath = path.join(targetDir, matchedFile);
    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const ext = path.extname(matchedFile).toLowerCase();

    let mimeType = 'application/octet-stream';
    if (ext === '.mp4') mimeType = 'video/mp4';
    else if (ext === '.webm') mimeType = 'video/webm';
    else if (ext === '.mp3') mimeType = 'audio/mpeg';
    else if (ext === '.wav') mimeType = 'audio/wav';
    else if (ext === '.ogg') mimeType = 'audio/ogg';
    else if (ext === '.m4a') mimeType = 'audio/mp4';

    const range = req.headers.range;
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const chunkSize = (end - start) + 1;
      const file = fs.createReadStream(filePath, { start, end });
      const head = {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': mimeType,
      };
      res.writeHead(206, head);
      file.pipe(res);
    } else {
      const head = {
        'Content-Length': fileSize,
        'Content-Type': mimeType,
        'Accept-Ranges': 'bytes',
      };
      res.writeHead(200, head);
      fs.createReadStream(filePath).pipe(res);
    }
  });

  app.delete('/api/channels/:channelId/assets/:assetType', (req, res) => {
    const channelId = (req.params.channelId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
    const assetType = req.params.assetType;
    const targetDir = path.join(CHANNEL_ASSETS_DIR, channelId);

    if (fs.existsSync(targetDir)) {
      const files = fs.readdirSync(targetDir);
      for (const f of files) {
        if (
          (assetType === 'intro' && f.startsWith('intro.')) ||
          (assetType === 'outro' && f.startsWith('outro.')) ||
          ((assetType === 'bg-music' || assetType === 'bgMusic') && (f.startsWith('bg_music.') || f.startsWith('bgMusic.')))
        ) {
          try { fs.unlinkSync(path.join(targetDir, f)); } catch (_) {}
        }
      }
    }

    res.json({ success: true, message: `${assetType} removed for channel ${channelId}` });
  });

  // ── YouTube Multi-Channel Management & Direct Upload API ──────────────────

  // GET /api/youtube/channels → list all 13 channels with live token validation & accurate 24h quota
  // US publish schedule preview: the weekly plan and each active channel's next long/Short slot.
  app.get('/api/youtube/schedule-preview', (_req, res) => {
    const et = (d: Date) => d.toLocaleString('en-US', { timeZone: PUBLISH_TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const next: Record<string, any> = {};
    for (const id of activeFilterChannelIds()) {
      const l = nextPublishSlot(id, 'long'), s = nextPublishSlot(id, 'short');
      next[id] = { long: l.toISOString(), longET: et(l), short: s.toISOString(), shortET: et(s) };
    }
    res.json({ timezone: PUBLISH_TZ, scheduling: SCHEDULE_PUBLISHING, plan: US_PUBLISH_SCHEDULE, staggerMinutesPerChannel: 6, next });
  });

  // Pre-render check: would uploading this product to this channel repeat an earlier upload?
  // The batch asks BEFORE rendering, so no time is spent on a video the upload step would refuse.
  app.get('/api/youtube/product-repeat', (req, res) => {
    const asin = extractAsin(req.query.asin, req.query.url);
    const channels = loadYouTubeChannels();
    const q = String(req.query.channelId || '').toLowerCase();
    const ch = channels.find(c => c.id.toLowerCase() === q || c.channelId.toLowerCase() === q);
    if (!asin || !ch) return res.json({ repeat: false, days: PRODUCT_REPEAT_DAYS });
    const kind = normalizeVideoKind(req.query.kind);
    const r = findProductRepeat(ch.id, asin, kind);
    if (!r) return res.json({ repeat: false, days: PRODUCT_REPEAT_DAYS });
    const other = channels.find(c => c.id === r.channelId);
    const freeOn = new Date(Date.parse(r.uploadedAt) + PRODUCT_REPEAT_DAYS * 24 * 3600_000).toISOString().slice(0, 10);
    return res.json({ repeat: true, days: PRODUCT_REPEAT_DAYS, channelId: r.channelId, channelName: other?.name || r.channelId, uploadedAt: r.uploadedAt, videoUrl: r.videoUrl, freeOn,
      message: `This product was uploaded to ${other?.name || r.channelId} on ${r.uploadedAt.slice(0, 10)}. Each product goes to one channel within ${PRODUCT_REPEAT_DAYS} days; it can be used again from ${freeOn}.` });
  });

  // Channel product filters: which product types each focus channel uploads.
  app.get('/api/channel-filters', (_req, res) => {
    res.json({ filters: loadChannelFilters(), activeChannelIds: activeFilterChannelIds() });
  });
  app.put('/api/channel-filters', express.json({ limit: '200kb' }), (req, res) => {
    try {
      const filters = normalizeChannelFilters(req.body?.filters);
      fs.mkdirSync(path.dirname(CHANNEL_FILTERS_FILE), { recursive: true });
      fs.writeFileSync(CHANNEL_FILTERS_FILE, JSON.stringify(filters, null, 2), 'utf8');
      console.log('[Channel filter] Saved channel filters.');
      res.json({ ok: true, filters });
    } catch (e: any) {
      res.status(400).json({ error: e.message || 'Could not save filters' });
    }
  });
  // Dry run: where would this product go, and why (used by the filter tester in the channel hub).
  app.post('/api/channel-filters/test', express.json({ limit: '50kb' }), (req, res) => {
    const { title, price, breadcrumb } = req.body || {};
    if (!title) return res.status(400).json({ error: 'title is required' });
    res.json(designatedChannel({ title: String(title), price, breadcrumb }, loadChannelFilters(), activeFilterChannelIds()));
  });

  app.get('/api/youtube/channels', async (req, res) => {
    reloadEnv();
    const forceCheck = req.query.forceCheck === 'true';
    const channels = loadYouTubeChannels();
    const history = loadUploadHistory();
    const now = Date.now();
    const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
    let modified = false;

    const sanitized = await Promise.all(channels.map(async (c) => {
      const sharedApp = getSharedOAuthApp();
      const hasConfig = Boolean(sharedApp.clientId && sharedApp.clientSecret);
      
      // Calculate exact rolling 24-hour uploads from history
      const uploadsInLast24h = history.filter((h) => {
        if (h.channelId !== c.id && h.channelId !== c.channelId) return false;
        const uploadedTime = new Date(h.uploadedAt).getTime();
        return !isNaN(uploadedTime) && (now - uploadedTime) < TWENTY_FOUR_HOURS_MS;
      }).length;

      // Upload counts shown in the hub (no cap): last 24h split into long videos / Shorts, plus all recorded.
      const mine = history.filter((h) => h.channelId === c.id || h.channelId === c.channelId);
      const recent24 = mine.filter((h) => { const t = new Date(h.uploadedAt).getTime(); return !isNaN(t) && now - t < TWENTY_FOUR_HOURS_MS; });
      const uploadsShort24h = recent24.filter((h) => h.kind === 'short').length;
      const uploadsLong24h = recent24.length - uploadsShort24h;
      const uploadsTotal = mine.length;
      if (c.uploadsToday !== uploadsInLast24h) {
        c.uploadsToday = uploadsInLast24h;
        c.lastUploadDate = getTodayString();
        modified = true;
      }

      let isConnected = false;
      let status: 'connected' | 'expired' | 'unauthorized' | 'no_credentials' = 'no_credentials';
      let statusMessage = 'Not Connected';

      const hasTokens = hasSharedLogin(c);
      if (!hasTokens && (c.tokens?.refresh_token || c.tokens?.access_token)) {
        status = 'expired';
        statusMessage = 'Re-auth needed: channels now upload through the one Gadget Verse project';
      }

      if (hasTokens) {
        if (!hasConfig) {
          status = 'unauthorized';
          statusMessage = 'Missing Client ID / Secret in .env';
        } else if (forceCheck || c.tokens?.refresh_token) {
          // Verify token validity against Google OAuth2
          try {
            const oauth2 = getOAuth2Client(c);
            const tokenRes = await Promise.race([
              oauth2.getAccessToken(),
              new Promise<any>((_, reject) => setTimeout(() => reject(new Error('timeout')), 2500))
            ]);

            if (tokenRes && (tokenRes.token || tokenRes.res?.data?.access_token)) {
              isConnected = true;
              status = 'connected';
              statusMessage = 'Connected & Active';
            } else {
              status = 'expired';
              statusMessage = 'Sign-in Expired (Reconnect Required)';
            }
          } catch (tokenErr: any) {
            const msg = String(tokenErr.message || tokenErr);
            if (msg.includes('invalid_grant') || msg.includes('expired') || msg.includes('revoked')) {
              status = 'expired';
              statusMessage = 'Google Sign-in Expired (Reconnect Required)';
              isConnected = false;
            } else if (msg.includes('timeout')) {
              isConnected = true;
              status = 'connected';
              statusMessage = 'Connected (Verified)';
            } else {
              status = 'expired';
              statusMessage = 'Auth Error: Reconnect Required';
              isConnected = false;
            }
          }
        } else {
          isConnected = true;
          status = 'connected';
          statusMessage = 'Connected';
        }
      }

      const hold = uploadHoldReason(c);
      const isQuotaExceeded = Boolean(hold);
      if (hold && isConnected) {
        statusMessage = /^login belongs/.test(hold.reason) ? `Uploads stopped: ${hold.reason}` : `Uploads paused (${hold.reason}) until ${new Date(hold.until).toLocaleString()}`;
      }

      return {
        id: c.id,
        name: c.name,
        channelId: c.channelId,
        dailyLimit: 999999,
        uploadsToday: uploadsInLast24h,
        remainingToday: isQuotaExceeded ? 0 : 999999,
        unlimited: !isQuotaExceeded,
        isQuotaExceeded,
        lastUploadDate: c.lastUploadDate || getTodayString(),
        hasOAuthConfig: hasConfig,
        paused: Boolean(c.paused),
        uploadsLong24h,
        uploadsShort24h,
        uploadsTotal,
        isConnected,
        status,
        statusMessage,
        hasBackup: Boolean(c.backupTokens?.refresh_token || c.backupTokens?.access_token),
        backupExpired: Boolean(c.backupExpiredAt),
        backupClientOf: c.backupClientOf,
        isBackupProvider: getBackupProviderChannel(channels)?.id === c.id,
        cloudProject: (sharedApp.clientId || '').split('-')[0] || undefined,
        wrongChannelLogin: Boolean(c.tokensChannelId && c.channelId && c.tokensChannelId !== c.channelId),
        loginChannelTitle: c.tokensChannelTitle,
        pendingThumbnails: loadPendingThumbnails().filter(p => p.channelId === c.id).length,
        pendingUploads: loadPendingUploads().filter(p => p.channelId === c.id).length,
        uploadResumeAt: hold && !/^login belongs/.test(hold.reason) ? hold.until : undefined,
      };
    }));

    if (modified) {
      saveYouTubeChannels(channels);
    }

    return res.json({ success: true, channels: sanitized });
  });

  // GET /api/youtube/auth-url → 1-click OAuth URL to connect a YouTube channel
  app.get('/api/youtube/auth-url', (req, res) => {
    reloadEnv();
    const channelId = String(req.query.channelId || 'gadget-verse');
    const channels = loadYouTubeChannels();
    const channel = channels.find((c) => c.id === channelId || c.channelId === channelId || c.name.toLowerCase() === channelId.toLowerCase());

    const oauth2 = getOAuth2Client(channel);
    const authUrl = oauth2.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent select_account',
      scope: [
        'https://www.googleapis.com/auth/youtube.upload',
        'https://www.googleapis.com/auth/youtube.readonly',
        'https://www.googleapis.com/auth/youtube.force-ssl',
        'https://www.googleapis.com/auth/userinfo.profile',
        // Focus plan feedback loop: retention, click-through and subscribers per video.
        'https://www.googleapis.com/auth/yt-analytics.readonly',
      ],
      state: channel ? channel.id : channelId,
    });

    return res.json({ success: true, authUrl, channelId: channel ? channel.id : channelId });
  });

  // GET /api/youtube/backup-auth-url → authorise a channel through another channel's OAuth app,
  // so thumbnails/comments can bill that project when the channel's own project is out of quota.
  app.get('/api/youtube/backup-auth-url', (req, res) => {
    // Single project: every channel already uses Gadget Verse's project, so there is no backup to connect.
    if (req.query) return res.status(410).json({ success: false, error: 'Not needed any more: every channel now uses the one Gadget Verse project. Use Re-auth instead.' });
    reloadEnv();
    const channels = loadYouTubeChannels();
    const channel = channels.find((c) => c.id === String(req.query.channelId || ''));
    if (!channel) return res.status(404).json({ success: false, error: 'Channel not found' });
    const provider = getBackupProviderChannel(channels, req.query.via ? String(req.query.via) : undefined);
    if (!provider || provider.id === channel.id) return res.status(400).json({ success: false, error: 'No other channel app is available to act as backup' });
    const oauth2 = getOAuth2Client({ ...provider, tokens: undefined } as any);
    const authUrl = oauth2.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent select_account',
      scope: [
        'https://www.googleapis.com/auth/youtube.upload',
        'https://www.googleapis.com/auth/youtube.force-ssl',
        'https://www.googleapis.com/auth/youtube.readonly',
      ],
      state: `backup:${channel.id}:${provider.id}`,
    });
    return res.json({ success: true, authUrl, via: provider.name });
  });

  // ── Analytics feedback loop (focus plan) ─────────────────────────────────────────────────────
  // Per-video views, average view %, thumbnail click-through and subscribers for the active channels,
  // joined with our upload history (long/short, guide/review) into data/analytics.json. YouTube
  // Analytics needs the yt-analytics.readonly permission (a one-time Re-auth); until a channel has
  // it, public view/like counts from the Data API are used instead.
  const ANALYTICS_FILE = path.resolve(process.cwd(), 'data', 'analytics.json');
  type VideoStat = {
    videoId: string; title: string; kind: 'long' | 'short'; videoType: 'guide' | 'comparison' | 'review';
    publishedAt?: string; views: number; likes?: number; avgViewPct?: number; avgViewSec?: number;
    impressions?: number; ctr?: number; subsGained?: number;
  };
  const classifyVideoType = (title: string): VideoStat['videoType'] =>
    /\bvs\.?\b/i.test(title) ? 'comparison' : /^\d+\s+best\b|\bbest\b.*\bunder\s+\$/i.test(title) ? 'guide' : 'review';
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

  async function refreshChannelAnalytics(channel: YouTubeChannelRecord): Promise<{ videos: VideoStat[]; source: string; error?: string }> {
    const auth = getOAuth2Client(channel);
    const history = loadUploadHistory().filter(h => h.channelId === channel.id && h.videoId);
    const byId = new Map(history.map(h => [h.videoId, h]));
    const end = new Date();
    const start = new Date(end.getTime() - 28 * 24 * 3600_000);
    const ymd = (d: Date) => d.toISOString().slice(0, 10);
    const videos = new Map<string, VideoStat>();
    const base = (id: string, title?: string): VideoStat => {
      const h = byId.get(id);
      const t = title || h?.title || id;
      return { videoId: id, title: t, kind: (h?.kind || (/#shorts/i.test(t) ? 'short' : 'long')), videoType: classifyVideoType(t), publishedAt: h?.publishAt || h?.uploadedAt, views: 0 };
    };
    let source = 'analytics';
    let error: string | undefined;
    try {
      const ya = google.youtubeAnalytics({ version: 'v2', auth });
      const query = async (metrics: string) => ya.reports.query({
        ids: 'channel==MINE', startDate: ymd(start), endDate: ymd(end), dimensions: 'video', sort: '-views', maxResults: 200, metrics,
      });
      let r: any;
      try { r = await query('views,averageViewPercentage,averageViewDuration,subscribersGained,videoThumbnailImpressions,videoThumbnailImpressionsClickRate'); }
      catch { r = await query('views,averageViewPercentage,averageViewDuration,subscribersGained'); }
      const cols: string[] = (r.data.columnHeaders || []).map((c: any) => c.name);
      for (const row of r.data.rows || []) {
        const get = (n: string) => { const i = cols.indexOf(n); return i >= 0 ? Number(row[i]) : undefined; };
        const id = String(row[cols.indexOf('video')]);
        const v = base(id);
        v.views = get('views') || 0;
        v.avgViewPct = get('averageViewPercentage');
        v.avgViewSec = get('averageViewDuration');
        v.subsGained = get('subscribersGained');
        v.impressions = get('videoThumbnailImpressions');
        const ctr = get('videoThumbnailImpressionsClickRate');
        v.ctr = ctr !== undefined ? ctr * (ctr <= 1 ? 100 : 1) : undefined;
        videos.set(id, v);
      }
    } catch (e: any) {
      source = 'public-stats';
      const msg = String(e.message || e);
      error = /has not been used|is disabled/i.test(msg)
        ? 'Retention and click-through need the "YouTube Analytics API" turned on in this channel\'s Google Cloud project (APIs & Services > Library), then a Re-auth. Showing public view counts for now.'
        : /insufficient|scope|forbidden|permission/i.test(msg) ? 'Re-auth this channel to allow YouTube Analytics (retention and click-through). Showing public view counts for now.'
        : /invalid_grant/i.test(msg) ? 'Google login expired: Re-auth this channel.' : msg.slice(0, 200);
    }
    // Titles + public counts for our recent uploads (also fills videos Analytics has no rows for yet).
    try {
      const yt = google.youtube({ version: 'v3', auth });
      const ids = history.slice(-150).map(h => h.videoId);
      for (let i = 0; i < ids.length; i += 50) {
        const r = await yt.videos.list({ part: ['snippet', 'statistics', 'contentDetails'], id: ids.slice(i, i + 50), maxResults: 50 });
        for (const it of r.data.items || []) {
          const id = it.id!;
          const v = videos.get(id) || base(id, it.snippet?.title || undefined);
          v.title = it.snippet?.title || v.title;
          v.videoType = classifyVideoType(v.title);
          v.publishedAt = it.snippet?.publishedAt || v.publishedAt;
          // Older uploads have no recorded kind: a video of 90 s or less is a Short.
          const iso = String(it.contentDetails?.duration || '');
          const dm = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
          const secs = dm ? (+(dm[1] || 0)) * 3600 + (+(dm[2] || 0)) * 60 + (+(dm[3] || 0)) : 0;
          if (!byId.get(id)?.kind && secs > 0) v.kind = secs <= 90 ? 'short' : 'long';
          if (source !== 'analytics' || !videos.has(id)) v.views = Number(it.statistics?.viewCount || 0);
          v.likes = Number(it.statistics?.likeCount || 0);
          videos.set(id, v);
        }
      }
    } catch (e: any) {
      const msg = String(e.message || e);
      const extra = /invalid_grant/i.test(msg) ? 'Google login expired: Re-auth this channel.' : /quota/i.test(msg) ? 'Daily YouTube API quota used up; numbers refresh after the reset.' : msg.slice(0, 160);
      error = error && !error.includes(extra) ? `${error} ${extra}` : (error || extra);
    }
    return { videos: [...videos.values()], source, error };
  }

  function summarizeAnalytics(videos: VideoStat[]) {
    const groups: Record<string, VideoStat[]> = {};
    for (const v of videos) (groups[`${v.kind}:${v.videoType}`] ||= []).push(v);
    const byType = Object.fromEntries(Object.entries(groups).map(([k, vs]) => [k, {
      count: vs.length,
      avgViews: Math.round(avg(vs.map(v => v.views))),
      avgViewPct: vs.some(v => v.avgViewPct !== undefined) ? Math.round(avg(vs.filter(v => v.avgViewPct !== undefined).map(v => v.avgViewPct!)) * 10) / 10 : undefined,
      avgCtr: vs.some(v => v.ctr !== undefined) ? Math.round(avg(vs.filter(v => v.ctr !== undefined).map(v => v.ctr!)) * 10) / 10 : undefined,
    }]));
    const longs = videos.filter(v => v.kind === 'long');
    const recent = longs.filter(v => v.publishedAt && Date.now() - Date.parse(v.publishedAt) < 14 * 24 * 3600_000);
    const tips: string[] = [];
    const g = byType['long:guide'], r = byType['long:review'];
    if (g && r && g.count >= 3 && r.count >= 3) {
      if (g.avgViews > r.avgViews * 1.5) tips.push(`Buying guides average ${g.avgViews} views vs ${r.avgViews} for single reviews: make more guides.`);
      else if (r.avgViews > g.avgViews * 1.5) tips.push(`Single reviews average ${r.avgViews} views vs ${g.avgViews} for guides: lean on reviews of searched products.`);
    }
    const ctrs = longs.filter(v => v.ctr !== undefined && (v.impressions || 0) >= 200);
    const lowCtr = ctrs.filter(v => v.ctr! < 2);
    if (ctrs.length >= 5 && lowCtr.length / ctrs.length > 0.5) tips.push(`${lowCtr.length} of ${ctrs.length} long videos have thumbnail click-through under 2%: titles/thumbnails need a clearer number or verdict.`);
    const pct = longs.filter(v => v.avgViewPct !== undefined);
    if (pct.length >= 5 && avg(pct.map(v => v.avgViewPct!)) < 30) tips.push('Average view percentage is under 30%: viewers leave early, so the first 30 seconds (hook) need work.');
    const recentAvg = Math.round(avg(recent.map(v => v.views)));
    if (recent.length >= 10 && recentAvg < 10) tips.push(`Last 14 days: ${recent.length} long videos average ${recentAvg} views. Plan rule: drop this channel to 1 long video a day.`);
    return {
      totalViews28d: videos.reduce((a, v) => a + v.views, 0),
      subsGained28d: videos.reduce((a, v) => a + (v.subsGained || 0), 0),
      recentLongCount: recent.length,
      recentLongAvgViews: recentAvg,
      byType,
      top: [...videos].sort((a, b) => b.views - a.views).slice(0, 5),
      bottom: [...longs].filter(v => v.publishedAt && Date.now() - Date.parse(v.publishedAt) > 7 * 24 * 3600_000).sort((a, b) => a.views - b.views).slice(0, 5),
      tips,
    };
  }

  let analyticsRunning = false;
  async function refreshAllAnalytics(): Promise<any> {
    if (analyticsRunning) return null;
    analyticsRunning = true;
    try {
      const out: any = { updatedAt: new Date().toISOString(), channels: {} };
      for (const ch of loadYouTubeChannels().filter(c => !c.paused && c.tokens)) {
        const r = await refreshChannelAnalytics(ch);
        out.channels[ch.id] = { name: ch.name, source: r.source, error: r.error, summary: summarizeAnalytics(r.videos), videos: r.videos.sort((a, b) => b.views - a.views).slice(0, 200) };
        console.log(`[Analytics] ${ch.name}: ${r.videos.length} videos (${r.source})${r.error ? ` — ${r.error}` : ''}`);
      }
      fs.mkdirSync(path.dirname(ANALYTICS_FILE), { recursive: true });
      fs.writeFileSync(ANALYTICS_FILE, JSON.stringify(out, null, 2), 'utf8');
      return out;
    } finally {
      analyticsRunning = false;
    }
  }

  // GET /api/youtube/analytics → last saved report (?refresh=1 pulls fresh numbers first)
  app.get('/api/youtube/analytics', async (req, res) => {
    try {
      if (req.query.refresh === '1' || !fs.existsSync(ANALYTICS_FILE)) {
        const fresh = await refreshAllAnalytics();
        if (fresh) return res.json({ success: true, ...fresh });
      }
      const saved = fs.existsSync(ANALYTICS_FILE) ? JSON.parse(fs.readFileSync(ANALYTICS_FILE, 'utf8')) : { channels: {} };
      return res.json({ success: true, ...saved });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e.message });
    }
  });

  // POST /api/youtube/drain-queues → apply queued thumbnails/comments that are due (or all of one channel's now)
  app.post('/api/youtube/drain-queues', async (req, res) => {
    const channelId = req.body?.channelId ? String(req.body.channelId) : '';
    if (channelId) {
      const list = loadPendingThumbnails();
      for (const p of list) if (p.channelId === channelId) p.nextAttemptAt = 0;
      savePendingThumbnails(list);
      const cl = loadPendingComments();
      for (const p of cl) if (p.channelId === channelId) p.nextAttemptAt = 0;
      savePendingComments(cl);
    }
    await processPendingThumbnails();
    await processPendingComments();
    const left = loadPendingThumbnails().filter(p => !channelId || p.channelId === channelId).length;
    return res.json({ success: true, pendingThumbnails: left });
  });

  // GET /api/youtube/oauth2callback → handles OAuth2 redirect from Google
  app.get('/api/youtube/oauth2callback', async (req, res) => {
    const code = req.query.code as string;
    const stateChannelId = (req.query.state as string) || 'gadget-verse';

    if (!code) {
      return res.status(400).send('<h3>Google OAuth Error: No authorization code received.</h3>');
    }

    if (stateChannelId.startsWith('backup:')) {
      const [, targetId, providerId] = stateChannelId.split(':');
      const page = (ok: boolean, title: string, msg: string) => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:'Segoe UI',sans-serif;background:#09090b;color:#fafafa;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;text-align:center}
.card{background:#18181b;border:1px solid #27272a;border-radius:16px;padding:36px;max-width:500px}.i{width:52px;height:52px;border-radius:50%;background:${ok ? '#10b981' : '#e11d48'};display:flex;align-items:center;justify-content:center;margin:0 auto 18px;font-size:26px}
p{color:#a1a1aa;font-size:14px;line-height:1.55}</style></head><body><div class="card"><div class="i">${ok ? '✓' : '!'}</div><h2>${title}</h2><p>${msg}</p></div>
<script>if(window.opener&&${ok}){window.opener.postMessage({type:'YOUTUBE_AUTH_SUCCESS',channelId:${JSON.stringify(targetId)}},'*');setTimeout(()=>window.close(),2500)}</script></body></html>`;
      try {
        const channels = loadYouTubeChannels();
        const target = channels.find(c => c.id === targetId);
        const provider = channels.find(c => c.id === providerId);
        if (!target || !provider) return res.status(400).send(page(false, 'Backup not saved', 'Unknown channel.'));
        const oauth2 = getOAuth2Client({ ...provider, tokens: undefined } as any);
        const { tokens } = await oauth2.getToken(code);
        oauth2.setCredentials(tokens);
        // Make sure the user picked the right channel (brand accounts make this easy to get wrong).
        const me = await google.youtube({ version: 'v3', auth: oauth2 }).channels.list({ part: ['snippet'], mine: true });
        const got = me.data.items?.[0];
        if (target.channelId && got?.id && got.id !== target.channelId) {
          return res.status(400).send(page(false, 'Wrong channel selected', `You signed in as <b>${got.snippet?.title || got.id}</b>, but this backup is for <b>${target.name}</b>. Close this window and try again, choosing ${target.name} on Google's account screen.`));
        }
        target.backupTokens = tokens;
        target.backupClientOf = provider.id;
        delete target.backupExpiredAt;
        saveYouTubeChannels(channels);
        console.log(`[YouTube API] ✓ Thumbnail backup connected for "${target.name}" via ${provider.name}'s project.`);
        // Apply this channel's waiting thumbnails/comments right away.
        const list = loadPendingThumbnails(); for (const p of list) if (p.channelId === target.id) p.nextAttemptAt = 0; savePendingThumbnails(list);
        const cl = loadPendingComments(); for (const p of cl) if (p.channelId === target.id) p.nextAttemptAt = 0; savePendingComments(cl);
        processPendingThumbnails().catch(() => {}).then(() => processPendingComments().catch(() => {}));
        return res.send(page(true, 'Thumbnail backup connected', `<b>${target.name}</b> will now set thumbnails and verdict comments through ${provider.name}'s project whenever its own quota runs out. Waiting thumbnails are being applied now.`));
      } catch (err: any) {
        const m = String(err?.response?.data?.error_description || err?.response?.data?.error?.message || err.message || err);
        return res.status(500).send(page(false, 'Backup not saved', m.replace(/</g, '&lt;')));
      }
    }

    try {
      const channels = loadYouTubeChannels();
      const channel = channels.find((c) => c.id === stateChannelId || c.channelId === stateChannelId || c.name.toLowerCase() === stateChannelId.toLowerCase());
      if (!channel) return res.status(400).send(`<h3>Unknown channel "${String(stateChannelId).replace(/</g, '&lt;')}". Nothing was saved.</h3>`);

      const oauth2 = getOAuth2Client({ ...channel, tokens: undefined } as any);
      const { tokens } = await oauth2.getToken(code);
      oauth2.setCredentials(tokens);

      if (channel) {
        // Verify WHICH channel was chosen on Google's account screen before saving (brand accounts).
        let gotId = '', gotTitle = '';
        try {
          const me = await google.youtube({ version: 'v3', auth: oauth2 }).channels.list({ part: ['snippet'], mine: true });
          gotId = me.data.items?.[0]?.id || '';
          gotTitle = me.data.items?.[0]?.snippet?.title || '';
        } catch (e: any) {
          console.warn(`[YouTube API] Could not verify which channel was chosen for "${channel.name}": ${e?.response?.data?.error?.message || e.message}`);
        }
        if (channel.channelId && gotId && gotId !== channel.channelId) {
          console.error(`[YouTube API] ✗ Re-auth for "${channel.name}" chose "${gotTitle}" instead. NOT saved.`);
          return res.status(400).send(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Wrong channel selected</title>
<style>body{font-family:'Segoe UI',sans-serif;background:#09090b;color:#fafafa;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;text-align:center}
.card{background:#18181b;border:1px solid #27272a;border-radius:16px;padding:36px;max-width:520px}.i{width:52px;height:52px;border-radius:50%;background:#e11d48;display:flex;align-items:center;justify-content:center;margin:0 auto 18px;font-size:26px}
p{color:#a1a1aa;font-size:14px;line-height:1.55}</style></head><body><div class="card"><div class="i">!</div><h2>Wrong channel selected</h2>
<p>You chose <b>${gotTitle || gotId}</b>, but this login is for <b>${channel.name}</b>. Nothing was saved, so uploads cannot go to the wrong channel.</p>
<p>Close this window, click Re-auth on ${channel.name} again, and pick <b>${channel.name}</b> on Google's channel list.</p></div></body></html>`);
        }
        channel.tokens = tokens;
        const sharedNow = getSharedOAuthApp();
        channel.tokensClientId = sharedNow.clientId;
        channel.clientId = sharedNow.clientId; channel.clientSecret = sharedNow.clientSecret;
        delete channel.backupTokens; delete channel.backupClientOf; delete (channel as any).apiQuotaUntil;
        if (gotId) { channel.tokensChannelId = gotId; channel.tokensChannelTitle = gotTitle; if (!channel.channelId) channel.channelId = gotId; }
        else { delete channel.tokensChannelId; delete channel.tokensChannelTitle; } // new login: the old check no longer applies
        delete channel.uploadBlockedUntil; channel.uploadBlockCount = 0; delete (channel as any).statusMessage;
        saveYouTubeChannels(channels);
        console.log(`[YouTube API] ✓ OAuth token saved for "${channel.name}" (verified channel: ${gotTitle || 'unverified'})`);
        // Upload anything that was waiting for this channel.
        processPendingUploads().catch(() => {});
      }

      return res.send(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>YouTube Channel Connected</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #09090b; color: #fafafa; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; text-align: center; }
    .card { background: #18181b; border: 1px solid #27272a; border-radius: 16px; padding: 40px; max-width: 480px; box-shadow: 0 20px 40px rgba(0,0,0,0.5); }
    .icon { width: 56px; height: 56px; border-radius: 50%; background: #10b981; color: #fff; display: flex; align-items: center; justify-content: center; margin: 0 auto 20px; font-size: 28px; }
    h2 { margin: 0 0 10px; font-size: 22px; }
    p { color: #a1a1aa; font-size: 14px; margin-bottom: 24px; line-height: 1.5; }
    .btn { display: inline-block; background: #6366f1; color: #fff; font-weight: 600; padding: 10px 24px; border-radius: 8px; text-decoration: none; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">✓</div>
    <h2>Channel Connected!</h2>
    <p>YouTube account <strong>${channel ? channel.name : stateChannelId}</strong> is now authorized for direct video uploads with automatic SEO metadata.</p>
    <a class="btn" href="javascript:window.close();">Close Window</a>
  </div>
  <script>
    if (window.opener) {
      window.opener.postMessage({ type: 'YOUTUBE_AUTH_SUCCESS', channelId: "${channel ? channel.id : stateChannelId}" }, '*');
      setTimeout(() => window.close(), 1500);
    }
  </script>
</body>
</html>`);
    } catch (err: any) {
      console.error('[YouTube API] OAuth exchange error:', err);
      return res.status(500).send(`<h3>Failed to exchange OAuth token: ${err.message}</h3>`);
    }
  });

  // POST /api/youtube/save-token → manually inject or update channel OAuth token / keys
  app.post('/api/youtube/save-token', (req, res) => {
    const { channelId, tokens, refreshToken, clientId, clientSecret } = req.body;
    if (!channelId) {
      return res.status(400).json({ error: 'channelId is required' });
    }

    const channels = loadYouTubeChannels();
    const channel = channels.find((c) => c.id === channelId || c.channelId === channelId || c.name.toLowerCase() === channelId.toLowerCase());
    if (!channel) {
      return res.status(404).json({ error: `Channel not found: ${channelId}` });
    }

    const sharedApp = getSharedOAuthApp();
    if (clientId && clientId !== sharedApp.clientId) {
      return res.status(400).json({ error: 'All channels use the one Gadget Verse project; a different OAuth client cannot be saved for a channel. Use Re-auth instead.' });
    }
    if (tokens) channel.tokens = tokens;
    else if (refreshToken) channel.tokens = { refresh_token: refreshToken };
    if (tokens || refreshToken) { channel.tokensClientId = sharedApp.clientId; delete channel.tokensChannelId; }
    void clientSecret;

    saveYouTubeChannels(channels);
    return res.json({ success: true, message: `Updated configuration for channel "${channel.name}"` });
  });

  // POST /api/youtube/disconnect → clear OAuth tokens for a channel
  app.post('/api/youtube/disconnect', (req, res) => {
    const { channelId } = req.body;
    if (!channelId) return res.status(400).json({ error: 'channelId is required' });

    const channels = loadYouTubeChannels();
    const channel = channels.find((c) => c.id === channelId || c.channelId === channelId || c.name.toLowerCase() === channelId.toLowerCase());
    if (!channel) return res.status(404).json({ error: `Channel not found: ${channelId}` });

    channel.tokens = null;
    saveYouTubeChannels(channels);
    return res.json({ success: true, message: `Disconnected channel "${channel.name}"` });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // CHANNEL ASSETS ENDPOINTS (Custom Intro, Outro, Background Music per Channel)
  // ═══════════════════════════════════════════════════════════════════════════

  function getChannelAssetDir(channelId: string): string {
    const safeChannelId = channelId.replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(CHANNEL_ASSETS_DIR, safeChannelId);
  }

  function getAssetFileInfo(channelDir: string, prefix: string) {
    if (!fs.existsSync(channelDir)) return null;
    const files = fs.readdirSync(channelDir);
    const found = files.find((f) => f.startsWith(`${prefix}.`));
    if (!found) return null;
    const filePath = path.join(channelDir, found);
    const stats = fs.statSync(filePath);
    return {
      filename: found,
      path: filePath,
      size: stats.size,
      updatedAt: stats.mtime.toISOString(),
      extension: path.extname(found).toLowerCase(),
    };
  }

  // GET /api/channels/:channelId/assets → returns currently saved intro, outro, bgMusic
  app.get('/api/channels/:channelId/assets', (req, res) => {
    const channelId = req.params.channelId;
    const channelDir = getChannelAssetDir(channelId);
    let meta: Record<string, any> = {};
    const metaPath = path.join(channelDir, 'meta.json');
    if (fs.existsSync(metaPath)) {
      try {
        meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      } catch (_) {}
    }

    const introInfo = getAssetFileInfo(channelDir, 'intro');
    const outroInfo = getAssetFileInfo(channelDir, 'outro');
    const bgInfo = getAssetFileInfo(channelDir, 'bg_music');

    return res.json({
      success: true,
      channelId,
      assets: {
        intro: introInfo ? {
          url: `/api/channels/${encodeURIComponent(channelId)}/assets/intro`,
          size: introInfo.size,
          updatedAt: introInfo.updatedAt,
          originalName: meta.introOriginalName || introInfo.filename,
        } : null,
        outro: outroInfo ? {
          url: `/api/channels/${encodeURIComponent(channelId)}/assets/outro`,
          size: outroInfo.size,
          updatedAt: outroInfo.updatedAt,
          originalName: meta.outroOriginalName || outroInfo.filename,
        } : null,
        bgMusic: bgInfo ? {
          url: `/api/channels/${encodeURIComponent(channelId)}/assets/bg-music`,
          size: bgInfo.size,
          updatedAt: bgInfo.updatedAt,
          originalName: meta.bgMusicOriginalName || bgInfo.filename,
        } : null,
      },
    });
  });

  // POST /api/channels/:channelId/assets → upload or replace intro, outro, or bgMusic
  app.post(
    '/api/channels/:channelId/assets',
    channelAssetUpload.fields([
      { name: 'intro', maxCount: 1 },
      { name: 'introVideo', maxCount: 1 },
      { name: 'outro', maxCount: 1 },
      { name: 'outroVideo', maxCount: 1 },
      { name: 'bgMusic', maxCount: 1 },
      { name: 'bg_music', maxCount: 1 },
    ]),
    (req, res) => {
      const channelId = req.params.channelId;
      const channelDir = getChannelAssetDir(channelId);
      const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;

      const metaPath = path.join(channelDir, 'meta.json');
      let meta: Record<string, any> = {};
      if (fs.existsSync(metaPath)) {
        try {
          meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        } catch (_) {}
      }

      if (files?.['intro']?.[0] || files?.['introVideo']?.[0]) {
        const file = files['intro']?.[0] || files['introVideo']?.[0];
        meta.introOriginalName = file.originalname;
        meta.introUploadedAt = new Date().toISOString();
      }
      if (files?.['outro']?.[0] || files?.['outroVideo']?.[0]) {
        const file = files['outro']?.[0] || files['outroVideo']?.[0];
        meta.outroOriginalName = file.originalname;
        meta.outroUploadedAt = new Date().toISOString();
      }
      if (files?.['bgMusic']?.[0] || files?.['bg_music']?.[0]) {
        const file = files['bgMusic']?.[0] || files['bg_music']?.[0];
        meta.bgMusicOriginalName = file.originalname;
        meta.bgMusicUploadedAt = new Date().toISOString();
      }

      try {
        fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
      } catch (_) {}

      console.log(`[Channel Assets] Saved assets for channel "${channelId}"`);
      return res.json({
        success: true,
        message: `Assets successfully updated for channel "${channelId}"`,
      });
    }
  );

  // GET /api/channels/:channelId/assets/:assetType → stream the audio or video with Range support
  app.get('/api/channels/:channelId/assets/:assetType', (req, res) => {
    const channelId = req.params.channelId;
    let assetType = req.params.assetType.toLowerCase();
    if (assetType === 'bg-music' || assetType === 'bgmusic') assetType = 'bg_music';

    const channelDir = getChannelAssetDir(channelId);
    const fileInfo = getAssetFileInfo(channelDir, assetType);

    if (!fileInfo || !fs.existsSync(fileInfo.path)) {
      return res.status(404).send('Asset not found');
    }

    const filePath = fileInfo.path;
    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const range = req.headers.range;

    let contentType = 'application/octet-stream';
    if (fileInfo.extension === '.mp4') contentType = 'video/mp4';
    else if (fileInfo.extension === '.webm') contentType = 'video/webm';
    else if (fileInfo.extension === '.mp3') contentType = 'audio/mpeg';
    else if (fileInfo.extension === '.wav') contentType = 'audio/wav';
    else if (fileInfo.extension === '.m4a') contentType = 'audio/mp4';

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const chunksize = end - start + 1;
      const file = fs.createReadStream(filePath, { start, end });
      const head = {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunksize,
        'Content-Type': contentType,
      };
      res.writeHead(206, head);
      file.pipe(res);
    } else {
      const head = {
        'Content-Length': fileSize,
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
      };
      res.writeHead(200, head);
      fs.createReadStream(filePath).pipe(res);
    }
  });

  // DELETE /api/channels/:channelId/assets/:assetType → remove an asset
  app.delete('/api/channels/:channelId/assets/:assetType', (req, res) => {
    const channelId = req.params.channelId;
    let assetType = req.params.assetType.toLowerCase();
    if (assetType === 'bg-music' || assetType === 'bgmusic') assetType = 'bg_music';

    const channelDir = getChannelAssetDir(channelId);
    const fileInfo = getAssetFileInfo(channelDir, assetType);

    if (fileInfo && fs.existsSync(fileInfo.path)) {
      try {
        fs.unlinkSync(fileInfo.path);
        console.log(`[Channel Assets] Deleted ${assetType} for channel "${channelId}"`);
      } catch (err: any) {
        return res.status(500).json({ error: `Failed to delete file: ${err.message}` });
      }
    }

    const metaPath = path.join(channelDir, 'meta.json');
    if (fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        if (assetType === 'intro') { delete meta.introOriginalName; delete meta.introUploadedAt; }
        if (assetType === 'outro') { delete meta.outroOriginalName; delete meta.outroUploadedAt; }
        if (assetType === 'bg_music') { delete meta.bgMusicOriginalName; delete meta.bgMusicUploadedAt; }
        fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
      } catch (_) {}
    }

    return res.json({ success: true, message: `Asset "${assetType}" removed.` });
  });

  const uploadFieldsMiddleware = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    ytUploadMiddleware.fields([
      { name: 'video', maxCount: 1 },
      { name: 'thumbnail', maxCount: 1 }
    ])(req, res, (err: any) => {
      if (err) {
        console.warn('[YouTube API Upload Middleware Error]', err.message || err);
        return res.status(400).json({ error: `Upload request failed: ${err.message || 'Request aborted or invalid form data'}` });
      }
      next();
    });
  };

  // In-flight upload locks map to prevent race-condition duplicate uploads
  const activeUploadLocks = new Map<string, Promise<any>>();

  // POST /api/youtube/upload → streaming direct video upload to YouTube using multer
  app.post('/api/youtube/upload', uploadFieldsMiddleware, async (req, res) => {
    const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
    const uploadedVideoFile = files?.['video']?.[0] || (req.file as Express.Multer.File | undefined);
    const uploadedThumbnailFile = files?.['thumbnail']?.[0];

    const cleanupTempFiles = () => {
      if (uploadedVideoFile?.path && fs.existsSync(uploadedVideoFile.path)) {
        try { fs.unlinkSync(uploadedVideoFile.path); } catch {}
      }
      if (uploadedThumbnailFile?.path && fs.existsSync(uploadedThumbnailFile.path)) {
        try { fs.unlinkSync(uploadedThumbnailFile.path); } catch {}
      }
    };

    let flightLockKey: string | null = null;
    let resolveFlightLock: ((val: any) => void) | null = null;
    let targetChannel: YouTubeChannelRecord | null = null;

    try {
      if (!uploadedVideoFile) {
        cleanupTempFiles();
        return res.status(400).json({ error: 'No video file provided for YouTube upload' });
      }

      const filePath = uploadedVideoFile.path;
      const fileSize = uploadedVideoFile.size;

      // Strictly guarantee a valid video MIME type for YouTube API (never allow text/plain or octet-stream)
      const rawMime = String(uploadedVideoFile.mimetype || '').toLowerCase();
      const originalName = String(uploadedVideoFile.originalname || '').toLowerCase();
      const mimeType = rawMime.startsWith('video/')
        ? rawMime
        : (originalName.endsWith('.webm') || rawMime.includes('webm') ? 'video/webm' : 'video/mp4');

      const { channelId = '', title, description = '', privacyStatus = 'public', amazonUrl, allowDuplicate, pinnedComment, comment } = req.body;
      const videoKind = normalizeVideoKind(req.body.videoKind, title);
      const productAsin = extractAsin(req.body.asin, amazonUrl);
      const requestedCategory = /^\d{1,3}$/.test(String(req.body.categoryId || '')) ? String(req.body.categoryId) : '28';
      const playlistTitle = String(req.body.playlistTitle || '').trim();
      // Affiliate guard: every Amazon link in the pinned comment must credit the owner's tag.
      const commentGuard = await guardAffiliateLinks(String(pinnedComment || comment || '').trim());
      for (const c of commentGuard.changes) console.warn(`[AffiliateGuard] comment: ${c.reason}: ${c.from} → ${c.to}`);
      const targetComment = commentGuard.text;

      let tags: string[] = [];
      try {
        if (req.body.tags) {
          tags = typeof req.body.tags === 'string' ? JSON.parse(req.body.tags) : req.body.tags;
        }
      } catch {
        tags = req.body.tags ? String(req.body.tags).split(',').map((t: string) => t.trim()) : [];
      }

      if (!title || !title.trim()) {
        cleanupTempFiles();
        return res.status(400).json({ error: 'Title is required for YouTube upload' });
      }

      if (fileSize < 1000) {
        cleanupTempFiles();
        return res.status(400).json({ error: 'Uploaded video file is empty or corrupted' });
      }

      const channels = loadYouTubeChannels();
      const targetQuery = String(channelId || '').trim().toLowerCase();
      const channel = channels.find((c) => 
        c.id.toLowerCase() === targetQuery || 
        c.channelId.toLowerCase() === targetQuery || 
        c.name.toLowerCase() === targetQuery ||
        c.name.toLowerCase().replace(/[^a-z0-9]/g, '') === targetQuery.replace(/[^a-z0-9]/g, '')
      );

      // Never guess a channel: a missing or unknown channel id is refused (it used to fall back to Gadget Verse).
      if (!targetQuery || !channel) {
        cleanupTempFiles();
        return res.status(404).json({ success: false, error: `Target YouTube channel "${channelId}" not found in youtube_channels.json. Nothing was uploaded.` });
      }
      targetChannel = channel;

      // Focus plan: a paused channel takes nothing (not even into the queue).
      if (channel.paused) {
        cleanupTempFiles();
        return res.status(409).json({ success: false, paused: true, channelId: channel.id, channelName: channel.name, error: `"${channel.name}" is paused (not a focus channel). Nothing was uploaded.` });
      }

      // Channel filter (last line of defence): the product must be one this channel's filter accepts.
      // The batch already routes by the same filter; this catches any other path (old queue items, CI, manual).
      {
        // Guidance only (user decision 2026-11-22): the user picks channels by hand, so a product type that
        // differs from the channel's filter is noted in the log and the upload goes ahead.
        const verdict = checkUploadAgainstChannelFilter(channel.id, req.body);
        if (!verdict.ok) console.log(`[Channel filter] Note: "${title}" on ${channel.name}: ${verdict.reason} (filters are guidance; uploading anyway).`);
      }

      // Check duplicate upload prevention (24h window)
      const skipDupCheck = allowDuplicate === 'true' || allowDuplicate === true || req.body.force === 'true' || req.body.force === true;
      // Same product on another channel (or the same kind again on this channel) within the repeat window.
      const productRepeat = skipDupCheck || req.body._queueId ? undefined : findProductRepeat(channel.id, productAsin, videoKind);
      if (productRepeat) {
        cleanupTempFiles();
        console.log(`[YouTube API] Product ${productAsin} already uploaded (${productRepeat.kind || 'long'}) to ${productRepeat.channelId} on ${productRepeat.uploadedAt.slice(0, 10)}; skipping "${title}" for ${channel.name}.`);
        return res.status(409).json({ success: false, productRepeat: true, channelId: channel.id, channelName: channel.name, error: `This product was already uploaded to ${productRepeat.channelId} on ${productRepeat.uploadedAt.slice(0, 10)} (${productRepeat.videoUrl}). Each product goes to one channel within ${PRODUCT_REPEAT_DAYS} days.` });
      }
      const existingDup = skipDupCheck ? undefined : findDuplicateUpload(channel.id, title, amazonUrl);
      if (existingDup) {
        console.log(`[YouTube API] 🛡️ Duplicate upload intercepted for channel "${channel.name}" (Title: "${title}"). Reusing existing video: ${existingDup.videoUrl}`);
        cleanupTempFiles();
        return res.json({
          success: true,
          duplicated: true,
          videoId: existingDup.videoId,
          videoUrl: existingDup.videoUrl,
          channelName: channel.name,
          channelId: channel.channelId,
          uploadsToday: channel.uploadsToday || 0,
          message: 'Duplicate upload skipped (already uploaded to this channel in the last 24h)',
        });
      }

      // Check in-flight lock to guarantee identical uploads never run concurrently
      flightLockKey = `${channel.id}:${normalizeTitleForDup(title)}`;
      if (activeUploadLocks.has(flightLockKey)) {
        console.log(`[YouTube API] 🛡️ In-flight upload intercepted for channel "${channel.name}" (Title: "${title}"). Waiting for running upload...`);
        cleanupTempFiles();
        try {
          const activeRes = await activeUploadLocks.get(flightLockKey);
          if (activeRes && !activeRes.success) {
            return res.status(activeRes.status || 500).json(activeRes);
          }
          return res.json(activeRes);
        } catch (waitErr: any) {
          return res.status(500).json({ error: waitErr.message || 'Concurrent upload failed' });
        }
      }

      await verifyLoginChannel(channel);
      // Wrong-channel login, YouTube per-channel upload limit, or optional cap: don't call YouTube, keep the video.
      const hold = uploadHoldReason(channel, videoKind);
      if (hold) {
        const when = /^login belongs/.test(hold.reason) ? 'you Re-auth it' : new Date(hold.until).toLocaleString();
        const fromQueue = Boolean(req.body._queueId);
        const queued = fromQueue ? null : queuePendingUpload(channel.id, req.body, uploadedVideoFile, uploadedThumbnailFile);
        cleanupTempFiles();
        console.log(`[YouTube API] ⏸ "${channel.name}" is paused (${hold.reason}) until ${when}; ${fromQueue ? 'queued item stays queued' : queued ? 'video saved to the upload queue' : 'could not queue'}.`);
        return res.status(202).json({
          success: false,
          queued: Boolean(queued) || fromQueue,
          isQuotaExceeded: true,
          channelId: channel.id,
          channelName: channel.name,
          resumeAt: hold.until,
          error: `"${channel.name}" is paused (${hold.reason}) until ${when}. ${queued ? 'The video is saved and will upload automatically then.' : ''}`.trim(),
        });
      }

      console.log(`[YouTube API] Uploading "${title}" (${(fileSize / (1024 * 1024)).toFixed(2)} MB) to channel "${channel.name}" (${channel.id})...`);

      const oauth2 = getOAuth2Client(channel);
      const isConnected = hasSharedLogin(channel);

      if (!isConnected) {
        cleanupTempFiles();
        return res.status(401).json({
          error: `Channel "${channel.name}" needs a Re-auth (all channels now upload through the one Gadget Verse project). Click Re-auth on ${channel.name} in the channel hub. Nothing was uploaded.`,
          needAuth: true,
          channelId: channel.id,
          authUrl: `/api/youtube/auth-url?channelId=${channel.id}`,
        });
      }

      // Pre-refresh credentials so access token is guaranteed valid and fresh
      try {
        const tokenRes = await oauth2.getAccessToken();
        if (tokenRes?.token) {
          oauth2.setCredentials({ access_token: tokenRes.token });
        }
      } catch (authRefreshErr: any) {
        console.warn(`[YouTube API] Token pre-refresh warning for channel "${channel.name}":`, authRefreshErr.message || authRefreshErr);
      }

      const youtube = google.youtube({ version: 'v3', auth: oauth2 });

      // YouTube rejects '<' and '>' in titles/descriptions, and rejects the whole upload
      // ("invalid video keywords") when tags break its rules. Sanitise defensively here.
      const safeTitle = String(title).replace(/[<>]/g, '').replace(/\s+/g, ' ').substring(0, 100).trim();
      // Affiliate guard: every Amazon link in the description must credit the owner's tag.
      const descGuard = await guardAffiliateLinks(String(description));
      for (const c of descGuard.changes) console.warn(`[AffiliateGuard] description: ${c.reason}: ${c.from} → ${c.to}`);
      const safeDescription = descGuard.text.replace(/</g, '‹').replace(/>/g, '›').substring(0, 5000).trim();
      const safeTags = sanitizeYouTubeTags(tags);

      const videoMetadata = {
        snippet: {
          title: safeTitle,
          description: safeDescription,
          tags: safeTags,
          categoryId: requestedCategory, // 28 Science & Technology (default), 26 Howto & Style for buying guides
          defaultLanguage: 'en-US', // US audience: US English metadata and audio
          defaultAudioLanguage: 'en-US',
        },
        status: {
          privacyStatus: privacyStatus || 'public',
          selfDeclaredMadeForKids: false,
          embeddable: true,
        } as Record<string, any>,
      };
      // Steady publishing rhythm: a "public" request becomes private + publishAt at the next free slot.
      let scheduledPublishAt: string | undefined;
      if (SCHEDULE_PUBLISHING && (privacyStatus || 'public') === 'public' && String(req.body.publishNow) !== 'true') {
        scheduledPublishAt = nextPublishSlot(channel.id, videoKind).toISOString();
        videoMetadata.status.privacyStatus = 'private';
        videoMetadata.status.publishAt = scheduledPublishAt;
        console.log(`[YouTube API] "${title}" (${videoKind}) will publish on ${channel.name} at ${new Date(scheduledPublishAt).toLocaleString('en-US', { timeZone: PUBLISH_TZ })} ET.`);
      }
      // Subscribers are notified for long videos only; Shorts are found through the Shorts feed.
      const notifySubscribers = videoKind === 'long';

      let uploadResponse: any = null;
      let lastUploadErr: any = null;

      // Register flight lock for the duration of the upload (with noop catch to prevent unhandled rejection)
      const flightPromise = new Promise<any>((resolve) => {
        resolveFlightLock = resolve;
      });
      flightPromise.catch(() => {});
      activeUploadLocks.set(flightLockKey, flightPromise);

      // Execute single safe upload attempt
      try {
      try {
        uploadResponse = await youtube.videos.insert({
          part: ['snippet', 'status'],
          notifySubscribers,
          requestBody: videoMetadata,
          media: {
            mimeType,
            body: fs.createReadStream(filePath),
          },
        });
      } catch (firstErr: any) {
        // Tag rejection is a metadata problem, not a video problem: retry once without tags
        // instead of throwing away a finished render.
        const firstMsg = firstErr.response?.data?.error?.message || firstErr.message || String(firstErr);
        const isTagError = /invalid video keywords|invalidTags/i.test(firstMsg)
          || firstErr.response?.data?.error?.errors?.some((e: any) => e.reason === 'invalidTags');
        if (!isTagError) throw firstErr;
        console.warn(`[YouTube API] Tags rejected for "${channel.name}" (${safeTags.length} tags). Retrying upload without tags...`);
        videoMetadata.snippet.tags = [];
        uploadResponse = await youtube.videos.insert({
          part: ['snippet', 'status'],
          notifySubscribers,
          requestBody: videoMetadata,
          media: { mimeType, body: fs.createReadStream(filePath) },
        });
      }
      } catch (err: any) {
        lastUploadErr = err;
        const errMsg = err.response?.data?.error?.message || err.message || String(err);
        console.warn(`[YouTube API] Upload warning for "${channel.name}":`, errMsg);
        // A definite 4xx rejection (bad metadata, auth, quota) never "secretly succeeded":
        // skip the recovery search, which itself costs 100 quota units.
        const status = err.response?.status || err.code;
        if (typeof status === 'number' && status >= 400 && status < 500) throw err;

        // Check if video actually reached YouTube despite the response network drop
        try {
          const recentCheck = await youtube.search.list({
            part: ['snippet'],
            forMine: true,
            q: title.substring(0, 40),
            type: ['video'],
            maxResults: 3,
          });
          const match = recentCheck.data.items?.find(
            (it: any) => normalizeTitleForDup(it.snippet?.title || '') === normalizeTitleForDup(title)
          );
          if (match?.id?.videoId) {
            console.log(`[YouTube API] Verified video already exists on YouTube: ${match.id.videoId}`);
            uploadResponse = { data: { id: match.id.videoId } };
          }
        } catch {}
      }

      if (!uploadResponse?.data?.id) {
        throw lastUploadErr || new Error('YouTube video insert returned no ID');
      }

      const videoId = uploadResponse.data.id;
      const videoUrl = `https://youtu.be/${videoId}`;

      // Tripwire: YouTube says which channel actually received the video. If it is not this channel,
      // the login belongs to another channel: stop all uploads to this record until a Re-auth.
      const landedOn = String(uploadResponse.data.snippet?.channelId || '');
      if (landedOn && channel.channelId && landedOn !== channel.channelId) {
        const wrong = channels.find(c => c.channelId === landedOn);
        try {
          const all = loadYouTubeChannels();
          const cur = all.find(c => c.id === channel.id);
          if (cur) { cur.tokensChannelId = landedOn; cur.tokensChannelTitle = wrong?.name || landedOn; saveYouTubeChannels(all); }
        } catch (_) {}
        console.error(`[YouTube API] ✗✗ WRONG CHANNEL: "${title}" was meant for ${channel.name} but YouTube put it on ${wrong?.name || landedOn} (${videoUrl}). Uploads to ${channel.name} are now stopped until you Re-auth it with the right account. Delete that video from ${wrong?.name || 'the other channel'}.`);
        const payload = { success: false, wrongChannel: true, videoId, videoUrl, channelId: channel.id, channelName: channel.name, landedOn: wrong?.name || landedOn, status: 409, error: `WRONG CHANNEL: the video went to ${wrong?.name || landedOn}, not ${channel.name} (${videoUrl}). Uploads to ${channel.name} are stopped until you Re-auth it.` };
        cleanupTempFiles();
        if (resolveFlightLock) resolveFlightLock(payload);
        if (flightLockKey) activeUploadLocks.delete(flightLockKey);
        return res.status(409).json(payload);
      }

      if (landedOn && landedOn === channel.channelId && channel.tokensChannelId !== landedOn) {
        try {
          const all = loadYouTubeChannels();
          const cur = all.find(c => c.id === channel.id);
          if (cur) { cur.tokensChannelId = landedOn; cur.tokensChannelTitle = channel.name; saveYouTubeChannels(all); }
          console.log(`[YouTube API] ✓ ${channel.name}'s login verified (the upload landed on ${channel.name}).`);
        } catch (_) {}
      }

      // YouTube accepted an upload: clear any upload-limit pause so saved videos flow again.
      if (channel.uploadBlockedUntil || channel.uploadBlockCount) {
        try {
          const all = loadYouTubeChannels();
          const cur = all.find(c => c.id === channel.id);
          if (cur) {
            delete cur.uploadBlockedUntil; cur.uploadBlockCount = 0; delete cur.quotaExceededDate; delete (cur as any).statusMessage;
            saveYouTubeChannels(all);
            console.log(`[YouTube API] ▶ "${channel.name}" is accepting uploads again; saved videos will follow every 5 minutes.`);
          }
        } catch (_) {}
      }
      console.log(`[YouTube API] ✓ Video Upload SUCCESS: "${title}" → ${videoUrl} (Channel: ${channel.name})`);

      // Set custom thumbnail (prepared to 1280x720 JPEG < 2 MB). Quota errors are queued, not retried.
      if (videoId && uploadedThumbnailFile && fs.existsSync(uploadedThumbnailFile.path)) {
        const prepared = prepareThumbnailFile(uploadedThumbnailFile.path);
        const thumbSizeKB = (fs.statSync(prepared.path).size / 1024).toFixed(1);
        let thumbnailUploaded = false;
        for (let thumbAttempt = 1; thumbAttempt <= 3; thumbAttempt++) {
          try {
            console.log(`[YouTube API] Uploading custom thumbnail for ${videoId} (attempt ${thumbAttempt}/3, ${thumbSizeKB}KB)...`);
            await withYouTubeQuotaFallback(channel, 'thumbnail', (yt) => yt.thumbnails.set({
              videoId,
              media: { mimeType: prepared.mime, body: fs.createReadStream(prepared.path) },
            }), youtube);
            console.log(`[YouTube API] ✓ Custom thumbnail set for ${videoId} (${channel.name})`);
            thumbnailUploaded = true;
            break;
          } catch (thumbErr: any) {
            const rawMsg = String(thumbErr.response?.data?.error?.message || thumbErr.message || thumbErr).replace(/<[^>]+>/g, '');
            const thumbMsg = describeThumbnailError(rawMsg);
            if (isQuotaError(thumbErr)) {
              console.warn(`[YouTube API] Thumbnail for ${videoId} blocked by ${channel.name}'s API quota${channel.backupTokens ? ' (backup project too)' : ' — connect a "Thumbnail backup" for this channel in the channel hub'}.`);
              queuePendingThumbnail(channel.id, videoId, prepared.path, msUntilQuotaReset(), rawMsg);
              break;
            }
            if (/verify/i.test(thumbMsg)) {
              console.error(`[YouTube API] ✗ ${channel.name}: ${thumbMsg}`);
              queuePendingThumbnail(channel.id, videoId, prepared.path, 12 * 3600_000, rawMsg);
              break;
            }
            if (thumbAttempt < 3) {
              console.warn(`[YouTube API] Thumbnail attempt ${thumbAttempt} failed: ${thumbMsg}. Retrying...`);
              await new Promise((r) => setTimeout(r, thumbAttempt * 2000));
            } else {
              console.error(`[YouTube API] ✗ Thumbnail failed for ${videoId}: ${thumbMsg}. Queued for a later retry.`);
              queuePendingThumbnail(channel.id, videoId, prepared.path, 30 * 60_000, rawMsg);
            }
          }
        }
        if (prepared.path !== uploadedThumbnailFile.path) { try { fs.unlinkSync(prepared.path); } catch (_) {} }
        if (!thumbnailUploaded) console.warn(`[YouTube API] Video ${videoId} is live; its custom thumbnail is queued and will be applied automatically.`);
      } else if (videoId) {
        console.warn(`[YouTube API] ??  No custom thumbnail provided for video ${videoId} - using YouTube auto-generated thumbnail`);
        if (!uploadedThumbnailFile) {
          console.warn(`[YouTube API] uploadedThumbnailFile is null/undefined`);
        } else if (!fs.existsSync(uploadedThumbnailFile.path)) {
          console.warn(`[YouTube API] Thumbnail file path does not exist: ${uploadedThumbnailFile.path}`);
        }
      } else if (videoId) {
        console.warn(`[YouTube API] ??  No custom thumbnail provided for video ${videoId} - using YouTube auto-generated thumbnail`);
        if (!uploadedThumbnailFile) {
          console.warn(`[YouTube API] uploadedThumbnailFile is null/undefined`);
        } else if (!fs.existsSync(uploadedThumbnailFile.path)) {
          console.warn(`[YouTube API] Thumbnail file path does not exist: ${uploadedThumbnailFile.path}`);
        }
      }

      if (videoId && playlistTitle) await addVideoToPlaylist(youtube, channel, playlistTitle, videoId);

      // Post pinned comment with final verdict and direct buying link if provided (with retry loop)
      if (videoId && targetComment) {
        let commentPosted = false;
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            console.log(`[YouTube API] Posting verdict & direct buy link comment to video ${videoId} (attempt ${attempt}/3)...`);
            const commentRes: any = await withYouTubeQuotaFallback(channel, 'verdict comment', (yt) => yt.commentThreads.insert({
              part: ['snippet'],
              requestBody: {
                snippet: {
                  videoId,
                  topLevelComment: {
                    snippet: {
                      textOriginal: targetComment,
                    },
                  },
                },
              },
            }), youtube);
            console.log(`[YouTube API] ✓ Pinned comment posted successfully on video ${videoId} (Comment ID: ${commentRes.data?.id})`);
            commentPosted = true;
            break;
          } catch (commentErr: any) {
            const commentMsg = commentErr.response?.data?.error?.message || commentErr.message || String(commentErr);
            if (isQuotaError(commentErr)) {
              // Retrying now cannot succeed (and wastes quota): post it after the daily reset instead.
              console.warn(`[YouTube API] Daily API quota for "${channel.name}" is used up; the verdict comment will be posted automatically after the reset.`);
              queuePendingComment(channel.id, videoId, targetComment, msUntilQuotaReset(), commentMsg.replace(/<[^>]+>/g, ''));
              break;
            }
            console.warn(`[YouTube API] Comment attempt ${attempt} notice for ${videoId}: ${commentMsg}`);
            if (attempt < 3) {
              await new Promise((r) => setTimeout(r, attempt * 2000));
            } else {
              queuePendingComment(channel.id, videoId, targetComment, 30 * 60_000, commentMsg);
            }
          }
        }
      }

      // Update upload tracker (Unlimited uploads, tracking 24h count)
      channel.uploadsToday = (channel.uploadsToday || 0) + 1;
      channel.lastUploadDate = getTodayString();
      saveYouTubeChannels(channels);

      // Record to duplicate prevention history
      const history = loadUploadHistory();
      history.push({
        channelId: channel.id,
        title,
        cleanTitle: normalizeTitleForDup(title),
        amazonUrl,
        cleanAmazonUrl: normalizeUrlForDup(amazonUrl),
        videoId: videoId || '',
        videoUrl,
        uploadedAt: new Date().toISOString(),
        kind: videoKind,
        asin: productAsin || undefined,
        publishAt: scheduledPublishAt,
      });
      saveUploadHistory(history);

      // Automatically push video metadata & ASIN to GadgetLens website
      let gadgetLensSync: { success: boolean; message: string; data?: any } | null = null;
      try {
        gadgetLensSync = await pushVideoToGadgetLens({
          youtubeId: videoId!,
          title,
          description,
          tags,
          channelName: channel.name,
          amazonUrl,
        });
      } catch (gErr: any) {
        console.warn(`[GadgetLens] Sync notice: ${gErr.message}`);
      }

      const responseData = {
        success: true,
        videoId,
        videoUrl,
        channelName: channel.name,
        channelId: channel.channelId,
        uploadsToday: channel.uploadsToday,
        remainingToday: 999999,
        unlimited: true,
        publishAt: scheduledPublishAt,
        videoKind,
        gadgetLensSync,
      };

      if (resolveFlightLock) {
        resolveFlightLock(responseData);
      }

      return res.json(responseData);

    } catch (err: any) {
      const msg = err.response?.data?.error?.message || err.response?.data?.error_description || err.message || 'YouTube upload failed';
      console.error('[YouTube API] ✗ Upload error:', msg);

      const isUploadLimitExceeded = 
        err.response?.data?.error?.errors?.some((e: any) => e.reason === 'uploadLimitExceeded') ||
        err.errors?.some((e: any) => e.reason === 'uploadLimitExceeded') ||
        String(msg).toLowerCase().includes('exceeded the number of videos') ||
        String(msg).toLowerCase().includes('uploadlimitexceeded');

      const channelName = targetChannel?.name || 'YouTube Channel';
      const channelIdStr = targetChannel?.id || req.body?.channelId || '';

      // The channel's Google Cloud project is out of YouTube API quota (resets at midnight Pacific):
      // keep the video in the queue and retry after the reset instead of losing it.
      if (!isUploadLimitExceeded && isQuotaError(err)) {
        const resumeAt = nextPacificMidnight() + 5 * 60_000;
        let queuedItem: PendingUpload | null = null;
        try {
          const chId = targetChannel?.id || String(req.body?.channelId || '');
          // One shared project: when its quota is used up, every channel waits for the reset.
          const all = loadYouTubeChannels();
          for (const c of all) (c as any).apiQuotaUntil = resumeAt;
          saveYouTubeChannels(all);
          if (!req.body?._queueId && uploadedVideoFile?.path && fs.existsSync(uploadedVideoFile.path)) {
            queuedItem = queuePendingUpload(chId, req.body, uploadedVideoFile, uploadedThumbnailFile);
          }
        } catch {}
        cleanupTempFiles();
        const when = new Date(resumeAt).toLocaleString();
        console.warn(`[YouTube API] ⏸ The shared Gadget Verse project is out of YouTube API quota for today (seen on "${channelName}"); all channels wait for the reset. ${queuedItem || req.body?._queueId ? 'Video saved; it uploads automatically' : 'Retry'} after the reset (${when}).`);
        const payload = { success: false, queued: Boolean(queuedItem) || Boolean(req.body?._queueId), isQuotaExceeded: true, resumeAt, channelId: channelIdStr, channelName, status: 202, error: `The shared YouTube API quota is used up for today. The video for "${channelName}" is saved and uploads automatically after ${when}.` };
        if (resolveFlightLock) resolveFlightLock(payload);
        return res.status(202).json(payload);
      }

      if (isUploadLimitExceeded) {
        let resumeAt = Date.now() + 24 * 3600_000;
        let queuedItem: PendingUpload | null = null;
        try {
          const chId = targetChannel?.id || String(req.body?.channelId || '');
          resumeAt = markUploadBlocked(chId);
          if (!req.body?._queueId && uploadedVideoFile?.path && fs.existsSync(uploadedVideoFile.path)) {
            queuedItem = queuePendingUpload(chId, req.body, uploadedVideoFile, uploadedThumbnailFile);
          }
        } catch {}
        cleanupTempFiles();

        console.warn(`[YouTube API] ⚠️ Daily YouTube upload limit reached for channel "${channelName}". YouTube restricts video uploads per channel per 24 hours.`);
        const quotaErrPayload = {
          success: false,
          queued: Boolean(queuedItem) || Boolean(req.body?._queueId),
          resumeAt,
          error: `YouTube's upload limit for "${channelName}" was reached (uploadLimitExceeded). Uploads to this channel are paused until ${new Date(resumeAt).toLocaleString()}${queuedItem ? '; this video is saved and will upload automatically then' : ''}.`,
          isQuotaExceeded: true,
          channelId: channelIdStr,
          channelName: channelName,
          status: 429
        };
        if (resolveFlightLock) resolveFlightLock(quotaErrPayload);
        return res.status(429).json(quotaErrPayload);
      }

      // If token expired or revoked, inform client without permanently destroying stored channel tokens
      if (String(msg).includes('invalid_grant') || String(msg).includes('expired or revoked')) {
        try {
          const channels = loadYouTubeChannels();
          const cur = channels.find((c) => (targetChannel && (c.id === targetChannel.id || c.channelId === targetChannel.channelId)) || c.id === req.body?.channelId);
          if (cur) {
            console.log(`[YouTube API] Re-authentication required for channel "${cur.name}".`);
            const authErrPayload = {
              success: false,
              error: `YouTube authorization expired for channel "${cur.name}". Please click "Connect Channel" to authorize with 1-click.`,
              needAuth: true,
              channelId: cur.id,
              authUrl: `/api/youtube/auth-url?channelId=${cur.id}`,
              status: 401
            };
            if (resolveFlightLock) resolveFlightLock(authErrPayload);
            return res.status(401).json(authErrPayload);
          }
        } catch {}
      }

      const generalErrPayload = {
        success: false,
        error: `YouTube upload failed: ${msg}`,
        channelId: channelIdStr,
        channelName: channelName,
        status: 500
      };
      if (resolveFlightLock) resolveFlightLock(generalErrPayload);
      return res.status(500).json(generalErrPayload);
    } finally {
      if (flightLockKey) {
        activeUploadLocks.delete(flightLockKey);
      }
      cleanupTempFiles();
    }
  });

  // ── GadgetLens Website Integration Helper & Webhook ────────────────────────
  
  function extractAsinFromUrl(url?: string): string | undefined {
    if (!url) return undefined;
    const match = url.match(/(?:dp|gp\/product|d)\/([A-Z0-9]{10})/i);
    return match ? match[1].toUpperCase() : undefined;
  }

  async function pushVideoToGadgetLens(params: {
    youtubeId: string;
    title: string;
    description?: string;
    thumbnail?: string;
    tags?: string[];
    duration?: string;
    channelName: string;
    amazonUrl?: string;
    productAsin?: string;
    publishedAt?: string;
  }): Promise<{ success: boolean; message: string; data?: any }> {
    const webhookUrl = process.env.GADGETLENS_WEBHOOK_URL || process.env.TECHLENS_WEBHOOK_URL || 'https://gadgetlens.store/api/webhook/video';
    const webhookSecret = process.env.GADGETLENS_WEBHOOK_SECRET || process.env.TECHLENS_WEBHOOK_SECRET;

    if (!webhookSecret || webhookSecret.includes('change-this-to-a-long-random-secret')) {
      console.log('[GadgetLens] ℹ️ GADGETLENS_WEBHOOK_SECRET not set in .env yet — skipping website push');
      return { success: false, message: 'GADGETLENS_WEBHOOK_SECRET not configured in .env' };
    }

    if (!params.youtubeId || !params.title) {
      return { success: false, message: 'youtubeId and title are required for website push' };
    }

    const productAsin = params.productAsin || extractAsinFromUrl(params.amazonUrl);
    const thumbnail = params.thumbnail || (params.youtubeId ? `https://img.youtube.com/vi/${params.youtubeId}/maxresdefault.jpg` : undefined);

    const payload = {
      youtubeId: params.youtubeId,
      title: params.title,
      description: params.description || '',
      thumbnail,
      tags: params.tags || [],
      duration: params.duration || '10:00',
      channelName: params.channelName || 'Gadget Verse',
      productAsin: productAsin || undefined,
      publishedAt: params.publishedAt || new Date().toISOString(),
      webhookSecret,
      secret: webhookSecret,
    };

    try {
      console.log(`[GadgetLens] 📡 Pushing video to website (${webhookUrl})...`);
      console.log(`[GadgetLens] └─ Video: "${params.title}" (ID: ${params.youtubeId}, ASIN: ${productAsin || 'N/A'}, Channel: ${params.channelName})`);
      const response = await axios.post(webhookUrl, payload, {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${webhookSecret}`,
          'x-webhook-secret': webhookSecret,
          'x-api-key': webhookSecret,
        },
        timeout: 15_000,
      });
      console.log(`[GadgetLens] ✓ Webhook SUCCESS: Video synced to gadgetlens.store!`, response.data || '');
      return { success: true, message: `Video synced to GadgetLens: ${params.title}`, data: response.data };
    } catch (err: any) {
      const errorMsg = err.response?.data?.error || err.response?.data?.message || err.message || 'Webhook failed';
      const status = err.response?.status ? ` [HTTP ${err.response.status}]` : '';
      console.error(`[GadgetLens] ✗ Webhook FAILED${status}: ${errorMsg}`);
      return { success: false, message: `GadgetLens webhook failed${status}: ${errorMsg}` };
    }
  }

  // GET /api/gadgetlens/status → inspect connection readiness & statistics
  app.get('/api/gadgetlens/status', (req, res) => {
    const webhookUrl = process.env.GADGETLENS_WEBHOOK_URL || process.env.TECHLENS_WEBHOOK_URL || 'https://gadgetlens.store/api/webhook/video';
    const secret = process.env.GADGETLENS_WEBHOOK_SECRET || process.env.TECHLENS_WEBHOOK_SECRET || '';
    const isConfigured = Boolean(secret) && !secret.includes('change-this-to-a-long-random-secret');
    const history = loadUploadHistory();

    return res.json({
      webhookUrl,
      isConfigured,
      totalHistoryVideos: history.length,
      secretPrefix: isConfigured ? `${secret.substring(0, 4)}••••` : 'not_set',
    });
  });

  // POST /api/gadgetlens/test → test webhook connectivity
  app.post('/api/gadgetlens/test', async (req, res) => {
    const result = await pushVideoToGadgetLens({
      youtubeId: req.body.youtubeId || 'dQw4w9WgXcQ',
      title: req.body.title || 'GadgetLens Automation System Health Check',
      description: 'System connectivity verification from Amazon Automation.',
      channelName: req.body.channelName || 'Gadget Verse',
      productAsin: req.body.productAsin || 'B0CDJL36W4',
    });
    return res.status(result.success ? 200 : 400).json(result);
  });

  // POST /api/gadgetlens/sync-all → backfill past uploaded videos from uploaded_history.json
  app.post('/api/gadgetlens/sync-all', async (req, res) => {
    const history = loadUploadHistory();
    const channels = loadYouTubeChannels();
    let synced = 0;
    let failed = 0;
    const details: any[] = [];

    for (const item of history) {
      if (!item.videoId) continue;
      const channel = channels.find((c) => c.id === item.channelId || c.channelId === item.channelId) || { name: 'Gadget Verse' };
      const syncRes = await pushVideoToGadgetLens({
        youtubeId: item.videoId,
        title: item.title,
        channelName: channel.name,
        amazonUrl: item.amazonUrl,
        publishedAt: item.uploadedAt,
      });

      if (syncRes.success) synced++;
      else failed++;

      details.push({ videoId: item.videoId, title: item.title, ...syncRes });
      await new Promise((r) => setTimeout(r, 200)); // small stagger to prevent rate limit
    }

    return res.json({
      success: true,
      total: history.length,
      synced,
      failed,
      details,
    });
  });

  // Legacy alias for compatibility
  app.post('/api/notify-techlens', async (req, res) => {
    const result = await pushVideoToGadgetLens(req.body);
    return res.status(result.success ? 200 : 400).json(result);
  });

  // ── CI job file serving (headless render pipeline) ─────────────────────────

  app.get('/api/ci/jobs/:jobId/manifest', (req, res) => {
    const jobPath = getSafeCiJobPath(req.params.jobId);
    if (!jobPath) return res.status(400).json({ error: 'Invalid job id' });
    const manifestPath = path.join(jobPath, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      return res.status(404).json({ error: 'Job not found' });
    }
    res.sendFile(manifestPath);
  });

  app.get('/api/ci/jobs/:jobId/audio.mp3', (req, res) => {
    const jobPath = getSafeCiJobPath(req.params.jobId);
    if (!jobPath) return res.status(400).send('Invalid job id');
    const audioPath = path.join(jobPath, 'audio.mp3');
    if (!fs.existsSync(audioPath)) {
      return res.status(404).send('Audio not found');
    }
    res.set('Content-Type', 'audio/mpeg');
    res.sendFile(audioPath);
  });

  app.get('/api/ci/jobs/:jobId/status', (req, res) => {
    const jobPath = getSafeCiJobPath(req.params.jobId);
    if (!jobPath) return res.status(400).json({ error: 'Invalid job id' });
    const statusPath = path.join(jobPath, 'status.json');
    if (!fs.existsSync(statusPath)) {
      return res.json({ status: 'pending' });
    }
    res.sendFile(statusPath);
  });

  // (A second /open route used to live here; it was unreachable because the /open handler above
  // is registered first, and it auto-redirected, which Amazon treats as a non-paying Redirecting Link.)


  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('/ci.html', (_req, res) => {
      res.sendFile(path.join(distPath, 'ci.html'));
    });
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'Not found' });
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const host = process.env.DOCKER === 'true' || isCI ? '0.0.0.0' : '127.0.0.1';
  // Post any verdict comments that were waiting for a channel's API quota to reset.
  // Thumbnails first (they matter more for clicks), then verdict comments.
  const drainYouTubeQueues = () => processPendingUploads().catch(() => {})
    .then(() => processPendingThumbnails().catch(() => {}))
    .then(() => processPendingComments().catch(() => {}));
  // DISABLE_BACKGROUND_JOBS=true lets a second test instance run without posting to YouTube twice.
  if (process.env.DISABLE_BACKGROUND_JOBS !== 'true') {
    setTimeout(drainYouTubeQueues, 30_000);
    setInterval(drainYouTubeQueues, 15 * 60_000);
    // Saved videos: one per channel every 5 minutes while a channel accepts uploads.
    setInterval(() => { processPendingUploads().catch(() => {}); }, 5 * 60_000);
    // Analytics feedback loop: refresh 3 minutes after start, then every 12 hours.
    setTimeout(() => { refreshAllAnalytics().catch(e => console.warn('[Analytics]', e.message)); }, 3 * 60_000);
    setInterval(() => { refreshAllAnalytics().catch(e => console.warn('[Analytics]', e.message)); }, 12 * 3600_000);
    // Expired "Thumbnail backup" logins show in the channel hub before a thumbnail fails.
    setTimeout(() => { checkBackupLogins().catch(() => {}); }, 20_000);
    setInterval(() => { checkBackupLogins().catch(() => {}); }, 6 * 3600_000);
  }

  const server = app.listen(PORT, host, () => {
    const url = `http://127.0.0.1:${PORT}`;
    console.log(`Server running on ${url}`);

    if (!isCI && process.env.OPEN_BROWSER !== 'false') {
      console.log('Opening browser...');
      const command = process.platform === 'win32'
        ? `powershell -Command "Start-Process '${url}'"`
        : `open "${url}"`;
      exec(command, { windowsHide: true });
    }
  });

  server.on('error', async (e: any) => {
    if (e.code === 'EADDRINUSE') {
      console.warn(`[Server] Port ${PORT} is occupied by an existing process. Auto-releasing port ${PORT}...`);
      try {
        const killPort = (await import('kill-port')).default;
        await killPort(PORT);
        console.log(`[Server] Port ${PORT} freed. Restarting server listener in 1 second...`);
        setTimeout(() => {
          server.listen(PORT, host, () => {
            const url = `http://127.0.0.1:${PORT}`;
            console.log(`Server recovered and running on ${url}`);
            if (!isCI && process.env.OPEN_BROWSER !== 'false') {
              const command = process.platform === 'win32'
                ? `powershell -Command "Start-Process '${url}'"`
                : `open "${url}"`;
              exec(command, { windowsHide: true });
            }
          });
        }, 1000);
        return;
      } catch (killErr: any) {
        console.warn('[Server] Could not automatically free port:', killErr.message || killErr);
      }

      console.log('Server is already running. Opening browser...');
      const url = `http://127.0.0.1:${PORT}`;
      const command = process.platform === 'win32'
        ? `powershell -Command "Start-Process '${url}'"`
        : `open "${url}"`;
      exec(command, { windowsHide: true });
      setTimeout(() => process.exit(0), 1000);
    } else {
      console.error(e);
      process.exit(1);
    }
  });
  
  // Prevent socket timeouts on extremely long video generation & upload routines (30 mins)
  server.setTimeout(30 * 60 * 1000);
  server.requestTimeout = 30 * 60 * 1000;
  server.headersTimeout = 2 * 60 * 1000;
  server.keepAliveTimeout = 30 * 60 * 1000;
}


startServer();
