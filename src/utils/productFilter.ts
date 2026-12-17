/**
 * productFilter.ts — which product types each channel uploads (all 13 channels, distinct types).
 *
 * 1. classifyProduct() works out WHAT a product is from its Amazon title (and breadcrumb when the
 *    scraper has it). Amazon titles read "Brand Model <type>, feature, feature…", so the product type
 *    is the LAST type word in the first title segment: "Computer Speakers" is a speaker,
 *    "Laptop Backpack" is a bag (rejected), "Laptop Stand" is desk gear.
 * 2. Each channel has a filter: the product types it accepts, optional price limits per type and
 *    blocked words. Defaults below; the user can edit them in the channel hub (data/channel_filters.json).
 * 3. designatedChannel() returns the ONE channel a product belongs to, or null with a reason.
 *    The browser (batch routing) and the server (upload guard) both use it, so an off-niche product
 *    can never reach a channel.
 */

export interface ProductType {
  id: string;
  label: string;
  /** Lower-case phrases; whole words, plural s/es allowed. Longer phrases win ties. */
  patterns: string[];
  /** Breadcrumb words (Amazon category path) that confirm this type. */
  crumbs?: string[];
}

/** Accessories and non-products: if one of these is the head noun, the product is not uploaded. */
const ACCESSORY_PATTERNS = [
  'case', 'cover', 'sleeve', 'skin', 'bag', 'backpack', 'tote', 'pouch', 'strap', 'watch band', 'watch strap', 'wristband', 'stand', 'dock',
  'screen protector', 'protector', 'tempered glass', 'cable', 'cord', 'adapter', 'converter', 'mount', 'wall mount',
  'bracket', 'holder', 'clip', 'replacement', 'remote', 'remote control', 'filter', 'lens cap', 'ear tips', 'eartips',
  'cleaning kit', 'cleaner', 'sticker', 'decal', 'keycaps', 'mouse pad', 'mousepad', 'desk mat', 'cushion',
  'ear pads', 'earpads', 'foam', 'battery door', 'fan', 'cooling pad', 'cooler', 'dust cover', 'organizer',
  'extension cord', 'surge protector', 'power strip', 'kvm switch', 'kvm', 'toy', 'toys', 'fidget', 'hat', 'beanie', 'light bar', 'monitor light bar', 'lamp', 'desk lamp', 'night light', 'night light projector', 'star projector', 'galaxy projector', 'lights projector', 'light projector', 'processor', 'desktop processor', 'graphics card', 'video card', 'motherboard', 'memory kit', 'ram kit', 'power supply', 'cpu cooler', 'thermal paste', 'cabinet', 'shelf', 'rack', 'tray', 'lens', 'controller', 'gamepad', 'toner', 'ink', 'ink cartridge', 'paper', 'labels', 'bulb cover',
];

