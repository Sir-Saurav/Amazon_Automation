/**
 * Laptop spec parsing for Amazon Product Discovery (2026-11-15).
 *
 * The Creators API gives us a title, a brand and up to 5 feature bullets — no structured
 * spec table. Laptop titles almost always carry the key specs ("Intel Core Ultra 7 255H,
 * 16GB RAM, 1TB SSD, RTX 4060, 16-inch"), so we parse them from title + bullets.
 * Unknown stays unknown: a spec we cannot read is `undefined`, never guessed.
 */

export type LaptopType = 'gaming' | '2in1' | 'chromebook' | 'ultrabook' | 'business' | 'student' | 'workstation' | 'budget';
export type CpuFamily =
  | 'intel_core_ultra' | 'intel_core_i9' | 'intel_core_i7' | 'intel_core_i5' | 'intel_core_i3' | 'intel_core'
  | 'intel_entry' | 'ryzen_ai' | 'ryzen_9' | 'ryzen_7' | 'ryzen_5' | 'ryzen_3' | 'apple_m' | 'apple_a'
  | 'snapdragon' | 'mediatek';
export type GpuFamily = 'rtx_50' | 'rtx_40' | 'rtx_30' | 'rtx_other' | 'gtx' | 'radeon_dedicated' | 'integrated';
export type LaptopOs = 'windows' | 'macos' | 'chromeos' | 'linux';

export interface LaptopSpecs {
  isLaptop: boolean;
  brand?: string;            // normalized brand key: dell, hp, lenovo, asus, acer, apple, msi, microsoft, samsung, razer, gigabyte, lg, ...
  types: LaptopType[];
  screenInches?: number;
  cpuFamily?: CpuFamily;
  cpuLabel?: string;         // "Intel Core Ultra 7 255H"
  ramGB?: number;
  storageGB?: number;
  gpuFamily?: GpuFamily;
  gpuLabel?: string;         // "RTX 4060"
  os?: LaptopOs;
}

export const LAPTOP_BRANDS: Array<{ key: string; label: string; pattern: RegExp }> = [
  { key: 'dell', label: 'Dell / Alienware', pattern: /\b(dell|alienware|inspiron|latitude|xps)\b/i },
  { key: 'hp', label: 'HP', pattern: /\b(hp|hewlett[- ]packard|omen|victus|pavilion|envy|spectre|elitebook|probook|zbook)\b/i },
  { key: 'lenovo', label: 'Lenovo', pattern: /\b(lenovo|thinkpad|ideapad|yoga|legion|loq|thinkbook)\b/i },
  { key: 'asus', label: 'ASUS / ROG', pattern: /\b(asus|rog|zenbook|vivobook|tuf gaming|zephyrus|strix|proart)\b/i },
  { key: 'acer', label: 'Acer', pattern: /\b(acer|aspire|nitro|predator|swift|chromebook plus spin)\b/i },
  { key: 'apple', label: 'Apple MacBook', pattern: /\b(apple|macbook)\b/i },
  { key: 'msi', label: 'MSI', pattern: /\bmsi\b/i },
  { key: 'microsoft', label: 'Microsoft Surface', pattern: /\b(microsoft|surface)\b/i },
  { key: 'samsung', label: 'Samsung Galaxy Book', pattern: /\b(samsung|galaxy book)\b/i },
  { key: 'razer', label: 'Razer', pattern: /\brazer\b/i },
  { key: 'gigabyte', label: 'Gigabyte / Aorus', pattern: /\b(gigabyte|aorus)\b/i },
  { key: 'lg', label: 'LG gram', pattern: /\b(lg|lg gram|gram)\b/i },
];

