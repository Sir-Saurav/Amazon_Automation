import 'dotenv/config';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import axios from 'axios';
import * as cheerio from 'cheerio';
import path from 'path';
import { exec, spawn, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import ffmpegPath from 'ffmpeg-static';


// ═══════════════════════════════════════════════════════════════════════════
// EDGE TTS — NATURAL AI VOICE SYNTHESIS ENGINE
// Uses Microsoft Edge Read-Aloud Neural TTS via Python CLI.
// Priority 1: en-GB-RyanNeural (Rich, natural, conversational British male)
// ═══════════════════════════════════════════════════════════════════════════

export const CURATED_VOICES = [
  { id: 'en-GB-RyanNeural', name: 'Ryan (British Male — Rich, Engaging & Natural)', gender: 'Male', region: 'UK' },
  { id: 'en-US-LiamNeural', name: 'Liam (US Male — Warm & Conversational)', gender: 'Male', region: 'US' },
  { id: 'en-US-AndrewMultilingualNeural', name: 'Andrew (US Male — Expressive & Multilingual)', gender: 'Male', region: 'US' },
  { id: 'en-US-SteffanNeural', name: 'Steffan (US Male — Upbeat & Clear Reviewer)', gender: 'Male', region: 'US' },
  { id: 'en-US-AndrewNeural', name: 'Andrew Standard (US Male — Authoritative Tech)', gender: 'Male', region: 'US' },
  { id: 'en-US-BrianMultilingualNeural', name: 'Brian (US Male — Smooth Tech & Modern)', gender: 'Male', region: 'US' },
  { id: 'en-US-AvaNeural', name: 'Ava (US Female — Professional & Crisp)', gender: 'Female', region: 'US' },
  { id: 'en-US-EmmaNeural', name: 'Emma (US Female — Friendly & Enthusiastic)', gender: 'Female', region: 'US' },
  { id: 'en-GB-SoniaNeural', name: 'Sonia (British Female — Elegant & Polished)', gender: 'Female', region: 'UK' },
  { id: 'en-US-GuyNeural', name: 'Guy (US Male — Energetic Commercial)', gender: 'Male', region: 'US' },
];

const EDGE_TTS_VOICES = CURATED_VOICES.map(v => v.id);

// ── Per-session TTS voice circuit-breaker ────────────────────────────────────
// If a voice fails during this server session it is skipped immediately on the
// next TTS call instead of burning several seconds on a guaranteed-failing retry.
const ttsVoiceCircuitBreaker = new Map<string, { failedAt: number }>();
// 60 seconds cooldown — after a transient failure the voice gets a fresh chance quickly.
// Eric (Priority #1) benefits most from this: if it hiccups it retries within 1 minute.
const TTS_VOICE_COOLDOWN_MS = 60 * 1000;

function isTtsVoiceAvailable(voice: string): boolean {
  const entry = ttsVoiceCircuitBreaker.get(voice);
  if (!entry) return true;
  return Date.now() - entry.failedAt > TTS_VOICE_COOLDOWN_MS;
}

// ── Chunking constants ────────────────────────────────────────────────────────
// edge_tts synthesises text via the Microsoft TTS API in real-time. For long
// scripts (>1500 chars) the API call takes longer than our 25-second kill timer.
// Solution: split text into sentence-aware chunks ≤ MAX_TTS_CHUNK_CHARS, generate
// each chunk separately (3-10s each), then concatenate with ffmpeg stream-copy.
// This makes a 6000-char script take ~4 chunks × ~6s = ~24s instead of timing out.
const MAX_TTS_CHUNK_CHARS = 1400; // ~200-220 words — reliably finishes in <20s

/**
 * Split text into sentence-boundary-aware chunks of ≤ MAX_TTS_CHUNK_CHARS chars.
 * Never cuts mid-sentence. If a single sentence exceeds the limit it becomes
 * its own chunk (edge_tts handles it; worst case it hits the kill timer alone).
 */
function chunkText(text: string): string[] {
  const trimmed = text.trim();
  if (trimmed.length <= MAX_TTS_CHUNK_CHARS) return [trimmed];

  const chunks: string[] = [];
  // Match sentence-ending runs (handles "..." ellipsis, multiple punctuation, etc.)
  const sentences = trimmed.match(/[^.!?\u2026]+(?:[.!?\u2026]+\s*|$)/g) ?? [trimmed];
  let current = '';

  for (const sentence of sentences) {
    if (current.length > 0 && (current + sentence).length > MAX_TTS_CHUNK_CHARS) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current += sentence;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.length > 0 ? chunks : [trimmed];
}

/**
 * Concatenate multiple stereo MP3 Buffers into a single seamless MP3.
 * Uses ffmpeg concat demuxer with -c copy (stream copy — no re-encode).
 * This is near-instant regardless of total audio length.
 */
async function concatenateMp3Chunks(chunks: Buffer[]): Promise<Buffer> {
  if (chunks.length === 1) return chunks[0];

  const tag = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const tmpDir = os.tmpdir();
  const chunkFiles: string[] = [];

  for (let i = 0; i < chunks.length; i++) {
    const f = path.join(tmpDir, `tts_part_${tag}_${i}.mp3`);
    fs.writeFileSync(f, chunks[i]);
    chunkFiles.push(f);
  }

  // ffmpeg concat list — use forward slashes so ffmpeg parses it correctly on Windows
  const listFile = path.join(tmpDir, `tts_list_${tag}.txt`);
  fs.writeFileSync(listFile, chunkFiles.map(f => `file '${f.replace(/\\/g, '/')}'`).join('\n'));

  const outFile = path.join(tmpDir, `tts_joined_${tag}.mp3`);

  const cleanup = () => {
    chunkFiles.forEach(f => fs.unlink(f, () => {}));
    fs.unlink(listFile, () => {});
  };

  return new Promise((resolve, reject) => {
    // -f concat -safe 0 -i list.txt -c copy  →  stream-copy, no re-encode, very fast
    const args = ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', outFile];
    const proc = spawn(getFfmpegCommand(), args);
    const stderr: string[] = [];
    let settled = false;

    const killTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { proc.kill('SIGKILL'); } catch (_) {}
      cleanup();
      fs.unlink(outFile, () => {});
      reject(new Error('ffmpeg concat timed out after 30s'));
    }, 30_000);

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
 * Convert a mono MP3 buffer to a stereo MP3 using ffmpeg.
 * Edge TTS always outputs mono audio. This ensures the final MP3
 * has 2 real stereo channels so MediaRecorder encodes it as stereo.
 */
async function convertToStereoMp3(monoBuffer: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const tag = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const inFile  = path.join(os.tmpdir(), `tts_mono_${tag}.mp3`);
    const outFile = path.join(os.tmpdir(), `tts_stereo_${tag}.mp3`);

    fs.writeFileSync(inFile, monoBuffer);

    // PERFORMANCE: Use the fastest possible ffmpeg stereo conversion.
    // -af "pan=stereo|c0=c0|c1=c0" duplicates the mono channel to both L+R.
    // -c:a libmp3lame -q:a 3        → VBR ~170kbps, fast encode, great quality.
    // -ar 44100 -ac 2               → browser-standard sample rate, true stereo.
    // We do NOT use "-b:a 192k" CBR because VBR (-q:a 3) is equally fast and
    // avoids the multi-pass bitrate estimation that was causing extra latency.
    const ffmpegArgs = [
      '-y',
      '-i', inFile,
      '-af', 'pan=stereo|c0=c0|c1=c0',
      '-ar', '44100',
      '-ac', '2',
      '-c:a', 'libmp3lame',
      '-q:a', '3',           // VBR quality ~170kbps — fast, no bitrate estimation pass
      outFile,
    ];

    // Hard timeout: ffmpeg should never take more than 15s for a voice clip
    const proc = spawn(getFfmpegCommand(), ffmpegArgs);
    const stderr: string[] = [];
    let settled = false;

    const killTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { proc.kill('SIGKILL'); } catch (_) {}
      fs.unlink(inFile,  () => {});
      fs.unlink(outFile, () => {});
      reject(new Error('ffmpeg stereo conversion timed out after 15s'));
    }, 15_000);

    proc.stderr.on('data', (d: Buffer) => stderr.push(d.toString()));

    proc.on('close', (code) => {
      clearTimeout(killTimer);
      if (settled) return;
      settled = true;
      // Always clean up input temp file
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

// Hard wall-clock timeout (ms) for one edge-tts Python call.
// NOTE: Node.js spawn() 'timeout' option is silently ignored on Windows.
// We enforce the timeout manually with SIGKILL so the process is always reaped.
//
// ⚡ PERFORMANCE: 25 seconds is plenty for the Microsoft TTS API to respond.
// The old 90-second value meant a single hanging voice attempt would block the
// entire pipeline for 1.5 minutes before trying the next voice. With 25s, a
// bad voice is detected and skipped in under half a minute, and Eric (Priority 1)
// almost always succeeds well within this window on a normal connection.
const EDGE_TTS_PROCESS_TIMEOUT_MS = 45_000; // 45 seconds per voice attempt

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
        _cachedPythonInvocation = cand;
        return cand;
      }
    } catch {}
  }

  _cachedPythonInvocation = process.platform === 'win32' ? { command: 'python', prefix: [] } : { command: 'python3', prefix: [] };
  return _cachedPythonInvocation;
}

