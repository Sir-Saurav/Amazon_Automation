import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Search,
  Sparkles,
  Filter,
  DollarSign,
  Check,
  CheckCheck,
  Copy,
  ExternalLink,
  Layers,
  MonitorPlay,
  Flame,
  Tag,
  Star,
  ShieldCheck,
  AlertCircle,
  X,
  RefreshCw,
  SlidersHorizontal,
  ArrowUpDown,
  Key,
  ShoppingBag,
  CheckSquare,
  Square,
  Zap,
  TrendingUp,
  Video,
  Award,
  ChevronRight,
  ChevronDown,
  FolderPlus,
  Plus,
  Info,
  Radio,
  Percent
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { COMPUTER_CATEGORIES, COMPUTER_MENU, getComputerCategory } from '../utils/computerCategories';
import { capPerFamily, handpickedProductKey } from '../utils/handpickedElectronics';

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
  websiteSalesRank?: number;
  dealBadge?: string;
  viralScore: number;
  estimatedCommission: string;
  viralHook: string;
  badge?: string;
  trendSource?: string;
  family?: string;
  familyLabel?: string;
  opportunity?: {
    score: number;
    tier: 'film_first' | 'strong' | 'maybe' | 'skip';
    tierLabel: string;
    estCommission: number;
    reasons: string[];
    parts: Record<string, number | null>;
    skip?: string;
  };
  youtubeDemand?: {
    score: number;
    queryName: string;
    productMatches: number;
    reviewMatches: number;
    topicMatches: number;
    topicQuery?: string;
    label: string;
    skip?: string;
    competition?: { recentVideos: number; recentViews: number; topViews: number; checkedAt: number };
  };
  laptopSpecs?: {
    isLaptop: boolean;
    brand?: string;
    types: string[];
    screenInches?: number;
    cpuFamily?: string;
    cpuLabel?: string;
    ramGB?: number;
    storageGB?: number;
    gpuFamily?: string;
    gpuLabel?: string;
    os?: string;
  };
}

export interface BatchGroupSummary {
  id: string;
  name: string;
  channelName: string;
  targetChannelId?: string;
  itemCount: number;
  asins?: string[];
}

interface LaptopFilterState {
  brands: string[];
  types: string[];
  screen: string;
  cpu: string;
  minRamGB: string;
  minStorageGB: string;
  gpu: string;
  os: string;
}

const EMPTY_LAPTOP_FILTERS: LaptopFilterState = { brands: [], types: [], screen: '', cpu: '', minRamGB: '', minStorageGB: '', gpu: '', os: '' };

const LAPTOP_BRAND_OPTIONS = [
  { key: 'dell', label: 'Dell / Alienware' }, { key: 'hp', label: 'HP' }, { key: 'lenovo', label: 'Lenovo' },
  { key: 'asus', label: 'ASUS / ROG' }, { key: 'acer', label: 'Acer' }, { key: 'apple', label: 'Apple MacBook' },
  { key: 'msi', label: 'MSI' }, { key: 'microsoft', label: 'Surface' }, { key: 'samsung', label: 'Samsung' },
  { key: 'razer', label: 'Razer' }, { key: 'gigabyte', label: 'Gigabyte' }, { key: 'lg', label: 'LG gram' },
];
const LAPTOP_TYPE_OPTIONS = [
  { key: 'gaming', label: '🎮 Gaming' }, { key: '2in1', label: '🔄 2-in-1' }, { key: 'chromebook', label: '🌐 Chromebook' },
  { key: 'ultrabook', label: '🪶 Thin & light' }, { key: 'business', label: '💼 Business' }, { key: 'student', label: '🎓 Student' },
  { key: 'workstation', label: '🛠️ Workstation' }, { key: 'budget', label: '💲 Budget' },
];

function readLocal(key: string, fallback: string): string {
  try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
}
function writeLocal(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* storage blocked */ }
}

function laptopFiltersPayload(f: LaptopFilterState) {
  return {
    brands: f.brands,
    types: f.types,
    screen: f.screen || undefined,
    cpu: f.cpu || undefined,
    minRamGB: f.minRamGB ? Number(f.minRamGB) : undefined,
    minStorageGB: f.minStorageGB ? Number(f.minStorageGB) : undefined,
    gpu: f.gpu || undefined,
    os: f.os || undefined,
  };
}

function formatStorage(gb?: number): string | null {
  if (!gb) return null;
  return gb >= 1024 ? `${+(gb / 1024).toFixed(1)}TB` : `${gb}GB`;
}

interface AmazonProductDiscoveryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectForSingle: (product: AmazonDiscoveredProduct) => void;
  onAddToBatch: (product: AmazonDiscoveredProduct, targetGroupId?: string) => void;
  onAddMultipleToBatch: (products: AmazonDiscoveredProduct[], targetGroupId?: string) => void;
  availableGroups?: BatchGroupSummary[];
}

const TREND_SOURCES = [
  { id: 'all', label: '🔥 Top Demand', subtitle: 'Ranked by Amazon best-seller rank', icon: Flame },
  { id: 'amazon_movers', label: '🏆 Best Sellers', subtitle: "Lowest Amazon sales rank first (most units sold)", icon: TrendingUp },
  { id: 'deals_discounts', label: '⚡ Deals (10%+ off)', subtitle: 'Real Amazon discounts and limited-time deals', icon: Percent },
  { id: 'high_ticket', label: '💰 High Commission', subtitle: '$150+ products ranked by payout x demand', icon: DollarSign },
  { id: 'budget_impulse', label: '🎯 Under $30', subtitle: 'Impulse-buy price, best sellers first', icon: Award },
  { id: 'tiktok_viral', label: '📱 Viral-style Gadgets', subtitle: 'Gadget searches people film and share', icon: Video },
  { id: 'underrated_gems', label: '✨ New Arrivals', subtitle: "Amazon's newest listings in the category", icon: Sparkles },
  { id: 'creator_gear', label: '🎙️ Creator Gear', subtitle: 'Mics, lights, cameras, tripods', icon: Award },
];

const QUICK_SEARCH_CHIPS = [
  { label: '💻 Laptops', query: 'laptop', category: 'laptops' },
  { label: '🎮 Gaming Laptops', query: '', category: 'laptops', laptopType: 'gaming' },
  { label: '🍎 MacBooks', query: '', category: 'laptops', laptopBrand: 'apple' },
  { label: '🌐 Chromebooks', query: '', category: 'laptops', laptopType: 'chromebook' },
  { label: '🎧 Earbuds', query: 'wireless earbuds' },
  { label: '⌚ Smart Watches', query: 'smart watch' },
  { label: '🔋 Power Banks', query: 'power bank' },
  { label: '🖥️ Monitors', query: 'monitor' },
  { label: '📷 Security Cameras', query: 'security camera' },
  { label: '🤖 Robot Vacuums', query: 'robot vacuum' },
  { label: '🔊 Bluetooth Speakers', query: 'bluetooth speaker' },
  { label: '⌨️ Keyboards', query: 'mechanical keyboard' },
  { label: '📲 Tablets', query: 'tablet' },
] as Array<{ label: string; query: string; category?: string; laptopType?: string; laptopBrand?: string }>;