export const PRODUCT_TYPES: ProductType[] = [
  // Computers
  { id: 'laptop', label: 'Laptops', patterns: ['laptop', 'laptop computer', 'notebook', 'notebook computer', 'ultrabook', 'macbook', 'macbook air', 'macbook pro', '2-in-1 laptop', 'gaming laptop', 'business laptop', 'touchscreen laptop', 'copilot+ pc', 'thinkpad', 'ideapad', 'vivobook', 'zenbook', 'inspiron', 'xps', 'omnibook', 'elitebook', 'probook', 'latitude', 'galaxy book', 'surface laptop', 'surface pro', 'rog strix', 'rog zephyrus', 'tuf gaming', 'legion', 'loq', 'nitro', 'predator helios', 'aspire', 'swift', 'victus', 'pavilion', 'envy', 'spectre', 'yoga', 'thinkbook', 'gram'], crumbs: ['laptops', 'traditional laptops', '2 in 1 laptops'] },
  { id: 'chromebook', label: 'Chromebooks', patterns: ['chromebook', 'chromebook plus'], crumbs: ['chromebooks'] },
  { id: 'desktop', label: 'Desktops & mini PCs', patterns: ['desktop', 'desktop computer', 'desktop pc', 'gaming pc', 'gaming desktop', 'mini pc', 'mini computer', 'all-in-one pc', 'all-in-one computer', 'all-in-one desktop', 'all in one pc', 'all in one computer', 'workstation', 'tower pc', 'imac', 'mac mini', 'mac studio', 'computer tower', 'computer'], crumbs: ['desktops', 'towers', 'all-in-ones', 'minis'] },
  // Screens, sound, smart home
  { id: 'monitor', label: 'Monitors', patterns: ['monitor', 'computer monitor', 'gaming monitor', 'pc monitor', 'curved monitor', 'ultrawide monitor', 'oled monitor', 'studio display', 'montior', 'computer montior'], crumbs: ['monitors'] },
  { id: 'portable_monitor', label: 'Portable monitors', patterns: ['portable monitor', 'travel monitor', 'laptop screen extender', 'screen extender', 'portable display'] },
  { id: 'tv', label: 'TVs', patterns: ['tv', 'television', 'smart tv', 'oled tv', 'qled tv', 'led tv', '4k tv', 'google tv', 'fire tv'], crumbs: ['televisions'] },
  { id: 'projector', label: 'Projectors', patterns: ['projector', 'mini projector', 'portable projector', '4k projector'], crumbs: ['projectors'] },
  { id: 'soundbar', label: 'Soundbars', patterns: ['soundbar', 'sound bar', 'soundbar system'], crumbs: ['sound bars'] },
  { id: 'speaker', label: 'Speakers', patterns: ['speaker', 'speakers', 'bluetooth speaker', 'portable speaker', 'bookshelf speaker', 'computer speaker', 'pc speaker', 'party speaker', 'smart speaker', 'outdoor speaker', 'studio monitor speaker', 'subwoofer', 'home theater system', 'home theater', 'echo dot', 'echo pop', 'echo studio', 'homepod'], crumbs: ['speakers', 'bookshelf speakers', 'portable bluetooth speakers', 'subwoofers'] },
  { id: 'amplifier', label: 'Amplifiers & receivers', patterns: ['amplifier', 'stereo amplifier', 'amp', 'av receiver', 'stereo receiver', 'home theater receiver', 'turntable', 'record player', 'dac'], crumbs: ['amplifiers', 'receivers', 'turntables'] },
  { id: 'streaming', label: 'Streaming devices', patterns: ['streaming stick', 'streaming device', 'streaming media player', 'fire tv stick', 'fire tv cube', 'roku', 'roku express', 'chromecast', 'apple tv 4k', 'google tv streamer'], crumbs: ['streaming media players'] },
  { id: 'smart_display', label: 'Smart displays', patterns: ['smart display', 'echo show', 'nest hub', 'digital picture frame', 'digital photo frame'] },
  { id: 'security', label: 'Security cameras & doorbells', patterns: ['security camera', 'home security camera', 'outdoor camera', 'indoor camera', 'wifi camera', 'surveillance camera', 'pet camera', 'baby monitor', 'video baby monitor', 'doorbell', 'video doorbell', 'doorbell camera', 'floodlight camera', 'spotlight camera', 'security system', 'nvr'], crumbs: ['security cameras', 'video doorbells', 'surveillance'] },
  { id: 'smart_home', label: 'Smart home', patterns: ['smart plug', 'smart outlet', 'smart bulb', 'smart light bulb', 'smart lights', 'light strip', 'led strip lights', 'smart switch', 'smart lock', 'smart thermostat', 'thermostat', 'smart home hub', 'smart sensor', 'door sensor', 'motion sensor', 'contact sensor', 'smart power strip', 'smart wi-fi power strip', 'wi-fi power strip', 'robot vacuum', 'air purifier', 'smart scale'], crumbs: ['smart home', 'smart plugs', 'robotic vacuums', 'air purifiers'] },
  { id: 'networking', label: 'Routers & Wi-Fi', patterns: ['router', 'wifi router', 'gaming router', 'mesh wifi', 'mesh wifi system', 'mesh system', 'wifi system', 'wifi extender', 'range extender', 'access point', 'modem', 'cable modem'], crumbs: ['routers', 'networking products'] },
  // Mobile gear
  { id: 'earbuds', label: 'Earbuds', patterns: ['earbuds', 'earbud', 'earphones', 'in-ear headphones', 'wireless earbuds', 'airpods', 'airpods pro', 'open-ear headphones', 'sport earbuds'], crumbs: ['earbud headphones'] },
  { id: 'headphones', label: 'Headphones & headsets', patterns: ['headphones', 'headphone', 'over-ear headphones', 'on-ear headphones', 'noise cancelling headphones', 'headset', 'gaming headset', 'airpods max'], crumbs: ['over-ear headphones', 'on-ear headphones', 'headsets'] },
  { id: 'wearable', label: 'Smartwatches & trackers', patterns: ['smartwatch', 'smart watch', 'fitness tracker', 'activity tracker', 'apple watch', 'galaxy watch', 'pixel watch', 'smart ring', 'fitness watch', 'gps watch', 'running watch', 'fitbit', 'garmin watch'], crumbs: ['smartwatches', 'activity & fitness trackers'] },
  { id: 'tablet', label: 'Tablets & e-readers', patterns: ['tablet', 'android tablet', 'kids tablet', 'ipad', 'ipad air', 'ipad pro', 'ipad mini', 'galaxy tab', 'fire tablet', 'fire hd', 'e-reader', 'ereader', 'kindle', 'kindle paperwhite', 'kindle scribe', 'drawing tablet', 'digital notebook', 'paper tablet', 'e ink tablet', 'writing tablet'], crumbs: ['tablets', 'ebook readers'] },
  { id: 'phone', label: 'Phones', patterns: ['smartphone', 'cell phone', 'unlocked phone', 'mobile phone', 'iphone', 'pixel'], crumbs: ['cell phones'] },
  { id: 'power', label: 'Power banks, chargers & batteries', patterns: ['power bank', 'portable charger', 'battery pack', 'magsafe battery', 'power station', 'portable power station', 'solar generator', 'charger', 'wall charger', 'usb c charger', 'fast charger', 'car charger', 'wireless charger', 'charging station', 'charging pad', 'charging stand', 'charging dock', 'gan charger', 'batteries', 'rechargeable batteries', 'battery charger'], crumbs: ['portable power banks', 'chargers', 'batteries', 'portable power stations'] },
  // Creator gear
  { id: 'webcam', label: 'Webcams', patterns: ['webcam', 'web camera', 'streaming webcam', 'conference camera'], crumbs: ['webcams'] },
  { id: 'microphone', label: 'Microphones', patterns: ['microphone', 'usb microphone', 'condenser microphone', 'dynamic microphone', 'podcast microphone', 'wireless microphone', 'lavalier microphone', 'lavalier', 'lapel microphone', 'lapel mic', 'mic', 'wireless mic', 'shotgun microphone'], crumbs: ['microphones'] },
  { id: 'camera', label: 'Cameras', patterns: ['camera', 'digital camera', 'mirrorless camera', 'dslr camera', 'dslr', 'action camera', 'vlogging camera', 'instant camera', 'film camera', 'camcorder', '360 camera', 'dash cam', 'dashcam', 'trail camera', 'compact camera', 'point and shoot camera'], crumbs: ['digital cameras', 'action cameras', 'instant cameras', 'dash cameras', 'camcorders'] },
  { id: 'drone', label: 'Drones', patterns: ['drone', 'mini drone', 'camera drone', 'fpv drone', 'quadcopter'], crumbs: ['drones', 'quadcopters'] },
  { id: 'gimbal', label: 'Gimbals, tripods & lights', patterns: ['gimbal', 'gimbal stabilizer', 'stabilizer', 'phone gimbal', 'tripod', 'selfie stick tripod', 'ring light', 'video light', 'led video light', 'light panel', 'key light', 'softbox', 'teleprompter'], crumbs: ['tripods', 'stabilizers', 'continuous output lighting'] },
  { id: 'stream_gear', label: 'Streaming & recording gear', patterns: ['stream deck', 'capture card', 'video capture card', 'audio interface', 'audio mixer', 'mixer', 'voice recorder', 'digital voice recorder', 'audio recorder', 'field recorder', 'streaming controller', 'green screen'], crumbs: ['capture cards', 'audio interfaces'] },
  { id: 'storage', label: 'Storage (SSD, SD, drives)', patterns: ['microsd card', 'microsd', 'microsdxc', 'microsdhc', 'sd card', 'sdxc card', 'memory card', 'cfexpress card', 'external ssd', 'portable ssd', 'internal ssd', 'nvme ssd', 'ssd', 'solid state drive', 'external hard drive', 'portable hard drive', 'hard drive', 'hdd', 'flash drive', 'usb flash drive', 'thumb drive', 'nas'], crumbs: ['memory cards', 'external solid state drives', 'external hard drives', 'usb flash drives', 'internal solid state drives'] },
  // Budget & home office
  { id: 'printer', label: 'Printers & scanners', patterns: ['printer', 'all-in-one printer', 'inkjet printer', 'laser printer', 'photo printer', 'label printer', 'label maker', 'thermal printer', 'scanner', 'document scanner', '3d printer'], crumbs: ['printers', 'scanners', 'label makers'] },
  { id: 'office_gear', label: 'Desk & office gear', patterns: ['keyboard', 'wireless keyboard', 'mechanical keyboard', 'gaming keyboard', 'mouse', 'wireless mouse', 'gaming mouse', 'trackball', 'keyboard and mouse', 'keyboard and mouse combo', 'laptop stand', 'monitor stand', 'monitor arm', 'docking station', 'laptop docking station', 'usb hub', 'usb-c hub', 'usb c hub', 'standing desk', 'desk', 'desk converter', 'office chair', 'paper shredder', 'shredder', 'calculator', 'graphing calculator', 'document camera'], crumbs: ['keyboards', 'mice', 'docking stations', 'usb hubs', 'laptop stands'] },
];

