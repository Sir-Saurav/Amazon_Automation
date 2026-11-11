/**
 * Resilient output-folder handling (File System Access API).
 *
 * The app remembers the user's output folder in IndexedDB across sessions. If that folder
 * (or a group subfolder) is later renamed, moved or deleted, every write throws
 *   NotFoundError: "A requested file or directory could not be found at the time an operation was processed."
 * Previously that happened right after a 5-10 minute render, failing the item, discarding the
 * video and skipping the YouTube upload. These helpers validate handles up front and make
 * saving self-healing: retry in a re-created folder, else fall back to a browser download.
 */
import { downloadFile } from './videoUtils';
import { saveHandle } from './idbUtils';

export const OUTPUT_FOLDER_KEY = 'singleModeOutputFolder';

/** True when the folder still exists and we have (or can get) read/write permission. */
export async function isDirHandleUsable(handle: any, opts: { requestPermission?: boolean } = {}): Promise<boolean> {
  if (!handle || typeof handle.getFileHandle !== 'function') return false;
  try {
    if (typeof handle.queryPermission === 'function') {
      let perm = await handle.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted' && opts.requestPermission && typeof handle.requestPermission === 'function') {
        perm = await handle.requestPermission({ mode: 'readwrite' });
      }
      if (perm !== 'granted') return false;
    }
    // Existence probe: listing throws NotFoundError when the folder was moved/deleted.
    const it = handle.keys();
    await it.next();
    return true;
  } catch {
    return false;
  }
}

/** Forget a saved folder that no longer works so the next session doesn't hit it again. */
export async function forgetSavedOutputFolder(): Promise<void> {
  try { await saveHandle(OUTPUT_FOLDER_KEY, null); } catch {}
}

async function writeFile(dir: any, name: string, data: Blob | string): Promise<void> {
  const fh = await dir.getFileHandle(name, { create: true });
  const writable = await fh.createWritable();
  try {
    await writable.write(data);
    await writable.close();
  } catch (e) {
    try { await writable.abort(); } catch {}
    throw e;
  }
}

export interface SaveFile { name: string; data: Blob | string | null | undefined }

export interface SaveResult {
  savedTo: 'folder' | 'downloads';
  /** The folder that worked (may be a freshly re-created one), or null after falling back. */
  dir: any | null;
  error?: string;
}

/**
 * Save files into `dir`. On failure, try once more in `recreate()` (e.g. the group subfolder
 * re-created inside the base folder). If that also fails, download the files instead.
 * Never throws: the caller can always continue (e.g. to the YouTube upload).
 */
export async function saveFilesSafely(opts: {
  dir: any | null;
  files: SaveFile[];
  recreate?: () => Promise<any | null>;
  downloadPrefix?: string;
}): Promise<SaveResult> {
  const files = opts.files.filter((f): f is { name: string; data: Blob | string } => !!f.data);
  const tryDir = async (dir: any) => {
    if (!(await isDirHandleUsable(dir))) {
      const err: any = new Error('A requested file or directory could not be found at the time an operation was processed.');
      err.name = 'NotFoundError';
      throw err;
    }
    for (const f of files) await writeFile(dir, f.name, f.data);
  };

  let firstError = '';
  if (opts.dir) {
    try {
      await tryDir(opts.dir);
      return { savedTo: 'folder', dir: opts.dir };
    } catch (e: any) {
      firstError = `${e?.name || 'Error'}: ${e?.message || e}`;
      console.warn('[OutputFolder] Save failed, attempting recovery:', firstError);
    }
    if (opts.recreate) {
      try {
        const fresh = await opts.recreate();
        if (fresh) {
          await tryDir(fresh);
          console.log('[OutputFolder] Saved after re-creating the output folder.');
          return { savedTo: 'folder', dir: fresh };
        }
      } catch (e: any) {
        console.warn('[OutputFolder] Recovery folder also failed:', e?.name, e?.message);
      }
    }
  }

  for (const f of files) downloadFile(f.data, `${opts.downloadPrefix || ''}${f.name}`);
  return { savedTo: 'downloads', dir: null, error: firstError || undefined };
}
