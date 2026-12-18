/**
 * Unit checks for the Amazon Computers department categories and the video opportunity score.
 * Run: npx tsx scripts/test_computer_discovery.ts
 */

import { COMPUTER_CATEGORIES, COMPUTER_MENU, getComputerCategory, computerSearchSeeds, matchesSubtypes } from '../src/utils/computerCategories';
import { computeVideoOpportunity } from '../src/utils/videoOpportunity';
import { HANDPICKED_FAMILIES, HANDPICKED_GROUPS, handpickedSeeds, handpickedFamilyOf, isProvenSeller, spreadFamilies, capPerFamily, handpickedProductKey, handpickedPageJobs, handpickedPlaces, capPerBrandFamily } from '../src/utils/handpickedElectronics';
import { alternativeNames, extractBrandModel } from '../src/utils/youtubeDemand';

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
  check(`${c.label}: node + ≥20 searches`, (c.key === 'handpicked_electronics' ? c.node === '' : /^\d+$/.test(c.node)) && c.seeds.length >= 20, `${c.seeds.length} searches`);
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

console.log('\n🧪 Handpicked Electronics: every kind of electronics');
const fam = (t: string, pref?: string) => handpickedFamilyOf(t, pref)?.key;
const firstThree = handpickedSeeds().slice(0, 36).map(x => x.family);
check('first 3 pages search 36 different product types', new Set(firstThree).size === 36);
check('keyboards/mice and routers are 2 of the families, not the bulk', HANDPICKED_FAMILIES.filter(f => ['pc_gear', 'mesh_router'].includes(f.key)).length === 2 && HANDPICKED_FAMILIES.length >= 40);
check('every type chip has products', HANDPICKED_GROUPS.every(g => handpickedSeeds([g.key]).length > 0));
check('a type chip searches only its own families', handpickedSeeds(['tv']).every(x => ['tv', 'streaming', 'projector'].includes(x.family)));
const FAMS: Array<[string, string | undefined, string?]> = [
  ['Apple AirPods Pro 3 Wireless Earbuds with Active Noise Cancellation', 'earbuds'],
  ['LG 65 inch Class OLED evo AI C6 4K Smart TV (65C6, 2026 Model)', 'tv'],
  ['Amazon Echo Show 21 (newest model), Full HD 21" kitchen hub for home organization with Fire TV', 'smart_speaker', 'tv'],
  ['Ring Battery Doorbell 2K (newest model), Speckled Gray', 'doorbell', 'security_camera'],
  ['PlayStation®5 Digital Edition – 825GB', 'console'],
  ['Nintendo Switch 2 System', 'console'],
  ['Meta Quest 3S 128GB | VR Headset — Golf+ Included', 'vr', 'console'],
  ['Anker 140W Max 4-Port GaN Charging Blocks,Smart Display for MacBook', 'charger', 'smart_speaker'],
  ['Screen Protector for Apple Watch SE 3 40mm', undefined, 'smartwatch'],
  ['Amazfit Bip 6 Smartwatch, 46mm, GPS, 14 Day Battery', 'smartwatch'],
];
for (const [t, want, pref] of FAMS) check(`${t.slice(0, 48)} → ${want || 'dropped'}`, fam(t, pref) === want, String(fam(t, pref)));
check('slow or unranked sellers are left out', isProvenSeller(9) && isProvenSeller(undefined, 5) && !isProvenSeller(91336) && !isProvenSeller());
const demo = [...Array(5).fill('mouse').map((f, i) => ({ f, s: 90 - i })), { f: 'tv', s: 86 }, { f: 'drone', s: 85 }];
check('the top of the page mixes product types', new Set(spreadFamilies(demo, x => x.f, x => x.s).slice(0, 3).map(x => x.f)).size === 3);
check('"pick top 10" takes at most 2 of a type', capPerFamily(demo, x => x.f, 2, 10).filter(x => x.f === 'mouse').length === 2);
check('sizes of one product count once', handpickedProductKey({ asin: 'A', brand: 'INSIGNIA', family: 'tv', websiteSalesRank: 14 }) === handpickedProductKey({ asin: 'B', brand: 'Insignia', family: 'tv', websiteSalesRank: 14 }));