const TYPE_BY_ID = new Map(PRODUCT_TYPES.map(t => [t.id, t]));

export interface TypeRule { type: string; minPrice?: number; maxPrice?: number }
export interface ChannelFilter {
  channelId: string;
  /** Product types this channel uploads (with optional price limits per type). */
  rules: TypeRule[];
  /** Words that block a product for this channel when they appear in the title. */
  blockWords: string[];
  /** When a laptop-type price limit applies and the price is unknown: true = skip, false = allow. */
  requirePriceForLimits: boolean;
}
export type ChannelFilterMap = Record<string, ChannelFilter>;

/**
 * Default filters for all 13 channels (2026-11-22). Every product type belongs to exactly ONE channel,
 * so each channel has its own distinct product line (laptops are split by price).
 */
const BLOCK_WORDS = ['refurbished', 'renewed', 'like-new', 'like new', 'open box', 'pre-owned'];
const f = (channelId: string, rules: TypeRule[], requirePriceForLimits = false): ChannelFilter =>
  ({ channelId, rules, blockWords: [...BLOCK_WORDS], requirePriceForLimits });
const types = (...ids: string[]): TypeRule[] => ids.map(type => ({ type }));
export const DEFAULT_CHANNEL_FILTERS: ChannelFilterMap = {
  'gadget-verse': f('gadget-verse', [{ type: 'laptop', minPrice: 500 }, { type: 'desktop' }], true),   // laptops $500+ and PCs
  'gadget-scope': f('gadget-scope', [{ type: 'laptop', maxPrice: 499.99 }, { type: 'chromebook' }], true), // budget laptops
  'gadget-bits': f('gadget-bits', types('monitor', 'portable_monitor')),                              // monitors
  'tech-space': f('tech-space', types('tv', 'projector', 'streaming')),                                 // TVs & home cinema
  'lyrics-tope': f('lyrics-tope', types('speaker', 'soundbar', 'amplifier')),                           // home audio
  'tech-states': f('tech-states', types('earbuds', 'headphones')),                                      // personal audio
  'gadget-labs': f('gadget-labs', types('wearable')),                                                   // smartwatches & trackers
  'gadget-adda': f('gadget-adda', types('tablet', 'phone')),                                            // tablets & phones
  'tech-buddie': f('tech-buddie', types('power')),                                                      // portable power
  'review-states': f('review-states', types('security', 'smart_home', 'smart_display', 'networking')),  // smart home & security
  'tech-authority': f('tech-authority', types('webcam', 'microphone', 'stream_gear')),                  // streaming & calls
  'tech-verdict': f('tech-verdict', types('camera', 'drone', 'gimbal')),                                // cameras & drones
  'review-galaxy': f('review-galaxy', types('storage', 'printer', 'office_gear')),                      // storage & office
};

