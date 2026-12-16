/**
 * YouTube search-demand scoring (2026-11-20, server-side only).
 *
 * Amazon sales rank says people BUY a product; it does not say anyone SEARCHES YouTube for it.
 * Listings like "Laptop Computer New" sell but get 0–10 views, so discovery now asks YouTube's own
 * search autocomplete (free, no key) whether real searches exist for:
 *   1. "{brand model}"                 → are people searching the product at all?
 *   2. "{brand model} review"          → are they researching it before buying?
 *   3. "best {product type} under {$}" → is the buying topic searched (roundup potential)?
 *
 * Score 0–100. A product with no real brand + model in its name scores 0 without any request,
 * and a product whose name gets no matching suggestions scores 0 ("no YouTube search demand").
 *
 * Etiquette: ≤2 requests/s (one shared queue), 7-day disk cache (data/yt_demand_cache.json),
 * and only the product query text is sent: no cookies, keys, account or user data.
 *
 * Optional competition check (YouTube Data API search.list, 100 quota units per call) for the
 * top-N candidates only, OFF unless YT_COMPETITION_CHECK=1 and a key is set.
 */

import axios from 'axios';
import fs from 'fs';
import path from 'path';

// ─── Types ──────────────────────────────────────────────────────────────────

export interface YouTubeCompetition {
  /** Videos about "{name} review" uploaded in the last 12 months (search.list totalResults, capped). */
  recentVideos: number;
  /** Total views of the top recent results (up to 25). */
  recentViews: number;
  /** Highest single-video view count among them. */
  topViews: number;
  checkedAt: number;
}

export interface YouTubeDemand {
  /** 0–100. 0 = nobody searches YouTube for this product (or it has no real brand + model). */
  score: number;
  /** The "brand model" phrase searched, e.g. "jbl charge 6". Empty when the name has none. */
  queryName: string;
  /** Autocomplete suggestions that name the product. */
  productMatches: number;
  /** Suggestions for "{name} review" that name the product. */
  reviewMatches: number;
  /** Suggestions for the "best {type} under {$}" topic (0 when no type/price). */
  topicMatches: number;
  topicQuery?: string;
  /** Plain-English summary for the UI. */
  label: string;
  /** Set when the product should not get a video. */
  skip?: string;
  competition?: YouTubeCompetition;
}

// ─── Brand + model extraction ───────────────────────────────────────────────

