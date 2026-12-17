/**
 * Pinterest publishing queue + growth rules.
 *
 * Rules that keep a new account growing without tripping Pinterest's spam filters:
 *  - Fresh pins daily, spaced out: never two pins within `minGapMinutes`.
 *  - Daily cap ramps with account age (new accounts that dump 30 pins/day get throttled).
 *  - Same product: its pins are spread ≥ 2 days apart, each with a different design, title and board
 *    (Pinterest rewards "fresh pins" = new image/video, and penalises the same pin re-posted).
 *  - Same board: at most 2 new pins per day.
 *  - Times: US audience evenings + lunch (Eastern), weekends weighted — when women browse to plan outfits.
 *  - After a pin is live, it is SAVED to 1-2 more relevant boards days later (cheap extra distribution).
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { readJson, writeJson, wsFile, ws, wsId } from './store';
import * as P from './api';
import * as Z from './zernio';
import { preflight } from './preflight';

// Every file belongs to the active brand workspace (BelleBliss or Gadget Space).
const QUEUE_FILE = () => wsFile('queue.json');
const SETTINGS_FILE = () => wsFile('settings.json');
const BOARDS_FILE = () => wsFile('boards.json');
const boardByKey = (key: string) => ws().boards.find((b) => b.key === key);

/** remote = handed to Zernio with its time slot; Zernio publishes it. skipped = not possible via this publisher. */
export type QueueStatus = 'scheduled' | 'publishing' | 'remote' | 'published' | 'failed' | 'paused' | 'skipped';

export interface QueueItem {
  id: string;
  packId: string;
  kind: 'video' | 'image' | 'save';
  template: string;
  file?: string;         // absolute path
  cover?: string;
  coverTime?: number;
  title: string;
  description: string;
  altText: string;
  link: string;
  boardKey: string;
  scheduledAt: string;   // ISO UTC
  status: QueueStatus;
  attempts: number;
  error?: string;
  pinId?: string;
  parentId?: string;     // for 'save' items: queue item whose pin is saved
  publishedAt?: string;
  sandbox?: boolean;
  stats?: Record<string, number>;
  statsAt?: string;
  createdAt: string;
  via?: 'zernio' | 'pinterest';
  remotePostId?: string;
  remoteUrl?: string;
}

export interface PinSettings {
  /** zernio = post through Zernio's API (no Pinterest developer approval needed); pinterest = direct API v5. */
  publisher: 'zernio' | 'pinterest';
  /** Zernio: hand pins over this many hours before their slot; Zernio then posts them even if this PC is off. */
  handoffHours: number;
  autopublish: boolean;
  timezone: string;
  slots: string[];            // local HH:MM
  weekendSlots: string[];
  minGapMinutes: number;
  /** Minimum minutes between two pins of the same product (different designs). */
  samePackGapMinutes: number;
  /** Posting window in the audience time zone (HH:MM). Pins go out continuously inside it. */
  activeStart: string;
  activeEnd: string;
  dailyCap: number | 'auto';
  accountStart: string;       // ISO date: used for the ramp
  saveToExtraBoards: boolean;
  autopilot: { enabled: boolean; perDay: number; lastRun?: string };
  defaultVideoTemplates: number;
  defaultImageTemplates: number;
  /** Video soul: female voiceover, captions, QR end card, real listing clips, link in the description. */
  voiceEnabled: boolean;
  voice: string;
  captions: boolean;
  qrCode: boolean;
  useClips: boolean;
  linkInDescription: boolean;
  /** Soft generated background music when the music folder is empty. */
  musicBed: boolean;
  /** At most one pin of a product per local day (its designs go out on different days). */
  oneProductPerDay?: boolean;
}

export const DEFAULT_SETTINGS: PinSettings = {
  publisher: 'zernio',
  handoffHours: 72,
  autopublish: false,
  timezone: 'America/New_York',
  slots: ['12:15', '15:30', '19:45', '21:15', '22:30'],
  weekendSlots: ['09:30', '11:45', '14:30', '19:30', '21:00'],
  minGapMinutes: 20,
  samePackGapMinutes: 60,
  activeStart: '07:00',
  activeEnd: '23:30',
  dailyCap: 'auto',
  accountStart: new Date().toISOString().slice(0, 10),
  saveToExtraBoards: true,
  autopilot: { enabled: false, perDay: 2 },
  defaultVideoTemplates: 1,
  defaultImageTemplates: 2,
  oneProductPerDay: true,
  voiceEnabled: true,
  voice: 'en-US-AvaMultilingualNeural',
  captions: true,
  qrCode: true,
  useClips: false,
  linkInDescription: true,
  musicBed: true,
};

/**
 * Read a clock time typed any common way: "06:00", "6:00", "6", "6am", "6:00 am", "10:30 PM", "22:30".
 * Returns minutes after midnight, or null when it isn't a time.
 */
export function parseClock(v: unknown): number | null {
  const m = String(v ?? '').trim().toLowerCase().replace(/(\d)\.(\d{2})/, '$1:$2').replace(/\./g, '').match(/^(\d{1,2})(?:[:h](\d{2}))?\s*(am|pm|a|p)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    if (m[3][0] === 'p' && h !== 12) h += 12;
    if (m[3][0] === 'a' && h === 12) h = 0;
  }
  if (h > 23) return null;
  return h * 60 + min;
}
export const fmtClock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Posting window in minutes after midnight (always valid: falls back to the defaults). */
export function activeWindow(s: Pick<PinSettings, 'activeStart' | 'activeEnd'>): { start: number; end: number } {
  const st = parseClock(s.activeStart), en = parseClock(s.activeEnd);
  if (st !== null && en !== null && en - st >= 4 * 60) return { start: st, end: en };
  return { start: parseClock(DEFAULT_SETTINGS.activeStart)!, end: parseClock(DEFAULT_SETTINGS.activeEnd)! };
}

