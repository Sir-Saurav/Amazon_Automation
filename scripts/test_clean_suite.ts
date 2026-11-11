import { cleanScript } from '../src/utils/aiUtils';

const testCases = [
  {
    name: "Full Prompt Echo from LLM",
    input: `You are a trusted, charismatic tech authority and expert product specialist who genuinely loves helping viewers make the smartest, most satisfying buying decisions.

CORE MISSION:
Deliver a compelling, highly engaging, and persuasive product breakdown that educates, excites, and convinces the viewer to buy.

CRITICAL PRODUCT NAME & PRONUNCIATION RULES (STRICT & MANDATORY):
- The Spoken Product Name is explicitly provided to you (e.g. "Soundcore P20i Earbuds").

PERSUASIVE SELLING & FEATURE BREAKDOWN MANDATE:
1. DETAILED FEATURE BREAKDOWN: Don't just list specs.
2. UNIQUE SELLING POINTS: Highlight unique advantages.

OUTPUT FORMAT:
Plain spoken script ONLY.

Write a high-converting, 50-60 second spoken voiceover script for YouTube Shorts.

TRUE PRODUCT NAME (Use this exact name): "Soundcore P20i Earbuds"
FULL PRODUCT DETAILS & FEATURES: "Soundcore by Anker P20i True Wireless Earbuds 10mm Drivers Bluetooth 5.3 30H Playtime"

OPENING HOOK INSTRUCTION: Open with an immediate reality check: "If you've been eyeing the Soundcore P20i..."

REQUIRED HIGH-CONVERTING 5-PART STRUCTURE:
1. Magnetic Hook (first 5-8 seconds): Hook the viewer immediately.
2. The Core Problem It Solves (10 seconds): Describe the everyday frustration.
3. Standout Features Deep-Dive (20-25 seconds): Highlight top capabilities.
4. Irresistible FOMO & Value (10 seconds): Why sticking with old gear holds them back.
5. Strong Call to Action (5-8 seconds): Direct them to link.

TARGET LENGTH: 125-150 words. Punchy, persuasive, and high-energy!

If you've been eyeing the Soundcore P20i Earbuds and wondering if budget buds can actually sound premium, you need to hear this. Most cheap earbuds sound tinny and die in four hours. But the P20i packs custom 10-millimeter drivers that deliver punchy, deep bass with crisp highs. You get an unbelievable 30 hours of playtime with the fast-charging case. Plus, AI-enhanced dual mics ensure crystal clear calls even on noisy streets. Don't settle for subpar audio when you can upgrade for under thirty bucks. Tap the link in the description right now to grab yours before stock runs out!`
  },
  {
    name: "AI Lead-in & Inline Section Headers",
    input: `Here is the high-converting 50-60 second spoken voiceover script for the Soundcore P20i Earbuds:

**Voiceover Script:**

1. Magnetic Hook (first 5-8 seconds): If you've been eyeing the Soundcore P20i Earbuds and wondering if budget buds can actually sound premium, you need to hear this.
2. The Core Problem It Solves: Most people shopping in this category get stuck with weak bass and terrible battery life.
3. Standout Features Deep-Dive: But the P20i changes everything with custom ten millimeter drivers and thirty hours of total playtime.
4. Irresistible FOMO & Value: Sticking with old generic earbuds means missing out on top-tier sound for under thirty dollars.
5. Strong Call to Action: Click the link in the pinned comment below right now to lock in this price!

Hope this script helps with your YouTube Short! Let me know if you need any adjustments.`
  },
  {
    name: "Markdown Headers, Cues & Timestamps",
    input: `### YouTube Shorts Spoken Script
**Title: Soundcore P20i Review**
**Target Duration: 55 Seconds**

[Scene 1: Close-up shot of earbuds]
[0:00 - 0:05] *Voiceover (energetic)*: If you've been eyeing the Soundcore P20i Earbuds, stop scrolling!
[SFX: Whoosh]
[0:05 - 0:15] [On-Screen Text: 30H Battery Life] You get thirty hours of battery life and booming ten millimeter drivers that crush anything in this price class.
[Visual: B-roll of case opening]
[0:15 - 0:30] Feature 1: Fast charging gives you two hours of music in just ten minutes.
[0:30 - 0:45] The Verdict: These are an absolute steal. Check the link in the description to grab yours today!

Note: Make sure to check the description link for current pricing.`
  },
  {
    name: "Full Preservation of Technical Specs and Parenthetical Descriptions",
    input: `The Sony WH-1000XM5 headphones (currently priced around $399) represent an unbelievable upgrade. You get industry-leading noise cancelation (powered by dual processors) with eight microphones (four on each earcup). Battery life is rated for up to 30 hours (or up to 40 hours with ANC turned off), and a quick 3-minute charge delivers 3 hours of listening time. Whether you work in a loud coffee shop or fly frequently, these are the gold standard.`
  }
];

console.log("=== RUNNING CLEAN SCRIPT TESTS ===\n");
let passed = 0;

for (const tc of testCases) {
  console.log(`--- Test: ${tc.name} ---`);
  const cleaned = cleanScript(tc.input);
  console.log(`Result (${cleaned.length} chars):\n"${cleaned}"\n`);
  
  const hasPromptNoise = /You are a trusted|CORE MISSION|CRITICAL PRODUCT|TRUE PRODUCT NAME|OPENING HOOK|REQUIRED HIGH-CONVERTING|TARGET LENGTH|Here is the|Voiceover Script|Hope this script|Note:|Scene 1|Close-up|Whoosh|On-Screen Text|Visual:|Magnetic Hook|The Core Problem|Standout Features|Strong Call to Action|YouTube Shorts Spoken Script|Title:|Direct them to link|Highlight top capabilities/i.test(cleaned);
  
  if (hasPromptNoise) {
    console.error(`❌ FAILED: Found prompt/meta noise in output!`);
  } else if (tc.name.includes("Parenthetical") && (!cleaned.includes("currently priced around $399") || !cleaned.includes("powered by dual processors") || !cleaned.includes("four on each earcup"))) {
    console.error(`❌ FAILED: Technical specs or parenthetical text was erroneously stripped!`);
  } else {
    console.log(`✅ PASSED: Clean spoken audio only.`);
    passed++;
  }
  console.log();
}

console.log(`Summary: ${passed}/${testCases.length} tests passed.`);
if (passed !== testCases.length) process.exit(1);
