/**
 * Category forbidden terms configuration.
 * Any sentence describing a component or concept the category cannot have is
 * considered contamination and must be discarded and logged in Stage 0.
 */

export interface CategoryForbiddenConfig {
  forbiddenTerms: string[];
  allowIfInT1?: string[]; // Exceptions if explicitly listed in verified T1 hardware specs
}

export const CATEGORY_FORBIDDEN_TERMS: Record<string, CategoryForbiddenConfig> = {
  audio: {
    forbiddenTerms: [
      'screen',
      'display',
      'bezel',
      'keyboard',
      'touchpad',
      'trackpad',
      'webcam',
      'camera',
      'refresh rate',
      'ram',
      'gpu',
      'graphics',
      'turntable',
      'near-field',
      'studio monitor',
      'bass reflex',
      'tabletop mount',
      'desktop',
    ],
  },
  smart_speaker: {
    forbiddenTerms: [
      'screen',
      'display',
      'bezel',
      'keyboard',
      'touchpad',
      'trackpad',
      'webcam',
      'camera',
      'refresh rate',
      'turntable',
      'near-field',
      'studio monitor',
      'bass reflex',
      'tabletop mount',
      'desktop',
    ],
  },
  wearable: {
    forbiddenTerms: [
      'turntable',
      'subwoofer',
      'hdmi',
      'dishwasher',
      'microwave',
      'keyboard',
      'touchpad',
      'trackpad',
      'webcam',
      'fan',
    ],
  },
  home_kitchen: {
    forbiddenTerms: [
      'screen',
      'display',
      'keyboard',
      'hdmi',
      'webcam',
      'touchpad',
      'refresh rate',
      'gpu',
    ],
  },
  power: {
    forbiddenTerms: [
      'screen',
      'display',
      'keyboard',
      'speaker',
      'subwoofer',
      'webcam',
      'camera',
      'touchpad',
    ],
  },
  networking: {
    forbiddenTerms: [
      'subwoofer',
      'speaker',
      'turntable',
      'touchpad',
      'keyboard',
      'camera',
      'screen',
    ],
  },
  tv_display: {
    forbiddenTerms: [
      'turntable',
      'dishwasher',
      'microwave',
      'trackpad',
      'keyboard',
    ],
  },
  computing: {
    forbiddenTerms: [
      'dishwasher',
      'microwave',
      'turntable',
      'subwoofer',
    ],
  },
};

export function getForbiddenTermsForCategory(category: string, titleAndBreadcrumb: string = ''): string[] {
  const normCat = (category || '').toLowerCase();
  const lowerContext = titleAndBreadcrumb.toLowerCase();

  // If it's a smart speaker, merge audio and smart_speaker forbidden lists
  if (
    normCat === 'audio' &&
    (/\b(smart\s*speaker|wireless\s*speaker|home\s*speaker|bluetooth\s*speaker)\b/i.test(lowerContext) ||
      lowerContext.includes('smart speaker'))
  ) {
    const set = new Set([
      ...(CATEGORY_FORBIDDEN_TERMS.audio?.forbiddenTerms || []),
      ...(CATEGORY_FORBIDDEN_TERMS.smart_speaker?.forbiddenTerms || []),
    ]);
    return Array.from(set);
  }

  return CATEGORY_FORBIDDEN_TERMS[normCat]?.forbiddenTerms || CATEGORY_FORBIDDEN_TERMS.audio.forbiddenTerms;
}
