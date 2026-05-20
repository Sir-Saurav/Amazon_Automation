import type { ScriptAngle, TitleFormula, VoicePersona } from './contentDNA';

export type AIProvider =
  | 'groq'
  | 'gemini-2.0-flash'
  | 'cloudflare'
  | 'gemini-1.5-flash'
  | 'gemini-1.5-pro'
  | 'deepseek'
  | 'sambanova'
  | 'cerebras';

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
// SHORT PRODUCT NAME EXTRACTOR
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Converts a verbose Amazon product title into a concise 1-2 word spoken alias.
 * e.g. "Seagate Storage Expansion Card 1TB for Xbox Series X|S"
 *   → "Seagate Card"  (used in script as "the Seagate card" / "this card")
 * e.g. "Apple AirPods Pro (2nd Generation) USB-C with MagSafe"
 *   → "AirPods Pro"
 * e.g. "LG 27GP850-B 27 Inch QHD Nano IPS UltraGear 165Hz Gaming Monitor"
 *   → "LG Monitor"
 *
 * The full title is still passed to the AI for facts/specs.
 * This alias is ONLY for the in-sentence spoken references.
 */
export function extractShortProductName(fullTitle: string): string {
  // Normalise
  const clean = fullTitle.replace(/[|\[\]{}()"]/g, ' ').replace(/\s{2,}/g, ' ').trim();
  const words = clean.split(' ').filter(Boolean);

  // Known category keywords — when found, pair with the brand (word 0) and stop
  const categoryKeywords: Record<string, string> = {
    monitor: 'Monitor', display: 'Display', screen: 'Screen',
    headphones: 'Headphones', earbuds: 'Earbuds', earphones: 'Earphones',
    airpods: 'AirPods', buds: 'Buds',
    keyboard: 'Keyboard', mouse: 'Mouse', mousepad: 'Mousepad',
    webcam: 'Webcam', camera: 'Camera', camcorder: 'Camcorder',
    speaker: 'Speaker', soundbar: 'Soundbar', subwoofer: 'Subwoofer',
    laptop: 'Laptop', notebook: 'Laptop', chromebook: 'Chromebook',
    tablet: 'Tablet', ipad: 'iPad',
    phone: 'Phone', smartphone: 'Phone', iphone: 'iPhone',
    charger: 'Charger', adapter: 'Adapter', hub: 'Hub', dock: 'Dock',
    ssd: 'SSD', drive: 'Drive', 'hard drive': 'Drive', nvme: 'SSD',
    card: 'Card', 'expansion card': 'Card', 'memory card': 'Card',
    router: 'Router', modem: 'Modem', switch: 'Switch',
    chair: 'Chair', desk: 'Desk', stand: 'Stand', arm: 'Arm',
    controller: 'Controller', gamepad: 'Gamepad',
    projector: 'Projector', tv: 'TV', television: 'TV',
    watch: 'Watch', band: 'Band', tracker: 'Tracker',
    printer: 'Printer', scanner: 'Scanner',
    cable: 'Cable', cord: 'Cord',
    bag: 'Bag', case: 'Case', sleeve: 'Sleeve',
    vacuum: 'Vacuum', cleaner: 'Cleaner',
    blender: 'Blender', 'air fryer': 'Air Fryer', fryer: 'Fryer',
  };

  // Try to find a category keyword among the first 6 words
  const brand = words[0] || '';
  for (let i = 1; i < Math.min(words.length, 7); i++) {
    const w = words[i].toLowerCase();
    if (categoryKeywords[w]) {
      return `${brand} ${categoryKeywords[w]}`;
    }
    // Two-word category check (e.g. "hard drive", "air fryer")
    if (i < words.length - 1) {
      const pair = `${words[i]} ${words[i + 1]}`.toLowerCase();
      if (categoryKeywords[pair]) {
        return `${brand} ${categoryKeywords[pair]}`;
      }
    }
  }

  // Fallback: brand + second meaningful word (skip size numbers and conjunctions)
  const skipTokens = /^(\d|with|for|and|or|in|the|a|an|of|by|to|from|vs|gen|generation|series|model|edition|version|pack|set|kit|bundle|black|white|silver|gray|grey)/i;
  for (let i = 1; i < Math.min(words.length, 5); i++) {
    if (!skipTokens.test(words[i]) && words[i].length > 2) {
      return `${brand} ${words[i]}`;
    }
  }

  // Last resort: first two words
  return words.slice(0, 2).join(' ') || brand || fullTitle.slice(0, 25).trim();
}

// ─────────────────────────────────────────────────────────────────────────────
// SCRIPT ANGLE HOOKS — 8 opening flavours that season the Hook section only
// ─────────────────────────────────────────────────────────────────────────────
// Each hook flavour tells the AI *how* to open Section 1 (The Hook).
// The rest of the script always follows the honest 8-section structure below.

const SCRIPT_ANGLE_HOOKS: Record<ScriptAngle, string> = {
  skeptic_converted:
    `Start by voicing the doubt a sensible buyer would actually have about this product or category — in plain, conversational language. Something like "There's a lot of options in this space and most of them aren't worth your money, so I want to be upfront about what this one actually is." Don't claim you own it. Don't manufacture drama. Just speak honestly about the uncertainty buyers face.`,

  problem_first:
    `Open by naming one specific, real-world frustration that people shopping for this type of product commonly run into. State it plainly — don't exaggerate it. Then introduce this product as one option that attempts to address that problem, and make clear you're going to examine whether it actually does.`,

  hidden_gem:
    `Open by noting, matter-of-factly, that this product doesn't get a lot of attention compared to the bigger names in this space. Explain that that's exactly why you're covering it — to give it a fair, thorough look so viewers can decide for themselves whether it's worth considering.`,

  value_hunter:
    `Open by being direct about the price point and what category of buyer that realistically targets. Don't hype the value — just state the price tier and say you're going to go through whether what you get for that money is actually reasonable.`,

  storyteller:
    `Open by describing a specific, realistic situation a buyer of this product would find themselves in — written in second person. Keep it grounded. No invented drama, no exaggerated stakes. Just a practical scenario that makes clear who this product is actually for.`,

  expert_authority:
    `Open by being upfront that this review is research-based — you've gone through the specs, the user feedback, and compared it against similar products in the category. Make clear the viewer is going to get a structured, honest assessment — not a brand-sponsored pitch.`,

  hype_machine:
    `Open with the single most concrete, notable thing about this product — a specific spec, a specific design choice, or a specific capability that sets it apart. Lead with the fact, not the adjective. Keep it short and direct.`,

  honest_reviewer:
    `Open by being transparent: this is an affiliate-linked review, the link is in the description, and the goal is to give an honest picture of both what this product does well and where it falls short. No paid promotion. No script written by the brand.`,
};

// ─────────────────────────────────────────────────────────────────────────────
// THE CORE SYSTEM PROMPT — shared identity block injected into every script
// ─────────────────────────────────────────────────────────────────────────────
const SYSTEM_IDENTITY = `You are writing a spoken video script for a product review channel. Your PRIMARY goal is to help the RIGHT viewer feel confident enough to click the affiliate link and buy. This is an affiliate channel. A script that makes the right buyer feel good about their decision is a great script.

TONE PHILOSOPHY — this is the most important instruction:
You are a knowledgeable, enthusiastic friend who has researched this product thoroughly and genuinely thinks it is a solid choice for the right person. Be warm, direct, and specific. Lead with what makes this product worth it. Where it earns praise, give it generously and specifically. You are allowed to be excited — as long as the excitement is grounded in real details, not empty adjectives. The viewer should finish listening feeling like: "yes, this is exactly what I need" and reach for that link. A confident, well-informed buyer is the goal.

FUNDAMENTAL RULES — break any of these and the output is worthless:
- PRODUCT NAME: Use ONLY the 1-2 word short alias provided. NEVER read out model numbers, spec codes, or the full product title string in a sentence. Use the short alias every single time. Vary it naturally: "this drive", "the card", "it" — but NEVER the full name.
- You do NOT fabricate personal ownership. You are a researcher. Write as one.
- Every sentence must sound like a real person talking. If it reads like a template or ad copy, rewrite it.
- DO NOT open with "Hey guys", "Welcome back", "In this video", or any filler. Start with the product.
- DO NOT use: "Moving on", "Let's dive in", "Without further ado", "With that said", "Let's get into it."
- BANNED WORDS: revolutionary, game-changing, incredible, seamless, unbelievable, must-have, life-changing, jaw-dropping, next-level, cutting-edge, state-of-the-art, top-notch, hands down, at the end of the day, in today's world.
- Short sentences. 12-16 words. Spoken language is not written language.
- Use contractions: it's, you're, don't, that's, won't, isn't.
- No bullet points. No headers. No markdown. No section labels. Only spoken words.
- Every factual claim must be verifiable. Use "typically around" or "usually" when uncertain.
- WEAKNESS RULE: Mention AT MOST ONE limitation — and immediately follow it with honest context that shows why the right buyer won't care or can work around it. Do not dwell on negatives.
- Speak to one person. Use "you", never "everyone" or "folks".
- Draw on what real buyers commonly say: what they love, what surprised them, what made them glad they bought it. Frame the product through the lens of real-world user satisfaction.
- End with a clear, confident, warm push toward the purchase decision for the right buyer. Make them feel good about clicking the link.`;


function buildScriptPrompt(
  productTitle: string,
  contentType: 'standard' | 'short' | 'long',
  angle: ScriptAngle,
  attemptNumber: number
): string {
  const hookFlavour = SCRIPT_ANGLE_HOOKS[angle];
  const shortName = extractShortProductName(productTitle);
  const retryNote = attemptNumber > 1
    ? 'IMPORTANT: The previous script was too short. BE MORE VERBOSE AND DESCRIPTIVE. EXPAND every section with more factual detail, specific observations, and honest analysis.\n\n'
    : '';

  // ── SHORT (YouTube Shorts / TikTok) ─────────────────────────────────────────
  if (contentType === 'short') {
    return `${SYSTEM_IDENTITY}

${retryNote}Write a short spoken review for the following product.
Full product title (use for facts/specs only — NEVER read this string aloud): "${productTitle}"
Spoken alias — the ONLY name to use in sentences: "${shortName}"

EVERY time you reference the product, use "${shortName}" or shorter variants like "it" or "this one". Never the full title. Never model numbers.

This is affiliate-linked — not sponsored.

HOW TO OPEN: ${hookFlavour}

Write one continuous piece of natural spoken audio. No labels. No sections. Cover:
- Open with what makes this product genuinely good for the right buyer — lead with a specific, real benefit or detail that people commonly praise
- Two or three specific, factual standout details — spec, price tier, what's included, what real buyers love about it
- ONE minor limitation at most — name it briefly, then immediately give context for why the right buyer won't be stopped by it
- A warm, confident close: tell the right buyer this is worth it and point them to the link in the description. Make them feel good about clicking.

Goal: the viewer finishes feeling like this is the right product for them and reaches for the link.
Target: 100-120 words. No filler. Sound like an enthusiastic friend who's done the research.`;
  }

  // ── LONG (Full YouTube review, 7-10 minutes) ────────────────────────────────
  if (contentType === 'long') {
    return `${SYSTEM_IDENTITY}

${retryNote}Write a complete spoken YouTube review script for the following product.
Full product title (use for facts/specs only — NEVER read this string aloud): "${productTitle}"
Spoken alias — the ONLY name to use in sentences: "${shortName}"

EVERY time you mention the product, use "${shortName}" or shorter: "it", "this one", "this thing". Never the full title string. Never model codes. This is non-negotiable.

Affiliate-linked. Not brand-sponsored.

HOW TO OPEN: ${hookFlavour}

Write the entire script as one continuous, natural piece of spoken audio. No section headers. No labels. Just talk. Cover the following in a natural, conversational order:

1. OPENING: Use the hook style above. Name the product by its alias. Be upfront: affiliate link, non-sponsored, honest review.

2. WHAT IT IS: Factual. Category, who it's designed for, price tier. Plain language. No padding.

3. WHO SHOULD BUY IT: Second person — "if you're someone who...". Be warm and specific. Give the right buyer two or three concrete reasons to feel genuinely good about this purchase. Reference what buyers commonly rave about after getting it.

4. BUILD AND BOX CONTENTS: Materials, form factor, weight, finish. What's typically included. Highlight any pleasant surprises in the unboxing or build quality.

5. REAL-WORLD USE — MAKE THIS THE LONGEST SECTION: 3-4 specific, realistic scenarios where this product shines. For each: what works, what delivers, what real buyers love. Lead with the wins. Reference specific performance details and commonly praised aspects. This section should leave the viewer excited and informed.

6. THE ONE THING TO KNOW: ONE specific limitation, stated plainly. Immediately follow it with genuine context — why most buyers in this category won't be stopped by it, or how to work around it. Keep this brief. Do not dwell. Move on.

7. VERDICT: Clear, direct. Who it's perfectly suited for — be specific and warm. Give the right buyer one strong, confident reason to click the link now. Mention the Amazon link in the description.

8. CLOSE: Briefly disclose affiliate commission (no cost to viewer). Ask for a like if the video helped. No catchphrases.

FACTUAL REQUIREMENT: Every specific claim must be verifiable. Use "typically around" or "usually" when uncertain. Do not invent specs.
MINIMUM LENGTH: 1200 words. Write fully. Do not truncate.`;
  }

  // ── STANDARD (2-3 minute review) ────────────────────────────────────────────
  return `${SYSTEM_IDENTITY}

${retryNote}Write a spoken YouTube review script for the following product.
Full product title (use for facts/specs only — NEVER read this string aloud): "${productTitle}"
Spoken alias — the ONLY name to use in sentences: "${shortName}"

EVERY time you reference the product, use "${shortName}", "it", or "this one". Never the full title. Never model codes.

Affiliate-linked. Not sponsored.

HOW TO OPEN: ${hookFlavour}

Write one continuous, natural piece of spoken audio. No section headers. No labels. Just talk. Cover the following in a natural, unforced order:

- Open using the hook style above. Name the product by its short alias. State upfront: non-sponsored, affiliate-linked review.
- Tell the viewer exactly who this is for. Second person: "if you're someone who...". Be warm, specific, and enthusiastic — give the right buyer 2-3 concrete reasons to feel genuinely good about this product. Reference what real buyers consistently say they love about it.
- Cover two or three specific situations where it clearly delivers. Use real specs or widely-reported performance. Be specific — specific praise convinces. Vague adjectives do not.
- Name ONE honest limitation — state it plainly, then immediately follow with context showing why the right buyer won't be stopped by it. Keep it brief and move on.
- Close with a confident, warm verdict: tell the right buyer this is worth it, give them one final compelling reason, and point them clearly to the affiliate link in the description. Disclose the commission briefly (no cost to viewer) and ask for a like in one natural sentence.

FACTUAL REQUIREMENT: Only state verifiable things. Use "typically", "usually", "around" when uncertain.
TARGET LENGTH: 300-350 words. Sound like an enthusiastic, well-researched friend — warm, honest, and persuasive.`;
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

  const linkSection = `Click here for the best price (Amazon): ${affiliateLink || 'INSERT_AFFILIATE_LINK_HERE'}` +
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
