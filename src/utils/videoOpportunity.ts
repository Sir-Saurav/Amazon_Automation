/**
 * Video Opportunity Score (2026-11-20): "which product should we film next to make the most sales?"
 *
 * Built only from real signals (no invented ratings or unit sales):
 *   YT demand   30%  YouTube search autocomplete for the brand + model (youtubeDemand.ts): do people SEARCH it?
 *   Demand      26%  overall best-seller rank (websiteSalesRank) — lower = more units sold now
 *   Leadership   8%  rank inside its own category (#3 in Monitors sells itself in a hook)
 *   Earnings    15%  estimated commission per sale (price × category rate)
 *   Price fit    8%  inside the category's review-video sweet spot (people research before buying)
 *   Urgency      5%  live deal / % off — gives the video a reason to buy today
 *   Trust        5%  recognised brand — converts better than unknown sellers
 *   Readiness    3%  enough bullets and images to make a grounded script and a full video
 *
 * When YouTube demand is not known yet (check pending or failed) the other seven are re-normalised to
 * 100%, so the score stays comparable. Zero YouTube demand → tier "skip" with
 * `skip: 'no YouTube search demand'`: Amazon sales alone got 0–10 views per video.
 *
 * The result is a 1-99 score, a tier and plain-English reasons, so the batch can be planned ahead.
 */

export interface OpportunityInput {
  websiteSalesRank?: number;
  categoryRank?: number;
  categoryName?: string;
  price: number;              // 0 = unknown
  commissionRate: number;     // e.g. 0.025
  discountPercent?: number;
  dealBadge?: string;
  brand?: string;
  title: string;
  featureCount: number;
  imageCount: number;
  sweetSpot?: [number, number];
  /** 0–100 from youtubeDemand.ts; undefined/null = not checked yet. */
  youtubeDemand?: number | null;
  /** Plain-English demand line, e.g. 'Searched a lot on YouTube ("jbl charge 6")'. */
  youtubeDemandLabel?: string;
}

export interface VideoOpportunity {
  score: number;                       // 1-99
  tier: 'film_first' | 'strong' | 'maybe' | 'skip';
  tierLabel: string;
  estCommission: number;               // $ per sale (0 when price unknown)
  reasons: string[];                   // why it is (or isn't) worth a video
  parts: Record<'demand' | 'leadership' | 'earnings' | 'priceFit' | 'urgency' | 'trust' | 'readiness', number> & { youtubeDemand: number | null };
  /** Set when the product should not get a video at all, e.g. 'no YouTube search demand'. */
  skip?: string;
}

const WEIGHTS = { youtubeDemand: 0.30, demand: 0.26, leadership: 0.08, earnings: 0.15, priceFit: 0.08, urgency: 0.05, trust: 0.05, readiness: 0.03 };

const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

/** Brands shoppers already trust in computers/electronics (conversion signal, not a quality claim). */
const TRUSTED_BRANDS = /\b(apple|samsung|dell|alienware|hp|lenovo|asus|rog|acer|msi|microsoft|surface|razer|lg|gigabyte|aorus|sony|logitech|corsair|steelseries|hyperx|turtle beach|nzxt|lian li|cooler master|be quiet|noctua|thermaltake|crucial|kingston|sandisk|western digital|wd|seagate|lexar|sk hynix|intel|amd|nvidia|zotac|pny|evga|sapphire|xfx|tp-link|netgear|eero|google|amazon|ubiquiti|linksys|synology|qnap|anker|ugreen|belkin|canon|epson|brother|xerox|benq|viewsonic|aoc|philips|sceptre|koorui|beelink|minisforum|gmktec|skytech|cyberpowerpc|ibuypower|elgato|blue yeti|rode|jbl|bose|bambu|creality|kindle|fire|remarkable|boox|xiaomi|oneplus|norton|mcafee|bitdefender|turbotax|adobe|g\.skill|teamgroup|keychron|redragon|glorious|wacom|xp-pen|huion|amazon basics|apc|cyberpower|vivo|ergotron)\b/i;

