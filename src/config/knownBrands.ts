/**
 * Known consumer-electronics, tool, appliance and accessory brands (Phase 3.3).
 * Used by the entity gate (G3): a brand named in a script must either BE the
 * product's brand or appear verbatim in the scraped source text.
 *
 * Spelling matters: this list is also the reference for one-edit-distance
 * misspelling detection ("Milwaukey", "Macasis", "Macha").
 */

export const KNOWN_BRANDS: string[] = [
  // Power tools & workshop
  'Milwaukee', 'DeWalt', 'Makita', 'Ryobi', 'Bosch', 'Craftsman', 'Black+Decker',
  'Black and Decker', 'Ego', 'Greenworks', 'Hilti', 'Metabo', 'Fein', 'Festool',
  'Ridgid', 'Kobalt', 'Husqvarna', 'Stihl', 'Echo', 'Wen', 'Skil', 'Rockwell',
  'Flex', 'Ingersoll Rand', 'Chicago Pneumatic', 'Panasonic', 'Hitachi',
  'Draper', 'Sealey', 'Tacklife', 'Worx', 'Hercules', 'Bauer', 'Central Machinery',
  // Tool batteries & chargers
  'Duracell', 'Energizer', 'Eneloop', 'EBL', 'Powerextra', 'Vanon', 'Biswaye',
  'Lasica', 'Jialitt', 'Monicoye', 'Upbright', 'Powerowl', 'Tenergy',
  // Power banks / charging
  'Anker', 'Belkin', 'Ugreen', 'Baseus', 'Aukey', 'RAVPower', 'Mophie', 'Zendure',
  'Jackery', 'EcoFlow', 'Goal Zero', 'Bluetti', 'Chafon', 'Nekteck', 'Iniu',
  // Computing
  'Samsung', 'LG', 'Sony', 'Apple', 'Dell', 'HP', 'Lenovo', 'Asus', 'Acer',
  'MSI', 'Logitech', 'Razer', 'Corsair', 'Keychron', 'Ducky', 'HyperX',
  'SteelSeries', 'Turtle Beach', 'Alienware', 'Microsoft', 'Surface', 'Toshiba',
  'Fujitsu', 'Gigabyte', 'EVGA', 'Nvidia', 'AMD', 'Intel', 'Crucial', 'Corsair',
  'Kingston', 'SanDisk', 'Seagate', 'Western Digital', 'WD', 'Transcend',
  'Sabrent', 'Plugable', 'CalDigit', 'Startech', 'StarTech.com', 'Elgato',
  'NZXT', 'Cooler Master', 'Thermaltake', 'be quiet', 'Noctua', 'Arctic',
  // Audio
  'JBL', 'Bose', 'Sonos', 'Edifier', 'Yamaha', 'Denon', 'Marantz', 'Pioneer',
  'Onkyo', 'Fosi Audio', 'Fosi', 'Aiyima', 'Klipsch', 'Polk', 'Sennheiser',
  'Audio-Technica', 'Shure', 'Beyerdynamic', 'AKG', 'Sisbury', 'Soundcore',
  'Soundcore', '1MORE', 'Tozo', 'Anker Soundcore', 'Beats', 'Bang & Olufsen',
  'Bowers & Wilkins', 'Wharfedale', 'Q Acoustics', 'Dali', 'ELAC', 'Fluance',
  'Micca', 'Pyle', 'Saiyin', 'Sanyun', 'PreSonus', 'Mackie', 'Behringer',
  'Roland', 'Zoom', 'Tascam', 'Focusrite', 'Audient', 'Solid State Logic',
  'Cambridge Audio', 'NAD', 'McIntosh', 'Parasound', 'Emotiva', 'Dayton Audio',
  'Lepy', 'LP-V3', 'Nobsound', 'Douk Audio', 'Sabaj', 'SMSL', 'Topping',
  'iFi', 'FiiO', 'Shanling', 'Hiby', 'KZ', 'Moondrop', '7Hz', 'Truthear',
  'Nothing', 'Google', 'Amazon', 'Echo', 'Blink', 'Ring',
  // TVs & displays
  'TCL', 'Hisense', 'Vizio', 'Philips', 'Sharp', 'Insignia', 'Roku', 'Fire TV',
  'Chromecast', 'NVIDIA Shield', 'BenQ', 'AOC', 'Gigabyte', 'Innocn', 'KTC',
  'Arzopa', 'ViewSonic', 'Ergotron', 'VIVO', 'Mountup', 'Perlegear', 'HUANUO',
  // Phones / tablets / wearables
  'Huawei', 'Xiaomi', 'OnePlus', 'Oppo', 'Vivo', 'Realme', 'Motorola', 'Nokia',
  'Google Pixel', 'Honor', 'ZTE', 'Tecno', 'Ulefone', 'Doogee', 'Blackview',
  'Oukitel', 'Cubot', 'Redmagic', 'Nubia', 'Honor', 'Amazfit', 'Fitbit',
  'Garmin', 'Polar', 'Suunto', 'Coros', 'Withings', 'Whoop', 'Oura',
  // Smart home
  'Govee', 'Nanoleaf', 'Lifx', 'Philips Hue', 'Hue', 'Sengled', 'Yeelight',
  'Wyze', 'Eufy', 'Arlo', 'Tuya', 'Aqara', 'SwitchBot', 'Meross', 'Kasa',
  'Tapo', 'TP-Link', 'Netgear', 'Asus', 'D-Link', 'Mesh', 'Eero', 'Orbi',
  'GoveeLife', 'Switchbot', 'Levoit', 'Ikea', 'IKEA',
  // Kitchen / home appliance
  'Ninja', 'Instant Pot', 'Crock-Pot', 'KitchenAid', 'Hamilton Beach', 'Oster',
  'Cuisinart', 'Breville', 'De\'Longhi', 'Delonghi', 'Nespresso', 'Keurig',
  'Mr. Coffee', 'Zojirushi', 'Tiger', 'Cosori', 'Gourmia', 'Emeril Lagasse',
  'PowerXL', 'Chefman', 'Dash', 'Bella', 'Black+Decker', 'Dyson', 'Shark',
  'iRobot', 'Roborock', 'Dreame', 'Ecovacs', 'Tineco', 'Bissell', 'Hoover',
  'Eureka', 'Miele', 'Frigidaire', 'Whirlpool', 'GE', 'Maytag', 'Samsung',
  'Bamboo', 'Owala', 'Stanley', 'Hydro Flask', 'Yeti', 'Zojirushi',
  // Personal care / misc
  'Philips Norelco', 'Norelco', 'Braun', 'Remington', 'Conair', 'Revlon',
  'Oral-B', 'Waterpik', 'Sonicare', 'Foreo', 'Shark Ninja',
  // Cameras & media
  'Canon', 'Nikon', 'Fujifilm', 'Panasonic', 'Olympus', 'OM System', 'GoPro',
  'DJI', 'Insta360', 'Sigma', 'Tamron', 'Samyang', 'Godox', 'Neewer',
  'SanDisk', 'Lexar', 'Kingston', 'Angelbird', 'Blackmagic', 'Zhiyun',
  'DJI Osmo', 'DJI Mic', 'Rode', 'Saramonic', 'Hollyland', 'Comica',
  // Auto & marine
  'Garmin', 'TomTom', 'Nextbase', 'Viofo', '70mai', 'Rexing', 'Vantrue',
  'Cobra', 'Uniden', 'Whistler', 'NOCO', 'Battery Tender', 'Schumacher',
  'Victron', 'Renogy', 'Battle Born', 'Lifepo4',
  // Misc consumer
  'Xenvo', 'Zacro', 'Vastar', 'iFixit', 'AnkerMake', 'Creality', 'Elegoo',
  'Prusa', 'Bambu Lab', 'Artillery', 'FlashForge', 'Monoprice', 'Wanhao',
  'Hammer', 'Irwin', 'Stanley', 'Klein Tools', 'Wiha', 'Wera', 'Knipex',
  'Channellock', 'Tekton', 'GearWrench', 'Sunex', 'Pittsburgh', 'Husky',
  'Magnaflow', 'Borla', 'K&N', 'Mobil 1', 'Rain-X', 'Armor All', 'Chemical Guys',
  'Sceptre', 'Alienware', 'CyberPower', 'APC', 'Tripp Lite', 'Furman',
  'Panamax', 'Amazon Basics', 'AmazonBasics', 'Basics',
];

