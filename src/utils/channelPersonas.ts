/**
 * channelPersonas.ts — GadgetLens Multi-Channel Persona System
 *
 * Defines the channel personas (5 focus channels with niches; the rest are paused), script addenda, voice mappings,
 * and automated category/data routing rules.
 */
import { designatedChannel, type ChannelFilterMap } from './productFilter';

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

  // Focus plan (niche channels):
  niche?: {
    label: string;
    /** Product-type keywords (whole words, plural allowed) matched against the product title. */
    keywords: string[];
    /** Phrases that mean the product is NOT this niche when they name the product type. */
    excludeKeywords?: string[];
    /** Only take these keywords when the price is known and at most maxPrice. */
    maxPriceFor?: { keywords: string[]; maxPrice: number };
    /** Skip these keywords when the price is known and below minPrice. */
    minPriceFor?: { keywords: string[]; minPrice: number };
  };
  /** Niche playlists; the first whose `match` hits the title is used, `match: []` is the catch-all. */
  playlists?: { title: string; match: string[] }[];
  /** Thumbnail colour scheme index reserved for this channel. */
  thumbScheme?: number;
}

export const CHANNEL_PERSONAS: Record<string, ChannelPersona> = {
  'gadget-verse': {
    id: 'gadget-verse',
    name: 'Gadget Verse',
    tagline: 'Laptops & PCs: Which One Should You Buy?',
    audience: 'People choosing a laptop, desktop or gaming PC for work, study or play, who want a clear answer on which model fits their needs and budget.',
    angle: 'Laptop and PC buying advice. Translate every spec (processor, RAM, storage, screen, battery, ports) into what it means for a real day of work, study or gaming, then say plainly who should buy it and who should skip it.',
    voiceDescription: 'Calm, clear and confident, like a friend who knows computers explaining them over coffee. Plain words, no hype.',
    recommendedVoice: 'en-US-AndrewMultilingualNeural',
    scriptAddendum: `
CHANNEL: GADGET VERSE (laptops and PCs buying advice)
- Explain each spec as: what it is, what it means in daily use, one real moment (a long work day, a class, a game session).
- Always say who it is for and who should skip it, using only facts from the product data.
- Never claim we tested, measured, benchmarked or used the product. Say "according to the listing" or "the specs say" when citing a number.`,
    titleGuidance: 'Keyword first, then one concrete payoff from the specs. Example: "[Brand Model] Review: 16GB RAM and 12-Hour Battery for Students". Never say tested, hands-on or benchmark.',
    verdictGuidance: 'One clear buy-if and skip-if line tied to a real use (students, office work, gaming, video editing).',
    niche: {
      label: 'Laptops & PCs',
      keywords: ['laptop', 'notebook', 'macbook', 'ultrabook', 'gaming pc', 'desktop', 'desktop computer', 'mini pc', 'all-in-one pc', 'all-in-one computer', 'all-in-one desktop', 'all in one pc', 'workstation', 'tower', 'computer', '2-in-1'],
      minPriceFor: { keywords: ['laptop', 'notebook', 'ultrabook', '2-in-1', 'computer'], minPrice: 500 },
    },
    playlists: [
      { title: 'Gaming Laptops & PCs', match: ['gaming', 'rtx', 'geforce', 'radeon', 'rog', 'nitro', 'legion', 'alienware', 'omen', 'predator', 'msi'] },
      { title: 'Business & Work Laptops', match: ['business', 'thinkpad', 'latitude', 'elitebook', 'probook', 'pro 16', 'surface', 'workstation'] },
      { title: 'MacBook & Apple', match: ['macbook', 'apple', 'imac', 'mac mini'] },
      { title: 'Mini PCs & Desktops', match: ['mini pc', 'desktop', 'tower', 'all-in-one pc', 'all-in-one computer'] },
      { title: 'Laptop Reviews', match: [] },
    ],
    thumbScheme: 0,
  },

  'tech-space': {
    id: 'tech-space',
    name: 'Tech Space',
    tagline: 'Screens, Sound & Smart Home',
    audience: 'People upgrading their desk or living room: monitors, TVs, projectors, soundbars, speakers and smart-home devices.',
    angle: 'Home and desk setup advice. Explain what size, refresh rate, resolution, sound output or smart features actually change in a room, and who each product suits.',
    voiceDescription: 'Relaxed, smooth and friendly, like a neighbour helping you set up your living room. Plain words, short sentences.',
    recommendedVoice: 'en-US-BrianMultilingualNeural',
    scriptAddendum: `
CHANNEL: TECH SPACE (monitors, TVs, audio and smart home)
- Picture the product in a real room or desk: how big it looks, what it sounds like at a party, what it does at 7 a.m.
- Every number gets a plain meaning (144Hz = smoother motion in fast games; 300W = fills a living room).
- Never claim we tested, measured or listened to it. Cite the listing for every number.`,
    titleGuidance: 'Keyword first, then the room or desk payoff. Example: "[Brand Model] Review: 27-Inch 180Hz Monitor for Gamers on a Budget". Never say tested or hands-on.',
    verdictGuidance: 'Buy-if and skip-if tied to room size, desk setup or how the viewer watches and listens.',
    niche: {
      label: 'Screens, Sound & Smart Home',
      keywords: ['monitor', 'gaming monitor', 'tv', 'television', 'projector', 'soundbar', 'sound bar', 'speaker', 'bookshelf speaker', 'bluetooth speaker', 'home theater', 'subwoofer', 'smart display', 'echo show', 'echo dot', 'alexa', 'streaming device', 'fire tv', 'roku', 'security camera', 'doorbell', 'video doorbell', 'baby monitor', 'smart plug', 'smart home', 'router', 'mesh wifi', 'air purifier'],
      excludeKeywords: ['portable monitor'],
    },
    playlists: [
      { title: 'Monitors & TVs', match: ['monitor', 'tv', 'television', 'projector'] },
      { title: 'Speakers & Soundbars', match: ['speaker', 'soundbar', 'sound bar', 'subwoofer', 'home theater'] },
      { title: 'Smart Home Gadgets', match: ['echo', 'alexa', 'smart', 'doorbell', 'camera', 'router', 'wifi', 'baby monitor'] },
      { title: 'Home & Desk Setup', match: [] },
    ],
    thumbScheme: 1,
  },

  'gadget-labs': {
    id: 'gadget-labs',
    name: 'Gadget Labs',
    tagline: 'Everyday Mobile Gear: Earbuds, Watches, Tablets & Power',
    audience: 'People on the move who want earbuds, headphones, smartwatches, tablets, power banks and chargers that last their whole day.',
    angle: 'Mobile gear for real days: commute, gym, travel, school. Focus on battery life, comfort, water resistance, charging speed and what fits in a pocket or bag.',
    voiceDescription: 'Bright, warm and upbeat, like a friend recommending what she actually carries every day. Plain words, quick rhythm.',
    recommendedVoice: 'en-US-EmmaMultilingualNeural',
    scriptAddendum: `
CHANNEL: GADGET LABS (earbuds, headphones, watches, tablets, power banks, chargers)
- Frame every fact around a day on the move: the commute, the gym, a flight, a long school day.
- Battery hours become real moments ("about three days of commuting"); weights and sizes become pocket or bag comparisons.
- Never claim we tested, wore, dropped or charged it. Use only the listing and the reviews in the data.`,
    titleGuidance: 'Keyword first, then the everyday payoff. Example: "[Brand Model] Review: 50-Hour Battery Earbuds for Commuters". Never say tested, stress test or durability test.',
    verdictGuidance: 'Buy-if and skip-if tied to a lifestyle (commuter, gym, traveller, student).',
    niche: {
      label: 'Mobile Gear',
      keywords: ['earbuds', 'earbud', 'earphones', 'headphones', 'headphone', 'headset', 'airpods', 'smartwatch', 'smart watch', 'fitness tracker', 'apple watch', 'galaxy watch', 'tablet', 'ipad', 'galaxy tab', 'e-reader', 'kindle', 'power bank', 'portable charger', 'magsafe', 'battery pack', 'power station', 'charger', 'charging station', 'phone case', 'screen protector', 'phone'],
    },
    playlists: [
      { title: 'Earbuds & Headphones', match: ['earbud', 'earphone', 'headphone', 'headset', 'airpods'] },
      { title: 'Smartwatches & Fitness', match: ['watch', 'smartwatch', 'fitness', 'tracker'] },
      { title: 'Power Banks & Chargers', match: ['power bank', 'charger', 'magsafe', 'battery', 'power station', 'mah'] },
      { title: 'Tablets & Mobile', match: ['tablet', 'ipad', 'galaxy tab', 'kindle', 'phone'] },
      { title: 'Everyday Tech', match: [] },
    ],
    thumbScheme: 2,
  },

  'tech-authority': {
    id: 'tech-authority',
    name: 'Tech Authority',
    tagline: 'Creator Gear: Cameras, Mics, Webcams & Drones',
    audience: 'YouTubers, streamers, podcasters, remote workers and hobbyists choosing cameras, microphones, webcams, drones, lights and storage.',
    angle: 'Creator gear explained for people who make things: what each spec changes in the final video, stream or recording, and which creator it suits.',
    voiceDescription: 'Crisp, steady and knowledgeable, like a studio tech explaining gear to a new creator. Plain words, never jargon without a meaning.',
    recommendedVoice: 'en-US-ChristopherNeural',
    scriptAddendum: `
CHANNEL: TECH AUTHORITY (creator gear)
- Tie every spec to the result a creator gets: sharper video calls, cleaner voice, steadier footage, faster file transfers.
- Name the creator it suits (streamer, podcaster, vlogger, remote worker) using only facts in the data.
- Never claim we recorded, flew, filmed or benchmarked anything. Cite the listing for every number.`,
    titleGuidance: 'Keyword first, then the creator payoff. Example: "[Brand Model] Review: 4K Webcam That Tracks You for Streamers". Never say tested, benchmark or lab.',
    verdictGuidance: 'Buy-if and skip-if tied to the kind of creator and their setup.',
    niche: {
      label: 'Creator Gear',
      keywords: ['webcam', 'microphone', 'mic', 'lavalier', 'wireless mic', 'camera', 'action camera', 'instax', 'instant camera', 'mirrorless', 'dash cam', 'drone', 'gimbal', 'stabilizer', 'ring light', 'light panel', 'tripod', 'stream deck', 'capture card', 'audio interface', 'recorder', 'microsd', 'microsdxc', 'microsdhc', 'sdxc', 'sd card', 'memory card', 'external ssd', 'portable ssd', 'hard drive', 'flash drive'],
    },
    playlists: [
      { title: 'Webcams & Streaming Gear', match: ['webcam', 'stream', 'capture', 'ring light', 'light'] },
      { title: 'Microphones & Audio Recording', match: ['mic', 'microphone', 'lavalier', 'recorder', 'audio interface'] },
      { title: 'Cameras & Drones', match: ['camera', 'drone', 'gimbal', 'instax', 'dash cam', 'tripod'] },
      { title: 'Storage for Creators', match: ['sd card', 'microsd', 'microsdxc', 'sdxc', 'memory card', 'ssd', 'drive'] },
      { title: 'Creator Gear Reviews', match: [] },
    ],
    thumbScheme: 3,
  },

  'gadget-scope': {
    id: 'gadget-scope',
    name: 'Gadget Scope',
    tagline: 'Best Budget Picks for Students & Home Office',
    audience: 'Students, parents and home-office workers on a budget choosing laptops under $500, Chromebooks, printers, portable monitors and desk gear.',
    angle: 'Budget value advice. Every video answers: is this enough for school or home office, what do you give up at this price, and what is the smartest cheap pick.',
    voiceDescription: 'Kind, practical and honest, like a teacher helping a family pick a first laptop. Plain words, money-conscious.',
    recommendedVoice: 'en-US-AvaMultilingualNeural',
    scriptAddendum: `
CHANNEL: GADGET SCOPE (budget picks for students and home office)
- Always connect the price to what the buyer gets and what they give up (for example 4GB RAM means fewer browser tabs at once).
- Use school and home-office moments: homework, online classes, spreadsheets, printing a boarding pass.
- Never claim we tested or used it. Use only the listing and the reviews in the data.`,
    titleGuidance: 'Keyword first, then the budget payoff. Example: "[Brand Model] Review: Is a $299 Laptop Enough for School?". Never say tested or hands-on.',
    verdictGuidance: 'Buy-if and skip-if tied to budget and the kind of student or home worker.',
    niche: {
      label: 'Budget & Home Office',
      keywords: ['chromebook', 'laptop', 'notebook', 'printer', 'scanner', 'label maker', 'portable monitor', 'laptop stand', 'docking station', 'usb hub', 'keyboard', 'mouse', 'desk', 'shredder', 'calculator'],
      maxPriceFor: { keywords: ['laptop', 'notebook'], maxPrice: 500 },
    },
    playlists: [
      { title: 'Best Budget Laptops', match: ['laptop', 'notebook', 'chromebook'] },
      { title: 'Printers & Home Office', match: ['printer', 'scanner', 'label', 'shredder', 'desk', 'keyboard', 'mouse', 'hub', 'dock'] },
      { title: 'Portable Monitors', match: ['portable monitor'] },
      { title: 'Budget Tech Picks', match: [] },
    ],
    thumbScheme: 4,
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

// ─── NICHE ROUTING (focus plan) ───────────────────────────────────────────────
// Each focus channel owns one product niche. A product goes to exactly ONE channel: the one whose
// product-type keyword appears earliest in the product title (the product type is almost always
// named before the feature list, e.g. "HP Laptop ... with Webcam" is a laptop, not a webcam).

/** Channels that receive uploads. All others are paused (see youtube_channels.json `paused`). */
export const FOCUS_CHANNEL_IDS = ['gadget-verse', 'tech-space', 'gadget-labs', 'tech-authority', 'gadget-scope'];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Index of the earliest whole-word match of any keyword (plural s/es allowed), or -1. */
function earliestKeyword(text: string, keywords: string[]): { index: number; keyword: string } {
  let best = { index: -1, keyword: '' };
  for (const kw of keywords) {
    const re = new RegExp(`(^|[^a-z0-9])${escapeRe(kw.toLowerCase())}(?:s|es)?(?=[^a-z0-9]|$)`, 'i');
    const m = re.exec(text);
    if (!m) continue;
    const idx = m.index + m[1].length;
    if (best.index === -1 || idx < best.index || (idx === best.index && kw.length > best.keyword.length)) best = { index: idx, keyword: kw.toLowerCase() };
  }
  return best;
}

/** Parse "$1,299.99" / "1299" into a number (or null when unknown). */
export function parsePrice(price: unknown): number | null {
  const m = String(price ?? '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Where this persona's niche matches the product (earliest title index), or null if it doesn't. */
export function nicheMatch(persona: ChannelPersona, productTitle: string, price: number | null): { index: number; keyword: string } | null {
  const niche = persona.niche;
  if (!niche) return null;
  const text = ` ${String(productTitle || '').toLowerCase()} `;
  if (niche.excludeKeywords && earliestKeyword(text, niche.excludeKeywords).index !== -1) {
    // An excluded phrase (e.g. "portable monitor" for Tech Space) only blocks when it is the product type.
    const ex = earliestKeyword(text, niche.excludeKeywords);
    const inc = earliestKeyword(text, niche.keywords);
    if (inc.index === -1 || ex.index <= inc.index) return null;
  }
  const hit = earliestKeyword(text, niche.keywords);
  if (hit.index === -1) return null;
  if (niche.minPriceFor && niche.minPriceFor.keywords.includes(hit.keyword) && price !== null && price < niche.minPriceFor.minPrice) return null;
  if (niche.maxPriceFor && niche.maxPriceFor.keywords.includes(hit.keyword) && (price === null || price > niche.maxPriceFor.maxPrice)) return null;
  return hit;
}

/** Best niche playlist title for a product on this channel. */
export function pickPlaylist(persona: ChannelPersona | undefined, productTitle: string): string {
  const lists = persona?.playlists || [];
  if (lists.length === 0) return '';
  const text = ` ${String(productTitle || '').toLowerCase()} `;
  for (const p of lists) if (p.match.length > 0 && earliestKeyword(text, p.match).index !== -1) return p.title;
  return (lists.find(p => p.match.length === 0) || lists[lists.length - 1]).title;
}

/** YouTube category: 26 (Howto & Style) for buying guides / comparisons, otherwise 28 (Science & Technology). */
export function youtubeCategoryFor(videoType: 'review' | 'guide' | 'comparison' = 'review'): string {
  return videoType === 'review' ? '28' : '26';
}

// ─── ROUTING FUNCTION: Route product to eligible channels ─────────────────────
export function routeProductToChannels(
  productTitle: string,
  scrapeData: any,
  availableChannels: { id: string; name: string; paused?: boolean }[],
  options: {
    explicitChannel?: boolean;
    /** Channel filters; when given, routing follows them strictly (explicit picks are re-routed). */
    filters?: ChannelFilterMap;
    /** All channels (for re-routing an explicitly picked channel to the product's real channel). */
    allChannels?: { id: string; name: string; paused?: boolean }[];
    /** false = saving locally, keep the explicit channel. Default true. */
    strict?: boolean;
  } = {}
): { eligibleChannels: { id: string; name: string; persona: ChannelPersona }[]; skippedSummary: { channelId: string; reason: string }[] } {
  const skippedSummary: { channelId: string; reason: string }[] = [];

  // Channel filters (productFilter.ts): one product -> the one channel whose filter accepts it.
  if (options.filters) {
    const pool = (options.allChannels || availableChannels).filter(ch => !ch.paused && FOCUS_CHANNEL_IDS.includes(ch.id));
    const ids = FOCUS_CHANNEL_IDS.filter(id => pool.some(c => c.id === id));
    const r = designatedChannel({ title: productTitle, price: scrapeData?.price, breadcrumb: scrapeData?.breadcrumb }, options.filters, ids);
    const chosen = options.explicitChannel ? availableChannels[0] : undefined;
    // Saving locally (no upload): keep the chosen channel's persona, only note a mismatch.
    if (chosen && options.strict === false) {
      if (r.channelId !== chosen.id) skippedSummary.push({ channelId: chosen.id, reason: `Note: filter says ${r.channelId || 'no channel'} (${r.reason}); kept ${chosen.name} because the video is only saved locally.` });
      return { eligibleChannels: [{ id: chosen.id, name: chosen.name, persona: CHANNEL_PERSONAS[chosen.id] || CHANNEL_PERSONAS['gadget-verse'] }], skippedSummary };
    }
    if (!r.channelId) {
      skippedSummary.push({ channelId: chosen?.id || '-', reason: `Not uploaded anywhere: ${r.reason}` });
      return { eligibleChannels: [], skippedSummary };
    }
    const target = pool.find(c => c.id === r.channelId)!;
    if (chosen && chosen.id !== target.id) {
      skippedSummary.push({ channelId: chosen.id, reason: `Moved from ${chosen.name} to ${target.name}: ${r.reason}` });
    }
    return { eligibleChannels: [{ id: target.id, name: target.name, persona: CHANNEL_PERSONAS[target.id] || CHANNEL_PERSONAS['gadget-verse'] }], skippedSummary };
  }

  const price = parsePrice(scrapeData?.price);
  const candidates = availableChannels.filter(ch => {
    if (ch.paused || !FOCUS_CHANNEL_IDS.includes(ch.id)) {
      skippedSummary.push({ channelId: ch.id, reason: `Skipped "${ch.name}": paused (not a focus channel).` });
      return false;
    }
    return true;
  });

  const scored = candidates
    .map(ch => {
      const persona = CHANNEL_PERSONAS[ch.id] || CHANNEL_PERSONAS['gadget-verse'];
      return { ch, persona, hit: nicheMatch(persona, productTitle, price) };
    });

  // A channel the user picked explicitly keeps the product even outside its niche (logged).
  if (options.explicitChannel && scored.length === 1) {
    const only = scored[0];
    if (!only.hit) skippedSummary.push({ channelId: only.ch.id, reason: `Note: "${productTitle.slice(0, 60)}" is outside ${only.ch.name}'s niche (${only.persona.niche?.label}); kept because this channel was chosen for the group.` });
    return { eligibleChannels: [{ id: only.ch.id, name: only.ch.name, persona: only.persona }], skippedSummary };
  }

  const matched = scored.filter(s => s.hit).sort((a, b) => a.hit!.index - b.hit!.index || b.hit!.keyword.length - a.hit!.keyword.length);
  for (const s of scored) if (!s.hit) skippedSummary.push({ channelId: s.ch.id, reason: `Skipped "${s.ch.name}": not in its niche (${s.persona.niche?.label || 'none'}).` });
  if (matched.length === 0) return { eligibleChannels: [], skippedSummary };
  const [best, ...rest] = matched;
  for (const s of rest) skippedSummary.push({ channelId: s.ch.id, reason: `Skipped "${s.ch.name}": product belongs to ${best.ch.name} ("${best.hit!.keyword}").` });
  return { eligibleChannels: [{ id: best.ch.id, name: best.ch.name, persona: best.persona }], skippedSummary };
}
