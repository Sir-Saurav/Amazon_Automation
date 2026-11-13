/**
 * Soft, royalty-free background music generated in code (used when channel_assets/bellebliss/music
 * is empty). A warm pad, a quiet bass and a gently humanised music-box arpeggio over a I–vi–IV–V
 * style progression, with a small room reverb. Six keys/patterns, picked by seed, cached as WAV.
 * It sits under the voice (the renderer ducks it), so it is deliberately simple and calm.
 */
import fs from 'fs';
import path from 'path';
import { PIN_ROOT } from './store';

const SR = 44100;
const SECONDS = 72;
const CACHE_DIR = path.join(PIN_ROOT, 'music_cache');
const VERSION = 'v1';

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/** Chord tones (MIDI) relative to C; each chord lasts one bar of 4 beats. */
const PROGRESSIONS: number[][][] = [
  [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 64]], // Cmaj7 Am7 Fmaj7 G6
  [[60, 64, 67, 71], [53, 57, 60, 64], [57, 60, 64, 67], [55, 59, 62, 65]], // Cmaj7 Fmaj7 Am7 G7
  [[57, 60, 64, 67], [53, 57, 60, 64], [60, 64, 67, 71], [55, 59, 62, 67]], // Am7 Fmaj7 Cmaj7 G
];
const KEYS = [0, 2, 5, -3, 3, -5];
const ARP = [[0, 2, 1, 3, 2, 1, 3, 2], [0, 1, 2, 3, 2, 1, 2, 3], [3, 2, 0, 2, 1, 2, 0, 1]];

function rng(seed: number) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}

