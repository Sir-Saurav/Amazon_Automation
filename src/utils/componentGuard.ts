/**
 * Component guard (2026-12-11).
 *
 * Code check that removes sentences talking about parts or specs the listing never mentions:
 * "16GB of RAM" in a keyboard review, "set it up in the app" for an amplifier, "65W fast charging"
 * when the listing says 30W. Free AI models borrow these from other product types; deleting the
 * sentence is safer than shipping a false claim. No AI calls, runs in milliseconds.
 */

interface Term { name: string; script: RegExp; evidence: RegExp }

/** Each term: how the script mentions it, and what in the listing counts as support. */
const TERMS: Term[] = [
  { name: 'RAM', script: /\bRAM\b|\b(?:LP)?DDR\d\w*\b|\b\d+\s?GB (?:of )?(?:memory|unified memory)\b/, evidence: /\b(ram|memory|ddr\d|lpddr)/i },
  { name: 'processor', script: /\b(processor|cpu|chipset)\b/i, evidence: /\b(processor|cpu|core|ryzen|intel|snapdragon|mediatek|apple m\d|m\d chip|chip|celeron|pentium|ghz|bionic|tensor|exynos|dimensity|helio|quad[- ]core|octa[- ]core)\b/i },
  { name: 'graphics', script: /\b(gpu|graphics card|graphics chip|integrated graphics|dedicated graphics)\b/i, evidence: /\b(gpu|graphics|rtx|gtx|radeon|iris|uhd graphics|arc|adreno|mali)\b/i },
  { name: 'SSD', script: /\b(ssd|solid[- ]state drive)\b/i, evidence: /\b(ssd|solid state|nvme)\b/i },
  { name: 'battery', script: /\b(battery|batteries|rechargeable|battery life|on a single charge|per charge|mah)\b/i, evidence: /\b(batter(?:y|ies)|rechargeable|mah|charge|charging|aa|aaa|runtime|playtime|hours? of (?:use|play|playback|battery|runtime)|cordless)\b/i },
  { name: 'screen', script: /\b(touchscreen|touch screen|refresh rate|nits|oled|ips panel|its (?:screen|display)|the (?:built-in )?(?:screen|display) (?:is|has|looks|shows|gets)|\d+(?:\.\d+)?[- ]?inch (?:screen|display|panel))\b/i, evidence: /\b(screen|display|touch|lcd|oled|ips|inch|monitor|hz|nits|panel)\b/i },
  { name: 'Bluetooth', script: /\bbluetooth\b/i, evidence: /\bbluetooth\b/i },
  { name: 'Wi-Fi', script: /\bwi-?fi\b/i, evidence: /\b(wi-?fi|wlan|802\.11)\b/i },
  { name: 'app', script: /\b(companion app|the app|an app|its app|app control|smartphone app|phone app|mobile app|in the app|via the app|through the app)\b/i, evidence: /\b(apps?|application|software)\b/i },
  { name: 'voice assistant', script: /\b(alexa|google assistant|siri|voice control|voice assistant|voice commands?)\b/i, evidence: /\b(alexa|google assistant|google home|siri|voice)\b/i },
  { name: 'noise cancelling', script: /\b(noise[- ]cancell?(?:ing|ation)|anc)\b/i, evidence: /\b(noise[- ]cancell?(?:ing|ation)|anc|enc|noise reduction)\b/i },
  { name: 'water resistance', script: /\b(waterproof|water[- ]resistant|water resistance|ip[x\d]\d|splash[- ]?proof|sweat[- ]?proof)\b/i, evidence: /\b(waterproof|water[- ]resistan\w*|ip[x\d]\d|splash|sweat)\b/i },
  { name: 'fast charging', script: /\b(fast[- ]charg\w*|quick[- ]charg\w*|rapid[- ]charg\w*)\b/i, evidence: /\b(fast|quick|rapid|pd|power delivery|turbo)\b/i },
  { name: 'USB-C', script: /\b(usb[- ]?c|type[- ]?c)\b/i, evidence: /\b(usb[- ]?c|type[- ]?c|thunderbolt)\b/i },
  { name: 'HDMI', script: /\bhdmi\b/i, evidence: /\bhdmi\b/i },
  { name: 'camera', script: /\b(webcam|built-in camera|its camera|front camera|rear camera|megapixels?)\b/i, evidence: /\b(camera|webcam|mp|megapixels?|cam)\b/i },
  { name: 'microphone', script: /\b(microphones?|mics?)\b/i, evidence: /\b(mics?|microphones?|calls?|enc|voice)\b/i },
  { name: 'backlight', script: /\b(backlit|backlight\w*|rgb)\b/i, evidence: /\b(backlit|backlight\w*|rgb|led|light(?:s|ing)?)\b/i },
  { name: 'warranty', script: /\bwarranty\b/i, evidence: /\b(warranty|guarantee)\b/i },
  { name: 'wireless', script: /\b(wireless|cordless|cable[- ]free)\b/i, evidence: /\b(wireless|cordless|bluetooth|2\.4 ?g(?:hz)?|wi-?fi|rf|receiver)\b/i },
  { name: 'subwoofer', script: /\bsubwoofer\b/i, evidence: /\bsubwoofer\b/i },
  { name: 'remote', script: /\b(remote control|the remote|included remote|its remote)\b/i, evidence: /\bremote\b/i },
  { name: 'GPS', script: /\bgps\b/i, evidence: /\bgps\b/i },
  { name: 'phono input', script: /\bphono\b|\bturntable plugs? (?:straight|directly)\b/i, evidence: /\bphono\b/i },
  { name: 'optical input', script: /\b(optical|toslink|coaxial)\b/i, evidence: /\b(optical|toslink|coaxial|spdif)\b/i },
  { name: 'touchscreen', script: /\btouch ?screen\b/i, evidence: /\btouch ?screen|touch display|touch panel\b/i },
];

