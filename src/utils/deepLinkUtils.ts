/**
 * Amazon Mobile App Deep-Linking & Smart Redirect Utilities
 * 
 * Enables seamless routing:
 * - Mobile Phones (Android/iOS) with Amazon App -> Opens directly in Amazon Shopping App
 * - Mobile Phones without Amazon App -> Falls back to mobile browser
 * - Laptops / Desktops (Windows/Mac/Linux) -> Opens directly in standard desktop browser
 */

export interface AmazonParsedUrl {
  asin: string | null;
  tag: string | null;
  domain: string; // e.g. 'amazon.com', 'amazon.in', 'amazon.co.uk'
  isAmazon: boolean;
  cleanUrl: string;
}

export interface AmazonDeepLinkResult {
  rawUrl: string;
  asin: string | null;
  tag: string | null;
  domain: string;
  desktopUrl: string;
  androidIntentUrl: string;
  iosDeepLinkUrl: string;
  smartRedirectUrl: string;
}

/**
 * Extract ASIN, affiliate tag, and domain from any Amazon URL or text.
 * Handles standard URLs, dp links, gp/product links, and query parameters.
 */
export function parseAmazonUrl(rawUrl: string): AmazonParsedUrl {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { asin: null, tag: null, domain: 'amazon.com', isAmazon: false, cleanUrl: '' };
  }

  const trimmed = rawUrl.trim();
  let urlObj: URL | null = null;
  
  try {
    const fullUrl = trimmed.startsWith('http://') || trimmed.startsWith('https://') 
      ? trimmed 
      : `https://${trimmed}`;
    urlObj = new URL(fullUrl);
  } catch {
    // If URL parsing fails, attempt regex extraction on the string
  }

  // Detect domain
  let domain = 'amazon.com';
  let isAmazon = false;

  if (urlObj) {
    const hostname = urlObj.hostname.toLowerCase().replace(/^www\./, '');
    if (hostname.startsWith('amazon.') || hostname.endsWith('.amazon.com') || hostname === 'amzn.to' || hostname === 'a.co') {
      isAmazon = true;
      if (hostname.startsWith('amazon.')) {
        domain = hostname;
      }
    }
  } else if (/amazon\.[a-z.]+|amzn\.to|a\.co/i.test(trimmed)) {
    isAmazon = true;
    const domMatch = trimmed.match(/amazon\.([a-z.]+)/i);
    if (domMatch) {
      domain = `amazon.${domMatch[1]}`;
    }
  }

  // Extract ASIN only from real product paths. Never treat amzn.to / a.co short codes
  // as ASINs — those codes are 7–10 chars and rewriting them drops letters and breaks the buy link.
  let asin: string | null = null;
  const hostForAsin = urlObj ? urlObj.hostname.toLowerCase().replace(/^www\./, '') : '';
  const isShortHost = hostForAsin === 'amzn.to' || hostForAsin === 'a.co';

  if (/^[A-Z0-9]{10}$/i.test(trimmed)) {
    asin = trimmed.toUpperCase();
    isAmazon = true;
  } else if (!isShortHost) {
    const asinPatterns = [
      /\/(?:dp|gp\/product|gp\/aw\/d|exec\/obidos\/asin|product)\/([A-Z0-9]{10})(?:[/?]|$)/i,
      /[?&]asin=([A-Z0-9]{10})(?:&|$)/i,
    ];

    const searchTarget = urlObj ? urlObj.pathname + urlObj.search : trimmed;
    for (const pattern of asinPatterns) {
      const match = searchTarget.match(pattern);
      if (match && match[1] && match[1].length === 10) {
        asin = match[1].toUpperCase();
        break;
      }
    }
  }

  // Extract affiliate tag
  let tag: string | null = null;
  if (urlObj) {
    tag = urlObj.searchParams.get('tag') || urlObj.searchParams.get('ascsubtag') || null;
  }
  if (!tag) {
    const tagMatch = trimmed.match(/[?&]tag=([a-zA-Z0-9_.-]+)/i);
    if (tagMatch) {
      tag = tagMatch[1];
    }
  }

  // Build clean canonical URL
  let cleanUrl = trimmed;
  if (asin) {
    cleanUrl = `https://www.${domain}/dp/${asin}${tag ? `?tag=${encodeURIComponent(tag)}` : ''}`;
  }

  return {
    asin,
    tag,
    domain,
    isAmazon,
    cleanUrl
  };
}