/** Brands with real YouTube search volume (lowercase). Multi-word brands first. */
const KNOWN_BRANDS = [
  'western digital', 'cooler master', 'turtle beach', 'be quiet', 'lian li', 'sk hynix', 'amazon basics', 'blue yeti', 'g.skill',
  'apple', 'samsung', 'dell', 'alienware', 'hp', 'lenovo', 'asus', 'acer', 'msi', 'microsoft', 'razer', 'lg', 'gigabyte', 'aorus',
  'sony', 'logitech', 'corsair', 'steelseries', 'hyperx', 'nzxt', 'noctua', 'thermaltake', 'crucial', 'kingston', 'sandisk', 'wd',
  'seagate', 'lexar', 'intel', 'amd', 'nvidia', 'zotac', 'pny', 'evga', 'sapphire', 'xfx', 'tp-link', 'netgear', 'eero', 'google',
  'amazon', 'ubiquiti', 'linksys', 'synology', 'qnap', 'anker', 'ugreen', 'belkin', 'canon', 'epson', 'brother', 'benq', 'viewsonic',
  'aoc', 'philips', 'sceptre', 'koorui', 'beelink', 'minisforum', 'gmktec', 'skytech', 'cyberpowerpc', 'ibuypower', 'elgato', 'rode',
  'jbl', 'bose', 'bambu', 'creality', 'kindle', 'remarkable', 'boox', 'xiaomi', 'oneplus', 'keychron', 'redragon', 'glorious', 'wacom',
  'xp-pen', 'huion', 'apc', 'cyberpower', 'ergotron', 'edifier', 'sennheiser', 'audio-technica', 'shure', 'beats', 'soundcore', 'skullcandy',
  'marshall', 'ultimate ears', 'sonos', 'dji', 'gopro', 'insta360', 'garmin', 'fitbit', 'amazfit', 'nothing', 'motorola', 'tcl', 'hisense',
  'roku', 'vizio', 'ring', 'arlo', 'wyze', 'eufy', 'blink', 'govee', 'philips hue', 'baseus', 'ecoflow', 'jackery', 'roborock', 'ecovacs',
  'irobot', 'roomba', 'shark', 'dyson', 'ninja', 'instant pot', 'cosori', 'breville', 'nikon', 'fujifilm', 'panasonic', 'jabra', 'hp omen',
  'chuwi', 'teclast', 'jumper', 'gateway', 'framework', 'machenike', 'thunderobot', 'blackview', 'ulefone', 'oukitel', 'fire tv',
  // Consumer electronics beyond PCs (2026-12-16): these were scored "0 searches" only because the brand was unknown.
  'nintendo', 'meta', 'levoit', 'noco', 'insignia', 'viofo', 'rove', 'oura', 'whoop', 'shokz', 'bluetti', 'gooloo', 'wolfbox', 'oral-b',
  'kodak', 'kobo', 'aqara', 'august', 'schlage', 'yale', 'ultraloq', 'bissell', 'tineco', 'dreame', 'mova', 'narwal', 'ecobee', 'valve',
  'polaroid', 'akaso', '70mai', 'flashforge', 'elegoo', 'anycubic', 'liene', 'xreal', 'ray-ban', 'waterpik', 'therabody', 'tapo',
  'reolink', 'lorex', 'aosu', 'iniu', 'aurzen', 'nebula', 'xgimi', 'yaber', 'delonghi', 'keurig', 'cuisinart', 'chefman', 'dreo', 'winix',
  'coway', 'lefant', 'tikom', 'klipsch', 'polk', 'yamaha', 'denon', 'audioengine', 'victrola', 'tile', 'chipolo', 'life360', 'vtech',
  'owala', 'braun', 'norelco', 'conair', 'carpuride', 'atoto', 'pioneer', 'kenwood', 'potensic', 'holy stone', 'hoverair',
];
const BRAND_RE = new RegExp(`^(${KNOWN_BRANDS.map(b => b.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')).join('|')})\\b`, 'i');

/** Words that describe, never identify: they end the model phrase and never count as a model. */
const GENERIC = new Set(`
  laptop laptops notebook computer computers pc desktop tower monitor display screen touchscreen touch inch inches in
  2-in-1 convertible ultra-light ultralight ultra-thin
  new newest latest upgraded premium business home student students office everyday thin light lightweight slim-line portable
  gaming gamer pro-grade professional powerful fast high performance edition model version series gen generation
  with and for the a an of by to plus ai copilot windows win chrome chromeos os macos android
  intel amd ryzen core celeron pentium athlon snapdragon processor cpu gpu graphics nvidia geforce rtx gtx radeon iris uhd
  ram memory ssd hdd emmc storage tb gb mb ghz hz fhd hd uhd qhd 4k 2k 1080p ips oled led lcd anti-glare backlit keyboard
  wifi wi-fi bluetooth wireless wired usb usb-c type-c hdmi webcam camera fingerprint numeric keypad
  speaker speakers headphones headphone earbuds earphones headset microphone mic mouse charger power bank cable adapter
  smart watch smartwatch tablet phone router printer tv projector case cover stand bag sleeve kit bundle pack set
  black white silver gray grey blue red green pink gold rose purple color colour
  waterproof rugged noise cancelling canceling active powered bookshelf hi-res stereo bass portable-speaker
  renewed refurbished certified official original genuine compatible replacement
`.trim().split(/\s+/));

