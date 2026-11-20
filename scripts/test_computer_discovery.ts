/**
 * Unit checks for the Amazon Computers department categories and the video opportunity score.
 * Run: npx tsx scripts/test_computer_discovery.ts
 */

import { COMPUTER_CATEGORIES, COMPUTER_MENU, getComputerCategory, computerSearchSeeds, matchesSubtypes } from '../src/utils/computerCategories';
import { computeVideoOpportunity } from '../src/utils/videoOpportunity';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✅ PASS: ${name}`); }
  else { failed++; console.error(`  ❌ FAIL: ${name}${detail ? ` — ${detail}` : ''}`); }
}

console.log('🧪 Computers department');
const menuKeys = [...COMPUTER_MENU.shopByStore, ...COMPUTER_MENU.bestSellers, ...COMPUTER_MENU.related].filter(k => k !== 'laptops');
check('every menu entry has a category', menuKeys.every(k => getComputerCategory(k)), menuKeys.filter(k => !getComputerCategory(k)).join(','));
check('Amazon menu has 11 stores, 9 best-seller lists, 3 related', COMPUTER_MENU.shopByStore.length === 11 && COMPUTER_MENU.bestSellers.length === 9 && COMPUTER_MENU.related.length === 3);
for (const c of COMPUTER_CATEGORIES) {
  check(`${c.label}: node + ≥20 searches`, /^\d+$/.test(c.node) && c.seeds.length >= 20, `${c.seeds.length} searches`);
  for (const st of c.subtypes) check(`${c.label} › ${st.label}: has queries`, st.queries.length > 0);
}
const monitors = getComputerCategory('monitors')!;
const seeds = computerSearchSeeds(monitors, ['4k', 'oled']).map(s => s.q);
check('selected types are searched first, round-robin', seeds[0] === '4k monitor' && seeds[1] === 'oled monitor', seeds.slice(0, 4).join(' | '));
check('no duplicate searches', new Set(seeds).size === seeds.length);
check('selected types run only on-type searches', seeds.every(q => /4k|5k|oled/.test(q)), seeds.join(' | '));
check('4K type matches a 4K title', matchesSubtypes(monitors, ['4k'], 'LG 27UP850-W 27" UHD (3840 x 2160) IPS Monitor'));
check('4K type rejects a 1080p title', !matchesSubtypes(monitors, ['4k'], 'Sceptre 24-inch FHD 1080p 100Hz Monitor'));
check('PC Gaming mixes nodes (laptops / desktops / monitors)', getComputerCategory('pc_gaming')!.seeds.some(s => typeof s !== 'string' && s.node === '565108'));

console.log('\n🧪 Video opportunity score');
const hit = computeVideoOpportunity({ websiteSalesRank: 120, categoryRank: 2, categoryName: 'Monitors', price: 299, commissionRate: 0.025, discountPercent: 22, brand: 'Samsung', title: 'Samsung 27" Odyssey G5 Gaming Monitor', featureCount: 5, imageCount: 6, sweetSpot: [90, 1200] });
const weak = computeVideoOpportunity({ websiteSalesRank: 850000, price: 9.99, commissionRate: 0.025, brand: 'XYZQ', title: 'XYZQ cable', featureCount: 1, imageCount: 1, sweetSpot: [90, 1200] });
check('best seller + deal + trusted brand → film first', hit.tier === 'film_first', `${hit.score} ${hit.tier}`);
check('slow seller, tiny payout, unknown brand → low priority', weak.tier === 'skip', `${weak.score} ${weak.tier}`);
check('commission per sale computed', hit.estCommission === 7.48, String(hit.estCommission));
check('reasons explain the score', hit.reasons.some(r => /#2 in Monitors/.test(r)) && hit.reasons.some(r => /22% off/.test(r)), hit.reasons.join(' | '));
check('unknown rank is flagged, not invented', computeVideoOpportunity({ price: 100, commissionRate: 0.025, title: 'Dell monitor', brand: 'Dell', featureCount: 5, imageCount: 5 }).reasons.some(r => /No Amazon sales rank/.test(r)));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
