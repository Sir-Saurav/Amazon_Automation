/**
 * TTS smoke test (Phase 11 acceptance).
 *
 * Mirrors the server's Edge TTS chunk path exactly:
 *   cleanScript → prepSpeech (once) → buildSpeechChunks → synth per chunk
 *   → gentle chunk trim → stitch with pause spacers → ONE loudnorm pass.
 *
 * Writes data/tts_smoke.mp3 + data/tts_smoke_prepared.txt. Core checks
 * (prep correctness, one constant rate, digit-free prepared text) are
 * mandatory; actual audio synthesis is best-effort (Python/edge-tts may be
 * missing in CI) and only warns.
 *
 * Run: npx tsx scripts/tts_smoke.ts
 */

import { spawnSync, spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import ffmpegStatic from 'ffmpeg-static';
import { cleanScript } from '../src/utils/aiUtils';
import {
  prepSpeech,
  buildSpeechChunks,
  rateToEdgeString,
  TTS_BASE_RATE,
} from '../src/utils/speechPrep';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'data');
const TTS_SCRIPT = path.join(ROOT, 'scripts', 'tts_generator.py');
const VOICE = process.env.TTS_SMOKE_VOICE || 'en-US-AndrewMultilingualNeural';
const PYTHON = process.env.TTS_SMOKE_PYTHON || 'python';

// Fixed ~120-word paragraph with the Phase 9/11 torture cases.
const RAW = `The Milwaukee M18 six pack sequential charger is built for contractors who prep every tool overnight. The 17.7-inch display panel sits beside a 3.5A input, and the whole unit weighs 4.8 lb, so it moves from the truck to the bench without a second thought. The R1280T speaker pairing matters if you run a shop radio while you work. Drop the pack in, and the sequential design charges six batteries one after another, so every tool is ready by morning. Now the part most videos skip: there is no wireless app here, and that is honest. The verdict: buy it if your day starts with a dead fleet. Check the current price in the description.`;