/** Known product-line names (count as a model even without digits: "Dell Inspiron", "Lenovo IdeaPad"). */
const SERIES = new Set(`
  ideapad thinkpad thinkbook legion yoga loq chromebook vivobook zenbook rog tuf strix zephyrus flow expertbook proart
  inspiron latitude xps vostro precision alienware pavilion envy spectre omen victus elitebook probook zbook stream
  aspire swift nitro predator spin travelmate macbook imac ipad galaxy surface
  stealth raider katana cyborg prestige titan vector sword crosshair bravo blade
  charge flip clip xtreme boombox tune endurance quietcomfort soundlink wonderboom megaboom
  airpods beats solo powerbeats wh-1000xm4 wh-1000xm5 wf-1000xm5 linkbuds soundcore liberty
  echo kindle paperwhite oasis scribe firestick
  odyssey viewfinity ultragear ultrafine
  go pulse partybox quest vivoactive forerunner venu fenix instinct inspire versa charge sense osmo mavic mini neo avata hero
  mx master anywhere keys ergo pebble lift g502 g305 superlight deathadder basilisk viper huntsman blackwidow
  `.trim().split(/\s+/));

const YEAR_RE = /^(19|20)\d{2}$/;
const SIZE_RE = /^\d{1,2}(\.\d)?("|”|in|inch)?$/;           // 14, 15.6, 17"
const SPEC_RE = /^\d+(\.\d+)?(gb|tb|mb|ghz|hz|w|mah|mm|lbs?|kg|oz|ft|m|v|a|wh)$/i;
const MIXED_RE = /^(?=.*[a-z])(?=.*\d)[a-z0-9-]{2,}$/i;      // r1280t, 15irh10, x1, m3, 1000xm5

export interface BrandModel {
  brand: string;
  model: string;          // model words after the brand, lowercase
  name: string;           // "brand model", lowercase — the YouTube query
  tokens: string[];       // words that must all appear in a matching suggestion
  /** Shorter names to try when the full one has no suggestions ("acer chromebook spin 314 cp314-2hn" → "acer chromebook spin 314"). */
  fallbacks: Array<{ name: string; tokens: string[] }>;
}

/** A model must contain an identifying word, and cannot be only sizes/years ("HP 15", "HP 2027"). */
function isRealModel(model: string[]): boolean {
  if (!model.length) return false;
  const identifying = model.filter(w => SERIES.has(w) || MIXED_RE.test(w) || (/^[a-z][a-z-]{2,}$/.test(w) && !GENERIC.has(w)));
  return identifying.length > 0 && !model.every(w => SIZE_RE.test(w) || YEAR_RE.test(w));
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[™®©]/g, '').replace(/[“”"]/g, '"').replace(/\s+/g, ' ').trim();

/**
 * "Lenovo IdeaPad Slim 3 15.6" FHD Laptop, Ryzen 5…" → { name: "lenovo ideapad slim 3" }.
 * Returns null when the title has no recognised brand or no real model ("Laptop Computer New",
 * "HP 2027 Everyday Laptop", "15 Laptop AI"): those get 0 demand without asking YouTube.
 */
export function extractBrandModel(title: string, brand?: string): BrandModel | null {
  const head = norm(String(title || '').split(/[,|–—(\[{:;]| - /)[0]);
  if (!head) return null;

  let b = '';
  let rest = head;
  const brandNorm = norm(brand || '');
  const m = head.match(BRAND_RE);
  if (m) { b = m[1].toLowerCase(); rest = head.slice(m[0].length).trim(); }
  else if (brandNorm && head.startsWith(brandNorm + ' ') && brandNorm.length >= 2 && !GENERIC.has(brandNorm) && BRAND_RE.test(brandNorm)) {
    b = brandNorm; rest = head.slice(brandNorm.length).trim();
  }
  if (!b) return null;

  const words = rest.split(' ').map(w => w.replace(/^[^a-z0-9]+|[^a-z0-9+-]+$/gi, '')).filter(Boolean);
  const model: string[] = [];
  let skippedLead = 0;
  for (const w of words) {
    if (model.length >= 4) break;
    if (w === b || model.includes(w)) continue;             // "HP HP 15", "HP 14 14\""
    const generic = (GENERIC.has(w) && !SERIES.has(w)) || YEAR_RE.test(w);
    // Leading filler before the model ("Lenovo Laptop V15", "Lenovo 2026 IdeaPad 5a") is skipped.
    if (generic && model.length === 0 && skippedLead < 3) { skippedLead++; continue; }
    if (generic || SPEC_RE.test(w)) break;
    if (/^\d+\.\d+$/.test(w) || /inch(es)?$/.test(w) || /^\d+(\.\d+)?in$/.test(w)) break; // 15.6, 13-inch, 15in
    model.push(w);
  }
  // Trailing bare screen sizes after a real series word stay ("Inspiron 15").
  if (!isRealModel(model)) return null;

  const fallbacks: BrandModel['fallbacks'] = [];
  for (let n = model.length - 1; n >= 1 && fallbacks.length < 2; n--) {
    const m2 = model.slice(0, n);
    if (isRealModel(m2)) fallbacks.push({ name: `${b} ${m2.join(' ')}`, tokens: [b, ...m2] });
  }
  const modelStr = model.join(' ');
  return { brand: b, model: modelStr, name: `${b} ${modelStr}`, tokens: [b, ...model], fallbacks };
}

/** Products everyone calls by a short name that the title does not spell that way. */
const COMMON_NAMES: Array<[RegExp, string]> = [
  [/playstation ?5 pro|ps5 pro/, 'ps5 pro'], [/playstation ?(5 )?portal/, 'playstation portal'], [/dualsense edge/, 'dualsense edge'], [/dualsense/, 'ps5 controller'],
  [/^(?:sony )?(?:playstation ?5|ps5)\b/, 'ps5'], [/nintendo switch ?2/, 'nintendo switch 2'], [/nintendo switch lite/, 'nintendo switch lite'],
  [/nintendo switch.*oled/, 'nintendo switch oled'], [/xbox series x/, 'xbox series x'], [/xbox series s/, 'xbox series s'], [/xbox ally/, 'rog xbox ally'],
  [/steam deck/, 'steam deck'], [/nex playground/, 'nex playground'], [/quest 3s/, 'meta quest 3s'], [/quest 3\b/, 'meta quest 3'], [/quest pro/, 'meta quest pro'],
  [/ray-?ban.*meta|meta.*ray-?ban/, 'ray ban meta glasses'], [/oura ring 5/, 'oura ring 5'], [/oura ring 4/, 'oura ring 4'], [/whoop 5/, 'whoop 5.0'],
  [/roku.*select series/, 'roku select series'], [/insignia.*f50/, 'insignia f50'], [/apple tv 4k/, 'apple tv 4k'],
];
const NOT_A_MODEL = /^(\d+k|\d+p|\d+in\d+|\d+-in-\d+|\d+(st|nd|rd|th)|wifi\d|usb\w*|ip[x\d]\d|bt\d|h\.?26\d|mp\d|\d+x|x\d+|\d+d|\d+(ml|qt|cup|pack|pcs|mp|fps|nits|dpi|pa|db|mins?|hrs?|h|ch|k|ah|psi|cc|l)|[hm]d\d+)$/i;
const PC_TITLE = /\b(laptop|notebook|chromebook|desktop computer|desktop pc)\b/i;

/**
 * More names to try when the simple "brand + next words" reading finds nothing: TVs, monitors,
 * cameras and gadgets put the model after the size ("LG 65 inch Class OLED evo AI C6" → "lg c6",
 * "Dell 24 Monitor - SE2426H" → "dell se2426h"). Each is still checked against real YouTube
 * suggestions, so a wrong guess simply finds nothing. PCs are left to the stricter rule above.
 */
export function alternativeNames(title: string, brand?: string): Array<{ name: string; tokens: string[] }> {
  const full = norm(String(title || ''));
  const out: Array<{ name: string; tokens: string[] }> = [];
  const add = (name: string) => { if (!out.some(o => o.name === name)) out.push({ name, tokens: name.split(' ') }); };
  const common = COMMON_NAMES.find(([re]) => re.test(full));
  if (common) add(common[1]);
  if (PC_TITLE.test(full)) return out;

  const bm = full.match(BRAND_RE);
  const apiBrand = norm(brand || '');
  const b = bm ? bm[1].toLowerCase() : apiBrand && full.startsWith(apiBrand + ' ') && !GENERIC.has(apiBrand) ? apiBrand : '';
  if (!b) return out;
  const words = full.slice(b.length).split(/[\s,|()\[\]\/:;–—]+/).map(w => w.replace(/^[^a-z0-9]+|[^a-z0-9+]+$/g, '')).filter(Boolean).slice(0, 26);

  // 1. A model code anywhere in the name (size prefix removed: 65c6 → c6).
  for (const raw of words) {
    const w = raw.replace(/^(?:2[4-9]|3[0-9]|4[0-9]|5[05]|6[05]|7[057]|8[0356]|98)(?=[a-z]{1,3}\d)/, '');
    if (w.length < 2 || w.length > 12 || !/[a-z]/.test(w) || !/\d/.test(w)) continue;
    if (NOT_A_MODEL.test(w) || SPEC_RE.test(w) || SIZE_RE.test(w) || /inch/.test(w) || GENERIC.has(w)) continue;
    add(`${b} ${w}`);
    break;
  }
  // 2. The brand plus its next identifying words, with their number ("jbl go 4", "noco boost gb40").
  const named: string[] = [];
  for (const w of words.slice(0, 9)) {
    const filler = (GENERIC.has(w) && !SERIES.has(w)) || YEAR_RE.test(w) || /inch/.test(w) || w === 'class' || (SPEC_RE.test(w) && !named.length);
    if (filler) { if (named.length) break; continue; }
    if (/^\d/.test(w) && !named.length) continue;
    named.push(w);
    if (named.length >= 3) break;
  }
  if (named.some(w => /[a-z]{2,}/.test(w))) {
    add(`${b} ${named.join(' ')}`);
    if (named.length > 2) add(`${b} ${named.slice(0, 2).join(' ')}`);
  }
  return out.slice(0, 4);
}

/** Plain product type for the "best X under $Y" topic query, from the title. */
const TYPE_PATTERNS: Array<[RegExp, string]> = [
  [/\b(gaming laptop)\b/i, 'gaming laptop'], [/\bchromebook\b/i, 'chromebook'], [/\b(laptop|notebook)\b/i, 'laptop'],
  [/\bgaming monitor\b/i, 'gaming monitor'], [/\bmonitor\b/i, 'monitor'], [/\b(gaming (pc|desktop))\b/i, 'gaming pc'],
  [/\b(mini pc)\b/i, 'mini pc'], [/\b(desktop|tower pc)\b/i, 'desktop pc'], [/\btablet\b/i, 'tablet'],
  [/\b(bluetooth|portable|bookshelf|party) speakers?\b/i, 'bluetooth speaker'], [/\bsoundbar\b/i, 'soundbar'],
  [/\b(earbuds|earphones)\b/i, 'earbuds'], [/\bheadphones?\b/i, 'headphones'], [/\bgaming headset\b/i, 'gaming headset'],
  [/\bmechanical keyboard\b/i, 'mechanical keyboard'], [/\bkeyboard\b/i, 'keyboard'], [/\bgaming mouse\b/i, 'gaming mouse'],
  [/\bmouse\b/i, 'mouse'], [/\b(router|mesh wi-?fi)\b/i, 'wifi router'], [/\bpower bank\b/i, 'power bank'],
  [/\bcharger\b/i, 'charger'], [/\bsmart ?watch\b/i, 'smartwatch'], [/\bwebcam\b/i, 'webcam'], [/\bmicrophone\b/i, 'microphone'],
  [/\b(ssd|solid state drive)\b/i, 'ssd'], [/\bprinter\b/i, 'printer'], [/\bprojector\b/i, 'projector'], [/\b(tv|television)\b/i, 'tv'],
  [/\b(graphics card|rtx \d{4} (ventus|gaming|windforce|eagle))\b/i, 'graphics card'], [/\b(robot vacuum)\b/i, 'robot vacuum'],
  [/\b(e-?reader|kindle)\b/i, 'e reader'], [/\b(action camera)\b/i, 'action camera'], [/\bdrone\b/i, 'drone'],
];
const PRICE_BUCKETS = [25, 50, 100, 150, 200, 300, 400, 500, 600, 700, 800, 1000, 1200, 1500, 2000, 3000];

export function topicQueryFor(title: string, price: number): string | undefined {
  if (!(price > 0)) return undefined;
  const t = TYPE_PATTERNS.find(([re]) => re.test(title));
  if (!t) return undefined;
  const bucket = PRICE_BUCKETS.find(b => b >= price * 1.02) || PRICE_BUCKETS[PRICE_BUCKETS.length - 1];
  return `best ${t[1]} under ${bucket}`;
}

// ─── Autocomplete client (throttled, cached) ────────────────────────────────

const CACHE_FILE = path.join(process.cwd(), 'data', 'yt_demand_cache.json');
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_GAP_MS = 500; // ≤2 requests per second, across the whole server

type CacheEntry = { at: number; suggestions?: string[]; competition?: YouTubeCompetition };
let cache: Record<string, CacheEntry> | null = null;
let saveTimer: NodeJS.Timeout | null = null;

function loadCache(): Record<string, CacheEntry> {
  if (cache) return cache;
  try {
    cache = fs.existsSync(CACHE_FILE) ? JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) : {};
  } catch { cache = {}; }
  const now = Date.now();
  for (const [k, v] of Object.entries(cache!)) if (!v || now - v.at > CACHE_TTL_MS) delete cache![k];
  return cache!;
}
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
      fs.writeFileSync(CACHE_FILE, JSON.stringify(cache || {}));
    } catch (e: any) { console.warn('[ytDemand] cache save failed:', e.message); }
  }, 1500);
}

let queue: Promise<unknown> = Promise.resolve();
let lastRequestAt = 0;
function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = lastRequestAt + MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastRequestAt = Date.now();
    return fn();
  });
  queue = run.catch(() => undefined);
  return run;
}

