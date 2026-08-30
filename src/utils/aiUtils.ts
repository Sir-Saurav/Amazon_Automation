import type { ScriptAngle, TitleFormula, VoicePersona } from './contentDNA';
import { getOptimizedAffiliateLink } from './deepLinkUtils';

export type AIProvider =
  | 'gemini-2.0-flash'
  | 'gemini-1.5-flash'
  | 'cerebras'
  | 'mistral'
  | 'openrouter'
  | 'groq'
  | 'gemini-1.5-pro'
  | 'deepseek'
  | 'sambanova'
  | 'cloudflare'
  | 'gemini-2.0-flash-lite';

function getApiBase(): string {
  if (typeof process !== 'undefined' && process.env?.CI_API_BASE) {
    return process.env.CI_API_BASE.replace(/\/$/, '');
  }
  return '';
}

export async function generateText(provider: AIProvider, prompt: string): Promise<string> {
  // 60-second client-side abort guard.
  // The server has a 45s axios timeout per AI provider, but if the TCP connection
  // stays open with no data (common on Windows), that timeout can silently fail.
  // This AbortController ensures the browser-side fetch is always cancelled within 60s.
  const abort = new AbortController();
  const abortTimer = setTimeout(() => abort.abort(), 60_000);
  const apiBase = getApiBase();

  let response: Response;
  try {
    response = await fetch(`${apiBase}/api/generate-text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, prompt }),
      signal: abort.signal,
    });
  } catch (err: any) {
    clearTimeout(abortTimer);
    if (err.name === 'AbortError') {
      throw new Error(`AI request to ${provider} timed out after 60 seconds — no response from server`);
    }
    throw err;
  } finally {
    clearTimeout(abortTimer);
  }

  let data: any;
  try {
    data = await response.json();
  } catch (err) {
    throw new Error(`Failed to parse AI response. Status: ${response.status}`);
  }

  if (!response.ok) {
    throw new Error(data.error || `Failed to generate text from ${provider}`);
  }

  if (data.provider !== provider) {
    console.warn(`AI provider fallback: ${provider} → ${data.provider}`);
  }

  return data.text;
}

export function cleanScript(script: string): string {
  let cleaned = script;

  // 1. Remove markers like [00:00], [Hook], [Scene 1], (0:01), etc.
  cleaned = cleaned.replace(/\[\d{1,2}:\d{2}\]/g, ''); // [00:00]
  cleaned = cleaned.replace(/\(\d{1,2}:\d{2}\)/g, ''); // (0:00)
  cleaned = cleaned.replace(/\[.*?\]/g, '');           // [Any Text in Brackets]
  cleaned = cleaned.replace(/\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}/g, ''); // 00:00 - 00:05
  cleaned = cleaned.replace(/\d{1,2}:\d{2}/g, '');     // 00:00

  // 2. Remove stage directions like *gasps*, (enthusiastic) matches text between * or ()
  cleaned = cleaned.replace(/\*.*?\*/g, '');
  cleaned = cleaned.replace(/\(.*?\)/g, '');

  // 3. Remove Markdown-style symbols and other non-spoken characters
  cleaned = cleaned.replace(/[\*#_~`>]/g, '');

  // 4. Remove section header lines the AI might output (e.g. "SECTION 1 — THE HOOK", "--- Hook ---")
  cleaned = cleaned.replace(/^(SECTION\s*\d+[\s\S]{0,60}|[-—=]+\s*\w[\s\S]{0,60}[-—=]+)$/gim, '');

  // 5. Remove common AI filler phrases at the start (multiline-safe)
  const fillerPatterns = [
    /^(here is|sure,|okay,|alright,|the script|certainly|absolutely).*/i,
    /.*here's a script.*/i,
    /.*high-retention script.*/i,
    /.*tech review script.*/i,
    /.*i've generated.*/i,
    /.*viral video script.*/i
  ];

  let lines = cleaned.split('\n');
  
  while (lines.length > 0) {
    const firstLine = lines[0].trim().toLowerCase();
    if (firstLine === '') {
      lines.shift();
      continue;
    }
    const isFiller = fillerPatterns.some(p => p.test(firstLine)) || 
                     firstLine.includes('viral') || 
                     firstLine.includes('retention') ||
                     firstLine.endsWith(':') ||
                     (firstLine.length < 50 && (firstLine.includes('script') || firstLine.includes('request')));
    if (isFiller) {
      lines.shift();
    } else {
      break;
    }
  }

  if (lines.length > 0) {
    const lastLine = lines[lines.length - 1].trim().toLowerCase();
    if (lastLine.includes('hope this') || 
        lastLine.includes('let me know') || 
        lastLine.includes('enjoy your') ||
        lastLine.includes('good luck')) {
      lines.pop();
    }
  }
  
  return lines.join(' ').replace(/\s+/g, ' ').trim();
}