/** Normalize for lookup: lowercase, strip punctuation. */
export function brandKey(brand: string): string {
  return brand.toLowerCase().replace(/[^a-z0-9+&]/g, '');
}

const BRAND_LOOKUP: Map<string, string> = new Map(
  Array.from(new Set(KNOWN_BRANDS)).map((b) => [brandKey(b), b] as const)
);

/** Canonical spelling of a known brand key, or null. */
export function canonicalBrand(key: string): string | null {
  return BRAND_LOOKUP.get(brandKey(key)) || null;
}

/** Simple edit distance (Levenshtein, capped early-exit). */
export function editDistance(a: string, b: string, max = 3): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  let prev = Array.from({ length: lb + 1 }, (_, j) => j);
  for (let i = 1; i <= la; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[lb];
}

/**
 * Find the closest known brand within `maxDist` edits for a word that is NOT
 * itself a known brand. Used to catch misspellings ("Milwaukey" → Milwaukee,
 * "Macasis"/"Macha" → Makita).
 */
export function closestKnownBrand(word: string, minLen = 6, maxDist = 2): { brand: string; distance: number } | null {
  const w = brandKey(word);
  if (w.length < minLen) return null;
  let best: { brand: string; distance: number } | null = null;
  for (const [key, canonical] of BRAND_LOOKUP.entries()) {
    if (key === w) continue; // already known
    // cheap length gate before Levenshtein
    if (Math.abs(key.length - w.length) > maxDist) continue;
    const d = editDistance(w, key, maxDist);
    if (d <= maxDist && (!best || d < best.distance)) {
      best = { brand: canonical, distance: d };
    }
  }
  return best;
}