/** Cached autocomplete suggestions (lowercase). Throws on network failure (callers treat as unknown). */
export async function youtubeSuggestions(query: string): Promise<string[]> {
  const q = norm(query);
  const key = `ac:${q}`;
  const c = loadCache();
  const hit = c[key];
  if (hit?.suggestions && Date.now() - hit.at < CACHE_TTL_MS) return hit.suggestions;

  const suggestions = await throttled(async () => {
    const res = await axios.get('https://suggestqueries.google.com/complete/search', {
      params: { client: 'youtube', ds: 'yt', q, hl: 'en', gl: 'us' },
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; product-demand-check)' },
      responseType: 'text',
      timeout: 8000,
    });
    return parseSuggestions(String(res.data));
  });
  c[key] = { at: Date.now(), suggestions };
  scheduleSave();
  return suggestions;
}

/** Parses `window.google.ac.h(["q",[["s1",0,[..]],...],{...}])` (or plain JSON) into strings. */
export function parseSuggestions(body: string): string[] {
  const start = body.indexOf('(');
  const json = start >= 0 && body.trimStart().startsWith('window') ? body.slice(start + 1, body.lastIndexOf(')')) : body;
  try {
    const data = JSON.parse(json);
    const list = Array.isArray(data?.[1]) ? data[1] : [];
    return list.map((s: any) => norm(Array.isArray(s) ? String(s[0]) : String(s))).filter(Boolean);
  } catch { return []; }
}