export function computeVideoOpportunity(i: OpportunityInput): VideoOpportunity {
  const reasons: string[] = [];
  const estCommission = i.price > 0 ? +(i.price * i.commissionRate).toFixed(2) : 0;

  // Demand: #50 overall → 100, #500 → 85, #5k → 70, #50k → 55, #500k → 40.
  let demand: number;
  if (i.websiteSalesRank && i.websiteSalesRank > 0) {
    demand = clamp(100 - 15 * Math.log10(Math.max(1, i.websiteSalesRank) / 50));
    if (i.websiteSalesRank <= 100) reasons.push(`Top 100 seller on all of Amazon (#${i.websiteSalesRank})`);
    else if (i.websiteSalesRank <= 1000) reasons.push(`Top 1,000 seller on Amazon (#${i.websiteSalesRank.toLocaleString()})`);
    else if (i.websiteSalesRank <= 10000) reasons.push(`Strong demand: #${i.websiteSalesRank.toLocaleString()} across Amazon`);
    else if (i.websiteSalesRank > 200000) reasons.push(`Low demand right now (#${i.websiteSalesRank.toLocaleString()} overall)`);
  } else if (i.categoryRank && i.categoryRank > 0) {
    demand = clamp(85 - 15 * Math.log10(i.categoryRank));
  } else {
    demand = 15;
    reasons.push('No Amazon sales rank yet (unproven demand)');
  }

  // Category leadership
  const cr = i.categoryRank;
  const leadership = !cr ? 10 : cr <= 3 ? 100 : cr <= 10 ? 85 : cr <= 50 ? 65 : cr <= 200 ? 45 : cr <= 1000 ? 25 : 10;
  if (cr && cr <= 50 && i.categoryName) reasons.push(`#${cr} in ${i.categoryName}: a ready-made hook`);

  // Earnings per sale ($1 → 10, $10 → 36, $25 → 50, $50 → 60, $100 → 70, $300 → 87)
  const earnings = estCommission > 0 ? clamp(35 * Math.log10(1 + estCommission)) : 20;
  if (estCommission >= 25) reasons.push(`~$${estCommission.toFixed(0)} commission per sale`);
  else if (estCommission > 0 && estCommission < 1.5) reasons.push(`Small payout (~$${estCommission.toFixed(2)} per sale)`);

  // Price fit inside the category's research-before-buying band
  let priceFit = 40;
  if (i.price > 0 && i.sweetSpot) {
    const [lo, hi] = i.sweetSpot;
    if (i.price >= lo && i.price <= hi) priceFit = 100;
    else if (i.price < lo) priceFit = clamp(100 * (i.price / lo));
    else priceFit = clamp(100 - 60 * Math.log10(i.price / hi) * 2);
    if (priceFit >= 100) reasons.push('Price in the sweet spot for review videos');
  } else if (i.price <= 0) {
    reasons.push('Price not shown by Amazon right now');
  }

  // Urgency
  const pct = i.discountPercent || 0;
  let urgency = pct >= 30 ? 100 : pct >= 20 ? 80 : pct >= 10 ? 60 : 0;
  if (i.dealBadge) urgency = Math.max(urgency, 70);
  if (pct >= 10) reasons.push(`${pct}% off today: urgency for the call to action`);
  else if (i.dealBadge) reasons.push(`${i.dealBadge}: urgency for the call to action`);

  // Trust
  const trusted = TRUSTED_BRANDS.test(`${i.brand || ''} ${i.title.split(/[,|]/)[0]}`);
  const trust = trusted ? 100 : 35;
  if (trusted && i.brand) reasons.push(`Trusted brand (${i.brand}) converts better`);
  if (!trusted) reasons.push('Lesser-known brand: viewers buy less readily');

  // Readiness for a grounded script + full video
  const readiness = clamp((Math.min(i.featureCount, 5) / 5) * 60 + (Math.min(i.imageCount, 5) / 5) * 40);
  if (i.featureCount < 3) reasons.push('Thin listing: few facts for the script');

  const base = { demand, leadership, earnings, priceFit, urgency, trust, readiness };
  const ytKnown = typeof i.youtubeDemand === 'number' && isFinite(i.youtubeDemand);
  const yt = ytKnown ? clamp(i.youtubeDemand as number) : null;
  let raw = 0, weightSum = 0;
  for (const k of Object.keys(base) as Array<keyof typeof base>) { raw += base[k] * WEIGHTS[k]; weightSum += WEIGHTS[k]; }
  if (yt !== null) { raw += yt * WEIGHTS.youtubeDemand; weightSum += WEIGHTS.youtubeDemand; }
  raw /= weightSum;
  let skip: string | undefined;
  if (yt === 0) {
    skip = 'no YouTube search demand';
    raw = Math.min(raw, 40);
    reasons.unshift(i.youtubeDemandLabel || 'Nobody searches YouTube for this name: videos get 0–10 views');
  } else if (yt !== null) {
    if (yt >= 70) reasons.unshift(i.youtubeDemandLabel || 'Searched a lot on YouTube');
    else if (yt < 40) reasons.unshift(i.youtubeDemandLabel || 'Few YouTube searches: expect low views');
    else reasons.push(i.youtubeDemandLabel || 'Some YouTube searches');
  }
  const parts = { ...base, youtubeDemand: yt };
  const score = Math.max(1, Math.min(99, Math.round(raw)));
  let tier: VideoOpportunity['tier'] = skip ? 'skip' : score >= 75 ? 'film_first' : score >= 62 ? 'strong' : score >= 48 ? 'maybe' : 'skip';
  // A video costs the same to make whatever the price, so "film first" needs a payout worth it:
  // under ~$3 per sale a hot seller is still only a "strong pick" (good for Shorts / bundles).
  if (tier === 'film_first' && estCommission > 0 && estCommission < 3) {
    tier = 'strong';
    reasons.unshift('Hot seller but small payout: better as a Short or in a roundup');
  }
  const tierLabel = skip ? '🚫 No YouTube searches' : tier === 'film_first' ? '🎬 Film first' : tier === 'strong' ? '✅ Strong pick' : tier === 'maybe' ? '🟡 Maybe' : '⏸ Low priority';
  for (const k of Object.keys(base) as Array<keyof typeof base>) parts[k] = Math.round(parts[k]);
  return { score, tier, tierLabel, estCommission, reasons: reasons.slice(0, 5), parts, ...(skip ? { skip } : {}) };
}
