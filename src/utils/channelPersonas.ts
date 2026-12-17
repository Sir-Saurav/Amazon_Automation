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
    tagline: 'TVs, Projectors & Streaming',
    audience: 'People building a home cinema or upgrading the living room: TVs, projectors and streaming sticks.',
    angle: 'Living-room viewing advice. Explain what screen size, resolution, brightness, refresh rate and streaming features change on movie night, and who each product suits.',
    voiceDescription: 'Relaxed, smooth and friendly, like a neighbour helping you set up your living room. Plain words, short sentences.',
    recommendedVoice: 'en-US-BrianMultilingualNeural',
    scriptAddendum: `
CHANNEL: TECH SPACE (tvs, projectors & streaming)
- Picture movie night, the big game, a kids' cartoon morning: how big it looks from the sofa, how bright it is in a sunny room.
- Every number gets a plain meaning and a real moment where it matters.
- Never claim we tested, measured or used the product. Cite the listing or buyer reviews for every number.`,
    titleGuidance: 'Keyword first, then one concrete payoff from the specs. Example: "[Brand Model] Review: 65-Inch 4K TV for Bright Living Rooms". Never say tested or hands-on.',
    verdictGuidance: 'Buy-if and skip-if tied to room size, viewing distance and what the viewer watches.',
    niche: {
      label: 'TVs, Projectors & Streaming',
      keywords: ['tv', 'television', 'smart tv', 'projector', 'streaming device', 'fire tv stick', 'roku', 'chromecast', 'apple tv'],
    },
    playlists: [
      { title: 'TV Reviews', match: ['tv', 'television'] },
      { title: 'Projectors', match: ['projector'] },
      { title: 'Streaming Devices', match: ['fire tv', 'roku', 'chromecast', 'stick', 'streaming'] },
      { title: 'Home Cinema Picks', match: [] },
    ],
    thumbScheme: 1,
  },

  'gadget-labs': {
    id: 'gadget-labs',
    name: 'Gadget Labs',
    tagline: 'Smartwatches & Fitness Trackers',
    audience: 'People choosing a smartwatch or fitness tracker for workouts, sleep, health tracking and notifications.',
    angle: 'Wearables explained for real days: battery days, health sensors, water resistance, comfort and phone compatibility.',
    voiceDescription: 'Bright, warm and upbeat, like a friend recommending what she wears every day. Plain words, quick rhythm.',
    recommendedVoice: 'en-US-EmmaMultilingualNeural',
    scriptAddendum: `
CHANNEL: GADGET LABS (smartwatches & fitness)
- Frame every fact around a day: the morning run, the office, sleep tracking, a swim.
- Every number gets a plain meaning and a real moment where it matters.
- Never claim we tested, measured or used the product. Cite the listing or buyer reviews for every number.`,
    titleGuidance: 'Keyword first, then one concrete payoff from the specs. Example: "[Brand Model] Review: 14-Day Battery Smartwatch for Runners". Never say tested or hands-on.',
    verdictGuidance: 'Buy-if and skip-if tied to lifestyle (runner, gym, sleeper, iPhone or Android user).',
    niche: {
      label: 'Smartwatches & Fitness',
      keywords: ['smartwatch', 'smart watch', 'fitness tracker', 'apple watch', 'galaxy watch', 'smart ring', 'activity tracker'],
    },
    playlists: [
      { title: 'Smartwatch Reviews', match: ['watch', 'smartwatch'] },
      { title: 'Fitness Trackers', match: ['tracker', 'band', 'ring'] },
      { title: 'Wearable Tech', match: [] },
    ],
    thumbScheme: 2,
  },

  'tech-authority': {
    id: 'tech-authority',
    name: 'Tech Authority',
    tagline: 'Webcams, Mics & Streaming Gear',
    audience: 'Streamers, podcasters and remote workers choosing webcams, microphones and streaming gear.',
    angle: 'Creator gear explained: what each spec changes on a video call, a stream or a podcast, and which creator it suits.',
    voiceDescription: 'Crisp, steady and knowledgeable, like a studio tech explaining gear to a new creator.',
    recommendedVoice: 'en-US-ChristopherNeural',
    scriptAddendum: `
CHANNEL: TECH AUTHORITY (webcams, mics & streaming)
- Tie every spec to the result: sharper video calls, cleaner voice, smoother streams.
- Every number gets a plain meaning and a real moment where it matters.
- Never claim we tested, measured or used the product. Cite the listing or buyer reviews for every number.`,
    titleGuidance: 'Keyword first, then one concrete payoff from the specs. Example: "[Brand Model] Review: 4K Webcam That Tracks You for Streamers". Never say tested or hands-on.',
    verdictGuidance: 'Buy-if and skip-if tied to the kind of creator and their setup.',
    niche: {
      label: 'Webcams, Mics & Streaming',
      keywords: ['webcam', 'microphone', 'mic', 'stream deck', 'capture card', 'audio interface', 'ring light'],
    },
    playlists: [
      { title: 'Webcams', match: ['webcam'] },
      { title: 'Microphones', match: ['mic', 'microphone'] },
      { title: 'Streaming Setup', match: [] },
    ],
    thumbScheme: 3,
  },

  'gadget-scope': {
    id: 'gadget-scope',
    name: 'Gadget Scope',
    tagline: 'Budget Laptops & Chromebooks Under $500',
    audience: 'Students, parents and home-office workers on a budget choosing a laptop under $500 or a Chromebook.',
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
      label: 'Budget Laptops & Chromebooks',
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
    tagline: 'Monitors & Portable Screens',
    audience: 'Gamers, office workers and students choosing a desk monitor or a portable second screen.',
    angle: 'Monitor buying advice: size, resolution, refresh rate, panel type and ports translated into gaming, work and study moments.',
    voiceDescription: 'Energetic and clear, quick but never rushed. Plain words.',
    recommendedVoice: 'en-US-AndrewNeural',
    scriptAddendum: `
CHANNEL: GADGET BITS (monitors)
- Picture the desk: a fast shooter game, a spreadsheet beside a video call, a laptop with a second screen in a cafe.
- Every number gets a plain meaning and a real moment where it matters.
- Never claim we tested, measured or used the product. Cite the listing or buyer reviews for every number.`,
    titleGuidance: 'Keyword first, then one concrete payoff from the specs. Example: "[Brand Model] Review: 27-Inch 180Hz Monitor for Budget Gamers". Never say tested or hands-on.',
    verdictGuidance: 'Buy-if and skip-if tied to gaming, office work or travel use.',
    niche: {
      label: 'Monitors',
      keywords: ['monitor', 'gaming monitor', 'computer monitor', 'portable monitor', 'curved monitor', 'ultrawide monitor'],
    },
    playlists: [
      { title: 'Gaming Monitors', match: ['gaming', 'hz'] },
      { title: 'Portable Monitors', match: ['portable'] },
      { title: 'Monitor Reviews', match: [] },
    ],
    thumbScheme: 4,
  },

  'lyrics-tope': {
    id: 'lyrics-tope',
    name: 'Lyrics Tope',
    tagline: 'Speakers, Soundbars & Home Audio',
    audience: 'Music lovers choosing Bluetooth speakers, soundbars, bookshelf speakers and amplifiers.',
    angle: 'Audio advice in plain words: watts, drivers, battery hours and connections explained as how loud, how full and how long the music plays.',
    voiceDescription: 'Warm, rich and musical, like a friend who loves good sound. Plain words.',
    recommendedVoice: 'en-GB-RyanNeural',
    scriptAddendum: `
CHANNEL: LYRICS TOPE (speakers & home audio)
- Picture a backyard party, a quiet evening record, movie dialogue you can finally hear.
- Every number gets a plain meaning and a real moment where it matters.
- Never claim we tested, measured or used the product. Cite the listing or buyer reviews for every number.`,
    titleGuidance: 'Keyword first, then one concrete payoff from the specs. Example: "[Brand Model] Review: 24-Hour Bluetooth Speaker for Pool Parties". Never say tested or hands-on.',
    verdictGuidance: 'Buy-if and skip-if tied to where and how the viewer listens.',
    niche: {
      label: 'Speakers & Home Audio',
      keywords: ['speaker', 'bluetooth speaker', 'soundbar', 'sound bar', 'bookshelf speaker', 'subwoofer', 'amplifier', 'receiver', 'home theater'],
    },
    playlists: [
      { title: 'Bluetooth Speakers', match: ['bluetooth', 'portable'] },
      { title: 'Soundbars', match: ['soundbar', 'sound bar'] },
      { title: 'Home Audio', match: [] },
    ],
    thumbScheme: 5,
  },

  'gadget-adda': {
    id: 'gadget-adda',
    name: 'Gadget Adda',
    tagline: 'Tablets, E-Readers & Phones',
    audience: 'Students, families and readers choosing a tablet, e-reader or phone.',
    angle: 'Tablet and phone advice: screen, storage, battery and stylus support explained as studying, reading, streaming and kids\' use.',
    voiceDescription: 'Friendly and upbeat, like a helpful older cousin. Plain words.',
    recommendedVoice: 'en-US-AriaNeural',
    scriptAddendum: `
CHANNEL: GADGET ADDA (tablets & phones)
- Use moments like a long flight, homework, reading in bed, a kid watching cartoons.
- Every number gets a plain meaning and a real moment where it matters.
- Never claim we tested, measured or used the product. Cite the listing or buyer reviews for every number.`,
    titleGuidance: 'Keyword first, then one concrete payoff from the specs. Example: "[Brand Model] Review: 11-Inch Tablet for Students and Streaming". Never say tested or hands-on.',
    verdictGuidance: 'Buy-if and skip-if tied to who uses it (student, reader, kid, parent).',
    niche: {
      label: 'Tablets & Phones',
      keywords: ['tablet', 'ipad', 'galaxy tab', 'kindle', 'e-reader', 'phone', 'smartphone'],
    },
    playlists: [
      { title: 'Tablet Reviews', match: ['tablet', 'ipad', 'tab'] },
      { title: 'E-Readers', match: ['kindle', 'e-reader', 'reader'] },
      { title: 'Phones', match: ['phone'] },
      { title: 'Mobile Picks', match: [] },
    ],
    thumbScheme: 6,
  },

  'tech-buddie': {
    id: 'tech-buddie',
    name: 'Tech Buddie',
    tagline: 'Power Banks, Chargers & Power Stations',
    audience: 'Travellers, campers and commuters who need portable power: power banks, chargers and power stations.',
    angle: 'Portable power made simple: mAh, watts and ports explained as how many phone charges, laptop top-ups or camping nights you get.',
    voiceDescription: 'Easy-going and beginner-friendly, no jargon. Plain words.',
    recommendedVoice: 'en-US-JennyNeural',
    scriptAddendum: `
CHANNEL: TECH BUDDIE (portable power)
- Translate capacity into real use: phone charges, a weekend camping trip, a power cut.
- Every number gets a plain meaning and a real moment where it matters.
- Never claim we tested, measured or used the product. Cite the listing or buyer reviews for every number.`,
    titleGuidance: 'Keyword first, then one concrete payoff from the specs. Example: "[Brand Model] Review: 20000mAh Power Bank for 4 Phone Charges". Never say tested or hands-on.',
    verdictGuidance: 'Buy-if and skip-if tied to travel, camping, commuting or backup power.',
    niche: {
      label: 'Portable Power',
      keywords: ['power bank', 'portable charger', 'charger', 'charging station', 'power station', 'battery pack', 'solar generator'],
    },
    playlists: [
      { title: 'Power Banks', match: ['power bank', 'portable charger', 'mah'] },
      { title: 'Power Stations', match: ['power station', 'solar', 'generator'] },
      { title: 'Chargers', match: ['charger', 'charging'] },
    ],
    thumbScheme: 7,
  },

  'tech-states': {
    id: 'tech-states',
    name: 'Tech States',
    tagline: 'Earbuds & Headphones',
    audience: 'Commuters, gym-goers and gamers choosing earbuds, headphones and headsets.',
    angle: 'Listening gear explained: noise cancelling, battery hours, fit, water resistance and call quality in everyday moments.',
    voiceDescription: 'Confident and conversational, straight to the point. Plain words.',
    recommendedVoice: 'en-US-BrianMultilingualNeural',
    scriptAddendum: `
CHANNEL: TECH STATES (earbuds & headphones)
- Use the commute, the gym, a flight and long work calls as moments.
- Every number gets a plain meaning and a real moment where it matters.
- Never claim we tested, measured or used the product. Cite the listing or buyer reviews for every number.`,
    titleGuidance: 'Keyword first, then one concrete payoff from the specs. Example: "[Brand Model] Review: 50-Hour Earbuds for Commuters". Never say tested or hands-on.',
    verdictGuidance: 'Buy-if and skip-if tied to commuting, workouts, calls or gaming.',
    niche: {
      label: 'Earbuds & Headphones',
      keywords: ['earbuds', 'earbud', 'headphones', 'headphone', 'headset', 'earphones', 'airpods'],
    },
    playlists: [
      { title: 'Earbuds', match: ['earbud', 'airpods'] },
      { title: 'Headphones', match: ['headphone'] },
      { title: 'Gaming Headsets', match: ['headset', 'gaming'] },
    ],
    thumbScheme: 0,
  },

  'review-states': {
    id: 'review-states',
    name: 'Review States',
    tagline: 'Smart Home & Security',
    audience: 'Homeowners and renters choosing security cameras, video doorbells, smart displays, smart plugs and Wi-Fi.',
    angle: 'Smart home made simple: what each feature does for safety, convenience and setup, and which home it suits.',
    voiceDescription: 'Calm, reassuring and clear, like a helpful installer. Plain words.',
    recommendedVoice: 'en-GB-SoniaNeural',
    scriptAddendum: `
CHANNEL: REVIEW STATES (smart home & security)
- Picture a package at the door, a dark driveway, a morning routine with one voice command.
- Every number gets a plain meaning and a real moment where it matters.
- Never claim we tested, measured or used the product. Cite the listing or buyer reviews for every number.`,
    titleGuidance: 'Keyword first, then one concrete payoff from the specs. Example: "[Brand Model] Review: 2K Doorbell Camera With No Monthly Fee". Never say tested or hands-on.',
    verdictGuidance: 'Buy-if and skip-if tied to home type, Wi-Fi and subscription needs.',
    niche: {
      label: 'Smart Home & Security',
      keywords: ['security camera', 'doorbell', 'video doorbell', 'smart display', 'echo show', 'smart plug', 'smart home', 'router', 'mesh wifi', 'baby monitor'],
    },
    playlists: [
      { title: 'Security Cameras & Doorbells', match: ['camera', 'doorbell', 'baby monitor'] },
      { title: 'Smart Home Devices', match: ['smart', 'echo', 'plug'] },
      { title: 'Wi-Fi & Routers', match: ['router', 'wifi', 'mesh'] },
    ],
    thumbScheme: 1,
  },

  'review-galaxy': {
    id: 'review-galaxy',
    name: 'Review Galaxy',
    tagline: 'Storage, Printers & Office Gear',
    audience: 'Home-office workers, students and creators choosing SSDs, memory cards, printers and desk gear.',
    angle: 'Practical office and storage advice: speeds, capacity and print costs explained as files moved, photos stored and pages printed.',
    voiceDescription: 'Clear, patient and practical. Plain words.',
    recommendedVoice: 'en-US-ChristopherNeural',
    scriptAddendum: `
CHANNEL: REVIEW GALAXY (storage & office)
- Translate numbers into real tasks: a full photo library, a 4K video transfer, printing homework.
- Every number gets a plain meaning and a real moment where it matters.
- Never claim we tested, measured or used the product. Cite the listing or buyer reviews for every number.`,
    titleGuidance: 'Keyword first, then one concrete payoff from the specs. Example: "[Brand Model] Review: 1TB Portable SSD for Photographers". Never say tested or hands-on.',
    verdictGuidance: 'Buy-if and skip-if tied to the task (backups, photos, printing, home office).',
    niche: {
      label: 'Storage & Office',
      keywords: ['ssd', 'external ssd', 'hard drive', 'sd card', 'microsd', 'flash drive', 'printer', 'scanner', 'keyboard', 'mouse', 'docking station'],
    },
    playlists: [
      { title: 'Storage & Memory Cards', match: ['ssd', 'drive', 'sd', 'card'] },
      { title: 'Printers', match: ['printer', 'scanner'] },
      { title: 'Office Gear', match: [] },
    ],
    thumbScheme: 2,
  },

  'tech-verdict': {
    id: 'tech-verdict',
    name: 'Tech Verdict',
    tagline: 'Cameras, Drones & Gimbals',
    audience: 'Travellers, vloggers and hobbyists choosing cameras, action cams, instant cameras, drones and gimbals.',
    angle: 'Camera and drone advice: resolution, stabilisation, flight time and weight explained as the shots you can actually get.',
    voiceDescription: 'Decisive and vivid, painting the shot. Plain words.',
    recommendedVoice: 'en-US-AndrewMultilingualNeural',
    scriptAddendum: `
CHANNEL: TECH VERDICT (cameras & drones)
- Picture the shot: a beach sunset, a bike trail, a family party, a mountain from above.
- Every number gets a plain meaning and a real moment where it matters.
- Never claim we tested, measured or used the product. Cite the listing or buyer reviews for every number.`,
    titleGuidance: 'Keyword first, then one concrete payoff from the specs. Example: "[Brand Model] Review: 4K Drone Under 249 Grams for Travel". Never say tested or hands-on.',
    verdictGuidance: 'Buy-if and skip-if tied to the kind of shots and trips.',
    niche: {
      label: 'Cameras & Drones',
      keywords: ['camera', 'action camera', 'instant camera', 'dash cam', 'drone', 'gimbal', 'tripod', 'stabilizer'],
    },
    playlists: [
      { title: 'Drones', match: ['drone'] },
      { title: 'Cameras', match: ['camera', 'instax', 'cam'] },
      { title: 'Gimbals & Tripods', match: ['gimbal', 'tripod', 'stabilizer'] },
    ],
    thumbScheme: 3,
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

// All 13 channels upload again (2026-11-22); each owns a distinct set of product types (productFilter.ts).
// Order = priority if two filters ever accept the same product.
export const ACTIVE_CHANNEL_IDS = [
  'gadget-verse', 'gadget-scope', 'gadget-bits', 'tech-space', 'lyrics-tope', 'tech-states', 'gadget-labs',
  'gadget-adda', 'tech-buddie', 'review-states', 'tech-authority', 'tech-verdict', 'review-galaxy',
];
/** Kept for existing imports: the channels that take uploads (now all of them). */
export const FOCUS_CHANNEL_IDS = ACTIVE_CHANNEL_IDS;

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

/** Products routed per channel in this browser session (spreads "All Channels" batches before upload counts refresh). */
const routedThisSession = new Map<string, number>();

// ─── ROUTING FUNCTION: Route product to eligible channels ─────────────────────
export function routeProductToChannels(
  productTitle: string,
  scrapeData: any,
  availableChannels: { id: string; name: string; paused?: boolean }[],
  options: {
    explicitChannel?: boolean;
    /** Channel filters: guidance only (a picked channel always wins; ties/no match go to the least-used channel). */
    filters?: ChannelFilterMap;
    /** All channels (for re-routing an explicitly picked channel to the product's real channel). */
    allChannels?: { id: string; name: string; paused?: boolean }[];
    /** false = saving locally, keep the explicit channel. Default true. */
    strict?: boolean;
  } = {}
): { eligibleChannels: { id: string; name: string; persona: ChannelPersona }[]; skippedSummary: { channelId: string; reason: string }[] } {
  const skippedSummary: { channelId: string; reason: string }[] = [];

  // Channel filters are GUIDANCE, not rules (user decision 2026-11-22):
  //  - a channel the user picked always gets the video, whatever the product type (a mismatch is only noted);
  //  - "All Channels": the filter suggests the channel; when several or none match, the product goes to the
  //    least-used active channel, so products are spread out and never pile onto the first channel.
  if (options.filters) {
    const pool = (options.allChannels || availableChannels).filter(ch => !ch.paused && FOCUS_CHANNEL_IDS.includes(ch.id));
    const ids = FOCUS_CHANNEL_IDS.filter(id => pool.some(c => c.id === id));
    const r = designatedChannel({ title: productTitle, price: scrapeData?.price, breadcrumb: scrapeData?.breadcrumb }, options.filters, ids);
    const asResult = (ch: { id: string; name: string }) => {
      routedThisSession.set(ch.id, (routedThisSession.get(ch.id) || 0) + 1);
      return { eligibleChannels: [{ id: ch.id, name: ch.name, persona: CHANNEL_PERSONAS[ch.id] || CHANNEL_PERSONAS['gadget-verse'] }], skippedSummary };
    };
    const chosen = options.explicitChannel ? availableChannels[0] : undefined;
    if (chosen) {
      if (r.channelId !== chosen.id) skippedSummary.push({ channelId: chosen.id, reason: `Note: the filters suggest ${r.channelId || (r.accepting.length > 1 ? r.accepting.join(' / ') : 'no channel')} for this product; uploading to ${chosen.name} because you picked it.` });
      return asResult(chosen);
    }
    const load = (id: string) => {
      const c: any = pool.find(x => x.id === id) || {};
      return (Number(c.uploadsLong24h) || 0) + (Number(c.uploadsShort24h) || 0) + (routedThisSession.get(id) || 0);
    };
    const leastUsed = (cands: string[]) => [...cands].sort((x, y) => load(x) - load(y) || ids.indexOf(x) - ids.indexOf(y))[0];
    const candidates = r.accepting.length > 0 ? r.accepting.filter(id => ids.includes(id)) : ids;
    const pick = leastUsed(candidates.length > 0 ? candidates : ids);
    const target = pool.find(c => c.id === pick);
    if (!target) {
      skippedSummary.push({ channelId: '-', reason: 'Not uploaded: no active channel.' });
      return { eligibleChannels: [], skippedSummary };
    }
    if (r.accepting.length !== 1) skippedSummary.push({ channelId: target.id, reason: r.accepting.length > 1 ? `Several channels' filters fit (${r.accepting.join(', ')}); picked the least-used one: ${target.name}.` : `No filter matched (${r.reason}); picked the least-used channel: ${target.name}.` });
    return asResult(target);
  }

  const price = parsePrice(scrapeData?.price);
  const candidates = availableChannels.filter(ch => {
    if (ch.paused || !FOCUS_CHANNEL_IDS.includes(ch.id)) {
      skippedSummary.push({ channelId: ch.id, reason: `Skipped "${ch.name}": paused.` });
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