async function _edgeTTSRequest(text: string, voice: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // Use Python edge-tts CLI — far more reliable than msedge-tts Node package.
    // Writes mono MP3 to a temp file then reads it back as a Buffer.
    const tmpFile = path.join(os.tmpdir(), `tts_${Date.now()}_${Math.random().toString(36).slice(2)}.mp3`);

    const python = getPythonInvocation();
    const args = [
      ...python.prefix,
      '-m', 'edge_tts',
      '--voice', voice,
      '--text', text,
      '--write-media', tmpFile,
    ];

    // Do NOT pass { timeout } — it is ignored by Node.js on Windows.
    // Instead we set up a manual kill timer below.
    const proc = spawn(python.command, args);
    const stderr: string[] = [];
    let settled = false;

    // ── Hard kill timer ─────────────────────────────────────────────────────
    // If Python edge-tts hangs (network issue, Microsoft server throttle, etc.)
    // this guarantees the child is killed and the promise is rejected within
    // EDGE_TTS_PROCESS_TIMEOUT_MS milliseconds — no more 30-minute hangs.
    const killTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        proc.kill('SIGKILL'); // Force-kill immediately; 'SIGTERM' can be ignored
      } catch (_) {}
      fs.unlink(tmpFile, () => {});
      reject(new Error(
        `Edge TTS: timed out after ${EDGE_TTS_PROCESS_TIMEOUT_MS / 1000}s for voice "${voice}" — process killed`
      ));
    }, EDGE_TTS_PROCESS_TIMEOUT_MS);

    proc.stderr.on('data', (d: Buffer) => stderr.push(d.toString()));

    proc.on('close', async (code) => {
      clearTimeout(killTimer);
      if (settled) return; // already rejected by kill timer
      settled = true;

      if (code !== 0) {
        fs.unlink(tmpFile, () => {});
        const errMsg = stderr.join('').trim() || `exit code ${code}`;
        return reject(new Error(`Edge TTS (python): ${errMsg}`));
      }
      try {
        const monoAudio = fs.readFileSync(tmpFile);
        fs.unlink(tmpFile, () => {}); // async cleanup, fire & forget
        if (monoAudio.length < 200) {
          return reject(new Error(`Edge TTS: audio too small (${monoAudio.length} bytes) for voice ${voice}`));
        }
        // Convert mono MP3 → stereo MP3 so the browser records true stereo
        const stereoAudio = await convertToStereoMp3(monoAudio);
        resolve(stereoAudio);
      } catch (err: any) {
        reject(new Error(`Edge TTS stereo conversion: ${err.message}`));
      }
    });

    proc.on('error', (err) => {
      clearTimeout(killTimer);
      if (settled) return;
      settled = true;
      fs.unlink(tmpFile, () => {});
      reject(new Error(`Edge TTS: failed to spawn ${python.command} — ${err.message}`));
    });
  });
}

/**
 * Generate Edge TTS audio for arbitrarily long text.
 *
 * CHUNKING STRATEGY (fixes 6000+ char timeouts):
 *   1. Split text into sentence-aware chunks of ≤ MAX_TTS_CHUNK_CHARS.
 *   2. Pick ONE voice for the entire script (Eric first).
 *   3. Generate audio for each chunk with that voice (each chunk finishes in 3-15s).
 *   4. Concatenate all chunk MP3s into one seamless file via ffmpeg stream-copy.
 *   5. If any chunk fails with the current voice, fall through to the next voice
 *      and regenerate ALL chunks — ensures a consistent voice throughout.
 */
async function generateEdgeTTS(text: string, preferredVoice?: string): Promise<Buffer> {
  if (!text || !text.trim()) {
    throw new Error('Edge TTS: refusing to synthesise empty text');
  }

  // ── Split into chunks ──────────────────────────────────────────────────────
  const chunks = chunkText(text.trim());
  console.log(`Edge TTS: ${chunks.length} chunk(s) | total ${text.length} chars | ~${chunks.map(c=>c.length).join('+')} chars`);

  // ── Build ordered voice queue (Ryan always #1) ────────────────────────────
  const PRIMARY = EDGE_TTS_VOICES[0]; // en-GB-RyanNeural
  const voiceQueue: string[] = [PRIMARY];
  if (preferredVoice && preferredVoice !== PRIMARY && EDGE_TTS_VOICES.includes(preferredVoice)) {
    voiceQueue.push(preferredVoice);
  }
  for (const v of EDGE_TTS_VOICES) {
    if (!voiceQueue.includes(v)) voiceQueue.push(v);
  }

  // ── Try each voice; use it for ALL chunks before falling through ──────────
  const globalErrors: string[] = [];

  for (const voice of voiceQueue) {
    // Circuit breaker check — with primary voice (Ryan) exemption
    if (!isTtsVoiceAvailable(voice)) {
      if (voice === PRIMARY) {
        console.log(`Edge TTS: Ryan is on cooldown — resetting and retrying immediately`);
        ttsVoiceCircuitBreaker.delete(PRIMARY);
      } else {
        console.log(`Edge TTS: skipping "${voice}" (circuit breaker active)`);
        globalErrors.push(`${voice}: skipped by circuit breaker`);
        continue;
      }
    }

    console.log(`Edge TTS: trying voice "${voice}" for ${chunks.length} chunk(s)`);
    const chunkBuffers: Buffer[] = [];
    let voiceFailed = false;

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      try {
        console.log(`Edge TTS: chunk ${i + 1}/${chunks.length} | "${voice}" | ${chunk.length} chars`);
        const audio = await _edgeTTSRequest(chunk, voice);
        chunkBuffers.push(audio);
      } catch (err: any) {
        const msg = err?.message || String(err);
        console.warn(`Edge TTS: "${voice}" failed on chunk ${i + 1}/${chunks.length} — ${msg}`);
        globalErrors.push(`${voice} chunk ${i + 1}: ${msg}`);
        ttsVoiceCircuitBreaker.set(voice, { failedAt: Date.now() });
        voiceFailed = true;
        break; // Try next voice from scratch
      }
    }

    if (!voiceFailed) {
      // All chunks succeeded — concatenate and return
      console.log(`Edge TTS: ✓ all ${chunks.length} chunk(s) done with "${voice}" — concatenating...`);
      const finalAudio = await concatenateMp3Chunks(chunkBuffers);
      console.log(`Edge TTS: ✓ final audio ${finalAudio.length} bytes`);
      return finalAudio;
    }
  }

  throw new Error(`Edge TTS: all voices exhausted. Errors: ${globalErrors.join(' | ')}`);
}