/** Merge saved edits over the defaults (unknown types dropped, missing channels filled in). */
export function normalizeChannelFilters(saved: any): ChannelFilterMap {
  const out: ChannelFilterMap = {};
  for (const [id, def] of Object.entries(DEFAULT_CHANNEL_FILTERS)) {
    const s = saved && typeof saved === 'object' ? saved[id] : null;
    if (!s || !Array.isArray(s.rules)) { out[id] = JSON.parse(JSON.stringify(def)); continue; }
    const num = (v: any) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));
    out[id] = {
      channelId: id,
      rules: s.rules.filter((r: any) => r && TYPE_BY_ID.has(r.type)).map((r: any) => ({ type: r.type, minPrice: num(r.minPrice), maxPrice: num(r.maxPrice) })),
      blockWords: Array.isArray(s.blockWords) ? s.blockWords.map((w: any) => String(w).trim().toLowerCase()).filter(Boolean).slice(0, 50) : def.blockWords,
      requirePriceForLimits: typeof s.requirePriceForLimits === 'boolean' ? s.requirePriceForLimits : def.requirePriceForLimits,
    };
  }
  return out;
}

// ── Classification ──────────────────────────────────────────────────────────

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const patternRe = new Map<string, RegExp>();
function reFor(p: string): RegExp {
  let re = patternRe.get(p);
  if (!re) {
    const body = escapeRe(p).replace(/\\-|\s+/g, '[\\s-]?');
    re = new RegExp(`(^|[^a-z0-9+])(${body})(?:s|es)?(?=[^a-z0-9]|$)`, 'gi');
    patternRe.set(p, re);
  }
  re.lastIndex = 0;
  return re;
}

