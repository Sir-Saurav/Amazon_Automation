/**
 * Render every Gadget Space design for one live-scraped fixture, offline (no AI, no voice):
 *   npx tsx scripts/gadget_render_test.ts [fixture-name-part] [--video]
 * Output: docs/render-preview/gadget/<fixture>/
 */
import fs from 'fs';
import path from 'path';
import { buildTechPack } from '../src/pinterest/gadget/techCopy';
import { finishImages } from '../src/pinterest/gadget/imageFx';
import { buildTechImage, buildTechVideo, buildTechVideoCover, availableImageTemplates, type TechImageKey } from '../src/pinterest/gadget/techTemplates';
import { techQrSvg } from '../src/pinterest/gadget/techQr';
import { TECH_PALETTES } from '../src/pinterest/gadget/brand';
import { loadImages, renderStill, renderVideo, getBrowser } from '../src/pinterest/renderer';
import { getTechFontCss } from '../src/pinterest/fonts';

(async () => {
  const want = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'smart_plug';
  const video = process.argv.includes('--video');
  const file = fs.readdirSync('fixtures').find((f) => f.includes(want) && f.endsWith('_raw.json'));
  if (!file) throw new Error(`no fixture matching ${want}`);
  const p = JSON.parse(fs.readFileSync(path.join('fixtures', file), 'utf8'));
  const pack = await buildTechPack({ id: file.replace(/_raw\.json$/, ''), link: 'https://www.amazon.com/dp/B079B7SHD8?tag=test-20', product: p });
  const urls = (p.mainImages || []).filter((i: any) => !i.isCustomerPhoto).map((i: any) => i.src);
  console.log(`${pack.shortName}: ${urls.length} photos, palette ${pack.palette}`);
  const t0 = Date.now();
  const raw = await loadImages(urls, 7);
  const images = await finishImages(raw);
  console.log(`images: ${images.length} (${images.filter((i) => i.cutout).length} cut out) in ${Date.now() - t0} ms`);
  const out = path.resolve('docs/render-preview/gadget', pack.id);
  fs.mkdirSync(out, { recursive: true });
  for (const [i, img] of images.entries()) if (img.cutout) fs.writeFileSync(path.join(out, `cutout_${i}.webp`), Buffer.from(img.cutout.split(',')[1], 'base64'));
  const fontCss = await getTechFontCss();
  const heads: Record<TechImageKey, string> = { spotlight: pack.hooks[0], anatomy: `${pack.shortName}: what it does`, reasons: `${pack.features.length} reasons to get the ${pack.productType}`, verdict: `Is the ${pack.productType} for you?`, specsheet: `${pack.keyword}`, lifestyle: pack.hooks[1] || pack.hooks[0] };
  for (const [v, t] of availableImageTemplates(images).entries()) {
    const html = buildTechImage(t, { pack, images, fontCss, variant: v }, heads[t]);
    const f = path.join(out, `pin_${t}.jpg`);
    await renderStill(html, { width: 1000, height: 1500, outPath: f });
    console.log('wrote', f);
  }
  if (video) {
    const ctx = { pack, images, fontCss, variant: 0, captions: false, qrSvg: techQrSvg(pack.link, TECH_PALETTES[pack.palette], 340) };
    for (const t of ['quick3', 'launch'] as const) {
      const built = buildTechVideo(t, ctx);
      const f = path.join(out, `video_${t}.mp4`);
      const r = await renderVideo(built.html, { duration: built.duration, coverTime: built.coverTime, outPath: f, musicSeed: 1, musicBed: true });
      console.log(`wrote ${f} (${built.duration}s, ${r.frames} frames in ${(r.renderMs / 1000).toFixed(1)}s)`);
    }
    await renderStill(buildTechVideoCover(ctx, `${pack.keyword} idea`, pack.shortName), { width: 1080, height: 1920, outPath: path.join(out, 'video_cover.jpg') });
  }
  await (await getBrowser()).close();
})().catch((e) => { console.error(e); process.exit(1); });