// Number + unit claims. Canonical unit families so "65W" and "65 watts" match.
const UNIT_RE = /(\d+(?:\.\d+)?)\s*-?\s*(tb|gb|mb|ghz|mhz|hz|kw|w(?![a-z])|watts?|mah|wh|db|nits?|mp|megapixels?|fps|mbps|gbps|ms|mm|cm|inch(?:es)?|in(?![a-z]|\s*-?\s*1\b)|"|”|lbs?|pounds?|oz|ounces?|kg|v(?![a-z])|volts?|k(?![a-z])|%|hours?|hrs?|h(?![a-z])|days?|weeks?|months?)/gi;

function canonUnit(u: string): string {
  const x = u.toLowerCase();
  if (/^(w|watts?)$/.test(x)) return 'w';
  if (/^(inch(?:es)?|in|"|”)$/.test(x)) return 'in';
  if (/^(lbs?|pounds?)$/.test(x)) return 'lb';
  if (/^(oz|ounces?)$/.test(x)) return 'oz';
  if (/^(v|volts?)$/.test(x)) return 'v';
  if (/^(mp|megapixels?)$/.test(x)) return 'mp';
  if (/^nits?$/.test(x)) return 'nits';
  if (/^(hours?|hrs?|h)$/.test(x)) return 'h';
  if (/^days?$/.test(x)) return 'day';
  if (/^weeks?$/.test(x)) return 'week';
  if (/^months?$/.test(x)) return 'month';
  return x;
}

function quantities(text: string): Array<{ n: number; u: string; raw: string }> {
  const out: Array<{ n: number; u: string; raw: string }> = [];
  UNIT_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = UNIT_RE.exec(text)) !== null) out.push({ n: parseFloat(m[1]), u: canonUnit(m[2]), raw: m[0] });
  return out;
}

const BATTERY_CONTEXT = /\b(battery|lasts?|last up to|playback|playtime|runtime|charge|on a single|listening|use time|standby)\b/i;

function sentencesOf(text: string): string[] {
  return String(text || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);
}

/** Why a sentence is unsupported by the listing, or null if it is fine. */
export function ungroundedReason(sentence: string, evidence: string): string | null {
  for (const t of TERMS) {
    if (t.script.test(sentence) && !t.evidence.test(evidence)) return `mentions ${t.name}, which the listing never mentions`;
  }
  const ev = quantities(evidence);
  // "Skip it if you need 4K" / "if you want more than 16GB" describe the viewer's need, not the product.
  const hypothetical = /\b(skip it if|if you need|if you want|if you're looking for|looking for)\b/i.test(sentence);
  for (const q of hypothetical ? [] : quantities(sentence)) {
    // Hours only count as a claim when the sentence is about battery/runtime ("a 3-hour flight" is a scene).
    if (["h", "day", "week", "month"].includes(q.u) && !BATTERY_CONTEXT.test(sentence)) continue;
    // Percent: allow round scene phrases ("100% of the time", "5% battery"); police statistics ("48% of people").
    if (q.u === '%' && !/\d\s*(?:%|percent)\s+of\s+(?:people|users|buyers|owners|customers|americans|adults|households|students|reviewers)/i.test(sentence)) continue;
    if (!ev.some((e) => e.u === q.u && Math.abs(e.n - q.n) < 1e-6)) return `says "${q.raw.trim()}", which is not in the listing`;
  }
  return null;
}

/**
 * Remove sentences that claim parts or numbers the listing does not support. The closing
 * (disclosure + CTA) is never touched. Logs every removal.
 */
/** "6.8\"D x 10.89\"W x 7.43\"H" or "7.87 x 7.09 x 1.57 inches": dull to hear, never sells. */
const DIMENSION_LIST = /\d+(?:\.\d+)?\s*(?:["”]|in(?:ch(?:es)?)?|cm|mm)?\s*[DWHL]?\s*(?:x|×|by)\s*\d+(?:\.\d+)?\s*(?:["”]|in(?:ch(?:es)?)?|cm|mm)?\s*[DWHL]?\s*(?:x|×|by)\s*\d/i;

export function dropUngroundedComponentSentences<T extends { section: string; text: string }>(sections: T[], evidence: string, label = ''): T[] {
  const dropped: string[] = [];
  const out = sections.map((s) => {
    if (/closing/i.test(s.section)) return s;
    const kept = sentencesOf(s.text).filter((x) => {
      const why = ungroundedReason(x, evidence) || (DIMENSION_LIST.test(x) ? 'reads box dimensions as a list of numbers' : null);
      if (why) dropped.push(`[${s.section}] ${why}: "${x.slice(0, 90)}"`);
      return !why;
    });
    return { ...s, text: kept.join(' ') };
  }).filter((s) => s.text.trim());
  if (dropped.length) console.warn(`[ComponentGuard] ${label.slice(0, 50)}: removed ${dropped.length} unsupported sentence(s):\n  ${dropped.join('\n  ')}`);
  return out;
}
