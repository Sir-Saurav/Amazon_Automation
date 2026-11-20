/**
 * Duration fitter (2026-11-12): produce a script + voiceover whose REAL length lands in the target
 * window (standard "4 minute" video = 3:45–4:05).
 *
 * 1. Write the script for the target length (one AI call, see leanScript.ts).
 * 2. Synthesize and measure the actual audio.
 * 3. Small miss (≤ 8%): re-synthesize at a slightly adjusted speaking rate — no AI call.
 *    Bigger miss: resize the script to the word count the measured pace calls for, then re-measure.
 * Never blocks: after the last round the closest result is used.
 */

import type { AIProvider } from './aiUtils';
import type { ChannelPersona } from './channelPersonas';
import { getAudioBlobDuration } from './videoUtils';
import {
  writeLeanScript,
  resizeLeanScript,
  countWords,
  DURATION_TARGETS,
  DEFAULT_WORDS_PER_SECOND,
  type LeanProductData,
  type LeanScriptResult,
} from './leanScript';

export interface FittedResult {
  script: LeanScriptResult;
  audioBlob: Blob;
  duration: number;
  inRange: boolean;
}

function parsePct(rate?: string): number {
  const m = String(rate || '').trim().match(/^([+-]?\d+(?:\.\d+)?)%$/);
  return m ? 1 + Number(m[1]) / 100 : 1;
}

function toPct(mult: number): string {
  const pct = Math.round((mult - 1) * 100);
  return `${pct >= 0 ? '+' : ''}${pct}%`;
}

async function synthesize(text: string, voice: string, rate: string | undefined, apiBase = ''): Promise<Blob> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 360_000);
    try {
      const res = await fetch(`${apiBase}/api/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice, rate: rate || 'default' }),
        signal: abort.signal,
      });
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 1000) return blob;
      }
      console.warn(`[DurationFitter] TTS attempt ${attempt} failed (${res.status})`);
    } catch (err: any) {
      console.warn(`[DurationFitter] TTS attempt ${attempt} error:`, err?.message || err);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Voiceover generation (Edge TTS) failed twice. Check the internet connection and try again.');
}

export async function generateFittedScriptAndAudio(opts: {
  provider: AIProvider;
  data: LeanProductData;
  contentType: 'standard' | 'long' | 'guide';
  voice: string;
  /** Custom first draft (buying guides): replaces the single-product writer. */
  writer?: (targetWords: number) => Promise<LeanScriptResult>;
  /** Closing call to action kept through resizes (guides: "links to all picks..."). */
  cta?: string;
  personaRate?: string;
  persona?: ChannelPersona;
  onPhase?: (phase: string) => void;
  /** Intro + outro clip length: the WHOLE video must land in the window, so the voiceover gets less. */
  extraSeconds?: number;
}): Promise<FittedResult> {
  const base = DURATION_TARGETS[opts.contentType];
  const extra = Math.max(0, Math.min(90, opts.extraSeconds || 0));
  const target = { min: Math.max(120, base.min - extra), max: Math.max(130, base.max - extra), label: base.label };
  if (extra > 0) console.log(`[DurationFitter] intro/outro add ${extra.toFixed(1)}s — voiceover window ${target.min}-${target.max}s so the full video is ${base.label}`);
  const aim = (target.min + target.max) / 2 - 3; // aim slightly under the middle
  const phase = (p: string) => { console.log(`[DurationFitter] ${p}`); opts.onPhase?.(p); };

  phase(`Writing script (target ${target.label})...`);
  const firstWords = Math.round(aim * DEFAULT_WORDS_PER_SECOND);
  let script = opts.writer ? await opts.writer(firstWords) : await writeLeanScript(opts.provider, opts.data, firstWords, opts.persona);

  const baseMult = parsePct(opts.personaRate);
  let mult = baseMult;
  let best: FittedResult | null = null;
  let resizes = 0;

  for (let round = 1; round <= 4; round++) {
    phase(`Generating voiceover (round ${round})...`);
    const rate = Math.abs(mult - 1) < 0.005 ? opts.personaRate : toPct(mult);
    const audioBlob = await synthesize(script.script, opts.voice, rate);
    const duration = await getAudioBlobDuration(audioBlob);
    const inRange = duration >= target.min && duration <= target.max;
    const result: FittedResult = { script, audioBlob, duration, inRange };
    const dist = (r: FittedResult) => (r.inRange ? 0 : Math.min(Math.abs(r.duration - target.min), Math.abs(r.duration - target.max)));
    if (!best || dist(result) < dist(best)) best = result;
    console.log(`[DurationFitter] round ${round}: ${Math.floor(duration / 60)}m ${Math.round(duration % 60)}s, ${script.wordCount} words, rate ${rate || 'default'}${inRange ? ' ✓ in range' : ''}`);
    if (inRange) return result;
    if (round === 4) break;

    // Speed needed to land just inside the nearest edge of the window (smallest audible change;
    // a faster rate shortens the audio).
    const goal = Math.min(target.max - 4, Math.max(target.min + 4, duration));
    const neededMult = mult * (duration / goal);
    const rateChange = neededMult / baseMult;
    if (rateChange >= 0.92 && rateChange <= 1.08) {
      mult = neededMult;
      continue; // re-synthesize only — no AI call
    }
    if (resizes >= 2) {
      // Out of rewrites: use the widest acceptable speed change to get as close as possible.
      mult = baseMult * Math.max(0.92, Math.min(1.08, rateChange));
      continue;
    }
    // Re-write to the word count the measured pace calls for (at the persona's normal speed).
    const measuredWps = countWords(script.script) / duration * (baseMult / mult);
    const wantWords = Math.round(aim * measuredWps);
    phase(`Adjusting script length (${script.wordCount} → ~${wantWords} words)...`);
    try {
      script = await resizeLeanScript(opts.provider, script, opts.data, wantWords, opts.cta);
    } catch (err) {
      console.warn('[DurationFitter] resize failed, using speed adjustment instead:', err);
    }
    resizes++;
    mult = baseMult;
  }
  console.warn(`[DurationFitter] could not land exactly in ${target.label}; using closest (${Math.round(best!.duration)}s).`);
  return best!;
}
