export interface ChannelBranding {
  id: string;
  name: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  fontFamily: string;
  badgeStyle: 'solid' | 'glass' | 'neon' | 'minimal';
  personality: 'tech' | 'gaming' | 'luxury' | 'deal_hunter' | 'review';
}

export interface ThumbnailEngineOptions {
  width: number;
  height: number;
  maxFileSizeMb: number;
  candidateCount: number;
  maxTextWords: number;
  mobilePreview: boolean;
  quality: number; // JPEG compression quality (e.g. 0.92)
}

export const DEFAULT_THUMBNAIL_OPTIONS: ThumbnailEngineOptions = {
  width: 1280,
  height: 720,
  maxFileSizeMb: 2,
  candidateCount: 3,
  maxTextWords: 6,
  mobilePreview: true,
  quality: 0.92,
};

export const CHANNEL_BRANDING_PROFILES: Record<string, ChannelBranding> = {
  'gadget-verse': {
    id: 'gadget-verse',
    name: 'Gadget Verse',
    primaryColor: '#3b82f6', // Electric Blue
    secondaryColor: '#1e1b4b',
    accentColor: '#fbbf24',
    fontFamily: '"Arial Black", Impact, sans-serif',
    badgeStyle: 'neon',
    personality: 'tech',
  },
  'tech-space': {
    id: 'tech-space',
    name: 'Tech space',
    primaryColor: '#8b5cf6', // Violet
    secondaryColor: '#0f172a',
    accentColor: '#22d3ee',
    fontFamily: '"Arial Black", Impact, sans-serif',
    badgeStyle: 'glass',
    personality: 'tech',
  },
  'gadget-bits': {
    id: 'gadget-bits',
    name: 'Gadget Bits',
    primaryColor: '#10b981', // Emerald
    secondaryColor: '#064e3b',
    accentColor: '#f59e0b',
    fontFamily: '"Arial Black", Impact, sans-serif',
    badgeStyle: 'solid',
    personality: 'deal_hunter',
  },
  'lyrics-tope': {
    id: 'lyrics-tope',
    name: 'Lyrics Tope',
    primaryColor: '#ec4899', // Pink
    secondaryColor: '#4c0519',
    accentColor: '#f43f5e',
    fontFamily: '"Arial Black", Impact, sans-serif',
    badgeStyle: 'neon',
    personality: 'gaming',
  },
  'gadget-adda': {
    id: 'gadget-adda',
    name: 'Gadget Adda',
    primaryColor: '#f97316', // Orange
    secondaryColor: '#451a03',
    accentColor: '#facc15',
    fontFamily: '"Arial Black", Impact, sans-serif',
    badgeStyle: 'solid',
    personality: 'review',
  },
  'tech-buddie': {
    id: 'tech-buddie',
    name: 'Tech Buddie',
    primaryColor: '#06b6d4', // Cyan
    secondaryColor: '#083344',
    accentColor: '#a855f7',
    fontFamily: '"Arial Black", Impact, sans-serif',
    badgeStyle: 'glass',
    personality: 'tech',
  },
  'tech-states': {
    id: 'tech-states',
    name: 'Tech states',
    primaryColor: '#6366f1', // Indigo
    secondaryColor: '#1e1b4b',
    accentColor: '#34d399',
    fontFamily: '"Arial Black", Impact, sans-serif',
    badgeStyle: 'minimal',
    personality: 'tech',
  },
  'gadget-labs': {
    id: 'gadget-labs',
    name: 'Gadget Labs',
    primaryColor: '#ef4444', // Red
    secondaryColor: '#450a0a',
    accentColor: '#fde047',
    fontFamily: '"Arial Black", Impact, sans-serif',
    badgeStyle: 'neon',
    personality: 'luxury',
  },
  'review-states': {
    id: 'review-states',
    name: 'Review States',
    primaryColor: '#0ea5e9', // Sky Blue
    secondaryColor: '#082f49',
    accentColor: '#f59e0b', // Amber
    fontFamily: '"Arial Black", Impact, sans-serif',
    badgeStyle: 'solid',
    personality: 'review',
  },
  'review-galaxy': {
    id: 'review-galaxy',
    name: 'Review Galaxy',
    primaryColor: '#8b5cf6', // Galactic Violet
    secondaryColor: '#1e1b4b', // Deep Cosmos Navy
    accentColor: '#38bdf8', // Starlight Cyan
    fontFamily: '"Montserrat", "Arial Black", sans-serif',
    badgeStyle: 'neon',
    personality: 'tech',
  },
  'tech-verdict': {
    id: 'tech-verdict',
    name: 'Tech Verdict',
    primaryColor: '#eab308', // Verdict Gold
    secondaryColor: '#18181b', // Slate Charcoal
    accentColor: '#06b6d4', // Cyan
    fontFamily: '"Montserrat", "Arial Black", sans-serif',
    badgeStyle: 'solid',
    personality: 'review',
  },
  'tech-authority': {
    id: 'tech-authority',
    name: 'Tech Authority',
    primaryColor: '#ef4444', // Authority Crimson Red
    secondaryColor: '#18181b', // Carbon Slate
    accentColor: '#f59e0b', // Benchmark Gold
    fontFamily: '"Montserrat", "Arial Black", sans-serif',
    badgeStyle: 'solid',
    personality: 'tech',
  },
  'gadget-scope': {
    id: 'gadget-scope',
    name: 'Gadget Scope',
    primaryColor: '#10b981', // Emerald Scope Green
    secondaryColor: '#064e3b', // Deep Forest
    accentColor: '#38bdf8', // Scope Cyan
    fontFamily: '"Montserrat", "Arial Black", sans-serif',
    badgeStyle: 'neon',
    personality: 'tech',
  },
};

export function getChannelBranding(channelNameOrId?: string): ChannelBranding {
  if (!channelNameOrId) return CHANNEL_BRANDING_PROFILES['gadget-verse'];

  const normalized = channelNameOrId.toLowerCase().trim();
  for (const key of Object.keys(CHANNEL_BRANDING_PROFILES)) {
    const profile = CHANNEL_BRANDING_PROFILES[key];
    if (profile.id === normalized || profile.name.toLowerCase() === normalized || normalized.includes(profile.id)) {
      return profile;
    }
  }

  return {
    id: 'default',
    name: channelNameOrId,
    primaryColor: '#3b82f6',
    secondaryColor: '#0f172a',
    accentColor: '#fbbf24',
    fontFamily: '"Arial Black", Impact, sans-serif',
    badgeStyle: 'solid',
    personality: 'review',
  };
}