/**
 * Spacing that spreads the day's pins evenly over the posting window (e.g. 24 pins over 06:00–22:30
 * → one every 40 min), never closer than the chosen minimum gap. Even spacing reaches people all day
 * instead of a morning clump, and stays far inside Zernio's per-hour limit.
 */
export function effectiveGapMinutes(s: PinSettings, now = new Date()): number {
  const w = activeWindow(s);
  const spread = Math.floor((w.end - w.start) / Math.max(1, capForToday(s, now)) / 5) * 5;
  return Math.max(s.minGapMinutes, Math.min(60, spread));
}

function normalizeSettings(m: PinSettings): PinSettings {
  const w = activeWindow(m);
  m.activeStart = fmtClock(w.start);
  m.activeEnd = fmtClock(w.end);
  if (m.dailyCap !== 'auto') m.dailyCap = Math.max(1, Math.min(ZERNIO_SAFE_DAILY, Number(m.dailyCap) || ZERNIO_SAFE_DAILY));
  return m;
}

export function loadSettings(): PinSettings {
  const s = readJson<Partial<PinSettings>>(SETTINGS_FILE(), {});
  const m: PinSettings = normalizeSettings({ ...DEFAULT_SETTINGS, ...s, autopilot: { ...DEFAULT_SETTINGS.autopilot, ...(s.autopilot || {}) } });
  // Hard safety clamps, whatever is typed into settings:
  //  - ≥ 10 min between pins (Pinterest flags bursts; Zernio velocity cap is 25/h),
  //  - ≤ 24 pins/day (Zernio's Pinterest cap is 25/day per account; 1 spare for a retry),
  //  - hand-off 6–120 h (Zernio deletes uploaded temp media after 7 days).
  m.minGapMinutes = Math.max(10, Number(m.minGapMinutes) || DEFAULT_SETTINGS.minGapMinutes);
  m.samePackGapMinutes = Math.max(m.minGapMinutes, Number(m.samePackGapMinutes) || DEFAULT_SETTINGS.samePackGapMinutes);
  if (typeof m.dailyCap === 'number') m.dailyCap = Math.max(1, Math.min(ZERNIO_SAFE_DAILY, m.dailyCap));
  m.handoffHours = Math.max(6, Math.min(120, Number(m.handoffHours) || DEFAULT_SETTINGS.handoffHours));
  return m;
}

/** Zernio caps Pinterest at 25 posts/day per account; we never plan more than this in any rolling 24 h. */
export const ZERNIO_SAFE_DAILY = 24;
export function saveSettings(patch: Partial<PinSettings>): PinSettings {
  // Normalise before writing: a half-typed or empty time is replaced by a valid one, never stored as-is.
  const next = normalizeSettings({ ...loadSettings(), ...patch });
  writeJson(SETTINGS_FILE(), next);
  return loadSettings();
}

export function loadQueue(): QueueItem[] { return readJson<QueueItem[]>(QUEUE_FILE(), []); }

/** Is the selected publisher ready to post? */
export function publisherReady(s = loadSettings()): boolean {
  return s.publisher === 'zernio' ? Z.zernioReady() : !!P.loadAuth().accessToken;
}

const INACTIVE: QueueStatus[] = ['failed', 'paused', 'skipped'];
function saveQueue(q: QueueItem[]) { writeJson(QUEUE_FILE(), q); }

/**
 * Reach per pin: average impressions of pins published 3-30 days ago that have stats.
 * Pinterest's spam rules target "scaled activity" that floods it with repetitive content; a 1-follower
 * account posting 24 affiliate pins/day got ~0 impressions (2026-12). So volume is EARNED from reach.
 */
export function traction(q: QueueItem[] = loadQueue(), now = Date.now()): { pins: number; avgImpressions: number; saves: number; clicks: number } {
  const rows = q.filter((i) => i.status === 'published' && i.stats && i.kind !== 'save').filter((i) => {
    const age = now - new Date(i.publishedAt || i.scheduledAt).getTime();
    return age >= 3 * 86_400_000 && age <= 30 * 86_400_000;
  });
  const imp = rows.reduce((a, i) => a + (i.stats!.IMPRESSION || 0), 0);
  return { pins: rows.length, avgImpressions: rows.length ? Math.round(imp / rows.length) : 0, saves: rows.reduce((a, i) => a + (i.stats!.SAVE || 0), 0), clicks: rows.reduce((a, i) => a + (i.stats!.OUTBOUND_CLICK || 0), 0) };
}

/** Daily pins the account has earned: few, distinct pins until Pinterest shows them, then more. */
export function earnedCap(q?: QueueItem[]): number {
  const t = traction(q);
  if (t.pins < 15 || t.avgImpressions < 25) return 5;
  if (t.avgImpressions < 100) return 8;
  if (t.avgImpressions < 300) return 12;
  return 18;
}
const capCache = new Map<string, { at: number; cap: number }>();

/** Pins per day: a fixed number when chosen, otherwise earned from reach ('auto'). */
export function capForToday(s: PinSettings, _now = new Date()): number {
  if (typeof s.dailyCap === 'number' && s.dailyCap > 0) return s.dailyCap;
  const c = capCache.get(wsId());
  if (!c || Date.now() - c.at > 10 * 60_000) capCache.set(wsId(), { at: Date.now(), cap: earnedCap() });
  return Math.min(ZERNIO_SAFE_DAILY, capCache.get(wsId())!.cap);
}