function synth(variant: number): { L: Float32Array; R: Float32Array } {
  const n = SR * SECONDS;
  const pad = new Float32Array(n);
  const bass = new Float32Array(n);
  const pl = new Float32Array(n);
  const prog = PROGRESSIONS[variant % PROGRESSIONS.length];
  const key = KEYS[variant % KEYS.length];
  const arp = ARP[variant % ARP.length];
  const bpm = 70 + (variant % 3) * 3;
  const beat = 60 / bpm;
  const bar = beat * 4;
  const rand = rng(variant * 7919 + 17);
  const TWO_PI = Math.PI * 2;

  const bars = Math.ceil(SECONDS / bar) + 1;
  for (let b = 0; b < bars; b++) {
    const chord = prog[b % prog.length].map((x) => x + key);
    const t0 = b * bar;
    // Pad: each chord fades in over 0.9 s and overlaps the next by 1 s (no clicks between chords).
    const padStart = Math.floor(t0 * SR), padEnd = Math.min(n, Math.floor((t0 + bar + 1.0) * SR));
    for (const note of chord) {
      const f = midi(note), f2 = f * 2.003, f3 = f * 0.997;
      for (let i = padStart; i < padEnd; i++) {
        const t = (i - padStart) / SR;
        const env = Math.min(1, t / 0.9) * Math.min(1, (bar + 1.0 - t) / 1.0);
        const tt = i / SR;
        pad[i] += env * (Math.sin(TWO_PI * f * tt) * 0.55 + Math.sin(TWO_PI * f3 * tt) * 0.35 + Math.sin(TWO_PI * f2 * tt) * 0.12) * 0.05;
      }
    }
    // Bass: chord root, two octaves down, soft attack, one per bar.
    const fb = midi(chord[0] - 24);
    for (let i = padStart; i < padEnd; i++) {
      const t = (i - padStart) / SR;
      const env = Math.min(1, t / 0.08) * Math.exp(-t / 2.2) * Math.min(1, (bar + 1.0 - t) / 1.0);
      bass[i] += env * (Math.sin(TWO_PI * fb * (i / SR)) + 0.25 * Math.sin(TWO_PI * fb * 2 * (i / SR))) * 0.16;
    }
    // Music box: eighth notes over the chord, an octave up; human timing and velocity; rests now and then.
    if (b === 0) continue; // first bar is pad only: a soft start
    for (let k = 0; k < 8; k++) {
      if (rand() < 0.12 && k % 2 === 1) continue;
      const note = chord[arp[k]] + 12 + (k === 0 && rand() < 0.3 ? 12 : 0);
      const f = midi(note);
      const vel = 0.6 + rand() * 0.35 - (k % 2 ? 0.12 : 0);
      const start = Math.floor((t0 + k * beat / 2 + (rand() - 0.5) * 0.024) * SR);
      const len = Math.floor(1.6 * SR);
      for (let j = 0; j < len && start + j < n; j++) {
        if (start + j < 0) continue;
        const t = j / SR;
        const env = Math.min(1, t / 0.004) * Math.exp(-t / 0.42);
        // Soft bell: gentle FM that fades quickly, leaving a warm sine tail.
        const mod = 1.1 * Math.exp(-t / 0.12) * Math.sin(TWO_PI * f * 2 * t);
        pl[start + j] += vel * env * (Math.sin(TWO_PI * f * t + mod) + 0.18 * Math.sin(TWO_PI * f * 3 * t) * Math.exp(-t / 0.15)) * 0.07;
      }
    }
  }

  // Room reverb (Schroeder: 4 combs + 2 all-passes per channel), wetter on the plucks.
  const reverb = (input: Float32Array, offset: number): Float32Array => {
    const combs = [1557, 1617, 1491, 1422].map((d) => d + offset);
    const out = new Float32Array(n);
    for (const d of combs) {
      const buf = new Float32Array(d);
      let idx = 0, lp = 0;
      for (let i = 0; i < n; i++) {
        const y = buf[idx];
        lp = y * 0.6 + lp * 0.4; // damping
        buf[idx] = input[i] + lp * 0.8;
        out[i] += y * 0.25;
        idx = (idx + 1) % d;
      }
    }
    for (const d of [225 + offset, 556 + offset]) {
      const buf = new Float32Array(d);
      let idx = 0;
      for (let i = 0; i < n; i++) {
        const b = buf[idx];
        const y = -out[i] + b;
        buf[idx] = out[i] + b * 0.5;
        out[i] = y;
        idx = (idx + 1) % d;
      }
    }
    return out;
  };
  const send = new Float32Array(n);
  for (let i = 0; i < n; i++) send[i] = pl[i] + pad[i] * 0.5;
  const wL = reverb(send, 0), wR = reverb(send, 23);

  const L = new Float32Array(n), R = new Float32Array(n);
  let lpL = 0, lpR = 0;
  let peak = 1e-9;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const fade = Math.min(1, t / 1.5) * Math.min(1, (SECONDS - t) / 2);
    const dry = pad[i] + bass[i];
    // A touch of stereo width: plucks sit slightly left/right by pitch.
    const l = (dry + pl[i] * 0.9 + wL[i] * 0.45) * fade;
    const r = (dry + pl[i] * 0.75 + wR[i] * 0.45) * fade;
    lpL += (l - lpL) * 0.55; lpR += (r - lpR) * 0.55; // gentle top-end roll-off
    L[i] = lpL; R[i] = lpR;
    peak = Math.max(peak, Math.abs(lpL), Math.abs(lpR));
  }
  const g = 0.7 / peak;
  for (let i = 0; i < n; i++) { L[i] *= g; R[i] *= g; }
  return { L, R };
}

function writeWav(file: string, L: Float32Array, R: Float32Array) {
  const n = L.length;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(L[i] * 32767))), 44 + i * 4);
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(R[i] * 32767))), 46 + i * 4);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, file);
}

/** Path to a cached generated music bed (one of 6), creating it on first use (~1-2 s). */
export function musicBed(seed: number): string {
  const variant = Math.abs(seed) % 6;
  const file = path.join(CACHE_DIR, `bed_${VERSION}_${variant}.wav`);
  if (!fs.existsSync(file)) {
    const { L, R } = synth(variant);
    writeWav(file, L, R);
  }
  return file;
}
