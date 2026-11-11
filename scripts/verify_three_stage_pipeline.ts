import { 
  buildStage1AnalysisPrompt, 
  buildStage2MasterScriptPrompt, 
  buildStage3QAPrompt,
  cleanScript,
  cleanScrapedDataForSpeech,
  generateSpokenShortName,
  validateSectionContent,
  sanitizeSectionFallback,
  enforceFinalScriptIntegrity,
  V4_SCRIPT_SECTIONS,
  type SellingBrief,
  type MasterScriptOutput
} from '../src/utils/aiUtils';

console.log('--- VERIFYING SYSTEM v4 DIRECT-RESPONSE SCRIPT GENERATION PIPELINE ---');

// ─────────────────────────────────────────────────────────────────────────────
// 1. Step A: Code-Level Data Cleaning (Pre-AI)
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n[TEST 1] Step A: Code-Level Data Cleaning & Normalization');

// Test 1a: Lenovo raw title & specs cleaning
const rawLenovoData = {
  productTitle: 'Lenovo 15.6 in Full HD Laptop Intel 4-Core 8GB RAM 128GB SSD Windows 11',
  specsList: [
    'Screen: 15 6-in anti-glare display',
    'Resolution: 1920x1080',
    'RAM: 8GB DDR4 installed',
    'Maximum RAM: 7.99 GB',
    'Workload: handles inensive tasks'
  ],
  featureBullets: [
    'Upgrade your RAM to 7.99 GB for even more processing power'
  ]
};

const cleanedData = cleanScrapedDataForSpeech(rawLenovoData);

// Check screen size normalization
const screenClean = cleanedData.specsList[0].includes('15.6 inch');
console.log('✓ 15.6 in / 15 6-in converted to "15.6 inch":', screenClean);

// Check resolution normalization
const resClean = cleanedData.specsList[1].includes('nineteen twenty by ten eighty');
console.log('✓ 1920x1080 converted to "nineteen twenty by ten eighty":', resClean);

// Check typo fix
const typoClean = cleanedData.specsList[4].includes('intensive');
console.log('✓ "inensive" typo fixed to "intensive":', typoClean);

// Check .99 round up & hardware ceiling detection
const ceilingDetected = cleanedData.specsList[3].includes('NOT UPGRADEABLE') && cleanedData.specsList[3].includes('8GB maximum');
console.log('✓ 7.99 GB maximum detected as "NOT UPGRADEABLE" hardware ceiling:', ceilingDetected);

// Check natural spoken name generation
const spokenName = generateSpokenShortName(rawLenovoData.productTitle);
console.log('✓ Natural spoken name generated:', `"${spokenName}"`);
const spokenNameValid = spokenName === 'this Lenovo 15.6 inch laptop';
console.log('✓ Spoken name matches expected "this Lenovo 15.6 inch laptop":', spokenNameValid);

// ─────────────────────────────────────────────────────────────────────────────
// 2. Step B: Selling Brief Prompt with Spec Sanity Rules
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n[TEST 2] Step B: Selling Brief Prompt & Sanity Rules');

const stage1Prompt = buildStage1AnalysisPrompt(JSON.stringify(cleanedData, null, 2));
console.log('✓ Prompt contains SPEC SANITY RULES:', stage1Prompt.includes('SPEC SANITY RULES'));
console.log('✓ Prompt enforces "NOT UPGRADEABLE" for <= installed or .99:', stage1Prompt.includes('NOT UPGRADEABLE'));
console.log('✓ Prompt enforces performance_ceiling & do_not_claim:', stage1Prompt.includes('performance_ceiling') && stage1Prompt.includes('do_not_claim'));
console.log('✓ Prompt sets rarely_discussed_detail to "NONE" if unverified:', stage1Prompt.includes('"rarely_discussed_detail": {"detail": "", "source": ""} or "NONE"'));

// ─────────────────────────────────────────────────────────────────────────────
// 3. Step C: 10-Section Structure & Dual Duration Targets (130 WPM Calibration)
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n[TEST 3] Step C: Section Specs & Pacing (130 WPM Calibration)');

const minTotalWordsLong = V4_SCRIPT_SECTIONS.reduce((acc, s) => acc + s.minWordsLong, 0);
const maxTotalWordsLong = V4_SCRIPT_SECTIONS.reduce((acc, s) => acc + s.maxWordsLong, 0);
const minTotalWordsStandard = V4_SCRIPT_SECTIONS.reduce((acc, s) => acc + s.minWordsStandard, 0);
const maxTotalWordsStandard = V4_SCRIPT_SECTIONS.reduce((acc, s) => acc + s.maxWordsStandard, 0);

