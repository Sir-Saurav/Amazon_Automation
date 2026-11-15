/**
 * Unit checks for laptop discovery parsing and the audience-specificity gate (2026-11-15).
 * Titles are real Amazon listing titles returned by the Creators API during development.
 * Run: npx tsx scripts/test_audience_and_laptops.ts
 */

import { parseLaptopSpecs, isActualLaptop, matchesLaptopFilters, laptopSearchTerms, LAPTOP_SEEDS } from '../src/utils/laptopSpecs';
import { findVagueAudience, isGenericPersonaLabel, buildPersonaAnchors, dropVagueAudienceSentences } from '../src/utils/audienceSpecificity';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✅ PASS: ${name}`); }
  else { failed++; console.error(`  ❌ FAIL: ${name}${detail ? ` — ${detail}` : ''}`); }
}

console.log('🧪 Laptop parsing');
const strix = parseLaptopSpecs('ASUS ROG Strix G16 Gaming Laptop, 16" 165Hz, Intel Core i7-14650HX, RTX 5060, 16GB DDR5, 1TB PCIe Gen4 SSD, Windows 11');
check('Strix brand', strix.brand === 'asus', strix.brand);
check('Strix CPU', strix.cpuFamily === 'intel_core_i7' && /14650HX/.test(strix.cpuLabel || ''), strix.cpuLabel);
check('Strix RAM/storage', strix.ramGB === 16 && strix.storageGB === 1024, `${strix.ramGB} ${strix.storageGB}`);
check('Strix GPU', strix.gpuFamily === 'rtx_50' && strix.gpuLabel === 'RTX 5060', strix.gpuLabel);
check('Strix gaming type', strix.types.includes('gaming'));
const v15 = parseLaptopSpecs('Lenovo V15 Laptop, 15.6" FHD Display, AMD Ryzen 5 5500U Hexa-core Processor, 16GB RAM, 512GB SSD, faster than Intel i7, Windows 11');
check('earliest CPU mention wins (Ryzen, not the i7 comparison)', v15.cpuFamily === 'ryzen_5', v15.cpuLabel);
const mba = parseLaptopSpecs('Apple 2026 MacBook Air 13-inch Laptop with M5 chip: Built for AI, 13.6-inch Liquid Retina Display, 16GB Unified Memory, 512GB SSD Storage');
check('MacBook: apple / M5 / macOS', mba.brand === 'apple' && mba.cpuFamily === 'apple_m' && mba.cpuLabel === 'M5' && mba.os === 'macos', `${mba.cpuLabel} ${mba.os}`);
const chromebook = parseLaptopSpecs('HP Chromebook 14 Laptop, Intel Celeron N4120, 4 GB RAM, 64 GB eMMC, 14" HD Display, Chrome OS');
check('Chromebook type + budget', chromebook.types.includes('chromebook') && chromebook.types.includes('budget') && chromebook.os === 'chromeos');
check('Dual Band WiFi laptop kept', isActualLaptop('Lenovo IdeaPad 1 Laptop 15.6" Intel Celeron N4500 4GB RAM 128GB SSD Dual Band WiFi Backlit Keyboard'));
check('sleeve rejected', !isActualLaptop('Laptop Sleeve 15.6 inch for Dell HP Lenovo'));
check('charger rejected', !isActualLaptop('Charger for Dell Laptop 65W USB C'));
check('RAM stick rejected', !isActualLaptop('Crucial 16GB DDR4 3200 SODIMM Laptop Memory'));

console.log('\n🧪 Laptop filters');
check('brand+gaming+16GB match', matchesLaptopFilters(strix, { brands: ['asus'], types: ['gaming'], minRamGB: 16 }).ok);
check('32GB filter rejects 16GB', !matchesLaptopFilters(strix, { minRamGB: 32 }).ok);
check('RTX 50 filter', matchesLaptopFilters(strix, { gpu: 'rtx_50' }).ok && !matchesLaptopFilters(strix, { gpu: 'rtx_40' }).ok);
check('unknown spec fails and is reported as unknown', matchesLaptopFilters(parseLaptopSpecs('Dell Laptop'), { minRamGB: 8 }).unknown === true);
check('screen 15-16.9 includes 16"', matchesLaptopFilters(strix, { screen: '15to16' }).ok);
check('broad seed list ≥ 50 searches', LAPTOP_SEEDS.length >= 50, String(LAPTOP_SEEDS.length));
const dellGaming = laptopSearchTerms({ brands: ['dell'], types: ['gaming'] });
check('filtered search starts with brand × type', dellGaming[0] === 'dell gaming laptop', dellGaming.slice(0, 3).join(' | '));

console.log('\n🧪 Audience specificity');
const vague = [
  'This laptop is for students, workers, etc.',
  "It's great for students and professionals.",
  'Whether you are a gamer or a creator, it has something for you.',
  'It is perfect for everyone.',
  "If you're a student, this is for you.",
  "Skip it if you're a gamer.",
];
for (const s of vague) check(`flags: ${s}`, findVagueAudience(s).length > 0);
const specific = [
  "If you're a computer-science student compiling code and running a couple of virtual machines, the 16GB of RAM is exactly what you need.",
  'It also suits a commuter who needs 12 hours of battery on long flights.',
  'Students taking notes in lecture will like the 2.9 pound weight.',
  'The 16GB of RAM keeps 30 tabs open without slowing down.',
  "Buy it if you're a video editor cutting 4K timelines in Premiere.",
];
for (const s of specific) check(`allows: ${s.slice(0, 60)}`, findVagueAudience(s).length === 0, JSON.stringify(findVagueAudience(s)));
check('drop keeps the specific sentence', dropVagueAudienceSentences(`${vague[1]} ${specific[1]}`) === specific[1]);
check('generic persona labels', ['students', 'busy professionals', 'gamers and creators', 'everyone'].every(isGenericPersonaLabel));
check('specific persona labels', !isGenericPersonaLabel('weekend DIYer with a small garage') && !isGenericPersonaLabel('computer-science student running VMs'));
const anchors = buildPersonaAnchors('ASUS Vivobook 16 Laptop, Intel Core Ultra 7 155H, 16GB RAM, 1TB SSD, 16" WUXGA, Up to 12 hours battery, 3.9 lbs, Windows 11');
check('laptop anchors quote real specs', anchors.some(a => /16GB RAM/.test(a)) && anchors.some(a => /12 hours/.test(a)), anchors.join(' | '));
const earAnchors = buildPersonaAnchors('Soundcore P40i Noise Cancelling Wireless Earbuds, 60H Playtime, IPX5, 6 Mics for Clear Calls');
check('earbud anchors (ANC, 60h, IPX5, calls)', earAnchors.length >= 3 && earAnchors.some(a => /60 hours/.test(a)) && earAnchors.some(a => /IPX5/.test(a)), earAnchors.join(' | '));
check('anchors never use bare groups', [...anchors, ...earAnchors].every(a => findVagueAudience(`It is for ${a}.`).length === 0));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
