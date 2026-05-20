/**
 * Merges GitHub Actions workflow inputs into ci-products.json
 * Supports:
 *   - amazon_urls + affiliate_links (one per line, recommended)
 *   - legacy: products field with amazon_url|affiliate_link per line
 */
import fs from 'fs';

function lines(raw) {
  return (raw || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 6);
}

const amazonUrls = lines(process.env.AMAZON_URLS);
const affiliateLinks = lines(process.env.AFFILIATE_LINKS);
const legacyProducts = lines(process.env.PRODUCTS_LEGACY);

let products = [];

if (amazonUrls.length > 0 && affiliateLinks.length > 0) {
  if (amazonUrls.length !== affiliateLinks.length) {
    throw new Error(
      `Line count mismatch: ${amazonUrls.length} Amazon URL(s) but ${affiliateLinks.length} affiliate link(s). ` +
        'Add one affiliate link per product, on the same line number as each Amazon URL.',
    );
  }
  products = amazonUrls.map((amazonUrl, i) => {
    const affiliateLink = affiliateLinks[i];
    if (!amazonUrl.startsWith('http')) {
      throw new Error(`Amazon URL line ${i + 1} must start with http(s)://`);
    }
    if (!affiliateLink.startsWith('http')) {
      throw new Error(`Affiliate link line ${i + 1} must start with http(s):// — required for QR code and earnings.`);
    }
    return { amazonUrl, affiliateLink };
  });
} else if (legacyProducts.length > 0) {
  products = legacyProducts.map((line, i) => {
    const parts = line.split('|').map((s) => s.trim());
    if (parts.length < 2 || !parts[0].startsWith('http') || !parts[1].startsWith('http')) {
      throw new Error(`Line ${i + 1}: use amazon_url|affiliate_link or use separate amazon_urls + affiliate_links fields.`);
    }
    return { amazonUrl: parts[0], affiliateLink: parts[1] };
  });
} else if (amazonUrls.length > 0 && affiliateLinks.length === 0) {
  throw new Error(
    'Affiliate link(s) are required. Fill in the "affiliate_links" field (one per line). ' +
      'These are used for the on-video QR code and YouTube description.',
  );
} else {
  throw new Error('No products provided. Fill in amazon_urls and affiliate_links (one line each per product).');
}

if (products.length === 0) {
  throw new Error('No products parsed.');
}

fs.writeFileSync('ci-products.json', JSON.stringify(products, null, 2));

const out = process.env.GITHUB_OUTPUT;
if (out) {
  fs.appendFileSync(out, `count=${products.length}\n`);
}

console.log(`Parsed ${products.length} product(s):`);
for (const p of products) {
  const shortAff = p.affiliateLink.length > 48 ? p.affiliateLink.slice(0, 45) + '...' : p.affiliateLink;
  console.log(`  • ${p.amazonUrl}`);
  console.log(`    affiliate: ${shortAff}`);
}