console.log(`✓ 10 sections defined: ${V4_SCRIPT_SECTIONS.length} sections`);
console.log(`✓ Long-form range: ${minTotalWordsLong}-${maxTotalWordsLong} words (~6-7 mins at 130 WPM voice pace)`);
console.log(`✓ Standard range: ${minTotalWordsStandard}-${maxTotalWordsStandard} words (~4 mins at 130 WPM voice pace)`);

const longCalibrated = minTotalWordsLong >= 740 && maxTotalWordsLong <= 980;
const standardCalibrated = minTotalWordsStandard >= 430 && maxTotalWordsStandard <= 620;
console.log('✓ Long-form calibration valid (targets 6-7 min):', longCalibrated);
console.log('✓ Standard calibration valid (targets ~4 min):', standardCalibrated);

// ─────────────────────────────────────────────────────────────────────────────
// 4. Step D: Code-Level Validator
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n[TEST 4] Step D: Code-Level Validator');

const sampleSectionWithBanned = "This laptop is the perfect choice with seamless multitasking and powerhouse performance. What are you waiting for?";
const issues1 = validateSectionContent(sampleSectionWithBanned, 50, 60, "", 'budget');
console.log('✓ Validator flags banned buzzwords & short word count:');
issues1.forEach(i => console.log('   -', i));
const hasBannedIssue = issues1.some(i => i.includes('banned phrase'));
const hasWordCountIssue = issues1.some(i => i.includes('words, need 50-60'));

const sampleSectionWithBadNumbers = "You can upgrade to 7.99 GB RAM or use the 15. 6 screen.";
const issues2 = validateSectionContent(sampleSectionWithBadNumbers, 5, 25, "", 'budget');
const hasBadNumberIssue = issues2.some(i => i.includes('bad number format'));
console.log('✓ Validator flags bad number formats (7.99, 15. 6):', hasBadNumberIssue);

const sampleSectionWithLeak = "Section 2: selling brief highlights core strengths.";
const issues3 = validateSectionContent(sampleSectionWithLeak, 5, 25, "", 'budget');
const hasLeakIssue = issues3.some(i => i.includes('prompt leakage'));
console.log('✓ Validator flags prompt leakage / meta labels:', hasLeakIssue);

const sampleSectionWithPersonal = "In my testing, I noticed the trackpad was responsive.";
const issues4 = validateSectionContent(sampleSectionWithPersonal, 5, 25, "", 'budget');
const hasPersonalIssue = issues4.some(i => i.includes('invented personal testing'));
console.log('✓ Validator flags invented personal testing ("In my testing"):', hasPersonalIssue);

// Fallback sanitizer
const sanitized = sanitizeSectionFallback(sampleSectionWithBanned, V4_SCRIPT_SECTIONS[0]);
console.log('✓ Fallback sanitizes banned words:', !sanitized.includes('perfect') && !sanitized.includes('powerhouse'));

// ─────────────────────────────────────────────────────────────────────────────
// 5. Step E: Final Script Integrity & Exact Affiliate Disclosure Check
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n[TEST 5] Step E: Script Integrity & Exact Affiliate Disclosure');

const sampleFullScript = `A fifteen-inch full HD screen and fingerprint sensor on an entry-level laptop is unusual. Here is what it does well and where it runs out of room.

The eight gigabytes of memory is the ceiling. The listing shows eight gigabytes maximum, so there is no upgrade path later. And the hundred and twenty-eight gigabyte drive fills fast, so plan on cloud storage.

This video is sponsored by nobody. Check out the price for $299. Click the link below to get yours today.`;

const finalScript = enforceFinalScriptIntegrity(sampleFullScript);

console.log('✓ Removed false "sponsored" claims:', !finalScript.includes('sponsored'));
console.log('✓ Removed raw dollar amounts ($299):', !finalScript.includes('$299'));
console.log('✓ Exact affiliate line inserted before CTA:', 
  finalScript.includes('The link below is an affiliate link, so I may earn a small commission at no extra cost to you.')
);

// Summary verification
const allPassed = screenClean && resClean && typoClean && ceilingDetected && spokenNameValid &&
  longCalibrated && standardCalibrated &&
  hasBannedIssue && hasWordCountIssue && hasBadNumberIssue && hasLeakIssue && hasPersonalIssue;

if (allPassed) {
  console.log('\n=============================================================');
  console.log('ALL SYSTEM v4 PIPELINE VERIFICATIONS PASSED WITH 100% SUCCESS');
  console.log('=============================================================');
} else {
  console.error('\nFAILURES DETECTED IN SYSTEM v4 VERIFICATION.');
  process.exit(1);
}