// ── time-zone helpers (no external deps) ─────────────────────────────────────────────────────
export function tzParts(date: Date, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(date)) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, min: +o.minute, wd: o.weekday };
}
export function zonedToUtc(y: number, m: number, d: number, h: number, min: number, tz: string): Date {
  let guess = Date.UTC(y, m - 1, d, h, min);
  for (let i = 0; i < 2; i++) {
    const p = tzParts(new Date(guess), tz);
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
    guess += Date.UTC(y, m - 1, d, h, min) - asUtc;
  }
  return new Date(guess);
}
export function localDayKey(date: Date, tz: string): string {
  const p = tzParts(date, tz);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}


/**
 * Earliest free time (5-minute grid) inside the posting window that satisfies the daily cap, the gap
 * between pins, the gap between designs of the same product and the per-board limit. Pins go out
 * continuously, so a product's designs are usually all live within a few hours, not a week.
 */
/** Pinterest's busiest browsing hours (audience time zone): lunch and the evening wind-down. */
export const PRIME_WINDOWS: Array<[number, number]> = [[12 * 60, 14 * 60], [19 * 60 + 30, 22 * 60 + 45]];
/** A video may wait at most this long for a prime-time slot (images keep filling the gaps). */
const PRIME_MAX_WAIT = 4 * 3600_000;

/**
 * Earliest valid time for a pin. Videos (the pins that need the most eyes in their first hours)
 * take a prime-time slot when one is free within the next 4 hours; otherwise the earliest slot.
 */
export function findSlot(q: QueueItem[], opts: { packId: string; boardKey: string; notBefore?: Date; settings?: PinSettings; kind?: string }): Date {
  const s = opts.settings || loadSettings();
  const first = scanSlot(q, opts, s, opts.notBefore?.getTime() || 0);
  if (opts.kind !== 'video') return first;
  const inPrime = (d: Date) => { const p = tzParts(d, s.timezone); const m = p.h * 60 + p.min; return PRIME_WINDOWS.some(([a, b]) => m >= a && m <= b); };
  let c = first;
  for (let i = 0; i < 80 && c.getTime() <= first.getTime() + PRIME_MAX_WAIT; i++) {
    if (inPrime(c)) return c;
    c = scanSlot(q, opts, s, c.getTime() + 5 * 60_000);
  }
  return first;
}

function scanSlot(q: QueueItem[], opts: { packId: string; boardKey: string }, s: PinSettings, notBeforeMs: number): Date {
  const STEP = 5 * 60_000;
  const gap = effectiveGapMinutes(s) * 60_000;
  const packGap = Math.max(gap, s.samePackGapMinutes * 60_000);
  const { start: startMin, end: endMin } = activeWindow(s);
  const sh = Math.floor(startMin / 60), sm = startMin % 60;
  const active = q.filter((i) => !INACTIVE.includes(i.status) && i.kind !== 'save');
  const times = active.map((i) => ({ t: new Date(i.scheduledAt).getTime(), i })).filter((x) => Number.isFinite(x.t));
  const within = (a: number, b: number) => times.filter((x) => x.t >= a && x.t < b).length;
  let t = Math.ceil(Math.max(Date.now() + 3 * 60_000, notBeforeMs) / STEP) * STEP;
  const nextDayStart = (ms: number) => {
    const p = tzParts(new Date(ms + 24 * 3600_000), s.timezone);
    return zonedToUtc(p.y, p.m, p.d, sh, sm, s.timezone).getTime();
  };
  for (let guard = 0; guard < 40_000; guard++) {
    const p = tzParts(new Date(t), s.timezone);
    const mod = p.h * 60 + p.min;
    if (mod < startMin) { t = zonedToUtc(p.y, p.m, p.d, sh, sm, s.timezone).getTime(); continue; }
    if (mod > endMin) { t = nextDayStart(t); continue; }
    // Rolling limits, exactly as checked before hand-off (so a planned pin is never bounced later):
    // ≤ cap in the 24 h before AND after this time, ≤ MAX_PER_HOUR in the hour before AND after.
    const cap = Math.min(ZERNIO_SAFE_DAILY, capForToday(s, new Date(t)));
    if (within(t - 24 * HOUR + 1, t + 1) >= cap || within(t, t + 24 * HOUR) >= cap) { t += 15 * 60_000; continue; }
    if (within(t - HOUR + 1, t + 1) >= MAX_PER_HOUR || within(t, t + HOUR) >= MAX_PER_HOUR) { t += STEP; continue; }
    const dayKey = localDayKey(new Date(t), s.timezone);
    if (times.filter((x) => x.i.boardKey === opts.boardKey && localDayKey(new Date(x.t), s.timezone) === dayKey).length >= 6) { t = nextDayStart(t); continue; }
    const clash = times.find((x) => Math.abs(x.t - t) < gap);
    if (clash) { t = Math.ceil((clash.t + gap) / STEP) * STEP; continue; }
    // One pin per product per day: the same product (same link) is never repeated in a day's feed.
    if (s.oneProductPerDay !== false && times.some((x) => x.i.packId === opts.packId && localDayKey(new Date(x.t), s.timezone) === dayKey)) { t = nextDayStart(t); continue; }
    const packClash = times.find((x) => x.i.packId === opts.packId && Math.abs(x.t - t) < packGap);
    if (packClash) { t = Math.ceil((packClash.t + packGap) / STEP) * STEP; continue; }
    return new Date(t);
  }
  return new Date(t);
}

