import axios from 'axios';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { cleanAmazonImageUrl } from './imageUtils';
import { parseLaptopSpecs, matchesLaptopFilters, laptopSearchTerms, hasLaptopFilters, type LaptopSpecs, type LaptopFilters } from './laptopSpecs';
import { COMPUTER_CATEGORIES, getComputerCategory, computerSearchSeeds, matchesSubtypes, type SeedSpec } from './computerCategories';
import { handpickedProductKey, handpickedFamilyOf, isProvenSeller, spreadFamilies, handpickedPageJobs, handpickedPlaces, capPerBrandFamily } from './handpickedElectronics';
import { computeVideoOpportunity, type VideoOpportunity, type OpportunityInput } from './videoOpportunity';
import { scoreDemandBatch, competitionCheckEnabled, competitionTopN, checkYouTubeCompetition, describeCompetition, type YouTubeDemand } from './youtubeDemand';

export interface AmazonDiscoveredProduct {
  asin: string;
  title: string;
  shortTitle: string;
  brand?: string;
  canonicalUrl: string;
  affiliateUrl: string;
  smartDeepLink: string;
  primaryImage: string;
  variantImages: string[];
  price: string;
  numericPrice: number;
  originalPrice?: string;
  discountPercent?: number;
  rating: number;
  reviewsCount?: number;
  features: string[];
  category: string;
  salesRank?: {
    category: string;
    rank: number;
  };
  /** Amazon's overall best-seller rank across all departments (lower = more units sold). */
  websiteSalesRank?: number;
  /** Amazon deal badge, e.g. "Limited time deal". */
  dealBadge?: string;
  /** 0-99 demand score computed from Amazon's real sales ranks (field name kept for compatibility). */
  viralScore: number;
  estimatedCommission: string;
  viralHook: string;
  badge?: string;
  trendSource?: string;
  firstDiscoveredAt?: string;
  /** Parsed from title + bullets for laptops (brand, CPU, RAM, storage, GPU, screen, OS, type). */
  laptopSpecs?: LaptopSpecs;
  /** Handpicked Electronics product family (earbuds, tv, robot_vacuum...). */
  family?: string;
  familyLabel?: string;
  /** "Should we film this next?" score from real Amazon demand, payout, price fit, deals and brand trust. */
  opportunity?: VideoOpportunity;
  /** YouTube search demand for the brand + model (autocomplete; optional competition check). */
  youtubeDemand?: YouTubeDemand;
}

export interface AmazonDiscoveryFilters {
  query?: string;
  category?: string;
  trendSource?: 'all' | 'tiktok_viral' | 'amazon_movers' | 'deals_discounts' | 'budget_impulse' | 'creator_gear' | 'underrated_gems' | 'high_ticket';
  minPrice?: number; // In dollars (e.g. 20)
  maxPrice?: number; // In dollars (e.g. 100)
  minRating?: number; // In stars (e.g. 4.0, 4.5)
  sortBy?: 'Featured' | 'AvgCustomerReviews' | 'NewestArrivals' | 'Price:LowToHigh' | 'Price:HighToLow' | 'Relevance' | 'ViralScore' | 'Commission' | 'Opportunity';
  itemCount?: number;
  page?: number;
  dealsOnly?: boolean;
  forceFresh?: boolean;
  /** Laptop-only spec filters (brand, type, CPU, RAM, storage, GPU, screen, OS). */
  laptop?: LaptopFilters;
  /** Only products whose Amazon best-seller rank (websiteSalesRank) is at or below this. */
  maxSalesRank?: number;
  /** Computers-department type chips (e.g. monitors: gaming, 4k, ultrawide). */
  subtypes?: string[];
  /** YouTube search-demand check (default: on for the discovery modal, i.e. when sortBy is set). */
  youtubeDemand?: boolean;
}

export interface AmazonCredentialsConfig {
  appName: string;
  storeId: string;
  associateTag: string;
  clientId: string;
  clientSecret: string;
  version: string;
}

// In-memory OAuth token cache
let cachedToken: {
  accessToken: string;
  expiresAt: number;
} | null = null;

// Search results cache (keyed by query + day)
interface CachedSearchResult {
  data: {
    products: AmazonDiscoveredProduct[];
    totalResults: number;
    category: string;
    associateTag: string;
    dayKey: string;
    cooldownFilteredCount: number;
  };
  cachedAt: number;
}
const searchCache = new Map<string, CachedSearchResult>();
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes cache for active paging

// ── Rate Limiter (enforces >= 1150ms between Amazon Creators API calls) ──
let lastAmazonApiCallTimestamp = 0;
const MIN_API_INTERVAL_MS = 1150;

