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
import { PIN_ROOT, readJson, writeJson } from './store';
import { BOARDS, boardByKey } from './brand';
import * as P from './api';

const QUEUE_FILE = path.join(PIN_ROOT, 'queue.json');
const SETTINGS_FILE = path.join(PIN_ROOT, 'settings.json');
const BOARDS_FILE = path.join(PIN_ROOT, 'boards.json');

export type QueueStatus = 'scheduled' | 'publishing' | 'published' | 'failed' | 'paused';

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
}

export interface PinSettings {
  autopublish: boolean;
  timezone: string;
  slots: string[];            // local HH:MM
  weekendSlots: string[];
  minGapMinutes: number;
  dailyCap: number | 'auto';
  accountStart: string;       // ISO date: used for the ramp
  saveToExtraBoards: boolean;
  autopilot: { enabled: boolean; perDay: number; lastRun?: string };
  defaultVideoTemplates: number;
  defaultImageTemplates: number;
}

export const DEFAULT_SETTINGS: PinSettings = {
  autopublish: false,
  timezone: 'America/New_York',
  slots: ['12:15', '15:30', '19:45', '21:15', '22:30'],
  weekendSlots: ['09:30', '11:45', '14:30', '19:30', '21:00'],
  minGapMinutes: 80,
  dailyCap: 'auto',
  accountStart: new Date().toISOString().slice(0, 10),
  saveToExtraBoards: true,
  autopilot: { enabled: false, perDay: 2 },
  defaultVideoTemplates: 2,
  defaultImageTemplates: 2,
};

export function loadSettings(): PinSettings {
  const s = readJson<Partial<PinSettings>>(SETTINGS_FILE, {});
  return { ...DEFAULT_SETTINGS, ...s, autopilot: { ...DEFAULT_SETTINGS.autopilot, ...(s.autopilot || {}) } };
}
export function saveSettings(patch: Partial<PinSettings>): PinSettings {
  const next = { ...loadSettings(), ...patch };
  writeJson(SETTINGS_FILE, next);
  return next;
}

export function loadQueue(): QueueItem[] { return readJson<QueueItem[]>(QUEUE_FILE, []); }
function saveQueue(q: QueueItem[]) { writeJson(QUEUE_FILE, q); }

/** Pins per day by account age: gentle ramp, then steady. */
export function capForToday(s: PinSettings, now = new Date()): number {
  if (typeof s.dailyCap === 'number' && s.dailyCap > 0) return s.dailyCap;
  const age = Math.max(0, (now.getTime() - new Date(s.accountStart).getTime()) / 86_400_000);
  if (age < 14) return 3;
  if (age < 45) return 5;
  if (age < 90) return 7;
  return 10;
}

