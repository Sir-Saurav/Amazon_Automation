import React, { useState, useRef, useEffect } from 'react';
import { Play, Plus, Trash2, Loader2, CheckCircle2, AlertCircle, FolderOutput, ChevronDown, ChevronRight, Copy, ListPlus, RefreshCw, Youtube, ExternalLink, Film, Info, ShieldCheck, AlertTriangle, Key, Check, HelpCircle, Layers, ClipboardList, CheckCheck, Sparkles, X, ArrowRightLeft, FileSpreadsheet, Clock, Volume2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { renderVideoBlob, renderVideoWebCodecs, downloadFile, getAudioContext, resetAudioContext, clearOldOpfsFiles, setGlobalConcurrency, getAudioBlobDuration, getGpuName, isDedicatedGpu, getRenderIntensity, setRenderIntensity, getCooldownSeconds, type RenderIntensity } from './utils/videoUtils';
import { generateText, generateMetadata, generateScriptByAngleV2, AIProvider, extractFeatures, cleanScript, generateChapters, getSeoProductName, extractShortProductName, registerScriptSections } from './utils/aiUtils';
import { generateFittedScriptAndAudio } from './utils/durationFitter';
import { buildLeanProductData } from './utils/leanScript';
import { toGuideProduct, buildGuideTopic, buildGuideData, writeGuideScript, guideCta, buildGuideSegments, buildGuideChapters, buildGuideMetadata, type GuideProduct } from './utils/guideScript';
import { generateContentDNA, describeDNA } from './utils/contentDNA';
import { recheckScriptGates } from './utils/dynamicScriptEngine';
import { saveHandle, getHandle } from './utils/idbUtils';
import { saveFilesSafely, isDirHandleUsable, forgetSavedOutputFolder } from './utils/outputFolder';
import { getMediaDurationSafe, withTimeout } from './utils/frameSequence';
import { cleanAmazonImageUrl } from './utils/imageUtils';
import { insertChaptersAfterBuyLinks } from './utils/deepLinkUtils';
import { uploadVideoToYouTube, fetchYouTubeChannels, fetchChannelAuthUrl, disconnectYouTubeChannel, fetchChannelFilters, YouTubeChannelConfig } from './utils/youtubeService';
import { OWN_ASSOCIATE_TAG } from './utils/deepLinkUtils';
import { generateThumbnailBlob } from './utils/thumbnailUtils';
import { generateShortsPlan, fetchShortsStockAssets, type ShortsPlan } from './utils/shortsEngine';
import { renderShortsVideoBlob } from './utils/shortsRenderer';
import ChannelAnalyticsPanel from './components/ChannelAnalyticsPanel';
import ChannelFilterPanel from './components/ChannelFilterPanel';
import { searchName } from './utils/seoTitle';
import { routeProductToChannels, CHANNEL_PERSONAS, FOCUS_CHANNEL_IDS, pickPlaylist, youtubeCategoryFor, type ChannelPersona } from './utils/channelPersonas';

// Per-channel YouTube Data API keys live in .env (VITE_YT_API_KEY_<CHANNEL_ID>), never in source.
export const DEFAULT_CHANNELS: YouTubeChannelConfig[] = [
  { id: 'gadget-verse', name: 'Gadget Verse', channelId: 'UCuzBK8qwdgv5NdSYkmsJffg', apiKey: import.meta.env.VITE_YT_API_KEY_GADGET_VERSE || '', dailyLimit: 6, uploadsToday: 0, lastUploadDate: '' },
  { id: 'tech-space', name: 'Tech space', channelId: 'UC1yTrBDWuD_FUYsPY94S33w', apiKey: import.meta.env.VITE_YT_API_KEY_TECH_SPACE || '', dailyLimit: 6, uploadsToday: 0, lastUploadDate: '' },
  { id: 'gadget-bits', name: 'Gadget Bits', channelId: 'UCRzKvp2MsPiPmqrE0PIE6pQ', apiKey: import.meta.env.VITE_YT_API_KEY_GADGET_BITS || '', dailyLimit: 6, uploadsToday: 0, lastUploadDate: '' },
  { id: 'lyrics-tope', name: 'Lyrics Tope', channelId: 'UCplamoOkyuYtZ7ZnH_tSsTQ', apiKey: import.meta.env.VITE_YT_API_KEY_LYRICS_TOPE || '', dailyLimit: 6, uploadsToday: 0, lastUploadDate: '' },
  { id: 'gadget-adda', name: 'Gadget Adda', channelId: 'UCC9_cnvwzCgdsWADi7VLRqQ', apiKey: import.meta.env.VITE_YT_API_KEY_GADGET_ADDA || '', dailyLimit: 6, uploadsToday: 0, lastUploadDate: '' },
  { id: 'tech-buddie', name: 'Tech Buddie', channelId: 'UCelrDJ5rqLAOS7MjUuDF8HA', apiKey: import.meta.env.VITE_YT_API_KEY_TECH_BUDDIE || '', dailyLimit: 6, uploadsToday: 0, lastUploadDate: '' },
  { id: 'tech-states', name: 'Tech states', channelId: 'UCYzE0hmEGbhYoPLf6kdZ6EQ', apiKey: import.meta.env.VITE_YT_API_KEY_TECH_STATES || '', dailyLimit: 6, uploadsToday: 0, lastUploadDate: '' },
  { id: 'gadget-labs', name: 'Gadget Labs', channelId: 'UCFG0oTi0DmxQQk_ZR5aR0Wg', apiKey: import.meta.env.VITE_YT_API_KEY_GADGET_LABS || '', dailyLimit: 6, uploadsToday: 0, lastUploadDate: '' },
  { id: 'review-states', name: 'Review States', channelId: 'UC6oUXzQuGxG-LEV5YSpA0AQ', apiKey: import.meta.env.VITE_YT_API_KEY_REVIEW_STATES || '', dailyLimit: 6, uploadsToday: 0, lastUploadDate: '' },
  { id: 'review-galaxy', name: 'Review Galaxy', channelId: 'UCTMElujOFtnC75ELD54Ym8w', apiKey: import.meta.env.VITE_YT_API_KEY_REVIEW_GALAXY || '', dailyLimit: 6, uploadsToday: 0, lastUploadDate: '' },
  { id: 'tech-verdict', name: 'Tech Verdict', channelId: 'UC1EtYCKh4vvu4tD7oKfU5aw', apiKey: import.meta.env.VITE_YT_API_KEY_TECH_VERDICT || '', dailyLimit: 6, uploadsToday: 0, lastUploadDate: '' },
  { id: 'tech-authority', name: 'Tech Authority', channelId: 'UCojpBz8q4LNLRnJN1Wcek7Q', apiKey: import.meta.env.VITE_YT_API_KEY_TECH_AUTHORITY || '', dailyLimit: 6, uploadsToday: 0, lastUploadDate: '' },
  { id: 'gadget-scope', name: 'Gadget Scope', channelId: 'UCuOoBLCQE1f7MxNw_-Rn2VA', apiKey: import.meta.env.VITE_YT_API_KEY_GADGET_SCOPE || '', dailyLimit: 6, uploadsToday: 0, lastUploadDate: '' }
];

const sessionUploadedChannelKeys = new Set<string>();
const sessionInFlightUploadKeys = new Set<string>();

export function getItemProgressPercent(item: { status: string; progress?: number }): number {
  if (item.status === 'completed') return 100;
  if (item.status === 'error') return Math.min(99, item.progress || 0);

  let base = 0;
  let span = 0;

  switch (item.status) {
    case 'idle': return 0;
    case 'scraping': base = 0; span = 10; break;
    case 'generating_metadata': base = 10; span = 10; break;
    case 'generating_audio': base = 20; span = 15; break;
    case 'rendering': base = 35; span = 40; break;
    case 'saving': base = 75; span = 5; break;
    case 'uploading_youtube': base = 80; span = 19; break;
    default: return Math.min(99, item.progress || 0);
  }

  const sub = Math.min(100, Math.max(0, item.progress || 0));
  const calculated = Math.round(base + (sub * (span / 100)));
  return Math.min(99, Math.max(item.progress || 0, calculated));
}

interface BatchItem {
  id: string;
  amazonUrl: string;
  affiliateLink: string;
  alibabaAffiliateLink?: string;
  status: 'idle' | 'scraping' | 'generating_audio' | 'generating_metadata' | 'rendering' | 'saving' | 'uploading_youtube' | 'completed' | 'error';
  error?: string;
  progress?: number;
  phase?: string;
  retryAttempt?: number; // how many auto-retries were used
  uploadedVideoUrl?: string;
  uploadedVideoUrls?: { channelName: string; videoUrl: string }[];
}

interface BatchGroup {
  id: string;
  name: string;
  introVideo: File | null;
  outroVideo: File | null;
  bgMusic: File | null;
  bgMusicVolume?: number;
  channelName: string;
  targetChannelId?: string;
  autoUploadToYouTube?: boolean;
  autoUploadShortsToYouTube?: boolean;
  createShorts?: boolean;
  showSocialOverlay: boolean;
  showQRCode: boolean;
  showStockFootage: boolean;
  useStockFootageOnly?: boolean;
  hasCustomFolder?: boolean;
  customFolderName?: string;
  items: BatchItem[];
  exportMethod: 'live' | 'cpu';
  contentType?: 'standard' | 'long';
  /** 'guide' = all products in the group become ONE "Top N" / "A vs B" buying-guide video. */
  videoType?: 'review' | 'guide';
  isExpanded: boolean;
}

export interface BatchGroupSummary {
  id: string;
  name: string;
  channelName: string;
  targetChannelId?: string;
  itemCount: number;
  /** ASINs already queued in this group (lets the discovery modal block duplicates). */
  asins?: string[];
}

export interface DiscoveredBatchItemPayload {
  amazonUrl: string;
  affiliateLink: string;
  targetGroupId?: string;
  productTitle?: string;
  /** Unique per click, so the same product can be re-added after it was removed from the batch. */
  requestId?: string;
  asin?: string;
}

/** Result of ingesting discovery items, broadcast as the 'batch_discovery_result' window event. */
export interface DiscoveryIngestResult {
  requestIds: string[];
  added: string[];       // ASINs (or URLs) added to at least one group
  duplicates: string[];  // already in every target group
  target: string;        // human description of where they went
}

/** ASIN from any Amazon URL (or the URL itself, lowercased, when no ASIN is present). */
export function batchItemKey(url: string): string {
  const u = String(url || '').trim();
  const m = u.match(/(?:\/dp\/|\/gp\/product\/|\/product\/|[?&]asin=)([A-Z0-9]{10})/i) || u.match(/^([A-Z0-9]{10})$/i);
  return m ? m[1].toUpperCase() : u.toLowerCase();
}

// ── Saved batch queue ──────────────────────────────────────────────────────
// The queue (links, settings, finished items) is mirrored to localStorage so a page reload,
// browser crash or server restart never wipes the batch. Items that were mid-way are put back
// to "idle" so pressing Start resumes with the unfinished ones; completed items are skipped.
const BATCH_QUEUE_KEY = 'batch_queue_v1';
const ACTIVE_STATUSES: BatchItem['status'][] = ['scraping', 'generating_audio', 'generating_metadata', 'rendering', 'saving', 'uploading_youtube'];

function saveBatchQueue(groups: BatchGroup[]): void {
  try {
    const slim = groups.map(g => ({
      ...g,
      introVideo: null,
      outroVideo: null,
      bgMusic: null,
      hadIntro: !!g.introVideo,
      hadOutro: !!g.outroVideo,
      hadMusic: !!g.bgMusic,
      items: g.items.map(({ progress, phase, ...it }) => it),
    }));
    localStorage.setItem(BATCH_QUEUE_KEY, JSON.stringify({ savedAt: Date.now(), groups: slim }));
  } catch (_) { /* storage full or blocked: the batch still runs, it just can't be restored */ }
}

function loadBatchQueue(): { groups: BatchGroup[]; interrupted: number; remaining: number; lostMedia: boolean } | null {
  try {
    const raw = localStorage.getItem(BATCH_QUEUE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.groups) || parsed.groups.length === 0) return null;
    let interrupted = 0, remaining = 0, lostMedia = false;
    const groups: BatchGroup[] = parsed.groups.map((g: any) => {
      if (g.hadIntro || g.hadOutro || g.hadMusic) lostMedia = true;
      const { hadIntro, hadOutro, hadMusic, ...rest } = g;
      return {
        ...rest,
        introVideo: null,
        outroVideo: null,
        bgMusic: null,
        items: (Array.isArray(g.items) ? g.items : []).map((it: BatchItem) => {
          if (it.status === 'uploading_youtube') {
            // The server may have finished this upload after the page went away; restarting
            // it blindly could publish a duplicate. Let the user check and retry by hand.
            return { ...it, status: 'error' as const, error: 'Interrupted while uploading to YouTube. Check YouTube Studio first; use Retry only if the video is not there.' };
          }
          if (ACTIVE_STATUSES.includes(it.status)) {
            interrupted++;
            return { ...it, status: 'idle' as const, error: undefined, retryAttempt: 0 };
          }
          if (it.status === 'idle' && it.amazonUrl?.trim()) remaining++;
          return it;
        }),
      };
    });
    if (!groups.some(g => g.items.some(i => i.amazonUrl?.trim()))) return null;
    return { groups, interrupted, remaining: remaining + interrupted, lostMedia };
  } catch (_) {
    return null;
  }
}

interface BatchModeProps {
  scrapingBeeKey: string;
  aiProvider: AIProvider;
  scraperProvider: 'scrapingbee' | 'scrapfly' | 'crawbase';
  videoFormat: 'landscape' | 'portrait';
  contentType: 'standard' | 'short' | 'long';
  onOpenDiscovery?: () => void;
  discoveredBatchItems?: DiscoveredBatchItemPayload[];
  onClearDiscoveredBatchItems?: () => void;
}


