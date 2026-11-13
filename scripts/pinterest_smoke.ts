/**
 * Offline smoke test for the BelleBliss Pinterest studio.
 * Usage: npx tsx scripts/pinterest_smoke.ts [fixture.json] [templates=editorial,threeways,moodboard,details] [--ai]
 * Builds a pin pack (house-template copy unless --ai and a server on PORT), renders the chosen video
 * templates + all static pins to test_output/pinterest/, and prints frame timing.
 */
import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { buildPinPack } from '../src/pinterest/copyEngine';
import { buildVideoTemplate, buildImageTemplate, type VideoTemplateKey, type ImageTemplateKey } from '../src/pinterest/templates';
import { loadImages, renderVideo, renderStill, getBrowser } from '../src/pinterest/renderer';
import { getFontCss } from '../src/pinterest/fonts';

const args = process.argv.slice(2);
const fixture = args.find((a) => a.endsWith('.json')) || 'fixtures/fashion/cardigan_lillusory_raw.json';
const tplArg = args.find((a) => /^[a-z,]+$/.test(a));
const templates = (tplArg ? tplArg.split(',') : ['editorial']) as VideoTemplateKey[];
const useAi = args.includes('--ai');
const port = Number(process.env.PORT_TEST || 4100);
const out = path.resolve('test_output/pinterest');
fs.mkdirSync(out, { recursive: true });

(async () => {
  const product = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  const pack = await buildPinPack({
    id: 'smoke', link: 'https://www.amazon.com/dp/TEST?tag=test-20', product,
    aiCall: useAi ? async (prompt) => (await axios.post(`http://127.0.0.1:${port}/api/generate-text`, { prompt }, { timeout: 160000 })).data.text : undefined,
  });
  fs.writeFileSync(path.join(out, 'pack.json'), JSON.stringify(pack, null, 2));
  console.log('source:', pack.source, '| type:', pack.productType, '| name:', pack.shortName, '| palette:', pack.palette);
  console.log('hooks:', pack.hooks);
  console.log('details:', pack.details.map((d) => `${d.headline} — ${d.sub}`));
  console.log('styling:', pack.styling.map((s) => `${s.occasion}: ${s.line}`));
  console.log('pin[0]:', pack.pins[0]?.title, '\n', pack.pins[0]?.description);
  console.log('boards:', pack.boards, '| warnings:', pack.warnings);

  const urls = [...(product.colorImages || []), ...(product.mainImages || []).map((i: any) => i.src)]
    .filter((u: string) => !/play-button|PKmb/i.test(u));
  const big = urls.filter((u: string) => /\/I\/[6-9]\d/.test(u));
  const images = await loadImages(Array.from(new Set([...big, ...urls])), 7);
  console.log(`images: ${images.length} (${images.filter((i) => i.studio).length} studio)`, images.map((i) => `${i.w}x${i.h}${i.studio ? 'S' : 'L'}`).join(' '));
  const fontCss = await getFontCss();
  console.log('font css bytes:', fontCss.length);
  const ctx = { pack, images, fontCss, variant: 0 };

  for (const t of ['hero', 'collage', 'notes'] as ImageTemplateKey[]) {
    const f = path.join(out, `pin_${t}.jpg`);
    await renderStill(buildImageTemplate(t, ctx, t === 'hero' ? pack.hooks[1] : t === 'collage' ? `How to style the ${pack.productType}` : pack.shortName), { width: 1000, height: 1500, outPath: f });
    console.log('wrote', f);
  }
  for (const t of templates) {
    const built = buildVideoTemplate(t, ctx);
    fs.writeFileSync(path.join(out, `${t}.html`), built.html.replace(/data:font\/woff2;base64,[A-Za-z0-9+/=]+/g, '').replace(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g, ''));
    const r = await renderVideo(built.html, { duration: built.duration, coverTime: built.coverTime, outPath: path.join(out, `${t}.mp4`) });
    console.log(`${t}: ${r.frames} frames, ${(r.renderMs / 1000).toFixed(1)}s render (${(r.renderMs / r.frames).toFixed(0)} ms/frame) → ${r.videoPath}`);
  }
  await (await getBrowser()).close();
})().catch((e) => { console.error(e); process.exit(1); });
