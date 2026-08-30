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

  // Extract ASIN (10-character alphanumeric ID)
  // Common Amazon URL patterns: /dp/B08N5WRWNW, /gp/product/B08N5WRWNW, /d/B08N5WRWNW, /ASIN/B08N5WRWNW, or standalone ASIN
  let asin: string | null = null;
  if (/^[A-Z0-9]{10}$/i.test(trimmed)) {
    asin = trimmed.toUpperCase();
    isAmazon = true;
  } else {
    const asinPatterns = [
      /(?:dp|gp\/product|d|product|asin)\/([A-Z0-9]{10})/i,
      /(?:\/|^)([A-Z0-9]{10})(?:\/|\?|$)/i,
      /[?&]asin=([A-Z0-9]{10})/i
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

  // 1. Desktop URL (Standard clean HTTPS URL)
  const desktopUrl = asin 
    ? `https://www.${effectiveDomain}/dp/${asin}${tagParam}`
    : rawAffiliateLink;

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
  preferSmartBridge: boolean = true,
  customOrigin?: string
): string {
  if (!affiliateLink) return '';

  const links = buildAmazonDeepLinks(affiliateLink, customOrigin);
  
  // If a public redirect bridge exists, use it
  if (preferSmartBridge && links.smartRedirectUrl) {
    return links.smartRedirectUrl;
  }

  // Otherwise, canonical desktop URL is the universal Amazon link (works on iOS App, Android App, and PC Web)
  return links.desktopUrl || affiliateLink;
}

