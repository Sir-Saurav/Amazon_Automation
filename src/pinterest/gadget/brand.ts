/**
 * Gadget Space — brand kit for the tech Pinterest account.
 *
 * Look: a "product launch" studio. Deep-space backgrounds with a soft spotlight, the product cut out
 * of its white Amazon photo and floating on a glow with a real reflection, crisp grotesk type, mono
 * spec labels. Two light palettes keep the grid from looking like one dark wall (Pinterest's feed is
 * mostly light, so a light pin among dark ones stands out and vice versa).
 *
 * Boards are named after what people TYPE into Pinterest search ("desk setup ideas", "tech gifts for
 * him"), so every board is itself a search result.
 */
import type { WorkspaceBoard } from '../store';

export const GADGET_BRAND = {
  name: 'Gadget Space',
  short: 'Gadget Space',
  monogram: 'GS',
  tagline: 'Smart tech finds, explained in 30 seconds',
  handle: 'gadgetspace',
  voice: [
    'A tech-savvy friend who reads the spec sheet so you do not have to. Clear, specific, never hype.',
    'Every claim is a real listing fact turned into what it means in daily life.',
    'Honest: one "good to know" limit on every product. That honesty is why people click.',
  ],
} as const;

export const GADGET_DISCLOSURE = 'Affiliate link: as an Amazon Associate I earn from qualifying purchases.';

export type TechPaletteKey = 'midnight' | 'aurora' | 'ember' | 'mint' | 'arctic' | 'sand';

export interface TechPalette {
  key: TechPaletteKey;
  label: string;
  dark: boolean;
  bg: string;        // page
  bg2: string;       // panels / cards
  ink: string;       // main text
  soft: string;      // secondary text
  accent: string;    // primary accent (numbers, lines, CTA)
  accent2: string;   // gradient partner
  glow: string;      // spotlight colour behind the product
  line: string;      // hairlines and card borders
}

export const TECH_PALETTES: Record<TechPaletteKey, TechPalette> = {
  midnight: { key: 'midnight', label: 'Midnight Blue', dark: true, bg: '#070B16', bg2: '#101A2E', ink: '#F3F6FC', soft: '#93A1BB', accent: '#4D8DFF', accent2: '#7CE7FF', glow: 'rgba(77,141,255,.55)', line: 'rgba(160,190,255,.18)' },
  aurora: { key: 'aurora', label: 'Aurora', dark: true, bg: '#0B0817', bg2: '#17112B', ink: '#F5F2FF', soft: '#A59BC4', accent: '#9B6BFF', accent2: '#3EE6D7', glow: 'rgba(155,107,255,.5)', line: 'rgba(190,170,255,.18)' },
  ember: { key: 'ember', label: 'Ember', dark: true, bg: '#0F0A08', bg2: '#1E1511', ink: '#FFF5EE', soft: '#BFA493', accent: '#FF7A2F', accent2: '#FFC24B', glow: 'rgba(255,122,47,.45)', line: 'rgba(255,190,150,.18)' },
  mint: { key: 'mint', label: 'Mint Signal', dark: true, bg: '#06110E', bg2: '#0E1F1A', ink: '#F0FBF6', soft: '#8FB3A6', accent: '#2EE59D', accent2: '#B6FF5C', glow: 'rgba(46,229,157,.42)', line: 'rgba(150,255,210,.16)' },
  arctic: { key: 'arctic', label: 'Arctic White', dark: false, bg: '#F2F5FA', bg2: '#FFFFFF', ink: '#0D1424', soft: '#5B6880', accent: '#2563EB', accent2: '#06B6D4', glow: 'rgba(37,99,235,.20)', line: 'rgba(13,20,36,.10)' },
  sand: { key: 'sand', label: 'Warm Sand', dark: false, bg: '#F4EFE7', bg2: '#FFFCF7', ink: '#1C1915', soft: '#6F6658', accent: '#E0662F', accent2: '#C9922E', glow: 'rgba(224,102,47,.18)', line: 'rgba(28,25,21,.10)' },
};

