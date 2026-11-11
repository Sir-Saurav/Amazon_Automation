import { 
  extractShortProductName, 
  parseSpecsFromTitle, 
  deriveUniquePoints, 
  deriveDrawbacks, 
  deriveIdealBuyer, 
  deriveNotFor,
  cleanScript,
  getScriptSectionsForProduct,
  cleanScrapedDataForSpeech,
  type SellingBrief
} from '../src/utils/aiUtils';
import { getCategoryBlueprint } from '../src/utils/productCategory';

import {
  getYouTubeSafeAffiliateLink,
  buildYouTubeDescriptionLinkBlock,
  insertChaptersAfterBuyLinks,
  normalizeHttpsUrl
} from '../src/utils/deepLinkUtils';

console.log('================================================================');
console.log('TEST SUITE 1: CLICKABLE & ACCURATE DIRECT BUY LINKS');
console.log('================================================================');

const testLinks = [
  {
    name: 'Standard Amazon Short Link (amzn.to)',
    input: 'https://amzn.to/3XYZabc',
    expectedSafe: 'https://amzn.to/3XYZabc'
  },
  {
    name: 'Amazon Short Link with trailing bracket/punctuation',
    input: '(https://amzn.to/3XYZabc).',
    expectedSafe: 'https://amzn.to/3XYZabc'
  },
  {
    name: 'Amazon EU Short Link (amzn.eu)',
    input: 'https://amzn.eu/d/5abcDEF',
    expectedSafe: 'https://amzn.eu/d/5abcDEF'
  },
  {
    name: 'Amazon US Short Link (a.co)',
    input: 'https://a.co/d/9xyz123',
    expectedSafe: 'https://a.co/d/9xyz123'
  },
  {
    name: 'Full Amazon Affiliate Link with all tracking parameters (MUST NOT BE TRUNCATED)',
    input: 'https://www.amazon.com/dp/B0CX234567?tag=myaffid-20&linkCode=ll1&linkId=abcdef0123456789&camp=1789&creative=9325',
    expectedSafe: 'https://www.amazon.com/dp/B0CX234567?tag=myaffid-20&linkCode=ll1&linkId=abcdef0123456789&camp=1789&creative=9325'
  },
  {
    name: 'Custom Genius Link (geni.us)',
    input: 'https://geni.us/bestgadget2026',
    expectedSafe: 'https://geni.us/bestgadget2026'
  }
];

let linkErrors = 0;
for (const tc of testLinks) {
  const result = getYouTubeSafeAffiliateLink(tc.input);
  const passed = result === tc.expectedSafe;
  console.log(`[Link Test] ${tc.name}: ${passed ? 'PASSED' : 'FAILED'}`);
  if (!passed) {
    console.error(`  Expected: ${tc.expectedSafe}`);
    console.error(`  Received: ${result}`);
    linkErrors++;
  }
}

// Test Description Link Block Formatting
const testBlockUrl = 'https://amzn.to/3XYZabc';
const block = buildYouTubeDescriptionLinkBlock(testBlockUrl);
console.log('\nGenerated Description Link Block:\n' + block);
if (/🛒 Direct Buy Link \(Amazon\):\nhttps:\/\/amzn\.to\/3XYZabc/i.test(block)) {
  console.log('[Link Block Formatting] PASSED: URL is isolated on its own line for 100% YouTube clickability.');
} else {
  console.error('[Link Block Formatting] FAILED: URL is not properly isolated.');
  linkErrors++;
}

// Test Chapter Insertion After Buy Link
const rawDescWithLink = `${block}\n\nThis is the opening summary paragraph describing the product.\n\n#ad #affiliatelink`;
const chapters = `00:00 - Introduction\n01:15 - Core Features\n03:20 - Real Drawbacks\n05:10 - Final Verdict`;
const descWithChapters = insertChaptersAfterBuyLinks(rawDescWithLink, chapters);
console.log('\nDescription with Chapters Inserted:\n' + descWithChapters);

const linkPos = descWithChapters.indexOf('https://amzn.to/3XYZabc');
const chapterPos = descWithChapters.indexOf('📌 Chapters:');
const bodyPos = descWithChapters.indexOf('This is the opening summary');

if (linkPos !== -1 && chapterPos > linkPos && bodyPos > chapterPos) {
  console.log('[Chapter Placement] PASSED: Direct Buy Link remains cleanly at the top, followed by Chapters, followed by Body text.');
} else {
  console.error('[Chapter Placement] FAILED: Chapter or Buy Link ordering is wrong!');
  linkErrors++;
}

console.log('\n================================================================');
console.log('TEST SUITE 2: DYNAMIC TECH CATEGORY SPEC EXTRACTION & BLUEPRINTS');
console.log('================================================================');