/** Re-pack every not-yet-sent pin into the earliest free times (after a settings change, or to catch up). */
export function compactSchedule(): number {
  const q = loadQueue();
  const keep = q.filter((i) => i.status !== 'scheduled' || i.kind === 'save');
  const todo = q.filter((i) => i.status === 'scheduled' && i.kind !== 'save')
    .sort((x, y) => (x.kind === 'video' ? 0 : 1) - (y.kind === 'video' ? 0 : 1) || x.scheduledAt.localeCompare(y.scheduledAt));
  const placed: QueueItem[] = [...keep];
  for (const i of todo) {
    const when = findSlot(placed, { packId: i.packId, boardKey: i.boardKey, kind: i.kind });
    placed.push({ ...i, scheduledAt: when.toISOString() });
  }
  saveQueue(placed);
  return todo.length;
}

export interface EnqueueInput {
  packId: string;
  kind: 'video' | 'image';
  template: string;
  file: string;
  cover?: string;
  coverTime?: number;
  title: string;
  description: string;
  altText: string;
  link: string;
  boardKey: string;
  extraBoards?: string[];
  at?: string; // explicit time (ISO); otherwise auto slot
}

export function enqueue(input: EnqueueInput): QueueItem {
  const q = loadQueue();
  const s = loadSettings();
  const when = input.at ? new Date(input.at) : findSlot(q, { packId: input.packId, boardKey: input.boardKey, settings: s, kind: input.kind });
  const item: QueueItem = {
    id: crypto.randomBytes(6).toString('hex'),
    packId: input.packId, kind: input.kind, template: input.template, file: input.file, cover: input.cover, coverTime: input.coverTime,
    title: input.title, description: input.description, altText: input.altText, link: input.link, boardKey: input.boardKey,
    scheduledAt: when.toISOString(), status: 'scheduled', attempts: 0, createdAt: new Date().toISOString(),
  };
  q.push(item);
  // Follow-up saves of the same pin to other relevant boards, 3 and 8 days later.
  // (Direct API only: Zernio has no "save pin to board" call, and re-posting the same media would be a duplicate.)
  if (s.saveToExtraBoards && s.publisher === 'pinterest') {
    (input.extraBoards || []).filter((b) => b !== input.boardKey).slice(0, 2).forEach((b, i) => {
      q.push({ ...item, id: crypto.randomBytes(6).toString('hex'), kind: 'save', boardKey: b, parentId: item.id, file: undefined, cover: undefined,
        scheduledAt: new Date(when.getTime() + (3 + i * 5) * 86_400_000 + 37 * 60_000).toISOString() });
    });
  }
  saveQueue(q);
  return item;
}

export function updateItem(id: string, patch: Partial<QueueItem>): QueueItem | null {
  const q = loadQueue();
  const i = q.findIndex((x) => x.id === id);
  if (i < 0) return null;
  q[i] = { ...q[i], ...patch };
  saveQueue(q);
  return q[i];
}

export function removeItem(id: string): boolean {
  const q = loadQueue();
  const next = q.filter((x) => x.id !== id && x.parentId !== id);
  saveQueue(next);
  return next.length !== q.length;
}

// ── boards ───────────────────────────────────────────────────────────────────────────────────
type BoardMap = Record<string, { id: string; name: string; sandbox: boolean; via?: string }>;

/** Identifies where a board id is valid: Zernio account, or Pinterest sandbox/live. */
function boardScope(s = loadSettings()): string {
  return s.publisher === 'zernio' ? `zernio:${Z.loadZernio().accountId || ''}` : P.loadAuth().sandbox ? 'pinterest:sandbox' : 'pinterest:live';
}
export function loadBoardMap(): BoardMap { return readJson<BoardMap>(BOARDS_FILE(), {}); }

/** Map brand board keys to real Pinterest board ids, creating missing boards. */
export async function ensureBoards(keys: string[]): Promise<BoardMap> {
  const s = loadSettings();
  const scope = boardScope(s);
  const map = loadBoardMap();
  const needed = keys.filter((k) => !map[k] || (map[k].via || (map[k].sandbox ? 'pinterest:sandbox' : 'pinterest:live')) !== scope);
  if (!needed.length) return map;
  const zAcc = Z.loadZernio().accountId;
  if (s.publisher === 'zernio' && !zAcc) throw new Error('Pick your Pinterest account (Zernio) first.');
  const existing: { id: string; name: string }[] = s.publisher === 'zernio' ? await Z.listBoards(zAcc!) : await P.listBoards();
  for (const key of needed) {
    const def = boardByKey(key);
    if (!def) continue;
    let b = existing.find((x) => x.name.trim().toLowerCase() === def.name.toLowerCase());
    if (!b) {
      b = s.publisher === 'zernio' ? await Z.createBoard(zAcc!, def.name, def.description) : await P.createBoard(def.name, def.description);
      existing.push(b);
      console.log(`[Pinterest:${wsId()}] Created board "${def.name}"`);
    }
    map[key] = { id: b.id, name: b.name, sandbox: s.publisher === 'pinterest' && P.loadAuth().sandbox, via: scope };
  }
  writeJson(BOARDS_FILE(), map);
  return map;
}

export async function setupAllBoards(): Promise<BoardMap> {
  return ensureBoards(ws().boards.map((b) => b.key));
}

// ── publishing ───────────────────────────────────────────────────────────────────────────────
const publishing = new Set<string>(); // per workspace

/**
 * Publish guard: keeps the account far away from Zernio's limits so nothing errors.
 *  - Circuit breaker: 2 failures in an hour → stop sending for 2 h (Zernio's cooldown trigger is 10/h).
 *  - Cooldown: if Zernio reports a cooldown (429 / user_abuse / rateLimitedUntil) → pause until it ends,
 *    and move pins that fell inside it to new slots (Zernio fails pending posts inside a cooldown).
 *  - Reconnect: auth/account problems pause everything until the account is healthy again.
 *  - Caps: ≤ 24 pins in any rolling 24 h and ≤ 2 in any 2 h window, whatever the settings say.
 *  - Missed slots (PC was off): rescheduled to fresh slots instead of firing all at once.
 */