const ACCESSORY_HEAD = /\b(sleeve|case|cover|skin|decal|sticker|bag|backpack|briefcase|stand|riser|dock|docking|hub|charger|adapter|power (?:cord|supply)|cable|cooling pad|cooler|keyboard cover|screen protector|privacy screen|privacy filter|replacement|battery for|memory module|ram module|so-?dimm|ddr[45] (?:\d+ ?gb )?(?:sodimm|kit)|mouse|webcam|lock|hinge|fan for|lcd screen|led screen|touch digitizer|motherboard|carrying)\b/i;
const LAPTOP_WORD = /\b(laptops?|notebook(?: computer| pc)?|chromebook|macbook|ultrabook|2[- ]in[- ]1|convertible|surface (?:laptop|pro|book)|galaxy book|thinkpad|ideapad|zenbook|vivobook|legion|zephyrus|alienware|inspiron|latitude|elitebook|probook|zbook|spectre|predator helios|nitro v|aspire|swift (?:go|x|edge)|lg gram|razer blade|omen (?:\d|transcend|max)|victus|loq|thinkbook|precision \d)\b/i;

/** Lowercased "head" of a title — the part before the first spec separator. */
function titleHead(title: string): string {
  return title.split(/[|,•(]/)[0].toLowerCase();
}

/** True when the listing is an actual laptop (not a sleeve, charger, RAM stick or dock for one). */
export function isActualLaptop(title: string): boolean {
  const t = String(title || '');
  const head = titleHead(t);
  if (!LAPTOP_WORD.test(t)) return false;
  // "Laptop Sleeve 15.6 inch", "Charger for Dell Laptop", "16GB DDR4 Laptop RAM" → accessory
  const accessoryInHead = ACCESSORY_HEAD.test(head);
  if (!accessoryInHead) return true;
  // The accessory word may be a spec ("Backlit Keyboard", "with Webcam"); only treat it as an
  // accessory when it comes BEFORE the laptop word in the head ("Sleeve for Laptop").
  const accIdx = head.search(ACCESSORY_HEAD);
  const lapIdx = head.search(LAPTOP_WORD);
  if (lapIdx >= 0 && lapIdx < accIdx) {
    // "Laptop Sleeve", "Laptop Stand", "Laptop Charger" — the accessory noun directly follows
    return !/\blaptops?\s+(sleeve|case|cover|skin|bag|backpack|stand|riser|dock|docking|hub|charger|adapter|cooling|cooler|keyboard|screen protector|privacy|replacement|battery|memory|ram\b|lock|fan|power)/i.test(head);
  }
  return false;
}

function num(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : undefined;
}

export function parseLaptopSpecs(title: string, features: string[] = [], brand?: string): LaptopSpecs {
  const t = String(title || '');
  const all = `${t} | ${(features || []).join(' | ')}`;
  const lower = all.toLowerCase();
  const tl = t.toLowerCase();

  // Brand: Amazon's byline first, then the title.
  let brandKey: string | undefined;
  const brandSrc = `${brand || ''} ${titleHead(t)}`;
  for (const b of LAPTOP_BRANDS) if (b.pattern.test(brandSrc)) { brandKey = b.key; break; }
  if (!brandKey) for (const b of LAPTOP_BRANDS) if (b.pattern.test(t)) { brandKey = b.key; break; }

  // Screen size (first plausible 10-18.4 inch value, title preferred)
  let screenInches: number | undefined;
  for (const src of [t, all]) {
    const m = src.match(/\b(1[0-8](?:\.\d)?)\s*(?:["”″]|''|-?\s?inch(?:es)?\b|-?\s?in\b)/i);
    if (m) { const v = num(m[1]); if (v && v >= 10 && v <= 18.4) { screenInches = v; break; } }
  }

  // CPU
  let cpuFamily: CpuFamily | undefined;
  let cpuLabel: string | undefined;
  const cpuRules: Array<[RegExp, CpuFamily]> = [
    [/\b(?:intel\s+)?core\s*ultra\s*[3579](?:\s*\d{3}[a-z]{0,2})?/i, 'intel_core_ultra'],
    [/\bultra\s*[579]\s*\d{3}[a-z]{0,2}\b/i, 'intel_core_ultra'],
    [/\b(?:intel\s+)?(?:core\s*)?i9[- ]?\d{0,5}[a-z]{0,3}\b/i, 'intel_core_i9'],
    [/\b(?:intel\s+)?(?:core\s*)?i7[- ]?\d{0,5}[a-z]{0,3}\b/i, 'intel_core_i7'],
    [/\b(?:intel\s+)?(?:core\s*)?i5[- ]?\d{0,5}[a-z]{0,3}\b/i, 'intel_core_i5'],
    [/\b(?:intel\s+)?(?:core\s*)?i3[- ]?\d{0,5}[a-z]{0,3}\b/i, 'intel_core_i3'],
    [/\b(?:intel\s+)?core\s*[3579]\s*\d{3}[a-z]{0,2}\b/i, 'intel_core'],
    [/\bryzen\s*ai(?:\s*(?:max\+?|[579]))?(?:\s*(?:hx\s*)?\d{3}[a-z]{0,2})?/i, 'ryzen_ai'],
    [/\bryzen\s*9(?:\s*\d{4}[a-z]{0,2})?/i, 'ryzen_9'],
    [/\bryzen\s*7(?:\s*\d{4}[a-z]{0,2})?/i, 'ryzen_7'],
    [/\bryzen\s*5(?:\s*\d{4}[a-z]{0,2})?/i, 'ryzen_5'],
    [/\bryzen\s*3(?:\s*\d{4}[a-z]{0,2})?/i, 'ryzen_3'],
    [/\b(?:apple\s+)?m[1-5](?:\s*(?:pro|max|ultra))?\s*chip\b|\bm[1-5]\s*(?:pro|max)\b|\bwith\s+m[1-5]\b/i, 'apple_m'],
    [/\ba1[5-9](?:\s*(?:pro|bionic))?\s*chip\b/i, 'apple_a'],
    [/\bsnapdragon\s*x?(?:\s*(?:elite|plus))?(?:\s*x\d[\w-]*)?/i, 'snapdragon'],
    [/\bmediatek(?:\s*kompanio)?(?:\s*\w+)?/i, 'mediatek'],
    [/\b(?:intel\s+)?(?:celeron(?:\s*n?\d{4})?|pentium(?:\s*\w+)?|n(?:100|150|200|4020|4500|5100|6000)|n95|n97|core\s*i3-n\d{3})\b/i, 'intel_entry'],
  ];
  // Title first (bullets often mention other chips: "faster than Intel i7 laptops"), and within a
  // text the EARLIEST chip mention wins — titles name their own CPU before any comparison.
  for (const src of [t, all]) {
    let best: { idx: number; fam: CpuFamily; text: string } | null = null;
    for (const [re, fam] of cpuRules) {
      const m = re.exec(src);
      if (m && (best === null || m.index < best.idx)) best = { idx: m.index, fam, text: m[0] };
    }
    if (best) {
      cpuFamily = best.fam;
      cpuLabel = best.text.replace(/^with\s+/i, '').replace(/\s*chip$/i, '').replace(/[-\s]+$/, '').replace(/\s+/g, ' ').trim();
      break;
    }
  }

  // RAM: "16GB RAM", "16 GB DDR5", "32GB Unified Memory", "16GB LPDDR5x"
  let ramGB: number | undefined;
  const ramM = all.match(/\b(\d{1,3})\s*gb\s*(?:of\s*)?(?:(?:lp)?ddr\d\w*\s*)?(?:ram|memory|unified memory|ddr\d\w*|lpddr\d\w*)\b/i)
    || all.match(/\b(?:ram|memory)\s*[:\-]?\s*(\d{1,3})\s*gb\b/i);
  if (ramM) { const v = num(ramM[1]); if (v && [2, 4, 6, 8, 12, 16, 18, 24, 32, 36, 48, 64, 96, 128].includes(v)) ramGB = v; }

  // Storage: "1TB SSD", "512GB SSD", "128GB eMMC", "256 GB UFS", "2TB PCIe"
  let storageGB: number | undefined;
  const stM = all.match(/\b(\d{1,4}(?:\.\d)?)\s*(tb|gb)\s*(?:pcie\s*(?:gen\s*\d\s*)?)?(?:nvme\s*)?(?:m\.2\s*)?(?:ssd|emmc|ufs|storage|hdd|solid state)\b/i);
  if (stM) {
    const v = num(stM[1]);
    if (v) storageGB = stM[2].toLowerCase() === 'tb' ? Math.round(v * 1024) : v;
    if (storageGB && (storageGB < 32 || storageGB > 8192)) storageGB = undefined;
  }

  // GPU
  let gpuFamily: GpuFamily | undefined;
  let gpuLabel: string | undefined;
  const rtx = all.match(/\b(?:nvidia\s+)?(?:geforce\s+)?rtx\s*(?:a)?(\d{4})(?:\s*ti)?\b/i);
  if (rtx) {
    const series = rtx[1].slice(0, 2);
    gpuFamily = series === '50' ? 'rtx_50' : series === '40' ? 'rtx_40' : series === '30' ? 'rtx_30' : 'rtx_other';
    gpuLabel = rtx[0].replace(/nvidia\s+|geforce\s+/gi, '').toUpperCase().replace(/\s+/g, ' ');
  } else if (/\bgtx\s*\d{4}/i.test(all)) {
    gpuFamily = 'gtx'; gpuLabel = (all.match(/\bgtx\s*\d{4}(?:\s*ti)?/i) || [''])[0].toUpperCase();
  } else if (/\bradeon\s*rx\s*\d{4}m?\b/i.test(all)) {
    gpuFamily = 'radeon_dedicated'; gpuLabel = (all.match(/\bradeon\s*rx\s*\d{4}m?\b/i) || [''])[0];
  } else if (/\b(intel\s+(?:uhd|iris|arc)|uhd graphics|iris xe|integrated graphics|radeon\s+(?:graphics|\d{3}m)|adreno|apple m\d|m\d chip|\d+-core gpu|intel graphics|amd radeon graphics)\b/i.test(all)) {
    gpuFamily = 'integrated';
  }

  // OS
  let os: LaptopOs | undefined;
  if (/\bchromebook|chrome\s*os\b/i.test(all)) os = 'chromeos';
  else if (/\bmacbook|macos\b/i.test(all)) os = 'macos';
  else if (/\bwindows\s*1[01]|win\s*1[01]\b|\bwin1[01]\b|windows\b/i.test(all)) os = 'windows';
  else if (/\b(ubuntu|linux)\b/i.test(all)) os = 'linux';

  // Types (several can apply)
  const types = new Set<LaptopType>();
  const dedicated = gpuFamily && gpuFamily !== 'integrated';
  if (/\bgaming\b/i.test(tl) || (gpuFamily && ['rtx_50', 'rtx_40', 'rtx_30'].includes(gpuFamily)) || /\b(rog|legion|omen|victus|nitro|predator|alienware|tuf gaming|loq|katana|raider|stealth|razer blade|aorus)\b/i.test(tl)) types.add('gaming');
  if (/\b2[- ]in[- ]1|convertible|x360|flip|yoga|detachable|surface pro|360°|360 degree\b/i.test(tl)) types.add('2in1');
  if (os === 'chromeos') types.add('chromebook');
  if (/\b(ultrabook|ultra[- ]?thin|ultra[- ]?light|thin and light|thin & light|lightweight|macbook air|zenbook|xps|gram|swift|spectre|galaxy book\d? pro|surface laptop)\b/i.test(tl) || (screenInches && screenInches <= 14.5 && !dedicated && /\b(slim|thin|light)\b/i.test(tl))) types.add('ultrabook');
  if (/\b(business|thinkpad|latitude|elitebook|probook|thinkbook|vostro|expertbook|travelmate|dell pro)\b/i.test(tl)) types.add('business');
  if (/\b(student|school|college|kids|education)\b/i.test(lower)) types.add('student');
  if (/\b(workstation|zbook|precision|thinkpad p\d|rtx\s*a\d{3,4}|rtx pro|proart|creator)\b/i.test(tl)) types.add('workstation');
  if (cpuFamily === 'intel_entry' || cpuFamily === 'mediatek' || (ramGB !== undefined && ramGB <= 4)) types.add('budget');

  return {
    isLaptop: isActualLaptop(t),
    brand: brandKey,
    types: Array.from(types),
    screenInches,
    cpuFamily,
    cpuLabel,
    ramGB,
    storageGB,
    gpuFamily,
    gpuLabel,
    os,
  };
}

// ─── Filters ────────────────────────────────────────────────────────────────

export interface LaptopFilters {
  brands?: string[];          // brand keys
  types?: LaptopType[];
  screen?: 'under13' | '13to14' | '15to16' | '17plus';
  cpu?: 'intel_core_ultra' | 'intel_core' | 'ryzen' | 'apple_m' | 'snapdragon' | 'entry';
  minRamGB?: number;
  minStorageGB?: number;
  gpu?: 'dedicated' | 'rtx_50' | 'rtx_40' | 'rtx_30' | 'integrated';
  os?: LaptopOs;
}

export function hasLaptopFilters(f?: LaptopFilters): boolean {
  if (!f) return false;
  return Boolean((f.brands && f.brands.length) || (f.types && f.types.length) || f.screen || f.cpu || f.minRamGB || f.minStorageGB || f.gpu || f.os);
}

/**
 * Does a parsed laptop satisfy every active filter? A spec the listing does not state fails
 * that filter (we never assume), and the reason is returned so the UI can say how many were hidden.
 */
export function matchesLaptopFilters(s: LaptopSpecs, f?: LaptopFilters): { ok: boolean; unknown?: boolean } {
  if (!f) return { ok: true };
  if (f.brands && f.brands.length && !(s.brand && f.brands.includes(s.brand))) return { ok: false, unknown: !s.brand };
  if (f.types && f.types.length && !f.types.some((t) => s.types.includes(t))) return { ok: false };
  if (f.screen) {
    if (s.screenInches === undefined) return { ok: false, unknown: true };
    const v = s.screenInches;
    const ok = f.screen === 'under13' ? v < 13 : f.screen === '13to14' ? v >= 13 && v < 15 : f.screen === '15to16' ? v >= 15 && v < 17 : v >= 17;
    if (!ok) return { ok: false };
  }
  if (f.cpu) {
    if (!s.cpuFamily) return { ok: false, unknown: true };
    const c = s.cpuFamily;
    const ok = f.cpu === 'intel_core_ultra' ? c === 'intel_core_ultra'
      : f.cpu === 'intel_core' ? /^intel_core/.test(c)
      : f.cpu === 'ryzen' ? /^ryzen/.test(c)
      : f.cpu === 'apple_m' ? c === 'apple_m' || c === 'apple_a'
      : f.cpu === 'snapdragon' ? c === 'snapdragon'
      : c === 'intel_entry' || c === 'mediatek';
    if (!ok) return { ok: false };
  }
  if (f.minRamGB) {
    if (s.ramGB === undefined) return { ok: false, unknown: true };
    if (s.ramGB < f.minRamGB) return { ok: false };
  }
  if (f.minStorageGB) {
    if (s.storageGB === undefined) return { ok: false, unknown: true };
    if (s.storageGB < f.minStorageGB) return { ok: false };
  }
  if (f.gpu) {
    if (!s.gpuFamily) return { ok: false, unknown: true };
    const g = s.gpuFamily;
    const ok = f.gpu === 'dedicated' ? g !== 'integrated' : g === f.gpu;
    if (!ok) return { ok: false };
  }
  if (f.os) {
    if (!s.os) return { ok: false, unknown: true };
    if (s.os !== f.os) return { ok: false };
  }
  return { ok: true };
}

// ─── Search plan ────────────────────────────────────────────────────────────

/** Broad laptop search set: types, brands/lines and chips. Laptops browse node keeps them on-topic. */
export const LAPTOP_SEEDS: string[] = [
  // Interleaved (generic / brand / type / chip) so each page covers different listings.
  'laptop', 'dell laptop', 'gaming laptop', 'hp laptop', 'macbook air', 'lenovo laptop', 'chromebook', 'asus laptop',
  '2 in 1 laptop', 'acer laptop', 'business laptop', 'msi gaming laptop', 'student laptop', 'microsoft surface laptop',
  'intel core ultra laptop', 'macbook pro', 'amd ryzen laptop', 'samsung galaxy book', 'snapdragon x laptop copilot+ pc',
  'razer blade', 'rtx 5060 gaming laptop', 'lg gram', 'ultrabook thin and light laptop', 'gigabyte aorus laptop',
  'workstation laptop', 'lenovo thinkpad', 'budget laptop', 'hp omen', 'touchscreen laptop', 'dell xps',
  'rtx 4060 gaming laptop', 'asus rog', 'apple m4 macbook', 'lenovo legion', 'oled laptop', 'acer nitro',
  '17 inch laptop', 'hp envy x360', '14 inch laptop', 'asus zenbook', '16 inch laptop', 'lenovo yoga', '13 inch laptop',
  'alienware', '32gb ram laptop', 'acer predator', 'rtx 5070 laptop', 'hp victus', 'copilot+ pc laptop', 'lenovo ideapad',
  'laptop for video editing', 'asus vivobook', 'laptop for programming', 'dell inspiron', 'kids laptop', 'acer aspire',
  'rtx 4070 laptop', 'hp pavilion', 'asus tuf gaming', 'acer swift', 'lenovo loq', 'dell latitude', 'hp elitebook', 'surface pro',
];

const BRAND_QUERY_TERMS: Record<string, string[]> = {
  dell: ['dell laptop', 'dell xps', 'dell inspiron', 'alienware', 'dell latitude', 'dell 16 laptop', 'dell gaming laptop', 'dell 2 in 1'],
  hp: ['hp laptop', 'hp omen', 'hp victus', 'hp envy', 'hp pavilion', 'hp spectre', 'hp elitebook', 'hp chromebook'],
  lenovo: ['lenovo laptop', 'lenovo thinkpad', 'lenovo legion', 'lenovo ideapad', 'lenovo yoga', 'lenovo loq', 'lenovo thinkbook', 'lenovo chromebook'],
  asus: ['asus laptop', 'asus rog', 'asus zenbook', 'asus vivobook', 'asus tuf gaming', 'asus rog zephyrus', 'asus proart', 'asus chromebook'],
  acer: ['acer laptop', 'acer nitro', 'acer predator', 'acer aspire', 'acer swift', 'acer chromebook', 'acer helios'],
  apple: ['macbook air', 'macbook pro', 'apple m4 macbook', 'macbook air m3', 'macbook pro m4', 'apple macbook 13 inch', 'apple macbook 15 inch'],
  msi: ['msi laptop', 'msi gaming laptop', 'msi katana', 'msi raider', 'msi stealth', 'msi creator', 'msi thin'],
  microsoft: ['microsoft surface laptop', 'surface pro', 'surface laptop copilot+ pc', 'surface laptop go'],
  samsung: ['samsung galaxy book', 'galaxy book4', 'galaxy book5 pro', 'samsung chromebook'],
  razer: ['razer blade', 'razer blade 16', 'razer blade 14', 'razer blade 18'],
  gigabyte: ['gigabyte laptop', 'gigabyte aorus', 'gigabyte g5', 'gigabyte aero'],
  lg: ['lg gram', 'lg gram 16', 'lg gram 17', 'lg gram pro'],
};

const TYPE_QUERY_TERMS: Record<LaptopType, string> = {
  gaming: 'gaming laptop',
  '2in1': '2 in 1 laptop',
  chromebook: 'chromebook',
  ultrabook: 'thin and light laptop',
  business: 'business laptop',
  student: 'student laptop',
  workstation: 'workstation laptop',
  budget: 'budget laptop',
};

const CPU_QUERY_TERMS: Record<NonNullable<LaptopFilters['cpu']>, string> = {
  intel_core_ultra: 'intel core ultra',
  intel_core: 'intel core i7',
  ryzen: 'amd ryzen',
  apple_m: 'apple m4',
  snapdragon: 'snapdragon x',
  entry: 'intel n150',
};

/**
 * Search terms for a laptop discovery run. With no laptop filters we walk the broad seed list;
 * with filters we build focused queries (brand × type × chip) so Amazon returns matches instead
 * of us throwing most of a generic "laptop" search away.
 */
export function laptopSearchTerms(f?: LaptopFilters): string[] {
  if (!hasLaptopFilters(f)) return LAPTOP_SEEDS;
  const brands = f!.brands && f!.brands.length ? f!.brands : [];
  const typeTerms = (f!.types || []).map((t) => TYPE_QUERY_TERMS[t]).filter(Boolean);
  const extras: string[] = [];
  if (f!.cpu) extras.push(CPU_QUERY_TERMS[f!.cpu]);
  if (f!.gpu === 'rtx_50') extras.push('rtx 5060', 'rtx 5070', 'rtx 5080');
  else if (f!.gpu === 'rtx_40') extras.push('rtx 4060', 'rtx 4070', 'rtx 4050');
  else if (f!.gpu === 'rtx_30') extras.push('rtx 3050', 'rtx 3060');
  else if (f!.gpu === 'dedicated') extras.push('rtx', 'dedicated graphics');
  if (f!.os === 'chromeos') extras.push('chromebook');
  if (f!.os === 'macos') extras.push('macbook');
  if (f!.minRamGB && f!.minRamGB >= 16) extras.push(`${f!.minRamGB}gb ram`);
  if (f!.screen === '17plus') extras.push('17 inch');
  if (f!.screen === '13to14') extras.push('14 inch');
  if (f!.screen === 'under13') extras.push('13 inch');
  if (f!.screen === '15to16') extras.push('16 inch', '15.6 inch');

  const out: string[] = [];
  const push = (s: string) => { const k = s.replace(/\s+/g, ' ').trim().toLowerCase(); if (k && !out.includes(k)) out.push(k); };
  const modifiers = [...typeTerms, ...extras];
  if (brands.length) {
    for (const b of brands) {
      const terms = BRAND_QUERY_TERMS[b] || [`${b} laptop`];
      if (modifiers.length) {
        for (const m of modifiers) push(`${terms[0].replace(/\s*laptop$/, '')} ${m}${/laptop|chromebook|macbook/.test(m) ? '' : ' laptop'}`);
      }
      for (const t of terms) push(t);
    }
  } else {
    for (const m of modifiers) push(/laptop|chromebook|macbook/.test(m) ? m : `${m} laptop`);
    // Cross with the big brands for depth
    for (const m of modifiers.slice(0, 3)) {
      for (const b of ['dell', 'hp', 'lenovo', 'asus', 'acer', 'msi']) push(`${b} ${/laptop|chromebook|macbook/.test(m) ? m : `${m} laptop`}`);
    }
  }
  // Always end with the broad set so deep paging never runs dry.
  for (const s of LAPTOP_SEEDS) push(s);
  return out;
}