/**
 * Generate deep link URLs for all target platforms.
 */
export function buildAmazonDeepLinks(
  rawAffiliateLink: string, 
  customServerOrigin?: string
): AmazonDeepLinkResult {
  const parsed = parseAmazonUrl(rawAffiliateLink);
  const { asin, tag, domain } = parsed;

  const effectiveDomain = domain || 'amazon.com';
  const tagParam = tag ? `?tag=${encodeURIComponent(tag)}` : '';

  const hostLower = (() => {
    try {
      return new URL(rawAffiliateLink.startsWith('http') ? rawAffiliateLink : `https://${rawAffiliateLink}`).hostname.toLowerCase();
    } catch {
      return '';
    }
  })();
  const isShortOrAffiliate = (
    hostLower === 'amzn.to' ||
    hostLower === 'a.co' ||
    hostLower === 'amzn.eu' ||
    hostLower === 'amzn.in' ||
    hostLower === 'amzn.asia' ||
    hostLower.endsWith('.amzn.to') ||
    hostLower.endsWith('.a.co') ||
    /[?&](?:tag|linkCode|linkId|camp|creative)=/i.test(rawAffiliateLink)
  );

  // 1. Desktop URL: keep official short links and tagged affiliate URLs verbatim. Only canonicalize bare untagged ASINs.
  const desktopUrl = isShortOrAffiliate
    ? normalizeHttpsUrl(rawAffiliateLink)
    : (asin
      ? `https://www.${effectiveDomain}/dp/${asin}${tagParam}`
      : normalizeHttpsUrl(rawAffiliateLink) || rawAffiliateLink);

  // 2. Android Intent Scheme (Launches Amazon Shopping app package directly)
  // com.amazon.mShop.android.shopping
  const androidIntentUrl = asin
    ? `intent://www.${effectiveDomain}/dp/${asin}/${tagParam}#Intent;scheme=https;package=com.amazon.mShop.android.shopping;S.browser_fallback_url=${encodeURIComponent(desktopUrl)};end;`
    : `intent://${rawAffiliateLink.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.amazon.mShop.android.shopping;S.browser_fallback_url=${encodeURIComponent(rawAffiliateLink)};end;`;

  // 3. iOS Deep Link Scheme
  // com.amazon.mobile.shopping.web or amazon://
  const iosDeepLinkUrl = asin
    ? `com.amazon.mobile.shopping.web://www.${effectiveDomain}/dp/${asin}${tagParam}`
    : `com.amazon.mobile.shopping.web://${rawAffiliateLink.replace(/^https?:\/\//, '')}`;

  // Check if an origin is a local loopback/private network that cannot be reached by external mobile devices
  const isLocalOrigin = (urlStr: string) => {
    try {
      const parsed = new URL(urlStr);
      const h = parsed.hostname.toLowerCase();
      return h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0' || h.startsWith('192.168.') || h.startsWith('10.') || /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(h);
    } catch {
      return true;
    }
  };

  // 4. Smart Redirect URL (Server bridge that detects device and routes accordingly)
  // Only use smart redirect bridge if a public customServerOrigin is provided or window is on a public domain
  const configuredOrigin = customServerOrigin || (typeof localStorage !== 'undefined' ? localStorage.getItem('customDeepLinkOrigin') : '') || '';
  const currentOrigin = configuredOrigin || (typeof window !== 'undefined' ? window.location.origin : '');
  const isPublicDomain = currentOrigin && !isLocalOrigin(currentOrigin);

  let smartRedirectUrl = '';
  if (isPublicDomain) {
    if (asin) {
      const params = new URLSearchParams();
      params.set('asin', asin);
      if (tag) params.set('tag', tag);
      if (effectiveDomain !== 'amazon.com') params.set('domain', effectiveDomain);
      if (rawAffiliateLink.startsWith('http')) params.set('url', rawAffiliateLink);
      smartRedirectUrl = `${currentOrigin}/open?${params.toString()}`;
    } else if (rawAffiliateLink) {
      smartRedirectUrl = `${currentOrigin}/open?url=${encodeURIComponent(rawAffiliateLink)}`;
    }
  }

  return {
    rawUrl: rawAffiliateLink,
    asin,
    tag,
    domain: effectiveDomain,
    desktopUrl,
    androidIntentUrl,
    iosDeepLinkUrl,
    smartRedirectUrl
  };
}

