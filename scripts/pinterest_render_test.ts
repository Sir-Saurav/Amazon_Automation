/**
 * Render real stored packs through the full video path (voice via a running server's /api/tts,
 * QR, music bed) into test_output/pinterest/ — without touching the product library.
 * Usage: npx tsx scripts/pinterest_render_test.ts <packId> [templates=editorial,threeways,moodboard,details] [variant]
 * Needs the app on PORT_TEST (default 4100) for the voice.
 */
import fs from 'fs';
import path from 'path';
import { buildVideoTemplate, buildVideoCover, voiceScript, type VideoTemplateKey } from '../src/pinterest/templates';
import { renderStill } from '../src/pinterest/renderer';
import { searchPhrases, descriptor, fixCase, seoTitle, seoDescription } from '../src/pinterest/pinSeo';
import { loadImages, renderVideo } from '../src/pinterest/renderer';
import { getFontCss } from '../src/pinterest/fonts';
import axios from 'axios';
import { deriveVoice, buildPinPack } from '../src/pinterest/copyEngine';
import { synthScript } from '../src/pinterest/voice';
import { cuteQrSvg } from '../src/pinterest/qr';
import { PALETTES } from '../src/pinterest/brand';
import { productDir, readJson } from '../src/pinterest/store';

const [packId, tplArg, variantArg] = process.argv.slice(2);
const port = Number(process.env.PORT_TEST || 4100);
const out = path.resolve('test_output/pinterest');
fs.mkdirSync(out, { recursive: true });

(async () => {
  let dir = productDir(packId);
  let pack = readJson<any>(path.join(dir, 'pack.json'), null);
  let imageUrls = readJson<string[]>(path.join(dir, 'images.json'), []);
  if (/^https?:/.test(packId)) {
    // Fresh product: scrape with the app's own scraper and write AI copy, all inside test_output.
    const asin = (packId.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/) || [])[1] || 'TEST';
    const scraped = (await axios.post(`http://127.0.0.1:${port}/api/scrape`, { url: `https://www.amazon.com/dp/${asin}` }, { timeout: 180000 })).data;
    console.log('variations:', JSON.stringify(scraped.variations));
    pack = await buildPinPack({
      id: asin, asin, link: `https://www.amazon.com/dp/${asin}?tag=${process.env.AMAZON_ASSOCIATE_TAG || 'saurav80600-20'}`, product: scraped,
      aiCall: async (prompt) => (await axios.post(`http://127.0.0.1:${port}/api/generate-text`, { prompt }, { timeout: 160000 })).data.text,
    });
    dir = path.join(out, `pack_${asin}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'pack.json'), JSON.stringify(pack, null, 2));
    const bad = (u: string) => /play-button|PKmb|sprite|transparent-pixel|_SR75|_US40_|_SS40_|icon|logo/i.test(u);
    const main = (scraped.mainImages || []).map((i: any) => i.src).filter((u: string) => !bad(u));
    imageUrls = Array.from(new Set([...(scraped.colorImages || []).filter((u: string) => !bad(u)), ...main.filter((u: string) => /\/I\/[6-9]\d/.test(u)), ...main]));
    console.log('pack:', pack.source, pack.shortName, '| sizes', pack.sizes, '| colors', pack.colors?.length, '| forYou', pack.forYou, '| goodToKnow', pack.goodToKnow, '| warnings', pack.warnings.length);
  }
  if (!pack) throw new Error(`no pack ${packId}`);
  const images = await loadImages(imageUrls, 7);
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
    const f = path.join(out, `story_${pack.id}_${t}.mp4`);
    fs.writeFileSync(f.replace(/\.mp4$/, '.html'), built.html);
    const r = await renderVideo(built.html, { duration: built.duration, coverTime: built.coverTime, outPath: f, musicSeed: 3 + variant, musicBed: true, voice });
    const k = searchPhrases(packV, packV.boards[0] || 'amazon_finds')[variant % 3] || `${packV.productType} outfit idea`;
    await renderStill(buildVideoCover(ctx, `${k} idea`, fixCase(descriptor(packV)), variant), { width: 1080, height: 1920, outPath: r.coverPath });
    const title = seoTitle(packV, variant, packV.boards[0] || 'amazon_finds');
    console.log(`TITLE: ${title}
${seoDescription(packV, variant, title, packV.boards[0] || 'amazon_finds', packV.link)}`);
    console.log(`${t}: ${built.duration.toFixed(1)}s, ${lines.length} beats, ${r.frames} frames in ${(r.renderMs / 1000).toFixed(0)}s, voice ${r.voiceLines}/${lines.length}, music ${r.music}`);
    lines.forEach((l, i) => console.log(`   ${built.voiceStarts[i]?.toFixed(1).padStart(5)}s  ${l}`));
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
