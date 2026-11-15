import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Search, Image as ImageIcon, AlertCircle, Loader2, Package, Link as LinkIcon, Play, X, Download, Layers, MonitorPlay, Settings, ChevronDown, Cpu, Zap, Sparkles, Mic, Volume2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import BatchMode, { DiscoveredBatchItemPayload, BatchGroupSummary } from './BatchMode';
import PinterestStudio from './PinterestStudio';
import AmazonProductDiscoveryModal, { AmazonDiscoveredProduct } from './components/AmazonProductDiscoveryModal';
import { BackgroundVideoPreview } from './components/BackgroundVideoPreview';
import { generateText, generateMetadata, generateScriptByAngleV2, AIProvider, extractFeatures, generateChapters, registerScriptSections } from './utils/aiUtils';
import { generateFittedScriptAndAudio } from './utils/durationFitter';
import { buildLeanProductData } from './utils/leanScript';
import { runShortsEngine, recheckScriptGates, type ScrapedProductData } from './utils/dynamicScriptEngine';
import type { GateReport } from './utils/scriptEngine/types';
import { generateContentDNA } from './utils/contentDNA';
import { getAudioContext, renderVideoBlob, renderVideoWebCodecs, clearOldOpfsFiles, downloadFile, getGpuName } from './utils/videoUtils';
// Thumbnail generation removed — user creates thumbnails with external AI tools
import { saveHandle, getHandle } from './utils/idbUtils';
import { saveFilesSafely, isDirHandleUsable, forgetSavedOutputFolder } from './utils/outputFolder';
import { getMediaDurationSafe } from './utils/frameSequence';
import { cleanAmazonImageUrl } from './utils/imageUtils';
import { getOptimizedAffiliateLink, buildAmazonDeepLinks } from './utils/deepLinkUtils';
import QRCode from 'qrcode';

interface ScrapedImage {
  src: string;
  alt: string;
}

interface ScrapeResult {
  productTitle: string;
  mainImages: ScrapedImage[];
  relatedImages: ScrapedImage[];
  featureBullets?: string[];
  specsList?: string[];
  productDescription?: string;
  reviewsSummary?: string;
  userReviewSnippets?: string[];
  productVideos?: string[];
  price?: string;
  rating?: string | number;
  reviewCount?: string | number;
}

export interface SystemHealth {
  status: 'ok' | 'degraded';
  aiProviders: string[];
  python: string;
  edgeTts: boolean;
  localAi: boolean;
  ffmpeg: string;
  platform: string;
  arch?: string;
  totalMemoryGb?: number;
  freeMemoryGb?: number;
}

export const CURATED_VOICES = [
  { id: 'en-GB-RyanNeural', name: 'Ryan (British Male — Natural & Rich #1)', gender: 'Male', region: 'UK' },
  { id: 'en-US-LiamNeural', name: 'Liam (US Male — Warm & Conversational)', gender: 'Male', region: 'US' },
  { id: 'en-US-AndrewMultilingualNeural', name: 'Andrew (US Male — Expressive Multilingual)', gender: 'Male', region: 'US' },
  { id: 'en-US-SteffanNeural', name: 'Steffan (US Male — Upbeat & Clear Reviewer)', gender: 'Male', region: 'US' },
  { id: 'en-US-AndrewNeural', name: 'Andrew Standard (US Male — Tech Authority)', gender: 'Male', region: 'US' },
  { id: 'en-US-BrianMultilingualNeural', name: 'Brian (US Male — Smooth Tech Review)', gender: 'Male', region: 'US' },
  { id: 'en-US-AvaNeural', name: 'Ava (US Female — Crisp & Professional)', gender: 'Female', region: 'US' },
  { id: 'en-US-EmmaNeural', name: 'Emma (US Female — Friendly & Dynamic)', gender: 'Female', region: 'US' },
  { id: 'en-GB-SoniaNeural', name: 'Sonia (British Female — Elegant & Polished)', gender: 'Female', region: 'UK' },
  { id: 'en-US-GuyNeural', name: 'Guy (US Male — Energetic Commercial)', gender: 'Male', region: 'US' },
];