async function executeThrottledAmazonRequest<T>(requestFn: () => Promise<T>, retries = 2): Promise<T> {
  const now = Date.now();
  const timeSinceLast = now - lastAmazonApiCallTimestamp;
  if (timeSinceLast < MIN_API_INTERVAL_MS) {
    const delay = MIN_API_INTERVAL_MS - timeSinceLast;
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  lastAmazonApiCallTimestamp = Date.now();

  try {
    return await requestFn();
  } catch (err: any) {
    if (err.response?.status === 429 && retries > 0) {
      console.warn(`[Amazon API 429 Throttle] Backing off 1600ms before retry (${retries} left)...`);
      await new Promise((resolve) => setTimeout(resolve, 1600));
      lastAmazonApiCallTimestamp = Date.now();
      return executeThrottledAmazonRequest(requestFn, retries - 1);
    }
    throw err;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 15-DAY ANTI-REPETITION COOLDOWN & 24-HOUR REFRESH PERSISTENCE SYSTEM
// ═══════════════════════════════════════════════════════════════════════════

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (_) {}
}

const DISCOVERY_HISTORY_FILE = path.join(DATA_DIR, 'discovery_history.json');
const UPLOADED_HISTORY_FILE = path.resolve(process.cwd(), 'uploaded_history.json');

/** Products added to a video (or uploaded) are hidden from discovery for this long. Being SHOWN never starts or extends it. */
export const PRODUCT_COOLDOWN_DAYS = 20;
const FIFTEEN_DAYS_MS = PRODUCT_COOLDOWN_DAYS * 24 * 60 * 60 * 1000; // name kept; value is 20 days

export interface DiscoveryHistoryEntry {
  asin: string;
  title: string;
  lastDiscoveredAt: number;
  lastUsedAt?: number;
  action: 'shown' | 'added_batch' | 'added_single';
}

interface DiscoveryHistoryStore {
  version: number;
  products: Record<string, DiscoveryHistoryEntry>;
  lastDailyRefresh: string; // YYYY-MM-DD
}

function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function loadDiscoveryHistory(): DiscoveryHistoryStore {
  try {
    if (fs.existsSync(DISCOVERY_HISTORY_FILE)) {
      const raw = fs.readFileSync(DISCOVERY_HISTORY_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.products === 'object') {
        return parsed;
      }
    }
  } catch (e) {
    console.warn('[Discovery History] Failed to load, initializing fresh:', e);
  }
  return {
    version: 1,
    products: {},
    lastDailyRefresh: getTodayKey(),
  };
}

function saveDiscoveryHistory(store: DiscoveryHistoryStore): void {
  try {
    // Prune entries older than 30 days to keep file light
    const cutoff = Date.now() - (30 * 24 * 60 * 60 * 1000);
    const cleanedProducts: Record<string, DiscoveryHistoryEntry> = {};
    for (const [asin, entry] of Object.entries(store.products)) {
      if (entry.lastDiscoveredAt >= cutoff || (entry.lastUsedAt && entry.lastUsedAt >= cutoff)) {
        cleanedProducts[asin] = entry;
      }
    }
    store.products = cleanedProducts;
    fs.writeFileSync(DISCOVERY_HISTORY_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch (e) {
    console.error('[Discovery History] Failed to save:', e);
  }
}

/**
 * Extracts a clean 10-character Amazon ASIN from any Amazon URL or string
 */
export function extractAsin(urlOrAsin: string): string | null {
  if (!urlOrAsin) return null;
  const trimmed = urlOrAsin.trim().toUpperCase();
  if (/^[A-Z0-9]{10}$/.test(trimmed)) return trimmed;

  const match = urlOrAsin.match(/(?:dp|gp\/product|d|product|asin|aw\/d)\/([A-Z0-9]{10})/i)
    || urlOrAsin.match(/(?:\/|^)([A-Z0-9]{10})(?:\/|\?|$)/i)
    || urlOrAsin.match(/[?&]asin=([A-Z0-9]{10})/i);

  return match && match[1]?.length === 10 ? match[1].toUpperCase() : null;
}

/**
 * Checks whether an ASIN is currently inside the 15-day cooldown window.
 * Excludes products that were:
 * 1) Discovered or added in the last 15 days (tracked in discovery_history.json)
 * 2) Uploaded to YouTube in the last 15 days (tracked in uploaded_history.json)
 */
export function isAsinOn15DayCooldown(asin: string): boolean {
  if (!asin) return false;
  const cleanAsin = asin.trim().toUpperCase();
  const now = Date.now();

  // 1. Check discovery history store for used/added products
  const store = loadDiscoveryHistory();
  const entry = store.products[cleanAsin];
  if (entry) {
    // If the product was added to a batch/project/single, strictly lock it for 15 days
    // Only real use counts (added to a group/single video). Merely showing it never locks it.
    if (entry.lastUsedAt && (now - entry.lastUsedAt < FIFTEEN_DAYS_MS)) {
      return true;
    }
  }

  // 2. Check uploaded_history.json (videos already published to YouTube in the last 15 days)
  try {
    if (fs.existsSync(UPLOADED_HISTORY_FILE)) {
      const rawUploads = fs.readFileSync(UPLOADED_HISTORY_FILE, 'utf8');
      const uploads = JSON.parse(rawUploads);
      if (Array.isArray(uploads)) {
        for (const u of uploads) {
          if (!u.uploadedAt) continue;
          const uploadTime = Date.parse(u.uploadedAt);
          if (isNaN(uploadTime) || now - uploadTime >= FIFTEEN_DAYS_MS) continue;

          const uAsin = extractAsin(u.amazonUrl || '') || extractAsin(u.cleanAmazonUrl || '');
          if (uAsin && uAsin === cleanAsin) {
            return true;
          }
        }
      }
    }
  } catch (err) {
    // Non-fatal fallback
  }

  return false;
}

/**
 * Marks products as discovered/shown or used (added to single/batch).
 * Only 'added_*' (real use) starts the 20-day cooldown; 'shown' just records the product.
 */
export function recordDiscoveryItems(
  items: Array<{ asin: string; title?: string }>,
  action: 'shown' | 'added_batch' | 'added_single' = 'shown'
): void {
  if (!items || items.length === 0) return;
  const store = loadDiscoveryHistory();
  const now = Date.now();

  for (const item of items) {
    const cleanAsin = (item.asin || '').trim().toUpperCase();
    if (!cleanAsin || cleanAsin.length !== 10) continue;

    const existing = store.products[cleanAsin];
    store.products[cleanAsin] = {
      asin: cleanAsin,
      title: item.title || existing?.title || 'Trending Product',
      lastDiscoveredAt: now,
      lastUsedAt: action !== 'shown' ? now : (existing?.lastUsedAt || undefined), // shown: keep the real-use date
      action: action !== 'shown' ? action : (existing?.action || 'shown'),
    };
  }

  saveDiscoveryHistory(store);
}

/**
 * Returns current cooldown and daily refresh statistics
 */
export function getDiscoveryCooldownStats(): {
  totalInCooldown: number;
  lastDailyRefresh: string;
  cooldownPeriodDays: number;
} {
  const store = loadDiscoveryHistory();
  const now = Date.now();
  const uniqueCooldownAsins = new Set<string>();

  for (const entry of Object.values(store.products)) {
    if (entry.lastUsedAt && now - entry.lastUsedAt < FIFTEEN_DAYS_MS) {
      uniqueCooldownAsins.add(entry.asin);
    }
  }

  try {
    if (fs.existsSync(UPLOADED_HISTORY_FILE)) {
      const rawUploads = fs.readFileSync(UPLOADED_HISTORY_FILE, 'utf8');
      const uploads = JSON.parse(rawUploads);
      if (Array.isArray(uploads)) {
        for (const u of uploads) {
          if (!u.uploadedAt) continue;
          const uploadTime = Date.parse(u.uploadedAt);
          if (!isNaN(uploadTime) && now - uploadTime < FIFTEEN_DAYS_MS) {
            const uAsin = extractAsin(u.amazonUrl || '') || extractAsin(u.cleanAmazonUrl || '');
            if (uAsin) uniqueCooldownAsins.add(uAsin);
          }
        }
      }
    }
  } catch (_) {}

  return {
    totalInCooldown: uniqueCooldownAsins.size,
    lastDailyRefresh: store.lastDailyRefresh || getTodayKey(),
    cooldownPeriodDays: PRODUCT_COOLDOWN_DAYS,
  };
}

/**
 * Force clear search cache to trigger fresh daily rotation
 */
export function forceRefreshDailyDiscovery(): void {
  searchCache.clear();
  const store = loadDiscoveryHistory();
  store.lastDailyRefresh = getTodayKey();
  saveDiscoveryHistory(store);
}

// ═══════════════════════════════════════════════════════════════════════════
// AMAZON AFFILIATE & CREATORS API CONFIGURATION
// ═══════════════════════════════════════════════════════════════════════════

export function getAmazonCredentials(): AmazonCredentialsConfig {
  return {
    appName: process.env.AMAZON_APP_NAME || 'Saurav-store',
    storeId: process.env.AMAZON_STORE_ID || 'saurav80600-20.saurav-store',
    associateTag: process.env.AMAZON_ASSOCIATE_TAG || 'saurav80600-20',
    clientId: process.env.AMAZON_CLIENT_ID || '',
    clientSecret: process.env.AMAZON_CLIENT_SECRET || '',
    version: process.env.AMAZON_API_VERSION || '3.1',
  };
}

export function saveAmazonCredentialsToEnv(creds: AmazonCredentialsConfig): boolean {
  try {
    const envPath = path.resolve(process.cwd(), '.env');
    let content = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';

    const entries: Record<string, string> = {
      AMAZON_APP_NAME: creds.appName,
      AMAZON_STORE_ID: creds.storeId,
      AMAZON_ASSOCIATE_TAG: creds.associateTag,
      AMAZON_CLIENT_ID: creds.clientId,
      AMAZON_CLIENT_SECRET: creds.clientSecret,
      AMAZON_API_VERSION: creds.version,
    };

    for (const [key, val] of Object.entries(entries)) {
      const regex = new RegExp(`^${key}=.*$`, 'm');
      if (regex.test(content)) {
        content = content.replace(regex, `${key}=${val}`);
      } else {
        content += `\n${key}=${val}`;
      }
    }

    fs.writeFileSync(envPath, content.trim() + '\n', 'utf8');
    cachedToken = null;
    return true;
  } catch (err) {
    console.error('saveAmazonCredentialsToEnv error:', err);
    return false;
  }
}

/**
 * Obtains a valid Bearer access token from Amazon LWA (Login with Amazon) OAuth endpoint.
 */
export async function getAmazonAccessToken(): Promise<string> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + 60 * 1000) {
    return cachedToken.accessToken;
  }

  const creds = getAmazonCredentials();
  if (!creds.clientId || !creds.clientSecret) {
    throw new Error('Amazon Client ID and Client Secret must be configured in environment');
  }

  const tokenUrl = 'https://api.amazon.com/auth/o2/token';
  const postData = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    scope: 'creatorsapi::default',
  }).toString();

  const response = await axios.post(
    tokenUrl,
    postData,
    {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 10000,
    }
  );

  if (!response.data || !response.data.access_token) {
    throw new Error('No access token returned from Amazon OAuth endpoint');
  }

  const expiresInSec = response.data.expires_in || 3600;
  cachedToken = {
    accessToken: response.data.access_token,
    expiresAt: now + expiresInSec * 1000,
  };

  return cachedToken.accessToken;
}

// ═══════════════════════════════════════════════════════════════════════════
// CATEGORY DEFINITIONS & DAILY 24-HOUR ROTATING SEARCH QUERIES
// ═══════════════════════════════════════════════════════════════════════════

export interface CategoryDefinition {
  label: string;
  icon: string;
  defaultKeywords: string[];
  premiumKeywords?: string[];
  /** Product-type searches that together cover the category (what people actually buy). */
  seeds?: string[];
  searchIndex: string;
  estimatedCommissionRate: number;
  /** Amazon browse node that restricts every search to the category (e.g. 565108 = Laptops). */
  browseNodeId?: string;
  /** How many searches each page runs (default 4). */
  seedsPerPage?: number;
  /** Brand-diversity cap per page (default 3). */
  maxPerBrand?: number;
  /** Price band where review videos convert best for this category. */
  sweetSpot?: [number, number];
}