const testProducts = [
  {
    categoryName: 'Smart Home / Sensor Light',
    title: 'Govee Motion Sensor Closet Light, 120 LED Under Cabinet Lighting, 2500mAh Rechargeable Battery, 3 Color Temperatures, Wireless Magnetic Stick-on Night Light',
    expectedCategory: 'smart_home',
    forbiddenLaptopWords: ['ram', 'processor', 'ssd', 'nvme', 'thunderbolt']
  },
  {
    categoryName: 'Smartwatch / Wearable',
    title: 'Amazfit Balance Smart Watch with 1.5-inch AMOLED Display, Dual-Band GPS, 14-Day Battery Life, Sleep & Heart Rate Health Tracker, 5 ATM Water Resistant',
    expectedCategory: 'wearable',
    forbiddenLaptopWords: ['ram', 'keyboard', 'webcam', 'thunderbolt']
  },
  {
    categoryName: 'Smart TV / Display',
    title: 'Samsung 55-Inch Class QLED 4K Smart TV, 120Hz Refresh Rate, Quantum HDR, Object Tracking Sound, Alexa Built-in',
    expectedCategory: 'tv_display',
    forbiddenLaptopWords: ['ram', 'keyboard', 'trackpad']
  },
  {
    categoryName: 'Audio / Headphones',
    title: 'Sony WH-1000XM4 Wireless Premium Noise Canceling Overhead Headphones with Mic, 30 Hours Battery, Touch Sensor Controls, Multipoint Bluetooth',
    expectedCategory: 'audio',
    forbiddenLaptopWords: ['ram', 'processor', 'keyboard', 'display size']
  },
  {
    categoryName: 'Power Bank / Charger',
    title: 'Anker 737 Power Bank (PowerCore 24K), 140W GaN Fast Charger, 24000mAh 3-Port Portable Charger with Smart Digital Display, USB-C PD 3.1',
    expectedCategory: 'power',
    forbiddenLaptopWords: ['ram', 'keyboard', 'webcam']
  },
  {
    categoryName: 'Computing / Laptop',
    title: 'HP 15.6 inch FHD Laptop, Intel Core i5-1235U, 16GB RAM, 512GB SSD, Windows 11 Home, Wi-Fi 6',
    expectedCategory: 'computing',
    forbiddenLaptopWords: []
  }
];

let categoryErrors = 0;

for (const prod of testProducts) {
  console.log(`\n------------------------------------------------------------`);
  console.log(`TESTING CATEGORY: ${prod.categoryName}`);
  console.log(`Title: ${prod.title}`);
  
  const specs = parseSpecsFromTitle(prod.title);
  console.log(`Parsed Specs:`, specs);

  const bp = getCategoryBlueprint(prod.title, specs.join(' '));
  console.log(`Detected Blueprint ID: ${bp.id} (Label: ${bp.label})`);

  if (bp.id !== prod.expectedCategory) {
    console.error(`FAILED: Expected blueprint ${prod.expectedCategory}, got ${bp.id}`);
    categoryErrors++;
  } else {
    console.log(`Blueprint matching: PASSED`);
  }

  const uniquePoints = deriveUniquePoints(prod.title, specs);
  const drawbacks = deriveDrawbacks(prod.title, specs);
  const idealBuyer = deriveIdealBuyer(prod.title, specs);
  const notFor = deriveNotFor(prod.title, specs);

  console.log(`Selling Points:`, uniquePoints);
  console.log(`Drawbacks:`, drawbacks);
  console.log(`Ideal Buyer:`, idealBuyer);
  console.log(`Not For:`, notFor);

  // Check forbidden laptop terms in non-laptop categories
  for (const forbidden of prod.forbiddenLaptopWords) {
    const combined = (uniquePoints.join(' ') + ' ' + drawbacks.join(' ')).toLowerCase();
    if (combined.includes(forbidden)) {
      console.error(`FAILED: Non-laptop product "${prod.categoryName}" contains forbidden laptop term: "${forbidden}"`);
      categoryErrors++;
    }
  }

  // Check section generation
  const mockBrief: SellingBrief = {
    spoken_name: prod.title.split(',')[0],
    product_name_spoken: prod.title.split(',')[0],
    category: bp.label,
    core_buyer: idealBuyer,
    buyer_pain_points: [],
    buyer_desires: [],
    feature_bank: specs.map(s => ({
      feature: s.split(':')[0],
      number: s.split(':')[1] || s,
      plain_meaning: 'Daily function',
      scenario: 'Home and daily routine'
    })),
    top_3_hero_features: specs.slice(0, 3),
    review_praise_themes: [],
    review_complaint_themes: [],
    objections: [],
    objection_answers: [],
    not_for: notFor,
    social_proof: { rating: '4.5', count: '1000' },
    missing_fields: []
  };

  const sections = getScriptSectionsForProduct(mockBrief);
  const sectionNames = sections.map(s => s.name);
  console.log(`Dynamic Script Section Names:`, sectionNames);

  if (prod.expectedCategory === 'smart_home') {
    if (sectionNames.includes('Core Performance') || sectionNames.includes('Memory & Storage Reality')) {
      console.error(`FAILED: Smart Home product still has computing section names!`);
      categoryErrors++;
    } else {
      console.log(`Section structure test: PASSED (Has ${bp.hero1.name}, ${bp.hero2.name}, ${bp.hero3.name})`);
    }
  }
}

console.log('\n================================================================');
console.log('SUMMARY RESULTS');
console.log('================================================================');
console.log(`Affiliate Link & Formatting Errors: ${linkErrors}`);
console.log(`Category Blueprint & Dynamic Extraction Errors: ${categoryErrors}`);

if (linkErrors === 0 && categoryErrors === 0) {
  console.log('\nALL TESTS PASSED PERFECTLY!');
  process.exit(0);
} else {
  console.error('\nSOME TESTS FAILED!');
  process.exit(1);
}
