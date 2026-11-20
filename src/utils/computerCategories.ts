/**
 * Amazon "Computers" department, mirrored 1:1 from amazon.com's left-hand menu (2026-11-20):
 *   Shop by Store: Handpicked Electronics, Laptops, Desktops, PC Gaming, Monitors, Tablets,
 *                  Computer Accessories, Networking, Computer Components, Drives & Storage, Custom PCs
 *   Best Sellers:  Laptops, Desktops, PC Gaming, Monitors, Tablets, Laptop Accessories,
 *                  Networking Products, Computer Components, Drives & Storage Products
 *   Related:       Printers & Ink, Software, Office Electronics
 *
 * Every browse node below was verified live against the Creators API on 2026-11-20 (each returned
 * on-topic products). Searches are pinned to the node, so a query like "samsung" inside Drives &
 * Storage returns Samsung SSDs, not phones.
 *
 * Coverage: each category has 25-60 searches (types × brands × sizes/specs). Amazon serves
 * 10 items × 10 pages per search, so one category can expose several thousand listings.
 */

export interface SeedSpec {
  q: string;
  /** Override the category's browse node for this search (e.g. PC Gaming mixes nodes). */
  node?: string;
  index?: string;
}

export interface CategorySubtype {
  key: string;
  label: string;
  /** Focused searches run when this type is selected. */
  queries: string[];
  /** Title/feature test so a selected type only shows matching listings. */
  match?: RegExp;
}

export interface ComputerCategory {
  key: string;
  label: string;
  icon: string;
  node: string;
  searchIndex: string;
  /** Estimated Amazon Associates rate for the category (US schedule; check your account). */
  commissionRate: number;
  seeds: Array<string | SeedSpec>;
  subtypes: CategorySubtype[];
  /** Typical "worth a review video" price band for this category (conversion sweet spot). */
  sweetSpot: [number, number];
}

const NODE = {
  computers: '541966',
  laptops: '565108',
  desktops: '565098',
  towers: '13896597011',
  allInOnes: '13896603011',
  monitors: '1292115011',
  tablets: '1232597011',
  accessories: '172456',
  networking: '172504',
  components: '193870011',
  storage: '1292110011',
  laptopAccessories: '3011391011',
  pcGaming: '229575',
  printers: '172635',
  ink: '172638',
  officeElectronics: '172574',
  software: '229534',
} as const;

const t = (key: string, label: string, queries: string[], match?: RegExp): CategorySubtype => ({ key, label, queries, match });

