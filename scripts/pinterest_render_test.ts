/**
 * Render real stored packs through the full video path (voice via a running server's /api/tts,
 * QR, music bed) into test_output/pinterest/ — without touching the product library.
 * Usage: npx tsx scripts/pinterest_render_test.ts <packId> [templates=editorial,threeways,moodboard,details] [variant]
 * Needs the app on PORT_TEST (default 4100) for the voice.
 */
import fs from 'fs';
import path from 'path';
import { buildVideoTemplate, voiceScript, type VideoTemplateKey } from '../src/pinterest/templates';
import { loadImages, renderVideo } from '../src/pinterest/renderer';
import { getFontCss } from '../src/pinterest/fonts';
import { deriveVoice } from '../src/pinterest/copyEngine';
import { synthScript } from '../src/pinterest/voice';
import { cuteQrSvg } from '../src/pinterest/qr';
import { PALETTES } from '../src/pinterest/brand';
import { productDir, readJson } from '../src/pinterest/store';

const [packId, tplArg, variantArg] = process.argv.slice(2);
const port = Number(process.env.PORT_TEST || 4100);
const out = path.resolve('test_output/pinterest');
fs.mkdirSync(out, { recursive: true });

(async () => {
  const dir = productDir(packId);
  const pack = readJson<any>(path.join(dir, 'pack.json'), null);
  if (!pack) throw new Error(`no pack ${packId}`);
  const images = await loadImages(readJson<string[]>(path.join(dir, 'images.json'), []), 7);
  const fontCss = await getFontCss();
  const pal = PALETTES[pack.palette as keyof typeof PALETTES];
  const qrSvg = cuteQrSvg(pack.link, { ink: '#3A2A28', eye: pal.key === 'noir' ? '#B8955C' : pal.accent, bg: '#FFFDF8', heart: pal.key === 'noir' ? '#B8955C' : pal.accent }, 360);
  const packV = pack.voice ? pack : { ...pack, voice: deriveVoice(pack) };
  const variant = Number(variantArg || 0);
  for (const t of (tplArg || 'editorial,threeways,moodboard,details').split(',') as VideoTemplateKey[]) {
    const lines = voiceScript(t, packV, variant);
    const vo = await synthScript(lines, 'en-US-AvaMultilingualNeural', path.join(dir, 'voice'), port, (m) => console.warn(m));
    const ctx = { pack: packV, images, fontCss, variant, qrSvg, captions: true, voice: { lines, seconds: vo.map((c) => c.seconds) } };
    const built = buildVideoTemplate(t, ctx);
    const voice = vo.map((c, i) => (c.file ? { file: c.file, at: built.voiceStarts[i] } : null)).filter((x): x is { file: string; at: number } => !!x);
    const f = path.join(out, `story_${packId}_${t}.mp4`);
    fs.writeFileSync(f.replace(/\.mp4$/, '.html'), built.html);
    const r = await renderVideo(built.html, { duration: built.duration, coverTime: built.coverTime, outPath: f, musicSeed: 3 + variant, musicBed: true, voice });
    console.log(`${t}: ${built.duration.toFixed(1)}s, ${lines.length} beats, ${r.frames} frames in ${(r.renderMs / 1000).toFixed(0)}s, voice ${r.voiceLines}/${lines.length}, music ${r.music}`);
    lines.forEach((l, i) => console.log(`   ${built.voiceStarts[i]?.toFixed(1).padStart(5)}s  ${l}`));
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