export interface Hit { kind: 'type' | 'accessory'; id: string; start: number; end: number; len: number; pattern: string }

function findHits(text: string): Hit[] {
  const hits: Hit[] = [];
  for (const t of PRODUCT_TYPES) {
    for (const p of t.patterns) {
      const re = reFor(p);
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        const start = m.index + m[1].length;
        hits.push({ kind: 'type', id: t.id, start, end: start + m[0].length - m[1].length, len: p.length, pattern: p });
      }
    }
  }
  for (const p of ACCESSORY_PATTERNS) {
    const re = reFor(p);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const start = m.index + m[1].length;
      hits.push({ kind: 'accessory', id: p, start, end: start + m[0].length - m[1].length, len: p.length, pattern: p });
    }
  }
  return hits;
}

/** Hits not contained inside a longer hit ("laptop" inside "laptop stand" is dropped). */
function outermost(hits: Hit[]): Hit[] {
  return hits.filter(h => !hits.some(o => o !== h && o.start <= h.start && o.end >= h.end && (o.end - o.start) > (h.end - h.start)));
}

/** Lower-case title without brackets/trademarks, split into segments at feature clauses. */
export function titleSegments(title: string): string[] {
  let t = ` ${String(title || '').toLowerCase()} `
    .replace(/[™®©]/g, '')
    .replace(/[‐-―]/g, '-')
    .replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}|【[^】]*】/g, ' ') // "(newest model)", "[GPS 46mm case]", "【5-Yrs Free…】"
    .replace(/\s+/g, ' ');
  t = t.replace(/^\s*amazon\.com\s*:\s*/, ' ').replace(/\sw\//g, ' with ');
  return t.split(/,|\s-\s|\s–\s|\s\|\s|;|:\s|\s(?:with|for|w\/|compatible|featuring|including|includes|up to|powered by|built for|designed for)\s/)
    .map(s => s.trim()).filter(Boolean);
}

/** Title head: the first segment (kept for callers/tests). */
export function titleHead(title: string): string {
  return titleSegments(title)[0] || '';
}

/** Counts like "3 Monitors 2 Computers" (what a KVM switch connects) are not the product type. */
function isCountPhrase(text: string, h: Hit): boolean {
  const word = text.slice(h.start, h.end);
  if (!/s$/.test(word) || /s$/.test(h.pattern)) return false; // only real plurals ("monitors"), not "chromebook plus"
  return /(^|\s)\d+\s$/.test(text.slice(Math.max(0, h.start - 6), h.start));
}