/** Palette by product world (power → ember, health/home → mint …), with rotation for variety. */
export function techPaletteFor(text: string, seed: number): TechPaletteKey {
  const t = text.toLowerCase();
  if (/\b(drill|tool|multimeter|solder|car|jump starter|tire|inflator|power station|generator|grill|flashlight)\b/.test(t)) return seed % 3 === 0 ? 'sand' : 'ember';
  if (/\b(air fryer|coffee|espresso|kettle|blender|kitchen|toaster|cook|thermometer|ice maker)\b/.test(t)) return seed % 2 ? 'sand' : 'ember';
  if (/\b(purifier|humidifier|scale|toothbrush|flosser|massage|fitness|tracker|ring|watch|health|sleep|plant|vacuum|smart plug|thermostat|sensor)\b/.test(t)) return seed % 3 === 0 ? 'arctic' : 'mint';
  if (/\b(gaming|rgb|headset|controller|keyboard|mouse|led|light strip|projector|galaxy)\b/.test(t)) return seed % 2 ? 'aurora' : 'midnight';
  if (/\b(monitor|laptop|tablet|webcam|ssd|docking|earbuds|headphones|speaker|soundbar|camera|drone|phone|charger|power bank)\b/.test(t)) return seed % 3 === 0 ? 'arctic' : 'midnight';
  const rotation: TechPaletteKey[] = ['midnight', 'arctic', 'aurora', 'midnight', 'arctic', 'mint'];
  return rotation[Math.abs(seed) % rotation.length];
}

/**
 * Board architecture. `match` routes a product to its boards; months = when the board's searches peak.
 * Descriptions are keyword-rich but readable (Pinterest indexes them as text).
 */
