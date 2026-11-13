/**
 * Pinterest seasonal planner.
 *
 * Pinterest users plan ahead: searches for a season start rising 45-90 days before it. Pinterest's
 * own guidance is to publish seasonal pins that early so they are indexed when demand peaks. This
 * module turns today's date into (a) what to publish NOW and (b) Amazon search terms for discovery.
 */

export interface SeasonalTheme {
  key: string;
  label: string;
  /** Peak date (month 1-12, day). Publishing window opens `leadDays` before. */
  peak: [number, number];
  leadDays: number;
  /** How long after the peak the theme is still worth posting. */
  tailDays: number;
  /** Amazon search phrases (women's fashion) for discovery. */
  searches: string[];
  /** Pinterest search phrases to weave into titles/descriptions. */
  keywords: string[];
  boards: string[];
}

export const SEASONAL_THEMES: SeasonalTheme[] = [
  { key: 'valentines', label: "Valentine's Day outfits", peak: [2, 14], leadDays: 60, tailDays: 2,
    searches: ['women red satin dress', 'women valentines outfit top', 'women pink sweater heart', 'women date night dress'],
    keywords: ["valentine's day outfit", 'date night outfit', 'galentines outfit'], boards: ['date_night', 'dresses'] },
  { key: 'spring', label: 'Spring outfits', peak: [4, 10], leadDays: 75, tailDays: 30,
    searches: ['women floral midi dress', 'women spring cardigan lightweight', 'women trench coat', 'women wide leg trousers'],
    keywords: ['spring outfits women', 'spring outfit ideas', 'easter outfit'], boards: ['spring', 'outfit_ideas'] },
  { key: 'wedding_season', label: 'Wedding guest season', peak: [6, 1], leadDays: 90, tailDays: 100,
    searches: ['women wedding guest dress', 'women floral maxi dress', 'women formal midi dress chiffon'],
    keywords: ['wedding guest dress', 'summer wedding guest outfit', 'formal dress'], boards: ['wedding_guest', 'dresses'] },
  { key: 'mothers_day', label: "Mother's Day brunch", peak: [5, 10], leadDays: 50, tailDays: 1,
    searches: ['women brunch dress', 'women linen set two piece'],
    keywords: ['brunch outfit', "mother's day outfit"], boards: ['dresses', 'casual'] },
  { key: 'summer', label: 'Summer & vacation', peak: [7, 1], leadDays: 75, tailDays: 45,
    searches: ['women linen pants', 'women sundress', 'women swim cover up', 'women two piece linen set', 'women tank top summer'],
    keywords: ['summer outfits women', 'vacation outfits', 'beach outfit'], boards: ['summer', 'vacation'] },
  { key: 'back_to_routine', label: 'Back to work wardrobe', peak: [9, 5], leadDays: 50, tailDays: 20,
    searches: ['women business casual pants', 'women blazer', 'women work dress', 'women blouse office'],
    keywords: ['business casual outfits', 'work outfits women', 'office outfit'], boards: ['work'] },
  { key: 'fall', label: 'Fall outfits', peak: [10, 10], leadDays: 75, tailDays: 30,
    searches: ['women shacket', 'women oversized sweater', 'women knee high boots', 'women plaid flannel'],
    keywords: ['fall outfits women', 'fall outfit ideas', 'autumn outfits'], boards: ['fall', 'cozy'] },
  { key: 'thanksgiving', label: 'Thanksgiving outfits', peak: [11, 26], leadDays: 45, tailDays: 1,
    searches: ['women sweater dress', 'women cozy knit set'],
    keywords: ['thanksgiving outfit', 'friendsgiving outfit'], boards: ['cozy', 'fall'] },
  { key: 'holiday', label: 'Holiday party & Christmas', peak: [12, 18], leadDays: 60, tailDays: 7,
    searches: ['women velvet dress', 'women sequin top', 'women christmas sweater', 'women satin midi dress', 'women red dress holiday'],
    keywords: ['holiday party outfit', 'christmas outfit', 'christmas party dress'], boards: ['holiday', 'date_night'] },
  { key: 'nye', label: "New Year's Eve", peak: [12, 31], leadDays: 45, tailDays: 1,
    searches: ['women sequin dress', 'women sparkly party dress', 'women black satin dress'],
    keywords: ["new year's eve outfit", 'nye outfit', 'party outfit'], boards: ['holiday', 'date_night'] },
  { key: 'winter', label: 'Winter outfits', peak: [1, 10], leadDays: 75, tailDays: 45,
    searches: ['women long wool coat', 'women turtleneck sweater', 'women fleece lined leggings', 'women puffer jacket'],
    keywords: ['winter outfits women', 'cold weather outfit', 'winter outfit ideas'], boards: ['winter', 'cozy'] },
];

/** Evergreen searches that always perform in women's fashion on Pinterest. */
export const EVERGREEN_SEARCHES = [
  'women wide leg jeans', 'women oversized blazer', 'women matching lounge set', 'women ribbed tank top',
  'women flowy maxi dress', 'women high waisted leggings', 'women button down shirt', 'women cardigan',
  'women satin slip skirt', 'women crossbody bag', 'women straight leg trousers', 'women square neck top',
];

export const EVERGREEN_KEYWORDS = [
  'amazon fashion finds', 'outfit ideas for women', 'casual outfits', 'outfit inspo', 'everyday outfits',
  'classy outfits', 'chic outfits', 'amazon must haves',
];

function dayOfYear(month: number, day: number, year: number): number {
  return Math.floor((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / 86_400_000);
}

export interface ActiveTheme extends SeasonalTheme { daysToPeak: number; urgency: number }

/** Themes whose publishing window is open on `date`, most urgent first. */
export function activeThemes(date = new Date()): ActiveTheme[] {
  const y = date.getUTCFullYear();
  const today = dayOfYear(date.getUTCMonth() + 1, date.getUTCDate(), y);
  const out: ActiveTheme[] = [];
  for (const t of SEASONAL_THEMES) {
    // Check this year's and next year's peak (Dec → Jan/Feb wrap).
    for (const py of [y, y + 1]) {
      const peak = dayOfYear(t.peak[0], t.peak[1], py) + (py - y) * 365;
      const daysToPeak = peak - today;
      if (daysToPeak <= t.leadDays && daysToPeak >= -t.tailDays) {
        // Highest urgency ~3-6 weeks before the peak (indexing time + planning window).
        const urgency = daysToPeak < 0 ? 0.3 : daysToPeak <= 45 ? 1 - Math.abs(daysToPeak - 30) / 60 : 0.6 - (daysToPeak - 45) / 150;
        out.push({ ...t, daysToPeak, urgency: Math.max(0.1, Number(urgency.toFixed(2))) });
        break;
      }
    }
  }
  return out.sort((a, b) => b.urgency - a.urgency);
}

/** Search terms for discovery today: seasonal first, evergreen to fill. */
export function discoverySearches(date = new Date(), count = 8): string[] {
  const seasonal = activeThemes(date).flatMap((t) => t.searches);
  const day = Math.floor(date.getTime() / 86_400_000);
  const evergreen = EVERGREEN_SEARCHES.map((_, i) => EVERGREEN_SEARCHES[(i + day) % EVERGREEN_SEARCHES.length]);
  return Array.from(new Set([...seasonal, ...evergreen])).slice(0, count);
}

/** Seasonal keyword phrases worth weaving into copy right now. */
export function seasonalKeywords(date = new Date()): string[] {
  return activeThemes(date).slice(0, 3).flatMap((t) => t.keywords);
}