// ─── Scoring ────────────────────────────────────────────────────────────────

/** A suggestion names the product when it contains every brand/model token (as words or glued: "slim3"). */
function namesProduct(s: string, tokens: string[]): boolean {
  const glued = s.replace(/[\s-]+/g, '');
  return tokens.every(t => new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(s) || (t.length >= 4 && glued.includes(t.replace(/[\s-]+/g, ''))));
}
/** A topic suggestion counts when it continues the query itself ("…under 500 dollars", not "…under 50000"). */
const continuesQuery = (s: string, q: string) => s === q || s.startsWith(q + ' ');

export interface DemandInput { title: string; brand?: string; price?: number }

export function noDemand(queryName = '', reason = 'No real brand + model in the name: nobody can search for it'): YouTubeDemand {
  return { score: 0, queryName, productMatches: 0, reviewMatches: 0, topicMatches: 0, label: reason, skip: 'no YouTube search demand' };
}

/** Full demand check for one product (1–3 cached autocomplete requests). */
export async function scoreYouTubeDemand(input: DemandInput): Promise<YouTubeDemand> {
  const alts = alternativeNames(input.title, input.brand);
  const bm = extractBrandModel(input.title, input.brand)
    || (alts.length ? { brand: '', model: '', name: alts[0].name, tokens: alts[0].tokens, fallbacks: [] } as BrandModel : null);
  if (!bm) return noDemand();

  // Full name first; if a part-number tail hides it, retry shorter names (still a real model).
  let s1 = await youtubeSuggestions(bm.name);
  let productMatches = s1.filter(s => namesProduct(s, bm.tokens)).length;
  const tried = bm.name;
  for (const fb of productMatches ? [] : [...bm.fallbacks, ...alts.filter(a => a.name !== tried)]) {
    s1 = await youtubeSuggestions(fb.name);
    productMatches = s1.filter(s => namesProduct(s, fb.tokens)).length;
    if (productMatches) { bm.name = fb.name; bm.tokens = fb.tokens; break; }
  }
  if (productMatches === 0) return noDemand(bm.name, `YouTube autocomplete has no searches for "${bm.name}"`);

  let reviewMatches = 0;
  const reviewInS1 = s1.some(s => namesProduct(s, bm.tokens) && /\breview/.test(s));
  const s2 = await youtubeSuggestions(`${bm.name} review`);
  reviewMatches = s2.filter(s => namesProduct(s, bm.tokens) && /\breview/.test(s)).length;
  if (!reviewMatches && reviewInS1) reviewMatches = 1;

  const topicQuery = topicQueryFor(input.title, input.price || 0);
  let topicMatches = 0;
  if (topicQuery) {
    try { topicMatches = (await youtubeSuggestions(topicQuery)).filter(s => continuesQuery(s, topicQuery)).length; } catch { /* topic is a bonus */ }
  }

  // Product searches carry most of the weight; reviews show buying intent; the topic adds roundup reach.
  const productPart = 60 * Math.min(1, productMatches / 10);
  const reviewPart = 25 * Math.min(1, reviewMatches / 6);
  const topicPart = 15 * Math.min(1, topicMatches / 8);
  const score = Math.max(1, Math.min(100, Math.round(productPart + reviewPart + topicPart)));
  const label = score >= 70 ? `Searched a lot on YouTube ("${bm.name}")`
    : score >= 40 ? `Some YouTube searches for "${bm.name}"`
    : `Few YouTube searches for "${bm.name}"`;
  return { score, queryName: bm.name, productMatches, reviewMatches, topicMatches, topicQuery, label };
}

