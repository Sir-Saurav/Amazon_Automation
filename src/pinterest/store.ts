/** File-system persistence for the Pinterest studio (everything under data/pinterest/). */
import fs from 'fs';
import path from 'path';

export const PIN_ROOT = path.resolve(process.cwd(), 'data', 'pinterest');
export const PRODUCTS_DIR = path.join(PIN_ROOT, 'products');
export const MUSIC_DIR = path.resolve(process.cwd(), 'channel_assets', 'bellebliss', 'music');
export const BRAND_DIR = path.join(PIN_ROOT, 'brand');

for (const d of [PIN_ROOT, PRODUCTS_DIR, MUSIC_DIR, BRAND_DIR]) {
  try { fs.mkdirSync(d, { recursive: true }); } catch { /* ignore */ }
}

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
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

export function slugify(s: string, max = 48): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max) || 'product';
}

export function productDir(id: string): string {
  const d = path.join(PRODUCTS_DIR, id.replace(/[^a-zA-Z0-9_-]/g, '_'));
  fs.mkdirSync(d, { recursive: true });
  return d;
}

/** Resolve a client-supplied relative path, refusing anything outside data/pinterest/. */
export function safeResolve(rel: string): string | null {
  const abs = path.resolve(PIN_ROOT, String(rel || '').replace(/^[\\/]+/, ''));
  if (!abs.startsWith(PIN_ROOT + path.sep) || !fs.existsSync(abs)) return null;
  return abs;
}

/** Path relative to data/pinterest/ that the UI can request back via /api/pinterest/file. */
export function publicRel(abs: string): string {
  return path.relative(PIN_ROOT, abs).split(path.sep).join('/');
}