/**
 * Returns the best URL to embed in QR codes or descriptions for maximum conversion.
 * 
 * Rules:
 * 1. If a public bridge domain is configured, uses the smart redirect gateway URL.
 * 2. By default, returns the clean, canonical Amazon HTTPS URL (e.g. https://www.amazon.com/dp/ASIN?tag=YOURTAG).
 *    This has native Apple Universal Link and Android App Link support built-in:
 *    - On Mobile (iOS / Android): Tapping or scanning with camera directly opens the Amazon Shopping App.
 *    - On Desktop / Laptop: Opens directly in the web browser.
 *    - If no Amazon app is installed: Opens seamlessly in mobile Safari/Chrome.
 * 3. Preserves official Amazon short links (amzn.to / a.co) which also carry universal deep link tags.
 */
export function getOptimizedAffiliateLink(
  affiliateLink: string,
  _preferSmartBridge: boolean = true,
  _customOrigin?: string
): string {
  if (!affiliateLink) return '';
  const safe = getYouTubeSafeAffiliateLink(affiliateLink);
  // Shorter URL = fewer QR modules = faster, more reliable phone scans. Keep the product, the
  // owner's tag and Amazon's own tracking params; drop page-navigation junk (pd_rd_*, content-id…).
  try {
    const u = new URL(safe);
    const asin = parseAmazonUrl(safe).asin;
    if (u.hostname.replace(/^www\./, '') === 'amazon.com' && asin) {
      const q = new URLSearchParams();
      for (const k of ['tag', 'linkCode', 'linkId', 'ascsubtag', 'th', 'psc']) {
        const v = u.searchParams.get(k);
        if (v) q.set(k, v);
      }
      return `https://www.amazon.com/dp/${asin}?${q.toString()}`;
    }
  } catch { /* fall through */ }
  return safe;
  // QR codes point at the same product and tag as the description and pinned comment: the direct
  // https Amazon URL. The /open bridge is deliberately NOT used: an intermediate page that forwards
  // automatically is an Amazon "Redirecting Link" (no commission, policy violation).
  // The plain https link already opens the Amazon app on iOS/Android via Universal/App Links.
}

/** The owner's Amazon.com Associates tracking ID. Purchases are credited to this tag. */
export const OWN_ASSOCIATE_TAG = 'saurav80600-20';

