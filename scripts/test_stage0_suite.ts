import fs from 'fs';
import path from 'path';
import {
  runStage0CleanAndTag,
  cleanRawScrapeText,
  tagFactsWithTiers,
  detectFactConflicts,
  buildSpokenName,
  identityLockAndContamination,
  gradeScrapedData,
  type ScrapedProductData
} from '../src/utils/dynamicScriptEngine';

function runStage0Tests() {
  console.log('================================================================');
  console.log('🧪 RUNNING STAGE 0 REGRESSION TEST SUITE (Clean, Tag, Conflict, Lock, Grade)');
  console.log('================================================================\n');

  let passedAll = true;

  // ── TEST 1: Cleaning Scrape (Warranties, Carousels, First-Person Claims, UI Artifacts)
  console.log('[Test 1] Scrape Cleaning:');
  const dirtySnippet = `
    No Additional Cost: You pay nothing for repairs – parts, labor, and shipping included.
    [Search alt+/](javascript:void(0))
    Customers also bought: Edifier R1700BT Bookshelf Speakers
    POWERFUL AUDIO IN ENHANCED SIZE – Featuring advanced acoustic hardware.
    I tested this speaker for two weeks in my living room and noticed clean bass.
    Sponsored: Bose SoundLink Max Portable Speaker.
    Add to cart shift+alt+K
  `;
  const cleanedSnippet = cleanRawScrapeText(dirtySnippet);
  const hasWarranty = /asurion|repairs|shipping included/i.test(cleanedSnippet);
  const hasCarousel = /customers also bought|sponsored/i.test(cleanedSnippet);
  const hasFirstPerson = /I tested/i.test(cleanedSnippet);
  const hasUI = /search alt\+|add to cart/i.test(cleanedSnippet);
  const hasRealFeature = cleanedSnippet.includes('Featuring advanced acoustic hardware');

  if (!hasWarranty && !hasCarousel && !hasFirstPerson && !hasUI && hasRealFeature) {
    console.log('  ✅ PASSED: Warranty, carousels, first-person tests, and UI shortcuts cleanly removed.\n');
  } else {
    console.error('  ❌ FAILED: Dirty content remained:', cleanedSnippet);
    passedAll = false;
  }

  // ── TEST 2: Source Tier Tagging & Single-Source Flags
  console.log('[Test 2] Source Tier Tagging & Single-Source Flags:');
  const testData: ScrapedProductData = {
    title: 'Denon Home 350 Wireless Large Smart Speaker',
    specs: {
      'Dimensions': '15 x 8.9 x 7.1 inches',
      'Weight': '13.9 lbs'
    },
    bullets: [
      'POWERFUL AUDIO - Featuring advanced acoustic hardware',      // T2 (Bullet 1)
      'DUAL TWEETERS - Two 0.75" tweeters and two 6.5" woofers',    // T2 (Bullet 2)
      'HEOS BUILT-IN - Multi-room streaming',                       // T2 (Bullet 3)
      'VOICE SUPPORT - Alexa and Siri compatible',                  // T2 (Bullet 4)
      'HI-RES AUDIO - 24-bit 192kHz playback',                      // T2 (Bullet 5)
      'SELLER BONUS - Includes high grade auxiliary audio cord',    // T3 (Bullet 6)
      'EXTRA DETAILS - Ships in frustration free packaging'         // T3 (Bullet 7)
    ],
    aplusText: ['Acoustic engineering tuned in Japan by sound masters.'], // T3
    customersSay: 'Buyers praise the rich deep bass without distortion.', // T4
    visibleReviews: ['Setup on my 5GHz Wi-Fi took under five minutes.'],  // T4
    thirdPartyReviews: ['Whathifi gave this unit 5 stars for sound separation.'] // T5
  };

  const stage0Test2 = runStage0CleanAndTag(testData);
  const tagged = stage0Test2.taggedFacts;
  const t1Count = tagged.filter(f => f.sourceTier === 'T1').length;
  const t2Count = tagged.filter(f => f.sourceTier === 'T2').length;
  const t3Count = tagged.filter(f => f.sourceTier === 'T3').length;
  const t4Count = tagged.filter(f => f.sourceTier === 'T4').length;
  const t5Count = tagged.filter(f => f.sourceTier === 'T5').length;

  console.log(`  Tagged Tiers: T1=${t1Count}, T2=${t2Count}, T3=${t3Count}, T4=${t4Count}, T5=${t5Count}`);
  const hasSingleSourceFlags = tagged.every(f => typeof f.isSingleSource === 'boolean');
  console.log(`  Single source flags assigned to all facts: ${hasSingleSourceFlags}`);
  console.log(`  Multi-source verified count: ${stage0Test2.multiSourceCount}, Single-source count: ${stage0Test2.singleSourceCount}`);

  // T1 now includes the tagged title fact (added so title claims participate in
  // conflict detection) plus the 2 spec-table rows.
  if (t1Count === 3 && t2Count === 5 && t3Count >= 3 && t4Count === 2 && t5Count === 1 && hasSingleSourceFlags) {
    console.log('  ✅ PASSED: All 5 tiers correctly classified and single_source flags assigned.\n');
  } else {
    console.error('  ❌ FAILED in tier counts or single_source flags.');
    passedAll = false;
  }

  // ── TEST 3: Component-Level Conflicts on Denon Home 350 Fixture
  console.log('[Test 3] Component-Level Conflict Detector on fixtures/denon_home_350_raw.json:');
  const fixturePath = path.resolve(process.cwd(), 'fixtures/denon_home_350_raw.json');
  if (!fs.existsSync(fixturePath)) {
    console.error(`  ❌ FAILED: Fixture not found at ${fixturePath}`);
    passedAll = false;
    return;
  }

  const fixtureRaw = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const denonStage0 = runStage0CleanAndTag(fixtureRaw);

  console.log(`  Reported Conflicts count: ${denonStage0.conflicts.length}`);
  denonStage0.conflicts.forEach(c => {
    console.log(`    ⚠️ Conflict [${c.field}]: Tier ${c.tierA} (${c.valueA}) vs Tier ${c.tierB} (${c.valueB})`);
    console.log(`       Resolution directive: "${c.resolution}"`);
  });

  const conflictFields = denonStage0.conflicts.map(c => c.field);
  const hasTweeterConflict = conflictFields.includes('tweeter_size');
  const hasWooferConflict = conflictFields.includes('woofer_size');
  const hasPartnerConflict = conflictFields.includes('partner_models');
  const hasVoiceConflict = conflictFields.includes('voice_assistants');
  const hasWeightConflict = conflictFields.includes('weight');

  console.log(`  - Tweeter size conflict detected: ${hasTweeterConflict}`);
  console.log(`  - Woofer size conflict detected:  ${hasWooferConflict}`);
  console.log(`  - Partner models conflict:        ${hasPartnerConflict}`);
  console.log(`  - Voice assistants conflict:      ${hasVoiceConflict}`);
  console.log(`  - Weight conflict detected:        ${hasWeightConflict}`);

  // Assert that NONE of those values remain in the active fact list
  const activeTexts = denonStage0.taggedFacts.map(f => `${f.field} ${f.value} ${f.rawText}`.toLowerCase());
  const contains075Tweeter = activeTexts.some(t => t.includes('0.75'));
  const contains1InchTweeter = activeTexts.some(t => t.includes('1-inch') && t.includes('tweeter'));
  const contains65Woofer = activeTexts.some(t => t.includes('6.5') && t.includes('woofer'));
  const contains6InchWoofer = activeTexts.some(t => t.includes('6-inch') && t.includes('woofer'));
  const containsSoundbar550 = activeTexts.some(t => t.includes('soundbar 550'));
  const containsDHTS716H = activeTexts.some(t => t.includes('dht-s716h'));
  const containsGoogleAssistant = activeTexts.some(t => t.includes('google assistant'));
  const containsAlexa = activeTexts.some(t => t.includes('alexa'));
  const contains15lb = activeTexts.some(t => t.includes('15 lb') || t.includes('15 lbs'));
  const contains139lb = activeTexts.some(t => t.includes('13.9'));

  const anyConflictedValueRemains = (
    contains075Tweeter || contains1InchTweeter ||
    contains65Woofer || contains6InchWoofer ||
    containsSoundbar550 || containsDHTS716H ||
    containsGoogleAssistant || containsAlexa ||
    contains15lb || contains139lb
  );

  console.log(`  Conflicted values remaining in active facts: ${anyConflictedValueRemains ? 'YES (ERROR)' : 'NONE (CORRECT)'}`);

  if (
    hasTweeterConflict &&
    hasWooferConflict &&
    hasPartnerConflict &&
    hasVoiceConflict &&
    !anyConflictedValueRemains
  ) {
    console.log('  ✅ PASSED: All 4 requested component conflicts detected and ALL conflicting values stripped from active facts!\n');
  } else {
    console.error('  ❌ FAILED: Missing conflict or conflicting values leaked into active facts.');
    passedAll = false;
  }

  // ── TEST 4: Data Grading (Excludes Conflicted & Single-Source Facts)
  console.log('[Test 4] Data Grading (Reporting Multi-Source vs Total Active):');
  console.log(`  Denon Fixture: Multi-Source=${denonStage0.multiSourceCount}, Single-Source=${denonStage0.singleSourceCount}, Conflicted=${denonStage0.conflictedCount}`);
  console.log(`  Grade: ${denonStage0.dataGrade} (Passed: ${denonStage0.passed})`);
  console.log(`  Flags: ${JSON.stringify(denonStage0.flags)}`);

  const mockGradeA = gradeScrapedData(22, 28);
  const mockGradeB = gradeScrapedData(12, 16);
  const mockGradeC = gradeScrapedData(7, 12);

  if (mockGradeA.grade === 'A' && mockGradeB.grade === 'B' && mockGradeC.grade === 'C' && !mockGradeC.passed) {
    console.log('  ✅ PASSED: Grade excludes single-source/conflicted facts and reports both counts.\n');
  } else {
    console.error('  ❌ FAILED: Unexpected grading output.');
    passedAll = false;
  }

  // ── TEST 5: Category Forbidden Terms Config & Discarding
  console.log('[Test 5] Category Forbidden Terms Config Integration:');
  const smartSpeakerWithContamination: ScrapedProductData = {
    title: 'Denon Home 350 Wireless Large Smart Speaker',
    breadcrumb: 'Electronics > Audio > Smart Speakers',
    bullets: [
      'Turntable phono input allows direct connection to vinyl records.', // forbidden: turntable
      'Near-field acoustic imaging for desktop studio monitors.',          // forbidden: near-field, studio monitor, desktop
      'Advanced bass reflex port with tabletop mount included.',           // forbidden: bass reflex, tabletop mount
      'High efficiency Class D amplifiers deliver distortion-free output.' // valid
    ]
  };

  const idCheckResult = identityLockAndContamination(smartSpeakerWithContamination, 'audio', ['350']);
  console.log(`  Discarded contamination sentences: ${idCheckResult.discardedContamination.length}`);
  idCheckResult.discardedContamination.forEach(d => console.log(`    - ${d}`));

  const hasTurntable = idCheckResult.discardedContamination.some(d => d.includes('turntable'));
  const hasNearField = idCheckResult.discardedContamination.some(d => d.includes('near-field') || d.includes('studio monitor') || d.includes('desktop'));
  const hasBassReflex = idCheckResult.discardedContamination.some(d => d.includes('bass reflex') || d.includes('tabletop mount'));

  if (hasTurntable && hasNearField && hasBassReflex) {
    console.log('  ✅ PASSED: All newly added forbidden terms (turntable, near-field, studio monitor, bass reflex, tabletop mount, desktop) discarded!\n');
  } else {
    console.error('  ❌ FAILED: Some forbidden terms were not discarded.');
    passedAll = false;
  }

  // ── TEST 6: Spoken Name Extraction Across Diverse Structures (7 Cases)
  console.log('[Test 6] Spoken Name Extraction (7 Diverse Product Structures):');
  const spokenNameCases = [
    {
      title: 'Denon Home 350 Wireless Large Smart Speaker, Powerful Stereo Sound, White',
      expected: 'the Denon Home 350',
      type: 'Brand + Lineup + Number with trailing adjectives'
    },
    {
      title: 'Edifier R1280T Powered Bookshelf Speakers - Studio Monitors - 2.0 Acoustic Active Speaker',
      expected: 'the Edifier R1280T',
      type: 'Brand + Alphanumeric Code with trailing modifiers'
    },
    {
      title: 'Sony WH-1000XM5 Wireless Industry Leading Noise Canceling Headphones - Black',
      expected: 'the Sony WH-1000XM5',
      type: 'Hyphenated alphanumeric flagship headphones'
    },
    {
      title: 'Dell Inspiron 15 3520 15.6" FHD Touchscreen Laptop Intel Core i5 16GB RAM 512GB SSD',
      expected: 'the Dell Inspiron 15',
      type: 'Brand + Lineup with screen size and hardware specs'
    },
    {
      title: 'Ninja AF101 Air Fryer that Crisps, Roasts, Reheats, 4 Quart Capacity, Grey',
      expected: 'the Ninja AF101',
      type: 'Kitchen appliance with feature verbs'
    },
    {
      title: 'Govee H6159 RGB LED Strip Lights 32.8ft with Remote Control for Bedroom',
      expected: 'the Govee H6159',
      type: 'Smart home LED with alphanumeric code and lengths'
    },
    {
      title: 'ASUS ROG Zephyrus G14 Gaming Laptop 14-inch QHD 120Hz Display',
      expected: 'the ASUS ROG Zephyrus G14',
      type: 'Gaming flagship multi-word lineup'
    },
    {
      title: 'Anker Soundcore 2 Portable Bluetooth Speaker with 12W Stereo Sound',
      expected: 'the Soundcore 2',
      type: 'Dual-brand audio lineup (Anker Soundcore)'
    },
    {
      title: 'JBL Bar 500 5.1-Channel Soundbar with Multibeam and Dolby Atmos',
      expected: 'the JBL Bar 500',
      type: 'Soundbar multi-channel lineup'
    },
    {
      title: 'Roku Streaming Stick 4K Portable HD/4K/HDR/Dolby Vision',
      expected: 'the Roku Streaming Stick 4K',
      type: 'Streaming media player with resolution suffix'
    }
  ];

  let spokenCasesPassed = 0;
  for (const c of spokenNameCases) {
    const actual = buildSpokenName(c.title);
    const passed = actual === c.expected;
    console.log(`  [${c.type}]`);
    console.log(`    Title:    "${c.title.substring(0, 60)}..."`);
    console.log(`    Expected: "${c.expected}" | Actual: "${actual}" -> ${passed ? '✅ PASSED' : '❌ FAILED'}`);
    if (passed) spokenCasesPassed++;
    else passedAll = false;
  }

  if (spokenCasesPassed === spokenNameCases.length) {
    console.log(`  ✅ PASSED: All ${spokenNameCases.length} diverse spoken name test structures passed!\n`);
  } else {
    console.error(`  ❌ FAILED: ${spokenNameCases.length - spokenCasesPassed} spoken name cases failed.`);
    passedAll = false;
  }

  // ── FINAL VERDICT
  console.log('================================================================');
  if (passedAll) {
    console.log('🎉 ALL STAGE 0 REFINED REGRESSION TESTS PASSED! Ready for Stage 5/6.');
  } else {
    console.error('💥 SOME TESTS FAILED. Review errors above.');
    process.exit(1);
  }
  console.log('================================================================');
}

runStage0Tests();
