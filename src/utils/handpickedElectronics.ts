/**
 * Handpicked Electronics (2026-12-16): the top sellers from EVERY kind of electronics.
 *
 * The first version was pinned to Amazon's Computers node, so routers, mice and keyboards flooded it.
 * Now each product family (TVs, earbuds, watches, consoles, robot vacuums...) gets its own search and
 * an equal, capped share of every page, so no family can take over.
 *
 * How the best sellers are found (verified live 2026-12-16): an Electronics search WITHOUT a browse
 * node and with sortBy "Featured" returns the real popular products (AirPods Pro #2, Apple Watch #9,
 * Switch 2 #9). It also drifts off-type, so every result must pass a family's title test, and it is
 * filed under the family it really is (a doorbell found by the camera search counts as a doorbell).
 */

export type HandpickedGroup =
  | 'tv' | 'audio' | 'mobile' | 'wearables' | 'computers' | 'gaming' | 'camera' | 'home' | 'power' | 'appliances' | 'car' | 'office';

export interface HandpickedFamily {
  key: string;
  label: string;
  group: HandpickedGroup;
  /** First query = popularity sweep on the first pass; the others widen the pool on later passes. */
  queries: string[];
  index?: string;
  /** false = the popularity sort drifts too far for this search, use keyword relevance. */
  popular?: boolean;
  match: RegExp;
  reject?: RegExp;
  /** Cheapest price worth a review video; also keeps accessories out. */
  minPrice: number;
  maxSweet: number;
  /** Estimated US Associates rate for this family (check your own account). */
  rate: number;
  /** Places per page (default 4): the most bought families get more. */
  places?: number;
  /** Amazon browse node for this family's keyword searches (keyword relevance, no popularity sort). */
  node?: string;
}

export const HANDPICKED_GROUPS: Array<{ key: HandpickedGroup; label: string }> = [
  { key: 'tv', label: '📺 TV & streaming' },
  { key: 'audio', label: '🎧 Audio' },
  { key: 'mobile', label: '📱 Phones & tablets' },
  { key: 'wearables', label: '⌚ Watches & wearables' },
  { key: 'computers', label: '💻 Computers' },
  { key: 'gaming', label: '🎮 Gaming & VR' },
  { key: 'camera', label: '📸 Cameras & drones' },
  { key: 'home', label: '🏠 Smart home & security' },
  { key: 'power', label: '🔋 Power & charging' },
  { key: 'appliances', label: '🤖 Home appliances' },
  { key: 'car', label: '🚗 Car electronics' },
  { key: 'office', label: '🖨️ Printers & 3D' },
];

