/**
 * File-system persistence for the Pinterest studios.
 *
 * Two brands share one engine (scheduler, Zernio client, renderer). Each brand is a WORKSPACE with
 * its own data folder, Zernio key/account, boards and music. The active workspace travels with the
 * request / background tick through AsyncLocalStorage, so shared code reads `ws()` instead of
 * module constants and BelleBliss and Gadget Space never see each other's queue.
 *
 *   bellebliss  → data/pinterest/          (the default: anything run outside a workspace)
 *   gadgetspace → data/pinterest_gadget/
 */
import fs from 'fs';
import path from 'path';
import { AsyncLocalStorage } from 'async_hooks';
import { BOARDS as BELLE_BOARDS } from './brand';

/** Shared caches (fonts, music beds) live in the BelleBliss folder for both brands. */
export const PIN_ROOT = path.resolve(process.cwd(), 'data', 'pinterest');
export const PRODUCTS_DIR = path.join(PIN_ROOT, 'products');
export const MUSIC_DIR = path.resolve(process.cwd(), 'channel_assets', 'bellebliss', 'music');
export const BRAND_DIR = path.join(PIN_ROOT, 'brand');

export interface WorkspaceBoard { key: string; name: string; description: string; match: string[]; months?: number[] }

export interface Workspace {
  id: 'bellebliss' | 'gadgetspace';
  label: string;
  root: string;
  musicDir: string;
  /** .env variable holding this workspace's Zernio API key (each brand is its own Zernio login). */
  zernioKeyEnv: string;
  /** Prefix for Zernio idempotency keys and post tags. */
  tag: string;
  /** Board architecture the scheduler maps to real Pinterest boards. */
  boards: WorkspaceBoard[];
  /** Voices the voiceover may fall back to (BelleBliss is female-only; tech allows both). */
  voices?: string[];
}

const als = new AsyncLocalStorage<Workspace>();

export const BELLEBLISS_WS: Workspace = {
  id: 'bellebliss', label: 'BelleBliss Fashions', root: PIN_ROOT, musicDir: MUSIC_DIR,
  zernioKeyEnv: 'ZERNIO_API_KEY', tag: 'bellebliss', boards: BELLE_BOARDS,
};
let defaultWs: Workspace | null = BELLEBLISS_WS;

/** BelleBliss registers itself as the default so legacy code paths (no workspace) keep working. */
export function setDefaultWorkspace(w: Workspace): void { defaultWs = w; ensureDirs(w); }

export function ws(): Workspace {
  const w = als.getStore() || defaultWs;
  if (!w) throw new Error('Pinterest workspace not initialised');
  return w;
}
export function wsId(): Workspace['id'] { return (als.getStore() || defaultWs)?.id || 'bellebliss'; }

/** Run fn (and everything it awaits) inside a brand workspace. */
export function runInWorkspace<T>(w: Workspace, fn: () => T): T { ensureDirs(w); return als.run(w, fn); }

/** Express middleware: every request under this router runs in the workspace. */
export function workspaceMiddleware(w: Workspace) {
  return (_req: unknown, _res: unknown, next: () => void) => { ensureDirs(w); als.run(w, next); };
}

const made = new Set<string>();
function ensureDirs(w: Workspace) {
  if (made.has(w.id)) return;
  for (const d of [w.root, path.join(w.root, 'products'), path.join(w.root, 'brand'), w.musicDir]) {
    try { fs.mkdirSync(d, { recursive: true }); } catch { /* ignore */ }
  }
  made.add(w.id);
}

for (const d of [PIN_ROOT, PRODUCTS_DIR, MUSIC_DIR, BRAND_DIR]) {
  try { fs.mkdirSync(d, { recursive: true }); } catch { /* ignore */ }
}

/** Per-workspace folders. */
export const wsRoot = () => (als.getStore() || defaultWs)?.root || PIN_ROOT;
export const wsProductsDir = () => path.join(wsRoot(), 'products');
export const wsBrandDir = () => path.join(wsRoot(), 'brand');
export const wsMusicDir = () => (als.getStore() || defaultWs)?.musicDir || MUSIC_DIR;
export const wsFile = (name: string) => path.join(wsRoot(), name);

export function readJson<T>(file: string, fallback: T): T {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

/** Atomic write (temp file + rename) so a crash never leaves half a queue file. */
export function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

export function slugify(s: string, max = 48): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max) || 'product';
}

export function productDir(id: string): string {
  const d = path.join(wsProductsDir(), id.replace(/[^a-zA-Z0-9_-]/g, '_'));
  fs.mkdirSync(d, { recursive: true });
  return d;
}

/** Resolve a client-supplied relative path, refusing anything outside the workspace folder. */
export function safeResolve(rel: string): string | null {
  const root = wsRoot();
  const abs = path.resolve(root, String(rel || '').replace(/^[\\/]+/, ''));
  if (!abs.startsWith(root + path.sep) || !fs.existsSync(abs)) return null;
  return abs;
}

/** Path relative to the workspace folder that the UI can request back via <base>/file. */
export function publicRel(abs: string): string {
  return path.relative(wsRoot(), abs).split(path.sep).join('/');
}