/**
 * Head noun of a segment: start at the first type/accessory word and follow words that sit right
 * next to it (gap of at most 2 words): "laptop backpack" -> backpack, "tv wall mount" -> wall mount,
 * "monitor 100hz fhd ... vesa mount" -> monitor (mount is too far away to belong to the noun).
 */
const MODEL_WORDS = new Set(['pro', 'max', 'plus', 'ultra', 'mini', 'air', 'lite', 'se', 'gen', 'series', 'edition', 'inch', 'in', 'x', 'xl', 'xxl', 'new', 'newest', 'latest', 'model']);

function headNounOf(segment: string): Hit | null {
  const text = ` ${segment} `;
  const hits = outermost(findHits(text)).filter(h => !isCountPhrase(text, h)).sort((a, b) => a.start - b.start || b.len - a.len);
  if (hits.length === 0) return null;
  let cur = hits[0];
  for (const h of hits.slice(1)) {
    if (h.start < cur.end) { if (h.end > cur.end) cur = h; continue; } // overlap: "desktop [computer speakers]", "apple [watch band]"
    const between = text.slice(cur.end, h.start).trim().split(/\s+/).filter(Boolean);
    // "Mouse No Receiver", "Picture Frame & Desk Display": a negation or a joiner ends the noun.
    if (between.some(w => /^(no|without|not|&|and|\+|\/|or)$/.test(w))) break;
    // "Desktop Tower 8GB DDR5 RAM 512GB SSD": a word right after a capacity/spec token is a spec.
    if (between.length && /^\d+(?:\.\d+)?(gb|tb|mb|mah|w|hz)$/.test(between[between.length - 1])) continue;
    // "Docking Station Dual Monitor": what it connects to, not what it is.
    if (between.length && /^(dual|triple|quad|single|multi)$/.test(between[between.length - 1])) continue;
    // Model tokens ("18 pro max", "hw-b750f 5.1") don't separate words; only real words count.
    const realWords = between.filter(w => !/\d/.test(w) && !MODEL_WORDS.has(w)).length;
    if (realWords <= 2) cur = h; else break;
  }
  // "Galaxy Chromebook Go Laptop PC Computer" is a Chromebook, whatever generic word follows.
  if (cur.kind === 'type' && (cur.id === 'laptop' || cur.id === 'desktop')) {
    const cb = hits.find(h => h.id === 'chromebook');
    if (cb) return cb;
  }
  return cur;
}

export interface Classification {
  typeId: string | null;
  typeLabel: string;
  /** 'high' = head noun or breadcrumb; 'low' = found only further into the title (not routed). */
  confidence: 'high' | 'low' | 'none';
  accessory?: string;
  reason: string;
}