const GUARD_FILE = () => wsFile('guard.json');
type PauseKind = 'cooldown' | 'reconnect' | 'breaker' | 'manual';
interface Guard { pausedUntil?: string; pauseKind?: PauseKind; pauseReason?: string; failures: string[]; account?: Z.AccountState }

function loadGuard(): Guard { return { failures: [], ...readJson<Partial<Guard>>(GUARD_FILE(), {}) } as Guard; }
function saveGuard(g: Guard) { writeJson(GUARD_FILE(), g); }

const HOUR = 3600_000;
const BREAKER_FAILURES = 2;
const BREAKER_PAUSE_MS = 2 * HOUR;
const MAX_PER_HOUR = 4; // Zernio allows 25/hour; 4 keeps the feed natural
const ACCOUNT_CHECK_TTL = 15 * 60_000;

function pauseGuard(kind: PauseKind, untilMs: number, reason: string) {
  const g = loadGuard();
  const cur = g.pausedUntil ? new Date(g.pausedUntil).getTime() : 0;
  g.pausedUntil = new Date(Math.max(cur, untilMs)).toISOString();
  g.pauseKind = kind;
  g.pauseReason = reason;
  saveGuard(g);
  console.warn(`[Pinterest:${wsId()}] Publishing paused (${kind}) until ${g.pausedUntil}: ${reason}`);
}

export function resumeGuard(): void {
  const g = loadGuard();
  saveGuard({ failures: [], account: g.account });
}

function recordFailure(reason: string) {
  const g = loadGuard();
  const now = Date.now();
  g.failures = [...g.failures.filter((t) => now - new Date(t).getTime() < HOUR), new Date(now).toISOString()];
  saveGuard(g);
  if (g.failures.length >= BREAKER_FAILURES) pauseGuard('breaker', now + BREAKER_PAUSE_MS, `${g.failures.length} failed pins within an hour (last: ${reason}). Pausing so Zernio never puts the account in a cooldown.`);
}

function pausedNow(): Guard | null {
  const g = loadGuard();
  return g.pausedUntil && new Date(g.pausedUntil).getTime() > Date.now() ? g : null;
}

/** Account health from Zernio, cached 15 min. Pauses publishing when the account can't post. */
async function checkAccount(force = false): Promise<Z.AccountState | null> {
  const g = loadGuard();
  if (!force && g.account && Date.now() - new Date(g.account.checkedAt).getTime() < ACCOUNT_CHECK_TTL) return g.account;
  let st: Z.AccountState;
  try { st = await Z.accountState(); } catch (e: any) {
    if (e instanceof Z.ZernioError && e.category === 'auth_expired') pauseGuard('reconnect', Date.now() + 7 * 24 * HOUR, 'Zernio API key was rejected. Paste a valid key in Connect & brand.');
    return null; // network blip: try again next tick, send nothing now
  }
  const g2 = loadGuard();
  g2.account = st;
  saveGuard(g2);
  if (st.cooldownUntil) pauseGuard('cooldown', new Date(st.cooldownUntil).getTime() + 5 * 60_000, `Zernio cooldown on the Pinterest account until ${st.cooldownUntil}`);
  else if (st.needsReconnect || !st.canPost) pauseGuard('reconnect', Date.now() + 7 * 24 * HOUR, st.issues.join('; ') || 'Account cannot post right now. Reconnect Pinterest in Zernio.');
  else if (g2.pauseKind === 'reconnect' || g2.pauseKind === 'cooldown') { const ok = loadGuard(); delete ok.pausedUntil; delete ok.pauseKind; delete ok.pauseReason; saveGuard(ok); }
  return st;
}

function postedCount(q: QueueItem[], fromMs: number, toMs: number, excludeId?: string): number {
  return q.filter((i) => i.id !== excludeId && i.kind !== 'save' && ['remote', 'published', 'publishing'].includes(i.status)
    && new Date(i.scheduledAt).getTime() >= fromMs && new Date(i.scheduledAt).getTime() < toMs).length;
}

/** Would sending this pin at its slot break a cap? */
function capProblem(item: QueueItem, atMs: number): string | null {
  const q = loadQueue();
  const cap = Math.min(ZERNIO_SAFE_DAILY, capForToday(loadSettings(), new Date(atMs)));
  const before = postedCount(q, atMs - 24 * HOUR + 1, atMs + 1, item.id);
  const after = postedCount(q, atMs, atMs + 24 * HOUR, item.id);
  if (before >= cap || after >= cap) return `would exceed ${cap} pins in 24 h`;
  if (postedCount(q, atMs - HOUR + 1, atMs + 1, item.id) >= MAX_PER_HOUR) return `would put more than ${MAX_PER_HOUR} pins in one hour`;
  return null;
}

/** Move an item to the next free slot (after `notBefore`), clearing any remote post. */
function reschedule(item: QueueItem, notBefore: number, note: string, extra: Partial<QueueItem> = {}): QueueItem {
  const others = loadQueue().filter((i) => i.id !== item.id);
  const when = findSlot(others, { packId: item.packId, boardKey: item.boardKey, notBefore: new Date(notBefore), kind: item.kind });
  return updateItem(item.id, { status: 'scheduled', scheduledAt: when.toISOString(), remotePostId: undefined, error: note, ...extra })!;
}

const PERMANENT: Z.ErrorCategory[] = ['user_content', 'platform_rejected', 'preflight'];
const RECONNECT: Z.ErrorCategory[] = ['auth_expired', 'account_issue'];