export const COMPUTER_CATEGORIES: ComputerCategory[] = [
  {
    key: 'handpicked_electronics',
    label: 'Handpicked Electronics',
    icon: '⭐',
    node: NODE.computers,
    searchIndex: 'Electronics',
    commissionRate: 0.03,
    sweetSpot: [30, 1500],
    // Top sellers across the whole Computers department: the strongest product of each store.
    seeds: [
      'laptop', 'monitor', 'tablet', 'ssd', 'wifi router', 'wireless mouse', 'keyboard', 'webcam',
      'desktop computer', 'gaming headset', 'external hard drive', 'usb c hub', 'mesh wifi', 'gaming monitor',
      'portable ssd', 'docking station', 'ipad', 'macbook', 'graphics card', 'printer', 'microsd card',
      'flash drive', 'laptop stand', 'monitor arm', 'gaming mouse', 'mechanical keyboard', 'ups battery backup',
      'wifi extender', 'chromebook', 'mini pc', 'cpu processor', 'ram memory', 'nas', 'portable monitor',
    ],
    subtypes: [
      t('under50', 'Under $50 impulse', ['wireless mouse', 'usb c hub', 'flash drive', 'microsd card', 'webcam', 'keyboard', 'laptop stand', 'wifi extender']),
      t('flagship', 'Flagship / high-ticket', ['macbook pro', 'gaming laptop', 'oled monitor', 'ipad pro', 'graphics card rtx', 'gaming desktop']),
      t('creator', 'Creator & WFH', ['webcam', 'docking station', 'monitor arm', 'portable monitor', 'usb microphone', 'ergonomic mouse', 'standing desk converter']),
    ],
  },
  {
    key: 'desktops',
    label: 'Desktops',
    icon: '🖥️',
    node: NODE.desktops,
    searchIndex: 'Computers',
    commissionRate: 0.025,
    sweetSpot: [250, 2500],
    seeds: [
      'desktop computer', 'gaming pc', 'all in one computer', 'mini pc', 'mac mini', 'imac', 'tower desktop',
      'dell desktop', 'hp desktop', 'lenovo desktop', 'acer desktop', 'asus desktop', 'msi desktop',
      'small form factor pc', 'business desktop', 'home desktop computer', 'desktop with monitor',
      'beelink mini pc', 'gmktec mini pc', 'minisforum', 'intel nuc', 'ryzen mini pc', 'intel core ultra desktop',
      'rtx 5070 gaming pc', 'rtx 5060 gaming pc', 'rtx 4060 gaming pc', 'alienware aurora', 'hp omen desktop',
      'lenovo legion tower', 'skytech gaming pc', 'cyberpowerpc', 'ibuypower', 'touchscreen all in one',
      '27 inch all in one', '24 inch all in one', 'mac studio', 'desktop 32gb ram', 'workstation desktop',
    ],
    subtypes: [
      t('gaming', '🎮 Gaming PCs', ['gaming pc', 'rtx 5070 gaming pc', 'rtx 5060 gaming pc', 'alienware aurora', 'skytech gaming pc', 'cyberpowerpc', 'ibuypower', 'hp omen desktop', 'lenovo legion tower'], /\b(gaming|rtx|radeon rx|geforce)\b/i),
      t('aio', '🖼️ All-in-One', ['all in one computer', 'imac', 'touchscreen all in one', '27 inch all in one', '24 inch all in one'], /\b(all[- ]in[- ]one|aio|imac)\b/i),
      t('mini', '📦 Mini PC', ['mini pc', 'mac mini', 'beelink mini pc', 'gmktec mini pc', 'minisforum', 'intel nuc', 'ryzen mini pc'], /\b(mini pc|mini computer|mac mini|nuc|micro pc|mini desktop)\b/i),
      t('business', '💼 Business / office', ['business desktop', 'small form factor pc', 'dell optiplex', 'hp elitedesk', 'lenovo thinkcentre'], /\b(business|optiplex|elitedesk|prodesk|thinkcentre|sff|small form)\b/i),
      t('workstation', '🛠️ Workstation', ['workstation desktop', 'mac studio', 'dell precision tower'], /\b(workstation|precision|mac studio|xeon|threadripper)\b/i),
    ],
  },
  {
    key: 'pc_gaming',
    label: 'PC Gaming',
    icon: '🎮',
    node: NODE.pcGaming,
    searchIndex: 'VideoGames',
    commissionRate: 0.025,
    sweetSpot: [30, 2500],
    seeds: [
      { q: 'gaming laptop', node: NODE.laptops, index: 'Computers' },
      'gaming mouse',
      { q: 'gaming pc', node: NODE.desktops, index: 'Computers' },
      'gaming headset',
      { q: 'gaming monitor', node: NODE.monitors, index: 'Computers' },
      'gaming keyboard', 'mechanical keyboard', 'wireless gaming mouse', 'gaming mouse pad', 'pc controller',
      { q: 'graphics card', node: NODE.components, index: 'Computers' },
      'logitech g', 'razer', 'steelseries', 'corsair', 'hyperx', 'turtle beach', 'glorious', 'redragon',
      { q: '240hz gaming monitor', node: NODE.monitors, index: 'Computers' },
      { q: 'rtx 5070 gaming laptop', node: NODE.laptops, index: 'Computers' },
      'gaming chair', 'stream deck', 'gaming microphone', 'racing wheel pc', 'flight stick', 'vr headset pc',
      { q: 'gaming desktop rtx 5060', node: NODE.desktops, index: 'Computers' },
      { q: 'oled gaming monitor', node: NODE.monitors, index: 'Computers' },
      'wireless gaming headset', '60 percent keyboard', 'lightweight gaming mouse', 'gaming earbuds',
    ],
    subtypes: [
      t('laptops', '💻 Gaming laptops', ['gaming laptop', 'rtx 5070 gaming laptop', 'rtx 5060 gaming laptop', 'asus rog laptop', 'lenovo legion laptop'], /\b(laptop|notebook)\b/i),
      t('desktops', '🖥️ Gaming desktops', ['gaming pc', 'gaming desktop rtx 5060', 'rtx 5070 gaming pc', 'prebuilt gaming pc'], /\b(desktop|gaming pc|tower)\b/i),
      t('mice', '🖱️ Mice', ['gaming mouse', 'wireless gaming mouse', 'lightweight gaming mouse', 'logitech g mouse', 'razer mouse'], /\bmouse\b/i),
      t('keyboards', '⌨️ Keyboards', ['gaming keyboard', 'mechanical keyboard', '60 percent keyboard', 'wireless mechanical keyboard'], /\bkeyboard\b/i),
      t('headsets', '🎧 Headsets', ['gaming headset', 'wireless gaming headset', 'hyperx headset', 'steelseries arctis'], /\b(headset|headphones?)\b/i),
      t('monitors', '🖥️ Gaming monitors', ['gaming monitor', '240hz gaming monitor', 'oled gaming monitor', '1440p 165hz monitor'], /\bmonitor\b/i),
    ],
  },
  {
    key: 'monitors',
    label: 'Monitors',
    icon: '🖥️',
    node: NODE.monitors,
    searchIndex: 'Computers',
    commissionRate: 0.025,
    sweetSpot: [90, 1200],
    seeds: [
      'monitor', 'gaming monitor', '27 inch monitor', '4k monitor', 'curved monitor', 'portable monitor', '24 inch monitor',
      'ultrawide monitor', 'oled monitor', '32 inch monitor', '144hz monitor', '240hz monitor', '1440p monitor',
      'usb c monitor', 'samsung monitor', 'lg monitor', 'dell monitor', 'asus monitor', 'acer monitor', 'msi monitor',
      'benq monitor', 'viewsonic monitor', 'sceptre monitor', 'aoc monitor', 'koorui monitor', 'hp monitor', 'gigabyte monitor',
      'touchscreen monitor', 'monitor with speakers', 'office monitor', 'ips monitor', '360hz monitor', '5k monitor',
      'thunderbolt monitor', 'vertical monitor', '34 inch ultrawide', '49 inch monitor', 'budget monitor', '22 inch monitor',
    ],
    subtypes: [
      t('gaming', '🎮 Gaming (144Hz+)', ['gaming monitor', '144hz monitor', '240hz monitor', '360hz monitor', '1440p gaming monitor'], /\b(1[4-9]\d|[2-5]\d\d)\s*hz\b|\bgaming\b/i),
      t('4k', '🔍 4K / 5K', ['4k monitor', '4k gaming monitor', '5k monitor', '27 inch 4k monitor', '32 inch 4k monitor'], /\b(4k|uhd|2160p|3840|5k)\b/i),
      t('ultrawide', '↔️ Ultrawide', ['ultrawide monitor', '34 inch ultrawide', '49 inch monitor', 'curved ultrawide monitor'], /\b(ultra[- ]?wide|21:9|32:9|3440|5120)\b/i),
      t('oled', '✨ OLED', ['oled monitor', 'oled gaming monitor', 'qd oled monitor'], /\boled\b/i),
      t('portable', '🧳 Portable', ['portable monitor', 'portable monitor for laptop', 'portable touchscreen monitor'], /\bportable\b/i),
      t('usbc', '🔌 USB-C / Thunderbolt', ['usb c monitor', 'thunderbolt monitor', 'usb c monitor 65w'], /\b(usb[- ]?c|type[- ]?c|thunderbolt)\b/i),
      t('office', '💼 Office / budget', ['office monitor', 'budget monitor', '24 inch monitor', '22 inch monitor', 'monitor with speakers'], /\b(office|business|eye care|flicker|ips)\b/i),
    ],
  },
  {
    key: 'tablets',
    label: 'Tablets',
    icon: '📲',
    node: NODE.tablets,
    searchIndex: 'Computers',
    commissionRate: 0.025,
    sweetSpot: [80, 1300],
    seeds: [
      'tablet', 'ipad', 'samsung galaxy tab', 'android tablet', 'kids tablet', 'fire tablet', 'ipad air', 'ipad pro',
      'ipad mini', 'lenovo tablet', 'drawing tablet with screen', 'tablet with keyboard', '10 inch tablet', '11 inch tablet',
      'tablet 5g', 'galaxy tab s10', 'galaxy tab a9', 'oneplus pad', 'xiaomi pad', 'teclast tablet', 'tablet with stylus',
      'surface pro', 'windows tablet', 'e ink tablet', 'remarkable', 'boox', 'kindle scribe', 'tablet 128gb', '8 inch tablet',
      'tablet for seniors', 'tablet for students',
    ],
    subtypes: [
      t('ipad', '🍎 iPad', ['ipad', 'ipad air', 'ipad pro', 'ipad mini'], /\bipad\b/i),
      t('android', '🤖 Android', ['samsung galaxy tab', 'android tablet', 'lenovo tablet', 'oneplus pad', 'xiaomi pad', 'galaxy tab s10'], /\b(android|galaxy tab|lenovo tab|oneplus pad|xiaomi|redmi pad)\b/i),
      t('kids', '🧒 Kids', ['kids tablet', 'fire kids tablet', 'tablet for kids'], /\bkids?\b/i),
      t('fire', '🔥 Amazon Fire', ['fire tablet', 'fire hd 10', 'fire max 11'], /\bfire\b/i),
      t('eink', '📖 E-ink / note', ['e ink tablet', 'remarkable', 'boox', 'kindle scribe'], /\b(e[- ]?ink|e[- ]?paper|remarkable|boox|scribe)\b/i),
      t('windows', '🪟 Windows / 2-in-1', ['surface pro', 'windows tablet', 'tablet with keyboard'], /\b(windows|surface)\b/i),
    ],
  },
  {
    key: 'computer_accessories',
    label: 'Computer Accessories',
    icon: '🖱️',
    node: NODE.accessories,
    searchIndex: 'Computers',
    commissionRate: 0.025,
    sweetSpot: [15, 300],
    seeds: [
      'wireless mouse', 'keyboard', 'webcam', 'usb c hub', 'docking station', 'keyboard and mouse combo', 'monitor arm',
      'monitor stand', 'ergonomic mouse', 'mechanical keyboard', 'trackball', 'mouse pad', 'desk mat', 'usb hub',
      'card reader', 'usb c adapter', 'hdmi cable', 'displayport cable', 'kvm switch', 'computer speakers', 'usb microphone',
      'ups battery backup', 'surge protector', 'printer cable', 'laptop docking station dual monitor', 'thunderbolt dock',
      'logitech mx master', 'logitech keyboard', 'apple magic keyboard', 'vertical mouse', 'wrist rest', 'compressed air duster',
      'cable management', 'webcam 4k', 'ring light for computer', 'document camera', 'stylus pen', 'presentation clicker',
    ],
    subtypes: [
      t('mice', '🖱️ Mice', ['wireless mouse', 'ergonomic mouse', 'vertical mouse', 'trackball', 'logitech mx master'], /\b(mouse|mice|trackball)\b/i),
      t('keyboards', '⌨️ Keyboards', ['keyboard', 'mechanical keyboard', 'keyboard and mouse combo', 'logitech keyboard', 'apple magic keyboard'], /\bkeyboard\b/i),
      t('docks', '🔌 Hubs & docks', ['usb c hub', 'docking station', 'thunderbolt dock', 'laptop docking station dual monitor', 'usb hub', 'kvm switch'], /\b(hub|dock|docking|kvm|adapter)\b/i),
      t('webcams', '📷 Webcams & mics', ['webcam', 'webcam 4k', 'usb microphone', 'document camera'], /\b(webcam|camera|microphone|mic)\b/i),
      t('desk', '🗂️ Desk setup', ['monitor arm', 'monitor stand', 'desk mat', 'wrist rest', 'cable management'], /\b(arm|stand|mat|riser|wrist|cable)\b/i),
      t('power', '🔋 Power & UPS', ['ups battery backup', 'surge protector'], /\b(ups|battery backup|surge)\b/i),
    ],
  },
  {
    key: 'networking',
    label: 'Networking',
    icon: '📶',
    node: NODE.networking,
    searchIndex: 'Computers',
    commissionRate: 0.025,
    sweetSpot: [30, 600],
    seeds: [
      'wifi router', 'mesh wifi system', 'wifi extender', 'wifi 7 router', 'wifi 6 router', 'gaming router', 'cable modem',
      'modem router combo', 'network switch', 'ethernet cable', 'usb wifi adapter', 'powerline adapter', 'access point',
      'travel router', '5g router', 'tp-link router', 'netgear router', 'asus router', 'eero', 'google nest wifi', 'deco mesh',
      'orbi mesh', 'ubiquiti', 'poe switch', '2.5gb switch', 'wifi card pc', 'bluetooth adapter', 'nas', 'ethernet adapter usb c',
      'outdoor wifi extender', 'lte router', 'firewall router', 'unmanaged switch 8 port', 'cat 8 ethernet cable',
    ],
    subtypes: [
      t('routers', '📡 Routers', ['wifi router', 'wifi 7 router', 'wifi 6 router', 'gaming router', 'tp-link router', 'netgear router', 'asus router'], /\brouter\b/i),
      t('mesh', '🕸️ Mesh systems', ['mesh wifi system', 'eero', 'deco mesh', 'orbi mesh', 'google nest wifi'], /\b(mesh|eero|deco|orbi|nest wifi)\b/i),
      t('extenders', '📶 Extenders', ['wifi extender', 'outdoor wifi extender', 'powerline adapter'], /\b(extender|repeater|booster|powerline)\b/i),
      t('modems', '🔁 Modems', ['cable modem', 'modem router combo', '5g router', 'lte router'], /\b(modem|5g|lte)\b/i),
      t('switches', '🔀 Switches & cables', ['network switch', 'poe switch', '2.5gb switch', 'unmanaged switch 8 port', 'ethernet cable', 'cat 8 ethernet cable'], /\b(switch|ethernet|cat ?[5678])\b/i),
      t('adapters', '🧩 Adapters', ['usb wifi adapter', 'wifi card pc', 'bluetooth adapter', 'ethernet adapter usb c'], /\b(adapter|card|dongle)\b/i),
    ],
  },
  {
    key: 'computer_components',
    label: 'Computer Components',
    icon: '🧩',
    node: NODE.components,
    searchIndex: 'Computers',
    commissionRate: 0.025,
    sweetSpot: [40, 2000],
    seeds: [
      'graphics card', 'cpu processor', 'ram memory', 'motherboard', 'nvme ssd', 'power supply', 'pc case', 'cpu cooler',
      'rtx 5070', 'rtx 5060', 'rtx 5080', 'rtx 5090', 'rx 9070 xt', 'ryzen 7 9800x3d', 'ryzen 5', 'intel core ultra processor',
      'ddr5 ram', 'ddr4 ram', 'laptop ram', 'aio liquid cooler', 'case fans', 'thermal paste', 'b650 motherboard', 'z890 motherboard',
      'x870 motherboard', '850w power supply', '1000w power supply', 'mid tower case', 'mini itx case', 'wifi card', 'sound card',
      'capture card', 'corsair', 'nzxt', 'asus rog strix', 'msi', 'gigabyte', 'crucial', 'g.skill', 'lian li',
    ],
    subtypes: [
      t('gpu', '🎨 Graphics cards', ['graphics card', 'rtx 5070', 'rtx 5060', 'rtx 5080', 'rtx 5090', 'rx 9070 xt'], /\b(graphics card|gpu|geforce|rtx\s*\d{4}|radeon|rx\s*\d{4})\b/i),
      t('cpu', '🧠 Processors', ['cpu processor', 'ryzen 7 9800x3d', 'ryzen 5', 'intel core ultra processor'], /\b(processor|cpu|ryzen|core ultra|core i[3579])\b/i),
      t('ram', '🧮 Memory (RAM)', ['ram memory', 'ddr5 ram', 'ddr4 ram', 'laptop ram'], /\b(ram|ddr[45]|memory)\b/i),
      t('motherboards', '🔲 Motherboards', ['motherboard', 'b650 motherboard', 'z890 motherboard', 'x870 motherboard'], /\bmotherboard\b/i),
      t('psu', '⚡ Power supplies', ['power supply', '850w power supply', '1000w power supply'], /\b(power supply|psu)\b/i),
      t('cooling', '❄️ Cooling', ['cpu cooler', 'aio liquid cooler', 'case fans', 'thermal paste'], /\b(cooler|cooling|fan|thermal|aio)\b/i),
      t('cases', '🗄️ Cases', ['pc case', 'mid tower case', 'mini itx case'], /\b(case|chassis|tower)\b/i),
    ],
  },
  {
    key: 'drives_storage',
    label: 'Drives & Storage',
    icon: '💾',
    node: NODE.storage,
    searchIndex: 'Computers',
    commissionRate: 0.025,
    sweetSpot: [20, 600],
    seeds: [
      'ssd', 'portable ssd', 'external hard drive', 'nvme ssd', 'microsd card', 'usb flash drive', 'sd card', '2tb ssd',
      '1tb ssd', '4tb ssd', 'samsung ssd', 'crucial ssd', 'wd black', 'sandisk', 'seagate', 'kingston', 'lexar',
      'nas hard drive', 'internal hard drive', 'sata ssd', 'pcie 5.0 ssd', 'ssd for ps5', 'usb c flash drive',
      'iphone flash drive', 'hard drive enclosure', 'm.2 enclosure', 'external ssd 2tb', 'desktop external hard drive',
      'microsd 512gb', 'sd card 256gb', 'cfexpress card', 'synology nas', 'rugged ssd',
    ],
    subtypes: [
      t('internal_ssd', '⚡ Internal SSD', ['nvme ssd', 'samsung ssd', 'crucial ssd', 'wd black', 'pcie 5.0 ssd', 'sata ssd', 'ssd for ps5'], /\b(nvme|m\.2|internal ssd|sata|pcie)\b/i),
      t('portable_ssd', '🧳 Portable SSD', ['portable ssd', 'external ssd 2tb', 'rugged ssd', 'sandisk portable ssd'], /\b(portable|external)\s*(?:solid state|ssd)|\bportable ssd\b/i),
      t('hdd', '🗄️ Hard drives', ['external hard drive', 'internal hard drive', 'nas hard drive', 'desktop external hard drive'], /\b(hard drive|hdd)\b/i),
      t('cards', '🃏 Memory cards', ['microsd card', 'sd card', 'microsd 512gb', 'sd card 256gb', 'cfexpress card'], /\b(micro ?sd|sd card|sdxc|cfexpress)\b/i),
      t('flash', '🔑 Flash drives', ['usb flash drive', 'usb c flash drive', 'iphone flash drive'], /\b(flash drive|thumb drive|usb drive|pen drive)\b/i),
      t('nas', '🏠 NAS', ['synology nas', 'nas hard drive', 'nas'], /\b(nas|network attached)\b/i),
    ],
  },
  {
    key: 'custom_pcs',
    label: 'Custom PCs',
    icon: '🛠️',
    node: NODE.desktops,
    searchIndex: 'Computers',
    commissionRate: 0.025,
    sweetSpot: [500, 4000],
    seeds: [
      'custom gaming pc', 'prebuilt gaming pc', 'gaming pc rtx 5070', 'gaming pc rtx 5080', 'gaming pc rtx 5060', 'gaming pc ryzen 7',
      'skytech gaming pc', 'cyberpowerpc gaming pc', 'ibuypower gaming pc', 'nzxt player pc', 'msi aegis', 'alienware aurora',
      'corsair vengeance pc', 'gaming pc liquid cooled', 'white gaming pc', 'small form factor gaming pc', 'gaming pc 32gb ram',
      'gaming pc 9800x3d', 'gaming pc intel core ultra 9', 'budget gaming pc', 'streaming pc', 'gaming pc with monitor',
      'velztorm', 'avgpc gaming pc', 'thermaltake gaming pc', 'lenovo legion tower 7i',
    ],
    subtypes: [
      t('budget', '💲 Budget builds', ['budget gaming pc', 'gaming pc rtx 5060', 'gaming pc ryzen 5'], /\b(rtx\s*(?:5060|4060|3060)|rx\s*7600|ryzen 5)\b/i),
      t('high_end', '🚀 High-end', ['gaming pc rtx 5080', 'gaming pc 9800x3d', 'gaming pc intel core ultra 9', 'alienware aurora'], /\b(rtx\s*(?:5080|5090|4080|4090)|9800x3d|9950x|ultra 9|i9)\b/i),
      t('sff', '📦 Small form factor', ['small form factor gaming pc', 'mini gaming pc'], /\b(small form|sff|mini|itx)\b/i),
      t('white', '🤍 White builds', ['white gaming pc'], /\bwhite\b/i),
    ],
  },
  {
    key: 'laptop_accessories',
    label: 'Laptop Accessories',
    icon: '🎒',
    node: NODE.laptopAccessories,
    searchIndex: 'Computers',
    commissionRate: 0.025,
    sweetSpot: [15, 200],
    seeds: [
      'laptop stand', 'laptop cooling pad', 'laptop backpack', 'laptop sleeve', 'laptop charger', 'usb c laptop charger',
      'laptop bag', 'laptop docking station', 'laptop riser', 'laptop case', 'macbook case', 'laptop privacy screen',
      'laptop lock', 'laptop tray', 'laptop desk', 'laptop keyboard cover', 'laptop screen extender', 'laptop power bank',
      'macbook charger', 'dell charger', 'hp charger', 'lenovo charger', 'laptop table for bed', 'laptop skin',
      'laptop stand adjustable', 'vertical laptop stand', 'gaming laptop cooling pad', 'laptop messenger bag', 'rolling laptop bag',
    ],
    subtypes: [
      t('stands', '📐 Stands & risers', ['laptop stand', 'laptop riser', 'laptop stand adjustable', 'vertical laptop stand'], /\b(stand|riser|holder)\b/i),
      t('cooling', '❄️ Cooling pads', ['laptop cooling pad', 'gaming laptop cooling pad'], /\b(cooling|cooler|fan)\b/i),
      t('bags', '🎒 Bags & sleeves', ['laptop backpack', 'laptop sleeve', 'laptop bag', 'laptop messenger bag', 'rolling laptop bag', 'laptop case'], /\b(backpack|sleeve|bag|case|briefcase)\b/i),
      t('chargers', '🔌 Chargers & power', ['laptop charger', 'usb c laptop charger', 'macbook charger', 'laptop power bank'], /\b(charger|adapter|power bank|power supply)\b/i),
      t('screens', '🖥️ Screen extenders', ['laptop screen extender', 'laptop privacy screen'], /\b(extender|privacy|screen)\b/i),
    ],
  },
  {
    key: 'printers_ink',
    label: 'Printers & Ink',
    icon: '🖨️',
    node: NODE.printers,
    searchIndex: 'OfficeProducts',
    commissionRate: 0.04,
    sweetSpot: [50, 700],
    seeds: [
      'printer', 'wireless printer', 'laser printer', 'all in one printer', 'color laser printer', 'photo printer', 'inkjet printer',
      'hp printer', 'canon printer', 'brother printer', 'epson ecotank', 'label printer', 'sticker printer', 'portable printer',
      '3d printer', 'mini photo printer', 'thermal printer', 'printer scanner copier', 'supertank printer', 'monochrome laser printer',
      { q: 'ink cartridges', node: NODE.ink }, { q: 'hp ink', node: NODE.ink }, { q: 'canon ink', node: NODE.ink },
      { q: 'epson ink', node: NODE.ink }, { q: 'toner cartridge', node: NODE.ink }, { q: 'brother toner', node: NODE.ink },
      'document scanner', 'photo scanner',
    ],
    subtypes: [
      t('inkjet', '🎨 Inkjet / all-in-one', ['inkjet printer', 'all in one printer', 'wireless printer', 'canon printer', 'hp printer'], /\b(inkjet|all[- ]in[- ]one)\b/i),
      t('tank', '🛢️ Ink tank (EcoTank)', ['epson ecotank', 'supertank printer', 'canon megatank'], /\b(ecotank|supertank|megatank|ink tank|tank)\b/i),
      t('laser', '⚡ Laser', ['laser printer', 'color laser printer', 'monochrome laser printer', 'brother printer'], /\blaser\b/i),
      t('photo', '📸 Photo / portable', ['photo printer', 'mini photo printer', 'portable printer'], /\b(photo|portable|mini)\b/i),
      t('label', '🏷️ Label / thermal', ['label printer', 'thermal printer', 'sticker printer'], /\b(label|thermal|sticker)\b/i),
      t('ink', '💧 Ink & toner', ['ink cartridges', 'hp ink', 'canon ink', 'epson ink', 'toner cartridge', 'brother toner'], /\b(ink|toner|cartridge)\b/i),
      t('3d', '🧊 3D printers', ['3d printer', 'bambu lab', 'creality'], /\b3d\b/i),
    ],
  },
  {
    key: 'software',
    label: 'Software',
    icon: '💿',
    node: NODE.software,
    searchIndex: 'Software',
    commissionRate: 0.04,
    sweetSpot: [20, 400],
    seeds: [
      'microsoft office', 'microsoft 365', 'antivirus', 'windows 11', 'turbotax', 'norton 360', 'mcafee', 'adobe',
      'photo editing software', 'video editing software', 'vpn', 'quickbooks', 'parallels', 'h&r block tax software',
      'bitdefender', 'kaspersky', 'office home and business', 'cyberlink', 'corel', 'rosetta stone', 'pc cleaner', 'nero',
    ],
    subtypes: [
      t('office', '📄 Office suites', ['microsoft office', 'microsoft 365', 'office home and business'], /\b(office|microsoft 365)\b/i),
      t('security', '🛡️ Antivirus & VPN', ['antivirus', 'norton 360', 'mcafee', 'bitdefender', 'vpn'], /\b(antivirus|security|norton|mcafee|bitdefender|vpn|kaspersky)\b/i),
      t('tax', '🧾 Tax & finance', ['turbotax', 'h&r block tax software', 'quickbooks'], /\b(tax|turbotax|quickbooks)\b/i),
      t('creative', '🎬 Photo & video', ['photo editing software', 'video editing software', 'adobe', 'cyberlink', 'corel'], /\b(photo|video|adobe|editing|corel|cyberlink)\b/i),
    ],
  },
  {
    key: 'office_electronics',
    label: 'Office Electronics',
    icon: '🗂️',
    node: NODE.officeElectronics,
    searchIndex: 'OfficeProducts',
    commissionRate: 0.04,
    sweetSpot: [20, 500],
    seeds: [
      'label maker', 'laminator', 'paper shredder', 'document scanner', 'calculator', 'graphing calculator', 'projector',
      'portable projector', 'smart board', 'conference speakerphone', 'conference camera', 'time clock', 'cash register',
      'money counter', 'presentation remote', 'electric stapler', 'electric pencil sharpener', 'cordless phone', 'desk phone',
      'scientific calculator', 'thermal label printer', 'barcode scanner', 'receipt printer', 'fax machine', 'whiteboard camera',
    ],
    subtypes: [
      t('labels', '🏷️ Label makers', ['label maker', 'thermal label printer'], /\b(label)\b/i),
      t('shredders', '✂️ Shredders & laminators', ['paper shredder', 'laminator'], /\b(shredder|laminat)/i),
      t('calculators', '🧮 Calculators', ['calculator', 'graphing calculator', 'scientific calculator'], /\bcalculator\b/i),
      t('meeting', '📹 Meeting room', ['conference speakerphone', 'conference camera', 'projector', 'smart board', 'whiteboard camera'], /\b(conference|projector|speakerphone|board|camera)\b/i),
      t('scanners', '📄 Scanners', ['document scanner', 'barcode scanner'], /\bscanner\b/i),
    ],
  },
];