export function classifyProduct(title: string, opts: { breadcrumb?: string | string[] } = {}): Classification {
  const crumbText = (Array.isArray(opts.breadcrumb) ? opts.breadcrumb : opts.breadcrumb ? [opts.breadcrumb] : [])
    .map(c => String(c).toLowerCase().trim()).filter(Boolean);
  const lowerTitle = String(title || '').toLowerCase().trim();

  // Spare parts: "For ZBook 15 G4 Laptop Keyboard", "Replacement Battery for ...".
  if (/^for\s/.test(lowerTitle) || /\breplacement\b|\bspare part\b/.test(lowerTitle)) {
    return { typeId: null, typeLabel: 'Replacement part', confidence: 'high', accessory: 'replacement part', reason: 'It is a replacement/spare part, not a main product.' };
  }

  const segments = titleSegments(title);
  // The product type is in the first segment; "Brand Model - Wireless Mouse" puts it in the second.
  let headNoun: Hit | null = null;
  let headSeg = '';
  for (const seg of segments.slice(0, 2)) {
    headNoun = headNounOf(seg);
    if (headNoun) { headSeg = ` ${seg} `; break; }
  }

  // Breadcrumb (deepest crumb first) is the strongest signal when present.
  for (let i = crumbText.length - 1; i >= 0; i--) {
    const c = crumbText[i].replace(/&amp;/g, '&');
    // Parent groups ("Computers & Tablets", "Bags, Cases & Sleeves") never count, only leaf names.
    const leaf = !/[&,]/.test(c);
    const t = PRODUCT_TYPES.find(pt => (pt.crumbs || []).some(k => c === k || (leaf && c.endsWith(` ${k}`))));
    if (t) {
      if (headNoun?.kind === 'accessory') {
        return { typeId: null, typeLabel: 'Accessory', confidence: 'high', accessory: headNoun.id, reason: `"${headNoun.id}" is an accessory, not a ${t.label.toLowerCase()} product.` };
      }
      return { typeId: t.id, typeLabel: t.label, confidence: 'high', reason: `Amazon category "${crumbText[i]}".` };
    }
  }

  if (headNoun) {
    if (headNoun.kind === 'accessory') {
      return { typeId: null, typeLabel: 'Accessory', confidence: 'high', accessory: headNoun.id, reason: `It is a "${headNoun.id}" (accessory), not a main product.` };
    }
    const t = TYPE_BY_ID.get(headNoun.id)!;
    return { typeId: t.id, typeLabel: t.label, confidence: 'high', reason: `Product type "${headSeg.slice(headNoun.start, headNoun.end).trim()}" in the title.` };
  }

  // Fallback: a type word only further into the title. Reported, but never routed automatically.
  const text = ` ${lowerTitle} `;
  const all = outermost(findHits(text)).filter(h => h.kind === 'type' && !isCountPhrase(text, h)).sort((a, b) => a.start - b.start || b.len - a.len);
  if (all[0]) {
    const t = TYPE_BY_ID.get(all[0].id)!;
    return { typeId: t.id, typeLabel: t.label, confidence: 'low', reason: `Product type unclear: "${text.slice(all[0].start, all[0].end).trim()}" only appears later in the title.` };
  }
  return { typeId: null, typeLabel: 'Unknown', confidence: 'none', reason: 'No known product type in the title.' };
}

