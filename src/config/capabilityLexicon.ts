/**
 * Capability lexicon (Phase 3.4) — replaces CAT_TERMS for grounding.
 *
 * Each term found in a generated sentence must be supported by the cited facts
 * (gate G2). A sentence containing "app" on a product whose listing never
 * mentions an app now fails, the same way "screen" on a bookshelf speaker did.
 */

export interface CapabilityGroup {
  terms: string[];
  synonyms?: Record<string, string>;
}

export const CAPABILITY_GROUPS: Record<string, CapabilityGroup> = {
  connectivity: {
    terms: [
      'app', 'companion app', 'smartphone', 'phone app', 'bluetooth', 'wifi', 'wi-fi',
      'wireless', 'smart', 'smart home', 'alexa', 'google assistant', 'siri',
      'voice control', 'voice assistant', 'cloud', 'firmware', 'ota', 'pairing',
      'nfc', 'zigbee', 'matter', 'remote', 'remote control', 'ir', '2.4ghz', '5ghz',
    ],
    synonyms: {
      'wi fi': 'wifi', 'wi-fi': 'wifi', 'wireless lan': 'wifi',
      'usb type c': 'usb-c', 'usb type-c': 'usb-c', 'type-c': 'usb-c', 'type c': 'usb-c',
      'phone application': 'app', 'mobile app': 'app', 'application': 'app',
      'voice assistant': 'voice assistant', 'smart phone': 'smartphone',
    },
  },
  display_ui: {
    terms: [
      'screen', 'display', 'touchscreen', 'lcd', 'oled', 'led display',
      'digital readout', 'indicator', 'led indicator', 'fuel gauge', 'buttons',
      'knob', 'dial', 'touch controls', 'digital display', 'status light',
    ],
    synonyms: {
      'touch screen': 'touchscreen', 'touch pad': 'touchpad', 'touch-pad': 'touchpad',
      'led screen': 'led display',
    },
  },
  power: {
    terms: [
      'battery', 'rechargeable', 'battery life', 'runtime', 'usb', 'usb-c', 'usb-a',
      'pd', 'power delivery', 'fast charging', 'rapid charging', 'quick charge',
      'simultaneous', 'sequential', 'wall mount', 'ac adapter', 'power supply',
      'solar', 'pass-through', 'auto shut-off', 'overcharge protection',
      'short circuit protection', 'temperature protection', 'thermal management',
      'cooling fan', 'fan', 'battery health monitoring', 'trickle charge',
      'battery indicator', 'charge time', 'charging', 'charger', 'cordless',
      'brushless', 'gauge',
    ],
    synonyms: {
      'fast charge': 'fast charging', 'rapid charge': 'rapid charging',
      'quick-charge': 'quick charge', 'usb type c': 'usb-c', 'type-c': 'usb-c',
      're-charges': 'rechargeable', 'power delivery': 'pd', 'over charging': 'overcharge protection',
    },
  },
  audio_video: {
    terms: [
      'bass', 'subwoofer', 'tweeter', 'woofer', 'amplifier', 'watts rms', 'peak power',
      'dsp', 'eq', 'equalizer', 'noise cancelling', 'anc', 'microphone', 'mic',
      'camera', 'webcam', 'resolution', 'refresh rate', 'hdr', 'viewing angle',
      'speakers', 'aux', 'rca', 'optical', 'coaxial', 'hdmi', 'phono', 'surround',
      'dolby atmos', 'dts', 'soundstage', 'bookshelf', 'sub bass',
    ],
    synonyms: {
      'noise canceling': 'noise cancelling', 'noise-cancelling': 'noise cancelling',
      'sub-woofer': 'subwoofer', 'tweeters': 'tweeter', 'woofers': 'woofer',
      'bass reflex': 'bass', 'bass response': 'bass',
    },
  },
  computing: {
    terms: [
      'processor', 'cpu', 'gpu', 'graphics', 'ram', 'memory', 'storage', 'ssd',
      'keyboard', 'backlit', 'touchpad', 'fingerprint', 'windows', 'operating system',
      'thunderbolt', 'webcam', 'motherboard', 'laptop',
    ],
    synonyms: {
      'hard drive': 'storage', 'solid state drive': 'ssd', 'system memory': 'ram',
    },
  },
  build_safety: {
    terms: [
      'waterproof', 'water resistant', 'ip rating', 'ipx', 'dustproof', 'shockproof',
      'drop tested', 'rugged', 'metal', 'aluminum', 'steel', 'plastic', 'fireproof',
      'flame retardant', 'ul listed', 'etl', 'ce', 'fcc', 'rohs', 'certified',
      'weatherproof', 'impact resistant', 'overmold', 'housing', 'durability',
    ],
    synonyms: {
      'water-resistant': 'water resistant', 'ip67': 'ip rating', 'ip65': 'ip rating',
      'ip54': 'ip rating', 'aluminium': 'aluminum', 'u l listed': 'ul listed',
    },
  },
  support: {
    terms: ['warranty', 'guarantee', 'lifetime', 'customer support', 'replacement', 'refund'],
  },
  appliance: {
    terms: [
      'dishwasher safe', 'bpa free', 'nonstick', 'timer', 'presets',
      'programmable', 'steam', 'auto shut off', 'temperature control',
    ],
    synonyms: {
      'dishwasher-safe': 'dishwasher safe', 'bpa-free': 'bpa free',
    },
  },
};