export default function AmazonProductDiscoveryModal({
  isOpen,
  onClose,
  onSelectForSingle,
  onAddToBatch,
  onAddMultipleToBatch,
  availableGroups = [],
}: AmazonProductDiscoveryModalProps) {
  // Source tabs & filter states
  const [activeTrendSource, setActiveTrendSource] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  // The query actually searched (typing alone doesn't search; Enter, the button or a chip does).
  const [committedQuery, setCommittedQuery] = useState('');
  const [searchNonce, setSearchNonce] = useState(0);
  const requestSeqRef = React.useRef(0);
  const runSearch = (q?: string) => {
    if (typeof q === 'string') setSearchQuery(q);
    setCommittedQuery(typeof q === 'string' ? q : searchQuery);
    setSearchNonce(n => n + 1);
  };
  // Remember the last category (laptops users land straight back on laptops).
  const [selectedCategory, setSelectedCategoryState] = useState(() => readLocal('discovery_category', 'all'));
  const setSelectedCategory = (c: string) => {
    setSelectedCategoryState(c);
    writeLocal('discovery_category', c);
    setSubtypes([]);
  };
  // Computers-department type chips (e.g. Monitors: Gaming / 4K / Ultrawide) for the current category.
  const [subtypes, setSubtypes] = useState<string[]>([]);
  const subtypeKey = subtypes.join(',');
  const toggleSubtype = (k: string) => setSubtypes(prev => prev.includes(k) ? prev.filter(x => x !== k) : [...prev, k]);
  const [deepScanning, setDeepScanning] = useState(false);
  const [laptopFilters, setLaptopFilters] = useState<LaptopFilterState>(EMPTY_LAPTOP_FILTERS);
  const [maxSalesRank, setMaxSalesRank] = useState<string>('');
  const [specFilteredCount, setSpecFilteredCount] = useState(0);
  const [specUnknownCount, setSpecUnknownCount] = useState(0);
  const [autoPaging, setAutoPaging] = useState(false);
  const [laptopPanelOpen, setLaptopPanelOpen] = useState(true);
  const isLaptopMode = selectedCategory === 'laptops';
  const computerCategory = getComputerCategory(selectedCategory);
  const isComputersDept = isLaptopMode || Boolean(computerCategory);
  const laptopFilterKey = JSON.stringify(laptopFilters);
  const toggleLaptopList = (field: 'brands' | 'types', key: string) => {
    setLaptopFilters(prev => {
      const list = prev[field].includes(key) ? prev[field].filter(k => k !== key) : [...prev[field], key];
      return { ...prev, [field]: list };
    });
  };
  const activeLaptopFilterCount = isLaptopMode
    ? laptopFilters.brands.length + laptopFilters.types.length + [laptopFilters.screen, laptopFilters.cpu, laptopFilters.minRamGB, laptopFilters.minStorageGB, laptopFilters.gpu, laptopFilters.os].filter(Boolean).length
    : 0;
  const [priceRange, setPriceRange] = useState<string>('all');
  const [customMinPrice, setCustomMinPrice] = useState<string>('');
  const [customMaxPrice, setCustomMaxPrice] = useState<string>('');
  const [minRating, setMinRating] = useState<string>('any');
  const [sortBy, setSortBy] = useState<string>('Opportunity');
  const [dealsOnly, setDealsOnly] = useState(false);

  // Pagination & Loading state
  const [currentPage, setCurrentPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const currentPageRef = React.useRef(1);
  const hasMoreRef = React.useRef(true);
  useEffect(() => { currentPageRef.current = currentPage; hasMoreRef.current = hasMore; }, [currentPage, hasMore]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Data & Selection state
  const [products, setProducts] = useState<AmazonDiscoveredProduct[]>([]);
  const [selectedAsins, setSelectedAsins] = useState<Set<string>>(new Set());
  const [copiedLinkAsin, setCopiedLinkAsin] = useState<string | null>(null);
  const [queuedAsins, setQueuedAsins] = useState<Set<string>>(new Set());
  const [cooldownFilteredCount, setCooldownFilteredCount] = useState<number>(0);
  const [cooldownStats, setCooldownStats] = useState<{
    totalInCooldown: number;
    lastDailyRefresh: string;
    cooldownPeriodDays: number;
  } | null>(null);

  // Group Target Dropdown & Toast State
  const [openGroupDropdownAsin, setOpenGroupDropdownAsin] = useState<string | null>(null);
  const [openBulkGroupDropdown, setOpenBulkGroupDropdown] = useState(false);
  const [queuedGroupsMap, setQueuedGroupsMap] = useState<Record<string, Set<string>>>({});
  const [modalToast, setModalToast] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(null);
  // ASINs sent to the batch and waiting for BatchMode to confirm (requestId → ASINs).
  const pendingAddsRef = React.useRef<Map<string, { asins: string[]; titles: Record<string, string>; timer: any }>>(new Map());
  const [pendingAsins, setPendingAsins] = useState<Set<string>>(new Set());
  // Everything already queued in any batch group (from BatchMode's live summaries).
  const inBatchAsins = useMemo(() => {
    const set = new Set<string>();
    for (const g of availableGroups || []) for (const a of g.asins || []) set.add(String(a).toUpperCase());
    return set;
  }, [availableGroups]);

  // Credentials & verification state
  const [statusInfo, setStatusInfo] = useState<{
    configured: boolean;
    connected: boolean;
    appName: string;
    storeId: string;
    associateTag: string;
    version: string;
    clientIdMasked: string;
    categories?: Record<string, { label: string; icon: string }>;
  } | null>(null);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [editCreds, setEditCreds] = useState({
    appName: 'Saurav-store',
    storeId: 'saurav80600-20.saurav-store',
    associateTag: 'saurav80600-20',
    clientId: '',
    clientSecret: '',
    version: '3.1',
  });
  const [verifyingCreds, setVerifyingCreds] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState<{ success: boolean; text: string } | null>(null);

  // Load status and cooldown stats on mount
  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/amazon/status');
      const data = await res.json();
      setStatusInfo(data);
    } catch (err) {
      console.warn('Failed to fetch Amazon status:', err);
    }
  }, []);

  const fetchCooldownStats = useCallback(async () => {
    try {
      const res = await fetch('/api/amazon/cooldown-stats');
      const data = await res.json();
      if (data.success) {
        setCooldownStats(data);
      }
    } catch (_) {}
  }, []);

  const handleForceDailyRefresh = async () => {
    try {
      setLoading(true);
      await fetch('/api/amazon/refresh-daily', { method: 'POST' });
      await executeDiscovery(true);
      await fetchCooldownStats();
      setModalToast({
        message: '⚡ 24-Hour Discovery Pool Refreshed with Fresh Products!',
        type: 'success'
      });
    } catch (err: any) {
      setError('Failed to refresh daily pool: ' + (err.message || 'error'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchStatus();
      fetchCooldownStats();
    }
  }, [isOpen, fetchStatus, fetchCooldownStats]);

  // Compute active min/max prices
  const computedPrices = useMemo(() => {
    let min: number | undefined;
    let max: number | undefined;

    if (activeTrendSource === 'budget_impulse') {
      max = 30;
    } else if (priceRange === 'under25') {
      max = 25;
    } else if (priceRange === '25to50') {
      min = 25;
      max = 50;
    } else if (priceRange === '50to100') {
      min = 50;
      max = 100;
    } else if (priceRange === '100to200') {
      min = 100;
      max = 200;
    } else if (priceRange === 'over200') {
      min = 200;
    } else if (priceRange === 'custom') {
      if (customMinPrice) min = parseFloat(customMinPrice);
      if (customMaxPrice) max = parseFloat(customMaxPrice);
    }

    return { min, max };
  }, [activeTrendSource, priceRange, customMinPrice, customMaxPrice]);

  // Execute primary discovery query (Page 1)
  const executeDiscovery = useCallback(async (isFresh = true) => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    if (isFresh) {
      setCurrentPage(1);
    }

    const { min: minPrice, max: maxPrice } = computedPrices;
    const parsedMinRating = minRating === '4.5' ? 4.5 : minRating === '4.0' ? 4.0 : undefined;
    const requestBodyBase = {
      query: committedQuery,
      category: selectedCategory,
      trendSource: activeTrendSource,
      minPrice,
      maxPrice,
      minRating: parsedMinRating,
      sortBy,
      dealsOnly: dealsOnly || activeTrendSource === 'deals_discounts',
      itemCount: 40,
      laptop: selectedCategory === 'laptops' ? laptopFiltersPayload(JSON.parse(laptopFilterKey)) : undefined,
      maxSalesRank: maxSalesRank ? Number(maxSalesRank) : undefined,
      subtypes: subtypeKey ? subtypeKey.split(',') : undefined,
    };
    setAutoPaging(false);

    try {
      const res = await fetch('/api/amazon/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: committedQuery,
          category: selectedCategory,
          trendSource: activeTrendSource,
          minPrice,
          maxPrice,
          minRating: parsedMinRating,
          sortBy,
          dealsOnly: dealsOnly || activeTrendSource === 'deals_discounts',
          itemCount: 40,
          page: 1,
          laptop: selectedCategory === 'laptops' ? laptopFiltersPayload(JSON.parse(laptopFilterKey)) : undefined,
          maxSalesRank: maxSalesRank ? Number(maxSalesRank) : undefined,
          subtypes: subtypeKey ? subtypeKey.split(',') : undefined,
        }),
      });

      const data = await res.json();
      if (seq !== requestSeqRef.current) return; // a newer search started; drop this result
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Discovery query failed');
      }

      const received = data.products || [];
      setProducts(received);
      setHasMore(typeof data.hasMore === 'boolean' ? data.hasMore : received.length >= 8);
      setSelectedAsins(new Set());
      if (typeof data.cooldownFilteredCount === 'number') {
        setCooldownFilteredCount(data.cooldownFilteredCount);
      }
      setSpecFilteredCount(Number(data.specFilteredCount) || 0);
      setSpecUnknownCount(Number(data.specUnknownCount) || 0);
      // Show page 1 now; extra pages append underneath while the user browses.
      setLoading(false);
      // Laptops: Amazon serves 10 items per search, so pull two more pages automatically to show
      // a wide spread of laptops (brands, types, chips) without making the user click Load More.
      if ((data.categoryKey === 'laptops' || getComputerCategory(data.categoryKey)) && data.hasMore) {
        setAutoPaging(true);
        let page = 1;
        let acc = received.length;
        while (page < 3 && seq === requestSeqRef.current) {
          page++;
          try {
            const more = await fetch('/api/amazon/discover', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...requestBodyBase, page }),
            }).then(r => r.json());
            if (seq !== requestSeqRef.current || !more.success) break;
            setProducts(prev => {
              const have = new Set(prev.flatMap(p => [p.asin, handpickedProductKey(p)]));
              return [...prev, ...(more.products || []).filter((p: AmazonDiscoveredProduct) => !have.has(p.asin) && !have.has(handpickedProductKey(p)))];
            });
            setCurrentPage(page);
            currentPageRef.current = page;
            setHasMore(Boolean(more.hasMore));
            hasMoreRef.current = Boolean(more.hasMore);
            setSpecFilteredCount(c => c + (Number(more.specFilteredCount) || 0));
            setSpecUnknownCount(c => c + (Number(more.specUnknownCount) || 0));
            acc += (more.products || []).length;
            if (!more.hasMore) break;
          } catch { break; }
        }
        if (seq === requestSeqRef.current) setAutoPaging(false);
        void acc;
      }
    } catch (err: any) {
      if (seq !== requestSeqRef.current) return;
      console.error('Amazon discovery error:', err);
      setError(err.message || 'Failed to fetch Amazon products');
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, [
    committedQuery,
    selectedCategory,
    activeTrendSource,
    computedPrices,
    minRating,
    sortBy,
    dealsOnly,
    laptopFilterKey,
    maxSalesRank,
    subtypeKey,
  ]);

  // Load More Products (Page 2, 3...)
  const loadMoreProducts = async () => {
    if (loadingMore || autoPaging || !hasMore) return;
    setLoadingMore(true);

    const nextPage = currentPageRef.current + 1;
    const { min: minPrice, max: maxPrice } = computedPrices;
    const parsedMinRating = minRating === '4.5' ? 4.5 : minRating === '4.0' ? 4.0 : undefined;

    try {
      const res = await fetch('/api/amazon/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: committedQuery,
          category: selectedCategory,
          trendSource: activeTrendSource,
          minPrice,
          maxPrice,
          minRating: parsedMinRating,
          sortBy,
          dealsOnly: dealsOnly || activeTrendSource === 'deals_discounts',
          itemCount: 40,
          page: nextPage,
          laptop: selectedCategory === 'laptops' ? laptopFiltersPayload(laptopFilters) : undefined,
          maxSalesRank: maxSalesRank ? Number(maxSalesRank) : undefined,
          subtypes: subtypes.length ? subtypes : undefined,
        }),
      });

      const data = await res.json();
      if (data.success && Array.isArray(data.products) && (data.products.length > 0 || data.hasMore)) {
        setProducts((prev) => {
          const existing = new Set(prev.flatMap((p) => [p.asin, handpickedProductKey(p)]));
          const newItems = data.products.filter((p: AmazonDiscoveredProduct) => !existing.has(p.asin) && !existing.has(handpickedProductKey(p)));
          return [...prev, ...newItems];
        });
        setCurrentPage(nextPage);
        currentPageRef.current = nextPage;
        setHasMore(typeof data.hasMore === 'boolean' ? data.hasMore : data.products.length >= 5);
        hasMoreRef.current = typeof data.hasMore === 'boolean' ? data.hasMore : data.products.length >= 5;
      } else {
        setHasMore(false);
      }
    } catch (err) {
      console.warn('Load more failed:', err);
      setHasMore(false);
    } finally {
      setLoadingMore(false);
    }
  };

  // Search whenever the modal is open and a filter changes. executeDiscovery is rebuilt from the
  // current filter state, so this always searches with what is on screen (the old setTimeout
  // calls captured the previous render's filters and searched the wrong category/price).
  useEffect(() => {
    if (!isOpen) return;
    const t = setTimeout(() => { executeDiscovery(true); }, priceRange === 'custom' || isComputersDept ? 700 : 120);
    return () => clearTimeout(t);
  }, [isOpen, executeDiscovery, searchNonce]);

  // Handle single copy
  const handleCopyLink = (affiliateUrl: string, asin: string) => {
    navigator.clipboard.writeText(affiliateUrl);
    setCopiedLinkAsin(asin);
    setTimeout(() => setCopiedLinkAsin(null), 2500);
  };

  // Toggle selection
  const toggleSelectAsin = (asin: string) => {
    setSelectedAsins((prev) => {
      const next = new Set(prev);
      if (next.has(asin)) next.delete(asin);
      else next.add(asin);
      return next;
    });
  };

  // Select all / deselect all
  // Deep scan: walk 5 more pages (≈50 more searches) so a category is covered as fully as possible.
  const deepScan = async () => {
    if (deepScanning || loadingMore || autoPaging || !hasMore) return;
    setDeepScanning(true);
    try {
      for (let i = 0; i < 5; i++) {
        const before = currentPageRef.current;
        await loadMoreProducts();
        if (currentPageRef.current === before || !hasMoreRef.current) break;
      }
    } finally {
      setDeepScanning(false);
    }
  };

  // Plan ahead: select the N best products to film (highest opportunity, not already queued).
  const selectTopToFilm = (n: number) => {
    const candidates = [...products]
      .filter(p => !inBatchAsins.has(p.asin.toUpperCase()) && !queuedAsins.has(p.asin.toUpperCase()) && !p.opportunity?.skip)
      .sort((a, b) => (b.opportunity?.score || 0) - (a.opportunity?.score || 0));
    // Handpicked: at most 2 per product type, so the 10 videos cover different products.
    const ranked = capPerFamily(candidates, p => p.family, 2, n);
    setSelectedAsins(new Set(ranked.map(p => p.asin)));
    setModalToast({ message: `Selected the top ${ranked.length} products to film by opportunity score. Use "Add Selected" to queue them.`, type: 'info' });
  };

  const toggleSelectAll = () => {
    if (selectedAsins.size === products.length) {
      setSelectedAsins(new Set());
    } else {
      setSelectedAsins(new Set(products.map((p) => p.asin)));
    }
  };

  // Auto-dismiss modal toast
  useEffect(() => {
    if (modalToast) {
      const t = setTimeout(() => setModalToast(null), 3500);
      return () => clearTimeout(t);
    }
  }, [modalToast]);

  // Click outside to close group target dropdowns
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.group-target-dropdown-container')) {
        setOpenGroupDropdownAsin(null);
        setOpenBulkGroupDropdown(false);
      }
    };
    if (openGroupDropdownAsin || openBulkGroupDropdown) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [openGroupDropdownAsin, openBulkGroupDropdown]);

  // Listen for BatchMode's confirmation: the toast and "queued" state reflect what really happened.
  useEffect(() => {
    const onResult = (e: Event) => {
      const detail = (e as CustomEvent).detail as { requestIds: string[]; added: string[]; duplicates: string[]; target: string } | undefined;
      if (!detail) return;
      // Match by ASIN against pending adds (request ids are per-item; the batch reports ASINs).
      const added = new Set((detail.added || []).map(a => a.toUpperCase()));
      const dups = new Set((detail.duplicates || []).map(a => a.toUpperCase()));
      const recordItems: Array<{ asin: string; title: string }> = [];
      let matched = false;
      const doneIds: string[] = [];
      pendingAddsRef.current.forEach((pend, rid) => {
        if (!pend.asins.some(a => added.has(a) || dups.has(a))) return;
        matched = true;
        clearTimeout(pend.timer);
        doneIds.push(rid);
        for (const a of pend.asins) if (added.has(a)) recordItems.push({ asin: a, title: pend.titles[a] || '' });
      });
      doneIds.forEach(id => pendingAddsRef.current.delete(id));
      if (!matched) return;
      setPendingAsins(prev => {
        const next = new Set(prev);
        added.forEach(a => next.delete(a));
        dups.forEach(a => next.delete(a));
        return next;
      });
      setQueuedAsins(prev => {
        const next = new Set(prev);
        added.forEach(a => next.add(a));
        dups.forEach(a => next.add(a));
        return next;
      });
      // Start the 20-day cooldown only for products that were really added.
      if (recordItems.length > 0) {
        fetch('/api/amazon/record-use', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: recordItems, action: 'added_batch' }),
        }).then(() => fetchCooldownStats()).catch(() => {});
      }
      if (added.size > 0) {
        setModalToast({
          message: `✓ Added ${added.size} product${added.size > 1 ? 's' : ''} to ${detail.target}${dups.size ? ` · ${dups.size} already there` : ''}`,
          type: 'success',
        });
      } else {
        setModalToast({ message: `Already in ${detail.target}: nothing duplicated`, type: 'info' });
      }
    };
    window.addEventListener('batch_discovery_result', onResult);
    return () => window.removeEventListener('batch_discovery_result', onResult);
  }, [fetchCooldownStats]);

  /** Send products to the batch; feedback arrives via 'batch_discovery_result'. */
  const sendToBatch = (items: AmazonDiscoveredProduct[], targetGroupId: string) => {
    const asins = items.map(p => p.asin.toUpperCase());
    const rid = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const titles: Record<string, string> = {};
    items.forEach(p => { titles[p.asin.toUpperCase()] = p.title; });
    const timer = setTimeout(() => {
      if (!pendingAddsRef.current.has(rid)) return;
      pendingAddsRef.current.delete(rid);
      setPendingAsins(prev => { const n = new Set(prev); asins.forEach(a => n.delete(a)); return n; });
      setModalToast({ message: 'The batch did not confirm the add. Open the Batch tab and try again.', type: 'error' });
    }, 6000);
    pendingAddsRef.current.set(rid, { asins, titles, timer });
    setPendingAsins(prev => { const n = new Set(prev); asins.forEach(a => n.add(a)); return n; });
    if (items.length === 1) onAddToBatch(items[0], targetGroupId);
    else onAddMultipleToBatch(items, targetGroupId);
  };

  // Single add to specific group (or all groups / new group)
  const handleAddToSpecificGroup = (product: AmazonDiscoveredProduct, targetGroupId: string, _groupName: string) => {
    if (pendingAsins.has(product.asin.toUpperCase())) return;
    setQueuedGroupsMap(prev => {
      const current = new Set(prev[product.asin] || []);
      if (targetGroupId === 'all') {
        current.add('all');
        (availableGroups || []).forEach(g => current.add(g.id));
      } else {
        current.add(targetGroupId);
      }
      return { ...prev, [product.asin]: current };
    });
    setOpenGroupDropdownAsin(null);
    sendToBatch([product], targetGroupId);
  };

  // Bulk add to specific group (or all groups / new group)
  const handleAddSelectedToSpecificGroup = (targetGroupId: string, _groupName: string) => {
    const selected = products.filter((p) => selectedAsins.has(p.asin) && !pendingAsins.has(p.asin.toUpperCase()));
    if (selected.length === 0) return;

    setQueuedGroupsMap(prev => {
      const next = { ...prev };
      selected.forEach(p => {
        const current = new Set(next[p.asin] || []);
        if (targetGroupId === 'all') {
          current.add('all');
          (availableGroups || []).forEach(g => current.add(g.id));
        } else {
          current.add(targetGroupId);
        }
        next[p.asin] = current;
      });
      return next;
    });
    sendToBatch(selected, targetGroupId);
    setSelectedAsins(new Set());
    setOpenBulkGroupDropdown(false);
  };

  // Render Group Target Selector Popover Menu
  const renderGroupTargetMenu = (
    product?: AmazonDiscoveredProduct,
    isBulk = false,
    direction: 'up' | 'down' = 'up'
  ) => {
    const groups = availableGroups && availableGroups.length > 0
      ? availableGroups
      : [{ id: 'default', name: 'Group 1', channelName: 'All Channels (13 Channels)', itemCount: 0 }];

    const queuedSet = product ? queuedGroupsMap[product.asin] : undefined;
    const productAsin = product?.asin.toUpperCase();
    const inGroupLive = (gid: string) => Boolean(productAsin && (availableGroups || []).find(g => g.id === gid)?.asins?.includes(productAsin));
    const isQueuedAll = Boolean(productAsin && (availableGroups || []).length > 0 && (availableGroups || []).every(g => g.asins?.includes(productAsin)));

    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute ${direction === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'} right-0 w-72 sm:w-80 bg-zinc-900 border border-zinc-700/90 rounded-2xl shadow-2xl p-2 z-50 backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150 text-left cursor-default`}
        style={{ boxShadow: '0 20px 40px -10px rgba(0, 0, 0, 0.8), 0 0 1px 1px rgba(255, 255, 255, 0.08)' }}
      >
        {/* Menu Header */}
        <div className="px-3 py-2 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-zinc-300 font-bold text-xs">
            <Layers size={13} className="text-amber-400" />
            <span>Select Destination Group</span>
          </div>
          <span className="text-[10px] font-semibold text-zinc-400 bg-zinc-800/90 px-2 py-0.5 rounded-full border border-zinc-700/60">
            {groups.length} {groups.length === 1 ? 'Group' : 'Groups'}
          </span>
        </div>

        {/* Recommended "ALL Groups" Option */}
        <div className="p-1">
          <button
            onClick={() => {
              if (isBulk) {
                handleAddSelectedToSpecificGroup('all', 'ALL Groups');
              } else if (product) {
                handleAddToSpecificGroup(product, 'all', 'ALL Groups');
              }
            }}
            className={`w-full p-2.5 rounded-xl text-left flex items-start gap-2.5 transition-all group cursor-pointer ${
              isQueuedAll
                ? 'bg-emerald-950/40 border border-emerald-500/40 text-emerald-300'
                : 'bg-gradient-to-r from-indigo-950/60 via-purple-950/50 to-pink-950/40 hover:from-indigo-900/70 hover:to-purple-900/70 border border-indigo-500/40 text-white shadow-sm'
            }`}
          >
            <div className="p-1.5 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-lg text-white shrink-0 mt-0.5 shadow-md shadow-indigo-500/20">
              <Sparkles size={14} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-xs text-white group-hover:text-amber-300 transition-colors">
                  🌟 ALL {groups.length} Groups
                </span>
                <span className="text-[9px] uppercase tracking-wider font-extrabold px-1.5 py-0.5 bg-amber-400/20 text-amber-300 rounded border border-amber-400/30">
                  13 Channels
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 mt-0.5 leading-tight">
                Duplicate into all groups to generate separate videos for each channel
              </p>
            </div>
          </button>
        </div>

        <div className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500 flex items-center justify-between">
          <span>Choose Specific Group:</span>
          <span className="text-[10px] lowercase font-normal text-zinc-400">click to add</span>
        </div>

        {/* Scrollable list of specific groups */}
        <div className="max-h-52 overflow-y-auto space-y-1 p-1 pr-1.5">
          {groups.map((group) => {
            const isInGroup = inGroupLive(group.id) || isQueuedAll;
            void queuedSet;
            return (
              <button
                key={group.id}
                onClick={() => {
                  if (isBulk) {
                    handleAddSelectedToSpecificGroup(group.id, group.name);
                  } else if (product) {
                    handleAddToSpecificGroup(product, group.id, group.name);
                  }
                }}
                className={`w-full p-2 rounded-xl text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                  isInGroup
                    ? 'bg-emerald-950/30 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-900/40'
                    : 'bg-zinc-800/60 hover:bg-zinc-800 border border-zinc-700/60 hover:border-zinc-600 text-zinc-200'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className={`p-1.5 rounded-lg shrink-0 ${isInGroup ? 'bg-emerald-900/60 text-emerald-400' : 'bg-zinc-900 text-zinc-400'}`}>
                    <FolderPlus size={13} />
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-xs truncate text-white">{group.name}</div>
                    <div className="text-[10px] text-zinc-400 truncate flex items-center gap-1">
                      <span className="text-amber-400 font-medium truncate">📺 {group.channelName || 'All Channels'}</span>
                      <span>•</span>
                      <span className="shrink-0">{group.itemCount} items</span>
                    </div>
                  </div>
                </div>

                {isInGroup ? (
                  <span className="flex items-center gap-1 text-[10px] font-bold text-emerald-400 shrink-0 bg-emerald-950/80 px-2 py-0.5 rounded-md border border-emerald-500/40">
                    <Check size={11} />
                    <span>In Group</span>
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold text-zinc-400 hover:text-white shrink-0 bg-zinc-900 px-2 py-0.5 rounded-md border border-zinc-700">
                    + Add
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Footer: Create New Group */}
        <div className="pt-2 mt-1 border-t border-zinc-800 p-1">
          <button
            onClick={() => {
              if (isBulk) {
                handleAddSelectedToSpecificGroup('new', 'New Group');
              } else if (product) {
                handleAddToSpecificGroup(product, 'new', 'New Group');
              }
            }}
            className="w-full p-2 bg-zinc-800/80 hover:bg-zinc-750 border border-dashed border-zinc-700 hover:border-amber-500/50 rounded-xl text-left flex items-center gap-2 transition-all cursor-pointer group"
          >
            <div className="p-1.5 bg-amber-500/20 text-amber-400 rounded-lg group-hover:scale-105 transition-transform">
              <Plus size={13} />
            </div>
            <div>
              <div className="font-bold text-xs text-zinc-200 group-hover:text-white">
                + Create New Group in Batch
              </div>
              <div className="text-[10px] text-zinc-400">
                Adds a brand new group with this product ready
              </div>
            </div>
          </button>
        </div>
      </div>
    );
  };

  // Save updated credentials
  const handleSaveCredentials = async () => {
    setVerifyingCreds(true);
    setVerifyMessage(null);
    try {
      const res = await fetch('/api/amazon/save-credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editCreds),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save');

      // Verify connection
      const verifyRes = await fetch('/api/amazon/verify', { method: 'POST' });
      const verifyData = await verifyRes.json();

      if (verifyData.success) {
        setVerifyMessage({ success: true, text: 'Credentials verified and active via Amazon Creators API!' });
        fetchStatus();
        setTimeout(() => setShowConfigModal(false), 1500);
      } else {
        setVerifyMessage({ success: false, text: `Saved, but verification warning: ${verifyData.error}` });
      }
    } catch (err: any) {
      setVerifyMessage({ success: false, text: err.message || 'Failed to save credentials' });
    } finally {
      setVerifyingCreds(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-xl overflow-hidden font-sans">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 15 }}
        transition={{ duration: 0.2 }}
        className="w-full max-w-7xl max-h-[96vh] flex flex-col bg-zinc-950 border border-white/10 rounded-2xl shadow-2xl shadow-black/90 overflow-hidden"
      >
        {/* Header Bar */}
        <div className="px-5 py-3.5 border-b border-zinc-800/80 bg-zinc-900/70 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-amber-500 via-orange-500 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-orange-500/20 shrink-0">
              <ShoppingBag size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-white tracking-tight flex items-center gap-2">
                  Amazon Product Discovery
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30">
                    Creators API v3.1
                  </span>
                </h2>
              </div>
              <p className="text-xs text-zinc-400">
                Live Amazon catalog ranked by real best-seller rank, with real prices, deals and your affiliate tag.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* 20-Day Anti-Repeat Cooldown Pill */}
            <div
              className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-950/50 border border-emerald-500/30 text-emerald-300 text-xs shadow-sm"
              title="Products you added to a video (or that were uploaded) are hidden for 20 days. Products that were only shown are never hidden."
            >
              <ShieldCheck size={14} className="text-emerald-400 shrink-0" />
              <span className="font-semibold text-[11px]">
                {cooldownStats?.cooldownPeriodDays || 20}-Day Cooldown: <strong className="text-emerald-300 font-mono">{cooldownStats?.totalInCooldown || 0} Excluded</strong>
              </span>
            </div>

            {/* 24-Hour Daily Refresh Button */}
            <button
              onClick={handleForceDailyRefresh}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 text-xs font-bold transition-all cursor-pointer shadow-sm disabled:opacity-50"
              title="Rotate 24-hour daily discovery catalog"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              <span className="text-[11px]">24h Fresh Rotation</span>
            </button>

            {/* Live Credentials & Status Pill */}
            <button
              onClick={() => setShowConfigModal(true)}
              className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-700/80 hover:border-amber-500/50 cursor-pointer transition-all text-xs"
              title="Click to view or edit Amazon API credentials"
            >
              <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="font-semibold text-zinc-300 text-[11px]">
                Tag: <strong className="text-amber-400 font-mono">{statusInfo?.associateTag || 'saurav80600-20'}</strong>
              </span>
              <Key size={12} className="text-zinc-400" />
            </button>

            <button
              onClick={onClose}
              className="p-2 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-xl transition-all"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Viral Source Tab Navigation */}
        <div className="px-5 pt-3 pb-2 border-b border-zinc-800/80 bg-zinc-950 shrink-0">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {TREND_SOURCES.map((src) => {
              const Icon = src.icon;
              const isActive = activeTrendSource === src.id;
              return (
                <button
                  key={src.id}
                  onClick={() => {
                    setActiveTrendSource(src.id);
                  }}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer shrink-0 border ${
                    isActive
                      ? 'bg-gradient-to-r from-amber-500/20 to-orange-500/20 text-amber-300 border-amber-500/60 shadow-lg shadow-amber-500/10'
                      : 'bg-zinc-900/60 text-zinc-400 hover:text-white hover:bg-zinc-900 border-zinc-800/80'
                  }`}
                >
                  <Icon size={14} className={isActive ? 'text-amber-400' : 'text-zinc-500'} />
                  <span>{src.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Filters scroll on their own so the product grid always keeps most of the height */}
        <div className="min-h-0 shrink-0 overflow-y-auto max-h-[38vh]">
        {/* Search & Comprehensive Filters Bar */}
        <div className="p-4 sm:p-5 border-b border-zinc-800/80 bg-zinc-900/30 shrink-0 space-y-3.5">
          {/* Search Row */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-3.5 text-zinc-400" size={17} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && runSearch()}
                placeholder="Search any product or brand on Amazon (e.g. gaming laptop, Anker power bank, robot vacuum)..."
                className="w-full pl-10 pr-24 py-2.5 bg-zinc-900 border border-zinc-700/80 rounded-xl text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 transition-all"
              />
              {searchQuery && (
                <button
                  onClick={() => runSearch('')}
                  className="absolute right-12 top-2.5 text-zinc-500 hover:text-zinc-300 p-1"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            <button
              onClick={() => runSearch()}
              disabled={loading}
              className="px-5 py-2.5 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-zinc-950 font-bold rounded-xl text-xs flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 disabled:opacity-50 transition-all shrink-0 cursor-pointer"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
              <span>{loading ? 'Searching Amazon...' : 'Search Amazon'}</span>
            </button>
          </div>

          {/* Quick Suggestion Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs no-scrollbar">
            <span className="text-zinc-500 text-[11px] font-semibold flex items-center gap-1 shrink-0 mr-1">
              <Zap size={12} className="text-amber-400" /> Popular searches:
            </span>
            {QUICK_SEARCH_CHIPS.map((chip, idx) => (
              <button
                key={idx}
                onClick={() => {
                  if (chip.category) {
                    setSelectedCategory(chip.category);
                    setLaptopFilters({ ...EMPTY_LAPTOP_FILTERS, types: chip.laptopType ? [chip.laptopType] : [], brands: chip.laptopBrand ? [chip.laptopBrand] : [] });
                    runSearch('');
                  } else {
                    runSearch(chip.query);
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-300 hover:text-white transition-all whitespace-nowrap text-[11px] shrink-0 font-medium cursor-pointer"
              >
                {chip.label}
              </button>
            ))}
          </div>

          {/* Controls Grid (Category, Price, Rating, Sort, Deals) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2 border-t border-zinc-800/60 text-xs">
            {/* Category Dropdown */}
            <div>
              <label className="text-[11px] font-semibold text-zinc-400 block mb-1">Category</label>
              <select
                value={selectedCategory}
                onChange={(e) => {
                  setSelectedCategory(e.target.value);
                }}
                className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700/80 rounded-xl text-zinc-200 focus:ring-1 focus:ring-amber-500/40 focus:border-amber-500 outline-none"
              >
                <optgroup label="Computers: Shop by Store">
                  {COMPUTER_MENU.shopByStore.map(k => {
                    const c = getComputerCategory(k);
                    return <option key={`s-${k}`} value={k}>{k === 'laptops' ? '💻 Laptops (all brands & types)' : `${c?.icon} ${c?.label}`}</option>;
                  })}
                  <option value="laptop_accessories">🎒 Laptop Accessories</option>
                </optgroup>
                <optgroup label="Computers: Related">
                  {COMPUTER_MENU.related.map(k => {
                    const c = getComputerCategory(k);
                    return <option key={`r-${k}`} value={k}>{`${c?.icon} ${c?.label}`}</option>;
                  })}
                </optgroup>
                <optgroup label="Other departments">
                <option value="all">🔥 All Categories</option>
                <option value="smart_home">🏠 Smart Home &amp; Automation</option>
                <option value="audio">🎧 Audio &amp; Wireless Headphones</option>
                <option value="chargers_power">⚡ Power Banks &amp; GaN Chargers</option>
                <option value="computers_gaming">💻 PC, Laptop &amp; Gaming</option>
                <option value="smartphones_accessories">📱 Smartphone Accessories</option>
                <option value="wearables">⌚ Wearables &amp; Smartwatches</option>
                <option value="cameras_drones">📸 Cameras &amp; Creator Gear</option>
                <option value="electrical_tools">🛠️ Electrical Tools &amp; Testers</option>
                <option value="smart_lighting">💡 Smart LEDs &amp; Ambient Lighting</option>
                <option value="kitchen_tech">🍳 Smart Kitchen &amp; Appliances</option>
                <option value="tv_video">📺 TV, Streaming &amp; Projectors</option>
                <option value="tablets_ereaders">📲 Tablets &amp; E-Readers</option>
                <option value="car_tech">🚗 Car Electronics</option>
                <option value="personal_care_tech">🪥 Personal Care Tech</option>
                </optgroup>
              </select>
            </div>

            {/* Price Filter */}
            <div>
              <label className="text-[11px] font-semibold text-zinc-400 block mb-1">Price Range</label>
              <select
                value={priceRange}
                onChange={(e) => {
                  setPriceRange(e.target.value);
                }}
                className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700/80 rounded-xl text-zinc-200 focus:ring-1 focus:ring-amber-500/40 focus:border-amber-500 outline-none"
              >
                <option value="all">Any Price</option>
                <option value="under25">Under $25 (Impulse Buys)</option>
                <option value="25to50">$25 - $50 (Shorts Sweetspot)</option>
                <option value="50to100">$50 - $100 (Balanced Margin)</option>
                <option value="100to200">$100 - $200 (High Payout)</option>
                <option value="over200">$200+ (High-Ticket Flagships)</option>
                <option value="custom">Custom Range ($)</option>
              </select>
            </div>

            {/* Custom Price Inputs if selected */}
            {priceRange === 'custom' && (
              <div className="flex items-center gap-1.5 col-span-2 sm:col-span-1">
                <input
                  type="number"
                  placeholder="Min $"
                  value={customMinPrice}
                  onChange={(e) => setCustomMinPrice(e.target.value)}
                  className="w-1/2 px-2.5 py-2 bg-zinc-900 border border-zinc-700/80 rounded-xl text-white text-xs outline-none"
                />
                <span className="text-zinc-500">-</span>
                <input
                  type="number"
                  placeholder="Max $"
                  value={customMaxPrice}
                  onChange={(e) => setCustomMaxPrice(e.target.value)}
                  className="w-1/2 px-2.5 py-2 bg-zinc-900 border border-zinc-700/80 rounded-xl text-white text-xs outline-none"
                />
              </div>
            )}

            {/* Rating Filter */}
            <div>
              <label className="text-[11px] font-semibold text-zinc-400 block mb-1" title="Amazon applies this filter on its side; the API does not return exact star values">Customer Rating (filtered by Amazon)</label>
              <select
                value={minRating}
                onChange={(e) => {
                  setMinRating(e.target.value);
                }}
                className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700/80 rounded-xl text-zinc-200 focus:ring-1 focus:ring-amber-500/40 focus:border-amber-500 outline-none"
              >
                <option value="any">⭐ Any Rating</option>
                <option value="4.0">⭐ 4.0+ Stars</option>

              </select>
            </div>

            {/* Sort Dropdown */}
            <div>
              <label className="text-[11px] font-semibold text-zinc-400 block mb-1">Sorting &amp; Priority</label>
              <select
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value);
                }}
                className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700/80 rounded-xl text-zinc-200 focus:ring-1 focus:ring-amber-500/40 focus:border-amber-500 outline-none"
              >
                <option value="Opportunity">🎬 Best to film: sales opportunity (recommended)</option>
                <option value="ViralScore">🔥 Demand score</option>
                <option value="Featured">🏆 Best Sellers (sales rank)</option>
                <option value="Commission">💰 Highest Commission x Demand</option>
                <option value="AvgCustomerReviews">⭐ Highest Rated (Amazon order)</option>
                <option value="NewestArrivals">✨ Newest Releases</option>
                <option value="Price:LowToHigh">💲 Price: Low to High</option>
                <option value="Price:HighToLow">💎 Price: High to Low</option>
              </select>
            </div>

            {/* Demand filter (Amazon best-seller rank across all departments) */}
            <div>
              <label className="text-[11px] font-semibold text-zinc-400 block mb-1" title="Amazon's overall best-seller rank (websiteSalesRank). Lower = more units sold.">Demand (Amazon sales rank)</label>
              <select
                value={maxSalesRank}
                onChange={(e) => setMaxSalesRank(e.target.value)}
                className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700/80 rounded-xl text-zinc-200 focus:ring-1 focus:ring-amber-500/40 focus:border-amber-500 outline-none"
              >
                <option value="">Any demand</option>
                <option value="1000">🏆 Top 1,000 sellers</option>
                <option value="10000">🔥 Top 10,000</option>
                <option value="50000">📈 Top 50,000</option>
                <option value="250000">Has real sales (top 250k)</option>
              </select>
            </div>

            {/* Deals Only Toggle */}
            <div className="flex flex-col justify-end">
              <label
                onClick={() => {
                  setDealsOnly(!dealsOnly);
                }}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl cursor-pointer transition-all select-none border ${
                  dealsOnly
                    ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                    : 'bg-zinc-900 border-zinc-700/80 hover:border-amber-500/40 text-zinc-300'
                }`}
              >
                <input
                  type="checkbox"
                  checked={dealsOnly}
                  onChange={() => {}}
                  className="rounded text-amber-500 focus:ring-amber-500/40"
                />
                <span className="text-xs font-semibold">⚡ On Sale / Deals Only</span>
              </label>
            </div>
          </div>
        </div>

        {/* Amazon Computers department: same menu as amazon.com (Shop by Store / Best Sellers / Related) */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-zinc-800/80 bg-zinc-950 shrink-0 space-y-1.5 text-xs" data-testid="computers-dept">
          {([
            ['Shop by Store', COMPUTER_MENU.shopByStore, 'store'],
            ['Best Sellers', COMPUTER_MENU.bestSellers, 'best'],
            ['Related', COMPUTER_MENU.related, 'store'],
          ] as Array<[string, string[], 'store' | 'best']>).map(([title, keys, mode]) => (
            <div key={title} className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <span className={`text-[10px] uppercase tracking-wider font-bold shrink-0 w-24 ${mode === 'best' ? 'text-amber-400' : 'text-zinc-500'}`}>{title}</span>
              {keys.map(k => {
                const c = getComputerCategory(k);
                const label = k === 'laptops' ? 'Laptops' : c?.label || k;
                const icon = k === 'laptops' ? '💻' : c?.icon;
                const active = selectedCategory === k && (mode === 'best' ? activeTrendSource === 'amazon_movers' : activeTrendSource !== 'amazon_movers');
                return (
                  <button
                    key={`${title}-${k}`}
                    data-testid={`dept-${mode}-${k}`}
                    onClick={() => {
                      setSearchQuery('');
                      setCommittedQuery('');
                      setSelectedCategory(k);
                      if (mode === 'best') { setActiveTrendSource('amazon_movers'); setSortBy('Featured'); }
                      else { setActiveTrendSource('all'); setSortBy('Opportunity'); }
                    }}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                      active ? (mode === 'best' ? 'bg-amber-500/20 border-amber-400 text-amber-100' : 'bg-indigo-500/25 border-indigo-400 text-indigo-100') : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-600'
                    }`}
                  >
                    {icon} {label}
                  </button>
                );
              })}
            </div>
          ))}
          {computerCategory && computerCategory.subtypes.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-zinc-800/60" data-testid="type-filters">
              <span className="text-[10px] uppercase tracking-wider font-bold shrink-0 w-24 text-indigo-300">{computerCategory.label} type</span>
              {computerCategory.subtypes.map(st => {
                const on = subtypes.includes(st.key);
                return (
                  <button key={st.key} onClick={() => toggleSubtype(st.key)} aria-pressed={on}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-all ${on ? 'bg-indigo-500/25 border-indigo-400 text-indigo-100' : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-600'}`}>
                    {st.label}
                  </button>
                );
              })}
              {subtypes.length > 0 && <button onClick={() => setSubtypes([])} className="text-[11px] text-zinc-400 hover:text-white cursor-pointer ml-1">Clear</button>}
              {specFilteredCount > 0 && subtypes.length > 0 && <span className="text-[10px] text-zinc-500 ml-1">{specFilteredCount} off-type listings hidden</span>}
            </div>
          )}
        </div>

        {/* Laptop spec filters */}
        {isLaptopMode && (
          <div className="px-4 sm:px-5 py-3 border-b border-zinc-800/80 bg-indigo-950/20 shrink-0 space-y-2.5 text-xs" data-testid="laptop-filters">
            <div className="flex items-center justify-between">
              <button onClick={() => setLaptopPanelOpen(o => !o)} aria-expanded={laptopPanelOpen} className="text-[11px] font-bold text-indigo-300 flex items-center gap-1.5 cursor-pointer">
                <SlidersHorizontal size={13} /> Laptop filters {activeLaptopFilterCount > 0 && <span className="px-1.5 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-500/40">{activeLaptopFilterCount} active</span>}
                <ChevronDown size={13} className={`transition-transform ${laptopPanelOpen ? 'rotate-180' : ''}`} />
              </button>
              {activeLaptopFilterCount > 0 && (
                <button onClick={() => setLaptopFilters(EMPTY_LAPTOP_FILTERS)} className="text-[11px] text-zinc-400 hover:text-white cursor-pointer">Clear laptop filters</button>
              )}
            </div>
            {laptopPanelOpen && (<>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold mr-1">Brand</span>
              {LAPTOP_BRAND_OPTIONS.map(b => {
                const on = laptopFilters.brands.includes(b.key);
                return (
                  <button key={b.key} onClick={() => toggleLaptopList('brands', b.key)} aria-pressed={on}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-all ${on ? 'bg-indigo-500/25 border-indigo-400 text-indigo-100' : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-600'}`}>
                    {b.label}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold mr-1">Use case</span>
              {LAPTOP_TYPE_OPTIONS.map(t => {
                const on = laptopFilters.types.includes(t.key);
                return (
                  <button key={t.key} onClick={() => toggleLaptopList('types', t.key)} aria-pressed={on}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-all ${on ? 'bg-indigo-500/25 border-indigo-400 text-indigo-100' : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-600'}`}>
                    {t.label}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {([
                ['screen', 'Screen size', [['', 'Any size'], ['under13', 'Under 13"'], ['13to14', '13" – 14.9"'], ['15to16', '15" – 16.9"'], ['17plus', '17" and up']]],
                ['cpu', 'Processor', [['', 'Any CPU'], ['intel_core_ultra', 'Intel Core Ultra'], ['intel_core', 'Intel Core i3–i9 / Core 3–9'], ['ryzen', 'AMD Ryzen'], ['apple_m', 'Apple M-series'], ['snapdragon', 'Snapdragon X'], ['entry', 'Celeron / N-series / MediaTek']]],
                ['minRamGB', 'Memory (RAM)', [['', 'Any RAM'], ['8', '8GB+'], ['16', '16GB+'], ['32', '32GB+'], ['64', '64GB+']]],
                ['minStorageGB', 'Storage', [['', 'Any storage'], ['256', '256GB+'], ['512', '512GB+'], ['1024', '1TB+'], ['2048', '2TB+']]],
                ['gpu', 'Graphics', [['', 'Any GPU'], ['dedicated', 'Dedicated GPU'], ['rtx_50', 'RTX 50-series'], ['rtx_40', 'RTX 40-series'], ['rtx_30', 'RTX 30-series'], ['integrated', 'Integrated only']]],
                ['os', 'Operating system', [['', 'Any OS'], ['windows', 'Windows'], ['macos', 'macOS'], ['chromeos', 'ChromeOS'], ['linux', 'Linux']]],
              ] as Array<[keyof LaptopFilterState, string, string[][]]>).map(([field, label, opts]) => (
                <div key={field}>
                  <label className="text-[10px] font-semibold text-zinc-400 block mb-1">{label}</label>
                  <select
                    value={laptopFilters[field] as string}
                    onChange={(e) => setLaptopFilters(prev => ({ ...prev, [field]: e.target.value }))}
                    className="w-full px-2.5 py-1.5 bg-zinc-900 border border-zinc-700/80 rounded-lg text-zinc-200 text-[11px] outline-none focus:border-indigo-400"
                  >
                    {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
              ))}
            </div>
            {specFilteredCount > 0 && (
              <p className="text-[10px] text-zinc-500">
                {specFilteredCount} laptop{specFilteredCount === 1 ? '' : 's'} hidden by these filters{specUnknownCount > 0 ? ` (${specUnknownCount} because the listing does not state that spec)` : ''}.
              </p>
            )}
            </>)}
          </div>
        )}

        </div>

        {/* Action Header / Multi-Select Bar */}
        <div className="px-5 py-2.5 bg-zinc-900/80 border-b border-zinc-800/80 flex items-center justify-between text-xs shrink-0">
          <div className="flex items-center gap-3">
            <button
              onClick={toggleSelectAll}
              className="flex items-center gap-1.5 text-zinc-400 hover:text-white transition-all font-medium cursor-pointer"
            >
              {selectedAsins.size === products.length && products.length > 0 ? (
                <CheckSquare size={15} className="text-amber-400" />
              ) : (
                <Square size={15} />
              )}
              <span>Select All ({products.length})</span>
            </button>
            {products.length > 0 && (
              <button
                data-testid="select-top-film"
                onClick={() => selectTopToFilm(10)}
                className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20 font-semibold cursor-pointer"
                title="Select the 10 products with the highest sales opportunity that are not in the batch yet"
              >
                🎬 Pick top 10 to film
              </button>
            )}
            {selectedAsins.size > 0 && (
              <span className="font-semibold text-amber-400 bg-amber-400/10 px-2 py-0.5 rounded-full border border-amber-400/20">
                {selectedAsins.size} Selected
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {selectedAsins.size > 0 && (
              <div className="relative group-target-dropdown-container">
                <button
                  onClick={() => setOpenBulkGroupDropdown(!openBulkGroupDropdown)}
                  className="px-3.5 py-1.5 bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 hover:from-indigo-500 hover:to-purple-500 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-md shadow-indigo-600/30 transition-all cursor-pointer"
                >
                  <Layers size={14} />
                  <span>Add Selected ({selectedAsins.size}) to Group</span>
                  <ChevronDown size={13} className={`transition-transform duration-200 ${openBulkGroupDropdown ? 'rotate-180' : ''}`} />
                </button>

                {openBulkGroupDropdown && renderGroupTargetMenu(undefined, true, 'down')}
              </div>
            )}
            <span className="text-zinc-500 text-[11px]">
              Found <strong data-testid="product-count">{products.length}</strong> {isLaptopMode ? 'laptops' : 'trending products'}{autoPaging ? ' (loading more…)' : ''} for <strong>{statusInfo?.associateTag || 'saurav80600-20'}</strong>
            </span>
          </div>
        </div>

        {/* Product Cards Grid (Scrollable) */}
        <div className="flex-1 min-h-[220px] overflow-y-auto p-4 sm:p-5 bg-zinc-950/80">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <RefreshCw size={40} className="text-amber-400 animate-spin mb-4" />
              <h3 className="text-base font-bold text-white mb-1.5">Scanning Amazon Creators API &amp; Viral Sources...</h3>
              <p className="text-xs text-zinc-400 max-w-md leading-relaxed">
                Querying live Amazon catalog items, calculating social trend metrics, verifying pricing discounts, and injecting official tracking tags.
              </p>
            </div>
          ) : error ? (
            <div className="p-6 text-center max-w-md mx-auto my-12 bg-red-950/20 border border-red-500/30 rounded-2xl">
              <AlertCircle size={32} className="text-red-400 mx-auto mb-2" />
              <h4 className="font-bold text-white mb-1">Discovery Query Notice</h4>
              <p className="text-xs text-red-300/90 mb-4">{error}</p>
              <button
                onClick={() => executeDiscovery(true)}
                className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-white rounded-xl text-xs font-semibold cursor-pointer"
              >
                Retry Search
              </button>
            </div>
          ) : products.length === 0 ? (
            <div className="text-center py-20">
              <ShoppingBag size={40} className="text-zinc-600 mx-auto mb-3" />
              <h3 className="text-base font-bold text-white mb-1">No products match your exact filters</h3>
              <p className="text-xs text-zinc-400 mb-4">Try widening your price range or choosing another electronics category.</p>
              <button
                onClick={() => {
                  setSearchQuery('');
                  setCommittedQuery('');
                  setSelectedCategory('all');
                  setActiveTrendSource('all');
                  setPriceRange('all');
                  setMinRating('any');
                  setDealsOnly(false);
                }}
                className="px-4 py-2 bg-amber-500 text-zinc-950 font-bold rounded-xl text-xs hover:bg-amber-400 cursor-pointer"
              >
                Reset All Filters
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {products.map((product) => {
                  const isSelected = selectedAsins.has(product.asin);
                  return (
                    <div
                      key={product.asin}
                      className={`group relative bg-zinc-900/70 border rounded-2xl overflow-hidden transition-all duration-200 flex flex-col justify-between ${
                        isSelected
                          ? 'border-amber-500/80 shadow-lg shadow-amber-500/10 ring-1 ring-amber-500/50'
                          : 'border-white/[0.08] hover:border-white/20 hover:bg-zinc-900'
                      }`}
                    >
                      {/* Top image & badges */}
                      <div className="relative p-3.5 bg-zinc-950/60 border-b border-zinc-800/60 flex items-center justify-center min-h-[190px]">
                        {/* Checkbox */}
                        <button
                          onClick={() => toggleSelectAsin(product.asin)}
                          className="absolute top-3 left-3 z-10 p-1.5 rounded-lg bg-zinc-900/90 border border-zinc-700/80 hover:border-amber-500 text-white transition-all shadow-md cursor-pointer"
                        >
                          {isSelected ? (
                            <CheckSquare size={17} className="text-amber-400" />
                          ) : (
                            <Square size={17} className="text-zinc-400" />
                          )}
                        </button>

                        {/* Top Right Badges */}
                        <div className="absolute top-3 right-3 z-10 flex flex-col gap-1 items-end">
                          {product.badge && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-sm backdrop-blur-md">
                              {product.badge}
                            </span>
                          )}
                          {product.opportunity && (
                            <span
                              data-testid="opportunity-badge"
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border backdrop-blur-md ${
                                product.opportunity.tier === 'film_first' ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/60'
                                  : product.opportunity.tier === 'strong' ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                                  : product.opportunity.tier === 'maybe' ? 'bg-zinc-800/80 text-zinc-300 border-zinc-600'
                                  : 'bg-zinc-900/80 text-zinc-500 border-zinc-700'
                              }`}
                              title={`Sales opportunity ${product.opportunity.score}/99.${product.opportunity.skip ? ` Skip: ${product.opportunity.skip}.` : ''} YouTube searches ${product.opportunity.parts.youtubeDemand ?? 'not checked yet'}, Amazon demand ${product.opportunity.parts.demand}, category rank ${product.opportunity.parts.leadership}, payout ${product.opportunity.parts.earnings}, price fit ${product.opportunity.parts.priceFit}, deal ${product.opportunity.parts.urgency}, brand trust ${product.opportunity.parts.trust}, listing detail ${product.opportunity.parts.readiness}`}
                            >
                              {product.opportunity.tierLabel} · {product.opportunity.score}
                            </span>
                          )}
                          {product.youtubeDemand ? (
                            <span
                              data-testid="yt-demand-badge"
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border backdrop-blur-md ${
                                product.youtubeDemand.score === 0 ? 'bg-red-500/20 text-red-300 border-red-500/50'
                                  : product.youtubeDemand.score >= 70 ? 'bg-rose-500/25 text-rose-100 border-rose-400/60'
                                  : product.youtubeDemand.score >= 40 ? 'bg-rose-500/15 text-rose-200 border-rose-400/40'
                                  : 'bg-zinc-800/80 text-zinc-300 border-zinc-600'
                              }`}
                              title={`${product.youtubeDemand.label}${product.youtubeDemand.queryName ? `
Searched: "${product.youtubeDemand.queryName}" (${product.youtubeDemand.productMatches} suggestions), "${product.youtubeDemand.queryName} review" (${product.youtubeDemand.reviewMatches})` : ''}${product.youtubeDemand.topicQuery ? `, "${product.youtubeDemand.topicQuery}" (${product.youtubeDemand.topicMatches})` : ''}${product.youtubeDemand.competition ? `
Competition: ${product.youtubeDemand.competition.recentVideos.toLocaleString()} review videos in 12 months, ${product.youtubeDemand.competition.recentViews.toLocaleString()} views on the top ones` : ''}`}
                            >
                              ▶ YouTube {product.youtubeDemand.score}/100
                            </span>
                          ) : product.opportunity && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-zinc-900/80 text-zinc-500 border-zinc-700 backdrop-blur-md" title="YouTube search demand is still being checked; search again in a minute">
                              ▶ YouTube …
                            </span>
                          )}
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 backdrop-blur-md" title="Computed from Amazon's real best-seller ranks">
                            📈 Demand {product.viralScore}/99
                          </span>
                        </div>

                        {/* Product Image */}
                        <img
                          src={product.primaryImage ? `/api/proxy-image?url=${encodeURIComponent(product.primaryImage)}` : undefined}
                          alt={product.title}
                          loading="lazy"
                          className="max-h-40 max-w-full object-contain transition-transform duration-300 group-hover:scale-105"
                        />
                      </div>

                      {/* Content Body */}
                      <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                        <div>
                          {/* Brand, Category & Rating */}
                          <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1.5">
                            <span className="font-semibold text-zinc-300 uppercase tracking-wider text-[10px]">
                              {product.brand ? `${product.brand} • ` : ''}{product.category}
                            </span>
                            {product.rating > 0 ? (
                              <div className="flex items-center gap-1 text-amber-400 font-bold">
                                <Star size={12} className="fill-amber-400" />
                                <span>{product.rating}</span>
                                {product.reviewsCount ? <span className="text-zinc-500 font-normal">({product.reviewsCount.toLocaleString()})</span> : null}
                              </div>
                            ) : product.websiteSalesRank ? (
                              <span className="font-bold text-emerald-300" title="Amazon best-seller rank across all departments">#{product.websiteSalesRank.toLocaleString()} on Amazon</span>
                            ) : null}
                          </div>

                          {/* Title */}
                          <h3 className="font-bold text-sm text-white line-clamp-2 leading-snug group-hover:text-amber-300 transition-colors">
                            {product.title}
                          </h3>

                          {/* Laptop spec chips (parsed from the listing; unknown specs are left out) */}
                          {product.laptopSpecs?.isLaptop && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {[
                                product.laptopSpecs.cpuLabel,
                                product.laptopSpecs.ramGB ? `${product.laptopSpecs.ramGB}GB RAM` : null,
                                formatStorage(product.laptopSpecs.storageGB),
                                product.laptopSpecs.gpuLabel || (product.laptopSpecs.gpuFamily === 'integrated' ? 'Integrated GPU' : null),
                                product.laptopSpecs.screenInches ? `${product.laptopSpecs.screenInches}"` : null,
                                product.laptopSpecs.os === 'macos' ? 'macOS' : product.laptopSpecs.os === 'chromeos' ? 'ChromeOS' : product.laptopSpecs.os === 'windows' ? 'Windows' : null,
                              ].filter(Boolean).map((chip, i) => (
                                <span key={i} className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-300 font-mono">{chip}</span>
                              ))}
                              {product.laptopSpecs.types.map(t => (
                                <span key={t} className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/30 text-indigo-200">{LAPTOP_TYPE_OPTIONS.find(o => o.key === t)?.label || t}</span>
                              ))}
                            </div>
                          )}

                          {/* Price & Commission */}
                          <div className="flex items-baseline gap-2.5 mt-2">
                            <span className="text-lg font-extrabold text-white">{product.price}</span>
                            {product.originalPrice && (
                              <span className="text-xs text-zinc-500 line-through font-medium">
                                {product.originalPrice}
                              </span>
                            )}
                            {product.discountPercent && product.discountPercent > 0 && (
                              <span className="text-[10px] font-bold text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/30">
                                -{product.discountPercent}%
                              </span>
                            )}
                            <span className="ml-auto text-[11px] font-semibold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                              💰 Est. {product.estimatedCommission}
                            </span>
                          </div>

                          {/* AI Viral Hook Box */}
                          <div className="mt-2.5 p-2 rounded-xl bg-zinc-950/70 border border-zinc-800 text-[11px] text-zinc-300">
                            {product.opportunity?.skip && (
                              <div data-testid="opportunity-skip" className="mb-1 px-1.5 py-0.5 rounded-md bg-red-500/15 border border-red-500/40 text-[10px] font-bold text-red-300">
                                🚫 Skip: {product.opportunity.skip}
                              </div>
                            )}
                            <div className="text-[10px] font-bold text-amber-400 flex items-center gap-1 mb-0.5">
                              <TrendingUp size={11} /> {product.opportunity ? 'Why film it (and what to watch for):' : 'Why it sells:'}
                            </div>
                            {product.opportunity && product.opportunity.reasons.length > 0 ? (
                              <ul className="space-y-0.5 text-zinc-300">
                                {product.opportunity.reasons.slice(0, 4).map((r, i) => <li key={i} className="line-clamp-1">• {r}</li>)}
                              </ul>
                            ) : (
                              <p className="line-clamp-2 text-zinc-300">{product.viralHook}</p>
                            )}
                            {product.salesRank && (
                              <p className="text-[10px] text-zinc-500 mt-0.5">#{product.salesRank.rank.toLocaleString()} in {product.salesRank.category}</p>
                            )}
                          </div>

                          {/* Verified Affiliate Link Preview Box */}
                          <div className="mt-2.5 flex items-center justify-between p-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-[11px]">
                            <span className="font-mono text-zinc-400 truncate max-w-[200px] text-[10px] pl-1">
                              tag={statusInfo?.associateTag || 'saurav80600-20'} ({product.asin})
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => handleCopyLink(product.affiliateUrl, product.asin)}
                                className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white flex items-center gap-1 font-semibold text-[10px] transition-all cursor-pointer"
                                title="Copy authentic affiliate link"
                              >
                                {copiedLinkAsin === product.asin ? (
                                  <>
                                    <Check size={11} className="text-emerald-400" />
                                    <span className="text-emerald-400">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy size={11} />
                                    <span>Copy Link</span>
                                  </>
                                )}
                              </button>
                              <a
                                href={product.affiliateUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1 text-zinc-400 hover:text-white rounded hover:bg-zinc-800"
                                title="Open on Amazon"
                              >
                                <ExternalLink size={13} />
                              </a>
                            </div>
                          </div>
                        </div>

                        {/* Actions Buttons */}
                        <div className="pt-3 border-t border-zinc-800/70 grid grid-cols-2 gap-2 mt-auto">
                          <button
                            onClick={() => {
                              fetch('/api/amazon/record-use', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                  items: [{ asin: product.asin, title: product.title }],
                                  action: 'added_single'
                                })
                              }).catch(() => {});
                              onSelectForSingle(product);
                              onClose();
                            }}
                            className="px-3 py-2 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-zinc-950 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/20 transition-all cursor-pointer"
                            title="Import into Single Studio to generate full review or shorts video"
                          >
                            <MonitorPlay size={14} />
                            <span>Use in Studio</span>
                          </button>

                          {/* Smart Group Destination Split / Dropdown Button */}
                          {(() => {
                            const A = product.asin.toUpperCase();
                            const pending = pendingAsins.has(A);
                            const groupsWith = (availableGroups || []).filter(g => g.asins?.includes(A)).length;
                            const inAll = (availableGroups || []).length > 0 && groupsWith === (availableGroups || []).length;
                            const inSome = groupsWith > 0 || queuedAsins.has(A) || inBatchAsins.has(A);
                            return (
                          <div className="relative group-target-dropdown-container">
                            <div className={`flex items-stretch rounded-xl overflow-hidden border transition-all shadow-sm ${inSome ? 'border-emerald-500/50 shadow-emerald-500/10' : 'border-zinc-700 hover:border-zinc-600'}`}>
                              <button
                                data-testid={`add-${product.asin}`}
                                disabled={pending}
                                onClick={() => {
                                  if (pending) return;
                                  if (inAll) {
                                    // Already everywhere: never duplicate; open the menu to show where it is.
                                    setOpenGroupDropdownAsin(openGroupDropdownAsin === product.asin ? null : product.asin);
                                    setModalToast({ message: 'Already queued in every group: no duplicate added', type: 'info' });
                                  } else {
                                    // 1-click add to ALL groups (groups that already have it are skipped)
                                    handleAddToSpecificGroup(product, 'all', 'ALL Groups');
                                  }
                                }}
                                className={`flex-1 px-2.5 py-2 font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:cursor-wait ${
                                  pending ? 'bg-zinc-800 text-zinc-300' : inSome ? 'bg-emerald-950/70 text-emerald-300 hover:bg-emerald-900/60' : 'bg-zinc-800 hover:bg-zinc-700 text-white'
                                }`}
                                title={inAll ? 'Already in every batch group' : 'Add to all batch groups (or use the arrow to pick one group)'}
                              >
                                {pending ? (
                                  <><RefreshCw size={13} className="animate-spin" /><span className="truncate">Adding…</span></>
                                ) : inAll ? (
                                  <><Check size={13} className="text-emerald-400" /><span className="truncate">In batch</span></>
                                ) : inSome ? (
                                  <><CheckCheck size={13} className="text-emerald-400" /><span className="truncate">In {groupsWith || 1} group{groupsWith > 1 ? 's' : ''} · add all</span></>
                                ) : (
                                  <><Plus size={13} /><span className="truncate">Add to Batch</span></>
                                )}
                              </button>

                              {/* Dropdown Chevron Button */}
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenGroupDropdownAsin(openGroupDropdownAsin === product.asin ? null : product.asin);
                                }}
                                className={`px-2 flex items-center justify-center border-l transition-colors cursor-pointer ${
                                  inSome
                                    ? 'bg-emerald-900/80 border-emerald-500/30 text-emerald-200 hover:bg-emerald-800'
                                    : 'bg-zinc-750 hover:bg-zinc-700 border-zinc-700 text-zinc-300 hover:text-white'
                                }`}
                                title="Choose specific destination group for this product"
                              >
                                <ChevronDown size={13} className={`transition-transform duration-200 ${openGroupDropdownAsin === product.asin ? 'rotate-180' : ''}`} />
                              </button>
                            </div>

                            {/* Dropdown Popover Menu */}
                            {openGroupDropdownAsin === product.asin && renderGroupTargetMenu(product, false, 'up')}
                          </div>
                            );
                          })()}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Load More Products Button */}
              {hasMore && (
                <div className="text-center pt-2 pb-4">
                  <button
                    onClick={loadMoreProducts}
                    disabled={loadingMore}
                    className="px-6 py-2.5 bg-zinc-900 hover:bg-zinc-850 border border-zinc-700 hover:border-amber-500/50 text-white rounded-xl text-xs font-bold transition-all shadow-lg flex items-center gap-2 mx-auto cursor-pointer disabled:opacity-50"
                  >
                    {loadingMore ? (
                      <RefreshCw size={14} className="animate-spin text-amber-400" />
                    ) : (
                      <TrendingUp size={14} className="text-amber-400" />
                    )}
                    <span>{loadingMore ? 'Loading More Products...' : 'Load More Trending Products'}</span>
                  </button>
                  {isComputersDept && (
                    <button
                      onClick={deepScan}
                      disabled={deepScanning || loadingMore || autoPaging}
                      className="mt-2 px-5 py-2 bg-indigo-950/60 hover:bg-indigo-900/60 border border-indigo-500/40 text-indigo-200 rounded-xl text-xs font-bold transition-all flex items-center gap-2 mx-auto cursor-pointer disabled:opacity-50"
                      title="Load 5 more pages (about 50 more Amazon searches) to cover this category as fully as possible"
                    >
                      <RefreshCw size={13} className={deepScanning ? 'animate-spin' : ''} />
                      <span>{deepScanning ? 'Deep scanning… (5 pages)' : 'Deep scan: +5 pages'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-zinc-800/80 bg-zinc-900/60 flex items-center justify-between text-xs text-zinc-400 shrink-0">
          <div className="flex items-center gap-2">
            <ShieldCheck size={15} className="text-emerald-400" />
            <span>
              Connected to Amazon Associates: <strong>{statusInfo?.associateTag || 'saurav80600-20'}</strong>.
              All product links auto-tagged with active tracking credentials.
            </span>
          </div>

          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg font-semibold transition-all cursor-pointer"
          >
            Close
          </button>
        </div>
      </motion.div>

      {/* Credentials Configuration Modal */}
      <AnimatePresence>
        {showConfigModal && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-lg bg-zinc-900 border border-zinc-700 rounded-2xl p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                <div className="flex items-center gap-2">
                  <Key size={18} className="text-amber-400" />
                  <h3 className="font-bold text-white text-base">Amazon Creators API Credentials</h3>
                </div>
                <button
                  onClick={() => setShowConfigModal(false)}
                  className="p-1.5 text-zinc-400 hover:text-white rounded-lg cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <p className="text-xs text-zinc-400">
                These credentials authenticate with Amazon OAuth 2.0 (LWA) and the Amazon Creators API to search products and generate authentic commission links.
              </p>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="text-zinc-300 font-semibold block mb-1">Application Name</label>
                  <input
                    type="text"
                    value={editCreds.appName}
                    onChange={(e) => setEditCreds({ ...editCreds, appName: e.target.value })}
                    className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-xl text-white outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-zinc-300 font-semibold block mb-1">Store / Affiliate Tag</label>
                    <input
                      type="text"
                      value={editCreds.associateTag}
                      onChange={(e) => setEditCreds({ ...editCreds, associateTag: e.target.value })}
                      className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-xl text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-zinc-300 font-semibold block mb-1">API Version</label>
                    <input
                      type="text"
                      value={editCreds.version}
                      onChange={(e) => setEditCreds({ ...editCreds, version: e.target.value })}
                      className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-xl text-white outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-zinc-300 font-semibold block mb-1">Credential ID (Client ID)</label>
                  <input
                    type="text"
                    value={editCreds.clientId}
                    onChange={(e) => setEditCreds({ ...editCreds, clientId: e.target.value })}
                    className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-xl text-white font-mono text-[11px] outline-none"
                  />
                </div>

                <div>
                  <label className="text-zinc-300 font-semibold block mb-1">Secret (Client Secret)</label>
                  <input
                    type="password"
                    value={editCreds.clientSecret}
                    onChange={(e) => setEditCreds({ ...editCreds, clientSecret: e.target.value })}
                    className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-xl text-white font-mono text-[11px] outline-none"
                  />
                </div>
              </div>

              {verifyMessage && (
                <div
                  className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
                    verifyMessage.success
                      ? 'bg-emerald-950/40 text-emerald-300 border border-emerald-500/30'
                      : 'bg-red-950/40 text-red-300 border border-red-500/30'
                  }`}
                >
                  {verifyMessage.success ? <Check size={16} /> : <AlertCircle size={16} />}
                  <span>{verifyMessage.text}</span>
                </div>
              )}

              <div className="pt-3 border-t border-zinc-800 flex items-center justify-end gap-2">
                <button
                  onClick={() => setShowConfigModal(false)}
                  className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-white rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveCredentials}
                  disabled={verifyingCreds}
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold rounded-xl text-xs flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {verifyingCreds ? <RefreshCw size={14} className="animate-spin" /> : <Check size={14} />}
                  <span>{verifyingCreds ? 'Verifying...' : 'Save & Verify'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Instant Notification Toast */}
      <AnimatePresence>
        {modalToast && (
          <motion.div
            initial={{ opacity: 0, y: 30, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            role="status"
            data-testid="discovery-toast"
            className={`fixed bottom-16 right-8 z-[70] px-4 py-3 bg-zinc-900/95 border text-white rounded-2xl shadow-2xl backdrop-blur-xl flex items-center gap-3 ${modalToast.type === 'error' ? 'border-red-500/60' : modalToast.type === 'info' ? 'border-amber-500/50' : 'border-emerald-500/50'}`}
            style={{ boxShadow: '0 15px 35px -5px rgba(0, 0, 0, 0.8), 0 0 15px rgba(16, 185, 129, 0.2)' }}
          >
            <div className="p-1.5 bg-emerald-500/20 text-emerald-400 rounded-lg">
              <Check size={16} />
            </div>
            <span className="text-xs font-bold text-zinc-100">{modalToast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