export const CATEGORY_DEFINITIONS: Record<string, CategoryDefinition> = {
  // Laptops first: highest-priority category. Every search is pinned to Amazon's Laptops browse
  // node (565108, verified live 2026-11-15) so brand-only queries ("Dell") return laptops, not
  // chargers or sleeves. Seeds come from laptopSearchTerms() (brands x types x chips).
  laptops: {
    label: '💻 Laptops',
    icon: '💻',
    defaultKeywords: ['laptop', 'gaming laptop', 'macbook air', 'chromebook'],
    seeds: [], // dynamic: laptopSearchTerms(filters.laptop)
    searchIndex: 'Computers',
    browseNodeId: '565108',
    seedsPerPage: 10,
    maxPerBrand: 12,
    estimatedCommissionRate: 0.025,
  },
  all: {
    label: '🔥 All Trending Tech',
    icon: '🔥',
    defaultKeywords: [
      'trending gadgets electronics',
      'cool gadgets tech accessories',
      'smart gadgets under 50',
      'viral tech products',
      'best electronics gadgets',
      'gadgets that make life easier',
      'must have tech gadgets',
    ],
    premiumKeywords: [
      'flagship noise cancelling headphones',
      'creator 4k camera vlogging',
      'oled gaming monitor 240hz',
      'gaming laptop rtx 4060',
      'apple macbook air m3',
      'smart home automation hub',
    ],
    seeds: ['laptop', 'wireless earbuds', 'smart watch', 'power bank', 'bluetooth speaker', 'monitor', 'tablet', 'security camera', 'robot vacuum', 'gaming headset', 'air fryer', 'smart plug'],
    searchIndex: 'All',
    estimatedCommissionRate: 0.04,
  },
  smart_home: {
    label: 'Smart Home & Automation',
    icon: '🏠',
    defaultKeywords: [
      'smart home automation sensor',
      'smart plug matter wifi',
      'smart air purifier desk',
      'smart curtain opener robot',
      'smart temperature humidity monitor',
    ],
    premiumKeywords: [
      'smart robot vacuum mop auto empty',
      'smart video doorbell security camera',
      'smart lock fingerprint wifi keypad',
      'smart thermostat learning wifi',
    ],
    seeds: ['smart plug', 'security camera', 'video doorbell', 'smart light bulb', 'robot vacuum', 'smart lock', 'smart thermostat', 'smart display', 'mesh wifi system', 'smart sensor', 'air purifier', 'smart speaker'],
    searchIndex: 'Electronics',
    estimatedCommissionRate: 0.04,
  },
  audio: {
    label: 'Audio & Wireless Headphones',
    icon: '🎧',
    defaultKeywords: [
      'wireless earbuds noise cancelling',
      'bone conduction headphones bluetooth',
      'portable bluetooth speaker waterproof',
      'wireless over ear headphones anc',
      'retro bluetooth radio speaker',
    ],
    premiumKeywords: [
      'sony wh-1000xm5 headphones anc',
      'bose quietcomfort ultra wireless headphones',
      'shure sm7db dynamic vocal microphone',
      'sennheiser momentum wireless anc earbuds',
      'audioengine a2 plus wireless desktop speakers',
    ],
    seeds: ['wireless earbuds', 'noise cancelling headphones', 'bluetooth speaker', 'soundbar', 'gaming headset', 'usb microphone', 'open ear headphones', 'bookshelf speakers', 'kids headphones', 'turntable'],
    searchIndex: 'Electronics',
    estimatedCommissionRate: 0.035,
  },
  chargers_power: {
    label: 'Power Banks & GaN Chargers',
    icon: '⚡',
    defaultKeywords: [
      'magsafe power bank wireless kickstand',
      'gan charger 100w fast charging',
      'portable laptop power bank 65w',
      '3 in 1 wireless charging station',
      'retractable usb c fast charger',
    ],
    premiumKeywords: [
      'portable power station 300w solar generator',
      'anker 250w prime power bank smart display',
      'ugreen 300w gan fast charger 5 port',
      'qi2 3 in 1 magnetic charging station',
    ],
    seeds: ['power bank', 'usb c charger', 'wireless charger', 'portable power station', 'charging station', 'usb c cable', 'car charger', 'magnetic power bank', 'surge protector', 'laptop power bank'],
    searchIndex: 'Electronics',
    estimatedCommissionRate: 0.04,
  },
  computers_gaming: {
    label: 'PC, Laptop & Gaming Tech',
    icon: '💻',
    defaultKeywords: [
      'gaming laptop rtx',
      'mechanical keyboard wireless hot swappable',
      'portable gaming monitor 144hz',
      'ergonomic vertical wireless mouse',
      'gaming desk accessories mousepad rgb',
      'usb c docking station dual monitor',
    ],
    premiumKeywords: [
      'gaming laptop rtx 4060',
      'prebuilt gaming pc desktop rtx',
      'curved oled gaming monitor 240hz',
      'handheld gaming console pc',
      'apple macbook air m3',
      'gaming desktop computer rtx 4070',
      'alienware gaming laptop',
      'asus rog zephyrus gaming laptop',
    ],
    seeds: ['laptop', 'gaming laptop', 'monitor', 'gaming monitor', 'mechanical keyboard', 'wireless mouse', 'docking station', 'external ssd', 'desktop computer', 'webcam', 'wifi router', 'graphics card'],
    searchIndex: 'Electronics',
    estimatedCommissionRate: 0.03,
  },
  smartphones_accessories: {
    label: 'Smartphone Accessories',
    icon: '📱',
    defaultKeywords: [
      'phone stand wireless charger desk',
      'magsafe wallet stand grip',
      'ring remote for phone video clicker',
      'universal car phone mount magnetic',
      'screen cleaning kit portable microfiber',
    ],
    premiumKeywords: [
      'dji osmo mobile 6 phone gimbal stabilizer',
      'insta360 flow pro ai tracking gimbal',
      'magsafe 3 in 1 wireless charging stand desk',
    ],
    seeds: ['unlocked smartphone', 'phone case', 'screen protector', 'car phone mount', 'phone gimbal', 'selfie stick tripod', 'magsafe wallet', 'phone charger', 'phone stand', 'bluetooth tracker'],
    searchIndex: 'Electronics',
    estimatedCommissionRate: 0.04,
  },
  wearables: {
    label: 'Wearables & Smartwatches',
    icon: '⌚',
    defaultKeywords: [
      'smart ring sleep health tracker',
      'smartwatch fitness tracker waterproof',
      'smart glasses bluetooth audio',
      'heart rate monitor fitness armband',
      'smart ring for men women titanium',
    ],
    premiumKeywords: [
      'apple watch ultra titanium smartwatch',
      'garmin fenix multisport gps smartwatch',
      'oura ring gen 3 horizon smart ring',
      'whoop 4.0 health fitness tracker',
    ],
    seeds: ['smart watch', 'fitness tracker', 'smart ring', 'kids smart watch', 'gps running watch', 'smart glasses', 'heart rate monitor', 'sleep tracker'],
    searchIndex: 'Electronics',
    estimatedCommissionRate: 0.035,
  },
  cameras_drones: {
    label: 'Cameras & Content Creator Gear',
    icon: '📸',
    defaultKeywords: [
      'wireless lavalier microphone iphone',
      'action camera 4k waterproof',
      'phone gimbal stabilizer 3 axis',
      'pocket led video light rgb',
      'mini drone 4k camera beginner',
    ],
    premiumKeywords: [
      'dji osmo pocket 3 creator combo',
      'insta360 x4 8k waterproof 360 action camera',
      'sony zv-e10 mirrorless vlogging camera',
      'rode wireless pro dual channel microphone system',
      'dji mini 4 pro drone with 4k camera',
    ],
    seeds: ['action camera', 'drone with camera', 'wireless microphone', 'vlogging camera', 'ring light', 'camera tripod', 'outdoor security camera', 'dash cam', 'instant camera', 'mirrorless camera'],
    searchIndex: 'Electronics',
    estimatedCommissionRate: 0.035,
  },
  electrical_tools: {
    label: 'Electrical Tools & Testers',
    icon: '🛠️',
    defaultKeywords: [
      'electric precision screwdriver set',
      'digital multimeter auto ranging',
      'laser distance measure rechargeable',
      'thermal imaging camera infrared',
      'digital circuit tester automotive',
    ],
    premiumKeywords: [
      'fluke thermal imaging camera handheld',
      'fluke true rms digital multimeter',
      'bosch laser measure bluetooth',
    ],
    seeds: ['multimeter', 'cordless drill', 'precision screwdriver set', 'laser measure', 'soldering iron kit', 'thermal camera', 'stud finder', 'electric screwdriver', 'tool set', 'inspection camera'],
    searchIndex: 'ToolsAndHomeImprovement',
    estimatedCommissionRate: 0.04,
  },
  smart_lighting: {
    label: 'Smart LEDs & Ambient Lighting',
    icon: '💡',
    defaultKeywords: [
      'smart rgbic ambient led light bar',
      'monitor light bar auto dimming',
      'galaxy star projector bedroom',
      'under desk led lights motion sensor',
      'sunset lamp projector aesthetic',
    ],
    premiumKeywords: [
      'govee rgbic floor lamp pro with speaker',
      'philips hue gradient lightstrip tv',
      'benq screenbar halo monitor light bar',
      'nanoleaf shapes hex rgb smart wall panels',
    ],
    seeds: ['led strip lights', 'smart light bulb', 'monitor light bar', 'desk lamp', 'smart floor lamp', 'motion sensor light', 'outdoor solar lights', 'tv backlight', 'galaxy projector', 'light panels'],
    searchIndex: 'Electronics',
    estimatedCommissionRate: 0.04,
  },
  kitchen_tech: {
    label: 'Smart Kitchen & Appliances',
    icon: '🍳',
    defaultKeywords: [
      'electric gravity salt pepper grinder',
      'wireless smart meat thermometer bluetooth',
      'electric coffee mug warmer auto shut off',
      'portable electric citrus juicer',
      'rechargeable milk frother handheld',
    ],
    premiumKeywords: [
      'breville smart oven air fryer pro',
      'meater plus smart wireless meat thermometer',
      'ninja creami deluxe ice cream maker',
      'espressomaker automatic touch screen',
    ],
    seeds: ['air fryer', 'coffee maker', 'espresso machine', 'blender', 'electric kettle', 'pressure cooker', 'meat thermometer', 'ice maker', 'food processor', 'toaster oven'],
    searchIndex: 'All',
    estimatedCommissionRate: 0.04,
  },
  tv_video: {
    label: 'TV, Streaming & Projectors',
    icon: '📺',
    defaultKeywords: ['smart tv', 'streaming device', 'projector'],
    seeds: ['smart tv', 'streaming device', 'portable projector', '4k projector', 'soundbar', 'tv wall mount', 'universal remote', 'hdmi switch'],
    searchIndex: 'Electronics',
    estimatedCommissionRate: 0.02,
  },
  tablets_ereaders: {
    label: 'Tablets & E-Readers',
    icon: '📲',
    defaultKeywords: ['tablet', 'e reader'],
    seeds: ['tablet', 'kids tablet', 'e reader', 'android tablet', 'drawing tablet', 'tablet keyboard case', 'stylus pen'],
    searchIndex: 'Electronics',
    estimatedCommissionRate: 0.03,
  },
  car_tech: {
    label: 'Car Electronics',
    icon: '🚗',
    defaultKeywords: ['dash cam', 'car charger'],
    seeds: ['dash cam', 'wireless carplay adapter', 'car phone mount', 'tire inflator', 'jump starter', 'car vacuum', 'backup camera', 'car charger'],
    searchIndex: 'All',
    estimatedCommissionRate: 0.04,
  },
  women_fashion: {
    label: "Women's Fashion (Pinterest)",
    icon: '👗',
    defaultKeywords: ['women dress', 'women sweater', 'women cardigan'],
    seeds: ['women dress', 'women cardigan', 'women sweater', 'women wide leg pants', 'women blazer', 'women lounge set', 'women jeans', 'women blouse', 'women maxi skirt', 'women shacket'],
    searchIndex: 'FashionWomen',
    estimatedCommissionRate: 0.04,
  },
  personal_care_tech: {
    label: 'Personal Care Tech',
    icon: '🪥',
    defaultKeywords: ['electric toothbrush', 'hair dryer'],
    seeds: ['electric toothbrush', 'water flosser', 'hair dryer', 'hair straightener', 'electric shaver', 'massage gun', 'hair clippers', 'smart scale'],
    searchIndex: 'All',
    estimatedCommissionRate: 0.04,
  },
};