// ── time-zone helpers (no external deps) ─────────────────────────────────────────────────────
function tzParts(date: Date, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(date)) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, min: +o.minute, wd: o.weekday };
}
function zonedToUtc(y: number, m: number, d: number, h: number, min: number, tz: string): Date {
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

function jitterMinutes(seed: string): number {
  const h = crypto.createHash('md5').update(seed).digest()[0];
  return (h % 17) - 8; // ±8 min so posts don't look robotic
}

/** Next slot that satisfies cap, spacing, product and board rules. */
export function findSlot(q: QueueItem[], opts: { packId: string; boardKey: string; notBefore?: Date; settings?: PinSettings }): Date {
  const s = opts.settings || loadSettings();
  const active = q.filter((i) => i.status !== 'failed' && i.status !== 'paused');
  const start = new Date(Math.max(Date.now() + 5 * 60_000, opts.notBefore?.getTime() || 0));
  for (let dayOffset = 0; dayOffset < 120; dayOffset++) {
    const dayDate = new Date(start.getTime() + dayOffset * 86_400_000);
    const p = tzParts(dayDate, s.timezone);
    const weekend = p.wd === 'Sat' || p.wd === 'Sun';
    const dayKey = localDayKey(dayDate, s.timezone);
    const sameDay = active.filter((i) => localDayKey(new Date(i.scheduledAt), s.timezone) === dayKey && i.kind !== 'save');
    if (sameDay.length >= capForToday(s, dayDate)) continue;
    if (sameDay.filter((i) => i.boardKey === opts.boardKey).length >= 2) continue;
    for (const hhmm of weekend ? s.weekendSlots : s.slots) {
      const [hh, mm] = hhmm.split(':').map(Number);
      const t = zonedToUtc(p.y, p.m, p.d, hh, mm + jitterMinutes(`${opts.packId}${dayKey}${hhmm}`), s.timezone);
      if (t.getTime() < start.getTime()) continue;
      const tooClose = active.some((i) => Math.abs(new Date(i.scheduledAt).getTime() - t.getTime()) < s.minGapMinutes * 60_000);
      if (tooClose) continue;
      const samePackNear = active.some((i) => i.packId === opts.packId && i.kind !== 'save' && Math.abs(new Date(i.scheduledAt).getTime() - t.getTime()) < 2 * 86_400_000);
      if (samePackNear) continue;
      return t;
    }
  }
  return new Date(start.getTime() + 121 * 86_400_000);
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
  const when = input.at ? new Date(input.at) : findSlot(q, { packId: input.packId, boardKey: input.boardKey, settings: s });
  const item: QueueItem = {
    id: crypto.randomBytes(6).toString('hex'),
    packId: input.packId, kind: input.kind, template: input.template, file: input.file, cover: input.cover, coverTime: input.coverTime,
    title: input.title, description: input.description, altText: input.altText, link: input.link, boardKey: input.boardKey,
    scheduledAt: when.toISOString(), status: 'scheduled', attempts: 0, createdAt: new Date().toISOString(),
  };
  q.push(item);
  // Follow-up saves of the same pin to other relevant boards, 3 and 8 days later.
  if (s.saveToExtraBoards) {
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
type BoardMap = Record<string, { id: string; name: string; sandbox: boolean }>;
export function loadBoardMap(): BoardMap { return readJson<BoardMap>(BOARDS_FILE, {}); }

/** Map brand board keys to real Pinterest board ids, creating missing boards. */
export async function ensureBoards(keys: string[]): Promise<BoardMap> {
  const auth = P.loadAuth();
  const map = loadBoardMap();
  const needed = keys.filter((k) => !map[k] || map[k].sandbox !== auth.sandbox);
  if (!needed.length) return map;
  const existing = await P.listBoards();
  for (const key of needed) {
    const def = boardByKey(key);
    if (!def) continue;
    let b = existing.find((x) => x.name.trim().toLowerCase() === def.name.toLowerCase());
    if (!b) {
      b = await P.createBoard(def.name, def.description);
      existing.push(b);
      console.log(`[Pinterest] Created board "${def.name}"`);
    }
    map[key] = { id: b.id, name: b.name, sandbox: auth.sandbox };
  }
  writeJson(BOARDS_FILE, map);
  return map;
}

export async function setupAllBoards(): Promise<BoardMap> {
  return ensureBoards(BOARDS.map((b) => b.key));
}

// ── publishing ───────────────────────────────────────────────────────────────────────────────
let publishing = false;

export async function publishItem(id: string): Promise<QueueItem> {
  const q = loadQueue();
  const item = q.find((x) => x.id === id);
  if (!item) throw new Error('Queue item not found');
  if (item.status === 'published') return item;
  const auth = P.loadAuth();
  if (!auth.accessToken) throw new Error('Pinterest is not connected.');
  updateItem(id, { status: 'publishing', error: undefined });
  try {
    const map = await ensureBoards([item.boardKey]);
    const board = map[item.boardKey];
    if (!board) throw new Error(`Unknown board "${item.boardKey}"`);
    if (item.kind === 'save') {
      const parent = loadQueue().find((x) => x.id === item.parentId);
      if (!parent?.pinId) throw new Error('Original pin is not published yet');
      await P.savePinToBoard(parent.pinId, board.id);
      return updateItem(id, { status: 'published', publishedAt: new Date().toISOString(), pinId: parent.pinId, sandbox: auth.sandbox })!;
    }
    if (!item.file || !fs.existsSync(item.file)) throw new Error('Media file is missing on disk');
    const res = await P.createPin({
      boardId: board.id, title: item.title, description: item.description, link: item.link, altText: item.altText,
      kind: item.kind, filePath: item.file, coverPath: item.cover, coverTime: item.coverTime,
    });
    console.log(`[Pinterest] Published ${item.kind} pin ${res.id} → ${board.name}${auth.sandbox ? ' (sandbox)' : ''}`);
    return updateItem(id, { status: 'published', publishedAt: new Date().toISOString(), pinId: res.id, sandbox: auth.sandbox })!;
  } catch (e: any) {
    const attempts = (item.attempts || 0) + 1;
    const msg = e?.message || String(e);
    const retry = attempts < 3 && !/not connected|missing on disk|Unknown board/i.test(msg);
    const patch: Partial<QueueItem> = retry
      ? { status: 'scheduled', attempts, error: msg, scheduledAt: new Date(Date.now() + attempts * 45 * 60_000).toISOString() }
      : { status: 'failed', attempts, error: msg };
    updateItem(id, patch);
    throw e;
  }
}

/** Background tick: publish whatever is due (one at a time). */
export async function tick(): Promise<void> {
  if (publishing) return;
  const s = loadSettings();
  const auth = P.loadAuth();
  if (!s.autopublish || !auth.accessToken) return;
  const now = Date.now();
  const due = loadQueue()
    .filter((i) => i.status === 'scheduled' && new Date(i.scheduledAt).getTime() <= now)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  if (!due.length) return;
  publishing = true;
  try {
    const item = due[0];
    if (item.kind === 'save') {
      const parent = loadQueue().find((x) => x.id === item.parentId);
      if (!parent || parent.status === 'failed') { updateItem(item.id, { status: 'failed', error: 'original pin failed' }); return; }
      if (parent.status !== 'published') { updateItem(item.id, { scheduledAt: new Date(now + 6 * 3600_000).toISOString() }); return; }
    }
    await publishItem(item.id).catch((e) => console.warn(`[Pinterest] Publish failed (${item.id}):`, e?.message || e));
  } finally {
    publishing = false;
  }
}

// ── analytics feedback loop ─────────────────────────────────────────────────────────────────
export async function refreshAnalytics(): Promise<{ updated: number; errors: string[] }> {
  const q = loadQueue();
  const errors: string[] = [];
  let updated = 0;
  for (const item of q) {
    if (item.status !== 'published' || item.kind === 'save' || !item.pinId || item.sandbox) continue;
    const age = Date.now() - new Date(item.publishedAt || item.createdAt).getTime();
    if (age < 86_400_000 || age > 90 * 86_400_000) continue;
    try {
      item.stats = await P.pinAnalytics(item.pinId, item.kind === 'video');
      item.statsAt = new Date().toISOString();
      updated++;
      await new Promise((r) => setTimeout(r, 400));
    } catch (e: any) {
      errors.push(`${item.pinId}: ${e?.message || e}`);
    }
  }
  saveQueue(q);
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
