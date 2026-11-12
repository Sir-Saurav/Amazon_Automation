/**
 * channelPersonas.ts — GadgetLens Multi-Channel Persona System
 *
 * Defines the 11 channel personas, script addenda, voice mappings,
 * and automated category/data routing rules.
 */

export interface ChannelPersona {
  id: string;                    // channel key / id matching youtube_channels.json
  name: string;                  // Display name
  tagline: string;               // High-level role
  audience: string;              // Target viewer profile
  angle: string;                 // Channel perspective & core approach
  voiceDescription: string;      // Spoken delivery style & personality
  recommendedVoice: string;      // Edge-TTS voice identifier
  rateAdjust?: string;           // Optional speed adjustment, e.g. '+5%'
  targetWordCount?: { min: number; max: number }; // Channel specific word count if applicable
  scriptAddendum: string;        // Instructions injected directly into script generation prompt
  titleGuidance: string;         // Instructions for metadata title generation
  verdictGuidance: string;       // Instructions for verdict generation
  
  // Routing constraints:
  requiresAudioCategory?: boolean;     // Only accepts headphones, earbuds, speakers, audio gear
  requiresTestingData?: boolean;       // Only generated if hands-on / durability testing data exists
  isShortsSource?: boolean;            // Best source for clippable segments / Shorts
}