/** A cooling fan as a component — excludes people ("sports fan", "fan of", "fans love"). */
export const FAN_PART_RE = /\bfan\b(?!\s+of\b)(?<!\b(?:sports|movie|film|music|big|huge|true|die-hard|tech|gaming|anime|football|soccer|basketball|nba|nfl)\s+fan)(?!s?\s+(?:love|say|will|who|enjoy))/i;

/** Flat, synonym-normalized list of every capability term, longest first. */
export const ALL_CAPABILITY_TERMS: Array<{ term: string; group: string; re: RegExp }> = (() => {
  const entries: Array<{ term: string; group: string; re: RegExp }> = [];
  for (const [group, def] of Object.entries(CAPABILITY_GROUPS)) {
    for (const term of def.terms) {
      const esc = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Terms containing letters match case-insensitively with word boundaries;
      // symbol-ish terms (% etc.) are matched literally.
      let re = new RegExp(`(?<![a-z0-9])${esc}(?![a-z0-9])`, 'i');
      // "matter" is an everyday word ("facts that matter"); only the smart-home standard counts.
      if (term === 'matter') {
        re = /\bMatter(?:[- ](?:compatible|certified|enabled|support(?:ed)?|standard|protocol|devices?|over thread))|\b(?:with|via|supports?|over|and) Matter\b/;
      }
      // "fan" the cooling part, not "sports fan" / "a fan of" / "fans love it".
      if (term === 'fan') re = FAN_PART_RE;
      entries.push({ term, group, re });
    }
  }
  entries.sort((a, b) => b.term.length - a.term.length);
  return entries;
})();

/** Normalize synonym variants to the canonical term. */
export function normalizeCapabilityTerm(raw: string): string {
  const lower = raw.toLowerCase().trim();
  for (const def of Object.values(CAPABILITY_GROUPS)) {
    if (def.synonyms) {
      for (const [syn, canon] of Object.entries(def.synonyms)) {
        if (lower === syn || lower.includes(syn)) return canon;
      }
    }
  }
  return lower;
}

/**
 * Capability terms the product obviously has even when the listing never spells the word out:
 * a TV or monitor has a screen/display, "4K" is a resolution, "120Hz" is a refresh rate.
 * Lets the gates accept "the screen" on a TV while still rejecting it on a speaker.
 */
export function impliedCapabilityTerms(sourceText: string): Set<string> {
  const s = String(sourceText || '').toLowerCase();
  const out = new Set<string>();
  if (/\b(tv|tvs|television|monitor|laptop|notebook|chromebook|tablet|ipad|smartphone|oled|qled|mini[- ]?led|lcd|e-?reader|kindle|smartwatch)\b/.test(s)) {
    out.add('screen');
    out.add('display');
  }
  if (/\b(4k|8k|uhd|fhd|qhd|1080p|1440p|2160p|720p)\b/.test(s)) out.add('resolution');
  if (/\b\d{2,3}\s?hz\b/.test(s)) out.add('refresh rate');
  if (/\bhdr\d*\+?\b|\bdolby vision\b|\bhdr10\b/.test(s)) out.add('hdr');
  if (/\b(alexa|google assistant|bixby|siri|voice remote|hey google)\b/.test(s)) {
    out.add('voice control');
    out.add('voice assistant');
  }
  if (/\bsmart tv\b|\btizen\b|\bwebos\b|\bgoogle tv\b|\broku tv\b|\bfire tv\b/.test(s)) {
    out.add('smart');
    out.add('app');
    out.add('remote');
  }
  if (/\b(laptop|notebook|chromebook|computer|desktop|mini pc)\b/.test(s)) {
    out.add('processor');
    out.add('keyboard');
  }
  return out;
}

/** All capability terms present in a sentence (normalized, deduplicated). */
export function findCapabilityTerms(sentence: string): Array<{ term: string; group: string }> {
  const found: Array<{ term: string; group: string }> = [];
  const seen = new Set<string>();
  const normSentence = normalizeCapabilityTerm(sentence);
  for (const entry of ALL_CAPABILITY_TERMS) {
    if (!entry.re.test(sentence) && !entry.re.test(normSentence)) continue;
    const canon = normalizeCapabilityTerm(entry.term);
    if (seen.has(canon)) continue;
    seen.add(canon);
    found.push({ term: canon, group: entry.group });
  }
  return found;
}