export default function App() {
  const [mode, setMode] = useState<'single' | 'batch' | 'pinterest'>(() => (localStorage.getItem('appMode') === 'pinterest' ? 'pinterest' : 'single'));
  useEffect(() => { try { localStorage.setItem('appMode', mode); } catch { /* ignore */ } }, [mode]);
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScrapeResult | null>(null);
  const [health, setHealth] = useState<SystemHealth | null>(null);

  // Slideshow states
  const [showSlideshow, setShowSlideshow] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);
  const [audioProgress, setAudioProgress] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [generatingAudio, setGeneratingAudio] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingShorts, setExportingShorts] = useState(false);
  const [shortsPhase, setShortsPhase] = useState<string>('');
  const [showDiscoveryModal, setShowDiscoveryModal] = useState(false);
  const [discoveredBatchItems, setDiscoveredBatchItems] = useState<DiscoveredBatchItemPayload[]>([]);
  // Tracks batch groups for the discovery modal's group picker — synced from BatchMode
  const [batchGroupSummaries, setBatchGroupSummaries] = useState<BatchGroupSummary[]>(() => {
    try {
      const saved = localStorage.getItem('batch_group_summaries');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_) {}
    return [];
  });
  const [exportPhase, setExportPhase] = useState<'idle' | 'metadata' | 'intro' | 'slideshow' | 'rendering' | 'outro'>('idle');
  const [exportProgress, setExportProgress] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [introVideo, setIntroVideo] = useState<File | null>(null);
  const [outroVideo, setOutroVideo] = useState<File | null>(null);
  const [bgMusic, setBgMusic] = useState<File | null>(null);
  const [affiliateLink, setAffiliateLink] = useState('');
  const [alibabaAffiliateLink, setAlibabaAffiliateLink] = useState('');
  const [savedOutputHandle, setSavedOutputHandle] = useState<any>(null);

  useEffect(() => {
    getHandle('singleModeOutputFolder').then(handle => {
      if (handle) setSavedOutputHandle(handle);
    }).catch(console.error);

    // Fetch system health diagnostics on load
    fetch('/api/health')
      .then(res => res.json())
      .then(data => setHealth(data))
      .catch(err => console.warn('Health check failed', err));
  }, []);

  const [showSettings, setShowSettings] = useState(false);
  const [aiProvider, setAiProvider] = useState<AIProvider>(() => (localStorage.getItem('aiProvider') as AIProvider) || 'gemini-2.0-flash');
  const [ttsVoice, setTtsVoice] = useState(() => localStorage.getItem('ttsVoice') || 'en-GB-RyanNeural');
  const [targetFps, setTargetFps] = useState<30 | 60>(() => Number(localStorage.getItem('targetFps')) === 60 ? 60 : 30);
  const [scraperProvider, setScraperProvider] = useState<'scrapingbee' | 'scrapfly' | 'crawbase'>(() => (localStorage.getItem('scraperProvider') as 'scrapingbee' | 'scrapfly' | 'crawbase') || 'scrapingbee');
  // Custom API key is stored per-provider so switching providers never leaks an old key
  const [customScrapeKey, setCustomScrapeKey] = useState(() => localStorage.getItem(`customKey_${localStorage.getItem('scraperProvider') || 'scrapingbee'}`) || '');
  const [videoFormat, setVideoFormat] = useState<'landscape' | 'portrait'>(() => (localStorage.getItem('videoFormat') as 'landscape' | 'portrait') || 'landscape');
  const [contentType, setContentType] = useState<'standard' | 'short' | 'long'>(() => (localStorage.getItem('contentType') as 'standard' | 'short' | 'long') || 'standard');
  const [exportMethod, setExportMethod] = useState<'live' | 'cpu'>(() => (localStorage.getItem('exportMethod') as 'live' | 'cpu') || 'cpu');
  const [customDeepLinkOrigin, setCustomDeepLinkOrigin] = useState(() => localStorage.getItem('customDeepLinkOrigin') || '');

  const [introVideoUrl, setIntroVideoUrl] = useState<string | null>(null);
  const [outroVideoUrl, setOutroVideoUrl] = useState<string | null>(null);
  const [productFeatures, setProductFeatures] = useState<string[]>([]);
  const [preloadingProgress, setPreloadingProgress] = useState(0);
  const [isGeneratingMetadata, setIsGeneratingMetadata] = useState(false);
  const [copiedMetadata, setCopiedMetadata] = useState(false);
  const [lastGeneratedMetadata, setLastGeneratedMetadata] = useState<string | null>(null);
  const [channelName, setChannelName] = useState(() => localStorage.getItem('channelName') || '');
  const [showSocialOverlay, setShowSocialOverlay] = useState(() => localStorage.getItem('showSocialOverlay') !== 'false');
  const [showQRCode, setShowQRCode] = useState(() => localStorage.getItem('showQRCode') !== 'false');
  const [showStockFootage, setShowStockFootage] = useState(() => localStorage.getItem('showStockFootage') !== 'false');
  const [useStockFootageOnly, setUseStockFootageOnly] = useState(() => localStorage.getItem('useStockFootageOnly') === 'true');

  useEffect(() => {
    localStorage.setItem('useStockFootageOnly', useStockFootageOnly.toString());
  }, [useStockFootageOnly]);

  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string | null>(null);
  const [previewBgVideoUrl, setPreviewBgVideoUrl] = useState<string | null>(null);

  // Pre-decode images when results are fetched to prevent lag in slideshow
  useEffect(() => {
    if (!result || result.mainImages.length === 0) return;

    let decodedCount = 0;
    const total = result.mainImages.length;

    result.mainImages.forEach(img => {
      const i = new Image();
      i.src = img.src;
      i.decode().then(() => {
        decodedCount++;
        setPreloadingProgress(Math.round((decodedCount / total) * 100));
      }).catch(err => {
        console.warn("Image decode failed for:", img.src, err);
        decodedCount++;
        setPreloadingProgress(Math.round((decodedCount / total) * 100));
      });
    });
  }, [result]);

  useEffect(() => {
    if (introVideo) {
      const url = URL.createObjectURL(introVideo);
      setIntroVideoUrl(url);
      return () => URL.revokeObjectURL(url);
    } else {
      setIntroVideoUrl(null);
    }
  }, [introVideo]);

  useEffect(() => {
    if (outroVideo) {
      const url = URL.createObjectURL(outroVideo);
      setOutroVideoUrl(url);
      return () => URL.revokeObjectURL(url);
    } else {
      setOutroVideoUrl(null);
    }
  }, [outroVideo]);

  // Prevent accidental close when processing
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (generatingAudio || exporting) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [generatingAudio, exporting]);

  // Heartbeat to prevent Codex/IDX inactivity reclamation
  useEffect(() => {
    const interval = setInterval(() => {
      fetch('/api/ping').catch(() => { });
    }, 4 * 60 * 1000); // Every 4 mins
    return () => clearInterval(interval);
  }, []);
  // Sync batch group summaries whenever BatchMode broadcasts an update
  // so the discovery modal always shows the real groups with correct names/counts
  useEffect(() => {
    const handleGroupsUpdate = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (Array.isArray(detail) && detail.length > 0) {
        setBatchGroupSummaries(detail as BatchGroupSummary[]);
      }
    };
    window.addEventListener('batch_groups_updated', handleGroupsUpdate);
    return () => window.removeEventListener('batch_groups_updated', handleGroupsUpdate);
  }, []);


  // Generate QR code whenever affiliate link changes (using Smart Deep Link for instant mobile app launching)
  useEffect(() => {
    if (affiliateLink && showQRCode) {
      const targetUrl = getOptimizedAffiliateLink(affiliateLink, true);
      QRCode.toDataURL(targetUrl, {
        margin: 2,
        width: 256,
        color: {
          dark: '#000000',
          light: '#ffffff',
        },
      })
        .then(url => {
          console.log('QR Code generated successfully with Smart Deep Link:', targetUrl);
          setQrCodeDataUrl(url);
        })
        .catch(err => console.error('QR generation failed', err));
    } else {
      setQrCodeDataUrl(null);
    }
  }, [affiliateLink, showQRCode]);

  // Image deselection: set of indices the user has excluded from slideshow/export
  const [deselectedImages, setDeselectedImages] = useState<Set<number>>(new Set());

  const toggleImageSelection = (idx: number) => {
    setDeselectedImages(prev => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  // Ensure all images are high-resolution by cleaning their URLs
  const allImagesFull = useMemo(() => result ? result.mainImages.map(img => ({
    ...img,
    src: cleanAmazonImageUrl(img.src)
  })) : [], [result]);

  // Only include images the user hasn't deselected
  const allImages = useMemo(() => allImagesFull.filter((_, idx) => !deselectedImages.has(idx)), [allImagesFull, deselectedImages]);

  const formatTime = (seconds: number) => {
    if (isNaN(seconds) || !isFinite(seconds)) return "0:00";
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const [previewPhase, setPreviewPhase] = useState<'idle' | 'intro' | 'slideshow' | 'outro'>('idle');
  const hasPlayedIntro = useRef(false);
  const hasPlayedOutro = useRef(false);
  const generatedScriptRef = useRef<string>('');
  // Phase 1.5: gate outcome of the current script. A needs_review script is
  // NEVER sent to TTS/render — the red banner below blocks it until Re-check
  // passes (or the user regenerates with different settings).
  const [scriptGate, setScriptGate] = useState<{ status: 'ready' | 'needs_review'; report: GateReport } | null>(null);
  const [rechecking, setRechecking] = useState(false);

  // Invalidate cached audio when generation settings change
  useEffect(() => {
    setAudioUrl(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    generatedScriptRef.current = '';
    setScriptGate(null);
  }, [aiProvider, contentType]);
  // Mirror outroVideo in a ref so audio.onended closure always sees the current value
  const outroVideoRef = useRef<File | null>(null);
  useEffect(() => { outroVideoRef.current = outroVideo; }, [outroVideo]);
  // Ref-based lock to prevent concurrent startSlideshow / exportVideo calls.
  // React state alone can't guard against this because multiple async calls
  // can be in-flight during the long TTS generation wait.
  const isBusyRef = useRef(false);

  const stopSlideshow = () => {
    setShowSlideshow(false);
    setPreviewPhase('idle');
    setGeneratingAudio(false);
    isBusyRef.current = false; // release the lock
    hasPlayedIntro.current = false;
    hasPlayedOutro.current = false;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    const bgAudio = document.getElementById('bg-music-audio') as HTMLAudioElement;
    if (bgAudio) {
      bgAudio.pause();
      if (bgAudio.src.startsWith('blob:')) {
        URL.revokeObjectURL(bgAudio.src);
      }
      bgAudio.src = '';
      bgAudio.remove();
    }
  };

  // NOTE: audio event listeners are attached directly in startAudioAndSlides
  // to avoid useEffect firing before the async audio object is created.

  const generateAudioIfNeeded = async () => {
    if (audioUrl && productFeatures.length > 0) return { url: audioUrl, features: productFeatures };
    if (!result?.productTitle) return null;

    setGeneratingAudio(true);
    let attempts = 0;
    const MAX_ATTEMPTS = 3;
    let fallbackText = "";

    try {
      while (attempts < MAX_ATTEMPTS) {
        attempts++;
        console.log(`Generating script (Attempt ${attempts})...`);
        // Use Content DNA for script angle and voice variety
        const dna = generateContentDNA(result.productTitle);

        // Standard (4 min) and long reviews: one-call lean script + duration fitter, so the
        // voiceover lands in the target window (3:45–4:05 for standard) and always ends properly.
        if (contentType === 'standard' || contentType === 'long') {
          const featuresPromise = extractFeatures(aiProvider, result.productTitle).catch(() => [] as string[]);
          const [introSec, outroSec] = await Promise.all([
            introVideo ? getMediaDurationSafe(introVideo, 20000).catch(() => 0) : Promise.resolve(0),
            outroVideo ? getMediaDurationSafe(outroVideo, 20000).catch(() => 0) : Promise.resolve(0),
          ]);
          const fitted = await generateFittedScriptAndAudio({
            extraSeconds: (introSec || 0) + (outroSec || 0),
            provider: aiProvider,
            data: buildLeanProductData({
              title: result.productTitle,
              bullets: result.featureBullets,
              specs: result.specsList,
              description: result.productDescription,
              reviewsSummary: result.reviewsSummary,
              reviewSnippets: result.userReviewSnippets,
            }),
            contentType,
            voice: ttsVoice || dna.voice.voice,
          });
          generatedScriptRef.current = fitted.script.script;
          registerScriptSections(fitted.script.sections);
          setScriptGate(null);
          const features = await featuresPromise;
          setProductFeatures(features);
          const url = URL.createObjectURL(fitted.audioBlob);
          setAudioUrl(prev => {
            if (prev) URL.revokeObjectURL(prev);
            return url;
          });
          return { url, features };
        }

        // Phase 1.5: V2 returns the gate outcome. A needs_review script is
        // never voiced — it stops here and the red banner offers a Re-check.
        const scriptResult = await generateScriptByAngleV2(aiProvider, result.productTitle, contentType, dna.scriptAngle, attempts, undefined, {
          price: result.price,
          verifiedSpecs: (result.specsList && result.specsList.length > 0) ? result.specsList : result.featureBullets,
          bullets: result.featureBullets,
          description: result.productDescription,
          reviewsSummary: result.reviewsSummary,
          reviewSnippets: result.userReviewSnippets,
          rating: result.rating,
          reviewCount: result.reviewCount,
        });
        const script = scriptResult.script;
        generatedScriptRef.current = script;
        setScriptGate(scriptResult.status && scriptResult.gateReport
          ? { status: scriptResult.status, report: scriptResult.gateReport }
          : null);
        // Strict mode is off: every generated script is voiced. Gate findings are logged only.
        if (!script || !script.trim()) throw new Error('The AI returned an empty script. Please try again.');

        const featuresPromise = extractFeatures(aiProvider, result.productTitle);

        let ttsRes: Response | null = null;
        for (let ttsAttempt = 0; ttsAttempt < 1; ttsAttempt++) {
          // AbortController ensures the fetch never hangs longer than 360 s (6 minutes).
          const ttsAbort = new AbortController();
          const ttsAbortTimer = setTimeout(() => ttsAbort.abort(), 360_000);
          try {
            ttsRes = await fetch('/api/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: script,
                voice: ttsVoice || dna.voice.voice,  // User-configured or DNA-based voice
                rate: 'default',
              }),
              signal: ttsAbort.signal,
            });
          } catch (fetchErr: any) {
            if (fetchErr.name === 'AbortError') {
              throw new Error('TTS request timed out after 360 seconds. Please check your connection and try again.');
            }
            throw fetchErr;
          } finally {
            clearTimeout(ttsAbortTimer);
          }
          if (ttsRes.ok) break;
        }

        if (!ttsRes || !ttsRes.ok) throw new Error("Failed to fetch audio from Edge TTS globally");

        const blob = await ttsRes.blob();

        // Duration filtering for 'long' content type
        if (contentType === 'long') {
          // Estimate based on actual ffmpeg output: 192 kbps stereo = 24,000 bytes/sec.
          // The old value (6,000 = 48 kbps) was 4× too low, making every audio look
          // short and triggering 2 pointless extra TTS generation attempts per video.
          const BYTES_PER_SEC = 24_000;
          const estimatedDuration = blob.size / BYTES_PER_SEC;
          console.log(`Generated "long" script duration: ${Math.floor(estimatedDuration / 60)}m ${Math.floor(estimatedDuration % 60)}s (Size: ${blob.size} bytes)`);

          if (estimatedDuration < 360 && attempts < MAX_ATTEMPTS) {
            console.warn(`Script too short (${Math.round(estimatedDuration)}s), regenerating...`);
            continue;
          }
        }

        const features = await featuresPromise;
        setProductFeatures(features);
        const url = URL.createObjectURL(blob);

        setAudioUrl(prev => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        return { url, features };
      }
      return null;
    } catch (err: any) {
      console.error("Failed to generate audio", err);
      setError(err.message || "Failed to generate AI voiceover");
      return null;
    } finally {
      setGeneratingAudio(false);
    }
  };

  // Phase 1.5: re-run the full code gate battery on the current script
  // (no regeneration). Updates the banner; TTS/render stay blocked while the
  // status is needs_review.
  const recheckScript = async () => {
    if (!result?.productTitle || rechecking || !generatedScriptRef.current) return;
    setRechecking(true);
    try {
      const dedupe = (arr?: (string | undefined)[]) =>
        Array.from(new Set((arr || []).map((x) => (x || '').trim()).filter((x) => x.length > 2)));
      const report = await recheckScriptGates(aiProvider, {
        title: result.productTitle,
        bullets: dedupe(result.featureBullets),
        specs: dedupe(result.specsList),
        price: result.price,
        description: (result.productDescription || '').slice(0, 3000),
        customersSay: result.reviewsSummary,
        reviews: dedupe(result.userReviewSnippets).slice(0, 12),
        rating: result.rating,
        reviewCount: result.reviewCount,
      }, generatedScriptRef.current);
      setScriptGate({ status: report.status, report });
      console.log(`[Gate] Re-check: ${report.status} (hard=${report.blockingIssues.length}, soft=${report.softIssues.length})`);
    } catch (err: any) {
      console.error('[Gate] Re-check failed:', err);
      setError(err?.message || 'Script gate re-check failed');
    } finally {
      setRechecking(false);
    }
  };


  const fetchMultipleStockVideosIfNeeded = async (productTitle: string, isStockFootageOnly: boolean): Promise<string[] | undefined> => {
    if (!showStockFootage && !isStockFootageOnly) return undefined;
    try {
      const { generateMultipleStockVideoKeywords, generateStockVideoKeywords } = await import('./utils/aiUtils');

      if (isStockFootageOnly) {
        const keywords = await generateMultipleStockVideoKeywords(aiProvider, productTitle, 6);
        const promises = keywords.map(async (keyword) => {
          try {
            const res = await fetch('/api/stock-video', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ keyword })
            });
            const data = await res.json();
            return data.videoUrl as string;
          } catch (e) { return undefined; }
        });
        const urls = await Promise.all(promises);
        const validUrls = urls.filter(Boolean) as string[];
        return validUrls.length > 0 ? validUrls : undefined;
      } else {
        const keyword = await generateStockVideoKeywords(aiProvider, productTitle);
        const res = await fetch('/api/stock-video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ keyword })
        });
        const data = await res.json();
        return data.videoUrl ? [data.videoUrl] : undefined;
      }
    } catch (err) {
      console.warn("Stock video fetch failed, falling back to blur", err);
      return undefined;
    }
  };

  // startAudioAndSlides now takes a pre-generated audio URL.
  // It does NOT generate audio itself — that's done upfront in startSlideshow.
  const startAudioAndSlides = (preGeneratedUrl: string) => {
    // Bail if user closed the preview during an async gap (e.g. intro playing)
    if (!isBusyRef.current) return;

    // Kill any existing audio FIRST to prevent overlapping playback
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.ontimeupdate = null;
      audioRef.current.onended = null;
      audioRef.current.onloadedmetadata = null;
    }
    const existingBg = document.getElementById('bg-music-audio') as HTMLAudioElement;
    if (existingBg) {
      existingBg.pause();
      if (existingBg.src.startsWith('blob:')) URL.revokeObjectURL(existingBg.src);
      existingBg.src = '';
      existingBg.remove();
    }

    audioRef.current = new Audio(preGeneratedUrl);
    const audio = audioRef.current;
    audio.playbackRate = 1.0; // Normal pace

    audio.ontimeupdate = () => {
      setAudioProgress(audio.currentTime);
      setAudioDuration(audio.duration || 0);
      const currentSlideIdx = Math.floor(audio.currentTime / 4) % allImages.length;
      setSlideIndex(currentSlideIdx);
    };
    audio.onloadedmetadata = () => {
      setAudioDuration(audio.duration || 0);
    };
    audio.onended = () => {
      if (outroVideoRef.current) {
        setPreviewPhase('outro');
      } else {
        stopSlideshow();
      }
    };
    audio.onerror = () => {
      console.error("Preview audio failed to load:", audio.error);
      alert("Failed to load preview audio. The server might be experiencing issues.");
      stopSlideshow();
    };

    setSlideIndex(0);
    setAudioProgress(0);
    setPreviewPhase('slideshow');

    // Remove the staggered start delay to preserve the user's click gesture for audio
    if (!isBusyRef.current) return;
    audio.currentTime = 0;
    audio.play().catch(e => {
      console.error("Audio playback failed", e);
      // Fallback: If blocked, we might need another direct interaction
    });

    if (bgMusic) {
      const bgAudio = document.createElement('audio');
      bgAudio.id = 'bg-music-audio';
      bgAudio.loop = true;
      bgAudio.volume = 1.0;
      document.body.appendChild(bgAudio);
      bgAudio.src = URL.createObjectURL(bgMusic);
      bgAudio.currentTime = 0;
      bgAudio.play().catch(e => console.error("Failed to play bg music", e));
    }
  };

  // Cached URL stored here so the intro onEnded can access it without closure issues
  const cachedAudioUrlRef = useRef<string | null>(null);

  const startSlideshow = async () => {
    if (allImages.length === 0) return;
    if (isBusyRef.current) {
      alert('Still generating - please wait until it finishes.');
      return;
    }

    // Step 1: Generate audio FIRST, but DO NOT open the modal automatically.
    // The user explicitly requested a two-step process where they have to click again.
    if (!audioUrl) {
      isBusyRef.current = true;
      const audioRes = await generateAudioIfNeeded();
      const url = audioRes?.url || null;

      // If generation wasn't cancelled or failed, cache it, but do NOT open the modal.
      if (url && isBusyRef.current) {
        cachedAudioUrlRef.current = url;
      }

      isBusyRef.current = false;
      return;
    }

    // Step 2: Audio is ready, user clicked the button again.
    // NOW open the modal.
    isBusyRef.current = true;
    cachedAudioUrlRef.current = audioUrl;

    // Force resume the AudioContext on this direct user gesture to ensure the video capture context is ready
    const audioCtx = getAudioContext();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(e => console.warn("Failed to resume context on click", e));
    }

    hasPlayedIntro.current = false;
    hasPlayedOutro.current = false;

    setShowSlideshow(true);
    if (introVideo) {
      setPreviewPhase('intro');
    } else {
      // Pre-fetch stock video for preview if enabled
      if ((showStockFootage || useStockFootageOnly) && result?.productTitle) {
        fetchMultipleStockVideosIfNeeded(result.productTitle, useStockFootageOnly).then(urls => {
          if (urls && urls.length > 0) setPreviewBgVideoUrl(urls[0]);
        });
      }
      startAudioAndSlides(audioUrl);
    }
  };

  const exportVideo = async () => {
    if (allImages.length === 0 || !result) return;
    if (isBusyRef.current) {
      alert('Still generating — please wait until it finishes.');
      return;
    }
    isBusyRef.current = true;

    // Clear old OPFS files safely so we don't leak disk space across sessions
    await clearOldOpfsFiles();

    // Eagerly resume audio context using the strict user gesture before any async waits
    const audioCtx = getAudioContext();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(e => console.warn("Eager resume failed", e));
    }

    let dirHandle: any = savedOutputHandle;
    // The remembered folder may have been moved/renamed/deleted since last session.
    if (dirHandle && !(await isDirHandleUsable(dirHandle, { requestPermission: true }))) {
      console.warn('Saved output folder is missing or not permitted; asking for a new one.');
      dirHandle = null;
      setSavedOutputHandle(null);
      await forgetSavedOutputFolder();
    }

    if (!dirHandle && 'showDirectoryPicker' in window) {
      try {
        dirHandle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
        setSavedOutputHandle(dirHandle);
        saveHandle('singleModeOutputFolder', dirHandle).catch(console.error);
      } catch (err: any) {
        if (err.name === 'AbortError') {
          console.log('User cancelled directory picker');
          isBusyRef.current = false;
          return;
        }
        console.warn('Directory picker failed or blocked, falling back to standard download', err);
        dirHandle = null;
      }
    }

    setExporting(true);
    setExportPhase('metadata');
    setExportProgress(0);

    try {
      // Generate Content DNA for this product export
      const exportDna = generateContentDNA(result.productTitle);
      const { title, description, tags, fullText } = await generateMetadata(aiProvider, result.productTitle, affiliateLink, channelName, alibabaAffiliateLink, exportDna.titleFormula, undefined, { script: generatedScriptRef.current || undefined, bullets: result.featureBullets, specs: result.specsList });

      // Thumbnail generation removed — user creates thumbnails externally

      const audioResult = await generateAudioIfNeeded();
      if (!audioResult) {
        setExporting(false);
        setExportPhase('idle');
        isBusyRef.current = false;
        return; // Error already set by generateAudioIfNeeded
      }
      const finalAudioUrl = audioResult.url;
      const finalFeatures = audioResult.features;

      // Automatically measure actual audio duration for accurate chapters
      const audioDuration: number = await new Promise<number>((resolve) => {
        const a = new Audio(finalAudioUrl);
        a.onloadedmetadata = () => resolve(a.duration || 0);
        a.onerror = () => resolve(0);
        setTimeout(() => resolve(0), 3000);
      });

      // Server-side ffmpeg probe: works even if this tab is in the background (a hidden <video> doesn't).
      const getFileDuration = (file: File | null): Promise<number> => getMediaDurationSafe(file, 20000);

      const [introDur, outroDur] = await Promise.all([
        getFileDuration(introVideo),
        getFileDuration(outroVideo),
      ]);

      const chaptersBlock = generateChapters({
        introDuration: introDur,
        outroDuration: outroDur,
        audioDuration,
        contentType,
      });

      // Inject chapters into description
      const metadataText = fullText.replace(
        /^(DESCRIPTION:\n(?:Click here[^\n]*\n)*\n*)/m,
        `$1${chaptersBlock}\n\n`
      );

      // Prioritize actual scraped Amazon product videos; fallback to stock footage search
      let bgVideoUrls: string[] | undefined = undefined;
      if (result.productVideos && result.productVideos.length > 0) {
        bgVideoUrls = result.productVideos;
      } else {
        bgVideoUrls = await fetchMultipleStockVideosIfNeeded(result.productTitle, useStockFootageOnly);
      }

      const renderFn = exportMethod === 'cpu' ? renderVideoWebCodecs : renderVideoBlob;

      const videoBlob = await renderFn(
        useStockFootageOnly ? [] : allImages,
        finalAudioUrl,
        introVideo,
        outroVideo,
        bgMusic,
        (progress, phase) => {
          setExportProgress(progress);
          setExportPhase(phase as any);
        },
        videoFormat,
        null,
        finalFeatures,
        showSocialOverlay,
        channelName,
        showQRCode,
        affiliateLink,
        bgVideoUrls,
        exportDna.themeIndex,
        exportDna.ctaVariant,
        exportDna.overlayLayout,
        targetFps
      );

      const ext = videoBlob.type.includes('mp4') ? 'mp4' : 'webm';

      {
        // Never loses the render: retries in a re-created product folder, else downloads.
        const folderName = result.productTitle.replace(/[^a-z0-9]/gi, '_').substring(0, 50) || 'Product_Review';
        const getProductDir = async () => {
          if (!dirHandle || !(await isDirHandleUsable(dirHandle))) return null;
          return dirHandle.getDirectoryHandle(folderName, { create: true });
        };
        let productDir: any = null;
        try { productDir = await getProductDir(); } catch { productDir = null; }
        const saveRes = await saveFilesSafely({
          dir: productDir,
          recreate: getProductDir,
          downloadPrefix: `${folderName}_`,
          files: [
            { name: productDir ? `review_video.${ext}` : `video.${ext}`, data: videoBlob },
            { name: productDir ? 'seo_metadata.txt' : 'seo.txt', data: metadataText },
          ],
        });
        if (saveRes.savedTo === 'folder') {
          alert(`Successfully saved video and metadata to folder: ${folderName}`);
        } else if (dirHandle) {
          setSavedOutputHandle(null);
          await forgetSavedOutputFolder();
          alert(`The output folder could not be written (it may have been moved or deleted), so the video was saved to your Downloads folder instead.\n\nDetails: ${saveRes.error || 'unknown error'}`);
        }
      }

      setExporting(false);
      setExportPhase('idle');
      setExportProgress(0);
      isBusyRef.current = false;
    } catch (err: any) {
      console.error(err);
      alert("Failed to export video: " + err.message);
      setExporting(false);
      setExportPhase('idle');
      setExportProgress(0);
      isBusyRef.current = false;
    }
  };

  const copyMetadataToClipboard = async () => {
    if (!result) return;
    setIsGeneratingMetadata(true);
    try {
      const { fullText } = await generateMetadata(aiProvider, result.productTitle, affiliateLink, channelName, alibabaAffiliateLink);

      // Measure real audio duration if we already have it; otherwise estimate from content type
      let clipAudioDuration = 0;
      if (audioUrl) {
        clipAudioDuration = await new Promise<number>((resolve) => {
          const a = new Audio(audioUrl);
          a.onloadedmetadata = () => resolve(a.duration || 0);
          a.onerror = () => resolve(0);
        });
      }
      if (clipAudioDuration <= 0) {
        // Fallback estimates: short ~30s, standard ~130s, long ~420s
        clipAudioDuration = contentType === 'short' ? 30 : contentType === 'long' ? 420 : 130;
      }

      const clipChapters = generateChapters({
        introDuration: 0,
        outroDuration: 0,
        audioDuration: clipAudioDuration,
        contentType,
      });

      const fullTextWithChapters = fullText.replace(
        /^(DESCRIPTION:\n(?:Click here[^\n]*\n)*\n*)/m,
        `$1${clipChapters}\n\n`
      );

      await navigator.clipboard.writeText(fullTextWithChapters);
      setLastGeneratedMetadata(fullTextWithChapters);
      setCopiedMetadata(true);
      setTimeout(() => setCopiedMetadata(false), 2000);
    } catch (err) {
      console.error(err);
      alert('Failed to generate metadata');
    } finally {
      setIsGeneratingMetadata(false);
    }
  };

  // Amazon Product Discovery handlers
  const handleSelectDiscoveredForSingle = (product: AmazonDiscoveredProduct) => {
    // Populate the URL field and affiliate link then close modal — stays in current mode
    setUrl(product.canonicalUrl);
    setAffiliateLink(product.affiliateUrl);
    setShowDiscoveryModal(false);
  };

  const handleAddDiscoveredToBatch = (product: AmazonDiscoveredProduct, targetGroupId?: string) => {
    // Queue item for BatchMode to ingest — do NOT close modal or switch mode.
    // The modal shows its own success toast; user can keep adding more products.
    setDiscoveredBatchItems(prev => [
      ...prev,
      {
        amazonUrl: product.canonicalUrl,
        affiliateLink: product.affiliateUrl,
        targetGroupId,
        productTitle: product.title,
        asin: product.asin,
        requestId: `${product.asin}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      },
    ]);
    // Silently switch to batch mode if not already there so BatchMode's useEffect can process
    setMode('batch');
  };

  const handleAddMultipleDiscoveredToBatch = (products: AmazonDiscoveredProduct[], targetGroupId?: string) => {
    // Queue all selected items — do NOT close modal or switch mode.
    setDiscoveredBatchItems(prev => [
      ...prev,
      ...products.map(p => ({
        amazonUrl: p.canonicalUrl,
        affiliateLink: p.affiliateUrl,
        targetGroupId,
        productTitle: p.title,
        asin: p.asin,
        requestId: `${p.asin}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      })),
    ]);
    setMode('batch');
  };

  const exportShorts = async () => {
    if (!result || allImages.length === 0) return;
    if (isBusyRef.current) {
      alert('Still generating \u2014 please wait until it finishes.');
      return;
    }
    isBusyRef.current = true;
    setExportingShorts(true);
    setShortsPhase('Profiling product with 8-stage engine...');
    try {
      const scrapedData: ScrapedProductData = {
        title: result.productTitle,
        featureBullets: productFeatures && productFeatures.length > 0 ? productFeatures : [],
        images: allImages.map((img) => img.src),
      };
      setShortsPhase('Stage S1: Category profile & angle pick...');
      const shortsOutput = await runShortsEngine(aiProvider, scrapedData);
      // Strict mode is off: a short with gate findings is still voiced and rendered.
      if (shortsOutput.status === 'needs_review') {
        console.warn('[Shorts] gate findings (not blocking):', (shortsOutput.gateReport?.blockingIssues || []).slice(0, 3).map((i) => `[${i.gate}] ${i.detail}`).join(' | '));
      }
      if (!shortsOutput.ttsScript || !shortsOutput.ttsScript.trim()) {
        throw new Error('The AI returned an empty short script. Please try again.');
      }
      setShortsPhase('Synthesizing voiceover...');
      let ttsRes: Response | null = null;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const ttsAbort = new AbortController();
          const ttsTimer = setTimeout(() => ttsAbort.abort(), 240_000);
          ttsRes = await fetch('/api/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: shortsOutput.ttsScript,
              voice: ttsVoice || 'en-US-AndrewMultilingualNeural',
              rate: '+8%',
            }),
            signal: ttsAbort.signal,
          });
          clearTimeout(ttsTimer);
          if (ttsRes.ok) break;
        } catch (ttsErr: any) {
          console.warn(`Shorts TTS attempt ${attempt}:`, ttsErr.message);
        }
        if (attempt < 2) await new Promise((r) => setTimeout(r, 1000));
      }
      if (!ttsRes || !ttsRes.ok) throw new Error('Failed to synthesize voiceover');
      const audioBlob = await ttsRes.blob();
      setShortsPhase('Rendering 9:16 Short...');
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      const ctx = canvas.getContext('2d')!;
      const grad = ctx.createLinearGradient(0, 0, 0, 1920);
      grad.addColorStop(0, '#0f0c29');
      grad.addColorStop(0.5, '#302b63');
      grad.addColorStop(1, '#24243e');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1080, 1920);
      if (allImages.length > 0) {
        try {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject();
            img.src = `/api/proxy-image?url=${encodeURIComponent(allImages[0].src)}`;
          });
          const scale = Math.min(960 / img.width, 960 / img.height);
          const w = img.width * scale;
          const h = img.height * scale;
          ctx.drawImage(img, (1080 - w) / 2, 200, w, h);
        } catch (_) {}
      }
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(0, 1200, 1080, 720);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 68px Arial';
      ctx.textAlign = 'center';
      const hookWords = shortsOutput.script.hook.split(' ');
      const lines2: string[] = [];
      let line = '';
      for (const word of hookWords) {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width > 940) { lines2.push(line); line = word; }
        else line = test;
      }
      if (line) lines2.push(line);
      lines2.forEach((l, i) => ctx.fillText(l, 540, 1280 + i * 84));
      ctx.font = '38px Arial';
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillText('Link in description \ud83d\udd17', 540, 1820);
      const stream = canvas.captureStream(1);
      const audioBuf = await new Response(audioBlob).arrayBuffer();
      const audioCtx2 = new AudioContext();
      const decoded = await audioCtx2.decodeAudioData(audioBuf);
      const sourceNode = audioCtx2.createBufferSource();
      sourceNode.buffer = decoded;
      const dest = audioCtx2.createMediaStreamDestination();
      sourceNode.connect(dest);
      stream.addTrack(dest.stream.getAudioTracks()[0]);
      sourceNode.start();
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus' });
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      const videoDuration = decoded.duration * 1000;
      await new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
        recorder.start();
        setTimeout(() => recorder.stop(), videoDuration + 600);
      });
      sourceNode.stop();
      audioCtx2.close();
      const videoBlob = new Blob(chunks, { type: 'video/webm' });
      const safeTitle = result.productTitle.replace(/[^a-z0-9]/gi, '_').substring(0, 50);
      const metaText = `HOOK:\n${shortsOutput.script.hook}\n\nFULL SCRIPT:\n${shortsOutput.fullScript}\n\nWORD COUNT: ${shortsOutput.wordCount}`;
      downloadFile(videoBlob, `${safeTitle}_SHORTS_9x16.webm`);
      downloadFile(metaText, `${safeTitle}_SHORTS_script.txt`);
      alert(`YouTube Short generated!\n"${shortsOutput.script.hook}"\nWords: ${shortsOutput.wordCount}`);
    } catch (err: any) {
      console.error(err);
      alert('Failed to export YouTube Short: ' + err.message);
    } finally {
      setExportingShorts(false);
      setShortsPhase('');
      isBusyRef.current = false;
    }
  };

  const handleScrape = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url) return;

    setLoading(true);
    setError(null);
    setResult(null);
    setScriptGate(null); // Phase 1.5: clear the gate banner on a new scrape
    setShowSlideshow(false);
    setPreviewPhase('idle');
    setDeselectedImages(new Set()); // reset deselection on new scrape
    setProductFeatures([]); // Bug fix: reset features on new scrape
    // Cancel any in-flight preview/export
    isBusyRef.current = false;
    // Stop any playing audio
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.ontimeupdate = null;
      audioRef.current.onended = null;
      audioRef.current = null;
    }
    const bgAudio = document.getElementById('bg-music-audio') as HTMLAudioElement;
    if (bgAudio) {
      bgAudio.pause();
      if (bgAudio.src.startsWith('blob:')) URL.revokeObjectURL(bgAudio.src);
      bgAudio.src = '';
      bgAudio.remove();
    }
    // Revoke old blob URL
    setAudioUrl(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });

    try {
      const response = await fetch('/api/scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, apiKey: customScrapeKey, scraperProvider }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to scrape');
      }

      // Pre-load images to sort by resolution (highest first) and filter out tiny blanks (e.g. 1x1 Amazon tracking pixels)
      const loadImg = (src: string) => new Promise<{ src: string, resolution: number }>((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ src, resolution: img.naturalWidth * img.naturalHeight });
        img.onerror = () => resolve({ src, resolution: 0 });
        img.src = src.startsWith('data:') ? src : `/api/proxy-image?url=${encodeURIComponent(src)}`;
      });

      const loaded = await Promise.all((data.mainImages || []).map((img: any) => loadImg(img.src)));
      const sortedMainImages = [...(data.mainImages || [])].sort((a, b) => {
        const resA = loaded.find(l => l.src === a.src)?.resolution || 0;
        const resB = loaded.find(l => l.src === b.src)?.resolution || 0;
        return resB - resA;
      }).filter(img => {
        const res = loaded.find(l => l.src === img.src)?.resolution || 0;
        // Require at least ~400×400px (160,000 px²) — filters out Amazon thumbnails and tracking pixels.
        // With the new _SL1500_ proxy upgrade, real product images will be 500,000+ px².
        return res > 160_000;
      });

      let finalImages = sortedMainImages;
      if (useStockFootageOnly) {
        // Insert dummy transparent image so App.tsx UI rendering logic doesn't crash on empty allImages
        finalImages = [{ src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', alt: 'Stock Footage Only' }];
      }
      data.mainImages = finalImages;
      setResult(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 text-white font-sans selection:bg-indigo-500/30 selection:text-indigo-200">
      {/* System Hardware Diagnostics Banner */}
      <div className="bg-gradient-to-r from-zinc-900 via-slate-900 to-indigo-950 text-white text-xs py-2 px-4 border-b border-indigo-900/40">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4 flex-wrap">
            <span className="flex items-center gap-1.5 font-medium text-emerald-400">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              {health?.edgeTts ? 'Edge TTS: Python Neural Ready' : 'TTS Engine: Ready'}
            </span>
            <span className="flex items-center gap-1.5 text-zinc-300">
              <Cpu size={13} className="text-indigo-400" />
              <span title="The GPU your browser actually renders on">GPU: <strong>{getGpuName()}</strong></span>
            </span>
            <span className="flex items-center gap-1.5 text-zinc-300">
              <Zap size={13} className="text-amber-400" />
              <span>AI Engine: <strong>{aiProvider.toUpperCase()}</strong></span>
            </span>
          </div>
          <div className="flex items-center gap-3 text-zinc-400">
            <span>RAM: <strong>16 GB Safe Profile</strong></span>
            <span className="bg-indigo-500/20 text-indigo-300 px-2 py-0.5 rounded-full border border-indigo-500/30 text-[11px]">Hardware Fast</span>
          </div>
        </div>
      </div>

      <header className="bg-slate-900/80 backdrop-blur-xl border-b border-white/10 sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center text-white shadow-sm">
              <Package size={18} />
            </div>
            <div>
              <h1 className="font-semibold text-lg tracking-tight">Amazon Video Creator</h1>
              <p className="text-[11px] text-zinc-400 font-medium">Local Laptop Edition (GPU Accelerated)</p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center bg-white/10 p-1 rounded-lg border border-white/10">
              <button
                onClick={() => setMode('single')}
                className={`px-3 py-1.5 text-sm font-medium rounded-md flex items-center gap-2 transition-colors ${mode === 'single' ? 'bg-white/20 shadow-sm text-white' : 'text-zinc-400 hover:text-white'
                  }`}
              >
                <MonitorPlay size={16} />
                Single
              </button>
              <button
                onClick={() => setMode('batch')}
                className={`px-3 py-1.5 text-sm font-medium rounded-md flex items-center gap-2 transition-colors ${mode === 'batch' ? 'bg-white/20 shadow-sm text-white' : 'text-zinc-400 hover:text-white'
                  }`}
              >
                <Layers size={16} />
                Batch
              </button>
              <button
                onClick={() => setMode('pinterest')}
                className={`px-3 py-1.5 text-sm font-medium rounded-md flex items-center gap-2 transition-colors ${mode === 'pinterest' ? 'bg-rose-500/30 shadow-sm text-white' : 'text-zinc-400 hover:text-white'
                  }`}
              >
                <Sparkles size={16} />
                Pinterest
              </button>
            </div>
            <button
              onClick={() => setShowSettings(true)}
              className="p-2 text-zinc-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
              title="Settings"
            >
              <Settings size={20} />
            </button>
          </div>
        </div>
      </header>

      {/* Settings Modal */}
      <AnimatePresence>
        {showSettings && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-slate-900 border border-white/10 rounded-2xl shadow-xl w-full max-w-lg overflow-hidden max-h-[90vh] flex flex-col"
            >
              <div className="flex items-center justify-between p-6 border-b border-white/10">
                <div>
                  <h3 className="text-lg font-semibold text-white">Settings & Hardware Configuration</h3>
                  <p className="text-xs text-zinc-400">Configure AI models, Edge TTS voices, and GPU rendering</p>
                </div>
                <button
                  onClick={() => setShowSettings(false)}
                  className="text-zinc-400 hover:text-zinc-600 transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 overflow-y-auto space-y-4">
                <div>
                  <label className="block text-sm font-medium text-zinc-300 mb-1">
                    AI Provider (Script & SEO)
                  </label>
                  <select
                    value={aiProvider}
                    onChange={(e) => setAiProvider(e.target.value as AIProvider)}
                    className="w-full px-4 py-2 bg-white/10 border border-white/20 text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-400 transition-all"
                  >
                    <option value="gemini-2.0-flash">Gemini 2.0 Flash (Priority #1 — High Quality)</option>
                    <option value="nvidia">NVIDIA NIM (Nemotron 120B / Lightning)</option>
                    <option value="openrouter">OpenRouter (Multi-Model Gateway)</option>
                    <option value="groq">Groq Llama 3.3 70B (Fast Cloud)</option>
                    <option value="cloudflare">Cloudflare Workers AI (Llama 3.3 70B)</option>
                    <option value="cerebras">Cerebras Llama 3.3 70B</option>
                    <option value="mistral">Mistral AI</option>
                    <option value="gemini-1.5-flash">Gemini 1.5 Flash</option>
                    <option value="gemini-1.5-pro">Gemini 1.5 Pro</option>
                    <option value="deepseek">DeepSeek</option>
                    <option value="sambanova">SambaNova</option>
                  </select>
                  <p className="text-xs text-zinc-500 mt-2 mb-4">
                    <strong>Auto-failover:</strong> Gemini → NVIDIA NIM → OpenRouter → Groq → Cloudflare. If one fails, the next is tried automatically.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-300 mb-1">
                    Edge TTS Voice (Natural Neural AI)
                  </label>
                  <select
                    value={ttsVoice}
                    onChange={(e) => {
                      setTtsVoice(e.target.value);
                      localStorage.setItem('ttsVoice', e.target.value);
                    }}
                    className="w-full px-4 py-2 bg-white/10 border border-white/20 text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-400 transition-all"
                  >
                    {CURATED_VOICES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-zinc-500 mt-2 mb-4">
                    <strong>Voice Selection:</strong> Ryan (Priority #1) delivers the most natural British tone. Liam and Andrew offer conversational US alternatives.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-300 mb-1">
                    Export Method & GPU Acceleration
                  </label>
                  <select
                    value={exportMethod}
                    onChange={(e) => {
                      const val = e.target.value as 'live' | 'cpu';
                      setExportMethod(val);
                      localStorage.setItem('exportMethod', val);
                    }}
                    className="w-full px-4 py-2 bg-white/10 border border-white/20 text-indigo-300 font-semibold rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-400 transition-all"
                  >
                    <option value="cpu">WebCodecs Fast Export (Recommended, hardware encoder)</option>
                    <option value="live">Live Recording (Real-time)</option>
                  </select>
                  <p className="text-xs text-zinc-500 mt-2 mb-4">
                    <strong>Hardware Encode:</strong> WebCodecs uses the hardware video encoder of the GPU your browser runs on ({getGpuName()}). Set your browser to the NVIDIA GPU in Windows Graphics settings for the fastest renders.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-300 mb-1">
                    Video Framerate (FPS)
                  </label>
                  <select
                    value={targetFps}
                    onChange={(e) => {
                      const val = Number(e.target.value) === 60 ? 60 : 30;
                      setTargetFps(val);
                      localStorage.setItem('targetFps', String(val));
                    }}
                    className="w-full px-4 py-2 bg-white/10 border border-white/20 text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-400 transition-all"
                  >
                    <option value={30}>30 FPS (Standard & Fast)</option>
                    <option value={60}>60 FPS (Ultra Smooth Motion — GPU Accelerated)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-300 mb-1">
                    Scraping Provider
                  </label>
                  <select
                    value={scraperProvider}
                    onChange={(e) => {
                      const val = e.target.value as 'scrapingbee' | 'scrapfly' | 'crawbase';
                      setScraperProvider(val);
                      localStorage.setItem('scraperProvider', val);
                      setCustomScrapeKey(localStorage.getItem(`customKey_${val}`) || '');
                    }}
                    className="w-full px-4 py-2 bg-white/10 border border-white/20 text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-400 transition-all"
                  >
                    <option value="scrapingbee">ScrapingBee (default)</option>
                    <option value="scrapfly">ScrapFly</option>
                    <option value="crawbase">Crawlbase</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-300 mb-1">
                    Video Format & Content Style
                  </label>
                  <div className="grid grid-cols-2 gap-4">
                    <select
                      value={videoFormat}
                      onChange={(e) => {
                        setVideoFormat(e.target.value as any);
                        localStorage.setItem('videoFormat', e.target.value);
                      }}
                      className="w-full px-4 py-2 bg-white/10 border border-white/20 text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-400 transition-all"
                    >
                      <option value="landscape">Landscape / YouTube (1920x1080)</option>
                      <option value="portrait">Portrait / Shorts / Reels (1080x1920)</option>
                    </select>
                    <select
                      value={contentType}
                      onChange={(e) => {
                        const val = e.target.value as any;
                        setContentType(val);
                        localStorage.setItem('contentType', val);
                        if (val === 'short') {
                          setVideoFormat('portrait');
                          localStorage.setItem('videoFormat', 'portrait');
                        }
                      }}
                      className="w-full px-4 py-2 bg-white/10 border border-white/20 text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-400 transition-all"
                    >
                      <option value="standard">Standard Review (4 min: 3:45–4:05)</option>
                      <option value="short">Viral Short (&lt; 60s)</option>
                      <option value="long">Extended In-Depth (6:15–7:00)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-300 mb-1">
                    Custom API Key for Selected Scraper (Optional)
                  </label>
                  <input
                    type="password"
                    value={customScrapeKey}
                    onChange={(e) => {
                      setCustomScrapeKey(e.target.value);
                      localStorage.setItem(`customKey_${scraperProvider}`, e.target.value);
                    }}
                    placeholder="Override server-side API key"
                    className="w-full px-4 py-2 bg-white/10 border border-white/20 text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-400 transition-all"
                  />
                  <p className="text-xs text-zinc-500 mt-2">
                    Direct Amazon fetch is used if no paid API key is supplied.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-300 mb-1">
                    Amazon Mobile App Deep Link Bridge (Optional)
                  </label>
                  <input
                    type="text"
                    value={customDeepLinkOrigin}
                    onChange={(e) => {
                      setCustomDeepLinkOrigin(e.target.value);
                      localStorage.setItem('customDeepLinkOrigin', e.target.value.trim());
                    }}
                    placeholder="e.g. https://deals.mychannel.com (Leave blank for standard Amazon App Links)"
                    className="w-full px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-sm"
                  />
                  <p className="text-xs text-zinc-500 mt-2">
                    <strong>Not used for QR codes, descriptions or pinned comments.</strong> Those always use the direct tagged Amazon link, which opens the <strong>Amazon Shopping App</strong> on iOS/Android by itself and keeps your commission. Auto-forwarding bridge pages count as Amazon "Redirecting Links", which earn no commission.
                  </p>
                </div>
              </div>
              <div className="p-6 bg-slate-800/60 border-t border-white/10 flex justify-end">
                <button
                  onClick={() => setShowSettings(false)}
                  className="px-5 py-2.5 bg-indigo-600 text-white font-medium rounded-xl hover:bg-indigo-700 transition-colors shadow-sm"
                >
                  Done
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {mode === 'pinterest' ? (
        <PinterestStudio />
      ) : mode === 'batch' ? (
        <BatchMode
        scrapingBeeKey={customScrapeKey}
        aiProvider={aiProvider}
        scraperProvider={scraperProvider}
        videoFormat={videoFormat}
        contentType={contentType}
        onOpenDiscovery={() => setShowDiscoveryModal(true)}
        discoveredBatchItems={discoveredBatchItems}
        onClearDiscoveredBatchItems={() => setDiscoveredBatchItems([])}
      />
      ) : (
        <>
          <div className={result ? 'flex w-full items-start' : 'contents'}>
            <main className={result ? 'flex-[3] min-w-0 px-4 py-12' : 'max-w-5xl mx-auto px-4 py-12'}>
              <div className="max-w-2xl mx-auto text-center mb-10">
                <h2 className="text-3xl font-semibold tracking-tight mb-3 text-white">Extract Product Images</h2>
                <p className="text-zinc-400">
                  Paste an Amazon product URL below. We'll use your chosen scraper to extract the main product images and filter out related products.
                </p>
              {/* Amazon Product Discovery — Single Mode */}
              <div className="max-w-2xl mx-auto mb-6 flex flex-col items-center gap-3">
                <button
                  onClick={() => setShowDiscoveryModal(true)}
                  className="flex items-center gap-3 px-8 py-4 bg-gradient-to-r from-violet-600 via-indigo-600 to-purple-600 hover:from-violet-500 hover:via-indigo-500 hover:to-purple-500 text-white rounded-2xl font-bold text-lg shadow-2xl shadow-indigo-900/50 transition-all hover:scale-105 active:scale-95 border border-white/20 w-full justify-center"
                >
                  <Sparkles size={22} />
                  🔍 Discover Trending Products
                  <span className="text-xs font-normal bg-white/20 px-2 py-0.5 rounded-full ml-2">AI-Powered</span>
                </button>
                <p className="text-zinc-400 text-sm text-center">Browse viral Amazon products with viral scores, filters &amp; commission estimates</p>
              </div>
              </div>
              <div className="bg-white/5 backdrop-blur-sm border border-white/10 rounded-2xl p-6 shadow-sm mb-12 max-w-2xl mx-auto">
                <h3 className="font-semibold mb-6 pb-4 border-b border-white/10 text-lg text-white">Product URL</h3>
                <form onSubmit={handleScrape} className="relative">
                  <div className="relative flex items-center">
                    <LinkIcon className="absolute left-4 text-zinc-400" size={20} />
                    <input
                      type="url"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      placeholder="https://www.amazon.com/dp/B08N5WRWNW"
                      className="w-full pl-12 pr-32 py-4 bg-white/10 border border-white/20 text-white placeholder:text-white/40 rounded-2xl shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-400 transition-all font-medium"
                      required
                    />
                    <button
                      type="submit"
                      disabled={loading}
                      className="absolute right-2 top-2 bottom-2 px-6 bg-zinc-900 hover:bg-zinc-800 text-white rounded-xl font-medium transition-colors disabled:opacity-50 flex items-center gap-2"
                    >
                      {loading ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />}
                      <span>Scrape</span>
                    </button>
                  </div>
                </form>
              </div>

              <div className="bg-white/5 backdrop-blur-sm border border-white/10 rounded-2xl p-6 shadow-sm mb-12 max-w-2xl mx-auto">
                <h3 className="font-semibold mb-6 pb-4 border-b border-white/10 text-lg text-white">Video Configuration</h3>
                <div className="flex flex-col gap-6">
                  <div className="flex flex-col gap-2 w-full">
                    <label className="text-sm font-semibold text-zinc-300">AI Provider (Script & SEO)</label>
                    <select
                      value={aiProvider}
                      onChange={(e) => {
                        const val = e.target.value as AIProvider;
                        setAiProvider(val);
                        localStorage.setItem('aiProvider', val);
                      }}
                      className="w-full px-4 py-3 bg-white/10 border border-white/20 text-white rounded-xl text-sm focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-400 outline-none transition-all"
                    >
                      <option value="gemini-2.0-flash">Gemini 2.0 Flash (Priority #1 — High Quality)</option>
                      <option value="nvidia">NVIDIA NIM (Nemotron 120B / Lightning)</option>
                      <option value="openrouter">OpenRouter (Multi-Model Gateway)</option>
                      <option value="groq">Groq Llama 3.3 70B (Fast Cloud)</option>
                      <option value="cloudflare">Cloudflare Workers AI (Llama 3.3 70B)</option>
                      <option value="cerebras">Cerebras Llama 3.3 70B</option>
                      <option value="mistral">Mistral AI</option>
                      <option value="gemini-1.5-flash">Gemini 1.5 Flash</option>
                      <option value="gemini-1.5-pro">Gemini 1.5 Pro</option>
                      <option value="deepseek">DeepSeek</option>
                      <option value="sambanova">SambaNova</option>
                    </select>
                    <p className="text-xs text-zinc-500">Auto-failover: Gemini → NVIDIA NIM → OpenRouter → Groq → Cloudflare.</p>
                  </div>

                  <div className="flex flex-col gap-2 w-full">
                    <label className="text-sm font-semibold text-zinc-300">Scraping Provider</label>
                    <select
                      value={scraperProvider}
                      onChange={(e) => {
                        const val = e.target.value as 'scrapingbee' | 'scrapfly' | 'crawbase';
                        setScraperProvider(val);
                        localStorage.setItem('scraperProvider', val);
                        setCustomScrapeKey(localStorage.getItem(`customKey_${val}`) || '');
                      }}
                      className="w-full px-4 py-3 bg-white/10 border border-white/20 text-white rounded-xl text-sm focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-400 outline-none transition-all"
                    >
                      <option value="scrapingbee">ScrapingBee (default)</option>
                      <option value="scrapfly">ScrapFly</option>
                      <option value="crawbase">Crawlbase</option>
                    </select>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-6">
                    <div className="flex flex-col gap-2 w-full">
                      <label className="text-sm font-semibold text-zinc-300">Intro Video (Optional)</label>
                      <input
                        type="file"
                        accept="video/mp4,video/webm"
                        onChange={(e) => setIntroVideo(e.target.files?.[0] || null)}
                        className="text-sm text-zinc-500 file:mr-4 file:py-2.5 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 w-full border border-zinc-200 rounded-2xl p-2 bg-zinc-50"
                      />
                    </div>
                    <div className="flex flex-col gap-2 w-full">
                      <label className="text-sm font-semibold text-zinc-300">Outro Video (Optional)</label>
                      <input
                        type="file"
                        accept="video/mp4,video/webm"
                        onChange={(e) => setOutroVideo(e.target.files?.[0] || null)}
                        className="text-sm text-zinc-500 file:mr-4 file:py-2.5 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 w-full border border-zinc-200 rounded-2xl p-2 bg-zinc-50"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 w-full">
                    <label className="text-sm font-semibold text-zinc-300">Background Music (Optional)</label>
                    <input
                      type="file"
                      accept="audio/mpeg,audio/wav,audio/ogg"
                      onChange={(e) => setBgMusic(e.target.files?.[0] || null)}
                      className="text-sm text-zinc-500 file:mr-4 file:py-2.5 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 w-full border border-zinc-200 rounded-2xl p-2 bg-zinc-50"
                    />
                  </div>

                  <div className="flex flex-col gap-2 w-full">
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-semibold text-zinc-300">Amazon Affiliate Link (Optional)</label>
                      {affiliateLink && (
                        <span className="text-[11px] font-bold px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded-full border border-emerald-300">
                          ⚡ App Deep Link Active
                        </span>
                      )}
                    </div>
                    <input
                      type="url"
                      value={affiliateLink}
                      onChange={(e) => setAffiliateLink(e.target.value)}
                      placeholder="https://amzn.to/... or https://www.amazon.com/dp/..."
                      className="w-full px-4 py-3 bg-white/10 border border-white/20 text-white rounded-xl text-sm focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-400 outline-none transition-all"
                    />
                    {affiliateLink && (
                      <div className="p-2.5 bg-indigo-50/70 border border-indigo-100 rounded-xl text-xs text-zinc-600 flex flex-col gap-1 mt-1">
                        <div className="flex items-center gap-1.5 font-semibold text-indigo-900">
                          <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                          <span>Smart Mobile & Desktop Routing</span>
                        </div>
                        <p className="text-[11px] text-zinc-500 leading-tight">
                          Mobile users scanning the QR code or clicking this link will launch the <strong>Amazon App</strong> directly for maximum buying conversions. Desktop PC users open directly in their browser.
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-2 w-full mt-4">
                    <label className="text-sm font-semibold text-zinc-300">Alibaba Affiliate Link (Optional)</label>
                    <input
                      type="url"
                      value={alibabaAffiliateLink}
                      onChange={(e) => setAlibabaAffiliateLink(e.target.value)}
                      placeholder="https://s.alibaba.com/..."
                      className="w-full px-4 py-3 bg-white/10 border border-white/20 text-white rounded-xl text-sm focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-400 outline-none transition-all"
                    />
                  </div>

                  <label className="flex items-center gap-3 cursor-pointer py-3 px-4 rounded-xl hover:bg-zinc-50 transition border border-zinc-200 bg-white mt-2 mb-2">
                    <div className="relative flex items-center">
                      <input
                        type="checkbox"
                        checked={useStockFootageOnly}
                        onChange={(e) => setUseStockFootageOnly(e.target.checked)}
                        className="peer sr-only"
                      />
                      <div className="w-11 h-6 bg-zinc-200 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-indigo-500/20 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600 shadow-inner"></div>
                    </div>
                    <div>
                      <span className="text-sm font-semibold text-zinc-900 block leading-tight">Use Stock Footage Only (No Product Images)</span>
                      <span className="text-xs text-zinc-500 block relative top-[2px]">Bypass scraped images and generate video sequence purely from AI-curated b-roll</span>
                    </div>
                  </label>

                  <div className="flex flex-col sm:flex-row gap-6">
                    <div className="flex flex-col gap-2 w-full">
                      <label className="text-sm font-semibold text-zinc-300">Channel Name (for Social Overlay)</label>
                      <div className="relative">
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-400 font-medium select-none">@</span>
                        <input
                          type="text"
                          value={channelName}
                          onChange={(e) => {
                            setChannelName(e.target.value);
                            localStorage.setItem('channelName', e.target.value);
                          }}
                          placeholder="MyTechChannel"
                          className="w-full pl-8 pr-4 py-3 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all font-medium"
                        />
                      </div>
                    </div>
                    <div className="flex flex-col gap-4 w-full pt-6">
                      <label className="flex items-center gap-3 cursor-pointer select-none group">
                        <div className="relative">
                          <input
                            type="checkbox"
                            className="sr-only peer"
                            checked={showSocialOverlay}
                            onChange={(e) => {
                              setShowSocialOverlay(e.target.checked);
                              localStorage.setItem('showSocialOverlay', e.target.checked.toString());
                            }}
                          />
                          <div className="w-11 h-6 bg-zinc-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-indigo-300 rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                        </div>
                        <span className="text-sm font-semibold text-zinc-700 group-hover:text-indigo-600 transition-colors">Show "Subscribe" Overlay</span>
                      </label>

                      <label className="flex items-center gap-3 cursor-pointer select-none group">
                        <div className="relative">
                          <input
                            type="checkbox"
                            className="sr-only peer"
                            checked={showQRCode}
                            onChange={(e) => {
                              setShowQRCode(e.target.checked);
                              localStorage.setItem('showQRCode', e.target.checked.toString());
                            }}
                          />
                          <div className="w-11 h-6 bg-zinc-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-indigo-300 rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                        </div>
                        <span className="text-sm font-semibold text-zinc-700 group-hover:text-indigo-600 transition-colors">Show Affiliate QR Code</span>
                      </label>

                      <label className="flex items-center gap-3 cursor-pointer select-none group">
                        <div className="relative">
                          <input
                            type="checkbox"
                            className="sr-only peer"
                            checked={showStockFootage}
                            onChange={(e) => {
                              setShowStockFootage(e.target.checked);
                              localStorage.setItem('showStockFootage', e.target.checked.toString());
                            }}
                          />
                          <div className="w-11 h-6 bg-zinc-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-indigo-300 rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                        </div>
                        <span className="text-sm font-semibold text-zinc-700 group-hover:text-indigo-600 transition-colors">Adaptive Stock Footage (B-Roll)</span>
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              {error && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="max-w-2xl mx-auto mb-12 p-4 bg-red-900/30 text-red-300 rounded-2xl border border-red-500/30 flex items-start gap-3"
                >
                  <AlertCircle className="shrink-0 mt-0.5" size={18} />
                  <div>
                    <h3 className="font-medium">Error</h3>
                    <p className="text-sm opacity-90 mt-1">{error}</p>
                  </div>
                </motion.div>
              )}

              {/* Phase 1.5: fail-closed gate banner — a needs_review script is
                  never voiced, rendered or exported until Re-check passes. */}
              {scriptGate && scriptGate.status === 'needs_review' && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="max-w-2xl mx-auto mb-12 p-5 bg-red-950/60 text-red-200 rounded-2xl border border-red-500/40 flex items-start gap-3"
                >
                  <AlertCircle className="shrink-0 mt-0.5" size={20} />
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-red-100">Script needs human review</h3>
                    <p className="text-sm opacity-90 mt-1">
                      {scriptGate.report.blockingIssues.length > 0
                        ? 'The generated script failed the fact-grounding gates, so audio and video generation are blocked. Nothing was shipped with unverified claims.'
                        : scriptGate.report.judge
                          ? `Every fact checked out, but the writing-quality judge scored it ${scriptGate.report.judge.average.toFixed(1)}/10 (lowest criterion ${scriptGate.report.judge.min}), below the bar needed to voice it. Generate again for a new draft.`
                          : 'The script could not be completed or scored, so audio and video generation are blocked. Generate again for a new draft.'}
                    </p>
                    {scriptGate.report.blockingIssues.length > 0 && (
                      <ul className="mt-2 space-y-1 text-xs opacity-90 max-h-40 overflow-y-auto">
                        {scriptGate.report.blockingIssues.slice(0, 10).map((issue, i) => (
                          <li key={i} className="truncate">
                            <span className="font-mono font-semibold text-red-300">[{issue.gate}]</span>{' '}
                            {issue.detail}
                            {issue.sentence ? ` — "${issue.sentence.slice(0, 80)}"` : ''}
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-3 flex items-center gap-3">
                      <button
                        onClick={recheckScript}
                        disabled={rechecking}
                        className="flex items-center gap-2 px-4 py-2 bg-red-800/80 hover:bg-red-700 text-white text-sm font-semibold rounded-full transition-colors disabled:opacity-70"
                      >
                        {rechecking ? (
                          <>
                            <Loader2 size={16} className="animate-spin" />
                            Re-checking gates...
                          </>
                        ) : (
                          'Re-check'
                        )}
                      </button>
                      <span className="text-xs opacity-70">
                        {scriptGate.report.softIssues.length} soft issue{scriptGate.report.softIssues.length === 1 ? '' : 's'} (not blocking)
                      </span>
                    </div>
                  </div>
                </motion.div>
              )}

              {result && (
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="space-y-12"
                >
                  {allImages.length > 0 && (
                    <div className="flex flex-col gap-8 mb-8">
                      <div className="flex flex-col sm:flex-row justify-center gap-4 mt-4">
                        <button
                          onClick={startSlideshow}
                          disabled={generatingAudio || exporting}
                          className="flex items-center justify-center gap-2 px-8 py-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-full font-semibold shadow-lg shadow-indigo-200 transition-all hover:scale-105 active:scale-95 disabled:opacity-70 disabled:hover:scale-100"
                        >
                          {generatingAudio && !exporting ? (
                            <>
                              <Loader2 size={20} className="animate-spin" />
                              Generating AI Voiceover...
                            </>
                          ) : !audioUrl && !exporting ? (
                            <>
                              <Play size={20} fill="currentColor" />
                              Generate Audio for Preview
                            </>
                          ) : (
                            <>
                              <Play size={20} fill="currentColor" />
                              Play Slideshow with AI Review
                            </>
                          )}
                        </button>
                        <button
                          onClick={exportVideo}
                          disabled={generatingAudio || exporting}
                          className="flex items-center justify-center gap-2 px-8 py-4 bg-zinc-900 hover:bg-zinc-800 text-white rounded-full font-semibold shadow-lg shadow-zinc-200 transition-all hover:scale-105 active:scale-95 disabled:opacity-70 disabled:hover:scale-100"
                        >
                          {exporting ? (
                            <>
                              <Loader2 size={20} className="animate-spin" />
                              {generatingAudio ? 'Generating Audio...' :
                                exportPhase === 'intro' ? 'Exporting Intro...' :
                                  exportPhase === 'slideshow' ? `Exporting Slideshow... ${exportProgress}%` :
                                    exportPhase === 'rendering' ? `Rendering Video... ${exportProgress}%` :
                                      exportPhase === 'outro' ? 'Exporting Outro...' :
                                        'Preparing Export...'}
                            </>
                          ) : (
                            <>
                              <Download size={20} />
                              Export 1080p Video
                            </>
                          )}
                        </button>
                        <button
                          onClick={exportShorts}
                          disabled={exportingShorts || generatingAudio || exporting}
                          className="flex items-center justify-center gap-2 px-8 py-4 bg-gradient-to-r from-violet-600 to-purple-600 hover:from-violet-500 hover:to-purple-500 text-white rounded-full font-semibold shadow-lg shadow-purple-900/40 transition-all hover:scale-105 active:scale-95 disabled:opacity-70 disabled:hover:scale-100"
                        >
                          {exportingShorts ? (
                            <>
                              <Loader2 size={20} className="animate-spin" />
                              {shortsPhase || 'Generating Short...'}
                            </>
                          ) : (
                            <>
                              <Zap size={20} />
                              Export Shorts (8-Stage AI)
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  <section>
                    <div className="flex items-center gap-2 mb-2">
                      <ImageIcon className="text-indigo-600" size={20} />
                      <h3 className="text-xl font-semibold tracking-tight text-white">Main Product Images</h3>
                      <span className="bg-indigo-100 text-indigo-700 text-xs font-medium px-2.5 py-0.5 rounded-full ml-2">
                        {allImages.length} / {allImagesFull.length} selected
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 mb-6">Click an image to exclude it from the slideshow &amp; export. Click again to re-include it.</p>

                    {allImagesFull.length > 0 ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                        {allImagesFull.map((img, idx) => {
                          const excluded = deselectedImages.has(idx);
                          return (
                            <div
                              key={idx}
                              onClick={() => toggleImageSelection(idx)}
                              className={`group relative aspect-square bg-white/5 rounded-2xl border-2 overflow-hidden shadow-sm transition-all cursor-pointer
                              ${excluded
                                  ? 'border-red-400 opacity-40 grayscale'
                                  : 'border-white/20 hover:border-indigo-400 hover:shadow-md'}`}
                              title={excluded ? 'Click to re-include in slideshow' : 'Click to exclude from slideshow'}
                            >
                              <img
                                src={img.src.startsWith('data:') ? img.src : `/api/proxy-image?url=${encodeURIComponent(img.src)}`}
                                alt={img.alt}
                                className="w-full h-full object-contain p-4"
                                referrerPolicy="no-referrer"
                              />
                              {/* Hover overlay */}
                              <div className={`absolute inset-0 flex items-end justify-center pb-3 transition-opacity
                              ${excluded ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                                <span className={`text-xs font-semibold px-3 py-1 rounded-full shadow
                                ${excluded ? 'bg-red-500 text-white' : 'bg-black/70 text-white'}`}>
                                  {excluded ? '✕ Excluded' : '✓ Click to exclude'}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="p-8 bg-white/5 rounded-2xl border border-white/10 text-center text-zinc-400">
                        No main images found.
                      </div>
                    )}
                  </section>
                </motion.div>
              )}
            </main>

            {result && (
              <aside className="w-1/4 shrink-0 sticky top-16 max-h-[calc(100vh-4rem)] overflow-y-auto border-l border-white/10 bg-slate-900/80 backdrop-blur-sm px-4 py-8 hidden md:block">
                <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-2">Product details</p>
                <h2 className="text-sm font-semibold text-white leading-snug mb-4 line-clamp-4" title={result.productTitle}>
                  {result.productTitle}
                </h2>
                {productFeatures.length > 0 ? (
                  <ul className="space-y-2.5 text-xs text-zinc-300 leading-relaxed">
                    {productFeatures.map((feature, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="text-indigo-500 shrink-0 select-none">•</span>
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Key points appear here after you generate audio or run a preview (AI extracts them from the product title).
                  </p>
                )}
                <div className="mt-8 pt-6 border-t border-white/10">
                  <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-3">SEO & Metadata</p>
                  <button
                    onClick={copyMetadataToClipboard}
                    disabled={isGeneratingMetadata}
                    className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-zinc-900 hover:bg-zinc-800 text-white rounded-xl text-sm font-medium transition-all hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50"
                  >
                    {isGeneratingMetadata ? <Loader2 size={16} className="animate-spin" /> : copiedMetadata ? <Package size={16} className="text-green-400" /> : <Package size={16} />}
                    {isGeneratingMetadata ? 'Generating...' : copiedMetadata ? 'Copied!' : 'Copy SEO Metadata'}
                  </button>
                  <p className="text-[10px] text-zinc-400 mt-2 text-center leading-tight">
                    Generates optimized YouTube title, description, and tags using AI.
                  </p>
                </div>
              </aside>
            )}
          </div>

          {/* Slideshow Modal */}
          <AnimatePresence>
            {showSlideshow && allImages.length > 0 && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-4 backdrop-blur-sm"
              >
                <button
                  onClick={stopSlideshow}
                  className="absolute top-6 right-6 text-white/50 hover:text-white transition-colors z-[100] bg-black/20 rounded-full p-2"
                >
                  <X size={32} />
                </button>

                <div className={`w-full relative bg-zinc-900 rounded-2xl overflow-hidden shadow-2xl flex items-center justify-center border border-white/10 ${videoFormat === 'portrait' ? 'max-w-sm aspect-[9/16]' : 'max-w-6xl aspect-video'}`}>
                  {previewPhase === 'intro' && introVideoUrl && (
                    <video
                      src={introVideoUrl}
                      className="w-full h-full object-contain"
                      playsInline
                      autoPlay
                      onEnded={() => {
                        if (cachedAudioUrlRef.current) {
                          startAudioAndSlides(cachedAudioUrlRef.current);
                        }
                      }}
                    />
                  )}

                  {previewPhase === 'outro' && outroVideoUrl && (
                    <video
                      src={outroVideoUrl}
                      className="w-full h-full object-contain"
                      muted={false}
                      ref={(el) => {
                        if (el && !hasPlayedOutro.current) {
                          hasPlayedOutro.current = true;
                          el.play().catch(e => {
                            console.error("outro autoplay blocked:", e);
                            el.muted = true;
                            el.play().catch(() => stopSlideshow());
                          });
                        }
                      }}
                      onEnded={() => {
                        stopSlideshow();
                      }}
                    />
                  )}

                  {previewPhase === 'slideshow' && (
                    <>
                      <AnimatePresence mode="wait">
                        {previewBgVideoUrl ? (
                          <motion.div
                            key="preview-video-bg"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="absolute inset-0 z-0"
                          >
                            <video
                              src={previewBgVideoUrl}
                              className="w-full h-full object-cover brightness-[0.4]"
                              autoPlay
                              loop
                              muted
                              playsInline
                            />
                          </motion.div>
                        ) : (
                          <motion.div
                            key={`bg-${slideIndex}`}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.4 }}
                            className="absolute inset-0 z-0 pointer-events-none overflow-hidden bg-[#18181b] transform-gpu"
                            style={{ willChange: 'opacity' }}
                          >
                            <img
                              src={allImages[slideIndex].src.startsWith('data:') ? allImages[slideIndex].src : `/api/proxy-image?url=${encodeURIComponent(allImages[slideIndex].src)}`}
                              className="w-full h-full object-cover blur-[25px] brightness-[0.3]"
                              referrerPolicy="no-referrer"
                            />
                          </motion.div>
                        )}
                      </AnimatePresence>

                      <AnimatePresence mode="wait">
                        {/* Foreground crisp image — 100% Rock-solid, stable, centered studio framing */}
                        <motion.img
                          key={`fg-${slideIndex}`}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.35, ease: "easeInOut" }}
                          src={allImages[slideIndex].src.startsWith('data:') ? allImages[slideIndex].src : `/api/proxy-image?url=${encodeURIComponent(allImages[slideIndex].src)}`}
                          alt={allImages[slideIndex].alt}
                          className="w-[86%] h-[86%] object-contain absolute drop-shadow-[0_20px_35px_rgba(0,0,0,0.5)] transform-gpu"
                          style={{ willChange: 'opacity' }}
                          referrerPolicy="no-referrer"
                        />
                      </AnimatePresence>

                      <div className={`absolute ${videoFormat === 'portrait' ? 'right-0 md:right-1' : 'right-0'} top-0 bottom-0 z-50 pointer-events-none w-1/4 min-w-0 flex flex-col justify-center gap-2 md:gap-4 px-2 md:px-4`}>
                        {productFeatures.slice(0, 4).map((feature, idx) => (
                          <motion.div
                            key={`feature-${idx}`}
                            initial={{ opacity: 0, x: 20, scale: 0.98 }}
                            animate={{ opacity: 1, x: 0, scale: 1 }}
                            transition={{
                              delay: 0.08 * idx + 0.05,
                              duration: 0.45,
                              ease: [0.22, 1, 0.36, 1]
                            }}
                            className="bg-black/45 backdrop-blur-md border border-white/15 rounded-xl md:rounded-2xl px-3 py-2.5 md:px-4 md:py-3 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.5)] overflow-hidden group"
                          >
                            <div className="absolute inset-0 bg-gradient-to-r from-indigo-500/5 to-purple-500/5 opacity-0 group-hover:opacity-100 transition-opacity" />
                            <span className="relative text-white font-extrabold text-[12px] sm:text-sm md:text-base lg:text-[1.1rem] leading-[1.25] tracking-tight drop-shadow-[0_2px_8px_rgba(0,0,0,0.4)] block">
                              {feature}
                            </span>
                          </motion.div>
                        ))}
                      </div>

                      <motion.div
                        key="cta-main"
                        initial={{ opacity: 0, y: 15 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.6, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
                        className={`absolute ${videoFormat === 'portrait' ? 'left-[25%]' : 'left-[18%]'} top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 pointer-events-none text-center transform-gpu`}
                      >
                        <div className="flex flex-col items-center gap-3 md:gap-4">
                          <motion.span
                            className="block font-black leading-[1.1] text-2xl sm:text-3xl md:text-4xl lg:text-5xl tracking-tight text-white"
                            initial={{ opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.15, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                          >
                            <motion.span
                              className="inline-block bg-gradient-to-br from-yellow-200 via-yellow-400 to-orange-400 bg-clip-text text-transparent drop-shadow-[0_8px_24px_rgba(234,179,8,0.5)]"
                              animate={{
                                opacity: [0.92, 1, 0.92],
                                scale: [1, 1.02, 1],
                              }}
                              transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
                            >
                              Get the link
                            </motion.span>
                          </motion.span>

                          <motion.span
                            className="block text-[#f8fafc] text-sm sm:text-base md:text-lg lg:text-xl font-bold max-w-[95%] leading-snug"
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.25, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                            style={{ textShadow: '0 4px 16px rgba(0,0,0,0.4)' }}
                          >
                            {"It's in the description below"}
                          </motion.span>

                          <motion.div
                            animate={{ y: [0, 6, 0] }}
                            transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
                            className="mt-1 text-yellow-400/90"
                            aria-hidden
                          >
                            <ChevronDown className="w-9 h-9 sm:w-10 sm:h-10 md:w-11 md:h-11 drop-shadow-[0_4px_10px_rgba(0,0,0,0.3)]" strokeWidth={3} />
                          </motion.div>

                          <motion.div
                            initial={{ scaleX: 0, opacity: 0 }}
                            animate={{ scaleX: 1, opacity: 1 }}
                            transition={{ delay: 0.4, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                            className="h-[4px] w-[min(90%,16rem)] origin-center rounded-full bg-gradient-to-r from-transparent via-indigo-400/80 to-transparent shadow-[0_0_12px_rgba(129,140,248,0.4)]"
                          />
                        </div>
                      </motion.div>

                      {/* Progress bar for the 4 seconds */}
                      <div className="absolute bottom-0 left-0 h-1.5 bg-white/10 w-full overflow-hidden">
                        <motion.div
                          key={slideIndex}
                          initial={{ width: 0 }}
                          animate={{ width: "100%" }}
                          transition={{ duration: 4, ease: "linear" }}
                          className="h-full bg-yellow-400 shadow-[0_0_8px_rgba(250,204,21,0.6)]"
                        />
                      </div>

                      {/* Audio Timer & Counter */}
                      <div className="absolute top-6 left-6 flex items-center gap-4">
                        <div className="text-white/80 text-sm font-mono bg-black/60 backdrop-blur-md px-4 py-2 rounded-full border border-white/10 flex items-center gap-2">
                          <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                          {formatTime(audioProgress)} / {formatTime(audioDuration)}
                        </div>
                        <div className="text-white/80 text-sm font-medium bg-black/60 backdrop-blur-md px-4 py-2 rounded-full border border-white/10">
                          {slideIndex + 1} / {allImages.length}
                        </div>
                      </div>

                      {/* QR Code Overlay (matching export logic) */}
                      {showQRCode && qrCodeDataUrl && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.8 }}
                          animate={{ opacity: 1, scale: 1 }}
                          className={`absolute ${videoFormat === 'portrait' ? 'bottom-20 left-6' : 'bottom-16 left-8'} z-50 flex flex-col items-center gap-2`}
                        >
                          <div className="bg-white p-2 rounded-xl shadow-2xl border border-white/20">
                            <img src={qrCodeDataUrl} className="w-16 h-16 md:w-20 md:h-20" alt="Affiliate QR" />
                          </div>
                          <span className="text-white font-bold text-[10px] md:text-xs tracking-wider uppercase drop-shadow-md">Scan for Link</span>
                        </motion.div>
                      )}

                      {/* Subscribe Overlay (matching videoUtils.ts logic) */}
                      {showSocialOverlay && (
                        <AnimatePresence>
                          {(audioProgress >= audioDuration * 0.45 && audioProgress <= audioDuration * 0.75) && (
                            <motion.div
                              initial={{ opacity: 0, y: 20, scale: 0.95 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={{ opacity: 0, y: 10, scale: 0.98 }}
                              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                              className="absolute bottom-12 left-1/2 -translate-x-1/2 z-50 pointer-events-none"
                            >
                              <div className="flex items-center gap-3 bg-white px-6 py-4 rounded-full shadow-2xl border border-zinc-200 min-w-[320px] md:min-w-[420px]">
                                <div className="flex-1 min-w-0">
                                  <span className="text-zinc-900 font-bold text-lg md:text-xl truncate block">
                                    {channelName ? `@${channelName}` : 'Join the Channel'}
                                  </span>
                                </div>
                                <div className="bg-red-600 text-white px-5 py-2.5 rounded-full font-bold text-sm md:text-base tracking-wide shadow-lg shadow-red-200 shrink-0">
                                  SUBSCRIBE
                                </div>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      )}

                      {/* Unified Cinematic Grain/Texture Overlay */}
                      <div className="absolute inset-0 pointer-events-none z-[60] opacity-[0.035] mix-blend-overlay animate-grain"
                        style={{
                          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`
                        }}
                      />
                    </>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}
      {/* Amazon Product Discovery Modal — rendered outside the batch/single ternary so it works in BOTH modes */}
      <AmazonProductDiscoveryModal
        isOpen={showDiscoveryModal}
        onClose={() => setShowDiscoveryModal(false)}
        onSelectForSingle={handleSelectDiscoveredForSingle}
        onAddToBatch={handleAddDiscoveredToBatch}
        onAddMultipleToBatch={handleAddMultipleDiscoveredToBatch}
        availableGroups={batchGroupSummaries}
      />
    </div>
  );






}