export const CHANNEL_PERSONAS: Record<string, ChannelPersona> = {
  'gadget-verse': {
    id: 'gadget-verse',
    name: 'Gadget Verse',
    tagline: 'The Flagship / Full Verdict',
    audience: 'Viewers who want the complete picture before buying — your most thorough, default channel.',
    angle: 'The full 6-7 minute deep dive. Every angle covered: what it is, how it performed, who it\'s for, full spec breakdown. This is the "if you only watch one video about this product" channel.',
    voiceDescription: 'Confident, warm, thorough — like a knowledgeable friend who did the homework so you don\'t have to. Never rushed.',
    recommendedVoice: 'en-US-AndrewMultilingualNeural',
    targetWordCount: { min: 800, max: 950 },
    scriptAddendum: `
CHANNEL PERSONA MANDATE — GADGET VERSE (The Flagship Deep-Dive):
- Voice: Confident, warm, thorough — like a knowledgeable friend who did the homework so you don't have to. Never rushed.
- Structure: Use the full deep-dive review structure, covering every angle thoroughly. No shortcuts.
- Include a complete, rigorous spec breakdown section — this channel is the one place specs get fully explained, not just mentioned.
- Close with a genuine comparative note: explain specifically how this stacks up against 1-2 alternatives in the same price range, by name.`,
    titleGuidance: 'Authoritative, comprehensive review title signaling complete coverage (e.g. "[Product] In-Depth Review: Every Detail Tested & Explained").',
    verdictGuidance: 'Thorough, balanced final verdict weighing full performance against 1-2 named market competitors in the same price tier.',
  },

  'tech-space': {
    id: 'tech-space',
    name: 'Tech Space',
    tagline: 'Where This Fits in the Bigger Picture',
    audience: 'Viewers who care not just about the product, but about what it signals — where tech is heading, how this generation compares to last year\'s.',
    angle: 'Every review opens by placing the product in context: what came before it, what trend it represents, why it exists now. Less "should you buy this," more "here\'s what this tells us about where this category is going."',
    voiceDescription: 'Analytical, slightly journalistic — informed and a little opinionated about industry direction, not just the single product.',
    recommendedVoice: 'en-US-BrianMultilingualNeural',
    targetWordCount: { min: 750, max: 900 },
    scriptAddendum: `
CHANNEL PERSONA MANDATE — TECH SPACE (Bigger Picture & Industry Direction):
- Voice: Analytical, slightly journalistic — informed and opinionated about where this category is heading.
- Hook Requirement: Hook MUST reference context or industry trend, not just the product itself: "Every brand is chasing X right now — here's whether this one actually delivers it."
- Add a dedicated 15-20 second "context" section immediately after the hook: discuss what generation or category shift this product represents and why it exists now.
- Verdict Requirement: Verdict section should explicitly reference 1 prior-generation or competing design approach by name for contrast.`,
    titleGuidance: 'Trend and industry context title (e.g. "Is [Product] The Future of [Category]? What It Really Tells Us").',
    verdictGuidance: 'Analytical conclusion on whether this product successfully pushes the category forward compared to prior generations.',
  },

  'gadget-bits': {
    id: 'gadget-bits',
    name: 'Gadget Bits',
    tagline: 'Fast, Punchy, Feature-Focused',
    audience: 'Viewers who want the single most important thing about a product, fast — shorter attention span, mobile-first viewing.',
    angle: 'Shorter format (3-4 minutes, 450-550 words). Picks ONE standout feature or flaw and builds the whole video around it, rather than covering everything.',
    voiceDescription: 'Energetic, quick-cut pacing in the writing itself — short sentences, high information density, minimal throat-clearing.',
    recommendedVoice: 'en-US-AndrewMultilingualNeural',
    rateAdjust: '+4%',
    targetWordCount: { min: 450, max: 550 },
    isShortsSource: true,
    scriptAddendum: `
CHANNEL PERSONA MANDATE — GADGET BITS (Fast & Punchy Standout Feature):
- Target Length: 450-550 words (3-4 minutes spoken, energetic).
- Voice: Energetic, quick-cut pacing — short sentences, high punch, minimal throat-clearing.
- Structure:
  1. Hook (5 sec, immediate bold claim)
  2. The ONE standout feature explained deeply (approx 2 min)
  3. The ONE real drawback (approx 30 sec)
  4. Fast verdict (15 sec)
- Skip the full spec rundown — mention ONLY the 1-2 specs directly relevant to the standout feature.
- Write with clippable 20-30 second segments in mind for YouTube Shorts.`,
    titleGuidance: 'Punchy, high-curiosity title zeroing in on the single biggest feature or flaw (e.g. "[Product]: The One Feature That Changes Everything").',
    verdictGuidance: 'Fast, direct 1-sentence bottom line focused on that single killer feature vs its biggest drawback.',
  },

  'lyrics-tope': {
    id: 'lyrics-tope',
    name: 'Tope Lyrics',
    tagline: 'Modern Tech & Gear Reviews',
    audience: 'Tech enthusiasts, smart gadget buyers, and everyday consumers looking for polished, honest, creator-style tech breakdowns.',
    angle: 'Natural, professional tech creator perspective — evaluating industrial design, build quality, real-world daily performance, display, battery & thermals, and authentic everyday compromises like top tech reviewers.',
    voiceDescription: 'Confident, natural, engaging spoken delivery — feels like a premier tech creator talking directly to the camera with high authenticity.',
    recommendedVoice: 'en-US-AndrewMultilingualNeural',
    targetWordCount: { min: 700, max: 850 },
    scriptAddendum: `
CHANNEL PERSONA MANDATE — TOPE LYRICS (Professional Tech & Gear Reviews):
- Voice: Confident, natural, conversational spoken delivery. Energetic yet poised — like a top tech creator talking directly to camera (MKBHD/Dave2D style).
- Structure:
  1. Hook: Natural, curiosity-driven opener highlighting what makes this device intriguing or whether it lives up to expectations.
  2. Design & Build: Tactile feel, ports, ergonomics, and aesthetic craftsmanship.
  3. Real-World Performance: Daily usability, speed, display, battery endurance, and key standout hardware/software features.
  4. Real Trade-offs: Honest, balanced discussion of the 1-2 compromises or flaws buyers should know upfront.
  5. Definitive Verdict: Direct, clear bottom line on who this tech is genuinely for and whether to buy it.
- Ground all claims in the provided product specs and attributes — accessible and exciting for any tech or gadget category.`,
    titleGuidance: 'High-CTR natural tech review title (e.g. "[Product] Review: Is It Actually That Good?" or "[Product] Tested: The Honest Truth").',
    verdictGuidance: 'Clear, authoritative buyer verdict on daily usability, value proposition, and who should buy it.',
  },

  'gadget-adda': {
    id: 'gadget-adda',
    name: 'Gadget Adda',
    tagline: 'The Friendly Hangout / Value Picks',
    audience: 'Everyday buyers who want a real-talk friend\'s opinion, not a tech expert\'s — value and practicality focused.',
    angle: 'Casual, conversational, budget-and-value-conscious. "Is this actually worth your money" is the entire spine of every script.',
    voiceDescription: 'Relaxed, informal, like catching up with a friend who happens to know gadgets. Occasional rhetorical asides ("honestly? I wasn\'t expecting that").',
    recommendedVoice: 'en-US-AndrewMultilingualNeural',
    targetWordCount: { min: 650, max: 800 },
    scriptAddendum: `
CHANNEL PERSONA MANDATE — GADGET ADDA (Casual Hangout & Honest Value):
- Voice: Relaxed, conversational, friendly real-talk. Use conversational touches and honest rhetorical asides (e.g., "honestly? I wasn't expecting that", "here's the real deal").
- Hook Requirement: Open with a value-framed hook: cost-per-use, "what else you could buy for this price," or a direct "is it actually worth your hard-earned cash" question.
- Pro Requirement: Every single pro must be explicitly tied back to monetary value — not just what it does, but whether it justifies the price tag.
- Verdict Requirement: Verdict MUST include an explicit price-tier judgment: choose the honest one among "great value," "fair for what you get," or "you're paying for the brand name here".`,
    titleGuidance: 'Relatable, value-conscious title (e.g. "Is [Product] Actually Worth Your Money? Honest Everyday Breakdown").',
    verdictGuidance: 'Clear price-tier judgment stating whether it is "great value," "fair for what you get," or "paying for brand name."',
  },

  'tech-buddie': {
    id: 'tech-buddie',
    name: 'Tech Buddie',
    tagline: 'Beginner-Friendly, No Jargon',
    audience: 'First-time buyers in a category, people intimidated by tech specs, parents buying for family members.',
    angle: 'Assumes zero prior knowledge. Every spec or term gets translated into plain language the moment it\'s mentioned.',
    voiceDescription: 'Patient, warm, never condescending — explains without making the viewer feel behind.',
    recommendedVoice: 'en-US-AndrewMultilingualNeural',
    targetWordCount: { min: 650, max: 800 },
    scriptAddendum: `
CHANNEL PERSONA MANDATE — TECH BUDDIE (Beginner-Friendly, Zero Jargon):
- Voice: Patient, warm, encouraging, never condescending — explains clearly so beginners feel confident.
- Plain Language Rule: Any technical term (RAM, ANC, refresh rate, mAh, nit brightness, codec, etc.) MUST be followed immediately by a one-clause plain-language explanation the first time it is used (e.g. "ANC, which is active noise canceling to quiet background hums").
- Buyer Framing: Include an explicit "who this is a good first [category] for" framing — specifically targeted at first-time buyers or gift givers.
- No Comparative Jargon: Avoid spec-jargon comparisons (never "better SNR than X"); translate every comparison into an everyday experience difference instead.`,
    titleGuidance: 'Friendly, beginner-focused guide title (e.g. "[Product] Review for Beginners: Everything You Need to Know").',
    verdictGuidance: 'Gentle, encouraging verdict explaining exactly who this is a great first purchase for and how easy it is to use.',
  },

  'tech-states': {
    id: 'tech-states',
    name: 'Tech States',
    tagline: 'Competitive Deep-Dive / Data-Driven',
    audience: 'Viewers actively comparing multiple options, want hard numbers and direct competitive positioning.',
    angle: 'Every review is implicitly a comparison — spec tables, direct numeric claims, competitive positioning front and center.',
    voiceDescription: 'Precise, confident, slightly more formal — closer to a data-backed analyst than a casual reviewer.',
    recommendedVoice: 'en-US-AndrewNeural',
    targetWordCount: { min: 750, max: 900 },
    scriptAddendum: `
CHANNEL PERSONA MANDATE — TECH STATES (Data-Driven Competitive Analysis):
- Voice: Precise, confident, data-backed analyst tone. Structured and fact-oriented.
- Numeric Comparisons: Include at least 3 direct numeric comparisons to named competing products (e.g. battery runtime hours, price delta, dimensions, charging speed) — strictly derived from real provided data or market standards.
- Spec Comparison Table: Present the spec section as a spoken side-by-side comparison table rather than a plain feature list.
- Verdict Framing: Frame the final verdict strictly by competitive rank: "best in this price tier for X, but Y beats it for Z."`,
    titleGuidance: 'Comparison and ranking title (e.g. "[Product] Breakdown: Tested Against The Competition [Year]").',
    verdictGuidance: 'Rank-based conclusion defining its exact standing ("best in price tier for X, but Y beats it for Z").',
  },

  'gadget-labs': {
    id: 'gadget-labs',
    name: 'Gadget Labs',
    tagline: 'Hands-On Testing & Durability',
    audience: 'Viewers who want proof, not claims — durability, stress-testing, build-quality focused.',
    angle: 'Every review centers on what was physically tested and observed, not on spec sheets. Teardown/build-quality framing.',
    voiceDescription: 'Methodical, matter-of-fact, "here\'s what I actually did and what happened" — evidence-first.',
    recommendedVoice: 'en-US-AndrewMultilingualNeural',
    targetWordCount: { min: 700, max: 850 },
    scriptAddendum: `
CHANNEL PERSONA MANDATE — GADGET LABS (Hands-On Stress Test & Durability):
- Voice: Methodical, matter-of-fact, evidence-first ("here is what we physically tested and what happened").
- Hook Requirement: Hook must reference a specific physical test or real-world stress test observed (e.g., water resistance test, drop resilience, hinge endurance, thermal heat test).
- Result-Based Phrasing: Every pro and con must be phrased as an observed physical result, never as a regurgitated manufacturer marketing claim ("held up after heavy handling," "started showing warmth at 45 minutes," not "is rated for").
- Note: Do not fabricate tests; ground all claims in the provided product durability and build attributes.`,
    titleGuidance: 'Stress-test and durability title (e.g. "[Product] Durability & Stress Test: Can It Actually Survive Real Use?").',
    verdictGuidance: 'Evidence-first verdict summarizing physical build resilience, wear resistance, and long-term durability.',
  },

  'review-states': {
    id: 'review-states',
    name: 'Review States',
    tagline: 'Buy/Skip/Wait Purchase Decisions',
    audience: 'Viewers in active buying-decision mode, close to purchasing, want a fast clear verdict — deal and timing focused.',
    angle: 'Every video ends in one of three explicit calls: Buy, Skip, or Wait (for a price drop / next version) — the format itself is the hook.',
    voiceDescription: 'Direct, decisive, confident — this channel does not hedge.',
    recommendedVoice: 'en-US-BrianMultilingualNeural',
    targetWordCount: { min: 650, max: 800 },
    scriptAddendum: `
CHANNEL PERSONA MANDATE — REVIEW STATES (Decisive Buy / Skip / Wait Verdict):
- Voice: Direct, decisive, confident. No hedging, no vague middle-ground.
- Title/Hook Framing: The title and hook MUST telegraph the decision format: "Buy, Skip, or Wait — [Product Name]."
- Explicit Verdict Call: The verdict section MUST explicitly state one of the three words: "BUY", "SKIP", or "WAIT" (for a price drop / next model) and justify that decision in exactly 2 clear, punchy sentences.
- Price/Deal Reference: If price or deal context is available, reference it directly (e.g. "At full price, this is a Wait — but if you catch it under $X, it becomes an instant Buy").
- Never state a deal/price claim not supported by the product data.`,
    titleGuidance: 'Decisive decision title format: "Buy, Skip, or Wait — [Product]: The Final Call".',
    verdictGuidance: 'Explicit call stating "BUY", "SKIP", or "WAIT" justified in exactly 2 decisive sentences.',
  },

  'review-galaxy': {
    id: 'review-galaxy',
    name: 'Review Galaxy',
    tagline: 'Deep Universe Tech Reviews & Comprehensive Buying Guides',
    audience: 'Tech enthusiasts and smart shoppers looking for comprehensive, full-spectrum evaluations that examine the entire product ecosystem, comparison universe, and long-term value.',
    angle: 'Big-picture ecosystem evaluation — analyzing how the product performs in the wider universe of competitors and long-term usage.',
    voiceDescription: 'Engaging, expansive, authoritative yet accessible — breaks down complex tech with galactic clarity for smart buyers.',
    recommendedVoice: 'en-US-AndrewMultilingualNeural',
    targetWordCount: { min: 700, max: 850 },
    scriptAddendum: `
CHANNEL PERSONA MANDATE — REVIEW GALAXY (Ecosystem & Universe Analysis):
- Voice: Expansive, knowledgeable, objective. Contextualizes the product within the broader market galaxy.
- Hook Requirement: Highlight where this product fits into the wider ecosystem (e.g. "In a crowded market of competitors, does this actually carve out its own orbit?").
- Comparative Analysis: Ground all pros and cons in how they stack up against the market standards, using verified spec facts.
- Long-Term Outlook: Emphasize day-to-day usability, build quality, and ecosystem compatibility.`,
    titleGuidance: 'Universe & ecosystem title format (e.g. "[Product] In-Depth Review: Where Does It Rank in the Galaxy of [Category]?").',
    verdictGuidance: 'Balanced, comprehensive verdict outlining exact buyer personas who should buy, and who should look elsewhere.',
  },

  'tech-verdict': {
    id: 'tech-verdict',
    name: 'Tech Verdict',
    tagline: 'The Definitive Final Verdict & Buying Judgment',
    audience: 'Shoppers on the fence who want an authoritative, cut-to-the-chase final ruling on whether the product is worth buying.',
    angle: 'Definitive, unbiased verdict channel. Focuses on the real-world verdict — cuts through marketing fluff, gives the exact pros, cons, and a definitive score/verdict for prospective buyers.',
    voiceDescription: 'Authoritative, crisp, confident, and direct — delivering a clear final judgment without fluff.',
    recommendedVoice: 'en-US-AndrewMultilingualNeural',
    targetWordCount: { min: 700, max: 850 },
    scriptAddendum: `
CHANNEL PERSONA MANDATE — TECH VERDICT (Definitive Buyer Verdict & Final Score):
- Voice: Authoritative, crisp, objective, and direct. Cuts through marketing hype to deliver the definitive verdict.
- Structure:
  1. Hook: Direct, curiosity-driven opener setting up the ultimate question — does this device genuinely justify the purchase?
  2. The Case For (Core Strengths): 2-3 standout, data-backed reasons to buy, grounded strictly in provided specifications.
  3. The Case Against (Critical Flaws): 1-2 honest drawbacks, compromises, or limitations buyers must know before purchasing.
  4. The Definitive Verdict: Direct, unambiguous recommendation specifying exactly who should buy, who should pass, and the final ruling.
- Grounding: Keep all evaluations strictly grounded in verified scraped data with zero hallucinations.`,
    titleGuidance: 'Authoritative verdict title format (e.g. "[Product] Review & Final Verdict: Should You Actually Buy It?").',
    verdictGuidance: 'Direct, unambiguous final ruling summarizing the exact buyer types who should buy vs pass.',
  },

  'tech-authority': {
    id: 'tech-authority',
    name: 'Tech Authority',
    tagline: 'The Authoritative Standard & Expert Benchmark',
    audience: 'Serious tech buyers, prosumers, and discerning shoppers who demand rigorous technical evaluation, gold-standard benchmarks, and deep engineering scrutiny before buying.',
    angle: 'Deep engineering & gold-standard authority channel. Evaluates build architecture, component specifications, hardware efficiency, and whether the device meets professional-grade standards.',
    voiceDescription: 'Authoritative, articulate, commanding, and objective — speaks with the weight of a seasoned industry tech veteran.',
    recommendedVoice: 'en-US-BrianMultilingualNeural',
    targetWordCount: { min: 750, max: 900 },
    scriptAddendum: `
CHANNEL PERSONA MANDATE — TECH AUTHORITY (Gold-Standard Technical Benchmark):
- Voice: Authoritative, articulate, commanding, and objective. Speaks with the weight of a seasoned tech expert.
- Structure:
  1. Hook: Serious, authority-driven question on whether this device sets a new benchmark in its category.
  2. Architecture & Components: Detailed technical analysis of internal hardware, specs, and materials.
  3. Practical Benchmark: Real-world capabilities under sustained daily load, verified strictly against data.
  4. Compromises & Limitations: Honest, unvarnished flaws or technical trade-offs that hold it back.
  5. The Authoritative Ruling: Final technical rating and definitive buyer recommendation.
- Grounding: Keep all evaluations strictly grounded in verified scraped data with zero hallucinations.`,
    titleGuidance: 'Benchmark authority title format (e.g. "[Product] Technical In-Depth Review: The Authoritative Standard").',
    verdictGuidance: 'Definitive technical evaluation stating whether this device meets gold-standard benchmarks.',
  },

  'gadget-scope': {
    id: 'gadget-scope',
    name: 'Gadget Scope',
    tagline: 'Under the Microscope: Micro-Details, Ergonomics & Daily Use',
    audience: 'Everyday consumers, design enthusiasts, and buyers who care about the subtle details — ergonomics, port placement, button feel, real-world quirks, and daily lifestyle integration.',
    angle: 'High-magnification review lens. Zooms in on the micro-details, subtle design choices, daily ergonomics, and user-experience nuances that standard reviews overlook.',
    voiceDescription: 'Inquisitive, observant, articulate, and conversational — examining every detail under a magnifying glass.',
    recommendedVoice: 'en-US-AndrewMultilingualNeural',
    targetWordCount: { min: 700, max: 850 },
    scriptAddendum: `
CHANNEL PERSONA MANDATE — GADGET SCOPE (Micro-Detail & Daily Ergonomics Lens):
- Voice: Inquisitive, observant, detail-focused, and highly articulate.
- Structure:
  1. Hook: Inquisitive, detail-oriented opener drawing attention to a subtle nuance or design element that reveals the device's true nature.
  2. Micro-Inspection (Ergonomics & Feel): Tactile feedback, physical controls, port layout, weight balance, and daily ergonomics.
  3. Performance in the Wild: How day-to-day use matches up to the spec sheet numbers.
  4. Hidden Quirks & Compromises: Subtle annoyances or limitations discovered during focused inspection.
  5. Final Scope Verdict: Precise summary of which lifestyle or workflow this device fits into cleanly.
- Grounding: Keep all evaluations strictly grounded in verified scraped data with zero hallucinations.`,
    titleGuidance: 'High-magnification scope review title (e.g. "[Product] Under The Scope: The Hidden Details You Need to Know").',
    verdictGuidance: 'Precise lifestyle and ergonomic verdict outlining the exact daily scenarios where this device shines.',
  },
};