/** Amazon menu order for the UI (Shop by Store / Best Sellers / Related). */
export const COMPUTER_MENU = {
  shopByStore: ['handpicked_electronics', 'laptops', 'desktops', 'pc_gaming', 'monitors', 'tablets', 'computer_accessories', 'networking', 'computer_components', 'drives_storage', 'custom_pcs'],
  bestSellers: ['laptops', 'desktops', 'pc_gaming', 'monitors', 'tablets', 'laptop_accessories', 'networking', 'computer_components', 'drives_storage'],
  related: ['printers_ink', 'software', 'office_electronics'],
};

export function getComputerCategory(key: string): ComputerCategory | undefined {
  return COMPUTER_CATEGORIES.find((c) => c.key === key);
}

export function normalizeSeed(seed: string | SeedSpec): SeedSpec {
  return typeof seed === 'string' ? { q: seed } : seed;
}

/** Searches for a category; with types selected, only those types' focused queries (then the rest for depth). */
export function computerSearchSeeds(cat: ComputerCategory, subtypeKeys: string[] = []): SeedSpec[] {
  const out: SeedSpec[] = [];
  const seen = new Set<string>();
  const push = (s: SeedSpec) => { const k = `${s.q.toLowerCase()}|${s.node || ''}`; if (!seen.has(k)) { seen.add(k); out.push(s); } };
  const chosen = cat.subtypes.filter((s) => subtypeKeys.includes(s.key));
  if (chosen.length) {
    // Round-robin the selected types so page 1 shows every type, not just the first one.
    const lists = chosen.map((s) => s.queries.map((q) => {
      const fromSeeds = cat.seeds.map(normalizeSeed).find((x) => x.q === q);
      return fromSeeds || { q };
    }));
    const max = Math.max(...lists.map((l) => l.length));
    for (let i = 0; i < max; i++) for (const l of lists) if (l[i]) push(l[i]);
    // Only on-type searches: paging then walks each one deeper (Amazon pages 2-10) instead of
    // falling back to generic category searches whose results the type filter would hide.
    return out;
  }
  for (const s of cat.seeds) push(normalizeSeed(s));
  return out;
}

/** Does a listing match at least one selected type? (No types selected → everything matches.) */
export function matchesSubtypes(cat: ComputerCategory, subtypeKeys: string[], text: string): boolean {
  const chosen = cat.subtypes.filter((s) => subtypeKeys.includes(s.key));
  if (!chosen.length) return true;
  return chosen.some((s) => !s.match || s.match.test(text));
}