/** One place that decides what a Zernio failure means for the pin and for the account. */
function handleZernioFailure(item: QueueItem, e: any, fromRemote = false): QueueItem {
  const err: Z.ZernioError = e instanceof Z.ZernioError ? e : new Z.ZernioError(e?.message || String(e), { category: 'network' });
  const now = Date.now();
  const msg = err.message;
  // Account-level: cooldown → pause until it ends and move this pin past it. Not the pin's fault.
  const cooldown = err.category === 'user_abuse' || (err.status === 429 && (err.retryAfterSec ?? 0) > 90) || /cooldown/i.test(msg);
  if (cooldown) {
    const until = now + Math.max(15 * 60_000, (err.retryAfterSec || 0) * 1000 + 5 * 60_000);
    pauseGuard('cooldown', until, `Zernio cooldown: ${msg}`);
    if (err.category === 'user_abuse') recordFailure(msg);
    return reschedule(item, until + 30 * 60_000, `Moved after a Zernio cooldown: ${msg}`);
  }
  if (RECONNECT.includes(err.category)) {
    pauseGuard('reconnect', now + 7 * 24 * HOUR, `${msg}. Reconnect Pinterest in Zernio (or replace the API key), then press Resume.`);
    return updateItem(item.id, { status: 'scheduled', remotePostId: undefined, error: msg })!;
  }
  if (PERMANENT.includes(err.category)) {
    if (!fromRemote || err.category !== 'preflight') recordFailure(msg);
    return updateItem(item.id, { status: 'failed', remotePostId: undefined, error: `${msg} (needs a fix: edit the pin and schedule it again)` })!;
  }
  // Transient (platform_error, platform_rate_limit, quota_exhausted, system_error, unknown, network).
  recordFailure(msg);
  const attempts = (item.attempts || 0) + 1;
  if (attempts >= 3) return updateItem(item.id, { status: 'failed', attempts, remotePostId: undefined, error: `${msg} (gave up after 3 tries)` })!;
  return reschedule(item, now + attempts * 90 * 60_000, `Retry ${attempts}/2 after: ${msg}`, { attempts });
}

/**
 * Publish one queue item.
 * - Zernio: preflight → account health → caps → upload + create the post with its time slot
 *   (Zernio posts it then) → status "remote". `now` publishes immediately (still guarded).
 * - Direct Pinterest API: create the pin immediately.
 */
export async function publishItem(id: string, opts: { now?: boolean } = {}): Promise<QueueItem> {
  const item = loadQueue().find((x) => x.id === id);
  if (!item) throw new Error('Queue item not found');
  if (item.status === 'published' || item.status === 'remote') return item;
  const s = loadSettings();
  if (!publisherReady(s)) throw new Error(s.publisher === 'zernio' ? 'Zernio is not set up (API key + Pinterest account).' : 'Pinterest is not connected.');

  if (s.publisher === 'zernio') {
    if (item.kind === 'save') return updateItem(id, { status: 'skipped', error: 'Board saves are not available through Zernio' })!;
    const paused = pausedNow();
    if (paused) throw new Error(`Publishing is paused until ${new Date(paused.pausedUntil!).toLocaleString()}: ${paused.pauseReason}`);
    const problems = preflight({ kind: item.kind, file: item.file, cover: item.cover, title: item.title, description: item.description, altText: item.altText, link: item.link });
    if (problems.length) return updateItem(id, { status: 'failed', error: `Preflight: ${problems.join('; ')} (nothing was sent to Zernio)` })!;
    const acct = await checkAccount();
    if (!acct || !acct.ok) throw new Error(`Zernio account not ready: ${acct?.issues.join('; ') || 'could not reach Zernio'}`);
    const atMs = opts.now ? Date.now() : new Date(item.scheduledAt).getTime();
    const cap = capProblem(item, atMs);
    if (cap) {
      if (opts.now) throw new Error(`Not sent: ${cap}. Let the scheduler place it instead.`);
      return reschedule(item, atMs + HOUR, `Moved: ${cap}`);
    }
    updateItem(id, { status: 'publishing', error: undefined });
    try {
      const map = await ensureBoards([item.boardKey]);
      const board = map[item.boardKey];
      if (!board) throw new Z.ZernioError(`Unknown board "${item.boardKey}"`, { category: 'user_content' });
      const st = await Z.createPinPost({
        queueId: item.id, attempt: item.attempts || 0, boardId: board.id, title: item.title, description: item.description, link: item.link, altText: item.altText,
        kind: item.kind, filePath: item.file!, coverPath: item.cover, coverTime: item.coverTime,
        scheduledFor: opts.now ? undefined : item.scheduledAt, timezone: s.timezone,
      });
      const live = st.platformStatus === 'published' || st.status === 'published';
      console.log(`[Pinterest:${wsId()}] Zernio ${live ? 'published' : `scheduled for ${item.scheduledAt}`}: ${item.kind} pin → ${board.name} (post ${st.postId})`);
      return updateItem(id, {
        status: live ? 'published' : 'remote', via: 'zernio', remotePostId: st.postId, pinId: st.platformPostId, remoteUrl: st.platformPostUrl,
        publishedAt: live ? new Date().toISOString() : undefined, sandbox: false, error: undefined,
        ...(opts.now ? { scheduledAt: new Date().toISOString() } : {}),
      })!;
    } catch (e: any) {
      const after = handleZernioFailure(loadQueue().find((x) => x.id === id) || item, e);
      throw new Error(`${e?.message || e} → ${after.status === 'failed' ? 'marked failed' : `rescheduled to ${after.scheduledAt}`}`);
    }
  }

  // ── direct Pinterest API ──
  updateItem(id, { status: 'publishing', error: undefined });
  try {
    const map = await ensureBoards([item.boardKey]);
    const board = map[item.boardKey];
    if (!board) throw new Error(`Unknown board "${item.boardKey}"`);
    const auth = P.loadAuth();
    if (item.kind === 'save') {
      const parent = loadQueue().find((x) => x.id === item.parentId);
      if (!parent?.pinId) throw new Error('Original pin is not published yet');
      await P.savePinToBoard(parent.pinId, board.id);
      return updateItem(id, { status: 'published', publishedAt: new Date().toISOString(), pinId: parent.pinId, sandbox: auth.sandbox, via: 'pinterest' })!;
    }
    const problems = preflight({ kind: item.kind, file: item.file, cover: item.cover, title: item.title, description: item.description, altText: item.altText, link: item.link });
    if (problems.length) return updateItem(id, { status: 'failed', error: `Preflight: ${problems.join('; ')}` })!;
    const res = await P.createPin({
      boardId: board.id, title: item.title, description: item.description, link: item.link, altText: item.altText,
      kind: item.kind, filePath: item.file!, coverPath: item.cover, coverTime: item.coverTime,
    });
    console.log(`[Pinterest:${wsId()}] Published ${item.kind} pin ${res.id} → ${board.name}${auth.sandbox ? ' (sandbox)' : ''}`);
    return updateItem(id, { status: 'published', publishedAt: new Date().toISOString(), pinId: res.id, sandbox: auth.sandbox, via: 'pinterest' })!;
  } catch (e: any) {
    const attempts = (item.attempts || 0) + 1;
    const msg = e?.message || String(e);
    const retry = attempts < 3 && !/not connected|not set up|missing on disk|Unknown board|Pick your/i.test(msg);
    if (retry) reschedule(item, Date.now() + attempts * 45 * 60_000, msg, { attempts });
    else updateItem(id, { status: 'failed', attempts, error: msg });
    throw e;
  }
}