console.log('\n🧪 Handpicked: laptops and every category best sellers');
const p1 = handpickedPageJobs(1).jobs;
check('page 1 reads two pages of Amazon\'s laptop best-seller list', p1.filter(j => j.list === 'laptop').map(j => j.itemPage).join() === '1,2');
check('page 3 continues the laptop list at places 41-60', handpickedPageJobs(3).jobs.filter(j => j.list === 'laptop').map(j => j.itemPage).join() === '5,6');
check('best-seller lists for TVs, watches, tablets, monitors, consoles', ['tv', 'smartwatch', 'tablet', 'monitor', 'console', 'headphones'].every(k => p1.some(j => j.list === k && j.sort === 'Featured')));
check('the Computers chip keeps the laptop list', handpickedPageJobs(1, ['computers']).jobs.some(j => j.list === 'laptop') && !handpickedPageJobs(1, ['computers']).jobs.some(j => j.list === 'tv'));
check('laptop keyword searches use the Laptops node without popularity sort', handpickedSeeds(['computers']).filter(s => s.family === 'laptop').every(s => s.node === '565108' && !s.sort));
check('families without a list are searched on the first pages', p1.filter(j => !j.list).every(j => !['laptop', 'tv', 'smartwatch', 'tablet'].includes(j.family)));
const firstPages = new Set([1, 2, 3, 4].flatMap(n => handpickedPageJobs(n).jobs.filter(j => !j.list).map(j => j.family)));
check('every unlisted family is searched within 4 pages', HANDPICKED_FAMILIES.filter(f => !['laptop', 'tv', 'earbuds', 'headphones', 'smartwatch', 'tablet', 'ereader', 'monitor', 'desktop', 'console', 'gaming_headset', 'security_camera', 'doorbell', 'smart_speaker', 'streaming', 'camera'].includes(f.key)).every(f => firstPages.has(f.key)));
check('laptops get 8 places, TVs 5, routers 4, strays 1', handpickedPlaces('laptop', true, false) === 8 && handpickedPlaces('tv', true, false) === 5 && handpickedPlaces('mesh_router', true, false) === 4 && handpickedPlaces('laptop', false, false) === 1);
for (const t of ['ASUS Zenbook 14 OLED UX3405 14" 3K Touch, Intel Core Ultra 7', 'Lenovo IdeaPad Slim 3i 15.6" FHD, Intel Core i5', 'Dell Chromebook 11 3100 11.6" Chromebook', 'HP OmniBook 3 16 inch Next Gen AI PC']) {
  check(`laptop by series name: ${t.slice(0, 30)}`, handpickedFamilyOf(t, 'laptop')?.key === 'laptop');
}
check('Legion Go is a console, not a laptop', handpickedFamilyOf('Lenovo Legion Go S Gaming Handheld, 8" display', 'laptop')?.key === 'console');
const apple = ['laptop', 'laptop', 'laptop', 'laptop', 'earbuds', 'tablet'].map((family, i) => ({ brand: 'Apple', title: 'Apple x', family, i }));
const capped = capPerBrandFamily(apple, 3);
check('Apple can show MacBooks AND AirPods AND an iPad (cap is per type)', capped.length === 5 && capped.filter(x => x.family === 'laptop').length === 3);

console.log('\n🧪 YouTube names for non-PC products');
const names = (t: string, b?: string) => [extractBrandModel(t, b)?.name, ...alternativeNames(t, b).map(a => a.name)].filter(Boolean);
check('PS5', names('PlayStation®5 Digital Edition – 825GB', 'PlayStation').includes('ps5'));
check('LG C6 from "LG 65 inch Class OLED evo AI C6"', names('LG 65 inch Class OLED evo AI C6 4K Smart TV (65C6)', 'LG').includes('lg c6'));
check('Dell SE2426H from "Dell 24 Monitor - SE2426H"', names('Dell 24 Monitor - SE2426H - 23.8-inch FHD', 'Dell').includes('dell se2426h'));
check('JBL Go 4', names('JBL Go 4 - Ultra-Portable Speaker', 'JBL').includes('jbl go 4'));
check('a no-name laptop still has no searchable name', names('HP 2027 Everyday Laptop, Intel CPU, 128GB Storage', 'HP').length === 0 && names('15.6 Inch Laptop Computer, N4020, 4GB DDR4 RAM', 'NoBrand').length === 0);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
