/**
 * Voiceover for Pinterest videos: warm female narration, one line per scene.
 *
 * Uses the app's own Edge neural TTS route (/api/tts, same speech prep and loudness polish as the
 * YouTube videos), restricted to female voices for the fallback chain. Each line is cached by
 * (voice + text) so re-renders and other designs of the same product don't re-synthesize, and its
 * exact length is measured so scenes can be timed to the voice.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import axios from 'axios';
import { probe } from './preflight';
import { ws } from './store';

export const FEMALE_VOICES = [
  { id: 'en-US-AvaMultilingualNeural', label: 'Ava (US): warm, caring, very natural', default: true },
  { id: 'en-US-EmmaMultilingualNeural', label: 'Emma (US): bright, friendly, conversational' },
  { id: 'en-US-JennyNeural', label: 'Jenny (US): soft and gentle' },
  { id: 'en-US-AriaNeural', label: 'Aria (US): upbeat and confident' },
  { id: 'en-GB-SoniaNeural', label: 'Sonia (UK): elegant, polished British' },
];
export const DEFAULT_VOICE = FEMALE_VOICES[0].id;
const FEMALE_IDS = FEMALE_VOICES.map((v) => v.id);

export interface VoiceClip { text: string; file: string | null; seconds: number | null }

export async function synthLine(text: string, voice: string, cacheDir: string, port: number): Promise<VoiceClip> {
  const clean = String(text || '').trim();
  if (!clean) return { text: clean, file: null, seconds: null };
  fs.mkdirSync(cacheDir, { recursive: true });
  // Allowed voices come from the brand workspace (BelleBliss: female only; Gadget Space: its own list).
  const allowed = ws().voices?.length ? ws().voices! : FEMALE_IDS;
  const v = allowed.includes(voice) ? voice : allowed[0];
  const key = crypto.createHash('sha1').update(`${v}|${clean}`).digest('hex').slice(0, 16);
  const file = path.join(cacheDir, `vo_${key}.mp3`);
  if (!fs.existsSync(file) || fs.statSync(file).size < 2000) {
    const r = await axios.post(`http://127.0.0.1:${port}/api/tts`, {
      text: clean, voice: v, fallbackVoices: [v, ...allowed.filter((x) => x !== v)],
    }, { responseType: 'arraybuffer', timeout: 180_000, validateStatus: () => true });
    if (r.status !== 200) {
      let msg = `HTTP ${r.status}`;
      try { msg = JSON.parse(Buffer.from(r.data).toString()).error || msg; } catch { /* binary */ }
      throw new Error(`Voiceover failed: ${msg}`);
    }
    fs.writeFileSync(file, Buffer.from(r.data));
  }
  const seconds = probe(file).durationSec ?? null;
  return { text: clean, file, seconds };
}

/** Synthesize every scene line (sequentially: the TTS service dislikes bursts). Failed lines are silent. */
export async function synthScript(lines: string[], voice: string, cacheDir: string, port: number, warn: (m: string) => void): Promise<VoiceClip[]> {
  const out: VoiceClip[] = [];
  for (const line of lines) {
    try {
      out.push(await synthLine(line, voice, cacheDir, port));
    } catch (e: any) {
      warn(`${e?.message || e} (line: "${line.slice(0, 60)}")`);
      out.push({ text: line, file: null, seconds: null });
    }
  }
  return out;
}