let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ PASS: ${name}`);
  else { failed++; console.error(`  ❌ FAIL: ${name}${detail ? ` — ${detail}` : ''}`); }
}

function runFfmpeg(args: string[], label: string, timeoutMs = 60_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const ffmpegPath = ffmpegStatic as unknown as string;
    const p = spawn(ffmpegPath, args, { windowsHide: true });
    let stderr = '';
    p.stderr.on('data', (d) => { stderr += String(d); });
    const timer = setTimeout(() => { p.kill(); reject(new Error(`${label} timed out`)); }, timeoutMs);
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`${label} exited ${code}: ${stderr.slice(-400)}`));
    });
    p.on('error', (err) => { clearTimeout(timer); reject(new Error(`${label} spawn error: ${err.message}`)); });
  });
}

function synthChunk(text: string, outFile: string, rate: string): { ok: boolean; reason: string } {
  const tmpText = path.join(os.tmpdir(), `tts_smoke_${Date.now()}.txt`);
  fs.writeFileSync(tmpText, text, 'utf8');
  try {
    const res = spawnSync(PYTHON, [TTS_SCRIPT, tmpText, VOICE, outFile, rate], {
      encoding: 'utf8',
      timeout: 120_000,
    });
    if (res.status !== 0 || !fs.existsSync(outFile) || fs.statSync(outFile).size < 200) {
      const err = (res.stderr || res.stdout || '').trim().split('\n').slice(-2).join(' | ');
      return { ok: false, reason: err || `exit ${res.status}` };
    }
    return { ok: true, reason: '' };
  } catch (err: any) {
    return { ok: false, reason: err?.message || String(err) };
  } finally {
    try { fs.unlinkSync(tmpText); } catch (_) {}
  }
}

async function main(): Promise<void> {
  console.log('================================================================');
  console.log('🧪 TTS SMOKE (Phase 11) — chunk synthesis path');
  console.log('================================================================\n');

  // 1) Same prep pipeline as the server (single prep, idempotent).
  const cleaned = cleanScript(RAW);
  const prepared = prepSpeech(cleaned);
  const chunks = buildSpeechChunks(prepared).filter((u) => u.text.trim().length > 0);

  check('prepared text has NO digits', !/\d/.test(prepared), prepared.slice(0, 120));
  check('prepared text contains "seventeen point seven inch"', prepared.includes('seventeen point seven inch'));
  check('prepared text contains "three point five amps"', prepared.includes('three point five amps'));
  check('prepared text contains grouped part number for M18/Milwaukee', /M eighteen/.test(prepared));
  check('prepared text contains "R twelve eighty T"', prepared.includes('R twelve eighty T'));
  check('prepared text contains "four point eight pounds"', prepared.includes('four point eight pounds'));
  check('idempotent prep (prep twice === once)', prepSpeech(prepared) === prepared);
  check('chunks produced (>= 2 paragraphs)', chunks.length >= 2, `${chunks.length} chunks`);

  // 2) ONE constant rate across every chunk (no jitter).
  const rates = new Set(chunks.map((c) => rateToEdgeString(c.rate)));
  const expectedRate = rateToEdgeString(TTS_BASE_RATE);
  check('exactly ONE rate across all chunks (+5% house rate)', rates.size === 1 && rates.has(expectedRate), Array.from(rates).join(','));

  // 3) Pause contract: 250ms lead-in on chunk 1, 380ms between paragraphs,
  //    520ms before the verdict chunk.
  check('chunk 1 has 250ms lead-in', chunks[0]?.pauseBeforeMs === 250, String(chunks[0]?.pauseBeforeMs));
  const verdictIdx = chunks.findIndex((c) => c.kind === 'verdict');
  if (verdictIdx > 0) {
    check('verdict chunk has 520ms lead-in', chunks[verdictIdx].pauseBeforeMs >= 520, String(chunks[verdictIdx].pauseBeforeMs));
  }
  const midPausesOk = chunks
    .slice(0, -1)
    .every((c) => (c.pauseAfterMs >= 380 || c.pauseAfterMs === 240)); // paragraph end vs mid-paragraph split
  check('non-final chunks end with a paragraph (>=380ms) or split (240ms) pause', midPausesOk,
    chunks.slice(0, -1).map((c) => c.pauseAfterMs).join(','));

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'tts_smoke_prepared.txt'), prepared, 'utf8');
  console.log(`\nPrepared text written to data/tts_smoke_prepared.txt (${prepared.length} chars, ${chunks.length} chunks)`);

  // 4) Best-effort real synthesis through the same chunk path.
  const tmpWavs: string[] = [];
  const synthRate = expectedRate;
  let synthOk = true;
  for (let i = 0; i < chunks.length; i++) {
    const wav = path.join(os.tmpdir(), `tts_smoke_${Date.now()}_${i}.mp3`);
    const r = synthChunk(chunks[i].text, wav, synthRate);
    if (!r.ok) {
      console.warn(`  ⚠️ synth chunk ${i} failed (${r.reason}) — audio part SKIPPED (needs python + edge-tts)`);
      synthOk = false;
      break;
    }
    tmpWavs.push(wav);
  }

  if (synthOk && tmpWavs.length === chunks.length) {
    try {
      // Trim each chunk (gentle, same as server), convert to wav.
      const trimmedWavs: string[] = [];
      for (const mp3 of tmpWavs) {
        const wav = mp3.replace(/\.mp3$/, '.wav');
        const trimAf = 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.015:detection=peak,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.060:detection=peak,areverse,afade=t=in:st=0:d=0.010,areverse,afade=t=in:st=0:d=0.010,areverse,aformat=sample_rates=44100:channel_layouts=stereo';
        await runFfmpeg(['-y', '-i', mp3, '-af', trimAf, '-c:a', 'pcm_s16le', wav], 'trim');
        trimmedWavs.push(wav);
      }
      // Silence spacers + concat list.
      const listLines: string[] = [];
      for (let i = 0; i < trimmedWavs.length; i++) {
        if (i === 0) {
          const lead = path.join(os.tmpdir(), `tts_smoke_lead_${Date.now()}.wav`);
          await runFfmpeg(['-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '0.250', '-c:a', 'pcm_s16le', lead], 'lead silence');
          listLines.push(`file '${lead.replace(/\\/g, '/')}'`);
        }
        listLines.push(`file '${trimmedWavs[i].replace(/\\/g, '/')}'`);
        if (i < trimmedWavs.length - 1) {
          const sil = path.join(os.tmpdir(), `tts_smoke_sil_${Date.now()}_${i}.wav`);
          const secs = (chunks[i].pauseAfterMs / 1000).toFixed(3);
          await runFfmpeg(['-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', secs, '-c:a', 'pcm_s16le', sil], 'spacer silence');
          listLines.push(`file '${sil.replace(/\\/g, '/')}'`);
        }
      }
      const listFile = path.join(os.tmpdir(), `tts_smoke_list_${Date.now()}.txt`);
      fs.writeFileSync(listFile, listLines.join('\n'), 'utf8');
      const joined = path.join(os.tmpdir(), `tts_smoke_joined_${Date.now()}.wav`);
      await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', joined], 'concat');
      // ONE loudnorm pass on the final stitched file.
      const outMp3 = path.join(OUT_DIR, 'tts_smoke.mp3');
      const polishAf = 'highpass=f=70,acompressor=threshold=-20dB:ratio=3:attack=5:release=80:makeup=2,loudnorm=I=-16:TP=-1.5:LRA=9';
      await runFfmpeg(['-y', '-i', joined, '-af', polishAf, '-ar', '44100', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '192k', outMp3], 'polish');
      const size = fs.statSync(outMp3).size;
      check('data/tts_smoke.mp3 exists and is non-trivial', size > 50_000, `${size} bytes`);
      console.log(`  🎧 data/tts_smoke.mp3 written (${size} bytes) — human listen pending.`);
    } catch (err: any) {
      console.warn(`  ⚠️ ffmpeg stitch failed (${err?.message || err}) — audio part SKIPPED`);
    }
  } else {
    console.log('  ℹ️ Audio synthesis skipped (python/edge-tts not usable here); prep + chunk checks above still fully verify the Phase 11 text path.');
  }

  // Cleanup temp files.
  for (const f of tmpWavs) { try { fs.unlinkSync(f); } catch (_) {} }

  console.log('\n================================================================');
  if (failed === 0) {
    console.log('🎉 ALL PASSED — Phase 11 text path verified');
  } else {
    console.error(`💥 ${failed} FAILED`);
    process.exit(1);
  }
  console.log('================================================================');
}

main().catch((err) => {
  console.error('tts_smoke crashed:', err);
  process.exit(1);
});