// ── Circuit Breaker for AI provider failover ──
// Remembers which providers recently failed to avoid wasting time retrying them
// on every single AI call within the same server session.
const providerCircuitBreaker = new Map<string, { failedAt: number; statusCode: number }>();

function isProviderAvailable(name: string): boolean {
  const entry = providerCircuitBreaker.get(name);
  if (!entry) return true;
  const elapsed = Date.now() - entry.failedAt;
  // 404/401/403: configuration/auth errors — skip for 10 minutes
  if ([401, 403, 404].includes(entry.statusCode)) {
    return elapsed > 600_000;
  }
  // 429: rate limit — skip for 60 seconds
  if (entry.statusCode === 429) {
    return elapsed > 60_000;
  }
  // Other errors: skip for 15 seconds
  return elapsed > 15_000;
}

// ── AI providers: Gemini → Cerebras → Mistral → OpenRouter → Groq → Ollama ─────────
type AiProviderConfig = {
  name: string;
  url: string;
  key: string;
  model: string;
  maxTokens: number;
  extraHeaders?: Record<string, string>;
};

/** Failover order when a provider errors (matches user preference). */
const AI_PROVIDER_PRIORITY = [
  'gemini-2.0-flash',
  'gemini-1.5-flash',
  'cerebras',
  'mistral',
  'openrouter',
  'groq',
  'gemini-1.5-pro',
  'deepseek',
  'sambanova',
  'cloudflare',
  'gemini-2.0-flash-lite',
] as const;

function getCloudflareApiKey(): string {
  return (
    process.env.CLOUDFLARE_API_KEY ||
    process.env.CLOUDAFRE_API_KEY ||
    process.env.CLOUDAFLARE_API_KEY ||
    ''
  );
}

function buildAiProviders(): AiProviderConfig[] {
  const geminiUrl = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
  const cfAccountId = process.env.CLOUDFLARE_ACCOUNT_ID || '';
  const cfKey = getCloudflareApiKey();
  const cfModel =
    process.env.CLOUDFLARE_AI_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

  const list: AiProviderConfig[] = [
    {
      name: 'gemini-2.0-flash',
      url: geminiUrl,
      key: process.env.GEMINI_API_KEY || '',
      model: 'gemini-2.0-flash',
      maxTokens: 8192,
    },
    {
      name: 'gemini-1.5-flash',
      url: geminiUrl,
      key: process.env.GEMINI_API_KEY || '',
      model: 'gemini-1.5-flash-latest',
      maxTokens: 8192,
    },
    {
      name: 'gemini-1.5-pro',
      url: geminiUrl,
      key: process.env.GEMINI_API_KEY || '',
      model: 'gemini-1.5-pro-latest',
      maxTokens: 8192,
    },
    {
      name: 'gemini-2.0-flash-lite',
      url: geminiUrl,
      key: process.env.GEMINI_API_KEY || '',
      model: 'gemini-2.0-flash-lite',
      maxTokens: 8192,
    },
    {
      name: 'cerebras',
      url: 'https://api.cerebras.ai/v1/chat/completions',
      key: process.env.CEREBRAS_API_KEY || '',
      model: process.env.CEREBRAS_MODEL || 'llama-3.3-70b',
      maxTokens: 8192,
    },
    {
      name: 'mistral',
      url: 'https://api.mistral.ai/v1/chat/completions',
      key: process.env.MISTRAL_API_KEY || '',
      model: process.env.MISTRAL_MODEL || 'mistral-small-latest',
      maxTokens: 8192,
    },
    {
      name: 'openrouter',
      url: 'https://openrouter.ai/api/v1/chat/completions',
      key: process.env.OPENROUTER_API_KEY || '',
      model: process.env.OPENROUTER_MODEL || 'google/gemini-2.0-flash-001',
      maxTokens: 8192,
      extraHeaders: {
        'HTTP-Referer': 'http://localhost:4000',
        'X-Title': 'Amazon Machine',
      },
    },
    {
      name: 'groq',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      key: process.env.GROQ_API_KEY || '',
      model: 'llama-3.3-70b-versatile',
      maxTokens: 2048,
    },
    {
      name: 'deepseek',
      url: 'https://api.deepseek.com/chat/completions',
      key: process.env.DEEPSEEK_API_KEY || '',
      model: 'deepseek-chat',
      maxTokens: 8192,
    },
    {
      name: 'sambanova',
      url: 'https://api.sambanova.ai/v1/chat/completions',
      key: process.env.SAMBANOVA_API_KEY || '',
      model: 'Meta-Llama-3.3-70B-Instruct',
      maxTokens: 8192,
    },
  ];

  if (cfAccountId && cfKey) {
    list.push({
      name: 'cloudflare',
      url: `https://api.cloudflare.com/client/v4/accounts/${cfAccountId}/ai/v1/chat/completions`,
      key: cfKey,
      model: cfModel,
      maxTokens: 8192,
    });
  } else if (cfKey && !cfAccountId) {
    console.warn(
      'AI: CLOUDFLARE_API_KEY is set but CLOUDFLARE_ACCOUNT_ID is missing — Cloudflare Workers AI disabled.',
    );
  }

  return list.filter((p) => p.key && p.key !== 'YOUR_API_KEY' && !p.key.includes('YOUR_'));
}

