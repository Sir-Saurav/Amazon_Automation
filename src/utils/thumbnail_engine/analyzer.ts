export interface VideoAnalysis {
  productTitle: string;
  shortSubject: string; // e.g. "Gaming Laptop", "Wireless Earbuds"
  category: 'tech' | 'home' | 'audio' | 'pc' | 'mobile' | 'general';
  priceText?: string;
  hasDiscount: boolean;
  emotionalAngle: 'curiosity' | 'comparison' | 'value' | 'verdict' | 'hype';
  primaryHighlight: string; // Key spec or hook point
}

/**
 * Clean product title to extract a short, punchy subject noun (2-4 words).
 */
export function extractShortSubject(title: string): string {
  if (!title) return 'PRODUCT REVIEW';
  
  // Remove brand prefix noise or model trailing strings if overly long
  const cleaned = title
    .replace(/^(?:Amazon\.(?:com|in|co\.uk|ca|de|fr|es|it|com\.au)|Amazon):\s*/i, '')
    .replace(/\bAmazon\.(?:com|in|co\.uk|ca|de|fr|es|it|com\.au)\b/gi, '')
    .replace(/\bAmazon\b/gi, '')
    .replace(/\.\s*(?:Key Highlights|Product Details|Hardware Specs|Verified Owner Feedback).*$/gi, '')
    .replace(/^\[.*?\]\s*/, '')
    .replace(/\(.*?\)/g, '')
    .replace(/-(?:with|for|and|in|on).*$/i, '')
    .replace(/,\s*.*$/, '')
    .trim();

  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length <= 3) return words.join(' ').toUpperCase();

  // Pick top 3 meaningful words (ignoring common fillers)
  const fillers = new Set(['THE', 'A', 'AN', 'WITH', 'FOR', 'AND', 'OR', 'NEW', 'UPGRADED', '2026', '2025', 'SERIES']);
  const meaningful = words.filter(w => !fillers.has(w.toUpperCase()));
  
  return (meaningful.slice(0, 3).join(' ') || words.slice(0, 3).join(' ')).toUpperCase();
}

/**
 * Analyzes video parameters to determine content theme and emotional hook strategy.
 */
export function analyzeVideoContent(params: {
  productTitle: string;
  description?: string;
  script?: string;
  price?: string;
}): VideoAnalysis {
  const { productTitle, description = '', script = '', price } = params;
  const combinedText = `${productTitle} ${description} ${script}`.toLowerCase();

  // Category detection
  let category: VideoAnalysis['category'] = 'general';
  if (/laptop|pc|desktop|rtx|gpu|cpu|monitor|keyboard|mouse|ram|nvme/i.test(combinedText)) {
    category = 'pc';
  } else if (/phone|smartphone|iphone|galaxy|android|tablet|ipad/i.test(combinedText)) {
    category = 'mobile';
  } else if (/earbuds|headphone|speaker|soundbar|audio|dac|mic/i.test(combinedText)) {
    category = 'audio';
  } else if (/tv|camera|drone|smartwatch|gadget|charger|powerbank/i.test(combinedText)) {
    category = 'tech';
  } else if (/kitchen|cleaner|vacuum|lamp|desk|chair|home/i.test(combinedText)) {
    category = 'home';
  }

  // Emotional angle detection
  let emotionalAngle: VideoAnalysis['emotionalAngle'] = 'curiosity';
  if (/vs|versus|compare|better|alternative|switch|upgrade/i.test(combinedText)) {
    emotionalAngle = 'comparison';
  } else if (/deal|cheap|budget|save|under \$|worth|value|discount|price/i.test(combinedText)) {
    emotionalAngle = 'value';
  } else if (/dont buy|warning|stop|mistake|issue|problem|truth|verdict|review/i.test(combinedText)) {
    emotionalAngle = 'verdict';
  } else if (/insane|crazy|unbelievable|ultimate|best|top|must have|future/i.test(combinedText)) {
    emotionalAngle = 'hype';
  }

  // Extract primary highlight token (e.g. 4K, 120Hz, IPX5, 50dB, 100W)
  const specMatch = combinedText.match(/(\d+\s*(?:hz|gb|tb|mp|mah|w|ms|inch|"|mm|cm|fps|gbps|mbps|v|a|kg|lb|nits|lm|hrs?|sec|s|k|db))/i);
  const primaryHighlight = specMatch ? specMatch[1].toUpperCase() : 'TOP RATED';

  const shortSubject = extractShortSubject(productTitle);
  const hasDiscount = Boolean(price && (price.includes('%') || price.toLowerCase().includes('off') || combinedText.includes('sale')));

  return {
    productTitle,
    shortSubject,
    category,
    priceText: price,
    hasDiscount,
    emotionalAngle,
    primaryHighlight,
  };
}