/** Remove a pin from the queue; if Zernio already holds it, cancel it there too. */
export async function cancelItem(id: string): Promise<void> {
  const item = loadQueue().find((x) => x.id === id);
  if (item?.status === 'remote' && item.remotePostId) {
    await Z.deletePost(item.remotePostId).catch((e) => console.warn(`[Pinterest:${wsId()}] Could not cancel on Zernio:`, e?.message || e));
  }
  removeItem(id);
}

/** Pull publish results for pins Zernio is holding (due ones, plus a periodic check of the rest). */
export async function syncRemote(max = 8): Promise<number> {
  const now = Date.now();
  const remote = loadQueue().filter((i) => i.status === 'remote' && i.remotePostId);
  const due = remote.filter((i) => new Date(i.scheduledAt).getTime() <= now + 60_000);
  // Also look at future ones now and then: a cooldown can fail them before their time.
  const future = remote.filter((i) => !due.includes(i)).sort(() => Math.random() - 0.5).slice(0, 2);
  let changed = 0;
  for (const i of [...due, ...future].slice(0, max)) {
    try {
      const st = await Z.getPost(i.remotePostId!);
      if (st.platformStatus === 'published' || st.status === 'published') {
        updateItem(i.id, { status: 'published', publishedAt: new Date().toISOString(), pinId: st.platformPostId, remoteUrl: st.platformPostUrl, error: undefined });
        changed++;
      } else if (st.platformStatus === 'failed' || st.status === 'failed' || st.status === 'cancelled') {
        const err = new Z.ZernioError(`Zernio: ${st.error || st.status}`, { category: st.errorCategory || 'unknown', postId: st.postId });
        handleZernioFailure(i, err, true);
        changed++;
      }
    } catch (e: any) {
      if (e instanceof Z.ZernioError && e.status === 404) { reschedule(i, now + HOUR, 'Zernio no longer has this post; re-sending at a new slot'); changed++; }
      else console.warn(`[Pinterest:${wsId()}] Zernio status check failed (${i.id}):`, e?.message || e);
    }
  }
  return changed;
}

/** Missed slots (PC off, paused…): give them fresh slots instead of posting a burst. */
function rescheduleOverdue(graceMs: number, notBefore?: number): number {
  const now = Date.now();
  let n = 0;
  for (const i of loadQueue().filter((x) => x.status === 'scheduled' && x.kind !== 'save' && new Date(x.scheduledAt).getTime() < now - graceMs)) {
    reschedule(i, notBefore ?? now + 10 * 60_000, `Slot ${new Date(i.scheduledAt).toLocaleString()} was missed; moved to a fresh slot (no bursts)`);
    n++;
  }
  if (n) console.log(`[Pinterest:${wsId()}] ${n} missed slot(s) moved to fresh slots.`);
  return n;
}

export function guardStatus() {
  const g = loadGuard();
  const now = Date.now();
  const q = loadQueue();
  return {
    paused: !!(g.pausedUntil && new Date(g.pausedUntil).getTime() > now),
    pausedUntil: g.pausedUntil || null,
    pauseKind: g.pauseKind || null,
    pauseReason: g.pauseReason || null,
    failuresLastHour: g.failures.filter((t) => now - new Date(t).getTime() < HOUR).length,
    sentLast24h: postedCount(q, now - 24 * HOUR, now + 1),
    plannedNext24h: q.filter((i) => i.kind !== 'save' && ['scheduled', 'remote'].includes(i.status) && new Date(i.scheduledAt).getTime() >= now && new Date(i.scheduledAt).getTime() < now + 24 * HOUR).length,
    safeDailyCap: ZERNIO_SAFE_DAILY,
    zernioDailyCap: 25,
    account: g.account || null,
  };
}

export async function refreshAccountCheck() {
  await checkAccount(true);
  return guardStatus();
}

