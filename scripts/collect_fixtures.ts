/**
 * Fixture collection (Phase 13.1): scrapes the 8 eval products with the app's
 * OWN scraper (/api/scrape — the exact endpoint the UI uses) and saves the raw
 * JSON responses into fixtures/. Requires the dev server running on
 * EVAL_SCRAPE_BASE (default http://127.0.0.1:4310).
 *
 * Run: npx tsx scripts/collect_fixtures.ts [baseUrl]
 */
import axios from 'axios';
import * as fs from 'fs';
import * as path from 'path';

const BASE = process.env.EVAL_SCRAPE_BASE || process.argv[2] || 'http://127.0.0.1:4310';

const PRODUCTS: Array<{ slug: string; url: string }> = [
  { slug: 'laptop_asus_vivobook_go15', url: 'https://www.amazon.com/dp/B0HBFKJLZW' },
  { slug: 'monitor_dell_se2726h', url: 'https://www.amazon.com/dp/B0GLRCN2SW' },
  { slug: 'bookshelf_speaker_edifier_r1280t', url: 'https://www.amazon.com/dp/B0CSP49G2B' },
  { slug: 'milwaukee_48-59-1806', url: 'https://www.amazon.com/dp/B00BYGHV0Q' },
  { slug: 'aa_rechargeable_energizer_16pack', url: 'https://www.amazon.com/dp/B07TD6BJ9G' },
  { slug: 'stereo_amplifier_fosi_bt20a_max', url: 'https://www.amazon.com/dp/B0GDDNQSZQ' },
  { slug: 'smart_plug_kasa_hs103', url: 'https://www.amazon.com/dp/B079B7SHD8' },
  { slug: 'surge_protector_anker_powerstrip', url: 'https://www.amazon.com/dp/B09SG2Q23M' },
];

async function main(): Promise<void> {
  const dir = path.join(process.cwd(), 'fixtures');
  fs.mkdirSync(dir, { recursive: true });
  let failed = 0;
  for (const p of PRODUCTS) {
    const outFile = path.join(dir, `${p.slug}_raw.json`);
    if (fs.existsSync(outFile) && fs.statSync(outFile).size > 1000) {
      console.log(`✓ ${p.slug} already collected, skipping`);
      continue;
    }
    process.stdout.write(`scraping ${p.slug} ... `);
    try {
      const res = await axios.post(`${BASE}/api/scrape`, { url: p.url }, { timeout: 240_000 });
      const data = res.data;
      const title = String(data.productTitle || '');
      const bullets = (data.featureBullets || []).length;
      const specs = (data.specsList || []).length;
      if (!title || title.length < 10) throw new Error(`bad scrape (title empty), provider=${data.provider}`);
      fs.writeFileSync(outFile, JSON.stringify({ scrapedUrl: p.url, scrapedAt: new Date().toISOString(), provider: data.provider, ...data }, null, 2), 'utf8');
      console.log(`OK "${title.slice(0, 70)}" bullets=${bullets} specs=${specs} provider=${data.provider}`);
    } catch (err: any) {
      failed++;
      console.log(`FAILED: ${err?.message || err}`);
    }
  }
  if (failed > 0) {
    console.error(`${failed} fixture(s) failed to scrape — rerun this script to retry`);
    process.exit(1);
  }
  console.log('All fixtures collected.');
}

main();