export const GADGET_BOARDS: WorkspaceBoard[] = [
  { key: 'cool_gadgets', name: 'Cool Gadgets & Tech Finds', match: ['*'],
    description: 'Cool gadgets and smart tech finds worth knowing about: clever everyday tech, explained in plain words with the specs that matter. Curated by Gadget Space.' },
  { key: 'amazon_tech', name: 'Amazon Tech Finds', match: ['*'],
    description: 'Best Amazon tech finds and gadgets: best-selling electronics, accessories and smart devices, each with its key specs and an honest note before you buy.' },
  { key: 'desk_setup', name: 'Desk Setup Ideas', match: ['keyboard', 'mouse', 'monitor', 'desk', 'light bar', 'webcam', 'docking station', 'usb hub', 'monitor stand', 'laptop stand', 'surge protector', 'power strip', 'speaker', 'microphone', 'mic', 'mouse pad', 'desk lamp', 'cable', 'ssd'],
    description: 'Desk setup ideas and home office upgrades: keyboards, monitors, light bars, docks and clean desk accessories for a better workspace.' },
  { key: 'gaming_setup', name: 'Gaming Setup Ideas', match: ['gaming', 'gamer', 'rgb', 'controller', 'headset', 'console', 'playstation', 'xbox', 'nintendo', 'switch', 'gpu', 'graphics card', 'fps'],
    description: 'Gaming setup ideas and gamer gear: headsets, controllers, RGB lighting, gaming keyboards and accessories for PC and console players.' },
  { key: 'smart_home', name: 'Smart Home Gadgets', match: ['smart plug', 'smart home', 'alexa', 'google home', 'security camera', 'doorbell', 'smart bulb', 'smart light', 'robot vacuum', 'thermostat', 'smart lock', 'sensor', 'matter', 'mesh', 'router', 'purifier'],
    description: 'Smart home gadgets that make life easier: smart plugs, security cameras, video doorbells, robot vacuums and home automation ideas.' },
  { key: 'audio', name: 'Wireless Earbuds & Headphones', match: ['earbuds', 'headphones', 'earphones', 'noise cancelling', 'bluetooth speaker', 'soundbar', 'speaker', 'turntable', 'audio', 'open ear'],
    description: 'Wireless earbuds, noise cancelling headphones and Bluetooth speakers: battery life, sound and comfort explained simply.' },
  { key: 'phone_accessories', name: 'Phone Accessories & Chargers', match: ['iphone', 'phone', 'charger', 'charging', 'magsafe', 'power bank', 'cable', 'usb c', 'wireless charger', 'case', 'mount', 'tripod', 'gimbal', 'tracker', 'airtag'],
    description: 'Phone accessories that are actually useful: fast chargers, MagSafe gear, power banks, mounts and cables for iPhone and Android.' },
  { key: 'travel_tech', name: 'Travel Tech Essentials', match: ['travel', 'portable', 'power bank', 'adapter', 'compact', 'foldable', 'luggage', 'tracker', 'neck', 'pillow', 'noise cancelling', 'e reader', 'kindle'],
    description: 'Travel tech essentials and carry-on gadgets: power banks, travel adapters, trackers and noise cancelling headphones for flights and road trips.' },
  { key: 'kitchen_gadgets', name: 'Smart Kitchen Gadgets', match: ['air fryer', 'coffee', 'espresso', 'kettle', 'blender', 'toaster', 'pressure cooker', 'instant pot', 'thermometer', 'ice maker', 'food processor', 'kitchen', 'milk frother', 'scale'],
    description: 'Kitchen gadgets that save time: air fryers, coffee makers, smart thermometers and countertop appliances worth the space.' },
  { key: 'fitness_tech', name: 'Fitness Tech & Smartwatches', match: ['smart watch', 'smartwatch', 'fitness', 'tracker', 'heart rate', 'running', 'gps', 'massage gun', 'smart ring', 'scale', 'workout', 'sleep'],
    description: 'Fitness tech and smartwatches: activity trackers, GPS running watches, smart rings and recovery gadgets explained simply.' },
  { key: 'car_gadgets', name: 'Car Gadgets & Accessories', match: ['car', 'dash cam', 'carplay', 'android auto', 'tire inflator', 'jump starter', 'vehicle', 'backup camera', 'car vacuum', 'car mount'],
    description: 'Car gadgets and accessories every driver can use: dash cams, wireless CarPlay adapters, tire inflators, jump starters and phone mounts.' },
  { key: 'creator_gear', name: 'Camera & Content Creator Gear', match: ['camera', 'vlog', 'microphone', 'ring light', 'tripod', 'drone', 'action cam', 'gimbal', 'lens', 'streaming', 'capture card', 'instant camera'],
    description: 'Content creator gear: cameras, wireless microphones, ring lights, tripods and drones for YouTube, TikTok and photography.' },
  { key: 'home_office', name: 'Home Office Essentials', match: ['office', 'printer', 'shredder', 'monitor', 'laptop', 'webcam', 'headset', 'docking', 'ergonomic', 'standing desk', 'chair', 'router', 'mesh', 'surge protector', 'power strip'],
    description: 'Home office essentials for working from home: laptops, monitors, webcams, ergonomic gear and Wi-Fi upgrades.' },
  { key: 'lighting', name: 'LED Lights & Room Ambience', match: ['led', 'light strip', 'led strip', 'strip lights', 'light bar', 'lamp', 'projector', 'galaxy', 'neon', 'smart bulb', 'backlight', 'night light', 'light panel'],
    description: 'LED lights and room ambience ideas: smart light strips, galaxy projectors, desk lamps and TV backlights for a cozy setup.' },
  { key: 'self_care_tech', name: 'Self Care Gadgets', match: ['hair dryer', 'straightener', 'curler', 'toothbrush', 'flosser', 'shaver', 'trimmer', 'massager', 'massage', 'facial', 'skin', 'humidifier', 'diffuser'],
    description: 'Self care gadgets and personal care tech: electric toothbrushes, hair tools, massagers and relaxing gadgets for your routine.' },
  { key: 'tech_gifts', name: 'Tech Gift Ideas', match: ['*'], months: [10, 11, 12, 5, 6],
    description: 'Tech gift ideas for him, her, teens and gamers: useful gadgets people actually use, for Christmas, birthdays and Father\'s Day.' },
  { key: 'stocking_stuffers', name: 'Gadget Stocking Stuffers', match: ['mini', 'compact', 'tracker', 'cable', 'charger', 'earbuds', 'flashlight', 'keychain', 'portable', 'pocket', 'phone stand', 'power bank', 'light'], months: [11, 12],
    description: 'Gadget stocking stuffers and small tech gifts: compact chargers, trackers, earbuds and clever pocket-size gadgets.' },
  { key: 'dorm_tech', name: 'Dorm Room & College Tech', match: ['dorm', 'college', 'student', 'laptop', 'tablet', 'headphones', 'mini fridge', 'led', 'speaker', 'printer', 'kettle'], months: [6, 7, 8, 9],
    description: 'Dorm room essentials and college tech: laptops, tablets, headphones, LED lights and small appliances students actually use.' },
];