/** Priority order: the first 12 families fill page 1, the next 12 page 2, and so on. */
export const HANDPICKED_FAMILIES: HandpickedFamily[] = [
  // Page 1: the biggest buyers' categories
  { key: 'earbuds', places: 5, label: 'Earbuds', group: 'audio', queries: ['wireless earbuds', 'noise cancelling earbuds', 'open ear earbuds'], match: /\b(earbuds?|ear buds?|airpods(?! max)|galaxy buds|in-ear)\b/i, minPrice: 25, maxSweet: 350, rate: 0.03 },
  { key: 'tv', places: 5, label: 'TVs', group: 'tv', queries: ['smart tv', 'oled tv', '65 inch 4k tv', 'qled tv'], match: /\b(smart tv|fire tv|roku tv|google tv|oled tv|qled|\d{2,3}["”]?[- ]?(?:inch)?[- ]?(?:class)?\b.*\btv)\b/i, reject: /\b(stick|cube|soundbar|mount|antenna|remote|projector|monitor|echo|streaming (?:device|player))\b/i, minPrice: 100, maxSweet: 2000, rate: 0.02 },
  { key: 'smartwatch', places: 5, label: 'Smartwatches', group: 'wearables', queries: ['smartwatch', 'gps running watch', 'galaxy watch'], match: /\b(smart ?watch|apple watch|galaxy watch|pixel watch|garmin|amazfit)\b/i, minPrice: 50, maxSweet: 800, rate: 0.04 },
  { key: 'console', places: 5, label: 'Game consoles', group: 'gaming', queries: ['gaming console', 'handheld gaming console', 'nintendo switch 2'], index: 'VideoGames', match: /\b(playstation ?®? ?5|ps5|xbox series|nintendo switch|switch 2|steam deck|rog (?:xbox )?ally|legion go|nex playground|gaming handheld|handheld gaming)\b/i, reject: /\b(controller|headset|charging|game card|remote player|gift card|joy-?con|wheel|for (?:ps5|xbox|nintendo|playstation))\b/i, minPrice: 150, maxSweet: 1000, rate: 0.01 },
  { key: 'security_camera', label: 'Security cameras', group: 'home', queries: ['security camera', 'outdoor security camera system', 'indoor security camera'], match: /\b(security cam(?:era)?s?|outdoor cam|indoor cam|floodlight cam|spotlight cam|stick up cam|blink (?:outdoor|mini|indoor)|eufycam|wyze cam|surveillance)\b/i, reject: /\bdoorbell\b/i, minPrice: 30, maxSweet: 500, rate: 0.04 },
  { key: 'tablet', places: 5, label: 'Tablets', group: 'mobile', queries: ['tablet', 'ipad', 'samsung galaxy tab'], match: /\b(ipad|galaxy tab|fire hd|fire max|tablet)\b/i, reject: /\b(drawing|graphics|pen display|apple pencil|keyboard folio)\b/i, minPrice: 70, maxSweet: 1300, rate: 0.03 },
  { key: 'laptop', places: 8, label: 'Laptops', group: 'computers', node: '565108', queries: ['gaming laptop', '2 in 1 laptop', 'business laptop', 'macbook pro', 'thin and light laptop', 'chromebook'], match: /\b(laptop|macbook|chromebook|notebook computer|vivobook|zenbook|ideapad|thinkpad|inspiron|omnibook|surface laptop|galaxy book\d*|predator helios|legion (?:pro|slim|\d)|rog (?:strix|zephyrus|flow)|tuf gaming [af]\d|xps \d|spectre x360|envy x360|aspire (?:go|\d)|swift (?:go|\d))\b/i, reject: /\b(power bank|dock|docking|stand|screen extender|backpack|charg(?:er|ing)|gan|hub|adapter|cooling|sleeve|for (?:macbook|laptops?))\b/i, minPrice: 150, maxSweet: 2500, rate: 0.025 },
  { key: 'doorbell', label: 'Video doorbells', group: 'home', queries: ['video doorbell'], match: /\bdoorbell\b/i, reject: /\b(chime only|mount|transformer)\b/i, minPrice: 35, maxSweet: 350, rate: 0.04 },
  { key: 'headphones', places: 5, label: 'Headphones', group: 'audio', queries: ['over ear headphones noise cancelling', 'bone conduction headphones'], match: /\b(headphones?|airpods max)\b/i, reject: /\b(gaming|headset|earbuds?)\b/i, minPrice: 35, maxSweet: 600, rate: 0.03 },
  { key: 'phone', places: 5, label: 'Phones', group: 'mobile', queries: ['unlocked smartphone', 'samsung galaxy phone unlocked', 'google pixel phone'], match: /\b(smart ?phone|cell ?phone|galaxy [saz]\d{2}|galaxy z|pixel \d+|iphone \d+|moto g|motorola (?:edge|razr)|oneplus \d+)\b/i, reject: /\b(gimbal|printer|projector|binoculars|lens|tripod|grip|prepaid minutes|buds|watch)\b/i, minPrice: 100, maxSweet: 1500, rate: 0.04 },
  { key: 'robot_vacuum', label: 'Robot vacuums', group: 'appliances', queries: ['robot vacuum', 'robot vacuum and mop self emptying'], index: 'All', match: /\b(robot(?:ic)? (?:vacuum|mop)|roomba|roborock)\b/i, minPrice: 120, maxSweet: 1500, rate: 0.03 },
  { key: 'bluetooth_speaker', label: 'Bluetooth speakers', group: 'audio', queries: ['bluetooth speaker', 'party speaker', 'jbl speaker'], match: /\b(bluetooth speaker|portable speaker|party ?box|jbl (?:charge|flip|clip|go|xtreme|boombox)|soundlink|speaker)\b/i, reject: /\b(soundbar|echo|bookshelf|monitor|car|alexa|stand|tv)\b/i, minPrice: 25, maxSweet: 600, rate: 0.04 },

  // Page 2
  { key: 'streaming', label: 'Streaming devices', group: 'tv', queries: ['streaming device 4k'], match: /\b(fire tv (?:stick|cube)|roku (?:streaming|express|ultra|stick)|streaming (?:stick|device|player)|chromecast|google tv streamer|apple tv 4k)\b/i, minPrice: 20, maxSweet: 200, rate: 0.04 },
  { key: 'soundbar', label: 'Soundbars', group: 'audio', queries: ['soundbar for tv', 'dolby atmos soundbar'], match: /\bsound ?bar\b/i, minPrice: 50, maxSweet: 1200, rate: 0.04 },
  { key: 'smart_speaker', label: 'Smart speakers & displays', group: 'home', queries: ['smart speaker', 'smart display'], match: /\b(echo (?:dot|show|pop|studio|spot|hub)|smart speaker|smart display|nest (?:hub|mini|audio)|homepod|digital (?:photo|picture) frame|all-new echo|amazon echo)\b/i, reject: /\b(charger|charging|power|monitor)\b/i, minPrice: 30, maxSweet: 400, rate: 0.04 },
  { key: 'vr', label: 'VR & smart glasses', group: 'gaming', queries: ['vr headset', 'smart glasses'], index: 'All', match: /\b(meta quest|vr headset|smart glasses|ray-ban meta|ar glasses|xreal|playstation vr)\b/i, reject: /\b(strap|lens|controller grip|facial interface)\b/i, minPrice: 80, maxSweet: 900, rate: 0.03 },
  { key: 'monitor', places: 5, label: 'Monitors', group: 'computers', queries: ['computer monitor', 'gaming monitor', 'portable monitor'], match: /\bmonitor\b/i, reject: /\b(baby|arm|mount|stand|light bar|blood|heart|studio monitor|speaker|headphones?|watch|pet|air quality)\b/i, minPrice: 80, maxSweet: 1200, rate: 0.025 },
  { key: 'action_camera', label: 'Action & 360 cameras', group: 'camera', queries: ['action camera', '360 camera'], match: /\b(action cam(?:era)?|gopro|osmo (?:action|pocket|360|nano)|insta360|360 camera)\b/i, reject: /\b(gimbal|selfie stick|battery|mount|accessor|flow)\b/i, minPrice: 60, maxSweet: 900, rate: 0.04 },
  { key: 'ereader', label: 'E-readers', group: 'mobile', queries: ['e reader'], match: /\b(kindle|kobo|e-?reader|ebook reader|boox)\b/i, minPrice: 80, maxSweet: 500, rate: 0.04 },
  { key: 'power_bank', label: 'Power banks', group: 'power', queries: ['power bank', 'laptop power bank'], match: /\b(power bank|portable charger)\b/i, reject: /\bpower station\b/i, minPrice: 20, maxSweet: 250, rate: 0.04 },
  { key: 'projector', label: 'Projectors', group: 'tv', queries: ['projector 4k', 'portable projector'], match: /\bprojector\b/i, reject: /\b(screen|mount|star|galaxy|stand|night light)\b/i, minPrice: 60, maxSweet: 2000, rate: 0.04 },
  { key: 'mesh_router', label: 'Wi-Fi routers', group: 'computers', queries: ['mesh wifi router'], match: /\b(router|mesh wi-?fi|eero|deco)\b/i, minPrice: 50, maxSweet: 600, rate: 0.025 },
  { key: 'drone', label: 'Drones', group: 'camera', queries: ['drone with camera', 'dji drone'], index: 'All', popular: false, match: /\b(drone|dji (?:mini|air|mavic|neo|flip))\b/i, reject: /\b(battery|propeller|landing pad|bag)\b/i, minPrice: 50, maxSweet: 1500, rate: 0.04 },
  { key: 'fitness_tracker', label: 'Fitness trackers & smart rings', group: 'wearables', queries: ['fitness tracker', 'smart ring'], match: /\b(fitness tracker|fitbit|smart ring|oura|galaxy ring|whoop|activity tracker)\b/i, minPrice: 35, maxSweet: 500, rate: 0.04 },

  // Page 3
  { key: 'cordless_vacuum', label: 'Cordless vacuums', group: 'appliances', queries: ['cordless stick vacuum', 'dyson vacuum'], index: 'All', match: /\b(cordless .*vacuum|stick vacuum|dyson (?:v\d+|cyclone|gen5))\b/i, reject: /\b(robot|filter|car vacuum|handheld only)\b/i, minPrice: 70, maxSweet: 900, rate: 0.03 },
  { key: 'camera', label: 'Cameras', group: 'camera', queries: ['mirrorless camera', 'digital camera', 'instant camera'], match: /\b(mirrorless|dslr|digital camera|instant camera|instax|polaroid|vlog(?:ging)? camera|powershot|eos r\d*|zv-e?\d+)\b/i, reject: /\b(film pack|instant film|bag|lens only|battery|tripod)\b/i, minPrice: 50, maxSweet: 2500, rate: 0.04 },
  { key: 'desktop', label: 'Desktops & mini PCs', group: 'computers', queries: ['desktop computer', 'mini pc'], match: /\b(desktop (?:computer|pc)|desktop, |gaming desktop|mini pc|mac mini|imac|all-in-one (?:desktop|computer)|gaming pc)\b/i, reject: /\b(speaker|fan|processor|laptop|headset|mouse|keyboard|stand)\b/i, minPrice: 130, maxSweet: 2500, rate: 0.025 },
  { key: 'power_station', label: 'Power stations', group: 'power', queries: ['portable power station', 'solar generator'], index: 'All', popular: false, match: /\b(power station|solar generator)\b/i, reject: /\b(bag|cable)\b/i, minPrice: 90, maxSweet: 2000, rate: 0.04 },
  { key: 'smart_lock', label: 'Smart locks', group: 'home', queries: ['smart lock front door'], index: 'All', match: /\bsmart (?:door )?lock|fingerprint .*lock|\b(?:schlage encode|august|ultraloq|yale assure)\b/i, reject: /\b(padlock|cabinet|luggage)\b/i, minPrice: 40, maxSweet: 400, rate: 0.03 },
  { key: 'air_purifier', label: 'Air purifiers', group: 'appliances', queries: ['air purifier for home'], index: 'All', popular: false, match: /\bair purifier\b/i, reject: /\b(replacement|filter for|filter,|filters? compatible)\b/i, minPrice: 40, maxSweet: 600, rate: 0.03 },
  { key: 'charger', label: 'Chargers & stations', group: 'power', queries: ['usb c charger', 'wireless charging station 3 in 1'], match: /\b(charging station|wireless charger|usb-? ?c (?:wall )?charger|gan (?:phone )?charger|charger block|charging blocks?|magsafe charger|prime charger|wall charger)\b/i, reject: /\b(laptop charger for|power bank|cable only)\b/i, minPrice: 20, maxSweet: 160, rate: 0.04 },
  { key: 'dash_cam', label: 'Dash cams', group: 'car', queries: ['dash cam front and rear'], match: /\bdash ?cam(?:era)?\b/i, reject: /\b(hardwire|sd card|mount)\b/i, minPrice: 40, maxSweet: 450, rate: 0.04 },
  { key: 'gaming_headset', label: 'Gaming headsets & controllers', group: 'gaming', queries: ['gaming headset', 'wireless game controller'], index: 'VideoGames', match: /\b(gaming headset|headset|wireless controller|game controller|dualsense|playstation portal|remote player)\b/i, reject: /\bvr\b/i, minPrice: 30, maxSweet: 350, rate: 0.02 },
  { key: 'storage', label: 'Portable SSDs & drives', group: 'computers', queries: ['portable ssd', 'external hard drive'], match: /\b(portable ssd|external (?:ssd|solid state|hard drive)|portable (?:hard drive|external)|nvme|internal ssd)\b/i, reject: /\b(enclosure|adapter|case)\b/i, minPrice: 45, maxSweet: 500, rate: 0.025 },
  { key: 'printer', label: 'Printers', group: 'office', queries: ['all in one wireless printer', 'photo printer'], index: 'OfficeProducts', match: /\bprinter\b/i, reject: /\b(3d|ink cartridge|paper|toner|cable|stand|cartridges?)\b/i, minPrice: 45, maxSweet: 600, rate: 0.04 },
  { key: 'jump_starter', label: 'Jump starters & tire inflators', group: 'car', queries: ['jump starter', 'portable tire inflator'], index: 'All', popular: false, match: /\b(jump starter|tire inflator)\b/i, minPrice: 35, maxSweet: 250, rate: 0.04 },

  // Page 4
  { key: 'webcam_mic', label: 'Webcams & microphones', group: 'camera', queries: ['webcam', 'wireless lavalier microphone', 'usb microphone'], match: /\b(webcam|microphone|lavalier|dji mic)\b/i, reject: /\b(headset|headphones|earbuds|stand|filter|karaoke|speaker)\b/i, minPrice: 25, maxSweet: 350, rate: 0.04 },
  { key: 'printer_3d', label: '3D printers', group: 'office', queries: ['3d printer'], index: 'All', popular: false, match: /\b3d printer\b/i, reject: /\b(filament|nozzle|enclosure|plate|resin,)\b/i, minPrice: 130, maxSweet: 1500, rate: 0.04 },
  { key: 'thermostat', label: 'Thermostats & smart lighting', group: 'home', queries: ['smart thermostat', 'smart light bulbs kit'], index: 'All', match: /\b(smart thermostat|learning thermostat|nest thermostat|ecobee|philips hue|govee|smart (?:light|bulb)s?)\b/i, minPrice: 30, maxSweet: 300, rate: 0.03 },
  { key: 'carplay', label: 'CarPlay & car stereos', group: 'car', queries: ['wireless carplay screen', 'wireless carplay adapter'], popular: false, match: /\b(carplay|android auto|car stereo)\b/i, reject: /\b(cable|dash ?cam|mount)\b/i, minPrice: 30, maxSweet: 500, rate: 0.04 },
  { key: 'tracker', label: 'Bluetooth trackers', group: 'mobile', queries: ['bluetooth tracker tag'], match: /\b(airtag|smarttag|bluetooth tracker|luggage tracker|tile (?:by|mate|pro))\b/i, reject: /\b(holder|case|keychain for|photo|blind box)\b/i, minPrice: 20, maxSweet: 120, rate: 0.04 },
  { key: 'turntable_speakers', label: 'Turntables & home speakers', group: 'audio', queries: ['bookshelf speakers', 'bluetooth turntable'], match: /\b(turntable|record player|bookshelf speakers?|powered speakers?|studio monitors?)\b/i, reject: /\b(stylus|needle|stand|mat)\b/i, minPrice: 50, maxSweet: 800, rate: 0.04 },
  { key: 'personal_care', label: 'Personal care tech', group: 'appliances', queries: ['electric toothbrush', 'electric shaver', 'hair dryer dyson shark'], index: 'All', popular: false, match: /\b(electric toothbrush|sonicare|electric shaver|electric razor|hair dryer|flexstyle|airwrap)\b/i, reject: /\b(replacement|brush heads?|refill|holder)\b/i, minPrice: 35, maxSweet: 600, rate: 0.03 },
  { key: 'kitchen', label: 'Smart kitchen', group: 'appliances', queries: ['air fryer', 'espresso machine', 'countertop ice maker'], index: 'All', popular: false, match: /\b(air fryer|espresso machine|ice maker|coffee (?:maker|machine)|multi-?cooker|pressure cooker)\b/i, reject: /\b(liners?|accessor|cookbook|filters?,|replacement|cleaner|pods)\b/i, minPrice: 50, maxSweet: 800, rate: 0.045 },
  { key: 'pc_gear', label: 'Keyboards & mice', group: 'computers', queries: ['logitech wireless mouse keyboard'], match: /\b(mouse|keyboard)\b/i, reject: /\b(ipad|tablet|pad\b|mat|trap|wrist)\b/i, minPrice: 30, maxSweet: 250, rate: 0.025 },
];

/** Listings FOR a product, not the product itself ("Case for iPad", "Compatible with Apple Watch"). */
const ACCESSORY_LISTING = /\b(compatible with|replacement (?:part|filter|battery|remote|band|ear)|(?:case|cover|strap|bands?|mount|stand|charger|skin|sleeve|holder|cable|remote|screen protector|protector|lens|tips) for|screen protector|protection plan|gift card|carrying case|refurbished|renewed|pre-?owned)\b/i;

const titleHead = (title: string) => String(title || '').split('|')[0].slice(0, 130);

/** The family a listing really belongs to (the searched family is tried first), or undefined. */
export function handpickedFamilyOf(title: string, preferredKey?: string): HandpickedFamily | undefined {
  const head = titleHead(title);
  if (ACCESSORY_LISTING.test(head)) return undefined;
  const fits = (f: HandpickedFamily) => f.match.test(head) && !f.reject?.test(head);
  const preferred = HANDPICKED_FAMILIES.find((f) => f.key === preferredKey);
  if (preferred && fits(preferred)) return preferred;
  return HANDPICKED_FAMILIES.find(fits);
}

export interface HandpickedSeed {
  q: string;
  node: string;             // '' = no browse node: search all of Electronics
  index: string;
  sort?: 'Featured';
  minPrice: number;
  family: string;
}

/**
 * Pass 1 = every family's main search (popularity sorted), pass 2+ = their other searches.
 * With groups selected, only those groups' families run.
 */
export function handpickedSeeds(groups: string[] = []): HandpickedSeed[] {
  const fams = groups.length ? HANDPICKED_FAMILIES.filter((f) => groups.includes(f.group)) : HANDPICKED_FAMILIES;
  const out: HandpickedSeed[] = [];
  const depth = Math.max(...fams.map((f) => f.queries.length));
  for (let i = 0; i < depth; i++) {
    for (const f of fams) {
      if (!f.queries[i]) continue;
      // With a node, Featured makes Amazon ignore the keywords, so node searches use relevance.
      const sort = f.node || f.popular === false ? undefined : 'Featured';
      out.push({ q: f.queries[i], node: f.node || '', index: f.index || 'Electronics', sort, minPrice: f.minPrice, family: f.key });
    }
  }
  return out;
}

/**
 * Amazon's own best-seller lists (verified live 2026-12-18): a browse node + sortBy "Featured" returns
 * that category's best sellers in order, 10 per itemPage, 10 pages deep (laptops: MacBook Air #5,
 * MacBook Neo #3, Dell Chromebook #13...). Page N of Handpicked shows places N of every list, so the
 * top products of every big category are never missed. Mixed lists (cameras also hold doorbells and
 * Echo Shows) are fine: every item is filed by its title. Phones and speakers have no clean list
 * (renewed phones, phone parts), so they rely on their keyword searches.
 */
export const HANDPICKED_BESTSELLER_LISTS: Array<{ key: string; node: string; groups: HandpickedGroup[]; family?: string; perPage?: number }> = [
  { key: 'laptop', node: '565108', groups: ['computers'], family: 'laptop', perPage: 2 },
  { key: 'tv', node: '172659', groups: ['tv'], family: 'tv' },
  { key: 'headphones', node: '172541', groups: ['audio'] },
  { key: 'smartwatch', node: '7939901011', groups: ['wearables'], family: 'smartwatch' },
  { key: 'tablet', node: '1232597011', groups: ['mobile'] },
  { key: 'monitor', node: '1292115011', groups: ['computers'], family: 'monitor' },
  { key: 'desktop', node: '565098', groups: ['computers'], family: 'desktop' },
  { key: 'console', node: '20972781011', groups: ['gaming'] },
  { key: 'camera', node: '502394', groups: ['camera', 'home'] },
  { key: 'security', node: '524136', groups: ['home'] },
  { key: 'streaming', node: '13447451', groups: ['tv', 'home'] },
];

export const MAX_ITEM_PAGE = 10;

export interface HandpickedJob extends HandpickedSeed { itemPage: number; list?: string }

/**
 * The searches one Handpicked page runs: the next places of every best-seller list (laptops get two
 * list pages, so 20 laptops per page), then the next slice of every family's keyword searches.
 */
export function handpickedPageJobs(page: number, groups: string[] = [], rotationPerPage = 10): { jobs: HandpickedJob[]; hasMore: boolean } {
  const jobs: HandpickedJob[] = [];
  const lists = HANDPICKED_BESTSELLER_LISTS.filter((l) => !groups.length || l.groups.some((g) => groups.includes(g)));
  let listsLeft = false;
  for (const l of lists) {
    const per = l.perPage || 1;
    for (let j = 0; j < per; j++) {
      const itemPage = (page - 1) * per + j + 1;
      if (itemPage <= MAX_ITEM_PAGE) jobs.push({ q: l.key, node: l.node, index: 'Electronics', sort: 'Featured', minPrice: 0, family: l.family || '', itemPage, list: l.key });
    }
    if (page * per < MAX_ITEM_PAGE) listsLeft = true;
  }
  // Families a best-seller list already covers wait their turn: the others are searched first.
  const listed = new Set(['laptop', 'tv', 'earbuds', 'headphones', 'smartwatch', 'tablet', 'ereader', 'monitor', 'desktop', 'console', 'gaming_headset', 'security_camera', 'doorbell', 'smart_speaker', 'streaming', 'camera']);
  const passOf = new Map<string, number>();
  const seeds = handpickedSeeds(groups)
    .map((s, i) => { const pass = passOf.get(s.family) || 0; passOf.set(s.family, pass + 1); return { s, i, rank: pass * 2 + (listed.has(s.family) ? 1 : 0) }; })
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((x) => x.s);
  const n = groups.length ? Math.max(rotationPerPage, 12 - jobs.length) : rotationPerPage;
  let rotationLeft = false;
  if (seeds.length) {
    for (let i = 0; i < n; i++) {
      const idx = (page - 1) * n + i;
      const itemPage = Math.floor(idx / seeds.length) + 1;
      if (itemPage > MAX_ITEM_PAGE) break;
      jobs.push({ ...seeds[idx % seeds.length], itemPage });
    }
    rotationLeft = Math.floor((page * n) / seeds.length) + 1 <= MAX_ITEM_PAGE;
  }
  return { jobs, hasMore: listsLeft || rotationLeft };
}

/** Places per page for a family: its own share when searched or listed, else one. */
export function handpickedPlaces(familyKey: string | undefined, searched: boolean, typeSelected: boolean): number {
  const f = HANDPICKED_FAMILIES.find((x) => x.key === familyKey);
  const base = f?.places || 4;
  if (typeSelected) return base * 2 + 2;
  return searched ? base : 1;
}

/** Brand cap inside each family (Apple can show a MacBook, AirPods and an iPad on one page). */
export function capPerBrandFamily<T extends { brand?: string; title: string; family?: string }>(items: T[], perBrand = 3): T[] {
  const used = new Map<string, number>();
  return items.filter((p) => {
    const raw = (p.brand || '').trim().toLowerCase();
    const brand = raw && raw !== 'unknown' ? raw : p.title.trim().split(/\s+/)[0].toLowerCase();
    const k = `${brand}|${p.family || ''}`;
    const c = used.get(k) || 0;
    if (c >= perBrand) return false;
    used.set(k, c + 1);
    return true;
  });
}

/** "Top selling" floor: a real Amazon rank is required, so slow or unproven listings never appear. */
export function isProvenSeller(websiteSalesRank?: number, categoryRank?: number): boolean {
  if (websiteSalesRank) return websiteSalesRank <= 20000;
  return Boolean(categoryRank && categoryRank <= 20);
}

/**
 * Keep the best products first but spread the families out: each extra product of a family already
 * shown costs it points, so the top of the page is a real mix instead of one hot category.
 */
export function spreadFamilies<T>(sorted: T[], familyOf: (x: T) => string | undefined, scoreOf: (x: T) => number, penalty: number | ((family: string) => number) = 6): T[] {
  const penaltyOf = (f: string) => (typeof penalty === 'number' ? penalty : penalty(f));
  const pool = [...sorted];
  const used = new Map<string, number>();
  const out: T[] = [];
  while (pool.length) {
    let best = 0;
    let bestScore = -Infinity;
    pool.forEach((x, i) => {
      const s = scoreOf(x) - penaltyOf(familyOf(x) || '') * (used.get(familyOf(x) || '') || 0);
      if (s > bestScore) { bestScore = s; best = i; }
    });
    const [x] = pool.splice(best, 1);
    used.set(familyOf(x) || '', (used.get(familyOf(x) || '') || 0) + 1);
    out.push(x);
  }
  return out;
}

/** Sizes, colours and storage options of one product share Amazon's overall rank: same key = same product. */
export function handpickedProductKey(p: { asin: string; brand?: string; family?: string; websiteSalesRank?: number }): string {
  return p.family && p.websiteSalesRank ? `${(p.brand || '').toLowerCase()}|${p.family}|#${p.websiteSalesRank}` : p.asin;
}

/** The first `n` products with at most `perFamily` of each family; order is kept. */
export function capPerFamily<T>(sorted: T[], familyOf: (x: T) => string | undefined, perFamily: number, n = Infinity): T[] {
  const used = new Map<string, number>();
  const out: T[] = [];
  for (const x of sorted) {
    const f = familyOf(x);
    if (f) {
      const c = used.get(f) || 0;
      if (c >= perFamily) continue;
      used.set(f, c + 1);
    }
    out.push(x);
    if (out.length >= n) break;
  }
  return out;
}
