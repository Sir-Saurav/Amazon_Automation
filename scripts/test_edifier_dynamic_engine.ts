import { runStage0PreAI, groundingValidation, validateSection } from '../src/utils/dynamicScriptEngine';
import { detectProductCategory } from '../src/utils/productCategory';
import { prepSpeech } from '../src/utils/speechPrep';
import { extractShortProductName, generateSpokenShortName } from '../src/utils/aiUtils';

function runEdifierTests() {
  console.log('================================================================');
  console.log('🧪 RUNNING DYNAMIC SCRIPT ENGINE TESTS (Edifier R1280T Case)');
  console.log('================================================================\n');

  let passedAll = true;

  // ── TEST 1: Category Detection ───────────────────────────────────────────
  const edifierTitle = "Edifier R1280T Powered Bookshelf Speakers - Near Field Studio Monitors - 2.0 Acoustic Active Speaker - 42 Watt RMS - Wood Enclosure";
  const category = detectProductCategory(edifierTitle);
  console.log(`[Test 1] Category Detection for "${edifierTitle.substring(0, 50)}...":`);
  console.log(`         Detected: "${category}" (Expected: "audio")`);
  if (category === 'audio') {
    console.log('         ✅ PASSED: Accurately detected as "audio", NOT "tv_display"!\n');
  } else {
    console.error(`         ❌ FAILED: Expected audio, got ${category}\n`);
    passedAll = false;
  }

  // ── TEST 2: Spoken Name Extraction ───────────────────────────────────────
  const shortName = extractShortProductName(edifierTitle);
  const spokenName = generateSpokenShortName(edifierTitle);
  const stage0 = runStage0PreAI({
    title: edifierTitle,
    bullets: [
      "2 x AUX INPUT - Convenient connection to any device that has a 3.5mm headphone output or dual RCA output.",
      "STUDIO SOUND QUALITY - Naturally fine tuned sound reproduction from 4 inch bass and 13mm silk dome tweeter.",
      "REMOTE CONTROL - Adjust volume at your fingertips.",
      "CLASSIC WOOD FINISH - High quality MDF wood build finished with walnut wood effect."
    ],
    specs: {
      "Brand": "Edifier",
      "Model": "R1280T",
      "Speaker Type": "Bookshelf",
      "Connectivity Technology": "RCA, Auxiliary",
      "Wattage": "42 Watts"
    }
  });

  console.log('[Test 2] Spoken Name Extraction:');
  console.log(`         extractShortProductName: "${shortName}"`);
  console.log(`         generateSpokenShortName: "${spokenName}"`);
  console.log(`         stage0.spokenName:       "${stage0.spokenName}"`);
  if (!stage0.spokenName.toLowerCase().includes('powered') && stage0.spokenName.includes('R1280T')) {
    console.log('         ✅ PASSED: Spoken name cleanly extracted without trailing "powered"!\n');
  } else {
    console.error(`         ❌ FAILED: Mangled name detected: "${stage0.spokenName}"\n`);
    passedAll = false;
  }

  // ── TEST 3: Grounding Gate Rejection of Wrong-Product Hallucinations ─────
  console.log('[Test 3] Grounding Gates (Rejecting Screen/TV components on Speakers):');
  const contaminatedText = "The slim bezel on this unit ensures the screen presents a clear image. Even at extreme viewing angles, color saturation shifts are minimal, though integrated television speakers lack deep punch.";
  const groundingIssues = groundingValidation(contaminatedText, stage0.sourceText, ['bluetooth', 'wireless']);
  console.log('         Issues flagged by Grounding Gate on contaminated text:');
  groundingIssues.forEach(iss => console.log(`           ⚠️ ${iss}`));

  const caughtScreen = groundingIssues.some(i => i.includes('screen') || i.includes('display') || i.includes('bezel') || i.includes('viewing angle'));
  if (caughtScreen) {
    console.log('         ✅ PASSED: Code Grounding Gate successfully rejected screen/viewing angle hallucinations!\n');
  } else {
    console.error('         ❌ FAILED: Grounding Gate failed to catch screen hallucinations!\n');
    passedAll = false;
  }

  // ── TEST 4: Grounding Gate Approval of Authentic Speaker Data ────────────
  console.log('[Test 4] Grounding Gates on Authentic Speaker Script:');
  const authenticSpeakerText = "The Edifier R1280T pairs a four inch bass driver with a thirteen millimeter silk dome tweeter inside a rigid wooden enclosure. Dual RCA inputs let you connect both your desktop and turntable simultaneously, with side dials for treble and bass.";
  const authenticIssues = groundingValidation(authenticSpeakerText, stage0.sourceText, []);
  console.log(`         Authentic text issues count: ${authenticIssues.length}`);
  if (authenticIssues.length === 0) {
    console.log('         ✅ PASSED: Authentic evidence-backed speaker features pass cleanly!\n');
  } else {
    console.error(`         ❌ FAILED: Authentic features had false positive issues: ${authenticIssues.join(', ')}\n`);
    passedAll = false;
  }

  // ── TEST 5: TTS Speech Prep & Subbase Typo Fix ────────────────────────────
  console.log('[Test 5] Speech Prep & TTS Pronunciation Fixes:');
  const ttsInput = "The subbase response delivers 42W RMS cleanly through RCA inputs on the Edifier R1280T.";
  const ttsPrepped = prepSpeech(ttsInput);
  console.log(`         Input:   "${ttsInput}"`);
  console.log(`         Prepped: "${ttsPrepped}"`);
  if (ttsPrepped.toLowerCase().includes('sub bass') && !ttsPrepped.toLowerCase().includes('subbase')) {
    console.log('         ✅ PASSED: "subbase" typo and TTS pronunciation converted to "sub bass"!\n');
  } else {
    console.error('         ❌ FAILED: "subbase" was not converted to "sub bass"\n');
    passedAll = false;
  }

  console.log('================================================================');
  if (passedAll) {
    console.log('🎉 ALL 5 DYNAMIC ENGINE TESTS PASSED WITH 100% SUCCESS!');
  } else {
    console.error('❌ SOME TESTS FAILED. PLEASE REVIEW LOGS ABOVE.');
    process.exit(1);
  }
  console.log('================================================================');
}

runEdifierTests();