// Amazon Computers department (Shop by Store / Best Sellers / Related), node-pinned and verified live.
for (const c of COMPUTER_CATEGORIES) {
  CATEGORY_DEFINITIONS[c.key] = {
    label: `${c.icon} ${c.label}`,
    icon: c.icon,
    defaultKeywords: [],
    seeds: [], // dynamic: computerSearchSeeds(category, subtypes)
    searchIndex: c.searchIndex,
    browseNodeId: c.node,
    seedsPerPage: c.key === 'handpicked_electronics' ? 12 : 10,
    maxPerBrand: 8,
    sweetSpot: c.sweetSpot,
    estimatedCommissionRate: c.commissionRate,
  };
}
CATEGORY_DEFINITIONS.laptops.sweetSpot = [250, 2500];

/**
 * Computes a deterministic 24-hour day index to rotate daily search keywords
 */
function getDailyRotationIndex(length: number): number {
  const dayOfYear = Math.floor(Date.now() / (24 * 60 * 60 * 1000));
  return length > 0 ? (dayOfYear % length) : 0;
}

/**
 * Extracts a concise, clean product name from an overly verbose Amazon title
 */
function cleanShortName(fullTitle: string): string {
  if (!fullTitle) return 'Trending Tech Gadget';
  let cleaned = fullTitle
    .replace(/^(Apple|Samsung|Anker|Sony|Bose|DJI|Google|Xiaomi|Logitech|UGREEN|Baseus|Shure|Govee|Insta360)\s+/i, '$1 ')
    .split(/[,|–—\(\[\{]/)[0]
    .trim();

  const words = cleaned.split(/\s+/);
  if (words.length > 7) {
    cleaned = words.slice(0, 7).join(' ');
  }
  return cleaned;
}

// ═══════════════════════════════════════════════════════════════════════════
// ANTI-JUNK & BRAND DIVERSITY ENFORCEMENT ENGINE
// ═══════════════════════════════════════════════════════════════════════════

const BANNED_JUNK_PATTERNS = [
  /\b(staubron|stgaubron)\b/i,
  /\btechmagnet\b/i,
  /\bblair\s+technology\b/i,
  /\balarco\b/i,
  /\bsj\s+gaming\b/i,
  /\bi7[- ]6700\b/i,
  /\bi7[- ]4770\b/i,
  /\bi7[- ]3770\b/i,
  /\bi7[- ]2600\b/i,
  /\bi5[- ]6500\b/i,
  /\bi5[- ]4570\b/i,
  /\bi5[- ]3470\b/i,
  /\bi5[- ]2400\b/i,
  /\bxeon\s+e5\b/i,
  /\bcore\s+2\s+(duo|quad)\b/i,
  /\brx\s+550\b/i,
  /\brx\s+560\b/i,
  /\bgt\s+(710|730|1030)\b/i,
  /\bgtx\s+1050\b/i,
  /\b(6th|4th|3rd|2nd)\s+gen\b/i,
  /\b(renewed|refurbished)\b/i,
];

/**
 * Rejects products containing obsolete scam specs or known spam assembler brands
 */
export function isJunkOrSpamProduct(title: string, brand?: string): boolean {
  const combined = `${brand || ''} ${title || ''}`.toLowerCase();
  for (const pattern of BANNED_JUNK_PATTERNS) {
    if (pattern.test(combined)) {
      return true;
    }
  }
  return false;
}

/**
 * Enforces brand diversity across discovery results:
 * Prevents any single brand/seller from flooding results (max 2 per brand).
 */
export function enforceBrandDiversity(
  products: AmazonDiscoveredProduct[],
  maxPerBrand = 2
): AmazonDiscoveredProduct[] {
  const brandCounts = new Map<string, number>();
  const diverseList: AmazonDiscoveredProduct[] = [];

  for (const product of products) {
    const rawBrand = (product.brand || '').trim().toLowerCase();
    // Normalize or fallback to first word of title
    const firstWord = product.title.trim().split(/\s+/)[0].toLowerCase();
    const brandKey = (rawBrand && rawBrand !== 'unknown' && rawBrand !== 'nobrand') ? rawBrand : firstWord;
    const currentCount = brandCounts.get(brandKey) || 0;

    if (currentCount < maxPerBrand) {
      brandCounts.set(brandKey, currentCount + 1);
      diverseList.push(product);
    }
  }

  return diverseList;
}

// ═══════════════════════════════════════════════════════════════════════════
// SEARCH AMAZON PRODUCTS — real demand signals only
// ═══════════════════════════════════════════════════════════════════════════
// What the Creators API actually returns (verified live): title, brand, price, savings, deal
// badge, Amazon's overall best-seller rank (websiteSalesRank) and the category rank. It does
// NOT return star ratings or review counts, so none are invented: the rating filter is passed
// to Amazon (minReviewsRating) and Amazon applies it on its side.
//
// Coverage: each category has 8-12 product-type searches. Every "page" runs a batch of them,
// and later pages walk deeper into each search (up to Amazon's 10 pages x 10 items), so a
// category exposes 1,000+ real products instead of one or two fixed keyword queries.

const SEEDS_PER_PAGE = 4;
const MAX_AMAZON_PAGE = 10;

const TREND_SEED_OVERRIDES: Partial<Record<NonNullable<AmazonDiscoveryFilters['trendSource']>, string[]>> = {
  creator_gear: ['wireless microphone', 'ring light', 'vlogging camera', 'camera tripod', 'phone gimbal', 'usb microphone', 'webcam', 'action camera', 'green screen', 'stream deck'],
  tiktok_viral: ['cool gadgets', 'tech gadgets', 'desk gadgets', 'car gadgets', 'kitchen gadgets', 'travel gadgets', 'smart gadgets', 'gaming accessories', 'phone accessories', 'home gadgets'],
};

const ACCESSORY_NOISE = /\b(case|sleeve|cover|skin|protector|decal|sticker|replacement|bag|backpack|(?<!dual |tri |dual-|tri-)band(?!width)|strap|holder|organizer|cleaning kit)\b/i;

function seedsFor(categoryKey: string, trendSource: string, laptop?: LaptopFilters, subtypes?: string[]): SeedSpec[] {
  if (categoryKey === 'laptops') return laptopSearchTerms(laptop).map((q) => ({ q }));
  const computer = getComputerCategory(categoryKey);
  if (computer) return computerSearchSeeds(computer, subtypes || []);
  const override = (TREND_SEED_OVERRIDES as any)[trendSource] as string[] | undefined;
  if (override && (categoryKey === 'all' || !categoryKey)) return override.map((q) => ({ q }));
  const def = CATEGORY_DEFINITIONS[categoryKey] || CATEGORY_DEFINITIONS.all;
  return (def.seeds && def.seeds.length ? def.seeds : def.defaultKeywords).map((q) => ({ q }));
}

/** 0-99 demand score from Amazon's real ranks (lower rank = more units sold). */
function computeDemandScore(websiteRank?: number, categoryRank?: number, discountPercent?: number, hasDeal?: boolean): number {
  let score: number;
  if (websiteRank && websiteRank > 0) score = 96 - 11 * Math.log10(websiteRank);       // #1→96, #100→74, #10k→52, #1M→30
  else if (categoryRank && categoryRank > 0) score = 80 - 12 * Math.log10(categoryRank); // ranked in its category only
  else score = 30;                                                                        // no sales signal at all
  // Category leadership matters most when the overall rank is not already elite.
  const catWeight = websiteRank && websiteRank <= 200 ? 0.3 : 1;
  if (categoryRank && categoryRank <= 10) score += 8 * catWeight;
  else if (categoryRank && categoryRank <= 50) score += 5 * catWeight;
  else if (categoryRank && categoryRank <= 200) score += 2 * catWeight;
  if (discountPercent && discountPercent >= 20) score += 5;
  else if (discountPercent && discountPercent >= 10) score += 3;
  if (hasDeal) score += 3;
  return Math.max(1, Math.min(99, Math.round(score)));
}

function honestHook(short: string, p: AmazonDiscoveredProduct): string {
  if (p.salesRank && p.salesRank.rank <= 20) return `#${p.salesRank.rank} in ${p.salesRank.category} on Amazon right now`;
  if (p.websiteSalesRank && p.websiteSalesRank <= 500) return `One of Amazon's top ${p.websiteSalesRank <= 100 ? 100 : 500} best sellers across all departments`;
  if (p.discountPercent && p.discountPercent >= 10 && p.originalPrice) return `${p.discountPercent}% off today: ${p.price} (was ${p.originalPrice})`;
  if (p.dealBadge) return `${p.dealBadge} on the ${short}`;
  if (p.salesRank) return `#${p.salesRank.rank.toLocaleString()} in ${p.salesRank.category}`;
  return `${short}: check today's price and demand before filming`;
}

/**
 * Normalizes an Amazon Creators API item into a clean AmazonDiscoveredProduct.
 * Unknown values stay unknown (no default price, rating or review count).
 */
function normalizeAmazonItem(
  item: any,
  categoryKey: string,
  associateTag: string,
  trendSource?: string
): AmazonDiscoveredProduct {
  const asin: string = item.asin || '';
  const fullTitle: string = item.itemInfo?.title?.displayValue || 'Amazon product';
  const shortTitle = cleanShortName(fullTitle);
  const brand: string | undefined = item.itemInfo?.byLineInfo?.brand?.displayValue || item.itemInfo?.byLineInfo?.manufacturer?.displayValue;

  let displayPrice = 'See price on Amazon';
  let numericPrice = 0;
  let originalPrice: string | undefined;
  let discountPercent: number | undefined;
  const listing = item.offersV2?.listings?.[0];
  if (listing?.price?.money && Number(listing.price.money.amount) > 0) {
    numericPrice = Number(listing.price.money.amount);
    displayPrice = listing.price.money.displayAmount || `$${numericPrice.toFixed(2)}`;
  }
  if (listing?.price?.savings?.percentage) discountPercent = Number(listing.price.savings.percentage);
  if (listing?.price?.savingBasis?.money?.displayAmount) originalPrice = listing.price.savingBasis.money.displayAmount;
  const dealBadge: string | undefined = listing?.dealDetails?.badge || undefined;

  let salesRankInfo: { category: string; rank: number } | undefined;
  if (Array.isArray(item.browseNodeInfo?.browseNodes)) {
    const ranked = item.browseNodeInfo.browseNodes
      .filter((n: any) => typeof n.salesRank === 'number' && n.salesRank > 0 && n.displayName && !/^[0-9a-f-]{20,}|_/i.test(n.displayName))
      .sort((a: any, b: any) => a.salesRank - b.salesRank)[0];
    if (ranked) salesRankInfo = { category: ranked.displayName || ranked.contextFreeName, rank: ranked.salesRank };
  }
  const websiteSalesRank: number | undefined = Number(item.browseNodeInfo?.websiteSalesRank?.salesRank) || undefined;

  let primaryImage = item.images?.primary?.highRes?.url || item.images?.primary?.large?.url || '';
  if (primaryImage) primaryImage = cleanAmazonImageUrl(primaryImage);
  const variantImages: string[] = [];
  if (Array.isArray(item.images?.variants)) {
    for (const v of item.images.variants) {
      const vUrl = v?.highRes?.url || v?.large?.url;
      if (vUrl) variantImages.push(cleanAmazonImageUrl(vUrl));
      if (variantImages.length >= 6) break;
    }
  }

  const features: string[] = Array.isArray(item.itemInfo?.features?.displayValues) ? item.itemInfo.features.displayValues.slice(0, 5) : [];

  const rawRating = item.customerReviews?.starRating?.value;
  const rating = typeof rawRating === 'number' ? rawRating : 0;           // 0 = not provided by Amazon
  const reviewsCount: number | undefined = typeof item.customerReviews?.count === 'number' ? item.customerReviews.count : undefined;

  const canonicalUrl = `https://www.amazon.com/dp/${asin}`;
  const affiliateUrl = item.detailPageURL || `https://www.amazon.com/dp/${asin}?tag=${encodeURIComponent(associateTag)}&linkCode=osi&th=1&psc=1`;
  const smartDeepLink = `/open?asin=${asin}&tag=${encodeURIComponent(associateTag)}`;

  const catDef = CATEGORY_DEFINITIONS[categoryKey] || CATEGORY_DEFINITIONS.all;
  const viralScore = computeDemandScore(websiteSalesRank, salesRankInfo?.rank, discountPercent, Boolean(dealBadge));
  const estimatedCommission = numericPrice > 0 ? `$${(numericPrice * catDef.estimatedCommissionRate).toFixed(2)} / sale` : 'Depends on price';

  let badge: string | undefined;
  if (websiteSalesRank && websiteSalesRank <= 100) badge = `🏆 Top 100 on Amazon`;
  else if (salesRankInfo && salesRankInfo.rank <= 10) badge = `🏆 #${salesRankInfo.rank} in ${salesRankInfo.category}`;
  else if (dealBadge) badge = `⚡ ${dealBadge}`;
  else if (discountPercent && discountPercent >= 15) badge = `⚡ ${discountPercent}% off`;
  else if (websiteSalesRank && websiteSalesRank <= 1000) badge = '🔥 Top 1,000 seller';

  const product: AmazonDiscoveredProduct = {
    asin,
    title: fullTitle,
    shortTitle,
    brand,
    canonicalUrl,
    affiliateUrl,
    smartDeepLink,
    primaryImage,
    variantImages,
    price: displayPrice,
    numericPrice,
    originalPrice,
    discountPercent,
    rating,
    reviewsCount,
    features,
    category: catDef.label,
    salesRank: salesRankInfo,
    websiteSalesRank,
    dealBadge,
    viralScore,
    estimatedCommission,
    viralHook: '',
    badge,
    trendSource,
  };
  product.viralHook = honestHook(shortTitle, product);
  const oppInput: OpportunityInput = {
    websiteSalesRank,
    categoryRank: salesRankInfo?.rank,
    categoryName: salesRankInfo?.category,
    price: numericPrice,
    commissionRate: catDef.estimatedCommissionRate,
    discountPercent,
    dealBadge,
    brand,
    title: fullTitle,
    featureCount: features.length,
    imageCount: (primaryImage ? 1 : 0) + variantImages.length,
    sweetSpot: catDef.sweetSpot,
  };
  opportunityInputs.set(product, oppInput);
  product.opportunity = computeVideoOpportunity(oppInput);
  if (product.opportunity.estCommission > 0) product.estimatedCommission = `$${product.opportunity.estCommission.toFixed(2)} / sale`;
  return product;
}

/** Opportunity inputs per product, so the score can be recomputed once YouTube demand arrives. */
const opportunityInputs = new WeakMap<AmazonDiscoveredProduct, OpportunityInput>();

function applyYouTubeDemand(p: AmazonDiscoveredProduct, d: YouTubeDemand) {
  // Handpicked items are proven Amazon best sellers, so "no suggestions for this name" counts as
  // few searches (they rank lower), not as a reason to bury them as "skip".
  if (p.family && d.score === 0) d = { ...d, score: 15, skip: undefined, label: `Few YouTube searches found${d.queryName ? ` for "${d.queryName}"` : ' for this name'}: sells on Amazon, so title the video by its product type` };
  p.youtubeDemand = d;
  const input = opportunityInputs.get(p);
  if (!input) return;
  p.opportunity = computeVideoOpportunity({ ...input, youtubeDemand: d.score, youtubeDemandLabel: d.label });
  if (d.competition && p.opportunity) p.opportunity.reasons = [...p.opportunity.reasons, describeCompetition(d.competition)].slice(0, 5);
}

/**
 * YouTube demand for every shown product (cached 7 days, ≤2 req/s), within a time budget so a cold
 * search still returns quickly; unchecked products keep scoring in the background and the next
 * search reads them from cache. Then the optional, quota-costing competition check for the top N.
 */
async function addYouTubeDemand(products: AmazonDiscoveredProduct[]): Promise<void> {
  if (!products.length) return;
  const budgetMs = Number(process.env.YT_DEMAND_BUDGET_MS) > 0 ? Number(process.env.YT_DEMAND_BUDGET_MS) : 20000;
  // Check the most promising first so the budget is spent where it matters.
  const ordered = [...products].sort((a, b) => (b.opportunity?.score || 0) - (a.opportunity?.score || 0));
  const r = await scoreDemandBatch(ordered, p => ({ title: p.title, brand: p.brand, price: p.numericPrice }), applyYouTubeDemand, { budgetMs });
  console.log(`[ytDemand] scored ${r.scored}/${products.length}${r.pending ? `, ${r.pending} still checking in background` : ''}${r.failed ? `, ${r.failed} failed (unknown)` : ''}`);

  if (competitionCheckEnabled()) {
    const top = products
      .filter(p => p.youtubeDemand && p.youtubeDemand.score > 0 && !p.youtubeDemand.competition)
      .sort((a, b) => (b.opportunity?.score || 0) - (a.opportunity?.score || 0))
      .slice(0, competitionTopN());
    for (const p of top) {
      const c = await checkYouTubeCompetition(p.youtubeDemand!.queryName);
      if (c) applyYouTubeDemand(p, { ...p.youtubeDemand!, competition: c });
    }
  }
}

export async function searchAmazonProducts(filters: AmazonDiscoveryFilters = {}): Promise<{
  products: AmazonDiscoveredProduct[];
  totalResults: number;
  category: string;
  associateTag: string;
  dayKey: string;
  cooldownFilteredCount: number;
  hasMore: boolean;
  searchedTerms: string[];
  categoryKey: string;
  specFilteredCount: number;
  specUnknownCount: number;
  notLaptopCount: number;
}> {
  const creds = getAmazonCredentials();
  const token = await getAmazonAccessToken();

  let categoryKey = filters.category && CATEGORY_DEFINITIONS[filters.category] ? filters.category : 'all';
  let query = (filters.query || '').trim();
  // A plain "laptop(s)" / "gaming laptop" / "notebook" search runs the full laptop sweep
  // (60+ searches, pinned to the Laptops node) instead of 2 pages of one keyword.
  if (/^(?:best\s+)?(?:laptops?|notebooks?|notebook computers?|laptop computers?)$/i.test(query)) {
    categoryKey = 'laptops';
    query = '';
  } else if (/^gaming\s+laptops?$/i.test(query)) {
    categoryKey = 'laptops';
    query = '';
    filters = { ...filters, laptop: { ...(filters.laptop || {}), types: Array.from(new Set([...(filters.laptop?.types || []), 'gaming' as const])) } };
  }
  const catDef = CATEGORY_DEFINITIONS[categoryKey];
  const isLaptops = categoryKey === 'laptops';
  const laptopFilters = isLaptops ? filters.laptop : undefined;
  const computerCat = getComputerCategory(categoryKey);
  const subtypes = computerCat ? (filters.subtypes || []).filter((k) => computerCat.subtypes.some((s) => s.key === k)) : [];
  const seedsPerPage = catDef.seedsPerPage || SEEDS_PER_PAGE;
  const trendSource = filters.trendSource || 'all';
  const todayKey = getTodayKey();
  const page = Math.max(1, Math.floor(filters.page || 1));

  // Trend presets translate into real API filters, not keyword decoration.
  let minPrice = filters.minPrice;
  let maxPrice = filters.maxPrice;
  let minSavingPercent: number | undefined;
  // Do NOT send sortBy "Featured": verified 2026-11-20 that it makes Amazon return the same
  // popular listings for every keyword (a "4k monitor" search came back as 1080p best sellers),
  // which collapsed each category to a few dozen products. Keyword relevance + our own
  // demand/opportunity ranking gives far wider coverage.
  let apiSort: string | undefined;
  if (trendSource === 'budget_impulse' && !(maxPrice && maxPrice > 0)) maxPrice = 30;
  if (trendSource === 'high_ticket' && !(minPrice && minPrice > 0)) minPrice = 150;
  if (trendSource === 'deals_discounts' || filters.dealsOnly) minSavingPercent = 10;
  if (trendSource === 'underrated_gems' || filters.sortBy === 'NewestArrivals') apiSort = 'NewestArrivals';
  if (filters.sortBy === 'AvgCustomerReviews') apiSort = 'AvgCustomerReviews';

  // Which searches this page runs
  const isHandpicked = categoryKey === 'handpicked_electronics' && !query;
  const jobs: Array<{ kw: string; itemPage: number; node?: string; index?: string; sort?: string; minPrice?: number; family?: string; list?: string }> = [];
  let handpickedHasMore = false;
  if (query) {
    for (const p of [page * 2 - 1, page * 2]) if (p <= MAX_AMAZON_PAGE) jobs.push({ kw: query, itemPage: p });
  } else if (isHandpicked) {
    // Amazon's best-seller lists (laptops, TVs, headphones, watches...) + every family's searches.
    const plan = handpickedPageJobs(page, subtypes);
    for (const j of plan.jobs) jobs.push({ kw: j.q, itemPage: j.itemPage, node: j.node, index: j.index, sort: j.sort, minPrice: j.minPrice, family: j.family || undefined, list: j.list });
    handpickedHasMore = plan.hasMore;
  } else {
    const seeds = seedsFor(categoryKey, trendSource, laptopFilters, subtypes);
    const start = (page - 1) * seedsPerPage;
    for (let i = 0; i < seedsPerPage; i++) {
      const idx = start + i;
      const itemPage = Math.floor(idx / seeds.length) + 1;
      if (itemPage > MAX_AMAZON_PAGE) break;
      const seed = seeds[idx % seeds.length];
      jobs.push({ kw: seed.q, itemPage, node: seed.node, index: seed.index, sort: seed.sort, minPrice: seed.minPrice, family: seed.family });
    }
  }
  const hasMore = query ? page * 2 < MAX_AMAZON_PAGE : isHandpicked ? handpickedHasMore : jobs.length === seedsPerPage;

  const cacheKey = JSON.stringify([todayKey, 'v2', categoryKey, trendSource, query, minPrice, maxPrice, filters.minRating, filters.sortBy, minSavingPercent, page, laptopFilters || null, filters.maxSalesRank || 0, subtypes]);
  if (!filters.forceFresh) {
    const cached = searchCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) return cached.data as any;
  }

  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-marketplace': 'www.amazon.com' };
  const buildPayload = ({ kw, itemPage, node, index, sort, minPrice: seedMin }: (typeof jobs)[number]) => {
    const browseNodeId = node ?? catDef.browseNodeId;
    const sortBy = apiSort || sort;
    const floor = Math.max(minPrice || 0, seedMin || 0);
    const payload: any = {
      keywords: kw,
      partnerTag: creds.associateTag,
      partnerType: 'Associates',
      searchIndex: index || catDef.searchIndex || 'All',
      ...(browseNodeId ? { browseNodeId } : {}),
      itemCount: 10,
      itemPage,
      ...(sortBy ? { sortBy } : {}),
      resources: [
        'itemInfo.title',
        'itemInfo.features',
        'itemInfo.byLineInfo',
        'images.primary.large',
        'images.primary.highRes',
        'images.variants.large',
        'offersV2.listings.price',
        'offersV2.listings.dealDetails',
        'browseNodeInfo.browseNodes.salesRank',
        'browseNodeInfo.websiteSalesRank',
        'customerReviews.starRating',
        'customerReviews.count',
      ],
    };
    if (floor > 0 && !(maxPrice && maxPrice <= floor)) payload.minPrice = Math.round(floor * 100);
    if (typeof maxPrice === 'number' && maxPrice > 0) payload.maxPrice = Math.round(maxPrice * 100);
    if (typeof filters.minRating === 'number' && filters.minRating > 0) payload.minReviewsRating = Math.floor(filters.minRating);
    if (minSavingPercent) payload.minSavingPercent = minSavingPercent;
    return payload;
  };

  const rawItems: Array<{ item: any; kw: string; family?: string; list?: string }> = [];
  let totalResultCount = 0;
  const errors: string[] = [];
  for (const job of jobs) {
    try {
      const res = await executeThrottledAmazonRequest(() =>
        axios.post('https://creatorsapi.amazon/catalog/v1/searchItems', buildPayload(job), { headers, timeout: 15000 })
      );
      const items = res.data?.searchResult?.items || [];
      totalResultCount += Number(res.data?.searchResult?.totalResultCount) || 0;
      for (const item of items) rawItems.push({ item, kw: job.kw, family: job.family, list: job.list });
    } catch (e: any) {
      const msg = e.response?.data?.message || e.response?.data?.errors?.[0]?.message || e.message;
      errors.push(`${job.kw}: ${msg}`);
      console.warn(`[Amazon Discovery] search "${job.kw}" p${job.itemPage} failed:`, msg);
    }
  }
  if (rawItems.length === 0 && errors.length === jobs.length && jobs.length > 0) {
    throw new Error(`Amazon search failed: ${errors[0]}`);
  }

  // Deduplicate, normalize, and drop accessory noise (a "laptop" search returning laptop sleeves).
  const seen = new Set<string>();
  let notLaptopCount = 0;
  let products: AmazonDiscoveredProduct[] = [];
  // Families that came in through one of Amazon's best-seller lists on this page.
  const listedFamilies = new Set<string>();
  for (const { item, kw, family, list } of rawItems) {
    if (!item.asin || seen.has(item.asin)) continue;
    seen.add(item.asin);
    const p = normalizeAmazonItem(item, categoryKey, creds.associateTag, trendSource);
    if (isLaptops || /\b(laptop|notebook|chromebook|macbook)\b/i.test(p.title)) {
      p.laptopSpecs = parseLaptopSpecs(p.title, p.features, p.brand);
    }
    if (isLaptops) {
      // Laptop classifier instead of the generic accessory regex (which dropped real laptops whose
      // titles say "Dual Band WiFi" or "Backlit Keyboard").
      if (!p.laptopSpecs?.isLaptop) { notLaptopCount++; continue; }
    } else if (!computerCat && !query && !ACCESSORY_NOISE.test(kw) && ACCESSORY_NOISE.test(p.title.split(/[,(|]/)[0])) continue;
    if (isHandpicked) {
      // File it under the family it really is; drop accessories, off-type items and slow sellers.
      const fam = handpickedFamilyOf(p.title, family);
      if (!fam || (subtypes.length && !subtypes.includes(fam.group))) continue;
      if (p.numericPrice > 0 && p.numericPrice < fam.minPrice && !(maxPrice && maxPrice > 0)) continue;
      if (!isProvenSeller(p.websiteSalesRank, p.salesRank?.rank)) continue;
      p.family = fam.key;
      p.familyLabel = fam.label;
      if (list) listedFamilies.add(fam.key);
      p.category = fam.label;
      const input = opportunityInputs.get(p);
      if (input) {
        // Payout and price range of THIS family (a TV pays 2%, a camera 4%), not one flat rate.
        input.commissionRate = fam.rate;
        input.sweetSpot = [fam.minPrice, fam.maxSweet];
        p.opportunity = computeVideoOpportunity(input);
        if (p.opportunity.estCommission > 0) p.estimatedCommission = `$${p.opportunity.estCommission.toFixed(2)} / sale`;
      }
    }
    // (Computers-department searches are pinned to Amazon's own category node, so no keyword guessing.)
    products.push(p);
  }

  products = products.filter(p => !isJunkOrSpamProduct(p.title, p.brand));

  // Laptop spec filters: every active filter must match; a spec the listing does not state fails.
  let specFilteredCount = 0;
  let specUnknownCount = 0;
  if (isLaptops && hasLaptopFilters(laptopFilters)) {
    products = products.filter(p => {
      const r = matchesLaptopFilters(p.laptopSpecs!, laptopFilters);
      if (!r.ok) { specFilteredCount++; if (r.unknown) specUnknownCount++; }
      return r.ok;
    });
  }
  if (computerCat && subtypes.length && !isHandpicked) {
    products = products.filter(p => {
      const ok = matchesSubtypes(computerCat, subtypes, `${p.title} ${p.features.join(' ')}`);
      if (!ok) specFilteredCount++;
      return ok;
    });
  }
  if (typeof filters.maxSalesRank === 'number' && filters.maxSalesRank > 0) {
    products = products.filter(p => typeof p.websiteSalesRank === 'number' && p.websiteSalesRank <= filters.maxSalesRank!);
  }

  // Same product sold under several listings (colours/bundles): keep the best-ranked one.
  {
    const byKey = new Map<string, AmazonDiscoveredProduct>();
    // Laptops: different CPU/RAM/storage configs are different products, and generic titles
    // ("HP 15.6 inch Laptop") would otherwise collapse unrelated machines into one.
    const keyOf = (p: AmazonDiscoveredProduct) => {
      const nameKey = (computerCat ? p.title.split(/[|]/)[0] : p.shortTitle).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, computerCat ? 60 : 32);
      const base = `${(p.brand || '').toLowerCase()}|${nameKey}`;
      // Handpicked: sizes/colours of one product share Amazon's overall rank, so show it once.
      if (isHandpicked && p.websiteSalesRank) return handpickedProductKey(p);
      const ls = p.laptopSpecs;
      return ls ? `${base}|${(ls.cpuLabel || '').toLowerCase()}|${ls.ramGB || ''}|${ls.storageGB || ''}|${ls.gpuLabel || ''}|${ls.screenInches || ''}` : base;
    };
    for (const p of products) {
      const k = keyOf(p);
      const prev = byKey.get(k);
      if (!prev || p.viralScore > prev.viralScore) byKey.set(k, p);
    }
    const keep = new Set(byKey.values());
    products = products.filter(p => keep.has(p));
  }

  const before = products.length;
  const cooldown = buildCooldownSet();
  products = products.filter(p => !cooldown.has(p.asin.toUpperCase()));
  const cooldownFilteredCount = before - products.length;

  // Amazon already filtered price/rating/savings; re-check price so unknown prices never pass a price filter.
  if (typeof minPrice === 'number' && minPrice > 0) products = products.filter(p => p.numericPrice >= minPrice!);
  if (typeof maxPrice === 'number' && maxPrice > 0) products = products.filter(p => p.numericPrice > 0 && p.numericPrice <= maxPrice!);
  if (minSavingPercent) products = products.filter(p => (p.discountPercent || 0) >= minSavingPercent! || Boolean(p.dealBadge));

  // Brand cap keeps one seller from flooding a page; skipped when the user picked brands.
  // Handpicked caps brands inside each family instead, so Apple can show a MacBook AND AirPods.
  if (isHandpicked) products = capPerBrandFamily([...products].sort((a, b) => (b.opportunity?.score || 0) - (a.opportunity?.score || 0)), 3);
  else if (!query && !(laptopFilters?.brands && laptopFilters.brands.length)) products = enforceBrandDiversity(products, catDef.maxPerBrand || 3);

  // Handpicked: an equal share for every product family, best sellers first.
  if (isHandpicked) {
    const byScore = [...products].sort((a, b) => (b.opportunity?.score || 0) - (a.opportunity?.score || 0));
    // Families searched or listed on this page get their share (laptops 8, TVs/phones/earbuds... 5,
    // the rest 4); strays from other searches only 1, so they cannot pile up page after page.
    const searched = new Set<string>([...jobs.map(j => j.family || ''), ...listedFamilies]);
    const used = new Map<string, number>();
    products = byScore.filter(p => {
      const f = p.family || '';
      const c = used.get(f) || 0;
      if (c >= handpickedPlaces(f, searched.has(f), subtypes.length > 0)) return false;
      used.set(f, c + 1);
      return true;
    });
  }

  // YouTube search demand: the modal (sortBy set) gets it; internal callers (Pinterest) skip it.
  const wantDemand = filters.youtubeDemand ?? (Boolean(filters.sortBy) && categoryKey !== 'women_fashion');
  if (wantDemand) {
    try { await addYouTubeDemand(products); } catch (e: any) { console.warn('[ytDemand] skipped:', e.message); }
  }

  const rankOf = (p: AmazonDiscoveredProduct) => p.websiteSalesRank || (p.salesRank ? p.salesRank.rank * 50 : 1e9);
  // Products nobody searches on YouTube always sink below ones that can get views.
  const skipLast = (a: AmazonDiscoveredProduct, b: AmazonDiscoveredProduct) => Number(Boolean(a.opportunity?.skip)) - Number(Boolean(b.opportunity?.skip));
  switch (filters.sortBy) {
    case 'Featured': products.sort((a, b) => rankOf(a) - rankOf(b)); break; // best sellers first
    case 'Opportunity': products.sort((a, b) => skipLast(a, b) || (b.opportunity?.score || 0) - (a.opportunity?.score || 0) || (b.youtubeDemand?.score || 0) - (a.youtubeDemand?.score || 0) || rankOf(a) - rankOf(b)); break;
    case 'Price:LowToHigh': products.sort((a, b) => (a.numericPrice || 1e9) - (b.numericPrice || 1e9)); break;
    case 'Price:HighToLow': products.sort((a, b) => b.numericPrice - a.numericPrice); break;
    case 'Commission': products.sort((a, b) => ((b.opportunity?.estCommission || 0) * b.viralScore) - ((a.opportunity?.estCommission || 0) * a.viralScore)); break;
    case 'AvgCustomerReviews':
    case 'NewestArrivals':
    case 'Relevance': break; // keep Amazon's order
    default:
      if (trendSource === 'amazon_movers') products.sort((a, b) => rankOf(a) - rankOf(b));
      else if (trendSource === 'deals_discounts') products.sort((a, b) => ((b.discountPercent || 0) + b.viralScore) - ((a.discountPercent || 0) + a.viralScore));
      else if (trendSource === 'high_ticket') products.sort((a, b) => (b.numericPrice * b.viralScore) - (a.numericPrice * a.viralScore));
      else products.sort((a, b) => b.viralScore - a.viralScore);
  }

  // Default view: mix the families so the top of the page is never one product type.
  if (isHandpicked && (filters.sortBy === 'Opportunity' || !filters.sortBy)) {
    products = spreadFamilies(products, p => p.family, p => (p.opportunity?.score || 0) - (p.opportunity?.skip ? 100 : 0), (f) => 24 / handpickedPlaces(f, true, false));
  }

  recordDiscoveryItems(products.map(p => ({ asin: p.asin, title: p.title })), 'shown');

  const result = {
    products,
    totalResults: totalResultCount || products.length,
    category: catDef.label,
    associateTag: creds.associateTag,
    dayKey: todayKey,
    cooldownFilteredCount,
    hasMore,
    searchedTerms: jobs.map(j => j.kw),
    categoryKey,
    specFilteredCount,
    specUnknownCount,
    notLaptopCount,
  };
  searchCache.set(cacheKey, { data: result as any, cachedAt: Date.now() });
  return result;
}

/** ASINs used in a video or uploaded in the last 20 days (read once per search, not per product). */
function buildCooldownSet(): Set<string> {
  const set = new Set<string>();
  const now = Date.now();
  try {
    const store = loadDiscoveryHistory();
    for (const e of Object.values(store.products)) {
      if (e.lastUsedAt && now - e.lastUsedAt < FIFTEEN_DAYS_MS) set.add(e.asin.toUpperCase());
    }
  } catch (_) {}
  try {
    if (fs.existsSync(UPLOADED_HISTORY_FILE)) {
      const uploads = JSON.parse(fs.readFileSync(UPLOADED_HISTORY_FILE, 'utf8'));
      if (Array.isArray(uploads)) for (const u of uploads) {
        const t = Date.parse(u?.uploadedAt || '');
        if (isNaN(t) || now - t >= FIFTEEN_DAYS_MS) continue;
        const a = extractAsin(u.amazonUrl || '') || extractAsin(u.cleanAmazonUrl || '');
        if (a) set.add(a);
      }
    }
  } catch (_) {}
  return set;
}

/**
 * Direct ASIN lookup via Amazon Creators API getItems
 */
export async function getAmazonItemByAsin(asin: string): Promise<AmazonDiscoveredProduct | null> {
  const cleanAsin = (asin || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{10}$/.test(cleanAsin)) return null;

  const creds = getAmazonCredentials();
  const token = await getAmazonAccessToken();

  try {
    const response = await executeThrottledAmazonRequest(() =>
      axios.post(
        'https://creatorsapi.amazon/catalog/v1/getItems',
        {
          itemIds: [cleanAsin],
          partnerTag: creds.associateTag,
          partnerType: 'Associates',
          resources: [
            'itemInfo.title',
            'itemInfo.features',
            'itemInfo.byLineInfo',
            'images.primary.large',
            'images.primary.highRes',
            'images.variants.large',
            'offersV2.listings.price',
            'offersV2.listings.dealDetails',
            'browseNodeInfo.browseNodes.salesRank',
            'browseNodeInfo.websiteSalesRank',
            'customerReviews.starRating',
            'customerReviews.count',
          ],
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'x-marketplace': 'www.amazon.com',
          },
          timeout: 10000,
        }
      )
    );

    const item = response.data?.itemsResult?.items?.[0];
    if (!item) return null;

    return normalizeAmazonItem(item, 'all', creds.associateTag);
  } catch (err: any) {
    console.warn(`getAmazonItemByAsin error for ${cleanAsin}:`, err.response?.data || err.message);
    return null;
  }
}