/** Trim wrappers and guarantee https:// so YouTube can auto-link the full URL. */
export function normalizeHttpsUrl(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let url = raw.trim().replace(/^[\s<["'`(]+/, '');
  while (/[\s>\]"'`)\.,;:!?]$/.test(url)) {
    url = url.replace(/[\s>\]"'`)\.,;:!?]+$/, '');
  }
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) {
    url = `https://${url.replace(/^\/+/, '')}`;
  }
  url = url.replace(/^http:\/\//i, 'https://');
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) return '';
    return parsed.href;
  } catch {
    return url;
  }
}

/**
 * URL to paste in YouTube descriptions and pinned comments.
 * Must be a complete https URL on its own line. Never rewrite amzn.to / a.co / amzn.eu
 * short codes, never truncate query parameters (like tag, linkCode, linkId, etc.).
 */
export function getYouTubeSafeAffiliateLink(raw: string, fallbackTag: string = OWN_ASSOCIATE_TAG): string {
  const url = normalizeHttpsUrl(raw);
  if (!url) return '';
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

    // 1. Official Amazon short domains or popular link shorteners:
    // MUST be preserved 100% verbatim — never rewrite or drop characters!
    const isShortLink = (
      host === 'amzn.to' ||
      host === 'a.co' ||
      host === 'amzn.eu' ||
      host === 'amzn.in' ||
      host === 'amzn.asia' ||
      host.endsWith('.amzn.to') ||
      host.endsWith('.a.co') ||
      host === 'geni.us' ||
      host === 'bit.ly' ||
      host === 'dub.sh' ||
      host === 'tinyurl.com'
    );
    if (isShortLink) {
      return parsed.href;
    }

    // 2. Amazon domain:
    if (host.includes('amazon.')) {
      // amazon.com: the link must carry the owner's tag. Missing → add it. Someone else's tag
      // (e.g. a URL copied from another site) → replace it, otherwise that person earns the commission.
      // All other parameters (linkCode, linkId, th, psc…) are kept verbatim.
      // Other marketplaces (amazon.in, .co.uk…) need that country's own tracking ID, so they are left as-is.
      if (host === 'amazon.com' && fallbackTag) {
        const existing = parsed.searchParams.get('tag');
        if (existing !== fallbackTag) {
          if (existing) console.warn(`[affiliate] Replaced foreign tag "${existing}" with "${fallbackTag}" on ${host}`);
          parsed.searchParams.set('tag', fallbackTag);
        }
      }
      return parsed.href;
    }

    // 3. Any other retailer, manufacturer, or affiliate link:
    return parsed.href;
  } catch {
    return url;
  }
}

export function buildYouTubeDescriptionLinkBlock(affiliateLink?: string, alibabaLink?: string): string {
  const lines: string[] = [];
  const primary = affiliateLink ? getYouTubeSafeAffiliateLink(affiliateLink) : '';
  if (primary) {
    const isAmazon = /amazon\.|amzn\.|a\.co/i.test(primary);
    lines.push(isAmazon ? '🛒 Direct Buy Link (Amazon):' : '🛒 Direct Buy Link:');
    lines.push(primary);
  }
  const ali = alibabaLink ? normalizeHttpsUrl(alibabaLink) : '';
  if (ali) {
    if (lines.length) lines.push('');
    lines.push('🛒 Direct Buy Link (Alibaba / Global):');
    lines.push(ali);
  }
  return lines.join('\n');
}

/** Insert chapters after the buy-link block so the https URL stays intact, isolated and clickable on YouTube. */
export function insertChaptersAfterBuyLinks(description: string, chapters: string): string {
  if (!chapters || !chapters.trim()) return description;
  // A second, AI-written timestamp list (or a stray "0:00") makes YouTube pick the wrong set or none.
  const normalizedDesc = description.replace(/\r\n/g, '\n')
    .split('\n')
    .filter(l => !/^\s*[\-\u2022*]?\s*\(?\d{1,2}:\d{2}(?::\d{2})?\)?\s*[-\u2013\u2014:|]?\s+\S/.test(l))
    .join('\n')
    .replace(/\n*(?:\u{1F4CC}\s*)?(?:Chapters|Timestamps)\s*:?\s*(?=\n\n|$)/giu, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const normalizedChapters = chapters.replace(/\r\n/g, '\n').trim();

  const lines = normalizedDesc.split('\n');
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  while (i < lines.length) {
    const line = lines[i];
    const next = lines[i + 1] || '';
    if (/direct buy|amazon|alibaba|best price/i.test(line) && /^https?:\/\//i.test(next.trim())) {
      i += 2;
      while (i < lines.length && !lines[i].trim()) i++;
      continue;
    }
    if (/^https?:\/\//i.test(line.trim())) {
      i += 1;
      while (i < lines.length && !lines[i].trim()) i++;
      continue;
    }
    break;
  }

  const top = lines.slice(0, i).join('\n').trimEnd();
  const rest = lines.slice(i).join('\n').replace(/^\n+/, '');
  if (!top) return `${normalizedDesc}\n\n📌 Chapters:\n${normalizedChapters}`;
  return `${top}\n\n📌 Chapters:\n${normalizedChapters}${rest ? `\n\n${rest}` : ''}`;
}

