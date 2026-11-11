/**
 * Fixture helper (Phase 13.1): find candidate Amazon ASINs for the eval
 * products by scraping Amazon search results through the app's configured
 * ScrapingBee key. Prints candidate (asin, title) pairs.
 * Run: npx tsx scripts/find_fixture_asins.ts "search terms" ...
 */
import axios from 'axios';
import * as fs from 'fs';
import * as path from 'path';

function loadEnvKey(name: string): string {
  if (process.env[name]) return process.env[name] as string;
  const envPath = path.join(process.cwd(), '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(new RegExp(`^\\s*${name}\\s*=\\s*(.+)\\s*$`));
      if (m) return m[1].trim().replace(/^["']|["']$/g, '');
    }
  }
  return '';
}

const SEARCHES = process.argv.slice(2);
if (SEARCHES.length === 0) {
  console.error('usage: npx tsx scripts/find_fixture_asins.ts "query" ...');
  process.exit(1);
}

const KEY = loadEnvKey('SCRAPINGBEE_API_KEY');
if (!KEY) { console.error('SCRAPINGBEE_API_KEY not found'); process.exit(1); }

function extract(html: string): Array<{ asin: string; title: string }> {
  const out: Array<{ asin: string; title: string }> = [];
  const seen = new Set<string>();
  const re = /data-asin="([A-Z0-9]{10})"[\s\S]{0,6000}?<span[^>]*>([^<]{15,220})<\/span>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const asin = m[1];
    const title = m[2].replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').trim();
    if (seen.has(asin) || title.length < 15) continue;
    seen.add(asin);
    out.push({ asin, title });
    if (out.length >= 8) break;
  }
  return out;
}

for (const q of SEARCHES) {
  try {
    const res = await axios.get(`https://r.jina.ai/https://www.amazon.com/s?k=${encodeURIComponent(q)}`, {
      timeout: 120_000,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      validateStatus: () => true,
    });
    const md = String(res.data || '');
    // Product titles appear as markdown headings right after /dp/<ASIN> links.
    const out: Array<{ asin: string; title: string }> = [];
    const seen = new Set<string>();
    const re = /\/dp\/([A-Z0-9]{10})[^\]\n]*\)?\]?\s*\n+#{0,3}[^\n]*\n#{1,4}\s*\[?([^\]\n]{15,180})/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(md))) {
      const asin = m[1];
      const title = m[2].replace(/&amp;/g, '&').trim();
      if (seen.has(asin) || /sponsored-ads/i.test(md.slice(m.index - 400, m.index))) continue;
      seen.add(asin);
      out.push({ asin, title });
      if (out.length >= 6) break;
    }
    if (out.length === 0) {
      // Fallback: list every dp ASIN with nearby text.
      const re2 = /\/dp\/([A-Z0-9]{10})/g;
      let m2: RegExpExecArray | null;
      while ((m2 = re2.exec(md)) && out.length < 10) {
        if (seen.has(m2[1])) continue;
        seen.add(m2[1]);
        out.push({ asin: m2[1], title: '(see nearby text)' });
      }
    }
    console.log(`\n== ${q} ==`);
    for (const c of out) console.log(`  ${c.asin}  ${c.title.slice(0, 110)}`);
    if (out.length === 0) console.log('  (no dp ASINs found in Jina output)');
  } catch (err: any) {
    console.log(`\n== ${q} == FAILED: ${err?.message || err}`);
  }
}
