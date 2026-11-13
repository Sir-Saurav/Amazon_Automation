/**
 * BelleBliss Fashions — brand kit for the Pinterest studio.
 *
 * Everything that makes the profile look like ONE brand lives here: name, voice, palettes, fonts,
 * board architecture, disclosure, banned words. Templates, copy engine and scheduler all read it,
 * so changing the brand means editing this file only.
 */

export const BRAND = {
  name: 'BelleBliss Fashions',
  short: 'BelleBliss',
  monogram: 'BB',
  tagline: 'Everyday outfits, effortlessly chic',
  /** Signature shown on every video end card and image pin. */
  signature: 'BelleBliss',
  signatureSub: 'FASHIONS',
  /** Voice rules fed to the copy writer. */
  voice: [
    'Warm, confident friend with good taste. Never pushy, never salesy.',
    'Talk about how she will FEEL and WHERE she will wear it, backed by real listing details.',
    'Short editorial lines. Sentence case. No exclamation marks in overlays.',
    'Speak to women of every age and size. No body-shaming, no "flattering for problem areas".',
  ],
} as const;

/**
 * Amazon Associates requires a clear disclosure wherever the link appears; Pinterest requires paid/
 * affiliate relationships to be disclosed in the pin. #CommissionsEarned is Amazon's own suggested tag.
 */
export const DISCLOSURE = 'As an Amazon Associate I earn from qualifying purchases. #CommissionsEarned';

/** House style: these never appear in overlays or pin copy (same list as the YouTube engine). */
export const BANNED_WORDS = [
  'perfect', 'great', 'solid', 'reliable', 'immersive', 'impressive', 'seamless', 'gamechanger',
  'game-changer', 'game changer', 'powerhouse', 'unparalleled', 'revolutionary', 'sponsored',
  'has you covered', 'what are you waiting for', 'in terms of', 'when it comes to', "let's dive",
  'in conclusion', 'standout feature', 'flattering for problem areas', 'hide your flaws', 'slimming',
];

export type PaletteKey = 'blush' | 'champagne' | 'sage' | 'noir' | 'mocha' | 'sky';

export interface Palette {
  key: PaletteKey;
  label: string;
  bg: string;        // page / paper
  bg2: string;       // secondary panel
  ink: string;       // main text
  soft: string;      // secondary text
  accent: string;    // thin lines, numerals, signature
  onPhoto: string;   // text colour over photos
  scrim: string;     // gradient used under text on photos
}

/** Palettes rotate per product so the grid looks curated, not repetitive. */
export const PALETTES: Record<PaletteKey, Palette> = {
  blush: {
    key: 'blush', label: 'Blush & Ivory',
    bg: '#F7EDE8', bg2: '#EFD9D1', ink: '#3A2A28', soft: '#7D625D', accent: '#B9806F',
    onPhoto: '#FFF9F5', scrim: 'rgba(58,32,28,0.55)',
  },
  champagne: {
    key: 'champagne', label: 'Champagne',
    bg: '#F6F0E6', bg2: '#E9DCC6', ink: '#2F2822', soft: '#7A6A58', accent: '#B8955C',
    onPhoto: '#FFFBF3', scrim: 'rgba(40,30,18,0.55)',
  },
  sage: {
    key: 'sage', label: 'Sage Linen',
    bg: '#EEF0E8', bg2: '#DCE2D2', ink: '#2C3329', soft: '#66705F', accent: '#8C9A78',
    onPhoto: '#FBFCF7', scrim: 'rgba(30,38,26,0.55)',
  },
  noir: {
    key: 'noir', label: 'Evening Noir',
    bg: '#17130F', bg2: '#241D17', ink: '#F4ECE1', soft: '#BBA98F', accent: '#C9A66B',
    onPhoto: '#FFF8EC', scrim: 'rgba(10,8,6,0.62)',
  },
  mocha: {
    key: 'mocha', label: 'Mocha Cozy',
    bg: '#EFE6DC', bg2: '#DCCBB8', ink: '#33261C', soft: '#7B6553', accent: '#A0775A',
    onPhoto: '#FFF8F0', scrim: 'rgba(45,30,20,0.58)',
  },
  sky: {
    key: 'sky', label: 'Coastal Sky',
    bg: '#EDF1F4', bg2: '#D8E2EA', ink: '#22303B', soft: '#5E7280', accent: '#7F9BB0',
    onPhoto: '#F8FBFD', scrim: 'rgba(20,32,42,0.55)',
  },
};