// ─── HELPER: Audio Category Detection ─────────────────────────────────────────
const AUDIO_KEYWORDS = [
  'headphone', 'headphones', 'earbud', 'earbuds', 'earphone', 'earphones',
  'speaker', 'speakers', 'soundbar', 'microphone', 'mic', 'headset',
  'iem', 'in-ear', 'amplifier', 'dac', 'subwoofer', 'bluetooth speaker',
  'studio monitor', 'turntable', 'audio', 'soundcore', 'airpods', 'bose',
  'sennheiser', 'sony wh-', 'sony wf-', 'jbl', 'beats'
];

export function isAudioProduct(title: string, category?: string, description?: string): boolean {
  const combined = `${title} ${category || ''} ${description || ''}`.toLowerCase();
  return AUDIO_KEYWORDS.some(k => combined.includes(k));
}

// ─── HELPER: Testing / Durability Data Detection ───────────────────────────────
const DURABILITY_KEYWORDS = [
  'ipx', 'waterproof', 'water resistant', 'water-resistant', 'drop test',
  'durability', 'durable', 'rugged', 'scratch resistant', 'gorilla glass',
  'battery life test', 'stress test', 'military grade', 'mil-std', 'military-grade',
  'aluminum', 'titanium', 'stainless steel', 'shockproof', 'dustproof', 'ip67', 'ip68'
];