const MemoizedBatchItem = React.memo(({ 
  item, 
  index, 
  groupId, 
  isProcessing, 
  updateItem, 
  removeItem, 
  retrySingleItem 
}: {
  item: BatchItem;
  index: number;
  groupId: string;
  isProcessing: boolean;
  updateItem: (groupId: string, itemId: string, updates: Partial<BatchItem>) => void;
  removeItem: (groupId: string, itemId: string) => void;
  retrySingleItem: (groupId: string, itemId: string) => void;
}) => {
  const getStatusDisplay = () => {
    switch (item.status) {
      case 'idle':
        return <span className="text-zinc-500 text-xs font-medium">Waiting</span>;
      case 'scraping':
        return (
          <span className="text-indigo-400 text-xs flex items-center gap-1 font-semibold">
            <Loader2 size={12} className="animate-spin" /> {item.phase && !item.phase.startsWith('[') ? item.phase : 'Scraping...'}
          </span>
        );
      case 'generating_audio':
        return (
          <span className="text-indigo-400 text-xs flex items-center gap-1 font-semibold">
            <Loader2 size={12} className="animate-spin" /> Audio TTS...
          </span>
        );
      case 'generating_metadata':
        return (
          <span className="text-indigo-400 text-xs flex items-center gap-1 font-semibold">
            <Loader2 size={12} className="animate-spin" /> SEO Meta...
          </span>
        );
      case 'rendering':
        return (
          <span className="text-purple-400 text-xs flex items-center gap-1 font-semibold">
            <Loader2 size={12} className="animate-spin" /> Render {getItemProgressPercent(item)}%
          </span>
        );
      case 'saving':
        return (
          <span className="text-indigo-400 text-xs flex items-center gap-1 font-semibold">
            <Loader2 size={12} className="animate-spin" /> Saving...
          </span>
        );
      case 'uploading_youtube':
        return (
          <span className="text-rose-400 text-xs flex items-center gap-1 font-bold">
            <Loader2 size={12} className="animate-spin text-rose-400" />
            <span>Upload {getItemProgressPercent(item)}%</span>
          </span>
        );
      case 'completed':
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-emerald-400 text-xs flex items-center gap-1 font-bold">
              <CheckCircle2 size={13} /> Done
            </span>
            {item.uploadedVideoUrls && item.uploadedVideoUrls.length > 1 ? (
              <div className="flex items-center gap-1 bg-red-950/80 text-red-300 px-2 py-0.5 rounded text-[10px] font-bold border border-red-800/50">
                <Youtube size={11} className="text-red-400" />
                <span>{item.uploadedVideoUrls.length} Ch</span>
                <div className="flex items-center gap-1 ml-1">
                  {item.uploadedVideoUrls.map((u, i) => (
                    <a
                      key={i}
                      href={u.videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline text-white bg-red-800/80 px-1 rounded text-[9px]"
                      title={`Open video on ${u.channelName}`}
                    >
                      #{i + 1}
                    </a>
                  ))}
                </div>
              </div>
            ) : item.uploadedVideoUrl ? (
              <a
                href={item.uploadedVideoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-red-400 hover:text-red-300 p-0.5"
                title="Open YouTube Video"
              >
                <Youtube size={13} />
              </a>
            ) : null}
          </div>
        );
      case 'error':
        return (
          <span
            className="text-rose-400 text-xs flex items-center gap-1 cursor-help font-semibold bg-rose-950/60 px-2 py-0.5 rounded border border-rose-800/50"
            title={item.error}
          >
            <AlertCircle size={12} />
            <span>Error{item.retryAttempt ? ` (×${item.retryAttempt + 1})` : ''}</span>
          </span>
        );
    }
  };

  return (
    <div className="flex flex-col sm:flex-row gap-2.5 items-start sm:items-center bg-zinc-950/60 p-2.5 rounded-xl border border-zinc-800/80 hover:border-zinc-700/80 transition-all">
      <div className="flex items-center justify-center w-5 h-5 rounded-md bg-indigo-500/15 text-indigo-400 text-[10px] font-bold shrink-0 mt-1 sm:mt-0 border border-indigo-500/30">
        {index + 1}
      </div>
      <div className="flex-1 w-full space-y-2 sm:space-y-0 sm:flex sm:gap-2">
        <input
          type="url"
          placeholder="Amazon Product URL..."
          value={item.amazonUrl}
          onChange={(e) => updateItem(groupId, item.id, { amazonUrl: e.target.value })}
          className="w-full sm:w-1/3 px-3 py-1.5 bg-zinc-900/90 border border-zinc-700/80 rounded-lg text-xs text-white placeholder:text-zinc-500 outline-none focus:ring-1 focus:ring-indigo-500/40 focus:border-indigo-500 disabled:opacity-60"
        />
        <input
          type="url"
          placeholder="Amazon Affiliate Link..."
          value={item.affiliateLink}
          onChange={(e) => updateItem(groupId, item.id, { affiliateLink: e.target.value })}
          className="w-full sm:w-1/3 px-3 py-1.5 bg-zinc-900/90 border border-zinc-700/80 rounded-lg text-xs text-white placeholder:text-zinc-500 outline-none focus:ring-1 focus:ring-indigo-500/40 focus:border-indigo-500 disabled:opacity-60"
        />
        <input
          type="url"
          placeholder="Alibaba Link (Optional)..."
          value={item.alibabaAffiliateLink || ''}
          onChange={(e) => updateItem(groupId, item.id, { alibabaAffiliateLink: e.target.value })}
          className="w-full sm:w-1/3 px-3 py-1.5 bg-zinc-900/90 border border-zinc-700/80 rounded-lg text-xs text-white placeholder:text-zinc-500 outline-none focus:ring-1 focus:ring-indigo-500/40 focus:border-indigo-500 disabled:opacity-60"
        />
      </div>
      <div className="w-full sm:w-44 flex justify-between sm:justify-end items-center gap-2 shrink-0">
        <div className="sm:hidden">{getStatusDisplay()}</div>
        <div className="hidden sm:flex flex-1 justify-end">{getStatusDisplay()}</div>
        <div className="flex items-center gap-1 shrink-0">
          {item.status === 'error' && (
            <button
              onClick={() => retrySingleItem(groupId, item.id)}
              className="p-1.5 text-zinc-400 hover:text-indigo-400 hover:bg-zinc-800 rounded-lg transition-colors"
              title="Retry this item manually"
            >
              <RefreshCw size={14} />
            </button>
          )}
          <button
            onClick={() => removeItem(groupId, item.id)}
            disabled={isProcessing && !['idle', 'error', 'completed'].includes(item.status)}
            className="p-1.5 text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 rounded-lg disabled:opacity-30 transition-colors"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    </div>
  );
});

interface BulkPasteModalProps {
  group: BatchGroup;
  totalGroupsCount: number;
  onClose: () => void;
  onApply: (targetGroupId: string, items: { amazonUrl: string; affiliateLink: string; alibabaAffiliateLink: string }[], copyToAll: boolean) => void;
}

function BulkPasteModal({ group, totalGroupsCount, onClose, onApply }: BulkPasteModalProps) {
  const [pasteTab, setPasteTab] = useState<'columns' | 'spreadsheet'>('columns');
  const [amazonText, setAmazonText] = useState('');
  const [affiliateText, setAffiliateText] = useState('');
  const [alibabaText, setAlibabaText] = useState('');
  const [combinedText, setCombinedText] = useState('');

  // Extract links cleanly from pasted text
  const getParsedItems = () => {
    if (pasteTab === 'columns') {
      const amazonLines = amazonText.split('\n').map(s => s.trim()).filter(Boolean);
      const affiliateLines = affiliateText.split('\n').map(s => s.trim()).filter(Boolean);
      const alibabaLines = alibabaText.split('\n').map(s => s.trim()).filter(Boolean);

      const maxLen = Math.max(amazonLines.length, affiliateLines.length, alibabaLines.length);
      const items: { amazonUrl: string; affiliateLink: string; alibabaAffiliateLink: string }[] = [];

      for (let i = 0; i < maxLen; i++) {
        items.push({
          amazonUrl: amazonLines[i] || '',
          affiliateLink: affiliateLines[i] || '',
          alibabaAffiliateLink: alibabaLines[i] || '',
        });
      }
      return items;
    } else {
      const lines = combinedText.split('\n').map(s => s.trim()).filter(Boolean);
      const items: { amazonUrl: string; affiliateLink: string; alibabaAffiliateLink: string }[] = [];

      for (const line of lines) {
        if (line.includes('\t')) {
          const parts = line.split('\t').map(p => p.trim());
          items.push({
            amazonUrl: parts[0] || '',
            affiliateLink: parts[1] || '',
            alibabaAffiliateLink: parts[2] || '',
          });
        } else if (line.includes(',') && line.startsWith('http')) {
          const parts = line.split(',').map(p => p.trim());
          items.push({
            amazonUrl: parts[0] || '',
            affiliateLink: parts[1] || '',
            alibabaAffiliateLink: parts[2] || '',
          });
        } else {
          items.push({
            amazonUrl: line,
            affiliateLink: '',
            alibabaAffiliateLink: '',
          });
        }
      }
      return items;
    }
  };

  const parsedItems = getParsedItems();
  const validAmazonCount = parsedItems.filter(i => i.amazonUrl.length > 0).length;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-zinc-900 border border-zinc-800 text-white max-w-3xl w-full rounded-2xl p-6 shadow-2xl space-y-5 my-8"
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between pb-3 border-b border-zinc-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <ClipboardList size={22} />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <span>Multi-Link Fast Import</span>
                <span className="text-xs px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 font-normal">
                  {group.name}
                </span>
              </h3>
              <p className="text-xs text-zinc-400">
                Paste 6+ Amazon &amp; Affiliate links at once and sync accurately across all open channels in 1 click
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-zinc-400 hover:text-white p-1 rounded-lg hover:bg-zinc-800 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tab Selector */}
        <div className="flex items-center gap-2 bg-zinc-950 p-1 rounded-xl border border-zinc-800 w-fit">
          <button
            onClick={() => setPasteTab('columns')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
              pasteTab === 'columns'
                ? 'bg-indigo-600 text-white shadow-md'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Layers size={13} />
            <span>Separate Link Columns</span>
          </button>
          <button
            onClick={() => setPasteTab('spreadsheet')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
              pasteTab === 'spreadsheet'
                ? 'bg-indigo-600 text-white shadow-md'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <FileSpreadsheet size={13} />
            <span>Spreadsheet / Combined Text</span>
          </button>
        </div>

        {/* Inputs */}
        {pasteTab === 'columns' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs">
                <label className="font-semibold text-zinc-300">
                  Amazon Product URLs <span className="text-indigo-400 font-mono">({amazonText.split('\n').filter(s => s.trim()).length})</span>
                </label>
                <span className="text-[11px] text-zinc-500">1 link per line</span>
              </div>
              <textarea
                rows={6}
                value={amazonText}
                onChange={(e) => setAmazonText(e.target.value)}
                placeholder="https://www.amazon.com/dp/B08N5WRWNW&#10;https://www.amazon.com/dp/B09G9FPHY6&#10;https://www.amazon.com/dp/..."
                className="w-full bg-zinc-950/80 border border-zinc-700/80 rounded-xl p-3 text-xs text-white placeholder:text-zinc-600 font-mono outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs">
                <label className="font-semibold text-zinc-300">
                  Affiliate Links <span className="text-purple-400 font-mono">({affiliateText.split('\n').filter(s => s.trim()).length})</span>
                </label>
                <span className="text-[11px] text-zinc-500">Matches corresponding line</span>
              </div>
              <textarea
                rows={6}
                value={affiliateText}
                onChange={(e) => setAffiliateText(e.target.value)}
                placeholder="https://amzn.to/3example1&#10;https://amzn.to/3example2&#10;https://amzn.to/3example3..."
                className="w-full bg-zinc-950/80 border border-zinc-700/80 rounded-xl p-3 text-xs text-white placeholder:text-zinc-600 font-mono outline-none focus:ring-1 focus:ring-purple-500"
              />
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="flex justify-between items-center text-xs">
              <label className="font-semibold text-zinc-300">
                Paste Spreadsheet Rows or Combined Links <span className="text-indigo-400 font-mono">({combinedText.split('\n').filter(s => s.trim()).length} lines)</span>
              </label>
              <span className="text-[11px] text-zinc-500">Supports Tab / Comma / Newline separation</span>
            </div>
            <textarea
              rows={7}
              value={combinedText}
              onChange={(e) => setCombinedText(e.target.value)}
              placeholder="Paste from Excel/Sheets (Column 1: Amazon URL, Column 2: Affiliate Link)&#10;https://www.amazon.com/dp/B08N5WRWNW	https://amzn.to/3example1&#10;https://www.amazon.com/dp/B09G9FPHY6	https://amzn.to/3example2"
              className="w-full bg-zinc-950/80 border border-zinc-700/80 rounded-xl p-3 text-xs text-white placeholder:text-zinc-600 font-mono outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
        )}

        {/* Live Preview of parsed rows */}
        {parsedItems.length > 0 && (
          <div className="bg-zinc-950/60 rounded-xl border border-zinc-800 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs pb-1.5 border-b border-zinc-800/80">
              <span className="font-bold text-zinc-300 flex items-center gap-1.5">
                <CheckCircle2 size={13} className="text-emerald-400" />
                Parsed {parsedItems.length} Product{parsedItems.length === 1 ? '' : 's'}
              </span>
              <span className="text-[11px] text-zinc-500">Previewing first 4 items</span>
            </div>
            <div className="space-y-1.5 max-h-32 overflow-y-auto">
              {parsedItems.slice(0, 4).map((row, idx) => (
                <div key={idx} className="flex items-center gap-2 text-xs bg-zinc-900/60 p-2 rounded-lg border border-zinc-800">
                  <span className="w-5 h-5 rounded bg-indigo-500/20 text-indigo-300 flex items-center justify-center font-bold text-[10px] shrink-0">
                    {idx + 1}
                  </span>
                  <span className="text-zinc-200 truncate flex-1 font-mono text-[11px]" title={row.amazonUrl}>
                    {row.amazonUrl || <span className="text-zinc-600 italic">No Amazon URL</span>}
                  </span>
                  <span className="text-purple-300 truncate flex-1 font-mono text-[11px]" title={row.affiliateLink}>
                    {row.affiliateLink || <span className="text-zinc-600 italic">No Affiliate Link</span>}
                  </span>
                </div>
              ))}
              {parsedItems.length > 4 && (
                <p className="text-[11px] text-zinc-500 text-center pt-1 font-mono">
                  + {parsedItems.length - 4} more item(s)...
                </p>
              )}
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold rounded-xl transition-colors"
          >
            Cancel
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => onApply(group.id, parsedItems, false)}
              disabled={validAmazonCount === 0}
              className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-white font-bold text-xs rounded-xl border border-zinc-700 transition-all disabled:opacity-40"
            >
              Apply to "{group.name}"
            </button>

            <button
              onClick={() => onApply(group.id, parsedItems, true)}
              disabled={validAmazonCount === 0}
              className="flex items-center gap-1.5 px-5 py-2 bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 hover:from-indigo-500 hover:to-purple-500 text-white font-extrabold text-xs rounded-xl transition-all shadow-lg shadow-indigo-600/30 disabled:opacity-40"
            >
              <Sparkles size={13} />
              <span>Apply &amp; Copy to ALL {totalGroupsCount} Groups</span>
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

export default function BatchMode({
  scrapingBeeKey,
  aiProvider,
  scraperProvider,
  videoFormat,
  contentType,
  onOpenDiscovery,
  discoveredBatchItems,
  onClearDiscoveredBatchItems
}: BatchModeProps) {
  const [channels, setChannels] = useState<YouTubeChannelConfig[]>(DEFAULT_CHANNELS);


  const [restoredQueue] = useState(() => loadBatchQueue());
  const restoredQueueRef = useRef(restoredQueue);
  const [groups, setGroups] = useState<BatchGroup[]>(() => restoredQueueRef.current?.groups || [{
    id: Math.random().toString(36).substring(7),
    name: 'Group 1',
    introVideo: null,
    outroVideo: null,
    bgMusic: null,
    bgMusicVolume: 0.20,
    channelName: 'All Channels (13 Channels)',
    targetChannelId: 'all-channels',
    autoUploadToYouTube: true,
    autoUploadShortsToYouTube: false,
    createShorts: true,
    showSocialOverlay: true,
    showQRCode: true,
    showStockFootage: true,
    useStockFootageOnly: false,
    items: [{ id: Math.random().toString(36).substring(7), amazonUrl: '', affiliateLink: '', alibabaAffiliateLink: '', status: 'idle' }],
    exportMethod: 'cpu', // Default to CPU for better reliability in batch
    contentType: (localStorage.getItem('contentType') as 'standard' | 'long') || (contentType === 'long' ? 'long' : 'standard'),
    isExpanded: true
  }]);

  // Mirror the queue to localStorage (debounced) so nothing is lost if the page reloads.
  useEffect(() => {
    const t = setTimeout(() => saveBatchQueue(groups), 400);
    return () => clearTimeout(t);
  }, [groups]);

  // Broadcast active group summaries to window & localStorage whenever groups change
  useEffect(() => {
    const summaries: BatchGroupSummary[] = groups.map(g => ({
      id: g.id,
      name: g.name,
      channelName: g.channelName || 'All Channels (11 Channels)',
      targetChannelId: g.targetChannelId || 'all-channels',
      itemCount: g.items.filter(it => it.amazonUrl && it.amazonUrl.trim() !== '').length,
      asins: g.items.filter(it => it.amazonUrl && it.amazonUrl.trim() !== '').map(it => batchItemKey(it.amazonUrl)),
    }));
    try {
      localStorage.setItem('batch_group_summaries', JSON.stringify(summaries));
      window.dispatchEvent(new CustomEvent('batch_groups_updated', { detail: summaries }));
    } catch (e) {
      console.warn('Failed to sync batch group summaries', e);
    }
  }, [groups]);

  // Guard against duplicate ingestion (React StrictMode runs effects twice): keyed by the
  // per-click requestId, so re-adding a product after removing it from the batch still works.
  const processedBatchKeysRef = useRef<Set<string>>(new Set());

  // Ingest items added via Amazon Product Discovery. Duplicates are detected by ASIN against the
  // live groups, and the exact outcome is broadcast back to the modal so its feedback is truthful.
  useEffect(() => {
    if (!discoveredBatchItems || discoveredBatchItems.length === 0) return;

    const keyOf = (item: DiscoveredBatchItemPayload) =>
      item.requestId || `${item.amazonUrl.trim().toLowerCase()}::${item.targetGroupId || 'all'}`;
    const itemsToIngest = discoveredBatchItems.filter(item => item.amazonUrl && !processedBatchKeysRef.current.has(keyOf(item)));

    // Immediately signal parent to clear queue so it doesn't linger
    onClearDiscoveredBatchItems?.();
    if (itemsToIngest.length === 0) return;
    itemsToIngest.forEach(item => processedBatchKeysRef.current.add(keyOf(item)));

    const makeItem = (url: string, aff: string): BatchItem => ({
      id: Math.random().toString(36).substring(7),
      amazonUrl: url,
      affiliateLink: aff,
      alibabaAffiliateLink: '',
      status: 'idle',
    });
    const makeGroup = (name: string, items: BatchItem[]): BatchGroup => ({
      id: Math.random().toString(36).substring(7),
      name,
      introVideo: null,
      outroVideo: null,
      bgMusic: null,
      bgMusicVolume: 0.20,
      channelName: 'All Channels (13 Channels)',
      targetChannelId: 'all-channels',
      autoUploadToYouTube: true,
      autoUploadShortsToYouTube: false,
      createShorts: true,
      showSocialOverlay: localStorage.getItem('showSocialOverlay') !== 'false',
      showQRCode: localStorage.getItem('showQRCode') !== 'false',
      showStockFootage: localStorage.getItem('showStockFootage') !== 'false',
      useStockFootageOnly: localStorage.getItem('useStockFootageOnly') === 'true',
      items,
      exportMethod: (localStorage.getItem('exportMethod') as 'live' | 'cpu') || 'cpu',
      contentType: (localStorage.getItem('contentType') as 'standard' | 'long') || 'standard',
      isExpanded: true,
    });

    // Compute the new groups from the current snapshot (outside the state updater, so StrictMode's
    // double-invoked updaters cannot create two "new" groups or double-count).
    let next = [...groupsRef.current];
    const added: string[] = [];
    const duplicates: string[] = [];
    let targetSummaryDesc = 'batch';
    const addTo = (group: BatchGroup, url: string, aff: string): { group: BatchGroup; added: boolean } => {
      const existing = group.items.filter(it => it.amazonUrl && it.amazonUrl.trim() !== '');
      if (existing.some(it => batchItemKey(it.amazonUrl) === batchItemKey(url))) return { group: { ...group, items: existing.length ? existing : group.items }, added: false };
      return { group: { ...group, items: [...existing, makeItem(url, aff)] }, added: true };
    };

    for (const item of itemsToIngest) {
      const cleanUrl = item.amazonUrl.trim();
      const cleanAffiliate = (item.affiliateLink || '').trim();
      const key = item.asin || batchItemKey(cleanUrl);
      let target = item.targetGroupId || 'all';
      // A stale group id (group deleted since the modal opened) falls back to all groups.
      if (target !== 'all' && target !== 'new' && !next.some(g => g.id === target)) target = 'all';
      if (target === 'all' && next.length === 0) target = 'new';

      let addedAny = false;
      if (target === 'new') {
        const newGroupName = `Group ${nextGroupNumber.current++}`;
        targetSummaryDesc = `new group "${newGroupName}"`;
        next.push(makeGroup(newGroupName, [makeItem(cleanUrl, cleanAffiliate)]));
        addedAny = true;
      } else if (target === 'all') {
        targetSummaryDesc = next.length === 1 ? `"${next[0].name}"` : `all ${next.length} groups`;
        next = next.map(g => { const r = addTo(g, cleanUrl, cleanAffiliate); if (r.added) addedAny = true; return r.group; });
      } else {
        next = next.map(g => {
          if (g.id !== target) return g;
          targetSummaryDesc = `"${g.name}"`;
          const r = addTo(g, cleanUrl, cleanAffiliate);
          if (r.added) addedAny = true;
          return r.group;
        });
      }
      (addedAny ? added : duplicates).push(key);
    }

    if (added.length > 0) {
      // Merge into the LATEST state (a running batch may have updated item statuses since the
      // snapshot): keep prev groups, append only the new items/groups. Idempotent by id, so
      // StrictMode's double-invoked updater is harmless.
      const snapshotIds = new Set(groupsRef.current.map(g => g.id));
      const newGroups = next.filter(g => !snapshotIds.has(g.id));
      const addedItemsByGroup = new Map<string, BatchItem[]>();
      for (const g of next) {
        if (!snapshotIds.has(g.id)) continue;
        const before = new Set((groupsRef.current.find(x => x.id === g.id)?.items || []).map(it => it.id));
        const fresh = g.items.filter(it => !before.has(it.id));
        if (fresh.length) addedItemsByGroup.set(g.id, fresh);
      }
      setGroups(prev => {
        const merged = prev.map(g => {
          const fresh = addedItemsByGroup.get(g.id);
          if (!fresh) return g;
          const have = new Set(g.items.map(it => it.id));
          const existing = g.items.filter(it => it.amazonUrl && it.amazonUrl.trim() !== '');
          return { ...g, items: [...existing, ...fresh.filter(it => !have.has(it.id))] };
        });
        const prevIds = new Set(prev.map(g => g.id));
        const out = [...merged, ...newGroups.filter(g => !prevIds.has(g.id))];
        groupsRef.current = out;
        return out;
      });
    }

    const result: DiscoveryIngestResult = {
      requestIds: itemsToIngest.map(i => i.requestId || '').filter(Boolean),
      added,
      duplicates,
      target: targetSummaryDesc,
    };
    try { window.dispatchEvent(new CustomEvent('batch_discovery_result', { detail: result })); } catch (_) {}

    if (added.length > 0) {
      showToast('success', `Added ${added.length} product(s) to ${targetSummaryDesc}${duplicates.length ? ` (${duplicates.length} already there)` : ''}.`);
    } else {
      showToast('info', `${duplicates.length} product(s) already in ${targetSummaryDesc}; nothing added.`);
    }
  }, [discoveredBatchItems, onClearDiscoveredBatchItems]);



  const [isProcessing, setIsProcessing] = useState(false);
  const [refreshingChannels, setRefreshingChannels] = useState(false);
  const [showOAuthHelp, setShowOAuthHelp] = useState(false);
  // Channel whose thumbnail-backup setup guide is open
  const [backupGuideFor, setBackupGuideFor] = useState<string | null>(null);
  const [copiedGroupId, setCopiedGroupId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'info' | 'error'; message: string } | null>(null);
  const [bulkPasteGroup, setBulkPasteGroup] = useState<BatchGroup | null>(null);
  const [concurrency, setConcurrency] = useState(() => {
    const saved = localStorage.getItem('batch_concurrency');
    if (saved) return parseInt(saved, 10);
    return 2;
  });

  const [renderMode, setRenderModeState] = useState<RenderIntensity>(() => getRenderIntensity());
  const [gpuName] = useState<string>(() => getGpuName());
  const gpuIsDedicated = isDedicatedGpu();

  const showToast = (type: 'success' | 'info' | 'error', message: string) => {
    setToast({ type, message });
  };

  // Tell the user when a saved queue was restored after a reload.
  useEffect(() => {
    const r = restoredQueueRef.current;
    if (!r || r.remaining === 0) return;
    const parts = [`Restored your batch queue: ${r.remaining} video(s) still to make. Press Start to continue.`];
    if (r.interrupted > 0) parts.push(`${r.interrupted} interrupted item(s) will restart from the beginning.`);
    if (r.lostMedia) parts.push('Re-attach any intro, outro or music files you had selected (saved channel assets are used automatically).');
    setTimeout(() => setToast({ type: 'info', message: parts.join(' ') }), 300);
  }, []);

  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => setToast(null), 4500);
      return () => clearTimeout(t);
    }
  }, [toast]);

  const refreshChannels = async (force = true) => {
    setRefreshingChannels(true);
    try {
      const data = await fetchYouTubeChannels(force);
      if (data && data.length > 0) {
        setChannels(data);
      }
    } catch (err) {
      console.warn('Failed to refresh YouTube channels:', err);
    } finally {
      setRefreshingChannels(false);
    }
  };

  // Load YouTube Channels status from backend & listen for OAuth popup completion
  useEffect(() => {
    refreshChannels(false);

    const handleAuthMessage = (event: MessageEvent) => {
      if (event.data?.type === 'YOUTUBE_AUTH_SUCCESS') {
        console.log('[YouTube OAuth] Authorization successful for channel:', event.data.channelId);
        refreshChannels(true);
      }
    };

    window.addEventListener('message', handleAuthMessage);
    return () => window.removeEventListener('message', handleAuthMessage);
  }, []);

  // Authorise a channel through another channel's OAuth app (its Cloud project pays for thumbnails
  // and comments when this channel's own project is out of quota).
  const connectThumbnailBackup = async (channelId: string) => {
    try {
      const r = await fetch(`/api/youtube/backup-auth-url?channelId=${encodeURIComponent(channelId)}`);
      const data = await r.json();
      if (!r.ok || !data.authUrl) throw new Error(data.error || 'Could not start Google sign-in');
      const width = 600, height = 720;
      const left = window.screenX + (window.innerWidth - width) / 2;
      const top = window.screenY + (window.innerHeight - height) / 2;
      window.open(data.authUrl, `yt_backup_${channelId}`, `width=${width},height=${height},top=${top},left=${left}`);
    } catch (err: any) {
      alert(`Failed to start thumbnail backup sign-in: ${err.message}`);
    }
  };

  const connectChannel = async (channelId: string) => {
    try {
      const { authUrl } = await fetchChannelAuthUrl(channelId);
      const width = 600;
      const height = 700;
      const left = window.screenX + (window.innerWidth - width) / 2;
      const top = window.screenY + (window.innerHeight - height) / 2;
      window.open(authUrl, `yt_oauth_${channelId}`, `width=${width},height=${height},top=${top},left=${left}`);
    } catch (err: any) {
      alert(`Failed to start Google OAuth: ${err.message}`);
    }
  };

  const handleConcurrencyChange = (val: number) => {
    const n = Math.max(1, Math.min(16, val));
    setConcurrency(n);
    localStorage.setItem('batch_concurrency', n.toString());
    setGlobalConcurrency(n);
  };

  // Prevent accidental close when fields are populated
  React.useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const hasEnteredData = groups.some(g => g.items.some(i => i.amazonUrl.trim() !== ''));
      if (isProcessing || hasEnteredData) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isProcessing, groups]);
  // Per-group bulk-count for the "add N rows" control
  const [bulkCounts, setBulkCounts] = useState<Record<string, number>>({});
  // Ref to current groups so the async batch loop always reads the latest state
  const groupsRef = useRef(groups);
  groupsRef.current = groups;

  const baseDirHandleRef = useRef<any>(null);
  const groupDirHandlesRef = useRef<Record<string, any>>({});
  const nextGroupNumber = useRef(Math.max(2, (restoredQueue?.groups.length || 1) + 1)); 
  const workerRunningRef = useRef(false);

  React.useEffect(() => {
    getHandle('singleModeOutputFolder').then(handle => {
      if (handle) baseDirHandleRef.current = handle;
    }).catch(console.error);
  }, []);

  // ── Per-item hard timeout ────────────────────────────────────────────────────
  // If ANY step inside processItem hangs (audio duration, stock video fetch,
  // AI call, or renderer), this race ensures the item fails cleanly after 10 min
  // instead of blocking the entire batch forever.
  const processItem = async (group: BatchGroup, item: BatchItem, fileIndex: number, groupDirHandle: any, multiGroupMode: boolean) => {
    // Dynamic timeout calculation:
    // Long-form (6-7 min) videos require AI multi-section copy + TTS synthesis + full render (up to 7-8 min real-time).
    // Provide generous headroom (minimum 30 mins for long-form, 20 mins for standard, plus 16 mins per additional channel).
    const isAllChannels = !group.targetChannelId || group.targetChannelId === 'all-channels' || group.targetChannelId === 'all';
    const estimatedChannelsCount = isAllChannels ? Math.max(channels.length, 6) : 1;
    const isLongForm = group.contentType === 'long' || contentType === 'long';
    const perChannelMins = isLongForm ? 16 : 8;
    const minTimeoutMins = isLongForm ? 35 : 20;
    const dynamicTimeoutMs = Math.max(minTimeoutMins * 60 * 1000, estimatedChannelsCount * perChannelMins * 60 * 1000);

    return Promise.race([
      _processItemInner(group, item, fileIndex, groupDirHandle, multiGroupMode),
      new Promise<void>((_, reject) =>
        setTimeout(
          () => reject(new Error(`Item processing timed out after ${Math.round(dynamicTimeoutMs / 60_000)} minutes — a network call or render step hung. The item has been marked as failed.`)),
          dynamicTimeoutMs
        )
      )
    ]);
  };

  const _processItemInner = async (group: BatchGroup, item: BatchItem, fileIndex: number, groupDirHandle: any, multiGroupMode: boolean) => {
    // Re-create this group's output subfolder if it vanished mid-run (renamed/moved/deleted on disk).
    const recreateGroupDir = async () => {
      const base = baseDirHandleRef.current;
      if (!base || !(await isDirHandleUsable(base))) {
        baseDirHandleRef.current = null;
        await forgetSavedOutputFolder();
        return null;
      }
      const safeName = group.name.replace(/[^a-zA-Z0-9_\-\s]/gi, '_').trim() || 'Export';
      const fresh = await base.getDirectoryHandle(safeName, { create: true });
      groupDirHandlesRef.current[group.id] = fresh;
      return fresh;
    };
    const handleSaveResult = (res: { savedTo: 'folder' | 'downloads'; dir: any; error?: string }) => {
      if (res.savedTo === 'folder') {
        groupDirHandle = res.dir;
        return;
      }
      if (groupDirHandle) {
        // Folder is gone: stop trying it for the rest of this run and tell the user once.
        console.warn(`[Batch] Output folder unavailable (${res.error}). Files were downloaded instead.`);
        groupDirHandle = null;
        delete groupDirHandlesRef.current[group.id];
        updateGroup(group.id, { hasCustomFolder: false, customFolderName: undefined });
      }
    };
    let audioUrl = '';
    const safeGroupName = group.name.replace(/[^a-zA-Z0-9_\-\s]/gi, '_').trim();
    const customPrefix = multiGroupMode ? `${safeGroupName}_` : '';
    
    try {
      // 1. Scrape — auto-retry up to 2 times with 3 s back-off for transient failures
      updateItem(group.id, item.id, { status: 'scraping', error: undefined, retryAttempt: 0, phase: 'Scraping Amazon page...' });
      let scrapeData: any;
      const MAX_SCRAPE_RETRIES = 2;
      for (let attempt = 0; attempt <= MAX_SCRAPE_RETRIES; attempt++) {
        if (attempt > 0) {
          updateItem(group.id, item.id, { retryAttempt: attempt });
          await new Promise(r => setTimeout(r, 3000 * attempt)); // 3 s, 6 s
        }
        const scrapeRes = await fetch('/api/scrape', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: item.amazonUrl, apiKey: scrapingBeeKey, scraperProvider }),
        });
        scrapeData = await scrapeRes.json();

        // SCRAPING BACK-OFF: If successful but NO images found, retry once with a 5s delay and extra wait
        if (scrapeRes.ok && (!scrapeData.mainImages || scrapeData.mainImages.length === 0) && attempt === 0) {
          console.warn(`Scrape returned 0 images. Backing off for 5s...`);
          updateItem(group.id, item.id, { status: 'scraping', error: 'Zero images found, retrying with delay...' });
          await new Promise(r => setTimeout(r, 5000));
          // Second attempt with "wait" parameter for slower JS pages
          const retryRes = await fetch('/api/scrape', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
              url: item.amazonUrl, 
              apiKey: scrapingBeeKey, 
              scraperProvider,
              extraWait: 5000 // We'll handle this in server.ts
            }),
          });
          scrapeData = await retryRes.json();
          if (retryRes.ok) break;
        }

        if (scrapeRes.ok) break; // success — exit retry loop
        if (attempt === MAX_SCRAPE_RETRIES) throw new Error(scrapeData.error || scrapeData.message || `HTTP error ${scrapeRes.status}`);
        console.warn(`Scrape attempt ${attempt + 1} failed, retrying...`, scrapeData.error);
      }

      // Pre-load images to sort by resolution (highest first) and filter out tiny blanks.
      // KEY: We clean each URL to its HQ (_SL1500_) form FIRST, then load via the proxy.
      // The loadImg result is keyed by the CLEANED src so resolution reflects the actual
      // HQ image the proxy serves, not the original thumbnail.
      updateItem(group.id, item.id, { phase: `Checking ${(scrapeData.mainImages || []).length} product images...` });
      const loadImg = (cleanedSrc: string) => new Promise<{src: string, resolution: number}>((resolve) => {
        const img = new Image();
        const timer = setTimeout(() => { img.src = ''; resolve({ src: cleanedSrc, resolution: 0 }); }, 15000); // a stuck image never blocks the batch
        img.onload = () => { clearTimeout(timer); resolve({ src: cleanedSrc, resolution: img.naturalWidth * img.naturalHeight }); };
        img.onerror = () => { clearTimeout(timer); resolve({ src: cleanedSrc, resolution: 0 }); };
        img.src = cleanedSrc.startsWith('data:') ? cleanedSrc : `/api/proxy-image?url=${encodeURIComponent(cleanedSrc)}`;
      });

      // Build cleaned HQ URL for every scraped image up-front.
      const srcCleanMap = new Map<string, string>(
        (scrapeData.mainImages || []).map((img: any) => [
          img.src,
          img.src.startsWith('data:') ? img.src : cleanAmazonImageUrl(img.src)
        ])
      );

      // Load each image via its CLEANED url so naturalWidth/naturalHeight measures
      // the real HQ image dimensions (not the thumbnail placeholder).
      const loaded = await Promise.all(
        (scrapeData.mainImages || []).map((img: any) => {
          const cleaned = srcCleanMap.get(img.src) || img.src;
          return loadImg(cleaned);
        })
      );

      const sortedMainImages = [...(scrapeData.mainImages || [])].sort((a, b) => {
        const cleanA = srcCleanMap.get(a.src) || a.src;
        const cleanB = srcCleanMap.get(b.src) || b.src;
        const resA = loaded.find(l => l.src === cleanA)?.resolution || 0;
        const resB = loaded.find(l => l.src === cleanB)?.resolution || 0;
        return resB - resA;
      }).filter(img => {
         const clean = srcCleanMap.get(img.src) || img.src;
         const res = loaded.find(l => l.src === clean)?.resolution || 0;
         // Require at least 300×300px (90,000 px²). This reliably rejects small thumbnail
         // tiles that pass SL1500_ injection but are only served at low resolution.
         return res > 90_000;
      }).map((img: any) => ({
        ...img,
        src: srcCleanMap.get(img.src) || img.src   // always use the cleaned HQ URL
      }));

      const productTitle = scrapeData.productTitle;
      
      let finalImages = sortedMainImages;
      if (group.useStockFootageOnly) {
         finalImages = [{ src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', alt: 'Stock Footage Only' }];
      }
      
      // URLs are already cleaned above; this pass is kept as a safe idempotent guard
      const allImages = finalImages.map((img: any) => ({
        ...img,
        src: img.src.startsWith('data:') ? img.src : cleanAmazonImageUrl(img.src)
      }));

      if (allImages.length === 0) throw new Error('No valid images found after filtering');

      // 2. Resolve Target Channels & Apply Persona Routing
      let targetChannelsToUpload: YouTubeChannelConfig[] = [];
      if (group.autoUploadToYouTube) {
        if (!group.targetChannelId || group.targetChannelId === 'all-channels' || group.targetChannelId === 'all') {
          // Focus plan: only active (not paused) channels; a channel at its daily cap still gets the
          // product (the server queues it for the next free slot) so routing stays one-product-one-channel.
          const active = channels.filter(c => !c.paused);
          targetChannelsToUpload = active.length > 0 ? active : DEFAULT_CHANNELS.filter(c => FOCUS_CHANNEL_IDS.includes(c.id));
        } else {
          const single = channels.find((c) => c.id === group.targetChannelId || c.channelId === group.targetChannelId);
          targetChannelsToUpload = single ? [single] : [channels[0] || DEFAULT_CHANNELS[0]];
        }
      } else {
        // Saving locally: process 1 video for the group's selected channel (prevents duplicating 9 times)
        const single = channels.find((c) => c.id === group.targetChannelId || c.channelId === group.targetChannelId || c.name === group.channelName);
        targetChannelsToUpload = [single || channels[0] || DEFAULT_CHANNELS[0]];
      }

      // Check product routing against channel constraints (Tope Lyrics audio check, Gadget Labs testing check)
      const explicitChannel = Boolean(group.targetChannelId && group.targetChannelId !== 'all-channels' && group.targetChannelId !== 'all');
      // Channel filters decide the ONE channel this product belongs to (a picked channel is re-routed
      // to the product's real channel; products no filter accepts are not uploaded).
      const channelFilters = await fetchChannelFilters();
      const { eligibleChannels, skippedSummary } = routeProductToChannels(productTitle, scrapeData, targetChannelsToUpload, {
        explicitChannel,
        filters: channelFilters,
        allChannels: channels.length > 0 ? channels : DEFAULT_CHANNELS,
        strict: Boolean(group.autoUploadToYouTube),
      });
      if (skippedSummary.length > 0) {
        console.log(`[Batch Routing] Product "${productTitle}":\n` + skippedSummary.map(s => `  • ${s.reason}`).join('\n'));
      }
      // Focus plan: one product → one niche channel. No niche match = no video (never fall back to every channel).
      if (eligibleChannels.length === 0) {
        const why = skippedSummary.map(s => s.reason).join(' ');
        throw new Error(`Skipped, no channel's filter accepts this product. ${why || productTitle.slice(0, 70)} (Edit the filters in the channel hub if this product should be allowed.)`);
      }
      const activeChannels = eligibleChannels;

      // Generate Content DNA for visual theme and stylistic randomness
      const dna = generateContentDNA(productTitle);
      console.log(`[ContentDNA] ${productTitle}: ${describeDNA(dna)}`);

      // Extract product features once per product
      updateItem(group.id, item.id, { phase: 'Analyzing product features...' });
      const productFeatures = await withTimeout(extractFeatures(aiProvider, productTitle), 90000, [] as string[]);

      // Fetch stock video URLs if needed (once per product)
      let bgVideoUrls: string[] | undefined = undefined;
      if (scrapeData.productVideos && scrapeData.productVideos.length > 0) {
        bgVideoUrls = scrapeData.productVideos;
      } else if (group.showStockFootage || group.useStockFootageOnly) {
        try {
          const { generateMultipleStockVideoKeywords, generateStockVideoKeywords } = await import('./utils/aiUtils');
          const fetchStockVideo = async (keyword: string): Promise<string | undefined> => {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 20_000);
            try {
              const res = await fetch('/api/stock-video', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ keyword }),
                signal: ctrl.signal,
              });
              const data = await res.json();
              return data.videoUrl as string | undefined;
            } catch (e: any) {
              if (e.name === 'AbortError') console.warn(`Stock video fetch timed out for keyword: "${keyword}"`);
              return undefined;
            } finally {
              clearTimeout(timer);
            }
          };

          if (group.useStockFootageOnly) {
            const keywords = await generateMultipleStockVideoKeywords(aiProvider, productTitle, 6);
            const urls = await Promise.all(keywords.map(fetchStockVideo));
            const validUrls = urls.filter(Boolean) as string[];
            if (validUrls.length > 0) bgVideoUrls = validUrls;
          } else {
            const keyword = await generateStockVideoKeywords(aiProvider, productTitle);
            const videoUrl = await fetchStockVideo(keyword);
            if (videoUrl) bgVideoUrls = [videoUrl];
          }
        } catch (err) {
          console.warn("Stock video fetch failed in batch", err);
        }
      }

      // Durations for intro/outro files (supports File or URL string).
      // Measured by server-side ffmpeg: a hidden <video> never loads metadata while the tab is
      // in the background, which used to freeze the batch at "scraping" indefinitely.
      updateItem(group.id, item.id, { phase: 'Preparing intro/outro...' });
      const getBatchFileDuration = (fileOrUrl: File | string | null): Promise<number> => getMediaDurationSafe(fileOrUrl, 20000);

      const [batchIntroDur, batchOutroDur] = await Promise.all([
        getBatchFileDuration(group.introVideo || null) /* focus plan: videos open straight on the hook */,
        getBatchFileDuration(group.outroVideo || `/api/channels/${activeChannels[0]?.id || 'gadget-verse'}/assets/outro`),
      ]);

      const renderFn = group.exportMethod === 'cpu' ? renderVideoWebCodecs : renderVideoBlob;
      const safeTitle = (scrapeData.productTitle || 'item').replace(/[^a-z0-9]/gi, '_').substring(0, 50);
      const uploadResultsList: { channelName: string; videoUrl?: string; type?: string; error?: string }[] = [];
      const itemUploadedChannels = new Set<string>();
      let successfulUploadsCount = 0;
      let queuedUploadsCount = 0; // saved on the server, uploads automatically when the channel may upload again
      let youtubeUploadFailed = false;
      let youtubeErrorMsg = '';
      const effectiveContentType = group.contentType || contentType || 'standard';
      // (The separate Stage 1 Selling Brief call was dropped: the lean writer reads the scrape directly.)

      // ── 3. GENERATE SEPARATE DEDICATED VIDEO FOR EACH ELIGIBLE CHANNEL ────────
      let lastMainScript = ''; // best grounded source for the Short
      let lastScriptSections: { section: string; text: string }[] = []; // for burned-in captions / section cards
      for (let cIdx = 0; cIdx < activeChannels.length; cIdx++) {
        const targetCh = activeChannels[cIdx];
        const chKey = targetCh.id;
        const chName = targetCh.name;
        const persona = targetCh.persona;
        const chProgressBase = Math.round((cIdx / activeChannels.length) * 100);
        const chProgressSpan = Math.round(100 / activeChannels.length);

        console.log(`[Batch] >>> Generating dedicated video for channel [${cIdx + 1}/${activeChannels.length}]: "${chName}" (${persona.tagline})`);
        updateItem(group.id, item.id, {
          status: 'generating_audio',
          progress: chProgressBase + 2,
          phase: `[${cIdx + 1}/${activeChannels.length}: ${chName}] Script & Audio...`
        });

        // 3A. Channel-specific script + voiceover. Lean one-call writer + duration fitter: the real
        // voiceover lands in the target window (standard = 3:45–4:05) and always ends with the
        // verdict, disclosure and CTA. (Replaces the slow 8-stage engine + "retry if < 130 s".)
        let script = '';
        let channelAudioBlob: Blob | null = null;
        let channelAudioUrl = '';
        try {
          // This channel's intro/outro length, so the finished video (not just the voiceover) hits the window.
          const [chIntroDur, chOutroDur] = await Promise.all([
            getBatchFileDuration(group.introVideo || null),
            getBatchFileDuration(group.outroVideo || `/api/channels/${chKey}/assets/outro`),
          ]);
          const fitted = await generateFittedScriptAndAudio({
            extraSeconds: (chIntroDur || 0) + (chOutroDur || 0),
            provider: aiProvider,
            data: buildLeanProductData({
              title: productTitle,
              bullets: scrapeData.featureBullets,
              specs: scrapeData.specsList,
              description: scrapeData.productDescription,
              reviewsSummary: scrapeData.reviewsSummary,
              reviewSnippets: scrapeData.userReviewSnippets,
            }),
            contentType: effectiveContentType === 'long' ? 'long' : 'standard',
            voice: persona.recommendedVoice || 'en-US-AndrewMultilingualNeural',
            personaRate: persona.rateAdjust,
            persona,
            onPhase: (p) => updateItem(group.id, item.id, { phase: `[${cIdx + 1}/${activeChannels.length}: ${chName}] ${p}` }),
          });
          script = fitted.script.script;
          lastMainScript = script;
          lastScriptSections = fitted.script.sections;
          registerScriptSections(fitted.script.sections);
          channelAudioBlob = fitted.audioBlob;
          channelAudioUrl = URL.createObjectURL(channelAudioBlob);
          console.log(`[Batch] [${chName}] Voiceover ${Math.floor(fitted.duration / 60)}m ${Math.round(fitted.duration % 60)}s (${fitted.script.wordCount} words)${fitted.inRange ? '' : ' — closest achievable length'}`);
        } catch (scriptErr: any) {
          console.error(`[Batch] [${chName}] script/voiceover failed:`, scriptErr);
          updateItem(group.id, item.id, { status: 'error', error: `[${chName}] Script/voiceover failed: ${scriptErr?.message || scriptErr}` });
          script = '';
        }

        // Empty script (AI returned nothing) — skip
        // this channel and move on to the next one. (Gate findings no longer
        // block: strict mode is off.)
        //
        if (!script) continue;

        if (!channelAudioUrl || !channelAudioBlob) {
          throw new Error(`Failed to generate a script/voiceover of sufficient quality for "${chName}".`);
        }

        // 3B. Generate Channel-Specific Metadata & Thumbnail
        updateItem(group.id, item.id, {
          status: 'generating_metadata',
          progress: chProgressBase + Math.round(chProgressSpan * 0.2),
          phase: `[${cIdx + 1}/${activeChannels.length}: ${chName}] SEO & Metadata...`
        });

        const effectiveAffiliateLink = (item.affiliateLink || item.amazonUrl || '').trim();
        const metaDataObj = await generateMetadata(
          aiProvider,
          productTitle,
          effectiveAffiliateLink,
          chName,
          item.alibabaAffiliateLink,
          dna.titleFormula,
          persona,
          {
            script,
            bullets: scrapeData.featureBullets,
            specs: scrapeData.specsList,
          }
        );

        // Generate Channel-branded 1920x1080 Thumbnail
        let thumbnailBlob: Blob | null = null;
        try {
          const mainImage = allImages.length > 0 ? allImages[0].src : (scrapeData.mainImages && scrapeData.mainImages.length > 0 ? (typeof scrapeData.mainImages[0] === 'string' ? scrapeData.mainImages[0] : scrapeData.mainImages[0].src) : '');
          if (mainImage) {
            // Listing order first: Amazon's main image is the clean, product-only shot.
            const listingImgs: string[] = (scrapeData.mainImages || []).map((im: any) => typeof im === 'string' ? im : im?.src).filter(Boolean);
            thumbnailBlob = await generateThumbnailBlob({
              productTitle,
              imageSrc: listingImgs[0] || mainImage,
              imageCandidates: [...listingImgs, ...allImages.map((im: any) => im.src)],
              specs: scrapeData.specsList,
              bullets: scrapeData.featureBullets,
              price: scrapeData.price,
              channelName: chName,
              layout: dna.thumbnailLayout || 'reaction',
            });
          }
        } catch (thumbErr) {
          console.warn(`Thumbnail warning for ${chName}:`, thumbErr);
        }

        // Measure actual audio duration for accurate chapters
        const channelAudioDuration: number = await getAudioBlobDuration(channelAudioBlob);

        const batchChapters = generateChapters({
          introDuration: batchIntroDur,
          outroDuration: batchOutroDur,
          audioDuration: channelAudioDuration,
          contentType: effectiveContentType,
          scriptText: script,
          productName: getSeoProductName(productTitle),
        });

        const youtubeDescription = insertChaptersAfterBuyLinks(metaDataObj.description, batchChapters);
        const fullTextExport = `TITLE:\n${metaDataObj.title}\n\nDESCRIPTION:\n${youtubeDescription}\n\n📌 PINNED COMMENT (Copy & Pin to Top of Comments):\n${metaDataObj.pinnedComment}\n\nTAGS:\n${metaDataObj.tags}`;

        // 3C. Render Channel Dedicated Video
        updateItem(group.id, item.id, {
          status: 'rendering',
          progress: chProgressBase + Math.round(chProgressSpan * 0.4),
          phase: `[${cIdx + 1}/${activeChannels.length}: ${chName}] Rendering Video...`
        });

        const effectiveBatchIntro = group.introVideo || null; // no channel intro clip: the hook is the first thing viewers hear
        const effectiveBatchOutro = group.outroVideo || `/api/channels/${chKey}/assets/outro`;
        const effectiveBatchMusic = group.bgMusic || `/api/channels/${chKey}/assets/bg-music`;

        const videoBlob = await renderFn(
          group.useStockFootageOnly ? [] : allImages,
          channelAudioUrl,
          effectiveBatchIntro,
          effectiveBatchOutro,
          effectiveBatchMusic,
          (progress, phase) => {
            const currentOverall = chProgressBase + Math.round((progress / 100) * chProgressSpan * 0.45);
            updateItem(group.id, item.id, {
              progress: Math.min(99, currentOverall),
              phase: `[${cIdx + 1}/${activeChannels.length}: ${chName}] ${phase}`
            });
          },
          videoFormat,
          null,
          productFeatures,
          group.showSocialOverlay,
          chName,
          group.showQRCode,
          item.affiliateLink,
          bgVideoUrls,
          persona.thumbScheme ?? dna.themeIndex,
          dna.ctaVariant,
          dna.overlayLayout,
          30,
          group.bgMusicVolume ?? 0.20,
          { sections: lastScriptSections, ...(() => { const sn = searchName(productTitle); return sn.base.split(' ').length >= 2 ? { productName: sn.base, productSub: `${sn.noun || 'Product'} review` } : {}; })() }
        );

        if (!videoBlob) {
          throw new Error(`Render pipeline failed for channel "${chName}".`);
        }

        const ext = videoBlob.type.includes('mp4') ? 'mp4' : 'webm';
        const channelFilePrefix = `${customPrefix}${safeTitle}_${chKey}`;

        // 3D. Save Channel Dedicated Video, Metadata & Thumbnail to Disk
        updateItem(group.id, item.id, {
          status: 'saving',
          phase: `[${cIdx + 1}/${activeChannels.length}: ${chName}] Saving files...`
        });

        {
          // Never throws: falls back to a re-created folder, then to Downloads, so the
          // finished render is never lost and the YouTube upload below still runs.
          const saveRes = await saveFilesSafely({
            dir: groupDirHandle,
            recreate: recreateGroupDir,
            downloadPrefix: !groupDirHandle && multiGroupMode ? `${group.name}_` : '',
            files: [
              { name: `${channelFilePrefix}.${ext}`, data: videoBlob },
              { name: `${channelFilePrefix}.txt`, data: fullTextExport },
              { name: `${channelFilePrefix}_description.txt`, data: youtubeDescription },
              { name: `${channelFilePrefix}_thumb.jpg`, data: thumbnailBlob },
            ],
          });
          handleSaveResult(saveRes);
          if (saveRes.savedTo === 'downloads' && saveRes.error) {
            updateItem(group.id, item.id, {
              phase: `[${cIdx + 1}/${activeChannels.length}: ${chName}] Output folder missing - saved to Downloads`
            });
          }
        }

        // 3E. Auto-Upload this Channel's Dedicated Video to YouTube
        if (group.autoUploadToYouTube) {
          const itemFlightKey = `${item.id}:${chKey}`;
          if (!sessionInFlightUploadKeys.has(itemFlightKey) && !itemUploadedChannels.has(chKey)) {
            sessionInFlightUploadKeys.add(itemFlightKey);
            try {
              updateItem(group.id, item.id, {
                status: 'uploading_youtube',
                phase: `Uploading Dedicated Video → ${chName}`
              });

              console.log(`[Batch] Auto-uploading dedicated video to "${chName}" (${cIdx + 1}/${activeChannels.length})...`);
              const uploadRes = await uploadVideoToYouTube({
                channelIdOrAlias: chKey,
                videoBlob,
                thumbnailBlob: thumbnailBlob || undefined,
                title: metaDataObj.title || scrapeData.productTitle,
                description: youtubeDescription,
                amazonUrl: item.amazonUrl,
                pinnedComment: metaDataObj.pinnedComment,
                tags: metaDataObj.tags ? metaDataObj.tags.split(',').map((t: string) => t.trim()) : [],
                privacyStatus: 'public',
                allowDuplicate: false, // Strict duplicate upload prevention
                videoKind: 'long',
                asin: (item.amazonUrl.match(/(?:dp|gp\/product)\/([A-Z0-9]{10})/i) || [])[1],
                categoryId: youtubeCategoryFor('review'),
                playlistTitle: pickPlaylist(persona, productTitle),
                productTitle,
                productPrice: scrapeData.price || undefined,
                productBreadcrumb: scrapeData.breadcrumb || undefined,
                onProgress: (pct) => {
                  updateItem(group.id, item.id, {
                    phase: `${chName} (${pct}%)`
                  });
                }
              });

              if (uploadRes.success && uploadRes.videoId) {
                console.log(`[Batch] ✓ YouTube upload success for "${chName}": ${uploadRes.videoUrl}`);
                itemUploadedChannels.add(chKey);
                successfulUploadsCount++;
                uploadResultsList.push({ channelName: `${chName}`, videoUrl: uploadRes.videoUrl });
              } else if (uploadRes.queued) {
                queuedUploadsCount++;
                console.info(`[Batch] ⏸ ${chName}: ${uploadRes.error}`);
                uploadResultsList.push({ channelName: `${chName}`, type: 'queued', error: uploadRes.error });
                updateItem(group.id, item.id, { phase: `${chName}: paused by YouTube's upload limit, video queued` });
              } else {
                console.warn(`[Batch] YouTube upload warning for "${chName}": ${uploadRes.error}`);
                uploadResultsList.push({ channelName: `${chName}`, error: uploadRes.error || 'Upload failed' });
                if (uploadRes.isQuotaExceeded) {
                  setChannels((prev) => prev.map((c) => (c.id === chKey || c.channelId === chKey) ? { ...c, isQuotaExceeded: true, statusMessage: uploadRes.resumeAt ? `Paused until ${new Date(uploadRes.resumeAt).toLocaleString()}` : 'Upload limit reached' } : c));
                }
              }
            } catch (upErr: any) {
              console.error(`[Batch] YouTube upload error for "${chName}":`, upErr);
              uploadResultsList.push({ channelName: chName, error: upErr.message || 'Upload error' });
            } finally {
              sessionInFlightUploadKeys.delete(itemFlightKey);
            }
          }
        }

        // Cleanup audio URL for this channel to free memory
        URL.revokeObjectURL(channelAudioUrl);
      }

      // ── 4. HIGH-RETENTION 9:16 YOUTUBE SHORT GENERATION ───────────────────────
      if (group.createShorts !== false) {
        try {
          updateItem(group.id, item.id, { progress: 95, phase: 'Generating YouTube Short (30-45s)...' });
          console.log(`[Batch] Generating 9:16 YouTube Short for: ${scrapeData.productTitle}`);

          const asinMatch = item.amazonUrl.match(/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
          const asin = asinMatch ? asinMatch[1] : '';

          const shortsPlan = await generateShortsPlan(aiProvider, {
            title: scrapeData.productTitle,
            price: scrapeData.price || '',
            asin: asin,
            features: productFeatures,
            pros: [],
            cons: [],
            category: 'tech',
            affiliateTag: OWN_ASSOCIATE_TAG,
            displayName: getSeoProductName(scrapeData.productTitle),
            affiliateLink: item.affiliateLink || item.amazonUrl,
            bullets: scrapeData.featureBullets,
            specs: scrapeData.specsList,
            reviewsSummary: scrapeData.reviewsSummary,
            reviewSnippets: scrapeData.userReviewSnippets,
            mainScript: lastMainScript,
          });

          // Synthesize TTS voiceover for Short with confident voice & punchy rate
          let ttsShortRes: Response | null = null;
          const cleanedShortScript = cleanScript(shortsPlan.audioScript);

          // Phase 1.5 fail-closed: the short must pass the fact gates too —
          // an unverified short is never voiced, rendered or uploaded.
          const shortsGate = await recheckScriptGates(aiProvider, {
            title: scrapeData.productTitle,
            bullets: scrapeData.featureBullets,
            specs: scrapeData.specsList,
            price: scrapeData.price,
            customersSay: scrapeData.reviewsSummary,
            reviews: scrapeData.userReviewSnippets,
          }, cleanedShortScript);
          // Strict mode is off: gate findings on the short are logged, never blocking.
          if (shortsGate.status === 'needs_review') {
            console.warn('[Batch] Short script gate findings (not blocking):', shortsGate.blockingIssues.slice(0, 3).map((i) => `[${i.gate}] ${i.detail}`).join(' | '));
          }

          for (let sAttempt = 1; sAttempt <= 2; sAttempt++) {
            const ttsAbort = new AbortController();
            const ttsTimer = setTimeout(() => ttsAbort.abort(), 240_000);
            try {
              ttsShortRes = await fetch('/api/tts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  text: cleanedShortScript,
                  voice: activeChannels[0]?.persona?.recommendedVoice || 'en-US-AndrewMultilingualNeural',
                  rate: '+4%',
                }),
                signal: ttsAbort.signal,
              });
              clearTimeout(ttsTimer);
              if (ttsShortRes.ok) break;
            } catch (err: any) {
              clearTimeout(ttsTimer);
              console.warn(`Shorts TTS attempt ${sAttempt} warning:`, err.message);
            }
            if (sAttempt < 2) await new Promise((r) => setTimeout(r, 1000));
          }

          if (ttsShortRes && ttsShortRes.ok) {
            const shortsAudioBlob = await ttsShortRes.blob();
            if (shortsAudioBlob.size > 1000) {
              updateItem(group.id, item.id, { phase: 'Rendering 1080x1920 Short...' });
            const shortsVideoBlob = await renderShortsVideoBlob({
              plan: shortsPlan,
              productImages: allImages,
              stockVideos: [],
              audioBlob: shortsAudioBlob,
              bgMusicFile: group.bgMusic || `/api/channels/${activeChannels[0]?.id || 'gadget-verse'}/assets/bg-music`,
              affiliateLink: item.affiliateLink || item.amazonUrl,
              onProgress: (p, phase) => {
                updateItem(group.id, item.id, { phase: `[Short] ${phase}` });
              },
              bgMusicVolume: group.bgMusicVolume ?? 0.20
            });

            if (shortsVideoBlob) {
              const shortsExportText = `TITLE:\n${shortsPlan.seoTitle}\n\nDESCRIPTION:\n${shortsPlan.seoDescription}\n\n📌 PINNED COMMENT (Copy & Pin to Top of Comments):\n${shortsPlan.pinnedComment}\n\nTAGS:\n#Shorts, gadget review, tech review, amazon deals`;

              handleSaveResult(await saveFilesSafely({
                dir: groupDirHandle,
                recreate: recreateGroupDir,
                downloadPrefix: !groupDirHandle && multiGroupMode ? `${group.name}_` : '',
                files: [
                  { name: `${customPrefix}${safeTitle}_SHORTS_9x16.mp4`, data: shortsVideoBlob },
                  { name: `${customPrefix}${safeTitle}_SHORTS_metadata.txt`, data: shortsExportText },
                ],
              }));

              // Auto-upload Short to target channel(s) only if explicitly enabled
              if (group.autoUploadShortsToYouTube) {
                // Focus plan: the Short goes only to the channel that owns the product (never to every channel).
                const targetShortChannels = activeChannels.slice(0, 1);

                for (const shortChan of targetShortChannels) {
                  if (!shortChan) continue;
                  try {
                    console.log(`[Batch] Auto-uploading 9:16 YouTube Short to channel "${shortChan.name}"...`);
                    updateItem(group.id, item.id, { phase: `Uploading Short → ${shortChan.name}` });
                    const shortUploadRes = await uploadVideoToYouTube({
                      channelIdOrAlias: shortChan.id,
                      videoBlob: shortsVideoBlob,
                      title: shortsPlan.seoTitle,
                      description: shortsPlan.seoDescription,
                      amazonUrl: item.amazonUrl,
                      pinnedComment: shortsPlan.pinnedComment,
                      tags: shortsPlan.seoTags || ['shorts', getSeoProductName(scrapeData.productTitle).toLowerCase()],
                      privacyStatus: 'public',
                      allowDuplicate: false, // Strict duplicate upload prevention
                      videoKind: 'short',
                      asin,
                      categoryId: youtubeCategoryFor('review'),
                      playlistTitle: pickPlaylist(activeChannels[0]?.persona, productTitle),
                      productTitle,
                      productPrice: scrapeData.price || undefined,
                      productBreadcrumb: scrapeData.breadcrumb || undefined,
                      onProgress: (pct) => {
                        updateItem(group.id, item.id, { phase: `${shortChan.name} Short (${pct}%)` });
                      }
                    });
                    if (shortUploadRes.success && shortUploadRes.videoId) {
                      console.log(`[Batch] ✓ YouTube Short SUCCESS: ${shortUploadRes.videoUrl} (Channel: ${shortChan.name})`);
                      uploadResultsList.push({ channelName: `${shortChan.name} (Short)`, videoUrl: shortUploadRes.videoUrl });
                      successfulUploadsCount++;
                    } else if (shortUploadRes.queued) {
                      queuedUploadsCount++;
                      console.info(`[Batch] ⏸ ${shortChan.name} (Short): ${shortUploadRes.error}`);
                      uploadResultsList.push({ channelName: `${shortChan.name} (Short)`, type: 'queued', error: shortUploadRes.error });
                    } else {
                      console.warn(`[Batch] YouTube Short upload warning for "${shortChan.name}":`, shortUploadRes.error);
                      uploadResultsList.push({ channelName: `${shortChan.name} (Short)`, error: shortUploadRes.error || 'Short upload failed' });
                      if (shortUploadRes.isQuotaExceeded) {
                        setChannels((prev) => prev.map((c) => (c.id === shortChan.id || c.channelId === shortChan.id) ? { ...c, isQuotaExceeded: true, statusMessage: 'Daily Limit Reached (Resets in 24h)' } : c));
                      }
                    }
                  } catch (sUpErr: any) {
                    console.error(`[Batch] YouTube Short upload error for "${shortChan.name}":`, sUpErr);
                    uploadResultsList.push({ channelName: `${shortChan.name} (Short)`, error: sUpErr.message || 'Short upload error' });
                  }
                }
              }
            }
          } else {
            console.warn('[Batch] Shorts audio blob was too small or truncated:', shortsAudioBlob?.size);
          }
        }
      } catch (shortsErr: any) {
          console.warn('[Batch] YouTube Shorts generation encountered a non-fatal error:', shortsErr.message);
          // Phase 1.5: surface gate failures (needs_review) in the item phase so
          // the user can see WHY the short is missing, not just that it is.
          if (/needs_review|fact-grounding gates/.test(String(shortsErr.message))) {
            updateItem(group.id, item.id, { phase: `Short skipped — ${shortsErr.message}` });
          }
        }
      }

      if (group.autoUploadToYouTube) {
        fetchYouTubeChannels().then((data) => {
          if (data && data.length > 0) setChannels(data);
        }).catch(console.warn);

        const successfulList = uploadResultsList.filter((r) => r.videoUrl) as { channelName: string; videoUrl: string }[];
        if (successfulUploadsCount > 0) {
          const firstUrl = successfulList[0]?.videoUrl;
          updateItem(group.id, item.id, {
            uploadedVideoUrl: firstUrl,
            uploadedVideoUrls: successfulList
          });
        } else if (queuedUploadsCount > 0 && uploadResultsList.every(r => r.videoUrl || r.type === 'queued')) {
          // Nothing failed: the channel is paused and the server will upload these automatically.
          updateItem(group.id, item.id, { phase: `Queued: ${queuedUploadsCount} upload(s) will go out automatically when YouTube allows` });
        } else if (activeChannels.length > 0) {
          youtubeUploadFailed = true;
          youtubeErrorMsg = uploadResultsList.map((r) => `${r.channelName}: ${r.error}`).join('; ');
        }
      }

      if (youtubeUploadFailed) {
        updateItem(group.id, item.id, { 
          status: 'error', 
          error: `Video saved locally, but YouTube upload failed: ${youtubeErrorMsg}` 
        });
      } else {
        updateItem(group.id, item.id, { status: 'completed' });
      }

    } catch (err: any) {
      console.error("Batch item error:", err);
      updateItem(group.id, item.id, { status: 'error', error: err.message });
    } finally {
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
      // Audio memory cleanup is now handled safely within renderVideoBlob's finally
      // block without destroying the context entirely (which breaks autoplay rules).
    }
  };

  // ── BUYING GUIDE / COMPARISON (focus plan): one video for all products in the group ──────────
  // A group set to "Buying guide" turns its 2-5 product links into ONE "Top N" (or "A vs B") video:
  // countdown script, each product shown (with its rank badge) while it is discussed, every product's
  // link in the description, uploaded to the niche channel most of the products belong to.
  const processGuideGroup = async (group: BatchGroup, items: BatchItem[], groupDirHandle: any, multiGroupMode: boolean) => {
    const setAll = (patch: Partial<BatchItem>) => items.forEach(it => updateItem(group.id, it.id, patch));
    let audioUrl = '';
    try {
      if (items.length < 2 || items.length > 5) throw new Error(`A buying guide needs 2 to 5 product links in the group (it has ${items.length}).`);

      // 1. Scrape every product (best pick first: the group's order is the ranking, #1 = first link).
      let products: GuideProduct[] = [];
      const productCrumbs: (string[] | undefined)[] = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        setAll({ status: 'scraping', error: undefined, phase: `Guide: reading product ${i + 1}/${items.length}...` });
        let sd: any = null;
        for (let attempt = 0; attempt <= 2 && !sd; attempt++) {
          if (attempt > 0) await new Promise(r => setTimeout(r, 3000 * attempt));
          const res = await fetch('/api/scrape', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: it.amazonUrl, apiKey: scrapingBeeKey, scraperProvider, extraWait: attempt > 0 ? 5000 : undefined }),
          });
          const j = await res.json().catch(() => ({}));
          if (res.ok && (j.mainImages || []).length > 0) sd = j;
          else if (attempt === 2) throw new Error(`Product ${i + 1}: ${j.error || 'no images found on the Amazon page'}`);
        }
        const imgs: string[] = (sd.mainImages || [])
          .map((im: any) => (typeof im === 'string' ? im : im?.src))
          .filter(Boolean)
          .map((src: string) => (src.startsWith('data:') ? src : cleanAmazonImageUrl(src)))
          .slice(0, 4);
        products.push(toGuideProduct(sd, it.amazonUrl, (it.affiliateLink || '').trim() || undefined, imgs));
        productCrumbs.push(Array.isArray(sd.breadcrumb) ? sd.breadcrumb : undefined);
      }

      // 2. Channel (strict channel filters): every product is classified; the guide goes to the channel
      // most products belong to (the group's picked channel wins if at least 2 products are its type),
      // and products that belong to another channel or to none are left out of this guide.
      const explicit = Boolean(group.targetChannelId && group.targetChannelId !== 'all-channels' && group.targetChannelId !== 'all');
      const channelFilters = await fetchChannelFilters();
      const activePool = channels.filter(c => !c.paused);
      const routed = products.map((p, i) => {
        const r = routeProductToChannels(p.data.title, { price: p.price, breadcrumb: productCrumbs[i] }, activePool, { filters: channelFilters, allChannels: channels });
        return { p, e: r.eligibleChannels[0], why: r.skippedSummary.map(x => x.reason).join(' ') };
      });
      const votes = new Map<string, { n: number; persona: ChannelPersona; name: string; firstRank: number }>();
      routed.forEach((x, i) => {
        if (!x.e) return;
        const v = votes.get(x.e.id) || { n: 0, persona: x.e.persona, name: x.e.name, firstRank: i };
        v.n++;
        votes.set(x.e.id, v);
      });
      const picked = explicit ? [...votes.entries()].find(([id]) => id === group.targetChannelId || channels.find(c => c.id === id)?.channelId === group.targetChannelId) : undefined;
      const winner = (picked && picked[1].n >= 2 ? picked : undefined)
        || [...votes.entries()].sort((a, b) => b[1].n - a[1].n || a[1].firstRank - b[1].firstRank)[0];
      if (!winner || winner[1].n < 2) {
        const reasons = routed.map((x, i) => `#${i + 1} ${x.p.name}: ${x.e ? x.e.name : 'no channel'}${x.e ? '' : ` (${x.why})`}`).join('; ');
        throw new Error(`A buying guide needs at least 2 products for the same channel. ${reasons}`);
      }
      const dropped = routed.filter(x => x.e?.id !== winner[0]);
      if (dropped.length) {
        console.warn(`[Guide] Left out (not ${winner[1].name} products): ${dropped.map(x => `${x.p.name} → ${x.e?.name || 'none'}`).join(', ')}`);
        setAll({ phase: `Guide: left out ${dropped.length} product(s) that belong to another channel` });
      }
      if (picked && picked[0] !== winner[0]) console.warn(`[Guide] Picked channel has fewer than 2 matching products; guide goes to ${winner[1].name}.`);
      products = routed.filter(x => x.e?.id === winner[0]).map(x => x.p);
      const topic = buildGuideTopic(products);
      console.log(`[Guide] ${topic.title} (${products.map(p => p.name).join(', ')}) → ${winner[1].name}`);
      const [chKey, { persona, name: chName }] = winner;

      // 3. Script + voiceover fitted to 6-8 minutes (outro only: guides open straight on the hook).
      const outroSrc = group.outroVideo || `/api/channels/${chKey}/assets/outro`;
      const outroDur = await getMediaDurationSafe(outroSrc, 20000);
      setAll({ status: 'generating_audio', phase: `Guide → ${chName}: writing script...` });
      const fitted = await generateFittedScriptAndAudio({
        provider: aiProvider,
        data: buildGuideData(products, topic),
        contentType: 'guide',
        voice: persona.recommendedVoice || 'en-US-AndrewMultilingualNeural',
        personaRate: persona.rateAdjust,
        persona,
        extraSeconds: outroDur || 0,
        writer: (words) => writeGuideScript(aiProvider, products, topic, words, persona),
        cta: guideCta(topic, products.length),
        onPhase: (p) => setAll({ phase: `Guide → ${chName}: ${p}` }),
      });
      registerScriptSections(fitted.script.sections);
      audioUrl = URL.createObjectURL(fitted.audioBlob);
      const audioSeconds = await getAudioBlobDuration(fitted.audioBlob);

      // 4. Segments (which product is on screen when), chapters and metadata.
      const segments = buildGuideSegments(fitted.script.sections, products, audioSeconds, topic);
      const chapters = buildGuideChapters(segments, products);
      const meta = buildGuideMetadata(products, topic, chapters, chName);
      const offsets: number[] = [];
      let acc = 0;
      for (const p of products) { offsets.push(acc); acc += p.images.length; }
      const allImages = products.flatMap(p => p.images.map(src => ({ src, alt: p.name })));
      const longform = {
        sections: fitted.script.sections,
        productName: topic.title.split(':')[0].trim(),
        productSub: topic.kind === 'versus' ? 'Head-to-head' : 'Buying guide',
        segments: segments.map(s => ({
          start: s.startSec,
          end: s.endSec,
          rank: s.rank || undefined,
          title: s.rank ? products[s.product].name : undefined,
          // Show only this product's images while it is discussed (renderer field; ignored if unsupported).
          imageRange: { from: offsets[s.product], to: offsets[s.product] + products[s.product].images.length },
        })),
      };

      // 5. Thumbnail (best pick's photo + topic) and render.
      setAll({ status: 'generating_metadata', phase: `Guide → ${chName}: thumbnail...` });
      let thumbnailBlob: Blob | null = null;
      try {
        thumbnailBlob = await generateThumbnailBlob({
          productTitle: topic.title,
          imageSrc: products[0].images[0],
          imageCandidates: products.flatMap(p => p.images),
          extraImageSrcs: products.slice(1, 3).map(p => p.images[0]).filter(Boolean),
          lines: topic.kind === 'top'
            ? [`TOP ${products.length}`, topic.priceCap ? `UNDER $${topic.priceCap}` : 'WHICH ONE?']
            : ['VS', 'WHICH ONE?'],
          specs: [],
          bullets: [],
          price: '',
          channelName: chName,
          layout: 'reaction',
        });
      } catch (e) {
        console.warn('[Guide] thumbnail warning:', e);
      }

      setAll({ status: 'rendering', phase: `Guide → ${chName}: rendering...` });
      const dna = generateContentDNA(topic.title);
      const renderFn = group.exportMethod === 'cpu' ? renderVideoWebCodecs : renderVideoBlob;
      const videoBlob = await (renderFn as any)(
        allImages,
        audioUrl,
        null,
        outroSrc,
        group.bgMusic || `/api/channels/${chKey}/assets/bg-music`,
        (progress: number, phase: string) => setAll({ progress: Math.min(99, Math.round(progress)), phase: `Guide → ${chName}: ${phase}` }),
        videoFormat,
        null,
        [],
        group.showSocialOverlay,
        chName,
        group.showQRCode,
        (products[0].affiliateLink || products[0].amazonUrl),
        undefined,
        persona.thumbScheme ?? dna.themeIndex,
        dna.ctaVariant,
        dna.overlayLayout,
        30,
        group.bgMusicVolume ?? 0.20,
        longform,
      );
      if (!videoBlob) throw new Error('Render failed for the buying guide.');

      // 6. Save, then upload (no product ASIN: a guide never blocks a product's own review).
      setAll({ status: 'saving', phase: `Guide → ${chName}: saving...` });
      const safeGroupName = group.name.replace(/[^a-zA-Z0-9_\-\s]/gi, '_').trim();
      const prefix = `${multiGroupMode ? `${safeGroupName}_` : ''}${topic.title.replace(/[^a-z0-9]/gi, '_').slice(0, 50)}_${chKey}`;
      const ext = videoBlob.type.includes('mp4') ? 'mp4' : 'webm';
      const fullText = `TITLE:\n${meta.title}\n\nDESCRIPTION:\n${meta.description}\n\n📌 PINNED COMMENT:\n${meta.pinnedComment}\n\nTAGS:\n${meta.tags.join(', ')}`;
      await saveFilesSafely({
        dir: groupDirHandle,
        recreate: async () => null,
        downloadPrefix: '',
        files: [
          { name: `${prefix}.${ext}`, data: videoBlob },
          { name: `${prefix}_metadata.txt`, data: fullText },
          { name: `${prefix}_description.txt`, data: meta.description },
          ...(thumbnailBlob ? [{ name: `${prefix}_thumb.jpg`, data: thumbnailBlob }] : []),
        ],
      });

      if (group.autoUploadToYouTube) {
        setAll({ status: 'uploading_youtube', phase: `Guide → uploading to ${chName}...` });
        const up = await uploadVideoToYouTube({
          channelIdOrAlias: chKey,
          videoBlob,
          thumbnailBlob: thumbnailBlob || undefined,
          title: meta.title,
          description: meta.description,
          pinnedComment: meta.pinnedComment,
          tags: meta.tags,
          privacyStatus: 'public',
          allowDuplicate: false,
          videoKind: 'long',
          categoryId: youtubeCategoryFor(topic.kind === 'versus' ? 'comparison' : 'guide'),
          playlistTitle: `${topic.typePlural} Buying Guides`,
          guideProducts: products.map(p => ({ title: p.data.title, price: p.price ? String(p.price) : undefined })),
          onProgress: (pct) => setAll({ phase: `Guide → ${chName} (${pct}%)` }),
        });
        if (up.success && up.videoUrl) {
          setAll({ status: 'completed', uploadedVideoUrl: up.videoUrl, uploadedVideoUrls: [{ channelName: chName, videoUrl: up.videoUrl }], phase: up.publishAt ? `Scheduled for ${new Date(up.publishAt).toLocaleString()}` : 'Uploaded' });
        } else if (up.queued) {
          setAll({ status: 'completed', phase: `Queued: ${up.error}` });
        } else {
          setAll({ status: 'error', error: `Guide saved locally, but the YouTube upload failed: ${up.error}` });
        }
      } else {
        setAll({ status: 'completed', phase: 'Guide saved' });
      }
    } catch (err: any) {
      console.error('[Guide] error:', err);
      setAll({ status: 'error', error: err?.message || 'Buying guide failed' });
    } finally {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    }
  };

  const retrySingleItem = async (groupId: string, itemId: string) => {
    const defaultGroup = groupsRef.current.find(g => g.id === groupId);
    if (!defaultGroup) return;
    const group = {
      ...defaultGroup,
      validItems: defaultGroup.items.filter(i => i.amazonUrl.trim() !== '')
    };
    const validItemIndex = group.validItems.findIndex(i => i.id === itemId);
    if (validItemIndex === -1) return;
    const item = group.validItems[validItemIndex];

    const fileIndex = validItemIndex + 1;
    let groupDirHandle = groupDirHandlesRef.current[groupId] || baseDirHandleRef.current || null;

    if (groupDirHandle && !(await isDirHandleUsable(groupDirHandle, { requestPermission: true }))) {
      console.warn('[Batch] Saved output folder is missing or not permitted; files will be downloaded instead.');
      if (groupDirHandle === baseDirHandleRef.current) {
        baseDirHandleRef.current = null;
        await forgetSavedOutputFolder();
      }
      delete groupDirHandlesRef.current[groupId];
      updateGroup(groupId, { hasCustomFolder: false, customFolderName: undefined });
      groupDirHandle = null;
    }

    const multiGroupMode = groupsRef.current.filter(g => g.items.some(i => i.amazonUrl.trim() !== '')).length > 1;

    try {
      const audioCtx = getAudioContext();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
    } catch (e) {
      console.warn("Could not resume audio setup", e);
    }

    await processItem(defaultGroup, item, fileIndex, groupDirHandle, multiGroupMode);
  };

  const getBulkCount = (groupId: string) => bulkCounts[groupId] ?? 5;
  const setBulkCount = (groupId: string, n: number) =>
    setBulkCounts(prev => ({ ...prev, [groupId]: Math.max(1, Math.min(100, n)) }));

  const addGroup = () => {
    setGroups(prev => [...prev, {
      id: Math.random().toString(36).substring(7),
      name: `Group ${nextGroupNumber.current++}`,
      introVideo: null,
      outroVideo: null,
      bgMusic: null,
      bgMusicVolume: 0.20,
      channelName: localStorage.getItem('channelName') || 'All Channels (13 Channels)',
      targetChannelId: 'all-channels',
      autoUploadToYouTube: true,
      showSocialOverlay: localStorage.getItem('showSocialOverlay') !== 'false',
      showQRCode: localStorage.getItem('showQRCode') !== 'false',
      showStockFootage: localStorage.getItem('showStockFootage') !== 'false',
      useStockFootageOnly: localStorage.getItem('useStockFootageOnly') === 'true',
      exportMethod: (localStorage.getItem('exportMethod') as 'live' | 'cpu') || 'cpu',
      contentType: (localStorage.getItem('contentType') as 'standard' | 'long') || (contentType === 'long' ? 'long' : 'standard'),
      items: [createNewItem()],
      isExpanded: true
    }]);
  };

  const removeGroup = (groupId: string) => {
    if (groups.length <= 1) return;
    setGroups(prev => prev.filter(g => g.id !== groupId));
  };

  const copyLinksToAllGroups = (sourceGroupId: string) => {
    const source = groups.find(g => g.id === sourceGroupId);
    if (!source) return;

    // Retrieve all items that have an Amazon URL or Affiliate link filled
    const populatedItems = source.items.filter(
      i => (i.amazonUrl && i.amazonUrl.trim() !== '') || 
           (i.affiliateLink && i.affiliateLink.trim() !== '') || 
           (i.alibabaAffiliateLink && i.alibabaAffiliateLink.trim() !== '')
    );

    const itemsToCopy = populatedItems.length > 0 ? populatedItems : source.items;

    if (itemsToCopy.length === 0 || !itemsToCopy.some(i => i.amazonUrl.trim() !== '')) {
      showToast('error', 'Please paste at least one Amazon URL in this group before copying.');
      return;
    }

    if (groups.length <= 1) {
      showToast('info', 'Only 1 group is open. Click "+ Add Category Group" at the top to add other channels/groups first!');
      return;
    }

    const otherGroupsCount = groups.length - 1;

    setGroups(prev => {
      const next = prev.map(g => {
        if (g.id === sourceGroupId) return g;
        // Deep clone items with 100% exact links, new IDs, and clean status
        const clonedItems: BatchItem[] = itemsToCopy.map(item => ({
          id: Math.random().toString(36).substring(7),
          amazonUrl: item.amazonUrl.trim(),
          affiliateLink: (item.affiliateLink || '').trim(),
          alibabaAffiliateLink: (item.alibabaAffiliateLink || '').trim(),
          status: 'idle' as const,
        }));
        return {
          ...g,
          items: clonedItems.length > 0 ? clonedItems : [createNewItem()]
        };
      });
      groupsRef.current = next;
      return next;
    });

    setCopiedGroupId(sourceGroupId);
    setTimeout(() => setCopiedGroupId(null), 3000);

    const validCount = itemsToCopy.filter(i => i.amazonUrl.trim() !== '').length;
    showToast(
      'success',
      `✓ Accurately copied ${validCount} product link(s) & affiliate details to all other ${otherGroupsCount} group(s)!`
    );
  };

  const handleBulkPasteApply = (
    targetGroupId: string, 
    parsedRows: { amazonUrl: string; affiliateLink: string; alibabaAffiliateLink: string }[], 
    copyToAll: boolean
  ) => {
    if (parsedRows.length === 0) {
      showToast('error', 'No valid links found to import.');
      return;
    }

    setGroups(prev => {
      const next = prev.map(g => {
        if (g.id === targetGroupId || copyToAll) {
          const newItems: BatchItem[] = parsedRows.map(row => ({
            id: Math.random().toString(36).substring(7),
            amazonUrl: row.amazonUrl.trim(),
            affiliateLink: (row.affiliateLink || '').trim(),
            alibabaAffiliateLink: (row.alibabaAffiliateLink || '').trim(),
            status: 'idle' as const,
          }));
          return { ...g, items: newItems };
        }
        return g;
      });
      groupsRef.current = next;
      return next;
    });

    if (copyToAll) {
      showToast('success', `✓ Successfully imported & synced ${parsedRows.length} product links to ALL ${groups.length} open groups!`);
    } else {
      showToast('success', `✓ Successfully imported ${parsedRows.length} product links into this group!`);
    }

    setBulkPasteGroup(null);
  };

  const duplicateGroupSettings = (sourceGroupId: string) => {
    const source = groups.find(g => g.id === sourceGroupId);
    if (!source) return;
    const newId = Math.random().toString(36).substring(7);
    if (source.hasCustomFolder) {
      groupDirHandlesRef.current[newId] = groupDirHandlesRef.current[sourceGroupId];
    }
    setGroups(prev => [...prev, {
      id: newId,
      name: `${source.name} Copy`,
      introVideo: source.introVideo,
      outroVideo: source.outroVideo,
      bgMusic: source.bgMusic,
      bgMusicVolume: source.bgMusicVolume,
      channelName: source.channelName,
      targetChannelId: source.targetChannelId || 'gadget-verse',
      autoUploadToYouTube: source.autoUploadToYouTube ?? true,
      showSocialOverlay: source.showSocialOverlay,
      showQRCode: source.showQRCode,
      showStockFootage: source.showStockFootage,
      useStockFootageOnly: source.useStockFootageOnly,
      exportMethod: source.exportMethod,
      contentType: source.contentType,
      hasCustomFolder: source.hasCustomFolder,
      customFolderName: source.customFolderName,
      items: [createNewItem()],
      isExpanded: true
    }]);
  };

  const updateGroup = (groupId: string, updates: Partial<BatchGroup>) => {
    setGroups(prev => prev.map(g => {
      if (g.id === groupId) {
        const next = { ...g, ...updates };
        if (updates.exportMethod) localStorage.setItem('exportMethod', updates.exportMethod);
        return next;
      }
      return g;
    }));
  };

  const selectFolderForGroup = async (groupId: string) => {
    console.log('Opening folder picker for group:', groupId);
    if ('showDirectoryPicker' in window) {
      try {
        const dirHandle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
        console.log('Selected folder:', dirHandle.name);
        groupDirHandlesRef.current[groupId] = dirHandle;
        updateGroup(groupId, { hasCustomFolder: true, customFolderName: dirHandle.name });
        baseDirHandleRef.current = dirHandle;
        saveHandle('singleModeOutputFolder', dirHandle).catch(console.error);
      } catch (err: any) {
        console.error('Directory picker error:', err);
        if (err.name !== 'AbortError') {
          alert("Folder selection failed: " + err.message);
        }
      }
    } else {
      console.warn('showDirectoryPicker not supported');
      alert("Your browser doesn't support folder selection. Please use a modern browser like Chrome or Edge over HTTPS/localhost.");
    }
  };

  const addItem = (groupId: string) => {
    setGroups(prev => prev.map(g => {
      if (g.id === groupId) {
        if (g.items.length >= 100) return g;
        return { ...g, items: [...g.items, createNewItem()] };
      }
      return g;
    }));
  };

  const removeItem = (groupId: string, itemId: string) => {
    setGroups(prev => prev.map(g => {
      if (g.id === groupId) {
        if (g.items.length <= 1) return g;
        return { ...g, items: g.items.filter(i => i.id !== itemId) };
      }
      return g;
    }));
  };

  const addBulkItems = (groupId: string, count: number) => {
    setGroups(prev => prev.map(g => {
      if (g.id !== groupId) return g;
      const available = 100 - g.items.length;
      const toAdd = Math.min(count, available);
      if (toAdd <= 0) return g;
      const newItems = Array.from({ length: toAdd }, () => ({
        id: Math.random().toString(36).substring(7),
        amazonUrl: '',
        affiliateLink: '',
        alibabaAffiliateLink: '',
        status: 'idle' as const,
      }));
      return { ...g, items: [...g.items, ...newItems] };
    }));
  };

  const clearDoneItems = (groupId: string) => {
    setGroups(prev => prev.map(g => {
      if (g.id !== groupId) return g;
      const remaining = g.items.filter(i => i.status !== 'completed' && i.status !== 'error');
      // Always keep at least one row
      return { ...g, items: remaining.length > 0 ? remaining : [{ id: Math.random().toString(36).substring(7), amazonUrl: '', affiliateLink: '', alibabaAffiliateLink: '', status: 'idle' }] };
    }));
  };

  const updateItem = (groupId: string, itemId: string, updates: Partial<BatchItem>) => {
    setGroups(prev => {
      const next = prev.map(g => {
        if (g.id === groupId) {
          return { ...g, items: g.items.map(i => i.id === itemId ? { ...i, ...updates } : i) };
        }
        return g;
      });
      groupsRef.current = next;
      return next;
    });
  };

  const toggleGroupExpanded = (groupId: string) => {
    setGroups(prev => {
      const next = prev.map(g => g.id === groupId ? { ...g, isExpanded: !g.isExpanded } : g);
      groupsRef.current = next;
      return next;
    });
  };

  /** Reset all error items to idle and immediately fire the batch using a fresh ref */
  const retryErrorsAndStart = () => {
    setGroups(prev => {
      const next = prev.map(g => ({
        ...g,
        items: g.items.map(i => i.status === 'error' ? { ...i, status: 'idle', error: undefined, retryAttempt: 0 } : i)
      }));
      groupsRef.current = next; // forcefully update ref immediately so startBatch reads correctly
      return next;
    });
    startBatch();
  };

  /** Helper to initialize a new item with standard fields */
  const createNewItem = (): BatchItem => ({
     id: Math.random().toString(36).substring(7), 
     amazonUrl: '', 
     affiliateLink: '', 
     alibabaAffiliateLink: '', 
     status: 'idle' 
  });

  const startBatch = async () => {
    if (workerRunningRef.current) return;

    try {
      // Clear dead OPFS files safely so we don't leak disk space across sessions
      await clearOldOpfsFiles();
    } catch (err: any) {
      console.warn('[Batch] OPFS cleanup warning:', err.message);
    }

    // Validate remembered output folders BEFORE rendering (this click still allows a permission prompt).
    {
      const staleNames: string[] = [];
      for (const [gid, h] of Object.entries(groupDirHandlesRef.current) as [string, any][]) {
        if (h && !(await isDirHandleUsable(h, { requestPermission: true }))) {
          staleNames.push(h.name || gid);
          delete groupDirHandlesRef.current[gid];
          updateGroup(gid, { hasCustomFolder: false, customFolderName: undefined });
        }
      }
      if (baseDirHandleRef.current && !(await isDirHandleUsable(baseDirHandleRef.current, { requestPermission: true }))) {
        staleNames.push(baseDirHandleRef.current.name || 'output folder');
        baseDirHandleRef.current = null;
        await forgetSavedOutputFolder();
      }
      if (staleNames.length > 0) {
        alert(`Your saved output folder "${Array.from(new Set(staleNames)).join('", "')}" can't be found (it was moved, renamed or deleted), or permission was denied.\n\nThis batch will save videos to your Downloads folder instead. Use "Select Custom Output Folder" to choose a new folder.`);
      }
    }

    // Exactly ONE video render at a time: renders share a single hardware encoder, so parallel
    // renders are each slower, run hotter and multiply memory use. Extra workers still overlap
    // scraping, scripts and voiceovers with the active render.
    setGlobalConcurrency(1);

    // Attempt to unlock AudioContext immediately on user interaction
    try {
      const audioCtx = getAudioContext();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
    } catch (e) {
      console.warn("Could not resume audio setup", e);
    }

    workerRunningRef.current = true;
    setIsProcessing(true);

    // Check and request directory permissions with improved error handling
    if (baseDirHandleRef.current && 'requestPermission' in baseDirHandleRef.current) {
      try {
        const permission = await baseDirHandleRef.current.requestPermission({ mode: 'readwrite' });
        if (permission !== 'granted') {
          console.warn('[Batch] Directory permission not granted, clearing handle');
          baseDirHandleRef.current = null;
        }
      } catch (err: any) {
        // 'Operation is not supported' or other permission errors
        console.warn('[Batch] Directory permission check failed:', err.message);
        // Don't clear the handle on 'NotSupportedError' - browser may not implement requestPermission
        if (err.name !== 'NotSupportedError') {
          baseDirHandleRef.current = null;
        }
      }
    }

    const claimedIds = new Set<string>();

    // Atomic task claimer: Finds the next unworked idle item across all groups
    const claimNextItem = (): { group: BatchGroup; item: BatchItem; index: number; guideItems?: BatchItem[] } | null => {
      for (const group of groupsRef.current) {
        const validItems = group.items.filter(i => i.amazonUrl.trim() !== '');
        if (group.videoType === 'guide') {
          const idle = validItems.filter(i => i.status === 'idle' && !claimedIds.has(i.id));
          if (idle.length === 0) continue;
          idle.forEach(i => { claimedIds.add(i.id); updateItem(group.id, i.id, { status: 'scraping', error: undefined }); });
          return { group, item: idle[0], index: 1, guideItems: idle };
        }
        for (let i = 0; i < validItems.length; i++) {
          const itm = validItems[i];
          if (itm.status === 'idle' && !claimedIds.has(itm.id)) {
            claimedIds.add(itm.id);
            updateItem(group.id, itm.id, { status: 'scraping', error: undefined });
            return { group, item: itm, index: i + 1 };
          }
        }
      }
      return null;
    };

    const hasAnyActiveWork = (): boolean => {
      return groupsRef.current.some(g =>
        g.items.some(i => i.amazonUrl.trim() !== '' && ['scraping', 'generating_audio', 'generating_metadata', 'rendering', 'saving', 'uploading_youtube'].includes(i.status))
      );
    };

    const hasAnyRemainingIdle = (): boolean => {
      return groupsRef.current.some(g =>
        g.items.some(i => i.amazonUrl.trim() !== '' && i.status === 'idle' && !claimedIds.has(i.id))
      );
    };

    let autoRestartScheduled = false;

    try {
      // Continuous Worker: as soon as any worker completes one item,
      // it immediately claims the next available idle item from the queue.
      const runWorker = async (workerId: number) => {
        let idlePolls = 0;
        const MAX_IDLE_POLLS = 15; // 15 × 1000ms = 15s wait for new items if other workers are in-flight
        const POLL_INTERVAL_MS = 1000;

        while (workerRunningRef.current) {
          const nextWork = claimNextItem();

          if (!nextWork) {
            // No idle item found at this instant.
            // If other workers are still actively processing or idle items were added, keep polling
            if ((hasAnyActiveWork() || hasAnyRemainingIdle()) && idlePolls < MAX_IDLE_POLLS) {
              idlePolls++;
              await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));
              continue;
            }
            // Truly no work left and no workers in flight
            break;
          }

          idlePolls = 0; // reset poll counter since real work was claimed
          const { group, item, index } = nextWork;

          let groupDirHandle = groupDirHandlesRef.current[group.id];
          if (!groupDirHandle && baseDirHandleRef.current) {
            try {
              const safeName = group.name.replace(/[^a-zA-Z0-9_\-\s]/gi, '_').trim() || 'Export';
              groupDirHandle = await baseDirHandleRef.current.getDirectoryHandle(safeName, { create: true });
              groupDirHandlesRef.current[group.id] = groupDirHandle;
            } catch(e) {
              groupDirHandle = (await isDirHandleUsable(baseDirHandleRef.current)) ? baseDirHandleRef.current : null;
            }
          }

          const multiGroupMode = groupsRef.current.filter(g => g.items.some(i => i.amazonUrl.trim() !== '')).length > 1;

          try {
            if (nextWork.guideItems) await processGuideGroup(group, nextWork.guideItems, groupDirHandle, multiGroupMode);
            else await processItem(group, item, index, groupDirHandle, multiGroupMode);
          } catch (err: any) {
            console.error(`[Batch Worker ${workerId}] Item ${item.id} processing error:`, err);
            updateItem(group.id, item.id, { status: 'error', error: err.message || 'Processing failed' });
          }

          // Brief cooldown between items — lets GC breathe and React flush state
          // Thermal guard: short rest between items (Balanced 12 s, Cool & quiet 45 s, Max speed none).
          await new Promise(r => setTimeout(r, Math.max(600, getCooldownSeconds() * 1000)));
        }
      };

      // Spawn N concurrent workers (e.g. 3 concurrent workers)
      const workers = Array.from({ length: concurrency }, (_, idx) => runWorker(idx + 1));
      await Promise.all(workers);

      // Check if any idle items were added during the run or remain uncompleted
      const remainingIdle = groupsRef.current.some(g =>
        g.items.some(i => i.amazonUrl.trim() !== '' && i.status === 'idle')
      );
      if (remainingIdle) {
        console.log('[Batch] Additional idle items detected — continuing batch queue automatically...');
        autoRestartScheduled = true;
        workerRunningRef.current = false;
        setTimeout(() => startBatch(), 300);
      }
    } finally {
      if (!autoRestartScheduled) {
        setIsProcessing(false);
        workerRunningRef.current = false;
      }
    }
  };

  const totalErrors = groups.reduce((sum, g) => sum + g.items.filter(i => i.status === 'error').length, 0);


  const hasAnyValidLinks = groups.some(g => g.items.some(i => i.amazonUrl.trim() !== ''));

  const validItemsCount = groups.reduce((acc, g) => acc + g.items.filter(i => i.amazonUrl.trim() !== '').length, 0);
  const completedItemsCount = groups.reduce((acc, g) => acc + g.items.filter(i => i.amazonUrl.trim() !== '' && i.status === 'completed').length, 0);
  
  // Calculate average progress across all valid items for a smoother bar
  const totalItemProgress = groups.reduce((acc, g) => 
    acc + g.items.filter(i => i.amazonUrl.trim() !== '').reduce((sum, i) => sum + getItemProgressPercent(i), 0)
  , 0);
  const globalProgress = validItemsCount === 0 ? 0 : Math.round(totalItemProgress / validItemsCount);

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 relative z-10">
      {/* Batch Header */}
      <div className="max-w-3xl mx-auto text-center mb-8">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-purple-500/10 border border-purple-500/20 text-purple-400 text-xs font-semibold mb-3">
          <Layers size={13} />
          <span>Multi-Channel Batch Engine</span>
        </div>
        <h2 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl bg-gradient-to-r from-white via-zinc-200 to-zinc-400 bg-clip-text text-transparent">
          Automated Multi-Channel Batch Studio
        </h2>
        <p className="text-zinc-400 text-sm max-w-xl mx-auto mt-2">
          Organize products into category groups, customize intro/outro videos and channel targets, and process up to 100 products per group in parallel.
        </p>
      </div>

      {/* Action Bar & Parallelism Control */}
      <div className="flex flex-wrap justify-between items-center gap-3 mb-6 max-w-5xl mx-auto">
        <div className="flex items-center gap-2">
          <button
            onClick={addGroup}
            className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-indigo-600/30 disabled:opacity-50"
          >
            <Plus size={15} />
            <span>Add Category Group</span>
          </button>
          {onOpenDiscovery && (
            <button
              onClick={onOpenDiscovery}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-gradient-to-r from-amber-500/20 via-orange-500/20 to-amber-500/10 hover:from-amber-500/30 hover:to-orange-500/30 border border-amber-500/50 text-amber-300 hover:text-white rounded-xl text-xs font-bold transition-all shadow-sm shadow-amber-500/10 cursor-pointer"
              title="Discover trending electronics from Amazon with authentic affiliate links"
            >
              <Sparkles size={14} className="text-amber-400" />
              <span>Amazon Product Discovery</span>
            </button>
          )}
          {groups.length > 0 && (

            <button
              onClick={() => setBulkPasteGroup(groups[0])}
              disabled={isProcessing}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-950/60 hover:bg-indigo-900/80 border border-indigo-800/60 text-indigo-200 hover:text-white rounded-xl text-xs font-bold transition-all shadow-sm"
              title="Bulk paste multiple links and populate or sync to all groups"
            >
              <ClipboardList size={14} className="text-indigo-400" />
              <span>Bulk Paste Multi-Links</span>
            </button>
          )}
          <button
            onClick={() => {
              if (confirm('Are you sure you want to clear all groups and items?')) {
                processedBatchKeysRef.current.clear();
                setGroups([{ id: Math.random().toString(36).substring(7), items: [{ id: Math.random().toString(36).substring(7), amazonUrl: '', affiliateLink: '', alibabaAffiliateLink: '', status: 'idle' }], isExpanded: true, name: 'Main Category', channelName: 'All Channels (13 Channels)', targetChannelId: 'all-channels', autoUploadToYouTube: true, createShorts: true, showSocialOverlay: true, showQRCode: true, showStockFootage: true, exportMethod: 'cpu', introVideo: null, outroVideo: null, bgMusic: null, bgMusicVolume: 0.20 }]);
              }
            }}

            disabled={isProcessing}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-zinc-900 hover:bg-rose-950/40 border border-zinc-800 hover:border-rose-800/60 text-zinc-400 hover:text-rose-300 rounded-xl text-xs font-semibold transition-all disabled:opacity-50"
          >
            <Trash2 size={14} />
            <span>Clear All</span>
          </button>
        </div>

        {/* Concurrency Slider */}
        <div className="flex items-center gap-3 px-3.5 py-1.5 bg-zinc-900/90 border border-zinc-800 rounded-xl shadow-inner">
          <div className="flex flex-col">
            <div className="flex items-center justify-between gap-3 mb-1">
              <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">Parallel Rendering</span>
              <button 
                onClick={() => handleConcurrencyChange(navigator.hardwareConcurrency || 8)}
                className="text-[9px] font-bold text-indigo-400 bg-indigo-500/10 px-1.5 py-0.2 rounded border border-indigo-500/20 hover:bg-indigo-500/20 transition-colors"
                title="Set to max CPU cores"
              >
                TURBO
              </button>
            </div>
            <div className="flex items-center gap-2.5">
              <input 
                type="range" 
                min="1" max="16" 
                value={concurrency} 
                onChange={(e) => handleConcurrencyChange(parseInt(e.target.value))}
                className="w-24 h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
              />
              <span className="text-xs font-mono font-bold text-indigo-400 min-w-[14px]">{concurrency}x</span>
            </div>
          </div>
        </div>
      </div>

      {/* Rendering hardware & thermal mode */}
      <div className="max-w-5xl mx-auto mb-4 p-4 bg-zinc-900/80 text-white rounded-2xl border border-zinc-800/80 flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs">
            <div className="font-bold text-zinc-200">Rendering on: <span className={gpuIsDedicated ? 'text-emerald-400' : 'text-amber-400'}>{gpuName}</span></div>
            <div className="text-zinc-500 mt-0.5">One video renders at a time; other items prepare scripts and voiceovers in parallel.</div>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <span className="text-zinc-400 font-semibold">Render mode</span>
            <select
              value={renderMode}
              onChange={(e) => { const v = e.target.value as RenderIntensity; setRenderIntensity(v); setRenderModeState(v); }}
              className="bg-zinc-800 border border-zinc-700 rounded-lg px-2 py-1 text-zinc-100"
            >
              <option value="balanced">Balanced (12 s rest between videos)</option>
              <option value="cool">Cool &amp; quiet (slower, 45 s rest)</option>
              <option value="max">Max speed (no rest)</option>
            </select>
          </label>
        </div>
        {!gpuIsDedicated && (
          <div className="text-[11px] leading-relaxed text-amber-200/90 bg-amber-500/10 border border-amber-500/20 rounded-lg p-2.5">
            Your browser is rendering on the integrated GPU, which slows down after a few seconds of sustained work.
            For faster, cooler renders on your NVIDIA card: Windows Settings &rarr; System &rarr; Display &rarr; Graphics &rarr;
            find your browser (Chrome or Edge) &rarr; Options &rarr; <b>High performance</b> &rarr; Save, then fully close and reopen the browser.
          </div>
        )}
      </div>

      {/* 11 YouTube Channels Quota & Status Hub */}
      <div className="max-w-5xl mx-auto mb-6 p-5 bg-gradient-to-b from-zinc-900 via-zinc-900/95 to-zinc-950 text-white rounded-2xl border border-zinc-800/80 shadow-xl shadow-black/30 backdrop-blur-md">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4 pb-3.5 border-b border-zinc-800/80">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-red-600 to-rose-500 flex items-center justify-center text-white font-bold shrink-0 shadow-lg shadow-red-600/30">
              <Youtube size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-white tracking-tight">YouTube Channel Command Hub</h3>
                <span className="text-[10px] uppercase font-mono tracking-wider px-2 py-0.5 rounded-full bg-red-500/10 text-red-400 border border-red-500/20 font-semibold">
                  {channels.length} Channels
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">Live token health verification • Rolling 24-hour quota sync</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowOAuthHelp(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 text-xs font-semibold rounded-xl transition-all shadow-sm"
              title="Fix Google 7-day token expiration"
            >
              <ShieldCheck size={13} className="text-amber-400" />
              <span>Keep Login Permanent</span>
            </button>
            <button
              onClick={() => refreshChannels(true)}
              disabled={refreshingChannels}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700/80 text-xs font-semibold rounded-xl text-zinc-200 border border-zinc-700/60 transition-all disabled:opacity-50"
            >
              <RefreshCw size={13} className={refreshingChannels ? 'animate-spin text-emerald-400' : 'text-zinc-400'} />
              <span>{refreshingChannels ? 'Verifying...' : 'Refresh Quotas'}</span>
            </button>
          </div>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-emerald-800/40 bg-emerald-950/20 px-3 py-2 text-xs text-zinc-300">
          <span className="font-bold text-emerald-300">Uploaded in the last 24h: {channels.reduce((a, c) => a + (c.uploadsToday || 0), 0)} videos</span>
          <span className="font-mono text-zinc-400">{channels.reduce((a, c) => a + (c.uploadsLong24h || 0), 0)} long · {channels.reduce((a, c) => a + (c.uploadsShort24h || 0), 0)} Shorts</span>
          <span className="text-zinc-500">{channels.filter(c => !c.paused).length} channels active · no daily limit</span>
        </div>
        <ChannelAnalyticsPanel />
        <ChannelFilterPanel />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 gap-3">
          {[...channels].sort((a, b) => Number(Boolean(a.paused)) - Number(Boolean(b.paused))).map((ch) => {
            const isExpired = ch.status === 'expired';
            const isConnected = ch.isConnected && !isExpired;

            return (
              <div
                key={ch.id}
                className={`p-3 rounded-xl border transition-all relative overflow-hidden flex flex-col justify-between gap-2.5 ${
                  isConnected
                    ? 'bg-zinc-800/60 border-zinc-700/60 hover:border-emerald-500/40 hover:bg-zinc-800/80'
                    : isExpired
                    ? 'bg-amber-950/20 border-amber-800/40 hover:border-amber-700/60'
                    : 'bg-zinc-900/80 border-rose-900/30 hover:border-rose-800/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-col min-w-0">
                    <span className="text-xs font-bold text-zinc-100 truncate" title={ch.name}>{ch.name}{ch.paused && <span className="ml-1.5 text-[9px] font-semibold uppercase text-zinc-400 bg-zinc-700/60 px-1.5 py-0.5 rounded">Paused</span>}</span>
                    <span className="text-[10px] text-zinc-400 font-mono truncate">{ch.targetCategory || ch.id}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isConnected ? (
                      <span className="flex items-center gap-1 text-[10px] font-semibold text-emerald-400 bg-emerald-950/80 border border-emerald-800/50 px-2 py-0.5 rounded-full">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        Connected
                      </span>
                    ) : isExpired ? (
                      <span className="flex items-center gap-1 text-[10px] font-semibold text-amber-300 bg-amber-950/80 border border-amber-700/50 px-2 py-0.5 rounded-full" title="Google 7-day token expired">
                        <AlertTriangle size={10} className="text-amber-400" />
                        Expired
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-[10px] font-semibold text-rose-400 bg-rose-950/80 border border-rose-800/50 px-2 py-0.5 rounded-full">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                        Offline
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-1 bg-black/20 p-2 rounded-lg border border-white/5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-400">Uploaded (last 24h)</span>
                    <span className={`font-mono font-bold ${isConnected ? 'text-emerald-400' : 'text-zinc-400'}`}>
                      {ch.uploadsToday || 0} videos
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-zinc-500 font-mono">
                    <span>{ch.uploadsLong24h ?? 0} long · {ch.uploadsShort24h ?? 0} Shorts</span>
                    <span title="All uploads recorded for this channel">{ch.uploadsTotal ?? 0} total</span>
                  </div>
                </div>

                {ch.wrongChannelLogin && (
                  <button onClick={() => connectChannel(ch.id)} className="w-full text-left text-[10px] leading-snug text-rose-100 bg-rose-600/20 border border-rose-500/60 rounded-lg px-2 py-1 hover:bg-rose-600/30">
                    ✗ Logged in as <b>{ch.loginChannelTitle || 'another channel'}</b>. Uploads stopped. Click to Re-auth and choose <b>{ch.name}</b>.
                  </button>
                )}

                {!ch.wrongChannelLogin && (ch.uploadResumeAt || (ch.pendingUploads || 0) > 0) && (
                  <div className="text-[10px] leading-snug text-sky-200 bg-sky-500/10 border border-sky-500/30 rounded-lg px-2 py-1" title="YouTube limits uploads per channel. Saved videos upload automatically, one every 15 minutes, once the pause ends.">
                    {ch.uploadResumeAt ? <>⏸ YouTube limit, next try {new Date(ch.uploadResumeAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</> : <>⏳ Uploading saved videos</>}
                    {(ch.pendingUploads || 0) > 0 && <span className="block text-sky-300/80">{ch.pendingUploads} video(s) saved, will upload automatically</span>}
                  </div>
                )}

                {isConnected && !ch.isBackupProvider && (
                  ch.hasBackup && ch.backupExpired ? (
                    <button
                      onClick={() => setBackupGuideFor(ch.id)}
                      className="w-full text-left text-[10px] leading-snug font-semibold rounded-lg px-2 py-1 border bg-rose-600/20 border-rose-500/60 text-rose-100 hover:bg-rose-600/30"
                      title="Google expired this backup login. Sign in again through the backup app; waiting thumbnails are applied right after."
                    >
                      ✗ Thumbnail backup expired{(ch.pendingThumbnails || 0) > 0 ? `, ${ch.pendingThumbnails} thumbnail(s) missing` : ''}. Click to reconnect.
                    </button>
                  ) : ch.hasBackup ? (
                    <div className="flex items-center justify-between text-[10px] text-emerald-300/90 bg-emerald-500/5 border border-emerald-500/20 rounded-lg px-2 py-1">
                      <span title="Thumbnails and verdict comments fall back to this project when the channel's own quota runs out">✓ Thumbnail backup on</span>
                      {(ch.pendingThumbnails || 0) > 0 && <span className="text-amber-300">{ch.pendingThumbnails} waiting</span>}
                    </div>
                  ) : (
                    <button
                      onClick={() => setBackupGuideFor(ch.id)}
                      className={`w-full text-[10px] font-semibold rounded-lg px-2 py-1 border transition-all ${
                        (ch.pendingThumbnails || 0) > 0
                          ? 'bg-amber-500/15 border-amber-500/50 text-amber-200 hover:bg-amber-500/25'
                          : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
                      }`}
                      title="Sign in to this channel once more through the backup app, so thumbnails never fail when this channel's API quota runs out"
                    >
                      {(ch.pendingThumbnails || 0) > 0 ? `⚠ ${ch.pendingThumbnails} thumbnails missing: connect backup` : 'Connect thumbnail backup'}
                    </button>
                  )
                )}

                <div className="pt-0.5">
                  {isConnected ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] text-zinc-400 truncate">Ready for auto-upload</span>
                      <button
                        onClick={() => connectChannel(ch.id)}
                        className="text-[10px] text-zinc-400 hover:text-zinc-200 underline shrink-0"
                        title="Re-authenticate if needed"
                      >
                        Re-auth
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => connectChannel(ch.id)}
                      className={`w-full py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-md ${
                        isExpired
                          ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-amber-600/30'
                          : 'bg-red-600 hover:bg-red-500 text-white shadow-red-600/30'
                      }`}
                    >
                      <Youtube size={12} />
                      <span>{isExpired ? 'Reconnect (Token Expired)' : 'Connect Channel'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Thumbnail backup setup guide */}
      {backupGuideFor && (() => {
        const target = channels.find(c => c.id === backupGuideFor);
        const provider = channels.find(c => c.isBackupProvider);
        const projectUrl = `https://console.cloud.google.com/auth/audience?project=${provider?.cloudProject || ''}`;
        return (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setBackupGuideFor(null)}>
            <div className="bg-zinc-900 border border-zinc-700 rounded-2xl max-w-lg w-full p-6 text-sm text-zinc-300 space-y-4" onClick={e => e.stopPropagation()}>
              <h3 className="text-lg font-bold text-white">Thumbnail backup for {target?.name}</h3>
              <p>
                {target?.name}'s own Google Cloud project is refusing thumbnail requests. The backup sets them through
                <b className="text-white"> {provider?.name || 'Gadget Verse'}</b>'s project instead. Google only allows this once
                {' '}{provider?.name || 'Gadget Verse'}'s app accepts {target?.name}'s Google account.
              </p>
              <div className="bg-black/30 border border-white/10 rounded-xl p-3 space-y-2">
                <div className="font-semibold text-white">One-time setup (do this first)</div>
                <ol className="list-decimal pl-5 space-y-1.5">
                  <li>Open the <a className="text-sky-400 underline" href={projectUrl} target="_blank" rel="noreferrer">{provider?.name || 'Gadget Verse'} project's Audience page</a>, signed in as the Google account that owns that project.</li>
                  <li>Under <b>Test users</b>, click <b>Add users</b> and add the Google account that owns <b>{target?.name}</b> (and the owners of the other channels). Save.</li>
                </ol>
                <div className="text-[12px] text-zinc-400">Alternative: click <b>Publish app</b> on the same page. Then any of your accounts can sign in after clicking <i>Advanced → Go to app</i> on Google's warning screen.</div>
              </div>
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 text-[12px] text-amber-100">
                On Google's account screen, choose the account and channel for <b>{target?.name}</b>, not {provider?.name || 'Gadget Verse'}.
              </div>
              <div className="flex justify-end gap-2">
                <button className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200" onClick={() => setBackupGuideFor(null)}>Cancel</button>
                <button className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold" onClick={() => { const id = backupGuideFor; setBackupGuideFor(null); if (id) connectThumbnailBackup(id); }}>I've done this: connect</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Google OAuth Persistent Login Guide Modal */}
      <AnimatePresence>
        {showOAuthHelp && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setShowOAuthHelp(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-zinc-900 border border-zinc-800 text-white max-w-xl w-full rounded-2xl p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400">
                    <ShieldCheck size={22} />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white">Keep YouTube Logins Permanent</h3>
                    <p className="text-xs text-zinc-400">Fix Google's automatic 7-day token expiration</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowOAuthHelp(false)}
                  className="text-zinc-400 hover:text-white p-1 rounded-lg hover:bg-zinc-800"
                >
                  ✕
                </button>
              </div>

              <div className="bg-amber-950/30 border border-amber-500/30 rounded-xl p-3.5 text-xs text-amber-200/90 leading-relaxed space-y-1.5">
                <p className="font-semibold flex items-center gap-1.5 text-amber-300">
                  <AlertTriangle size={14} /> Why do Google logins expire after 1 week?
                </p>
                <p>
                  By default, Google Cloud projects are set to <strong>"Testing"</strong> publishing status. Google security policy automatically revokes refresh tokens after exactly <strong>7 days</strong> for testing apps.
                </p>
              </div>

              <div className="space-y-3 text-xs text-zinc-300">
                <h4 className="font-bold text-zinc-100 uppercase tracking-wider text-[11px]">How to make logins permanent (2-Step Fix):</h4>
                
                <div className="flex items-start gap-3 bg-zinc-800/60 p-3 rounded-xl border border-zinc-700/50">
                  <div className="w-6 h-6 rounded-full bg-red-600 text-white font-bold flex items-center justify-center shrink-0 text-xs">
                    1
                  </div>
                  <div>
                    <p className="font-semibold text-white">Set Publishing Status to "In Production"</p>
                    <p className="text-zinc-400 mt-0.5">
                      Go to Google Cloud Console → <strong>APIs &amp; Services</strong> → <strong>OAuth consent screen</strong>. Click <strong>"Publish App"</strong> so the status becomes <strong>"In Production"</strong>.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3 bg-zinc-800/60 p-3 rounded-xl border border-zinc-700/50">
                  <div className="w-6 h-6 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center shrink-0 text-xs">
                    2
                  </div>
                  <div>
                    <p className="font-semibold text-white">Re-Authenticate Once</p>
                    <p className="text-zinc-400 mt-0.5">
                      After publishing, click <strong>"Reconnect Channel"</strong> on each channel. The refresh token granted in production mode <strong>never expires</strong>, so you won't need to log in again every week!
                    </p>
                  </div>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <a
                  href="https://console.cloud.google.com/apis/credentials/consent"
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 px-4 py-2 bg-red-600 hover:bg-red-500 text-white font-bold text-xs rounded-xl transition-all shadow-md shadow-red-600/30"
                >
                  <ExternalLink size={13} />
                  <span>Open Google Cloud Console</span>
                </a>
                <button
                  onClick={() => setShowOAuthHelp(false)}
                  className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold rounded-xl"
                >
                  Got It
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Groups Container */}
      <div className="space-y-6 max-w-5xl mx-auto">
        <AnimatePresence>
          {groups.map((group, groupIndex) => (
            <motion.div
              key={group.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-zinc-900/80 border border-white/[0.08] rounded-2xl shadow-xl shadow-black/40 overflow-hidden backdrop-blur-xl"
            >
              {/* Group Header */}
              <div 
                className={`flex items-center justify-between p-4 cursor-pointer transition-colors hover:bg-zinc-800/50 ${group.isExpanded ? 'border-b border-zinc-800/80' : ''}`}
                onClick={() => toggleGroupExpanded(group.id)}
              >
                <div className="flex items-center gap-3 flex-1 overflow-hidden">
                  <button className="text-zinc-400 hover:text-white">
                    {group.isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                  </button>
                  <label onClick={e => e.stopPropagation()} className="sr-only">Group Name</label>
                  <input
                    type="text"
                    value={group.name}
                    onChange={(e) => updateGroup(group.id, { name: e.target.value })}
                    onClick={e => e.stopPropagation()}
                    placeholder="Category Group Name..."
                    className="font-bold text-base text-white bg-transparent border-none outline-none focus:ring-0 placeholder:text-zinc-500 w-full px-2"
                  />
                </div>
                <div className="flex items-center gap-2" onClick={e => e.stopPropagation()}>
                  <span className="text-xs font-mono font-semibold bg-zinc-800 text-zinc-300 px-2.5 py-1 rounded-full border border-zinc-700/50">
                    {group.items.length} items
                  </span>

                  {/* Copy Links to All Groups Button */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      copyLinksToAllGroups(group.id);
                    }}
                    disabled={isProcessing}
                    className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-all border shadow-sm ${
                      copiedGroupId === group.id
                        ? 'bg-emerald-500/25 text-emerald-300 border-emerald-500/50'
                        : 'bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border-indigo-500/30'
                    }`}
                    title="Copy all Amazon links and affiliate links from this group to all other open groups"
                  >
                    {copiedGroupId === group.id ? (
                      <>
                        <Check size={13} className="text-emerald-400" />
                        <span className="text-emerald-300">Copied to All!</span>
                      </>
                    ) : (
                      <>
                        <Copy size={13} />
                        <span>Copy Links to All Groups</span>
                      </>
                    )}
                  </button>

                  {/* Bulk Paste Quick Icon */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setBulkPasteGroup(group);
                    }}
                    disabled={isProcessing}
                    className="p-1.5 text-zinc-400 hover:text-indigo-300 hover:bg-zinc-800 rounded-lg transition-colors"
                    title="Bulk paste links into this category group"
                  >
                    <ClipboardList size={15} />
                  </button>

                  <button
                    onClick={() => duplicateGroupSettings(group.id)}
                    className="p-1.5 text-zinc-400 hover:text-indigo-400 hover:bg-zinc-800 rounded-lg transition-colors"
                    title="Duplicate group settings"
                  >
                    <Copy size={15} />
                  </button>
                  <button
                    onClick={() => removeGroup(group.id)}
                    disabled={groups.length <= 1 || isProcessing}
                    className="p-1.5 text-zinc-400 hover:text-rose-400 hover:bg-zinc-800 rounded-lg disabled:opacity-30 transition-colors"
                    title="Delete group"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>

              <AnimatePresence>
                {group.isExpanded && (
                  <motion.div
                    initial={{ height: 0 }}
                    animate={{ height: 'auto' }}
                    exit={{ height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="p-5 space-y-5">
                      {/* Group Settings Panel */}
                      <div className="p-4 bg-zinc-950/60 rounded-xl border border-zinc-800/80 space-y-4">
                        <div className="flex justify-between items-center pb-2.5 border-b border-zinc-800/80">
                          <span className="text-xs font-bold uppercase tracking-wider text-zinc-300">Group Media &amp; Routing</span>
                          <button
                            onClick={() => selectFolderForGroup(group.id)}
                            className="flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900/60 border border-emerald-800/50 rounded-lg transition-colors"
                          >
                            <FolderOutput size={13} />
                            <span>{group.hasCustomFolder ? `Output: ${group.customFolderName}` : 'Select Custom Output Folder'}</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <div>
                            <label className="text-[11px] font-semibold text-zinc-400 block mb-1">Intro Video</label>
                            <input 
                              type="file" 
                              accept="video/mp4,video/webm"
                              onChange={(e) => updateGroup(group.id, { introVideo: e.target.files?.[0] || null })}
                              className="text-[11px] text-zinc-400 file:mr-2 file:py-1 file:px-2.5 file:rounded-md file:border-0 file:text-[11px] file:font-semibold file:bg-indigo-600/20 file:text-indigo-300 w-full bg-zinc-900/80 border border-zinc-700/80 rounded-lg p-1"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-semibold text-zinc-400 block mb-1">Outro Video</label>
                            <input 
                              type="file" 
                              accept="video/mp4,video/webm"
                              onChange={(e) => updateGroup(group.id, { outroVideo: e.target.files?.[0] || null })}
                              className="text-[11px] text-zinc-400 file:mr-2 file:py-1 file:px-2.5 file:rounded-md file:border-0 file:text-[11px] file:font-semibold file:bg-indigo-600/20 file:text-indigo-300 w-full bg-zinc-900/80 border border-zinc-700/80 rounded-lg p-1"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-semibold text-zinc-400 block mb-1">Background Music</label>
                            <input 
                              type="file" 
                              accept="audio/mpeg,audio/wav,audio/ogg"
                              onChange={(e) => updateGroup(group.id, { bgMusic: e.target.files?.[0] || null })}
                              className="text-[11px] text-zinc-400 file:mr-2 file:py-1 file:px-2.5 file:rounded-md file:border-0 file:text-[11px] file:font-semibold file:bg-indigo-600/20 file:text-indigo-300 w-full bg-zinc-900/80 border border-zinc-700/80 rounded-lg p-1"
                            />
                          </div>
                        </div>

                        <div className="pt-2 border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex-1 min-w-[240px]">
                            <label className="text-[11px] font-semibold text-zinc-400 flex items-center gap-1 mb-1">
                              <Youtube size={13} className="text-red-500" />
                              Target YouTube Channel
                            </label>
                            <select 
                              value={group.targetChannelId || 'all-channels'}
                              onChange={(e) => {
                                const val = e.target.value;
                                const sel = channels.find(c => c.id === val);
                                updateGroup(group.id, { 
                                  targetChannelId: val,
                                  channelName: val === 'all-channels' ? `All Channels (${channels.length} Channels)` : (sel ? sel.name : group.channelName)
                                });
                              }}
                              className="w-full px-3 py-1.5 bg-zinc-900/90 border border-zinc-700/80 rounded-lg text-xs text-white focus:ring-1 focus:ring-indigo-500 outline-none font-semibold"
                            >
                              <option value="all-channels">
                                🚀 ALL CHANNELS ({channels.length} Channels — Separate Persona Render &amp; Upload)
                              </option>
                              {channels.map((c) => {
                                const p = CHANNEL_PERSONAS[c.id];
                                return (
                                  <option key={c.id} value={c.id}>
                                    {c.name} {p ? `— ${p.tagline}` : ''} ({c.uploadsToday || 0} in 24h)
                                  </option>
                                );
                              })}
                            </select>
                          </div>

                          <div className="flex-1 min-w-[200px]">
                            <label className="text-[11px] font-semibold text-zinc-400 flex items-center gap-1 mb-1">
                              <Clock size={13} className="text-indigo-400" />
                              Video Duration
                            </label>
                            <select 
                              value={group.contentType || contentType || 'standard'}
                              onChange={(e) => {
                                const val = e.target.value as 'standard' | 'long';
                                updateGroup(group.id, { contentType: val });
                                localStorage.setItem('contentType', val);
                              }}
                              className="w-full px-3 py-1.5 bg-zinc-900/90 border border-zinc-700/80 rounded-lg text-xs text-white focus:ring-1 focus:ring-indigo-500 outline-none font-semibold"
                            >
                              <option value="standard">Standard (4 min: 3:30–4:00)</option>
                              <option value="long">Long-Form (6:15–7:00)</option>
                            </select>
                            <select
                              value={group.videoType || 'review'}
                              onChange={(e) => updateGroup(group.id, { videoType: e.target.value as 'review' | 'guide' })}
                              className="mt-1.5 w-full px-3 py-1.5 bg-zinc-900/90 border border-zinc-700/80 rounded-lg text-xs text-white focus:ring-1 focus:ring-indigo-500 outline-none font-semibold"
                              title="Buying guide: the 2-5 links in this group become ONE 'Top N' (or 'A vs B' for 2) video. Put the best pick first."
                            >
                              <option value="review">One review per product</option>
                              <option value="guide">Buying guide: Top N / A vs B (2–5 links, best first)</option>
                            </select>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 pt-2">
                            <label className="flex items-center gap-1.5 cursor-pointer select-none text-xs text-zinc-300 bg-red-950/40 px-2.5 py-1 rounded-lg border border-red-900/40" title="Auto-upload full-length review video to YouTube">
                              <input 
                                type="checkbox" 
                                checked={group.autoUploadToYouTube ?? true}
                                onChange={(e) => updateGroup(group.id, { autoUploadToYouTube: e.target.checked })}
                                className="w-3.5 h-3.5 text-red-600 bg-zinc-800 rounded focus:ring-red-500"
                              />
                              <span className="font-bold text-red-400 flex items-center gap-1">
                                <Youtube size={12} /> Auto-Upload Video
                              </span>
                            </label>

                            <label className="flex items-center gap-1.5 cursor-pointer select-none text-xs text-zinc-300 bg-purple-950/40 px-2.5 py-1 rounded-lg border border-purple-900/40">
                              <input 
                                type="checkbox" 
                                checked={group.createShorts ?? true}
                                onChange={(e) => updateGroup(group.id, { createShorts: e.target.checked })}
                                className="w-3.5 h-3.5 text-purple-600 bg-zinc-800 rounded focus:ring-purple-500"
                              />
                              <span className="font-bold text-purple-300 flex items-center gap-1">
                                <Film size={12} /> 9:16 Shorts
                              </span>
                            </label>

                            {(group.createShorts ?? true) && (
                              <label className="flex items-center gap-1.5 cursor-pointer select-none text-xs text-zinc-300 bg-amber-950/30 px-2.5 py-1 rounded-lg border border-amber-900/40" title="Check this only if you want the vertical Short ALSO uploaded in addition to the main video">
                                <input 
                                  type="checkbox" 
                                  checked={group.autoUploadShortsToYouTube ?? false}
                                  onChange={(e) => updateGroup(group.id, { autoUploadShortsToYouTube: e.target.checked })}
                                  className="w-3.5 h-3.5 text-amber-500 bg-zinc-800 rounded focus:ring-amber-500"
                                />
                                <span className="font-bold text-amber-300 flex items-center gap-1">
                                  <span>📱</span> Also Upload Shorts
                                </span>
                              </label>
                            )}

                            <label className="flex items-center gap-1.5 cursor-pointer select-none text-xs text-zinc-300">
                              <input 
                                type="checkbox" 
                                checked={group.showSocialOverlay}
                                onChange={(e) => updateGroup(group.id, { showSocialOverlay: e.target.checked })}
                                className="w-3.5 h-3.5 text-indigo-600 bg-zinc-800 rounded focus:ring-indigo-500"
                              />
                              <span>Subscribe</span>
                            </label>

                            <label className="flex items-center gap-1.5 cursor-pointer select-none text-xs text-zinc-300">
                              <input 
                                type="checkbox" 
                                checked={group.showQRCode}
                                onChange={(e) => updateGroup(group.id, { showQRCode: e.target.checked })}
                                className="w-3.5 h-3.5 text-indigo-600 bg-zinc-800 rounded focus:ring-indigo-500"
                              />
                              <span>QR Code</span>
                            </label>

                            {/* BGM Volume Control */}
                            <div className="flex items-center gap-2 bg-zinc-900/90 border border-zinc-800 px-3 py-1 rounded-lg">
                              <span className="text-[11px] font-semibold text-zinc-400 flex items-center gap-1">
                                <Volume2 size={12} className="text-indigo-400" /> BGM Vol:
                              </span>
                              <input
                                type="range"
                                min="0"
                                max="1"
                                step="0.01"
                                value={group.bgMusicVolume ?? 0.20}
                                onChange={(e) => updateGroup(group.id, { bgMusicVolume: parseFloat(e.target.value) })}
                                className="w-20 h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                              />
                              <span className="text-[10px] font-mono text-indigo-300 font-bold">
                                {Math.round((group.bgMusicVolume ?? 0.20) * 100)}%
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Items List */}
                      <div className="space-y-2.5">
                        {group.items.map((item, index) => (
                          <MemoizedBatchItem
                            key={item.id}
                            item={item}
                            index={index}
                            groupId={group.id}
                            isProcessing={isProcessing}
                            updateItem={updateItem}
                            removeItem={removeItem}
                            retrySingleItem={retrySingleItem}
                          />
                        ))}
                      </div>

                      {/* Item Addition Bar */}
                      <div className="pt-3 border-t border-zinc-800 flex flex-wrap gap-2.5 items-center justify-between">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            onClick={() => addItem(group.id)}
                            disabled={group.items.length >= 100}
                            className="text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1"
                          >
                            <Plus size={13} /> Add Product Row
                          </button>

                          {[5, 10, 25].map(n => (
                            <button
                              key={n}
                              onClick={() => addBulkItems(group.id, n)}
                              disabled={group.items.length >= 100}
                              className="text-xs font-semibold text-zinc-300 hover:text-white bg-zinc-800 hover:bg-zinc-700 px-2.5 py-1.5 rounded-lg transition-colors"
                            >
                              +{n} Rows
                            </button>
                          ))}

                          <span className="text-xs font-mono text-zinc-500 ml-1">{group.items.length}/100 slots</span>

                          <div className="h-4 w-px bg-zinc-800 mx-1 hidden sm:block" />

                          {/* Copy Links to All Groups Button in Footer */}
                          <button
                            onClick={() => copyLinksToAllGroups(group.id)}
                            disabled={isProcessing}
                            className={`text-xs font-bold px-3.5 py-1.5 rounded-lg transition-all flex items-center gap-1.5 border shadow-sm ${
                              copiedGroupId === group.id
                                ? 'bg-emerald-600 text-white border-emerald-500 shadow-emerald-600/30'
                                : 'bg-gradient-to-r from-indigo-600/90 to-purple-600/90 hover:from-indigo-600 hover:to-purple-600 text-white border-indigo-500/40 shadow-indigo-600/20'
                            }`}
                            title="Copy all Amazon links and affiliate links from this group to all other open groups"
                          >
                            {copiedGroupId === group.id ? (
                              <>
                                <CheckCheck size={14} className="text-white" />
                                <span>Copied to All Groups!</span>
                              </>
                            ) : (
                              <>
                                <Copy size={13} />
                                <span>Copy Links to All Groups</span>
                              </>
                            )}
                          </button>

                          {/* Bulk Paste Links Button */}
                          <button
                            onClick={() => setBulkPasteGroup(group)}
                            disabled={isProcessing}
                            className="text-xs font-semibold text-indigo-300 hover:text-white bg-indigo-950/60 hover:bg-indigo-900/80 border border-indigo-800/50 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5"
                            title="Fast bulk paste multiple Amazon links and affiliate links at once"
                          >
                            <ClipboardList size={13} />
                            <span>Bulk Paste Links</span>
                          </button>
                        </div>

                        {group.items.some(i => i.status === 'completed' || i.status === 'error') && (
                          <button
                            onClick={() => clearDoneItems(group.id)}
                            disabled={isProcessing}
                            className="text-xs font-semibold text-zinc-400 hover:text-rose-300 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-rose-900/50 transition-colors"
                          >
                            <Trash2 size={13} /> Clear Done / Error
                          </button>
                        )}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          ))}
        </AnimatePresence>

        {/* Global Batch Execution Hub */}
        <div className="mt-10 flex flex-col items-center gap-4 pb-16">
          <div className="flex items-center gap-3">
            <button
              onClick={startBatch}
              disabled={!hasAnyValidLinks}
              className="flex items-center justify-center gap-2.5 px-10 py-4 bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-full font-extrabold text-sm shadow-xl shadow-indigo-600/30 transition-all hover:scale-105 active:scale-95 disabled:opacity-50 disabled:hover:scale-100"
            >
              <Play size={18} className="fill-current" />
              <span>{isProcessing ? 'Add to Current Batch Queue' : 'Start Full Batch Generation & Upload'}</span>
            </button>

            {totalErrors > 0 && !isProcessing && (
              <button
                onClick={retryErrorsAndStart}
                className="flex items-center gap-2 px-6 py-4 bg-rose-950/60 border border-rose-800/60 text-rose-300 hover:bg-rose-900/60 rounded-full font-bold text-sm transition-all hover:scale-105 active:scale-95"
              >
                <RefreshCw size={15} />
                <span>Retry {totalErrors} Failed Video{totalErrors !== 1 ? 's' : ''}</span>
              </button>
            )}
          </div>

          {isProcessing && validItemsCount > 0 && (
            <div className="w-full max-w-lg mt-4 bg-zinc-900/90 rounded-2xl p-4 border border-zinc-800 shadow-xl space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400 font-semibold">Overall Batch Pipeline</span>
                <span className="text-indigo-400 font-mono font-bold">{globalProgress}% ({completedItemsCount} / {validItemsCount} completed)</span>
              </div>
              <div className="w-full bg-zinc-800 h-2.5 rounded-full overflow-hidden">
                <div 
                  className="bg-gradient-to-r from-indigo-500 to-purple-500 h-full rounded-full transition-all duration-500 ease-out" 
                  style={{ width: `${globalProgress}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bulk Paste Multi-Links Modal */}
      <AnimatePresence>
        {bulkPasteGroup && (
          <BulkPasteModal
            group={bulkPasteGroup}
            totalGroupsCount={groups.length}
            onClose={() => setBulkPasteGroup(null)}
            onApply={handleBulkPasteApply}
          />
        )}
      </AnimatePresence>

      {/* Floating Animated Toast Banner */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.95 }}
            className={`fixed top-6 right-6 z-50 max-w-md p-4 rounded-2xl shadow-2xl backdrop-blur-xl border flex items-start gap-3 ${
              toast.type === 'success'
                ? 'bg-emerald-950/95 border-emerald-500/50 text-emerald-100 shadow-emerald-950/60'
                : toast.type === 'error'
                ? 'bg-rose-950/95 border-rose-500/50 text-rose-100 shadow-rose-950/60'
                : 'bg-indigo-950/95 border-indigo-500/50 text-indigo-100 shadow-indigo-950/60'
            }`}
          >
            <div className="mt-0.5 shrink-0">
              {toast.type === 'success' ? (
                <CheckCircle2 size={18} className="text-emerald-400" />
              ) : toast.type === 'error' ? (
                <AlertCircle size={18} className="text-rose-400" />
              ) : (
                <Info size={18} className="text-indigo-400" />
              )}
            </div>
            <div className="flex-1 text-xs font-semibold leading-relaxed">
              {toast.message}
            </div>
            <button
              onClick={() => setToast(null)}
              className="text-white/60 hover:text-white p-0.5 rounded-lg hover:bg-white/10 shrink-0 transition-colors"
            >
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