export const FONT_FAMILIES = {
  display: 'Cormorant Garamond',   // editorial serif headlines
  sans: 'Jost',                    // small caps labels, captions
  script: 'Pinyon Script',         // signature + one accent word
};

export interface BoardDef {
  key: string;
  name: string;
  description: string;
  /** Words that route a product to this board. */
  match: string[];
  /** Months (1-12) when this board is most searched; empty = evergreen. */
  months?: number[];
}

/**
 * Board architecture. Names are what women actually type into Pinterest search, so every board is
 * itself a search result. Descriptions are keyword-rich but readable (Pinterest indexes them).
 */
export const BOARDS: BoardDef[] = [
  { key: 'amazon_finds', name: 'Amazon Fashion Finds', match: ['*'],
    description: 'The best Amazon fashion finds for women: dresses, tops, sweaters, jeans and outfit ideas that look far more expensive than they are. Curated by BelleBliss Fashions.' },
  { key: 'outfit_ideas', name: "Women's Outfit Ideas", match: ['*'],
    description: 'Everyday outfit ideas for women. Easy outfit inspiration for work, weekends, date nights and travel, with links to shop each look.' },
  { key: 'casual', name: 'Casual Outfits for Women', match: ['casual', 'tee', 't-shirt', 'jeans', 'denim', 'jogger', 'sweatshirt', 'hoodie', 'cardigan', 'shacket', 'everyday'],
    description: 'Casual outfits for women that still look put together: jeans outfits, comfy tops, layering pieces and weekend looks.' },
  { key: 'work', name: 'Work Outfits & Business Casual', match: ['work', 'office', 'blazer', 'trouser', 'business', 'button down', 'button-down', 'blouse', 'pencil', 'suit'],
    description: 'Business casual outfits for women: work dresses, blazers, trousers and blouses for the office that are comfortable all day.' },
  { key: 'dresses', name: 'Dresses for Every Occasion', match: ['dress', 'gown', 'sundress', 'maxi', 'midi', 'mini dress'],
    description: 'Dresses for every occasion: maxi dresses, midi dresses, sundresses, wedding guest dresses and party dresses for women.' },
  { key: 'date_night', name: 'Date Night Outfits', match: ['date', 'party', 'satin', 'silk', 'bodycon', 'evening', 'cocktail', 'going out', 'sequin'],
    description: 'Date night outfit ideas for women: satin dresses, going-out tops and evening looks that feel confident and comfortable.' },
  { key: 'cozy', name: 'Cozy Sweaters & Loungewear', match: ['sweater', 'knit', 'cardigan', 'lounge', 'pajama', 'fleece', 'sherpa', 'cozy', 'hoodie', 'jogger', 'set'],
    description: 'Cozy outfits for women: oversized sweaters, chunky knits, cardigans, matching lounge sets and comfy at-home outfits.', months: [9, 10, 11, 12, 1, 2] },
  { key: 'wedding_guest', name: 'Wedding Guest Dresses', match: ['wedding', 'formal', 'gown', 'chiffon', 'floral maxi', 'guest'],
    description: 'Wedding guest dresses for every season and dress code: floral maxis, formal midis and elegant gowns for women.', months: [3, 4, 5, 6, 7, 8, 9, 10] },
  { key: 'vacation', name: 'Vacation & Beach Outfits', match: ['vacation', 'beach', 'swim', 'cover up', 'linen', 'resort', 'sundress', 'boho', 'travel'],
    description: 'Vacation outfits and beach looks for women: linen sets, swim cover ups, sundresses and resort wear for your next trip.', months: [3, 4, 5, 6, 7, 8, 12, 1] },
  { key: 'activewear', name: 'Activewear & Athleisure', match: ['legging', 'yoga', 'workout', 'active', 'gym', 'sports bra', 'athletic', 'running', 'flare legging'],
    description: 'Activewear and athleisure outfits for women: leggings, workout sets and sporty looks you can wear from the gym to coffee.' },
  { key: 'fall', name: 'Fall Outfits for Women', match: ['fall', 'autumn', 'shacket', 'boots', 'plaid', 'flannel', 'corduroy'],
    description: 'Fall outfit ideas for women: cozy layers, shackets, sweaters, boots and autumn colors for every day.', months: [8, 9, 10, 11] },
  { key: 'winter', name: 'Winter Outfits for Women', match: ['winter', 'coat', 'puffer', 'wool', 'turtleneck', 'thermal', 'sherpa', 'fleece'],
    description: 'Winter outfit ideas for women: warm coats, turtlenecks, knitwear and cold weather outfits that stay stylish.', months: [11, 12, 1, 2] },
  { key: 'spring', name: 'Spring Outfits for Women', match: ['spring', 'floral', 'pastel', 'trench', 'light'],
    description: 'Spring outfit ideas for women: florals, light layers, pastel tops and easy transitional outfits.', months: [2, 3, 4, 5] },
  { key: 'summer', name: 'Summer Outfits for Women', match: ['summer', 'linen', 'shorts', 'tank', 'sundress', 'sleeveless', 'romper'],
    description: 'Summer outfit ideas for women: linen pants, sundresses, tank tops and breezy looks for hot days.', months: [4, 5, 6, 7, 8] },
  { key: 'holiday', name: 'Holiday Party Outfits', match: ['holiday', 'christmas', 'velvet', 'sequin', 'sparkle', 'new year', 'party', 'red dress'],
    description: "Holiday party outfits for women: velvet dresses, sequin tops, festive sets and New Year's Eve outfit ideas.", months: [10, 11, 12] },
  { key: 'shoes_bags', name: 'Shoes, Bags & Accessories', match: ['shoe', 'boot', 'sneaker', 'sandal', 'heel', 'bag', 'purse', 'tote', 'jewelry', 'scarf', 'belt', 'hat'],
    description: 'Shoes, bags and accessories that finish an outfit: boots, sneakers, totes, scarves and everyday jewelry for women.' },
];