export interface GeneratedMetadata {
  title: string;
  description: string;
  tags: string;
  fullText: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// SHORT PRODUCT NAME EXTRACTOR (Smart, Human-like Tech & Gadget Naming)
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Converts a verbose, spec-stuffed Amazon product title into a natural, human-spoken alias.
 * Eliminates robotic alphanumeric SKU soup, CPU/GPU spec strings, and part codes.
 * e.g. "Dell Inspiron 15 3520 Laptop 15.6 FHD 120Hz Intel Core i5-1135G7 16GB RAM 512GB SSD"
 *   → "Dell Inspiron 15"
 * e.g. "ASUS ROG Zephyrus G14 OLED 3K 120Hz Gaming Laptop AMD Ryzen 9 8945HS RTX 4070"
 *   → "ASUS ROG Zephyrus"
 * e.g. "Apple 2024 MacBook Air 13-inch M3 Chip 16GB Unified Memory 256GB SSD"
 *   → "MacBook Air"
 * e.g. "LG 27GP850-B 27 Inch QHD Nano IPS UltraGear 165Hz Gaming Monitor"
 *   → "LG UltraGear Monitor"
 */
export function extractShortProductName(fullTitle: string): string {
  if (!fullTitle) return 'this product';

  // 1. Direct Regex Matchers for Major Product Families & Laptops
  const knownPatterns: { regex: RegExp; name: string }[] = [
    // Apple
    { regex: /MacBook\s+Air/i, name: 'MacBook Air' },
    { regex: /MacBook\s+Pro/i, name: 'MacBook Pro' },
    { regex: /iPad\s+Pro/i, name: 'iPad Pro' },
    { regex: /iPad\s+Air/i, name: 'iPad Air' },
    { regex: /AirPods\s+Pro/i, name: 'AirPods Pro' },
    { regex: /AirPods\s+Max/i, name: 'AirPods Max' },
    { regex: /iPhone\s+(1[3-6](?:\s+Pro(?:\s+Max)?)?)/i, name: 'iPhone $1' },

    // Dell
    { regex: /Dell\s+XPS\s+(1[34567])/i, name: 'Dell XPS $1' },
    { regex: /Dell\s+XPS/i, name: 'Dell XPS' },
    { regex: /Dell\s+Inspiron\s+(1[34567])/i, name: 'Dell Inspiron $1' },
    { regex: /Dell\s+Inspiron/i, name: 'Dell Inspiron' },
    { regex: /Dell\s+Alienware\s*(\w+)?/i, name: 'Alienware' },
    { regex: /Dell\s+G1[56]/i, name: 'Dell G15' },
    { regex: /Dell\s+Latitude/i, name: 'Dell Latitude' },

    // ASUS
    { regex: /ASUS\s+ROG\s+Zephyrus\s*(G1[46]|M16)?/i, name: 'ASUS ROG Zephyrus' },
    { regex: /ASUS\s+ROG\s+Strix/i, name: 'ASUS ROG Strix' },
    { regex: /ASUS\s+ROG\s+Ally/i, name: 'ROG Ally' },
    { regex: /ASUS\s+TUF\s+Gaming/i, name: 'ASUS TUF Gaming' },
    { regex: /ASUS\s+ZenBook/i, name: 'ASUS ZenBook' },
    { regex: /ASUS\s+Vivobook/i, name: 'ASUS Vivobook' },

    // Lenovo
    { regex: /Lenovo\s+ThinkPad\s*([XTEPL]\d{1,2}|Carbon|Yoga)?/i, name: 'Lenovo ThinkPad' },
    { regex: /Lenovo\s+Legion\s*(Pro\s*)?([579])/i, name: 'Lenovo Legion $2' },
    { regex: /Lenovo\s+Legion/i, name: 'Lenovo Legion' },
    { regex: /Lenovo\s+IdeaPad\s*([135]|Gaming\s*3)?/i, name: 'Lenovo IdeaPad' },
    { regex: /Lenovo\s+Yoga\s*(7i|9i|Slim)?/i, name: 'Lenovo Yoga' },
    { regex: /Lenovo\s+LOQ/i, name: 'Lenovo LOQ' },

    // HP
    { regex: /HP\s+Pavilion\s*([134567]|Plus|Aero)?/i, name: 'HP Pavilion' },
    { regex: /HP\s+Omen\s*([14567]|Transcend)?/i, name: 'HP Omen' },
    { regex: /HP\s+Victus\s*([156])/i, name: 'HP Victus $1' },
    { regex: /HP\s+Victus/i, name: 'HP Victus' },
    { regex: /HP\s+Envy\s*(x360|[134567])?/i, name: 'HP Envy' },
    { regex: /HP\s+Spectre\s*(x360)?/i, name: 'HP Spectre' },

    // Acer
    { regex: /Acer\s+Nitro\s*([5]|V)?/i, name: 'Acer Nitro 5' },
    { regex: /Acer\s+Predator\s*(Helios|Triton)?/i, name: 'Acer Predator' },
    { regex: /Acer\s+Swift\s*([135]|Go|X)?/i, name: 'Acer Swift' },
    { regex: /Acer\s+Aspire\s*([1357])?/i, name: 'Acer Aspire' },

    // MSI & Razer
    { regex: /MSI\s+(Stealth|Raider|Katana|Cyborg|Thin|Prestige|Claw)\s*(\w+)?/i, name: 'MSI $1' },
    { regex: /Razer\s+Blade\s*(1[45678])/i, name: 'Razer Blade $1' },

    // Samsung
    { regex: /Samsung\s+Galaxy\s+Book\s*(\d(?:\s*Pro|\s*Ultra)?)?/i, name: 'Galaxy Book' },
    { regex: /Samsung\s+Odyssey\s*(G[35789]|OLED|Neo)?/i, name: 'Samsung Odyssey' },

    // Audio & Electronics
    { regex: /Sony\s+WH-?1000XM[45]/i, name: 'Sony WH-1000XM5' },
    { regex: /Sony\s+WF-?1000XM[45]/i, name: 'Sony WF-1000XM5' },
    { regex: /Logitech\s+MX\s+Master\s*(3S|3|2S)?/i, name: 'Logitech MX Master 3S' },
    { regex: /Logitech\s+MX\s+Keys/i, name: 'Logitech MX Keys' },
    { regex: /Bose\s+QuietComfort\s*(Ultra|\d+)?/i, name: 'Bose QuietComfort' },
    { regex: /Crucial\s+(P3|P5|T500|T700)\s*(Plus)?/i, name: 'Crucial $1 $2' },
    { regex: /Samsung\s+(990|980|970)\s+(PRO|EVO)/i, name: 'Samsung $1 $2' },
    { regex: /LG\s+(?:UltraGear|C[234]|G[234]|OLED)/i, name: 'LG UltraGear Monitor' },
    { regex: /Kindle\s+(Paperwhite|Oasis|Scribe)/i, name: 'Kindle $1' },
  ];

  for (const { regex, name } of knownPatterns) {
    const match = fullTitle.match(regex);
    if (match) {
      return name.replace('$1', match[1] || '').replace('$2', match[2] || '').trim();
    }
  }

  // 2. Systematic Cleaning Pipeline for Generic Titles
  let clean = fullTitle
    // Remove content inside brackets, parens, or after pipes/dashes
    .replace(/\(.*?\)/g, ' ')
    .replace(/\[.*?\]/g, ' ')
    .replace(/[|—–].*$/g, ' ')
    // Strip release years
    .replace(/\b202[0-9]\b/g, ' ')
    // Strip screen specs & resolution jargon
    .replace(/\b\d{1,2}(?:\.\d)?[- ]?(?:inch|")\b/gi, ' ')
    .replace(/\b(FHD|QHD|WQXGA|WUXGA|UHD|4K|3K|2K|1080p|1440p|2160p|OLED|Mini[- ]?LED|IPS|VA|TN)\b/gi, ' ')
    .replace(/\b\d{2,3}Hz\b/gi, ' ')
    .replace(/\bTouchscreen\b/gi, ' ')
    // Strip CPU specs
    .replace(/\b(?:Intel\s+)?(?:Core\s+)?[iI][3579]-?\w+\b/gi, ' ')
    .replace(/\bAMD\s+Ryzen\s+[3579]\s+\w+\b/gi, ' ')
    .replace(/\bM[1234](?:\s+(?:Pro|Max|Ultra))?\s+Chip\b/gi, ' ')
    // Strip GPU specs
    .replace(/\b(?:NVIDIA\s+)?(?:GeForce\s+)?(?:RTX|GTX)\s*\d{4}(?:\s*Ti)?\b/gi, ' ')
    .replace(/\bAMD\s+Radeon\s*\w*\b/gi, ' ')
    // Strip Memory & Storage
    .replace(/\b\d{1,3}\s*GB\s*(?:DDR[45]|LPDDR[45]|RAM|Unified\s*Memory)?\b/gi, ' ')
    .replace(/\b\d{1,4}\s*(?:GB|TB)\s*(?:SSD|NVMe|PCIe(?:\s*4\.0|\s*Gen4)?|HDD)\b/gi, ' ')
    // Strip OS & random alphanumeric SKU strings (e.g. AN515-58, 3520, 54789)
    .replace(/\b(?:Windows\s*11(?:\s*Home|\s*Pro)?|macOS|ChromeOS)\b/gi, ' ')
    .replace(/\b[A-Z0-9]{3,8}-[A-Z0-9]{2,8}\b/gi, ' ')
    .replace(/\b\d{4,8}\b/g, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const words = clean.split(' ').filter(w => w.length > 1 && !/^(with|for|and|the|a|an|by|in|to|of|edition|version|model|series|black|white|silver|gray)$/i.test(w));
  
  if (words.length >= 2) {
    return words.slice(0, 3).join(' ');
  } else if (words.length === 1) {
    return words[0];
  }

  // Fallback to first 2 words of original
  const rawWords = fullTitle.split(' ').filter(Boolean);
  return rawWords.slice(0, 2).join(' ') || 'this system';
}

// ─────────────────────────────────────────────────────────────────────────────
// SCRIPT ANGLE HOOKS — 8 High-Retention, Absolute Banger Openers (0:00 - 0:05)
// ─────────────────────────────────────────────────────────────────────────────
// Guaranteed to immediately grip the viewer, establish trust, and prevent swipe-aways.

const SCRIPT_ANGLE_HOOKS: Record<ScriptAngle, string> = {
  skeptic_converted:
    `Open with an immediate reality check: "If you've been looking at the {PRODUCT} wondering if it actually lives up to the hype or if it's just another overpromised option, there's one critical test result you need to hear before spending your money." Start with punch and high energy. No slow introductions.`,

  problem_first:
    `Open with the exact daily frustration buyers face: "Most people shopping in this category run into the exact same headache: either you pay an insane premium, or you get stuck with something that overheats, lags, and feels cheap. Here is what the {PRODUCT} actually delivers under real daily pressure."`,

  value_hunter:
    `Open with a price-to-performance hook: "At this price tier, manufacturers almost always cut massive corners on build quality, battery, or thermals. But the {PRODUCT} pulls off something very rare in this category that changes the entire value equation."`,

  storyteller:
    `Open with a vivid, relatable scenario: "Picture this: you need a machine that powers through 20 browser tabs, heavy multitasking, and all-day work without turning your desk into a jet engine or dying when you're nowhere near an outlet. That's the exact sweet spot the {PRODUCT} hits."`,

  expert_authority:
    `Open with research depth: "I've gone through the real-world benchmarks, thermal teardowns, and hundreds of verified owner reports for the {PRODUCT} — and there are three specific things most review channels completely skip that you need to know before buying."`,

  hidden_gem:
    `Open with insider discovery: "While everyone keeps chasing the most expensive brand names with massive marketing budgets, the {PRODUCT} has quietly become one of the smartest and most reliable purchases you can make right now."`,

  hype_machine:
    `Open with direct, bold performance facts: "The {PRODUCT} has been getting massive attention lately — and after testing what it actually delivers when you push it to the limit, it genuinely earned that reputation."`,

  honest_reviewer:
    `Open with pure, no-nonsense transparency: "Before you add the {PRODUCT} to your cart, let's cut through the marketing fluff and talk about the real-world battery, fan acoustics, and the one trade-off you should know upfront."`,
};

// ─────────────────────────────────────────────────────────────────────────────
// THE CORE SYSTEM PROMPT — Expert Tech Reviewer Identity (Dave2D / MKBHD Style)
// ─────────────────────────────────────────────────────────────────────────────
const SYSTEM_IDENTITY = `You are a world-class tech reviewer and buying advisor (in the style of Dave2D and MKBHD). You talk like a sharp, passionate, well-researched human expert giving honest advice to a friend.

CORE OBJECTIVE:
Hook the viewer in the first 3 seconds, break down real-world performance with authentic tech reviewer depth, paint vivid relatable buyer scenarios, and make the RIGHT buyer feel 100% confident to click the affiliate link and purchase.

CRITICAL RULES — VIOLATING ANY OF THESE WILL RUIN THE SCRIPT:
1. PRODUCT NAME & PRONUNCIATION:
   - Use ONLY the provided Spoken Alias (e.g. "Dell Inspiron 15", "ASUS ROG Zephyrus", "MacBook Air") or natural variations like "this machine", "this laptop", "it".
   - NEVER read out model serial codes, alphanumeric part strings (like "54789", "3520", "AN515"), or technical spec chains aloud like a robotic AI reader. Pronounce names smartly and conversationally like a human reviewer.

2. ABSOLUTE BANGER HOOK (First 5 seconds):
   - Hook the viewer INSTANTLY. NEVER start with "Hey guys", "Welcome back", "In this video", "Today we're looking at", or generic filler.
   - Jump straight into the core dilemma, high-stakes question, or standout test finding.

3. "HIT THE G-SPOT" BUYER SCENARIOS:
   - Always paint vivid, specific day-in-the-life use cases (e.g. "If you're a college student carrying this to class without a charger", "If you're compiling code and running heavy multitasking with 20 browser tabs", "If you want silent fans during Zoom meetings and cold palm rests").
   - Make the viewer think: "Yes! That is literally my exact daily routine. This is built for me."

4. INSIDER TECH DEPTH ("What other channels won't tell you"):
   - Talk about real-world details that typical AI slop ignores:
     • Real battery endurance under load vs marketed claims
     • Fan acoustics and thermals (whisper-quiet vs jet engine noise, heat dissipation on palm rests)
     • Keyboard feel, key travel, deck rigidity, and trackpad glide
     • Screen visibility, matte vs glossy finish, and color vibrancy in real rooms
     • Upgradeability (adding extra RAM/SSD) and port versatility
   - Frame the single minor limitation honestly and constructively so the right buyer understands why it's not a dealbreaker for their use-case.

5. AUTHENTIC HUMAN CONVERSATIONAL TONE:
   - Punchy, short sentences (10-15 words). Spoken rhythm, not written essay.
   - Use natural contractions: it's, you'll, don't, won't, that's, isn't.
   - BANNED CLICHÉS: "game-changing", "revolutionary", "incredible", "seamless", "jaw-dropping", "must-have", "at the end of the day", "without further ado", "let's dive in", "moving on".
   - NO markdown, NO bullet points, NO brackets, NO section headers. Pure spoken words only.`;


function buildScriptPrompt(
  productTitle: string,
  contentType: 'standard' | 'short' | 'long',
  angle: ScriptAngle,
  attemptNumber: number
): string {
  const shortName = extractShortProductName(productTitle);
  const hookTemplate = SCRIPT_ANGLE_HOOKS[angle] || SCRIPT_ANGLE_HOOKS['skeptic_converted'];
  const hookInstruction = hookTemplate.replace(/\{PRODUCT\}/g, shortName);

  const retryNote = attemptNumber > 1
    ? 'IMPORTANT: The previous script was too short. EXPAND WITH MORE SPECIFIC REAL-WORLD OBSERVATIONS, THERMAL/BATTERY DETAILS, AND VIVID BUYER SCENARIOS.\n\n'
    : '';

  // ── SHORT (YouTube Shorts / TikTok / Reels — 50-60 seconds) ──────────────────
  if (contentType === 'short') {
    return `${SYSTEM_IDENTITY}

${retryNote}Write a high-retention, 50-60 second spoken review script for this product.
Product Full Title (for specs/facts only — NEVER read this aloud): "${productTitle}"
Spoken Product Alias (the ONLY name to speak aloud): "${shortName}"

OPENING HOOK: ${hookInstruction}

SCRIPT STRUCTURE (Deliver as one continuous piece of spoken natural audio):
1. Banger Hook (0:00 - 0:06): Use the hook above. Grab attention immediately.
2. The Scenario & G-Spot Fit (0:06 - 0:25): Paint the exact daily situation where "${shortName}" shines (e.g. college lectures without hunting for power outlets, silent multitasking, crisp display). Give 2 standout factual strengths.
3. The Honest Nuance (0:25 - 0:40): Mention 1 minor limitation with real-world context (why the right buyer won't care).
4. Confident Verdict & CTA (0:40 - 0:55): Tell the right buyer why this is their best move, disclose the non-sponsored affiliate link in the description, and tell them to check it out.

TARGET LENGTH: 110-130 spoken words. Make it punchy, rhythmic, and captivating.`;
  }

  // ── LONG (Full Deep-Dive YouTube Review — 6-10 minutes) ─────────────────────
  if (contentType === 'long') {
    return `${SYSTEM_IDENTITY}

${retryNote}Write a full, comprehensive, high-retention YouTube spoken review script for this product.
Product Full Title (for facts/specs only — NEVER read this string aloud): "${productTitle}"
Spoken Product Alias (the ONLY name to speak aloud): "${shortName}"

OPENING HOOK: ${hookInstruction}

SCRIPT STRUCTURE (Write as continuous spoken audio, no headers, no labels):
1. THE HOOK & PREMISE (0:00 - 0:45): Open with the banger hook. State the core question this review answers. Note that this is an independent, affiliate-linked review.
2. WHO THIS IS FOR (The G-Spot Scenario): Paint 2-3 specific real-world customer personas (students, remote pros, creators, everyday multitaskers). Describe their daily pain points and why this machine solves them.
3. BUILD QUALITY, KEYBOARD & DISPLAY: Real-world chassis rigidity, hinge feel (one-finger test), keyboard travel and deck flex, trackpad responsiveness, screen brightness and color in indoor/outdoor light.
4. REAL PERFORMANCE, THERMALS & ACOUSTICS (Deepest Section): How it handles heavy daily workloads (browsing with 30 tabs, office apps, multitasking, rendering/gaming). Thermal management — do the palm rests get warm? Are the fans whisper quiet or noticeable under load?
5. REAL-WORLD BATTERY & PORT SELECTION: Real endurance under mixed daily use vs manufacturer claims. Charging speed, USB-C versatility, port selection, and upgradeability (RAM/SSD).
6. THE HONEST TRADE-OFF: The ONE genuine limitation or compromise in this price tier, explained clearly with practical context so the buyer knows exactly what to expect.
7. FINAL VERDICT & RECOMMENDATION: Direct, confident verdict. Who should buy it immediately, and who should look elsewhere. Direct them warmly to the Amazon link in the description for the best current price and warranty. Disclose affiliate commission in one natural sentence.

MINIMUM LENGTH: 1200+ words. Deep, thorough, authentic, and engaging throughout.`;
  }

  // ── STANDARD (2-3 Minute High-Converting YouTube Review) ─────────────────────
  return `${SYSTEM_IDENTITY}

${retryNote}Write a high-converting, expert spoken YouTube review script for this product.
Product Full Title (for facts/specs only — NEVER read this string aloud): "${productTitle}"
Spoken Product Alias (the ONLY name to speak aloud): "${shortName}"

OPENING HOOK: ${hookInstruction}

SCRIPT STRUCTURE (One continuous, natural spoken flow with no section titles):
- OPENING (0:00 - 0:15): Start directly with the banger hook. Introduce "${shortName}" naturally. State it's an independent review with the link in the description.
- WHO THIS IS FOR (G-Spot Resonance): Describe the exact everyday scenario where this product excels. Speak directly to the viewer: "If you're someone who needs...". Highlight 2-3 specific wins (battery endurance, snappy multitasking, crisp screen).
- REAL-WORLD PERFORMANCE & THERMALS: What other channels miss — fan acoustics under load, keyboard feel, thermal comfort on your lap, and daily responsiveness.
- HONEST LIMITATION: One clear, factual compromise followed by why the ideal buyer can easily work around it.
- VERDICT & CALL TO ACTION: Clear, enthusiastic verdict for the right buyer. Tell them with confidence why this is worth their investment, remind them to check the link in the description for current pricing, and briefly ask for a thumbs up if the video helped.

TARGET LENGTH: 320-380 spoken words. Expert, warm, human, and persuasive.`;
}

/**
 * Generates a script using a specific narrative angle and content type.
 * Exported so BatchMode and App.tsx can call it directly.
 */
export async function generateScriptByAngle(
  provider: AIProvider,
  productTitle: string,
  contentType: 'standard' | 'short' | 'long',
  angle: ScriptAngle,
  attemptNumber: number = 1
): Promise<string> {
  const prompt = buildScriptPrompt(productTitle, contentType, angle, attemptNumber);
  const raw = await generateText(provider, prompt);
  return cleanScript(raw);
}

// ─────────────────────────────────────────────────────────────────────────────
// TITLE FORMULA PROMPTS — 8 honest, factual title angles
// ─────────────────────────────────────────────────────────────────────────────

const TITLE_FORMULA_PROMPTS: Record<TitleFormula, string> = {
  shocking_truth:
    `Write a title that promises a clear, honest look at this product — cutting through marketing claims. Example style: "The Honest Truth About [Product]: What Ads Don't Tell You" or "[Product] Review: Real Performance, Real Limitations". Factual in tone — no manufactured outrage or false secrets.`,

  everyone_buying:
    `Write a title that explains why this product has strong buyer appeal in concrete terms. Example style: "Why [Product] Is a Top Pick in [Year]: Honest Review" or "[Product]: The Reasons It's Consistently Well-Reviewed". Ground the appeal in product attributes, not manufactured social pressure.`,

  dont_buy_until:
    `Write a title that positions this review as genuinely useful research before purchase. Example style: "Before You Buy [Product]: Watch This Honest Review" or "[Product] — Key Facts You Should Know Before Buying". The focus is on informing the viewer, not fear-mongering.`,

  regret_not_buying:
    `Write a title about the value this product offers for the right buyer. Example style: "[Product]: Is It Worth It in [Year]? Honest Breakdown" or "[Product] — Does It Deliver What It Promises?". Grounded in factual value assessment, not emotional manipulation.`,

  broke_person_secret:
    `Write a title about the price-to-performance ratio of this product. Example style: "[Product] Review: Is the Budget Price Justified?" or "[Product]: What You Get for the Money — Honest Look". Make the value angle factual and specific to the product's price tier.`,

  expert_opinion:
    `Write a title that signals a thorough, research-based review. Example style: "[Product] — Detailed Honest Review: Specs, Performance and Verdict" or "[Product] Full Review: What the Spec Sheet Doesn't Tell You". Authoritative and specific, not vague.`,

  hidden_deal:
    `Write a title that highlights an underrated or overlooked product in its category. Example style: "[Product]: An Underrated Option Worth Knowing About" or "[Product] — The Overlooked Contender in [Category]". Discovery framing without fabricated secrecy or hype.`,

  vs_comparison:
    `Write a title that frames this as an honest comparison within a product category. Example style: "[Product] vs the Competition: Honest Comparison [Year]" or "Is [Product] Actually Worth It Against the Alternatives?". Grounded comparison — not sensationalised.`,
};

// ─────────────────────────────────────────────────────────────────────────────
// METADATA GENERATION (with formula support)
// ─────────────────────────────────────────────────────────────────────────────

export async function generateMetadata(
  provider: AIProvider,
  productTitle: string,
  affiliateLink: string,
  channelName?: string,
  alibabaLink?: string,
  titleFormula?: TitleFormula
): Promise<GeneratedMetadata> {
  const channelTag = channelName ? `#${channelName.replace(/\s+/g, '')}` : '';
  const formulaInstruction = titleFormula
    ? TITLE_FORMULA_PROMPTS[titleFormula]
    : TITLE_FORMULA_PROMPTS['shocking_truth'];

  const prompt = `Generate COMPLETE, SEO-optimized YouTube metadata for a review video about "${productTitle}".
    ${channelName ? `The video is for the channel "${channelName}".` : ''}

    CRITICAL: You MUST output a COMPLETE, UNTRUNCATED JSON object. Do NOT cut off mid-sentence. Do NOT summarize.

    Rules:
    1. Title: ${formulaInstruction}
       The title MUST be 85-100 characters long (use every character — this is CRITICAL). Include the core product name framed using the style above. Capitalize impactful words. No emojis. No prices.
    2. Description: Structure the description ONLY with these components:
       - EXACTLY 4 complete sentences describing the product factually and clearly — what it is, who it is for, what it does, and what type of buyer should consider it. Write these as neutral, informative sentences — not promotional copy. No hype words. No "must-have" language. Each sentence must be fully written, no ellipsis or cutoffs.
       - Exactly 15 SEO-optimized hashtags each starting with #, separated by commas (e.g. #ProductReview, #BestTechDeals). ${channelTag ? `One of these MUST be ${channelTag}.` : ''}
    3. Tags field: Exactly 15 comma-separated plain tags (NO # symbols). These must be COMPLETELY DIFFERENT keywords from the hashtags in the description.
    4. Format: Return ONLY a valid JSON object. No markdown code fences. No preamble. No trailing text after the closing brace.

    Return ONLY this exact JSON structure (fill in all fields completely before closing the brace):
    {
      "title": "...",
      "description": "...",
      "tags": "tag1, tag2, ..."
    }`;

  const rawContent = await generateText(provider, prompt);
  
  const match = rawContent.match(/\{[\s\S]*\}/);
  const jsonString = match ? match[0] : rawContent;

  let metadata = { title: '', description: '', tags: '' };
  try {
    // More robust sanitization: escape unescaped control chars but preserve real newlines
    const sanitized = jsonString
      .replace(/\r\n/g, '\\n')
      .replace(/\r/g, '\\n')
      .replace(/([^\\])\n/g, '$1\\n')
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
    metadata = JSON.parse(sanitized);
  } catch (e) {
    // Second attempt: try extracting with a more permissive regex
    try {
      const lenientMatch = rawContent.match(/\{[\s\S]*?"title"\s*:\s*"([\s\S]*?)"[\s\S]*?"description"\s*:\s*"([\s\S]*?)"[\s\S]*?"tags"\s*:\s*"([\s\S]*?)"[\s\S]*?\}/);
      if (lenientMatch) {
        metadata = { title: lenientMatch[1], description: lenientMatch[2], tags: lenientMatch[3] };
      } else {
        throw e;
      }
    } catch (_) {
      console.warn("Metadata JSON parse failed, using regex fallback", e);
      const extract = (field: string) => {
        const regex = new RegExp(`"${field}"\\s*:\\s*"([\\s\\S]*?)"(?=[\\s,}]|$)`, 'i');
        const m = jsonString.match(regex);
        if (m) return m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"');
        const regexS = new RegExp(`'${field}'\\s*:\\s*'([\\s\\S]*?)'(?=[\\s,}]|$)`, 'i');
        const mS = jsonString.match(regexS);
        return mS ? mS[1].replace(/\\n/g, '\n').replace(/\\'/g, "'") : '';
      };
      metadata = {
        title: extract('title'),
        description: extract('description'),
        tags: extract('tags')
      };
    }
  }

  const title = (metadata.title || 'Review').trim();
  const descRaw = (metadata.description || '').replace(/\\n/g, '\n').trim();
  let tags = (metadata.tags || '').replace(/\\n/g, '\n').trim();

  if (channelName) {
    const cleanChannel = channelName.replace(/\s+/g, '');
    const tagsArr = tags.split(',').map((t: string) => t.trim()).filter(Boolean);
    const filteredTags = tagsArr.filter((t: string) => t.toLowerCase() !== cleanChannel.toLowerCase());
    tags = [cleanChannel, ...filteredTags].join(', ');
  }

  const smartLink = affiliateLink ? getOptimizedAffiliateLink(affiliateLink, true) : 'INSERT_AFFILIATE_LINK_HERE';
  const linkSection = `Click here for the best price (Amazon App / Web): ${smartLink}` +
                      (alibabaLink ? `\nClick here for the best price (Alibaba): ${alibabaLink}` : '');
  
  const descLines = descRaw.split('\n');
  const filteredDesc = descLines
    .filter(line => !line.toLowerCase().includes('click here') && !line.toLowerCase().includes('best price'))
    .join('\n')
    .trim();

  const mandatoryHashtags = "#ad #affiliatelink #promotion";
  const finalDescription = `${linkSection}\n\n\n${filteredDesc}\n\n${mandatoryHashtags}`;

  const hasHashtags = finalDescription.includes('#');
  let descriptionWithHashtags = finalDescription;
  
  if (!hasHashtags && metadata.tags) {
    const hashtagList = metadata.tags.split(',')
      .map((t: string) => t.trim())
      .map((t: string) => t.startsWith('#') ? t : `#${t.replace(/\s+/g, '')}`)
      .join(' ');
    descriptionWithHashtags += `\n\n${hashtagList}`;
  }

  const sanitizedDescription = descriptionWithHashtags
    .replace(/\/+$/, '')
    .replace(/\\$/, '')
    .trim();

  return {
    title,
    description: sanitizedDescription,
    tags,
    fullText: `TITLE:\n${title}\n\nDESCRIPTION:\n${sanitizedDescription}\n\nTAGS:\n${tags}`
  };
}

export async function extractFeatures(provider: AIProvider, productTitle: string): Promise<string[]> {
  const prompt = `From the following Amazon product title, extract exactly 3-4 short, factual feature phrases (3-5 words each) that describe what this product specifically offers or includes. Base these only on what can be reasonably inferred from the product title — do not invent features. Keep the language plain and accurate, not promotional. Do not use marketing superlatives.
  Example of good output: ["USB-C Fast Charging", "Foldable Compact Design", "12-Month Warranty Included"]
  Example of bad output: ["Cinematic Audio Experience", "Stunning Ultra HD", "Premium Build Quality"]
  
  Product Title: "${productTitle}"
  
  Rules: NO MARKDOWN. NO SYMBOLS LIKE * OR #.
  Return ONLY a valid JSON array of strings: ["Feature 1", "Feature 2", "Feature 3", "Feature 4"]`;

  try {
    const rawContent = await generateText(provider, prompt);
    const match = rawContent.match(/\[[\s\S]*\]/);
    const jsonString = match ? match[0] : rawContent;
    const sanitized = jsonString.replace(/[\x00-\x1F]/g, '');
    const features = JSON.parse(sanitized);
    
    if (Array.isArray(features)) {
      return features.slice(0, 4);
    }
    throw new Error("Not an array");
  } catch (e) {
    console.warn("Features extraction/parse failed, using regex fallback", e);
    return ["Premium Design", "High Quality", "Expertly Crafted", "Top Rated"];
  }
}

export async function generateStockVideoKeywords(provider: AIProvider, productTitle: string): Promise<string> {
  const prompt = `Based on this product title: "${productTitle}", provide EXACTLY ONE keyword or short phrase (2-3 words max) that would be perfect for searching for a cinematic background stock video (B-roll). 
  Focus on the environment or category (e.g., "tech office", "modern kitchen", "gaming setup", "fitness lifestyle").
  Return ONLY the keyword text, no quotes or additional text.`;

  try {
    const keyword = await generateText(provider, prompt);
    return keyword.replace(/["']/g, '').trim() || 'technology';
  } catch (e) {
    return 'technology';
  }
}

export async function generateMultipleStockVideoKeywords(provider: AIProvider, productTitle: string, count: number = 6): Promise<string[]> {
  const prompt = `Based on this product title: "${productTitle}", provide EXACTLY ${count} highly specific, distinct keywords or short phrases (1-3 words max) that would be perfect for searching for cinematic background stock video (B-roll) for a review video.
  Focus on the environment, category, or aesthetic (e.g., "premium modern office", "sleek technology", "fast motion graphic", "gaming setup", "fitness lifestyle").
  Rules: NO MARKDOWN. NO SYMBOLS LIKE * OR #.
  Return ONLY a valid JSON array of strings: ["keyword 1", "keyword 2", ...]`;

  try {
    const rawContent = await generateText(provider, prompt);
    const match = rawContent.match(/\[[\s\S]*\]/);
    const jsonString = match ? match[0] : rawContent;
    const sanitized = jsonString.replace(/[\x00-\x1F]/g, '');
    const keywords = JSON.parse(sanitized);
    
    if (Array.isArray(keywords)) {
      return keywords.slice(0, count).map(k => k.trim());
    }
    throw new Error("Not an array");
  } catch (e) {
    console.warn("Multiple Keywords extraction failed, using fallback", e);
    return Array(count).fill('technology');
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// CHAPTERS GENERATOR
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Formats seconds as M:SS (e.g. 0:00, 1:23, 10:05).
 */
function fmtChapter(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return `${m}:${ss.toString().padStart(2, '0')}`;
}

export interface ChapterConfig {
  /** Duration of the intro video in seconds (0 if none) */
  introDuration: number;
  /** Duration of the outro video in seconds (0 if none) */
  outroDuration: number;
  /** Total audio (narration) duration in seconds */
  audioDuration: number;
  /** Content type affects how many sections we label */
  contentType: 'standard' | 'short' | 'long';
}

/**
 * Builds a YouTube-formatted chapters block.
 * Rules YouTube enforces:
 *   • First chapter MUST start at 0:00
 *   • At least 3 chapters
 *   • Each chapter must be ≥ 10 seconds apart
 *
 * The sections are sized proportionally to the actual audio duration so they
 * always line up with what the viewer is hearing.
 */
export function generateChapters(config: ChapterConfig): string {
  const { introDuration, outroDuration, audioDuration, contentType } = config;

  // Total video = intro + narration slideshow + outro
  const totalDuration = introDuration + audioDuration + outroDuration;
  const slideshowStart = introDuration; // time narration/slideshow begins
  const slideshowEnd   = introDuration + audioDuration;

  // ── Build chapter list ──────────────────────────────────────────────────────
  const chapters: { t: number; label: string }[] = [];

  // Chapter 0 is always at 0:00 (YouTube requirement)
  if (introDuration >= 4) {
    chapters.push({ t: 0,              label: '🎬 Intro'       });
    chapters.push({ t: slideshowStart, label: '🔍 Overview'    });
  } else {
    chapters.push({ t: 0, label: '🔍 Overview' });
  }

  // Build interior chapters from the slideshow span
  if (contentType === 'short') {
    // Short: Overview → Key Facts → Verdict
    const span = audioDuration;
    chapters.push({ t: slideshowStart + span * 0.30, label: '📋 Key Facts'       });
    chapters.push({ t: slideshowStart + span * 0.70, label: '✔️ Worth It?'        });
  } else if (contentType === 'long') {
    // Long: Overview → Who It's For → Build Quality → Performance → Weaknesses → Verdict → Affiliate Link
    const span = audioDuration;
    chapters.push({ t: slideshowStart + span * 0.10, label: '👤 Who It\'s For'        });
    chapters.push({ t: slideshowStart + span * 0.22, label: '📦 Build & In the Box'   });
    chapters.push({ t: slideshowStart + span * 0.38, label: '⚙️ Features & Specs'     });
    chapters.push({ t: slideshowStart + span * 0.58, label: '🧪 Real-World Use'        });
    chapters.push({ t: slideshowStart + span * 0.75, label: '⚠️ Honest Weaknesses'    });
    chapters.push({ t: slideshowStart + span * 0.86, label: '✔️ Verdict'              });
    chapters.push({ t: slideshowStart + span * 0.92, label: '🔗 Affiliate Link'       });
  } else {
    // Standard: Overview → Who It's For → Performance → Verdict
    const span = audioDuration;
    chapters.push({ t: slideshowStart + span * 0.18, label: '👤 Who It\'s For'    });
    chapters.push({ t: slideshowStart + span * 0.45, label: '⚙️ Performance'      });
    chapters.push({ t: slideshowStart + span * 0.72, label: '✔️ Verdict'          });
    chapters.push({ t: slideshowStart + span * 0.87, label: '🔗 Affiliate Link'   });
  }

  // Outro chapter (only if outro is meaningful length)
  if (outroDuration >= 4) {
    chapters.push({ t: slideshowEnd, label: '👋 Outro' });
  }

  // ── Enforce YouTube rules ───────────────────────────────────────────────────
  // 1. Clamp to total duration, 2. enforce 10-second minimum gap, 3. deduplicate
  const MIN_GAP = 10;
  const clamped = chapters
    .map(c => ({ ...c, t: Math.min(c.t, totalDuration - 1) }))
    .filter((c, i, arr) => i === 0 || c.t - arr[i - 1].t >= MIN_GAP);

  // Format as "M:SS Label" lines
  return clamped.map(c => `${fmtChapter(c.t)} ${c.label}`).join('\n');
}