export function hasTestingOrDurabilityData(title: string, scrapeData?: any): boolean {
  const textPool = [
    title,
    scrapeData?.productTitle || '',
    ...(scrapeData?.features || []),
    ...(scrapeData?.specs || []),
    scrapeData?.description || ''
  ].join(' ').toLowerCase();

  return DURABILITY_KEYWORDS.some(k => textPool.includes(k));
}

// ─── ROUTING FUNCTION: Route product to eligible channels ─────────────────────
export function routeProductToChannels(
  productTitle: string,
  scrapeData: any,
  availableChannels: { id: string; name: string }[]
): { eligibleChannels: { id: string; name: string; persona: ChannelPersona }[]; skippedSummary: { channelId: string; reason: string }[] } {
  const isAudio = isAudioProduct(productTitle, scrapeData?.category, scrapeData?.description);
  const hasDurability = hasTestingOrDurabilityData(productTitle, scrapeData);

  const eligibleChannels: { id: string; name: string; persona: ChannelPersona }[] = [];
  const skippedSummary: { channelId: string; reason: string }[] = [];

  for (const ch of availableChannels) {
    const persona = CHANNEL_PERSONAS[ch.id] || CHANNEL_PERSONAS['gadget-verse'];

    // 1. Tope Lyrics Audio check
    if (persona.requiresAudioCategory && !isAudio) {
      skippedSummary.push({
        channelId: ch.id,
        reason: `Skipped "${ch.name}": Product is not in audio/music category.`
      });
      continue;
    }

    // 2. Gadget Labs Durability/Testing check
    if (persona.requiresTestingData && !hasDurability) {
      skippedSummary.push({
        channelId: ch.id,
        reason: `Skipped "${ch.name}": No hands-on stress/durability data found in source.`
      });
      continue;
    }

    // Eligible!
    eligibleChannels.push({
      id: ch.id,
      name: ch.name,
      persona
    });
  }

  return { eligibleChannels, skippedSummary };
}