export function boardByKey(key: string): BoardDef | undefined {
  return BOARDS.find((b) => b.key === key);
}

/** Profile copy the user pastes into Pinterest (API cannot edit bio/display name). */
export const PROFILE_KIT = {
  displayName: 'BelleBliss Fashions | Outfit Ideas',
  usernameIdeas: ['belleblissfashions', 'bellebliss.fashions', 'shopbellebliss', 'belleblissstyle'],
  bio: 'Everyday outfit ideas for women 💕 Amazon fashion finds, cozy knits, dresses & work looks that feel as good as they look. New styles daily. As an Amazon Associate I earn from qualifying purchases.',
  category: 'Fashion / Clothing (Business account → Creator or Brand)',
};

/** Pick a palette that suits the product mood (party → noir, linen → sage …) with gentle rotation. */
export function paletteForProduct(text: string, seed: number): PaletteKey {
  const t = text.toLowerCase();
  if (/\b(sequin|velvet|satin|evening|cocktail|party|black dress|little black|new year|glitter|sparkl)/.test(t)) return 'noir';
  if (/\b(linen|gauze|botanical|green|olive|sage)/.test(t)) return 'sage';
  if (/\b(sweater|knit|cardigan|fleece|sherpa|lounge|teddy|coat|wool|brown|camel)/.test(t)) return 'mocha';
  if (/\b(beach|swim|denim|chambray|navy|stripe|coastal|blue)/.test(t)) return 'sky';
  if (/\b(wedding|gold|champagne|ivory|cream|beige|neutral)/.test(t)) return 'champagne';
  const rotation: PaletteKey[] = ['blush', 'champagne', 'blush', 'sage', 'mocha'];
  return rotation[Math.abs(seed) % rotation.length];
}