// ─── Batch scoring with a time budget ───────────────────────────────────────

/**
 * Scores many products, returning after `budgetMs` (cache hits are instant). Products not reached
 * keep being checked in the background, so the next search is
 * fully cached: `apply` still runs for them when their check finishes in the background (callers
 * mutate the cached product). Network errors leave a product unscored (unknown), never zero.
 */
export async function scoreDemandBatch<T>(
  items: T[],
  toInput: (t: T) => DemandInput,
  apply: (t: T, d: YouTubeDemand) => void,
  opts: { budgetMs?: number } = {},
): Promise<{ scored: number; pending: number; failed: number }> {
  const deadline = Date.now() + (opts.budgetMs ?? 20000);
  let scored = 0, failed = 0;
  const all = items.map(t => scoreYouTubeDemand(toInput(t)).then(d => ({ t, d })).catch(() => ({ t, d: null as YouTubeDemand | null })));
  const settled = new Set<number>();
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    Promise.all(all.map((p, i) => p.then(({ t, d }) => { settled.add(i); if (d) { apply(t, d); scored++; } else failed++; }))),
    new Promise(r => { timer = setTimeout(r, Math.max(0, deadline - Date.now())); }),
  ]);
  if (timer) clearTimeout(timer);
  return { scored, pending: items.length - settled.size, failed };
}

