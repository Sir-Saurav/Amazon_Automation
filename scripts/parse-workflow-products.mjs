/**
 * Merges GitHub Actions workflow inputs into ci-products.json
 * Supports 6 separate amazon_link/affiliate_link pairs.
 */
import fs from 'fs';

const products = [];

for (let i = 1; i <= 6; i++) {
  const amazonUrl = process.env[`AMAZON_LINK_${i}`]?.trim();
  const affiliateLink = process.env[`AFFILIATE_LINK_${i}`]?.trim();

  if (amazonUrl && affiliateLink) {
    if (!amazonUrl.startsWith('http')) {
      throw new Error(`Product ${i}: Amazon URL must start with http(s)://`);
    }
    if (!affiliateLink.startsWith('http')) {
      throw new Error(`Product ${i}: Affiliate link must start with http(s)://`);
    }
    products.push({ amazonUrl, affiliateLink });
  } else if (amazonUrl || affiliateLink) {
    // One is present, the other is not
    if (i === 1 && !amazonUrl) {
      throw new Error('At least Product 1 Amazon Link is required.');
    }
    console.warn(`⚠️ Warning: Product ${i} skipped because it's missing either an Amazon link or an affiliate link.`);
  }
}

if (products.length === 0) {
  throw new Error('At least one product (Amazon Link + Affiliate Link) is required.');
}

fs.writeFileSync('ci-products.json', JSON.stringify(products, null, 2));

const out = process.env.GITHUB_OUTPUT;
if (out) {
  fs.appendFileSync(out, `count=${products.length}\n`);
}

console.log(`Parsed ${products.length} product(s):`);
for (let i = 0; i < products.length; i++) {
  const p = products[i];
  const shortAff = p.affiliateLink.length > 48 ? p.affiliateLink.slice(0, 45) + '...' : p.affiliateLink;
  console.log(`  • Product ${i + 1}: ${p.amazonUrl}`);
  console.log(`    affiliate: ${shortAff}`);
}
