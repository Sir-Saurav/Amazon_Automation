/**
 * Pronunciation audition (Phase 10.3).
 *
 * For every lexicon entry (DEFAULT_PRONUNCIATION + data/pronunciation.json)
 * it synthesizes "Here is the <word> review." twice via scripts/tts_generator.py:
 * once with the word as written (raw) and once with the respelled form, saving
 * to data/pron_audition/<word>_raw.mp3 / <word>_respelled.mp3 plus an index.html
 * with two audio players per row.
 *
 * Run: npx tsx scripts/pronunciation_audition.ts
 * Standalone: no server import, no AI calls. Missing Python/edge-tts is
 * tolerated (files just fail to generate; the index still lists them).
 */

import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { DEFAULT_PRONUNCIATION } from '../src/utils/speechPrep';
import { rateToEdgeString, TTS_BASE_RATE } from '../src/utils/speechPrep';

const ROOT = process.cwd();
const AUDITION_DIR = path.join(ROOT, 'data', 'pron_audition');
const TTS_SCRIPT = path.join(ROOT, 'scripts', 'tts_generator.py');
// The curated default voice (matches the server's first choice; override via env).
const VOICE = process.env.PRON_AUDITION_VOICE || 'en-US-AndrewMultilingualNeural';
const PYTHON = process.env.PRON_AUDITION_PYTHON || 'python';

function loadUserLexicon(): Record<string, string> {
  const file = path.join(ROOT, 'data', 'pronunciation.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' && !k.startsWith('_')) out[k] = v;
      }
      return out;
    }
  } catch {
    // No user file — default lexicon only.
  }
  return {};
}

function safeFileName(word: string): string {
  return word.replace(/[^A-Za-z0-9-]/g, '_');
}

function synthesize(text: string, outFile: string): boolean {
  const tmpText = outFile.replace(/\.mp3$/, '.txt');
  fs.writeFileSync(tmpText, text, 'utf8');
  const rate = rateToEdgeString(TTS_BASE_RATE);
  const res = spawnSync(PYTHON, [TTS_SCRIPT, tmpText, VOICE, outFile, rate], {
    encoding: 'utf8',
    timeout: 120_000,
  });
  try {
    fs.unlinkSync(tmpText);
  } catch {
    // ignore
  }
  const ok = res.status === 0 && fs.existsSync(outFile) && fs.statSync(outFile).size > 200;
  if (!ok) {
    const err = (res.stderr || res.stdout || '').trim().split('\n').slice(-2).join(' | ');
    console.warn(`[audition] FAILED ${path.basename(outFile)}: ${err || 'no output'}`);
  }
  return ok;
}

function main(): void {
  const merged = { ...DEFAULT_PRONUNCIATION, ...loadUserLexicon() };
  fs.mkdirSync(AUDITION_DIR, { recursive: true });

  const rows: Array<{ word: string; respelling: string; rawOk: boolean; respOk: boolean }> = [];
  for (const [word, respelling] of Object.entries(merged)) {
    const base = safeFileName(word);
    const rawFile = path.join(AUDITION_DIR, `${base}_raw.mp3`);
    const respFile = path.join(AUDITION_DIR, `${base}_respelled.mp3`);
    const sentence = `Here is the ${word} review.`;
    const respelledSentence = `Here is the ${respelling} review.`;
    console.log(`[audition] ${word} -> "${respelling}"`);
    const rawOk = synthesize(sentence, rawFile);
    const respOk = synthesize(respelledSentence, respFile);
    rows.push({ word, respelling, rawOk, respOk });
  }

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Pronunciation audition</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 2rem; }
  table { border-collapse: collapse; }
  td, th { border: 1px solid #ccc; padding: 6px 10px; text-align: left; }
  audio { width: 260px; }
  .missing { color: #b00; font-size: 12px; }
</style>
</head>
<body>
<h1>Pronunciation audition (${new Date().toISOString()})</h1>
<p>Listen to each pair and edit <code>data/pronunciation.json</code> when the respelled version is not clearly better (or the raw one is already fine — then delete the entry).</p>
<table>
<tr><th>Word</th><th>Respelling</th><th>Raw</th><th>Respelled</th></tr>
${rows
    .map(
      (r) => `<tr>
  <td>${r.word}</td>
  <td>${r.respelling}</td>
  <td>${r.rawOk ? `<audio controls src="${safeFileName(r.word)}_raw.mp3"></audio>` : '<span class="missing">missing</span>'}</td>
  <td>${r.respOk ? `<audio controls src="${safeFileName(r.word)}_respelled.mp3"></audio>` : '<span class="missing">missing</span>'}</td>
</tr>`,
    )
    .join('\n')}
</table>
</body>
</html>
`;
  fs.writeFileSync(path.join(AUDITION_DIR, 'index.html'), html, 'utf8');
  const failed = rows.filter((r) => !r.rawOk || !r.respOk).length;
  console.log(`[audition] done: ${rows.length} entries, ${failed} with missing audio. Open data/pron_audition/index.html`);
}

main();