export function gadgetBoardByKey(key: string): WorkspaceBoard | undefined {
  return GADGET_BOARDS.find((b) => b.key === key);
}

/** Profile copy to paste into Pinterest (the API cannot edit name or bio). */
export const GADGET_PROFILE_KIT = {
  displayName: 'Gadget Space | Cool Tech Finds',
  usernameIdeas: ['gadgetspace', 'gadgetspacefinds', 'thegadgetspace', 'gadgetspacetech'],
  bio: 'Cool gadgets & smart tech finds 🚀 Desk setups, smart home, travel tech & gift ideas, with the specs that matter and an honest note. As an Amazon Associate I earn from qualifying purchases.',
  category: 'Business account → Category: Electronics / Technology (or Blogger)',
};

// ── seasonal angles (tech) ────────────────────────────────────────────────────────────────────
export interface TechTheme { key: string; label: string; peak: [number, number]; leadDays: number; keywords: string[]; boards: string[]; searches: string[] }

/** Tech searches peak around gifting and life moments; pins need ~30-45 days to be found, so start early. */
const THEMES: TechTheme[] = [
  { key: 'christmas', label: 'Christmas tech gifts', peak: [12, 20], leadDays: 60, boards: ['tech_gifts', 'stocking_stuffers'],
    keywords: ['tech gifts for him', 'christmas gift ideas', 'gifts for teens', 'gadget gifts', 'gifts for gamers'], searches: ['tech gifts for men', 'stocking stuffer gadgets', 'gaming gifts'] },
  { key: 'new_year', label: 'New year setup reset', peak: [1, 8], leadDays: 35, boards: ['desk_setup', 'fitness_tech', 'home_office'],
    keywords: ['desk setup ideas', 'new year fitness goals', 'home office setup', 'productivity gadgets'], searches: ['desk accessories', 'fitness tracker', 'standing desk'] },
  { key: 'valentines', label: "Valentine's gifts", peak: [2, 14], leadDays: 40, boards: ['tech_gifts'],
    keywords: ['valentines gifts for him', 'gifts for boyfriend', 'couple gadgets'], searches: ['gifts for boyfriend tech', 'digital photo frame'] },
  { key: 'spring_clean', label: 'Spring smart home', peak: [4, 5], leadDays: 40, boards: ['smart_home'],
    keywords: ['smart home ideas', 'robot vacuum', 'cleaning gadgets'], searches: ['robot vacuum', 'cordless vacuum', 'air purifier'] },
  { key: 'fathers_day', label: "Father's Day gifts", peak: [6, 15], leadDays: 45, boards: ['tech_gifts', 'car_gadgets'],
    keywords: ['fathers day gift ideas', 'gifts for dad', 'tech gifts for dad'], searches: ['gifts for dad gadgets', 'car gadgets', 'tool gifts'] },
  { key: 'summer_travel', label: 'Summer travel tech', peak: [6, 30], leadDays: 50, boards: ['travel_tech'],
    keywords: ['travel essentials', 'travel gadgets', 'road trip essentials', 'carry on essentials'], searches: ['travel adapter', 'portable charger', 'noise cancelling headphones'] },
  { key: 'back_to_school', label: 'Back to school tech', peak: [8, 20], leadDays: 50, boards: ['dorm_tech', 'home_office'],
    keywords: ['back to school tech', 'dorm room essentials', 'college essentials', 'student laptop'], searches: ['laptop for students', 'dorm essentials', 'tablet for school'] },
  { key: 'black_friday', label: 'Black Friday tech', peak: [11, 28], leadDays: 40, boards: ['tech_gifts', 'amazon_tech'],
    keywords: ['black friday tech', 'best tech gifts', 'gadget gifts'], searches: ['smart watch', 'wireless earbuds', 'tablet'] },
];