function orderAiProviders(
  requested: string | undefined,
  providers: AiProviderConfig[],
): AiProviderConfig[] {
  const ordered: AiProviderConfig[] = [];

  if (requested) {
    const match = providers.find((p) => p.name === requested || p.model === requested);
    if (match) ordered.push(match);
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
  
  app.get('/api/ping', (req, res) => {
    res.json({ status: 'ok', timestamp: Date.now() });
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
  // ── /api/tts — Edge TTS with chunked generation + voice fallback ──────────
  // Contract:
  //   • POST { "text": "...", "voice": "en-GB-RyanNeural" (optional) }
  //   • Voice priority: Ryan (#1) → Liam → AndrewMultilingual → Steffan → Andrew → BrianMultilingual
  //   • Long texts are split into ≤1400-char sentence-aware chunks automatically
  //   • Each chunk is synthesised with a 25s kill timer (chunks finish in 3-15s)
  //   • All chunks are concatenated with ffmpeg stream-copy into one seamless MP3
  //   • Returns audio/mpeg (MP3) binary
  //   • Hard 500 error only if ALL voices fail on ALL chunks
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
      const { text, voice } = req.body;

      if (!text || !String(text).trim()) {
        clearTimeout(routeTimer);
        return res.status(400).json({ error: 'text is required and must not be empty' });
      }

      // Ryan (en-GB-RyanNeural) is always tried first — it's Priority #1.
      // If the caller explicitly requests a different valid voice it is honoured
      // BUT Ryan is still prepended at position 0 inside generateEdgeTTS so it
      // is always tried first regardless of what the client sends.
      const preferredVoice = EDGE_TTS_VOICES.includes(voice) ? voice : EDGE_TTS_VOICES[0]; // Ryan
      console.log(`TTS: Edge TTS preferred="${preferredVoice}" (Ryan always first) | ${String(text).length} chars`);

      const audioBuffer = await generateEdgeTTS(String(text), preferredVoice);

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
      ];
      if (!allowedImageHosts.some(host => parsedImageUrl.hostname === host || parsedImageUrl.hostname.endsWith(`.${host}`))) {
        return res.status(403).send('Image host is not allowed');
      }

      // ── HIGH-QUALITY UPGRADE ──────────────────────────────────────────────────
      // Amazon image URLs embed quality modifiers like ._AC_SX466_ or ._SL300_.
      // Strip ALL modifiers first, then inject ._SL1500_ to force the largest
      // available JPEG (typically 1500×1500px). If that fails, we fall back to
      // the modifier-stripped URL (still better than the thumbnail).
      //
      // ⚠️  CRITICAL: the character class MUST NOT include '.' (dot).
      //     [A-Z0-9_,.]  with the /i flag matches lowercase letters too, so it
      //     greedily eats '.jpg', leaving a bare extensionless URL → Amazon 400.
      //     [A-Z0-9_,]   (no dot) stops correctly at the extension boundary.
      const upgradeToHighRes = (url: string): string => {
        const isAmazonCdn =
          url.includes('media-amazon.com') ||
          url.includes('images-amazon.com') ||
          url.includes('ssl-images-amazon');

        // Step 1: Strip ALL chained modifier blocks (global flag removes every one).
        // Amazon modifiers: ._AC_SX466_  ._SL1500_  ._CR0,0,800,800_  etc.
        // They never contain a raw dot, so [A-Z0-9_,] is the correct boundary.
        let stripped = url.replace(/\._[A-Z0-9_,]+/gi, '');

        if (!isAmazonCdn) return stripped;

        // Step 2: Inject ._SL1500_ — two cases:
        //  a) URL has a recognised image extension → inject before it.
        //  b) Extensionless Amazon CDN URL (some product images have no extension)
        //     → append ._SL1500_.jpg so Amazon serves the HQ JPEG.
        if (/\.[a-z]{2,4}(\?|$)/i.test(stripped)) {
          return stripped.replace(/(\.[a-z]{2,4})(\?|$)/i, '._SL1500_$1$2');
        } else {
          return stripped + '._SL1500_.jpg';
        }
      };

      const highResUrl = upgradeToHighRes(imageUrl);
      console.log('Proxying image (HQ):', highResUrl);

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

      // Final fallback: different UA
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

  app.post('/api/stock-video', async (req, res) => {
    try {
      const { keyword, type = 'video' } = req.body;
      const PEXELS_KEY = process.env.PEXELS_API_KEY;
      
      const FALLBACK_VIDEO = 'https://videos.pexels.com/video-files/3129957/3129957-uhd_2560_1440_30fps.mp4';
      const FALLBACK_IMAGE = 'https://images.pexels.com/photos/3183150/pexels-photo-3183150.jpeg';
      
      if (!PEXELS_KEY || PEXELS_KEY === 'YOUR_PEXELS_API_KEY') {
        return res.json(type === 'video' ? { videoUrl: FALLBACK_VIDEO } : { imageUrl: FALLBACK_IMAGE });
      }

      if (type === 'image') {
        const pexelsRes = await axios.get(`https://api.pexels.com/v1/search?query=${keyword || 'product'}&per_page=1&orientation=landscape`, {
          headers: { Authorization: PEXELS_KEY },
          timeout: 10000
        });
        const photo = pexelsRes.data.photos?.[0];
        return res.json({ imageUrl: photo?.src?.large2x || FALLBACK_IMAGE });
      }

      const pexelsRes = await axios.get(`https://api.pexels.com/videos/search?query=${keyword || 'technology'}&per_page=1&orientation=landscape`, {
        headers: { Authorization: PEXELS_KEY },
        timeout: 10000
      });

      const video = pexelsRes.data.videos?.[0];
      if (!video) {
        return res.json({ videoUrl: FALLBACK_VIDEO });
      }

      const videoUrl = video.video_files.find((f: any) => f.width >= 1280 && f.file_type === 'video/mp4')?.link 
                    || video.video_files[0]?.link;

      res.json({ videoUrl });
    } catch (err: any) {
      console.error('Stock fetch error:', err.message);
      const { type = 'video' } = req.body;
      res.json(type === 'video' 
        ? { videoUrl: 'https://videos.pexels.com/video-files/3129957/3129957-uhd_2560_1440_30fps.mp4' }
        : { imageUrl: 'https://images.pexels.com/photos/3183150/pexels-photo-3183150.jpeg' }
      );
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
      const tagQuery = tag ? `?tag=${encodeURIComponent(tag)}` : '';
      const desktopUrl = asin 
        ? `https://www.${effectiveDomain}/dp/${asin}${tagQuery}`
        : (rawUrl || `https://www.${effectiveDomain}`);

      const userAgent = (req.headers['user-agent'] || '').toLowerCase();
      const isAndroid = /android/i.test(userAgent);
      const isIOS = /iphone|ipad|ipod/i.test(userAgent);
      const isMobile = isAndroid || isIOS || /mobile/i.test(userAgent);

      // Desktop / PC / Mac / Linux: Immediate redirect to standard browser
      if (!isMobile) {
        return res.redirect(302, desktopUrl);
      }

      // Mobile device: serve smart launch page that launches Amazon App with fallback
      const androidIntentUrl = asin 
        ? `intent://www.${effectiveDomain}/dp/${asin}/${tagQuery}#Intent;scheme=https;package=com.amazon.mShop.android.shopping;S.browser_fallback_url=${encodeURIComponent(desktopUrl)};end;`
        : `intent://${desktopUrl.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.amazon.mShop.android.shopping;S.browser_fallback_url=${encodeURIComponent(desktopUrl)};end;`;

      const iosSchemeUrl = asin
        ? `com.amazon.mobile.shopping.web://www.${effectiveDomain}/dp/${asin}${tagQuery}`
        : `com.amazon.mobile.shopping.web://${desktopUrl.replace(/^https?:\/\//, '')}`;

      const primaryAppUrl = isAndroid ? androidIntentUrl : iosSchemeUrl;

      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Opening in Amazon...</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background: #0f172a;
      color: #f8fafc;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .card {
      background: rgba(30, 41, 59, 0.85);
      border: 1px solid rgba(255, 255, 255, 0.1);
      backdrop-filter: blur(16px);
      border-radius: 24px;
      padding: 32px 24px;
      max-width: 400px;
      width: 100%;
      text-align: center;
      box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
    }
    .logo-container {
      width: 72px;
      height: 72px;
      background: linear-gradient(135deg, #ff9900, #ff6600);
      border-radius: 20px;
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0 auto 20px;
      box-shadow: 0 10px 25px -5px rgba(255, 153, 0, 0.4);
    }
    .logo-container svg {
      width: 42px;
      height: 42px;
      fill: #ffffff;
    }
    h1 {
      font-size: 20px;
      font-weight: 700;
      margin-bottom: 8px;
      color: #ffffff;
    }
    p {
      font-size: 14px;
      color: #94a3b8;
      margin-bottom: 24px;
      line-height: 1.5;
    }
    .spinner {
      width: 32px;
      height: 32px;
      border: 3px solid rgba(255, 153, 0, 0.2);
      border-top-color: #ff9900;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
      margin: 0 auto 20px;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    .btn {
      display: block;
      width: 100%;
      padding: 14px 20px;
      background: linear-gradient(135deg, #ff9900, #f59e0b);
      color: #0f172a;
      font-weight: 700;
      font-size: 15px;
      text-decoration: none;
      border-radius: 14px;
      margin-bottom: 12px;
      box-shadow: 0 4px 12px rgba(255, 153, 0, 0.3);
      transition: transform 0.15s ease;
    }
    .btn:active {
      transform: scale(0.98);
    }
    .btn-secondary {
      display: block;
      width: 100%;
      padding: 12px 20px;
      background: rgba(255, 255, 255, 0.06);
      color: #cbd5e1;
      font-weight: 600;
      font-size: 13px;
      text-decoration: none;
      border-radius: 12px;
      border: 1px solid rgba(255, 255, 255, 0.08);
    }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      background: rgba(34, 197, 94, 0.15);
      color: #4ade80;
      border-radius: 20px;
      font-size: 11px;
      font-weight: 600;
      margin-bottom: 16px;
      border: 1px solid rgba(34, 197, 94, 0.3);
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="logo-container">
      <svg viewBox="0 0 24 24">
        <path d="M15.9 14.9c-.3.4-.9.6-1.5.3-1.6-.9-3.8-1.4-6.3-1.4-1.7 0-3.3.3-4.5.8-.5.2-1.1 0-1.3-.5-.2-.5 0-1.1.5-1.3 1.5-.6 3.3-1 5.3-1 2.8 0 5.2.5 7.1 1.6.5.3.6.9.4 1.5zm2.5-3.3c-.4.5-1.1.7-1.7.3-2.1-1.3-4.8-1.9-8-1.9-2.1 0-4.1.3-5.6 1-.6.3-1.3.1-1.6-.5-.3-.6-.1-1.3.5-1.6 1.8-.8 4.1-1.2 6.7-1.2 3.6 0 6.6.7 9 2.1.6.4.7 1.2.3 1.8zM20.8 7.6c-.5.6-1.3.8-2 .4-2.7-1.6-6.1-2.4-10.1-2.4-2.6 0-5.1.4-7 1.2-.7.3-1.6 0-1.9-.7-.3-.7 0-1.6.7-1.9 2.3-1 5.1-1.5 8.2-1.5 4.5 0 8.3.9 11.4 2.8.7.4.9 1.3.7 2.1z"/>
      </svg>
    </div>
    <div class="badge">✓ PRIME DEEP LINK VERIFIED</div>
    <h1>Launching Amazon App</h1>
    <p>Opening product directly in your Amazon app for the fastest checkout...</p>
    <div class="spinner"></div>
    <a id="appBtn" href="${primaryAppUrl}" class="btn">Open in Amazon App</a>
    <a id="browserBtn" href="${desktopUrl}" class="btn-secondary">Continue in Browser</a>
  </div>

  <script>
    (function() {
      var appUrl = ${JSON.stringify(primaryAppUrl)};
      var fallbackUrl = ${JSON.stringify(desktopUrl)};
      var isAndroid = ${JSON.stringify(isAndroid)};
      var isIOS = ${JSON.stringify(isIOS)};

      // Attempt immediate app launch
      try {
        if (isAndroid) {
          window.location.href = appUrl;
        } else if (isIOS) {
          window.location = appUrl;
        } else {
          window.location.href = appUrl;
        }
      } catch (e) {}

      // Fallback timer if app is not installed
      var timer = setTimeout(function() {
        if (!document.hidden) {
          window.location.replace(fallbackUrl);
        }
      }, 1400);

      document.addEventListener('visibilitychange', function() {
        if (document.hidden) {
          clearTimeout(timer);
        }
      });
    })();
  </script>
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

  app.post('/api/scrape', async (req, res) => {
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

    try {
    let html = '';
    let successProvider = '';

    // ── Rotating User-Agents for direct scraping fallback ──
    const userAgents = [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4.1 Safari/605.1.15',
    ];

    // Helper: validate scraped HTML to ensure it's a real product page
    const validateScrapedHtml = (rawHtml: string): string => {
      const $test = cheerio.load(rawHtml);
      const title = $test('#productTitle').text().trim() || $test('title').text().trim();
      if (title && title.length > 5 && !title.toLowerCase().includes('robot check') && !title.toLowerCase().includes('captcha')) {
        return title;
      }
      return '';
    };

    const providersToTry = [
      { name: scraperProvider, key: customApiKey || (scraperProvider === 'scrapfly' ? process.env.SCRAPFLY_API_KEY : scraperProvider === 'crawbase' ? process.env.CRAWBASE_API_KEY : process.env.SCRAPINGBEE_API_KEY) },
      { name: 'scrapingbee', key: process.env.SCRAPINGBEE_API_KEY },
      { name: 'scrapfly', key: process.env.SCRAPFLY_API_KEY },
      { name: 'crawbase', key: process.env.CRAWBASE_API_KEY }
    ].filter(p => p.key && p.key !== 'YOUR_API_KEY' && p.key !== 'SCRAPINGBEE_API_KEY_HERE');

    // Deduplicate by name but keep priority
    const finalProviders = Array.from(new Map(providersToTry.map(p => [p.name, p])).values());

    const providerErrors: string[] = [];

    for (const p of finalProviders) {
      // Skip scrapers that recently failed with a permanent or rate-limit error
      if (!isProviderAvailable(`scraper:${p.name}`)) {
        console.log(`Scraper ${p.name}: skipped (circuit breaker active — failed recently)`);
        providerErrors.push(`${p.name}: skipped by circuit breaker`);
        continue;
      }
      try {
        console.log(`Scraping attempt with ${p.name}...`);
        if (p.name === 'scrapfly') {
          const response = await axios.get('https://api.scrapfly.io/scrape', {
            timeout: 60000,
            params: { key: p.key, url: url, render_js: 'true', asp: 'true', country: 'us' },
          });
          html = response.data?.result?.content || response.data;
        } else if (p.name === 'crawbase') {
          const response = await axios.get('https://api.crawlbase.com/', {
            timeout: 60000,
            params: { token: p.key, url: url },
          });
          html = response.data;
        } else {
          // ScrapingBee
          const waitTime = req.body.extraWait || '2000';
          const response = await axios.get('https://app.scrapingbee.com/api/v1/', {
            timeout: 45000,
            params: { api_key: p.key, url: url, render_js: 'true', wait: waitTime.toString(), premium_proxy: 'true' },
          });
          html = response.data;
        }

        const title = validateScrapedHtml(html);
        if (title) {
          successProvider = p.name;
          console.log(`Scraper ${p.name} succeeded: "${title.substring(0, 60)}..."`);
          break; // Success!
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
        // Trip the circuit breaker so this provider is skipped on the next request
        const httpStatus = typeof status === 'number' ? status : 0;
        providerCircuitBreaker.set(`scraper:${p.name}`, { failedAt: Date.now(), statusCode: httpStatus });
      }
    }

    // ── FALLBACK: Direct fetch without any API key ──
    // This bypasses paid scraper services entirely and fetches straight from Amazon.
    // Works for many product pages, especially when accessed with realistic headers.
    if (!html || !successProvider) {
      console.log('All paid scrapers failed. Attempting direct fetch (no API key)...');
      
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const ua = userAgents[Math.floor(Math.random() * userAgents.length)];
          
          // Random delay between retries to avoid rate limiting (1-4s)
          if (attempt > 0) {
            const delay = 1000 + Math.random() * 3000;
            console.log(`  Direct fetch attempt ${attempt + 1}, waiting ${Math.round(delay)}ms...`);
            await new Promise(r => setTimeout(r, delay));
          }
          
          const response = await axios.get(url, {
            timeout: 20000,
            maxRedirects: 5,
            headers: {
              'User-Agent': ua,
              'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
              'Accept-Language': 'en-US,en;q=0.9',
              'Accept-Encoding': 'gzip, deflate, br',
              'Cache-Control': 'no-cache',
              'Pragma': 'no-cache',
              'Sec-Ch-Ua': '"Chromium";v="125", "Not(A:Brand";v="24"',
              'Sec-Ch-Ua-Mobile': '?0',
              'Sec-Ch-Ua-Platform': '"Windows"',
              'Sec-Fetch-Dest': 'document',
              'Sec-Fetch-Mode': 'navigate',
              'Sec-Fetch-Site': 'none',
              'Sec-Fetch-User': '?1',
              'Upgrade-Insecure-Requests': '1',
              'Connection': 'keep-alive',
            },
            // Decompress automatically
            decompress: true,
          });
          
          const directHtml = typeof response.data === 'string' ? response.data : JSON.stringify(response.data);
          const title = validateScrapedHtml(directHtml);
          
          if (title) {
            html = directHtml;
            successProvider = 'direct-fetch';
            console.log(`Direct fetch succeeded on attempt ${attempt + 1}: "${title.substring(0, 60)}..."`);
            break;
          } else {
            console.warn(`  Direct fetch attempt ${attempt + 1}: got blocked (CAPTCHA/robot check)`);
          }
        } catch (err: any) {
          console.warn(`  Direct fetch attempt ${attempt + 1} error:`, err.message);
        }
      }
    }

    if (!html || !successProvider) {
      const details = providerErrors.length > 0 
        ? ` Provider details: ${providerErrors.join(' | ')}`
        : '';
      return res.status(502).json({ error: `All scraping providers failed or were blocked by Amazon. Please try again later or check your API keys.${details}` });
    }

    const $ = cheerio.load(html);

      let productTitle = $('#productTitle').text().trim();
      if (!productTitle) {
        productTitle = $('meta[property="og:title"]').attr('content')?.trim() 
                    || $('title').text().trim() 
                    || 'Amazon Product';
      }
      
      let productDescription = $('#feature-bullets').text().trim() 
                              || $('#productDescription').text().trim() 
                              || $('meta[name="description"]').attr('content')?.trim() 
                              || '';

      // ── Scrape Key Feature Bullets ──
      const featureBullets: string[] = [];
      $('#feature-bullets li span.a-list-item, #featurebullets_feature_div li span.a-list-item').each((_, el) => {
        const t = $(el).text().trim();
        if (t && t.length > 5 && !t.toLowerCase().includes('make sure this fits')) {
          featureBullets.push(t.replace(/\s+/g, ' '));
        }
      });

      // ── Scrape Technical Specifications Table ──
      const specsList: string[] = [];
      $('#productDetails_techSpec_section_1 tr, #prodDetails table tr, table.techSpecRow tr, #technicalSpecifications_section_1 tr').each((_, el) => {
        const key = $(el).find('th').text().trim().replace(/\s+/g, ' ');
        const val = $(el).find('td').text().trim().replace(/\s+/g, ' ');
        if (key && val && key.length < 40 && val.length < 100) {
          specsList.push(`${key}: ${val}`);
        }
      });

      // ── Scrape Real Customer Review Sentiment & Feedback ──
      let reviewsSummary = '';
      const aiSummary = $('#cr-summarization-attributes-list, [data-hook="cr-insights-widget"], #cr-summarization-attributes-section, .cr-product-aspect-list').text().trim().replace(/\s+/g, ' ');
      if (aiSummary) {
        reviewsSummary = aiSummary.substring(0, 400);
      }

      const userReviewSnippets: string[] = [];
      $('[data-hook="review-body"] span, .review-text-content span').each((_, el) => {
        const text = $(el).text().trim().replace(/\s+/g, ' ');
        if (text && text.length > 25 && !text.includes('The media could not be loaded')) {
          userReviewSnippets.push(text.substring(0, 200));
        }
      });

      // Combine title, highlights, hardware specs, and real customer sentiment for rich AI context
      let fullContext = productTitle;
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
        fullContext += `. What Real Buyers Say: ${reviewsSummary}`;
      } else if (userReviewSnippets.length > 0) {
        fullContext += `. Verified Owner Feedback: ${userReviewSnippets.slice(0, 2).join(' | ')}`;
      }

      const getHighResUrl = (url: string): string => {
        if (!url || url.startsWith('data:')) return url;

        const isAmazonCdn =
          url.includes('media-amazon.com') ||
          url.includes('images-amazon.com') ||
          url.includes('ssl-images-amazon');

        // Step 1: Strip ALL chained Amazon modifier blocks globally.
        // ⚠️  Do NOT include '.' in the character class — [A-Z0-9_,] (no dot).
        //     Adding '.' causes the /i flag to also match lowercase letters,
        //     making the regex eat '.jpg' and produce a bare extensionless URL
        //     that Amazon rejects with HTTP 400.
        let stripped = url.replace(/\._[A-Z0-9_,]+/gi, '');

        if (!isAmazonCdn) return stripped;

        // Step 2: Inject ._SL1500_ for maximum resolution.
        //  a) URL has an image extension → inject before it.
        //  b) Extensionless Amazon CDN URL → append ._SL1500_.jpg.
        if (/\.[a-z]{2,4}(\?|$)/i.test(stripped)) {
          stripped = stripped.replace(/(\.[a-z]{2,4})(\?|$)/i, '._SL1500_$1$2');
        } else {
          stripped = stripped + '._SL1500_.jpg';
        }

        return stripped;
      };

      const mainImages: { src: string; alt: string }[] = [];
      const relatedImages: { src: string; alt: string }[] = [];

      // Helper to detect if an image element is a video thumbnail/poster
      const isVideoThumbnail = (el: any): boolean => {
        const $el = $(el);
        // Skip if the element or any close ancestor has video-related classes/attributes
        if ($el.closest('[data-video-url]').length) return true;
        if ($el.closest('.videoInImageViewer').length) return true;
        if ($el.closest('.videoThumbnail').length) return true;
        if ($el.attr('data-video-url')) return true;
        // Check if the wrapping <li> in altImages has a "video" identifier
        const liParent = $el.closest('li');
        if (liParent.find('[data-video-url]').length) return true;
        if (liParent.hasClass('videoThumbnail')) return true;
        return false;
      };

      // Helper to detect video file URLs
      const isVideoUrl = (src: string): boolean => {
        return /\.(mp4|webm|ogg|mov|m4v|avi)(\?|$)/i.test(src);
      };

      // Helper to parse data-a-dynamic-image and get the largest URL
      const getBestImageFromDynamic = (src: string): string => {
        if (src && src.startsWith('{')) {
          try {
            const parsed = JSON.parse(src);
            const urls = Object.keys(parsed);
            if (urls.length > 0) {
              // Sort by resolution (width * height) descending
              return urls.sort((a, b) => {
                const resA = (parsed[a][0] || 0) * (parsed[a][1] || 0);
                const resB = (parsed[b][0] || 0) * (parsed[b][1] || 0);
                return resB - resA;
              })[0];
            }
          } catch (e) {}
        }
        return src;
      };

      // ── JSON-LD Structured Data Parsing ──
      $('script[type="application/ld+json"]').each((_, el) => {
        try {
          const raw = $(el).html();
          if (!raw) return;
          const json = JSON.parse(raw);
          const dataArr = Array.isArray(json) ? json : [json];
          for (const item of dataArr) {
            if (item && typeof item === 'object') {
              if (item.name && (!productTitle || productTitle === 'Amazon Product')) {
                productTitle = String(item.name).trim();
              }
              if (item.description && !productDescription) {
                productDescription = String(item.description).trim();
              }
              if (item.image) {
                const imgList = Array.isArray(item.image) ? item.image : [item.image];
                imgList.forEach((img: any) => {
                  const u = typeof img === 'string' ? img : img?.url;
                  if (u && typeof u === 'string' && u.startsWith('http')) {
                    mainImages.push({ src: getHighResUrl(u), alt: productTitle });
                  }
                });
              }
            }
          }
        } catch {}
      });

      // ── Scrape Main Images, A+ Brand Content & Customer Review Photos ──
      const selectors = [
        '#altImages img', 
        '#imgTagWrapperId img', 
        '.imgTagWrapper img', 
        '#main-image-container img',
        '#landingImage',
        // A+ Brand Enhanced Content & Lifestyle Imagery
        '.aplus-v2 img',
        '.aplus-module img',
        '#aplus img',
        '#dpx-aplus-product-description_feature_div img',
        '.premium-aplus img',
        // Customer Review Images & Verified Purchaser Photos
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

      $(selectors).each((i, el) => {
        // Skip video thumbnail play icons
        if (isVideoThumbnail(el)) return;

        const dynamic = $(el).attr('data-a-dynamic-image');
        const src = $(el).attr('data-old-hires') || dynamic || $(el).attr('src');
        const alt = $(el).attr('alt') || '';
        
        if (src && !src.includes('transparent-pixel') && !src.includes('sprite') && !src.includes('icon') && !isVideoUrl(src)) {
            let finalSrc = getBestImageFromDynamic(src);
            if (finalSrc && finalSrc.trim()) {
              mainImages.push({ src: getHighResUrl(finalSrc), alt });
            }
        }
      });

      // ── Scrape High-Res Image URLs Embedded in Page Scripts & JSON Blobs ──
      $('script').each((_, el) => {
        const scriptContent = $(el).html() || '';
        if (scriptContent.includes('media-amazon.com') || scriptContent.includes('images-amazon.com')) {
          // Look for Amazon CDN image IDs
          const imgMatches = scriptContent.match(/https?:\/\/[^"'\s\\]+?(?:media-amazon|images-amazon)\.com\/images\/I\/[^"'\s\\]+?\.(?:jpg|jpeg|png|webp)/gi);
          if (imgMatches) {
            imgMatches.forEach(m => {
              const clean = m.replace(/\\u002F/g, '/').replace(/\\/g, '').split(/[?#]/)[0];
              if (!clean.includes('sprite') && !clean.includes('icon') && !clean.includes('play-icon') && !clean.includes('badge') && !clean.includes('transparent-pixel')) {
                mainImages.push({ src: getHighResUrl(clean), alt: productTitle });
              }
            });
          }
        }
      });

      // RELATED PRODUCTS
      $('.a-carousel img, .sp_desktop_sponsored_products img, #sims-fbt-form img, .a-carousel-card img').each((i, el) => {
        const dynamic = $(el).attr('data-a-dynamic-image');
        const src = $(el).attr('data-old-hires') || dynamic || $(el).attr('src');
        const alt = $(el).attr('alt') || '';
        
        if (src && !src.includes('transparent-pixel')) {
            let finalSrc = getBestImageFromDynamic(src);
            relatedImages.push({ src: getHighResUrl(finalSrc), alt });
        }
      });

      // ── EXTRACT PRODUCT VIDEOS (Customer Review Videos & Seller Demos) ─────
      const productVideos: string[] = [];
      console.log('Extracting product and reviewer videos from Amazon page...');
      
      // Method 1: Look for video URLs (MP4 / M3U8) in script tags and JSON payloads
      $('script').each((i, el) => {
        const content = $(el).html() || '';
        if (content.includes('media-amazon.com') && (content.includes('.mp4') || content.includes('videoUrl') || content.includes('streamingUrl') || content.includes('.m3u8'))) {
          // Priority 1: Direct MP4 links
          const mp4Matches = content.match(/https?:\/\/[^"'\s\\]+?\.mp4[^"'\s\\]*/gi);
          if (mp4Matches) {
            mp4Matches.forEach(m => {
              const clean = m.replace(/\\u002F/g, '/').replace(/\\/g, '').split(/[?#]/)[0];
              if (clean.includes('media-amazon.com') && !productVideos.includes(clean)) {
                productVideos.push(clean);
              }
            });
          }
          
          // Priority 2: Streaming M3U8 video playlists
          const m3u8Matches = content.match(/https?:\/\/[^"'\s\\]+?\.m3u8[^"'\s\\]*/gi);
          if (m3u8Matches) {
            m3u8Matches.forEach(m => {
              const clean = m.replace(/\\u002F/g, '/').replace(/\\/g, '').split(/[?#]/)[0];
              if (clean.includes('media-amazon.com') && !productVideos.includes(clean)) {
                productVideos.push(clean);
              }
            });
          }
        }
      });

      // Method 2: Look for video elements and data attributes
      $('[data-video-url], [data-video-manifest], [data-video], video source, video').each((i, el) => {
        const src = $(el).attr('data-video-url') || $(el).attr('data-video-manifest') || $(el).attr('src') || $(el).attr('data-video');
        if (src && isVideoUrl(src)) {
          const clean = src.replace(/\\u002F/g, '/').replace(/\\/g, '').split(/[?#]/)[0];
          if (!productVideos.includes(clean)) {
            productVideos.push(clean);
          }
        }
      });

      // Final sort: Prioritize MP4
      const sortedVideos = productVideos.sort((a, b) => {
        if (a.endsWith('.mp4') && !b.endsWith('.mp4')) return -1;
        if (!a.endsWith('.mp4') && b.endsWith('.mp4')) return 1;
        return 0;
      });

      console.log(`Found ${sortedVideos.length} potential product video(s) and ${mainImages.length} raw images`);

      // Deduplicate
      const uniqueMain = Array.from(new Map(mainImages.map(item => [item.src, item])).values());
      const uniqueRelated = Array.from(new Map(relatedImages.map(item => [item.src, item])).values());

      res.json({ 
        productTitle: fullContext, 
        mainImages: uniqueMain, 
        relatedImages: uniqueRelated,
        productVideos: sortedVideos.slice(0, 10) // Return up to 10 product videos
      });
    } catch (error: any) {
      console.error('Scraping error:', error.message);
      res.status(500).json({ error: 'Failed to scrape the page. ' + (error.response?.data?.error || error.message) });
    }
  });

  // AI text generation endpoint — keeps API keys server-side
  // Route-level timeout: 90s. Each provider has a 25s axios timeout, so
  // with 4+ fallback providers the route could take ~100s worst case.
  // The 90s guard fires first and sends a 504 instead of hanging forever.
  const AI_ROUTE_TIMEOUT_MS = 90_000;

  app.post('/api/generate-text', async (req, res) => {
    req.socket.setTimeout(AI_ROUTE_TIMEOUT_MS);

    const routeTimer = setTimeout(() => {
      if (!res.headersSent) {
        console.error('AI generate-text: route-level timeout (90s) — sending 504');
        res.status(504).json({ error: 'AI generation timed out after 90 seconds. All providers may be rate-limited or unreachable.' });
      }
    }, AI_ROUTE_TIMEOUT_MS);

    const { provider, prompt } = req.body;
    if (!prompt) {
      clearTimeout(routeTimer);
      return res.status(400).json({ error: 'Prompt is required' });
    }
    if (typeof prompt !== 'string' || prompt.length > 30_000) {
      clearTimeout(routeTimer);
      return res.status(413).json({ error: 'Prompt must be a string of 30,000 characters or fewer' });
    }

    const providers = buildAiProviders();
    const ordered = orderAiProviders(provider, providers);

    if (ordered.length === 0) {
      return res.status(500).json({
        error:
          'No AI provider API keys found! Please open your .env file in your editor, add your GEMINI_API_KEY, CEREBRAS_API_KEY, MISTRAL_API_KEY, or OPENROUTER_API_KEY, and press Ctrl+S to save the file.',
      });
    }

    console.log(`AI failover chain: ${ordered.map((p) => p.name).join(' → ')}`);

    let errors: string[] = [];
    for (const p of ordered) {
      // Circuit breaker: skip providers that recently failed
      if (!isProviderAvailable(p.name)) {
        console.log(`AI: Skipping ${p.name} (circuit breaker active)`);
        errors.push(`${p.name}: skipped by circuit breaker`);
        continue;
      }
      try {
        console.log(`AI Attempt with ${p.name} (${p.model})...`);
        const apiRes = await axios.post(p.url, {
          model: p.model,
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.7,
          max_tokens: p.maxTokens,
        }, {
          headers: {
            'Authorization': `Bearer ${p.key}`,
            'Content-Type': 'application/json',
            ...(p.extraHeaders || {})
          },
          timeout: 25000, // 25s per provider — fast failover; client abort guard is 60s
        });

        const text = apiRes.data?.choices?.[0]?.message?.content;
        if (!text) {
          errors.push(`${p.name}: Empty response`);
          continue;
        }

        clearTimeout(routeTimer);
        return res.json({ text, provider: p.name });
      } catch (err: any) {
        const status = err.response?.status || 'unknown';
        const msg = err.response?.data?.error?.message || err.message;
        const lastError = `${p.name} (${status}): ${msg}`;
        console.error(`AI provider ${p.name} failed:`, lastError);
        errors.push(lastError);
        
        // Record failure in circuit breaker to skip this provider on subsequent calls
        const httpStatus = typeof status === 'number' ? status : 0;
        providerCircuitBreaker.set(p.name, { failedAt: Date.now(), statusCode: httpStatus });
        continue; 
      }
    }

    clearTimeout(routeTimer);
    res.status(502).json({ error: `All AI providers failed. Summary of errors: ${errors.join(' | ')}` });
  });

  // ── TechLens Website Integration ───────────────────────────────────────────
  // POST /api/notify-techlens  → fires webhook to techlens.store after YouTube upload
  // Call this from App.tsx or CI pipeline right after a successful YouTube upload.
  // Body: { youtubeId, title, channelName, productAsin? }
  app.post('/api/notify-techlens', async (req, res) => {
    const { youtubeId, title, channelName, productAsin } = req.body;
    const webhookUrl = process.env.TECHLENS_WEBHOOK_URL || 'https://techlens.store/api/webhook/video';
    const webhookSecret = process.env.TECHLENS_WEBHOOK_SECRET;

    if (!webhookUrl || !webhookSecret) {
      return res.status(400).json({ error: 'TECHLENS_WEBHOOK_URL or TECHLENS_WEBHOOK_SECRET not set in .env' });
    }
    if (!youtubeId || !title || !channelName) {
      return res.status(400).json({ error: 'youtubeId, title, and channelName are required' });
    }

    try {
      const response = await axios.post(webhookUrl, {
        youtubeId, title, channelName, productAsin, webhookSecret,
      }, { timeout: 15_000 });
      console.log(`[TechLens] ✓ Webhook sent for "${title}" (${youtubeId}) → ${response.data?.videoId}`);
      return res.json({ success: true, message: `Video synced to TechLens: ${title}` });
    } catch (err: any) {
      const msg = err.response?.data?.error || err.message;
      console.error(`[TechLens] ✗ Webhook failed: ${msg}`);
      return res.status(500).json({ error: `TechLens webhook failed: ${msg}` });
    }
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

  // ── Universal Amazon Smart Deep-Link Redirect Gateway ──────────────────────
  // Intelligently routes:
  // • Android mobile/tablet: launches Amazon Shopping app package directly via Android Intent
  // • iOS mobile/tablet (iPhone/iPad): opens Amazon app scheme with seamless web fallback
  // • Desktop / Laptop: 302 redirects to Amazon desktop store in standard browser
  app.get('/open', (req, res) => {
    const rawAsin = (req.query.asin as string || '').trim().toUpperCase();
    const rawTag = (req.query.tag as string || '').trim();
    const rawDomain = (req.query.domain as string || 'amazon.com').trim().toLowerCase().replace(/^www\./, '');
    const rawUrl = (req.query.url as string || '').trim();

    const domain = rawDomain.startsWith('amazon.') ? rawDomain : 'amazon.com';
    let asin = rawAsin;
    let tag = rawTag;

    // If raw URL is passed, extract ASIN and tag
    if (!asin && rawUrl) {
      const match = rawUrl.match(/(?:dp|gp\/product|d|product|asin)\/([A-Z0-9]{10})/i) ||
                    rawUrl.match(/(?:\/|^)([A-Z0-9]{10})(?:\/|\?|$)/i);
      if (match) asin = match[1].toUpperCase();
      const tagMatch = rawUrl.match(/[?&]tag=([a-zA-Z0-9_.-]+)/i);
      if (tagMatch) tag = tagMatch[1];
    }

    const tagParam = tag ? `?tag=${encodeURIComponent(tag)}` : '';
    const desktopUrl = asin
      ? `https://www.${domain}/dp/${asin}${tagParam}`
      : (rawUrl || `https://www.${domain}`);

    const userAgent = (req.headers['user-agent'] || '').toLowerCase();
    const isAndroid = /android/i.test(userAgent);
    const isIOS = /iphone|ipad|ipod/i.test(userAgent);

    if (isAndroid && asin) {
      // Android Intent scheme targeting official Amazon Shopping app
      const intentUrl = `intent://www.${domain}/dp/${asin}/${tagParam}#Intent;scheme=https;package=com.amazon.mShop.android.shopping;S.browser_fallback_url=${encodeURIComponent(desktopUrl)};end;`;
      
      return res.send(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Opening Amazon App...</title>
  <meta http-equiv="refresh" content="0;url=${intentUrl}">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0f172a; color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; text-align: center; }
    .btn { display: inline-block; background: #f59e0b; color: #000; font-weight: 700; padding: 14px 28px; border-radius: 9999px; text-decoration: none; margin-top: 20px; font-size: 16px; box-shadow: 0 4px 14px rgba(245,158,11,0.4); }
  </style>
</head>
<body>
  <h2>Redirecting to Amazon App...</h2>
  <p>If the app does not open automatically, tap below:</p>
  <a class="btn" href="${intentUrl}">Open in Amazon App</a>
  <p style="margin-top: 15px; font-size: 13px; opacity: 0.7;"><a href="${desktopUrl}" style="color: #93c5fd;">Open in Web Browser</a></p>
  <script>
    window.location.href = ${JSON.stringify(intentUrl)};
    setTimeout(function() { window.location.href = ${JSON.stringify(desktopUrl)}; }, 2500);
  </script>
</body>
</html>`);
    }

    if (isIOS && asin) {
      // iOS app URL scheme
      const iosAppUrl = `com.amazon.mobile.shopping.web://www.${domain}/dp/${asin}${tagParam}`;
      
      return res.send(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Opening Amazon App...</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0f172a; color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; text-align: center; }
    .btn { display: inline-block; background: #f59e0b; color: #000; font-weight: 700; padding: 14px 28px; border-radius: 9999px; text-decoration: none; margin-top: 20px; font-size: 16px; box-shadow: 0 4px 14px rgba(245,158,11,0.4); }
  </style>
</head>
<body>
  <h2>Redirecting to Amazon App...</h2>
  <p>If the app does not open automatically, tap below:</p>
  <a class="btn" href="${iosAppUrl}">Open in Amazon App</a>
  <p style="margin-top: 15px; font-size: 13px; opacity: 0.7;"><a href="${desktopUrl}" style="color: #93c5fd;">Open in Web Browser</a></p>
  <script>
    window.location.href = ${JSON.stringify(iosAppUrl)};
    setTimeout(function() { window.location.href = ${JSON.stringify(desktopUrl)}; }, 1500);
  </script>
</body>
</html>`);
    }

    // Standard Desktop / Laptop Browser: direct 302 redirect
    return res.redirect(302, desktopUrl);
  });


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

  server.on('error', (e: any) => {
    if (e.code === 'EADDRINUSE') {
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
  
  // Prevent socket timeouts on extremely long video generation routines
  server.setTimeout(600000);
}


startServer();
