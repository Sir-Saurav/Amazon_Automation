/**
 * Spoken-name and model-number policy (Phase 7).
 *
 * Pure part numbers ("48-59-1806") are never spoken. Pronounceable model tokens
 * ("R1280T") are kept after the brand. The display script says `full` at most
 * three times; everywhere else uses `short` or "it".
 */

import { extractModelTokens } from './entities';

export interface SpokenName {
  full: string; // "the Milwaukee M18 six pack sequential charger"
  short: string; // "this charger" / "the six pack"
  keyword: string; // primary SEO keyword, e.g. "Milwaukee M18 six pack charger"
  usesPartNumber: boolean; // whether `full` contains a pure part number (should be false)
}

const PART_NUMBER_RE = /^(?:\d{1,3}(?:-\d{1,3})+|\d{6,})$/;
/** Pure part number: digits and hyphens only, or >= 6 digits. */
export function isPurePartNumber(token: string): boolean {
  return PART_NUMBER_RE.test(token.replace(/\s/g, ''));
}

/** Category noun fallback by keyword so we can name the product in plain words. */
function categoryNoun(title: string): string {
  const t = title.toLowerCase();
  const table: Array<[RegExp, string]> = [
    [/charger|charging station/, 'charger'],
    [/battery\b|batteries/, 'battery pack'],
    [/laptop|notebook/, 'laptop'],
    [/monitor|display/, 'monitor'],
    [/headphone|earbud|headset/, 'headphones'],
    [/speaker|soundbar/, 'speaker'],
    [/amplifier|amp\b|receiver/, 'amplifier'],
    [/camera|camcorder|webcam/, 'camera'],
    [/light|lamp|bulb|strip/, 'light'],
    [/plug|switch|sensor|thermostat|doorbell|lock/, 'smart home device'],
    [/watch|tracker|smartwatch|band\b/, 'smartwatch'],
    [/vacuum|mop/, 'vacuum'],
    [/power bank|power station/, 'power bank'],
    [/keyboard|mouse|mousepad|headset|webcam|microphone/, 'accessory'],
    [/drill|driver|saw|sander|grinder|impact wrench|blower|tool/, 'power tool'],
    [/tv\b|television|projector/, 'television'],
    [/router|mesh|modem/, 'router'],
    [/air fryer|grill|oven|cooker|blender|kettle|coffee/, 'kitchen appliance'],
  ];
  for (const [re, noun] of table) if (re.test(t)) return noun;
  return 'product';
}

const BRAND_RE = /\b(Milwaukee|DeWalt|Dewalt|Makita|Ryobi|Bosch|Craftsman|Black\+?Decker|EGO|Greenworks|Anker|Belkin|Ugreen|Baseus|Samsung|LG|Sony|Apple|Dell|HP|Lenovo|Asus|Acer|MSI|Logitech|Razer|JBL|Bose|Sonos|Edifier|Yamaha|Denon|Marantz|Pioneer|Onkyo|Klipsch|Polk|Duracell|Energizer|Panasonic|Eneloop|EBL|Jackery|EcoFlow|Goal Zero|TP-Link|Netgear|Govee|Philips|Xiaomi|Huawei|OnePlus|Garmin|Fitbit|Amazfit|Ninja|Instant Pot|Dyson|Shark|iRobot|Roborock|Eufy|Ring|Arlo|Wyze|Blink|Noco|Schumacher|Victron|Renogy|Dremel|Wen|Skil|Ridgid|Kobalt|Flex|Hercules)\b/i;

/**
 * Phase 7 spoken-name builder. `facts` (or `seriesHint` + `productNoun`) provide
 * the series/line token and the plain product noun when the title only offers a
 * pure part number.
 */
export function buildSpokenNameV2(
  title: string,
  opts: {
    seriesHint?: string; // e.g. "M18" from facts
    productNoun?: string; // e.g. "six pack sequential charger"
    brandHint?: string;
    shortHint?: string; // e.g. "this charger" / "the six pack"
    keywordHint?: string;
  } = {}
): SpokenName {
  const clean = String(title || '').trim();
  if (!clean) {
    return { full: 'this product', short: 'it', keyword: 'product', usesPartNumber: false };
  }

  const noun = opts.productNoun || categoryNoun(clean);
  const brandMatch = clean.match(BRAND_RE);
  const brand = opts.brandHint || (brandMatch ? brandMatch[1] : '');

  // Model tokens in the title; find a pronounceable one (NOT a pure part number).
  const tokens = extractModelTokens(clean);
  let pronounceable = '';
  for (const t of tokens) {
    if (isPurePartNumber(t.raw)) continue;
    // Spec tokens describe the product, they don't name it ("4K", "1080P", "HDR10", "5G", "USB3").
    if (/^(?:\d{1,2}K|\d{3,4}P|HDR\d*|[2-6]G|USB\d*|WIFI\d*|DDR\d|PCIE\d*|\d+HZ|\d+W)$/i.test(t.raw.replace(/-/g, ''))) continue;
    // "M18", "R1280T", "WH-1000XM5" — short, has letters, <= 12 chars after removing hyphens
    const compact = t.raw.replace(/-/g, '');
    if (compact.length <= 12) {
      pronounceable = t.raw;
      break;
    }
  }

  const series = opts.seriesHint || pronounceable || '';

  let full: string;
  if (brand && series) {
    full = `the ${brand} ${series} ${noun}`;
  } else if (series) {
    full = `the ${series} ${noun}`;
  } else if (brand) {
    full = `the ${brand} ${noun}`;
  } else {
    full = `this ${noun}`;
  }

  // Short form: "this charger" / "the six pack"
  const nounCore = noun.split(' ').slice(-2).join(' ');
  const short = opts.shortHint || `this ${nounCore || noun}`;

  // SEO keyword: brand + series + noun, trimmed of filler
  const keywordParts = [brand, series, ...noun.split(' ')].filter(Boolean);
  const keyword = opts.keywordHint || keywordParts.join(' ').toLowerCase().replace(/\s+/g, ' ').trim();

  // Guard: the full name must never contain a pure part number (gate G3b policy).
  const nameTokens = full.split(/\s+/);
  const bad = nameTokens.find((tok) => isPurePartNumber(tok.replace(/[.,]/g, '')));
  const usesPartNumber = Boolean(bad);
  if (usesPartNumber) {
    // Strip the offending token(s) — part numbers are never spoken.
    const fixed = nameTokens
      .filter((tok) => !isPurePartNumber(tok.replace(/[.,]/g, '')))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { full: fixed || `this ${noun}`, short, keyword, usesPartNumber: false };
  }

  return { full, short, keyword, usesPartNumber: false };
}

/**
 * Pick a short reference for a noun the script can repeat without becoming
 * grating: "this charger", "the six pack", "the pack".
 */
export function pickShortReference(productNoun: string): string {
  const words = productNoun.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'it';
  const last = words[words.length - 1];
  if (words.length >= 2) {
    const bigram = words.slice(-2).join(' ');
    if (!/^(product|device|item)$/.test(bigram)) return `this ${bigram}`;
  }
  return `this ${last}`;
}