/** Background tick. Zernio: hand over pins inside the hand-off window. Direct API: post what is due. */
export async function tick(): Promise<void> {
  const wid = wsId();
  if (publishing.has(wid)) return;
  const s = loadSettings();
  if (!s.autopublish || !publisherReady(s)) return;
  publishing.add(wid);
  try {
    const now = Date.now();
    if (s.publisher === 'zernio') {
      const g = loadGuard();
      // A cooldown/reconnect pause ends early once Zernio says the account is fine.
      if (g.pausedUntil && new Date(g.pausedUntil).getTime() > now && (g.pauseKind === 'cooldown' || g.pauseKind === 'reconnect')) await checkAccount();
      await syncRemote().catch(() => 0);
      const p = pausedNow();
      if (p) { rescheduleOverdue(0, new Date(p.pausedUntil!).getTime() + 30 * 60_000); return; }
      rescheduleOverdue(15 * 60_000);
      const acct = await checkAccount();
      if (!acct?.ok) return;
      const horizon = now + s.handoffHours * HOUR;
      const ready = loadQueue()
        .filter((i) => i.status === 'scheduled' && new Date(i.scheduledAt).getTime() <= horizon)
        .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
        .slice(0, 2); // at most 2 hand-offs per minute: gentle on Zernio's request limit
      for (const item of ready) {
        if (pausedNow()) break;
        if (item.kind === 'save') { updateItem(item.id, { status: 'skipped', error: 'Board saves are not available through Zernio' }); continue; }
        await publishItem(item.id).catch((e) => console.warn(`[Pinterest:${wsId()}] Zernio hand-off (${item.id}): ${e?.message || e}`));
      }
      return;
    }
    rescheduleOverdue(30 * 60_000);
    const due = loadQueue()
      .filter((i) => i.status === 'scheduled' && new Date(i.scheduledAt).getTime() <= now)
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    if (!due.length) return;
    const item = due[0];
    if (item.kind === 'save') {
      const parent = loadQueue().find((x) => x.id === item.parentId);
      if (!parent || parent.status === 'failed') { updateItem(item.id, { status: 'failed', error: 'original pin failed' }); return; }
      if (parent.status !== 'published') { updateItem(item.id, { scheduledAt: new Date(now + 6 * HOUR).toISOString() }); return; }
    }
    await publishItem(item.id).catch((e) => console.warn(`[Pinterest:${wsId()}] Publish failed (${item.id}):`, e?.message || e));
  } finally {
    publishing.delete(wid);
  }
}

// ── analytics feedback loop ─────────────────────────────────────────────────────────────────
export async function refreshAnalytics(): Promise<{ updated: number; errors: string[] }> {
  const q = loadQueue();
  const errors: string[] = [];
  let updated = 0;
  for (const item of q) {
    if (item.status !== 'published' || item.kind === 'save' || item.sandbox) continue;
    const age = Date.now() - new Date(item.publishedAt || item.createdAt).getTime();
    if (age < 86_400_000 || age > 90 * 86_400_000) continue;
    try {
      let stats: Record<string, number> | null = null;
      if (item.via === 'zernio' && item.remotePostId) stats = await Z.postStats(item.remotePostId);
      else if (item.pinId) stats = await P.pinAnalytics(item.pinId, item.kind === 'video');
      if (!stats) continue;
      // Patch just this pin: the refresh takes minutes and must not overwrite status changes made meanwhile.
      updateItem(item.id, { stats, statsAt: new Date().toISOString() });
      updated++;
      await new Promise((r) => setTimeout(r, 1100)); // Zernio free plan: 60 requests/min
    } catch (e: any) {
      errors.push(`${item.pinId || item.remotePostId}: ${e?.message || e}`);
    }
  }
  capCache.delete(wsId());
  return { updated, errors: errors.slice(0, 10) };
}

export interface TemplateScore { template: string; pins: number; impressions: number; saves: number; outbound: number; score: number }

/** Saves + outbound clicks per 1k impressions, per design template. */
export function templateScores(): TemplateScore[] {
  const agg = new Map<string, TemplateScore>();
  for (const i of loadQueue()) {
    if (i.kind === 'save' || !i.stats) continue;
    const t = agg.get(i.template) || { template: i.template, pins: 0, impressions: 0, saves: 0, outbound: 0, score: 0 };
    t.pins++;
    t.impressions += i.stats.IMPRESSION || 0;
    t.saves += i.stats.SAVE || 0;
    t.outbound += i.stats.OUTBOUND_CLICK || 0;
    agg.set(i.template, t);
  }
  return Array.from(agg.values()).map((t) => ({ ...t, score: t.impressions ? Math.round(((t.saves + 2 * t.outbound) / t.impressions) * 1000 * 10) / 10 : 0 }))
    .sort((a, b) => b.score - a.score);
}

/**
 * Pick templates for a new product: mostly the best performers, but keep exploring (20%) so a
 * template is never written off on too little data.
 */
export function chooseTemplates<T extends string>(all: T[], count: number, seed: number): T[] {
  const scores = templateScores().filter((s) => s.pins >= 3 && (all as string[]).includes(s.template));
  const ranked = scores.length >= 2 ? (scores.map((s) => s.template) as T[]) : [];
  const rest = all.filter((t) => !ranked.includes(t));
  const order: T[] = [];
  const rotation = [...all.slice(seed % all.length), ...all.slice(0, seed % all.length)];
  const explore = seed % 5 === 0;
  for (const t of explore ? rotation : [...ranked, ...rest.sort((a, b) => rotation.indexOf(a) - rotation.indexOf(b))]) {
    if (!order.includes(t)) order.push(t);
  }
  return order.slice(0, Math.max(0, Math.min(count, all.length)));
}
