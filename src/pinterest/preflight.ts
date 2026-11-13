/**
 * Local preflight: validate a pin BEFORE anything is sent to Zernio/Pinterest.
 *
 * Why: Zernio puts an account into a publishing cooldown after 10 failed posts in an hour (or one
 * spam/abuse failure), and a cooldown also fails every pin already scheduled inside it. Catching bad
 * input locally means a broken file or an over-long title never becomes a failure on the account.
 *
 * Limits (Pinterest via Zernio docs + Pinterest video specs):
 *  video: MP4/MOV, H.264/H.265, 4 s – 15 min, ≤ 2 GB, aspect between 1:2 and 1.91:1
 *  image: JPEG/PNG/WebP/GIF ≤ 32 MB · title ≤ 100 · description ≤ 800 · alt ≤ 500 · link https
 */
import fs from 'fs';
import { spawnSync } from 'child_process';
import ffmpegStatic from 'ffmpeg-static';

const FFMPEG = (ffmpegStatic as unknown as string) || 'ffmpeg';

export interface PreflightInput {
  kind: 'video' | 'image' | 'save';
  file?: string;
  cover?: string;
  title: string;
  description: string;
  altText: string;
  link: string;
}

export interface MediaInfo { durationSec?: number; width?: number; height?: number; codec?: string; pixFmt?: string; bytes: number }

export function probe(file: string): MediaInfo {
  const bytes = fs.statSync(file).size;
  // ffmpeg -i with no output prints stream info to stderr and exits 1; that's expected.
  const r = spawnSync(FFMPEG, ['-hide_banner', '-i', file], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
  const err = `${r.stderr || ''}`;
  const dur = err.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  const vid = err.match(/Video:\s*([a-z0-9]+)[^,]*,\s*([a-z0-9]+)[^,]*,\s*(\d{2,5})x(\d{2,5})/i);
  return {
    bytes,
    durationSec: dur ? Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]) : undefined,
    codec: vid?.[1]?.toLowerCase(),
    pixFmt: vid?.[2]?.toLowerCase(),
    width: vid ? Number(vid[3]) : undefined,
    height: vid ? Number(vid[4]) : undefined,
  };
}

/** Returns a list of problems; empty = safe to send. */
export function preflight(p: PreflightInput): string[] {
  const problems: string[] = [];
  if (!p.title?.trim()) problems.push('title is empty');
  if ((p.title || '').length > 100) problems.push(`title is ${p.title.length} chars (max 100)`);
  if ((p.description || '').length > 800) problems.push(`description is ${p.description.length} chars (max 800)`);
  if ((p.altText || '').length > 500) problems.push(`alt text is ${p.altText.length} chars (max 500)`);
  try {
    const u = new URL(p.link);
    if (u.protocol !== 'https:') problems.push('link must be https');
  } catch { problems.push('link is not a valid URL'); }
  if (p.kind === 'save') return problems;

  if (!p.file || !fs.existsSync(p.file)) { problems.push('media file is missing on disk'); return problems; }
  if (p.kind === 'video') {
    const m = probe(p.file);
    if (m.bytes > 2 * 1024 ** 3) problems.push('video is over 2 GB');
    if (m.bytes < 50_000) problems.push('video file is suspiciously small (render probably failed)');
    if (!m.durationSec) problems.push('could not read video duration (file may be corrupt)');
    else if (m.durationSec < 4) problems.push(`video is ${m.durationSec.toFixed(1)} s (min 4 s)`);
    else if (m.durationSec > 900) problems.push('video is over 15 minutes');
    if (m.codec && !['h264', 'hevc', 'h265'].includes(m.codec)) problems.push(`video codec ${m.codec} (needs H.264)`);
    if (m.pixFmt && !m.pixFmt.startsWith('yuv420p')) problems.push(`pixel format ${m.pixFmt} (needs yuv420p)`);
    if (m.width && m.height) {
      const r = m.width / m.height;
      if (r < 0.5 || r > 1.91) problems.push(`aspect ratio ${m.width}x${m.height} is outside Pinterest's 1:2 – 1.91:1`);
    }
    if (p.cover) {
      if (!fs.existsSync(p.cover)) problems.push('cover image is missing (would fall back to a frame)');
      else if (fs.statSync(p.cover).size > 32 * 1024 ** 2) problems.push('cover image is over 32 MB');
    }
  } else {
    const bytes = fs.statSync(p.file).size;
    if (bytes > 32 * 1024 ** 2) problems.push('image is over 32 MB');
    if (bytes < 10_000) problems.push('image file is suspiciously small');
  }
  return problems;
}