export function parsePriceValue(price: unknown): number | null {
  const m = String(price ?? '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export interface FilterVerdict { ok: boolean; reason: string }

/** Does this channel's filter accept the product? */
export function channelAccepts(filter: ChannelFilter | undefined, title: string, cls: Classification, price: number | null): FilterVerdict {
  if (!filter) return { ok: false, reason: 'No filter for this channel.' };
  const lower = ` ${String(title || '').toLowerCase()} `;
  const blocked = filter.blockWords.find(w => w && reFor(w).test(lower));
  if (blocked) return { ok: false, reason: `Blocked word "${blocked}".` };
  if (!cls.typeId) return { ok: false, reason: cls.reason };
  if (cls.confidence === 'low') return { ok: false, reason: `${cls.reason} Skipped so nothing off-niche is uploaded.` };
  const rule = filter.rules.find(r => r.type === cls.typeId);
  if (!rule) return { ok: false, reason: `${cls.typeLabel} are not on this channel's list.` };
  const hasLimit = rule.minPrice !== undefined || rule.maxPrice !== undefined;
  if (hasLimit && price === null) {
    return filter.requirePriceForLimits
      ? { ok: false, reason: `${cls.typeLabel} need a known price here (limit ${rule.maxPrice !== undefined ? `≤ $${rule.maxPrice}` : `≥ $${rule.minPrice}`}).` }
      : { ok: true, reason: `${cls.typeLabel} (price unknown, allowed).` };
  }
  if (rule.minPrice !== undefined && price !== null && price < rule.minPrice) return { ok: false, reason: `$${price} is under this channel's $${rule.minPrice} minimum for ${cls.typeLabel.toLowerCase()}.` };
  if (rule.maxPrice !== undefined && price !== null && price > rule.maxPrice) return { ok: false, reason: `$${price} is over this channel's $${rule.maxPrice} limit for ${cls.typeLabel.toLowerCase()}.` };
  return { ok: true, reason: `${cls.typeLabel}${price !== null ? ` at $${price}` : ''}.` };
}

export interface DesignatedResult {
  channelId: string | null;
  classification: Classification;
  price: number | null;
  reason: string;
  /** Verdict per channel (for the filter tester in the UI and logs). */
  perChannel: Record<string, FilterVerdict>;
  /** Every channel whose filter accepts the product (exactly one is required). */
  accepting: string[];
}

/**
 * The one channel a product belongs to. `channelIds` limits the candidates (e.g. active channels);
 * order = priority when two filters accept the same product (first wins).
 */
export function designatedChannel(
  product: { title: string; price?: unknown; breadcrumb?: string | string[] },
  filters: ChannelFilterMap,
  channelIds: string[] = Object.keys(filters),
): DesignatedResult {
  const cls = classifyProduct(product.title, { breadcrumb: product.breadcrumb });
  const price = parsePriceValue(product.price);
  const perChannel: Record<string, FilterVerdict> = {};
  const accepting: string[] = [];
  for (const id of channelIds) {
    const v = channelAccepts(filters[id], product.title, cls, price);
    perChannel[id] = v;
    if (v.ok) accepting.push(id);
  }
  // Fail closed: a product must belong to exactly ONE channel. When several filters accept it the
  // filters overlap; never "first wins" (that once sent every product to Gadget Verse).
  const chosen = accepting.length === 1 ? accepting[0] : null;
  const reason = chosen
    ? `${cls.typeLabel} → ${chosen} (${cls.reason})`
    : accepting.length > 1
      ? `${cls.typeLabel} is accepted by ${accepting.length} channels (${accepting.join(', ')}), so the filters overlap. Not uploaded: give ${cls.typeLabel.toLowerCase()} to one channel only.`
      : cls.typeId ? `${cls.typeLabel}: no active channel accepts it${price !== null ? ` at $${price}` : ''}.` : cls.reason;
  return { channelId: chosen, classification: cls, price, reason, perChannel, accepting };
}

/**
 * Product types claimed by more than one channel with overlapping price ranges
 * (laptops ≥ $500 on one channel and < $500 on another is fine; laptops on two channels is not).
 */
export function findFilterOverlaps(filters: ChannelFilterMap, channelIds: string[] = Object.keys(filters)): { type: string; label: string; channels: string[] }[] {
  const byType = new Map<string, { id: string; lo: number; hi: number }[]>();
  for (const id of channelIds) {
    for (const r of filters[id]?.rules || []) {
      const list = byType.get(r.type) || [];
      list.push({ id, lo: r.minPrice ?? -Infinity, hi: r.maxPrice ?? Infinity });
      byType.set(r.type, list);
    }
  }
  const out: { type: string; label: string; channels: string[] }[] = [];
  for (const [type, list] of byType) {
    const clash = new Set<string>();
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.id !== b.id && a.lo <= b.hi && b.lo <= a.hi) { clash.add(a.id); clash.add(b.id); }
    }
    if (clash.size > 0) out.push({ type, label: TYPE_BY_ID.get(type)?.label || type, channels: [...clash] });
  }
  return out;
}

export const PRODUCT_TYPE_OPTIONS = PRODUCT_TYPES.map(t => ({ id: t.id, label: t.label }));

/**
 * Head analysis for the title engine: the segment that names the product (lower case), its type and
 * accessory words in order, and the head noun. Same rules as classifyProduct().
 */
export function analyzeTitleHead(title: string): { segment: string; hits: Hit[]; head: Hit | null } {
  for (const seg of titleSegments(title).slice(0, 2)) {
    const text = ` ${seg} `;
    const head = headNounOf(seg);
    if (head) {
      const hits = outermost(findHits(text)).filter(h => !isCountPhrase(text, h)).sort((a, b) => a.start - b.start || b.len - a.len);
      return { segment: text, hits, head };
    }
  }
  const first = titleSegments(title)[0] || '';
  return { segment: ` ${first} `, hits: [], head: null };
}

/** Hits and head noun for one already-segmented, lower-case title segment. */
export function analyzeHeadSegment(segmentLower: string): { segment: string; hits: Hit[]; head: Hit | null } {
  const text = ` ${segmentLower} `;
  const head = headNounOf(segmentLower);
  const hits = outermost(findHits(text)).filter(h => !isCountPhrase(text, h)).sort((a, b) => a.start - b.start || b.len - a.len);
  return { segment: text, hits, head };
}