// ─── Optional competition check (YouTube Data API, 100 units per search) ────

export function competitionCheckEnabled(): boolean {
  return /^(1|true|on|yes)$/i.test(process.env.YT_COMPETITION_CHECK || '') && Boolean(competitionApiKey());
}
function competitionApiKey(): string {
  return (process.env.YT_DEMAND_API_KEY || process.env.YOUTUBE_API_KEY || '').trim();
}
/** How many top candidates get a competition check per search (default 5 = 500–525 quota units). */
export function competitionTopN(): number {
  const n = Number(process.env.YT_COMPETITION_TOP_N);
  return Number.isFinite(n) && n > 0 ? Math.min(20, Math.floor(n)) : 5;
}

/** Recent "{name} review" videos and their views. Cached 7 days. Returns null when disabled/failing. */
export async function checkYouTubeCompetition(queryName: string): Promise<YouTubeCompetition | null> {
  if (!competitionCheckEnabled() || !queryName) return null;
  const key = `comp:${norm(queryName)}`;
  const c = loadCache();
  if (c[key]?.competition && Date.now() - c[key].at < CACHE_TTL_MS) return c[key].competition!;
  const apiKey = competitionApiKey();
  try {
    const since = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString();
    const search = await axios.get('https://www.googleapis.com/youtube/v3/search', {
      params: { key: apiKey, part: 'id', type: 'video', q: `${queryName} review`, publishedAfter: since, maxResults: 25, relevanceLanguage: 'en', regionCode: 'US' },
      timeout: 10000,
    });
    const ids: string[] = (search.data?.items || []).map((i: any) => i?.id?.videoId).filter(Boolean);
    let recentViews = 0, topViews = 0;
    if (ids.length) {
      const stats = await axios.get('https://www.googleapis.com/youtube/v3/videos', { params: { key: apiKey, part: 'statistics', id: ids.join(',') }, timeout: 10000 });
      for (const v of stats.data?.items || []) {
        const n = Number(v?.statistics?.viewCount) || 0;
        recentViews += n; topViews = Math.max(topViews, n);
      }
    }
    const competition: YouTubeCompetition = {
      recentVideos: Math.min(Number(search.data?.pageInfo?.totalResults) || ids.length, 1_000_000),
      recentViews, topViews, checkedAt: Date.now(),
    };
    c[key] = { at: Date.now(), competition };
    scheduleSave();
    return competition;
  } catch (e: any) {
    console.warn('[ytDemand] competition check failed:', e.response?.data?.error?.message || e.message);
    return null;
  }
}

/** One-line competition summary for reasons/UI. */
export function describeCompetition(c: YouTubeCompetition): string {
  const views = c.recentViews >= 1e6 ? `${(c.recentViews / 1e6).toFixed(1)}M` : c.recentViews >= 1e3 ? `${Math.round(c.recentViews / 1e3)}K` : String(c.recentViews);
  if (c.recentVideos === 0) return 'No review videos in the last 12 months: open field';
  return `${c.recentVideos.toLocaleString()} review videos in 12 months, top ones ${views} views`;
}