export const TECH_EVERGREEN = ['cool gadgets', 'tech gadgets', 'amazon finds', 'desk setup ideas', 'smart home ideas', 'gadgets for men', 'useful gadgets', 'tech accessories'];

export function activeTechThemes(now = new Date()): Array<TechTheme & { daysToPeak: number; urgency: number }> {
  const out: Array<TechTheme & { daysToPeak: number; urgency: number }> = [];
  for (const t of THEMES) {
    let peak = new Date(now.getFullYear(), t.peak[0] - 1, t.peak[1]);
    if (peak.getTime() < now.getTime() - 5 * 86_400_000) peak = new Date(now.getFullYear() + 1, t.peak[0] - 1, t.peak[1]);
    const days = Math.round((peak.getTime() - now.getTime()) / 86_400_000);
    if (days <= t.leadDays) out.push({ ...t, daysToPeak: days, urgency: Math.max(0, 1 - Math.abs(days - 14) / t.leadDays) });
  }
  return out.sort((a, b) => b.urgency - a.urgency);
}

/** Months a board is boosted (seasonal boards outside their months are only used if the product clearly fits). */
export function boardInSeason(b: WorkspaceBoard, now = new Date()): boolean {
  return !b.months?.length || b.months.includes(now.getMonth() + 1);
}

/** Discovery searches: what sells AND gets searched on Pinterest, rotated by day so the feed stays varied. */
export const DISCOVERY_SEEDS = [
  // desk / work
  'mechanical keyboard', 'monitor light bar', 'wireless mouse', 'usb c docking station', 'webcam', 'desk lamp',
  // audio
  'wireless earbuds', 'noise cancelling headphones', 'bluetooth speaker', 'open ear headphones',
  // phone / power
  'magnetic power bank', 'usb c charger', 'wireless charging station', 'phone tripod', 'bluetooth tracker',
  // smart home
  'smart plug', 'video doorbell', 'security camera', 'robot vacuum', 'smart light bulb', 'air purifier',
  // lifestyle tech
  'smart watch', 'fitness tracker', 'massage gun', 'electric toothbrush', 'hair dryer',
  // kitchen
  'air fryer', 'coffee maker', 'electric kettle', 'meat thermometer',
  // car / travel / creator
  'dash cam', 'wireless carplay adapter', 'tire inflator', 'travel adapter', 'wireless microphone', 'ring light', 'action camera',
  // lighting / fun
  'led strip lights', 'galaxy projector', 'portable projector', 'e reader', 'instant camera', 'gaming headset', 'gaming controller',
];

export function techDiscoveryTerms(now = new Date(), n = 6): string[] {
  const themed = activeTechThemes(now).slice(0, 2).flatMap((t) => t.searches.slice(0, 2));
  const day = Math.floor(now.getTime() / 86_400_000);
  const rot: string[] = [];
  for (let i = 0; rot.length < n; i++) rot.push(DISCOVERY_SEEDS[(day * 5 + i * 7) % DISCOVERY_SEEDS.length]);
  return Array.from(new Set([...themed, ...rot])).slice(0, n + 2);
}

/** Voiceover voices for tech (male and female, all natural Edge neural voices). */
export const TECH_VOICES = [
  { id: 'en-US-AndrewMultilingualNeural', label: 'Andrew (US): warm, confident, natural', default: true },
  { id: 'en-US-BrianMultilingualNeural', label: 'Brian (US): relaxed, conversational' },
  { id: 'en-US-AvaMultilingualNeural', label: 'Ava (US): warm, clear' },
  { id: 'en-US-EmmaMultilingualNeural', label: 'Emma (US): bright, friendly' },
  { id: 'en-GB-RyanNeural', label: 'Ryan (UK): calm, polished' },
];
export const TECH_DEFAULT_VOICE = TECH_VOICES[0].id;
