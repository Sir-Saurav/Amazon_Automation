import React, { useState, useRef } from 'react';
import { Play, Plus, Trash2, Loader2, CheckCircle2, AlertCircle, FolderOutput, ChevronDown, ChevronRight, Copy, ListPlus, RefreshCw } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { renderVideoBlob, renderVideoWebCodecs, downloadFile, getAudioContext, resetAudioContext, clearOldOpfsFiles, setGlobalConcurrency } from './utils/videoUtils';
import { generateText, generateMetadata, generateScriptByAngle, AIProvider, extractFeatures, cleanScript, generateChapters } from './utils/aiUtils';
import { generateContentDNA, describeDNA } from './utils/contentDNA';
import { saveHandle, getHandle } from './utils/idbUtils';
import { cleanAmazonImageUrl } from './utils/imageUtils';
// Thumbnail generation removed — user creates thumbnails with external AI tools

interface BatchItem {
  id: string;
  amazonUrl: string;
  affiliateLink: string;
  alibabaAffiliateLink?: string;
  status: 'idle' | 'scraping' | 'generating_audio' | 'generating_metadata' | 'rendering' | 'saving' | 'completed' | 'error';
  error?: string;
  progress?: number;
  phase?: string;
  retryAttempt?: number; // how many auto-retries were used
}

interface BatchGroup {
  id: string;
  name: string;
  introVideo: File | null;
  outroVideo: File | null;
  bgMusic: File | null;
  channelName: string;
  showSocialOverlay: boolean;
  showQRCode: boolean;
  showStockFootage: boolean;
  useStockFootageOnly?: boolean;
  hasCustomFolder?: boolean;
  customFolderName?: string;
  items: BatchItem[];
  exportMethod: 'live' | 'cpu';
  isExpanded: boolean;
}

interface BatchModeProps {
  scrapingBeeKey: string;
  aiProvider: AIProvider;
  scraperProvider: 'scrapingbee' | 'scrapfly' | 'crawbase';
  videoFormat: 'landscape' | 'portrait';
  contentType: 'standard' | 'short' | 'long';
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
      case 'idle': return <span className="text-zinc-400 text-sm">Waiting</span>;
      case 'scraping': return <span className="text-indigo-600 text-sm flex items-center gap-1"><Loader2 size={14} className="animate-spin" /> Scraping...</span>;
      case 'generating_audio': return <span className="text-indigo-600 text-sm flex items-center gap-1"><Loader2 size={14} className="animate-spin" /> Audio...</span>;
      case 'generating_metadata': return <span className="text-indigo-600 text-sm flex items-center gap-1"><Loader2 size={14} className="animate-spin" /> SEO...</span>;
      case 'rendering': return <span className="text-indigo-600 text-sm flex items-center gap-1"><Loader2 size={14} className="animate-spin" /> Rendering {item.progress}%</span>;
      case 'saving': return <span className="text-indigo-600 text-sm flex items-center gap-1"><Loader2 size={14} className="animate-spin" /> Saving...</span>;
      case 'completed': return <span className="text-emerald-600 text-sm flex items-center gap-1"><CheckCircle2 size={14} /> Done</span>;
      case 'error': return (
        <span
          className="text-red-600 text-sm flex items-center gap-1 cursor-help"
          title={item.error}
        >
          <AlertCircle size={14} />
          <span>Error{item.retryAttempt ? ` (×${item.retryAttempt + 1})` : ''}</span>
        </span>
      );
    }
  };

  return (
    <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
      <div className="flex items-center justify-center w-5 h-5 rounded-full bg-indigo-50 text-indigo-600 text-[10px] font-bold shrink-0 mt-2 sm:mt-0">
        {index + 1}
      </div>
      <div className="flex-1 w-full space-y-2 sm:space-y-0 sm:flex sm:gap-2">
        <input
          type="url"
          placeholder="Amazon URL"
          value={item.amazonUrl}
          onChange={(e) => updateItem(groupId, item.id, { amazonUrl: e.target.value })}
          className="w-full sm:w-1/3 px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-md text-sm outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-60"
        />
        <input
          type="url"
          placeholder="Affiliate Link"
          value={item.affiliateLink}
          onChange={(e) => updateItem(groupId, item.id, { affiliateLink: e.target.value })}
          className="w-full sm:w-1/3 px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-md text-sm outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-60"
        />
        <input
          type="url"
          placeholder="Alibaba Link"
          value={item.alibabaAffiliateLink || ''}
          onChange={(e) => updateItem(groupId, item.id, { alibabaAffiliateLink: e.target.value })}
          className="w-full sm:w-1/3 px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-md text-sm outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-60"
        />
      </div>
      <div className="w-full sm:w-32 flex justify-between sm:justify-end items-center shrink-0">
        <div className="sm:hidden">{getStatusDisplay()}</div>
        <div className="flex items-center gap-1">
          {item.status === 'error' && (
            <button
              onClick={() => retrySingleItem(groupId, item.id)}
              className="p-1.5 text-zinc-400 hover:text-indigo-600 transition-colors"
              title="Retry this item manually"
            >
              <RefreshCw size={16} />
            </button>
          )}
          <button
            onClick={() => removeItem(groupId, item.id)}
            disabled={isProcessing && !['idle', 'error', 'completed'].includes(item.status)}
            className="p-1.5 text-zinc-400 hover:text-red-500 disabled:opacity-30 transition-colors"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
      <div className="hidden sm:flex w-24 shrink-0 justify-end">
        {getStatusDisplay()}
      </div>
    </div>
  );
});

export default function BatchMode({ scrapingBeeKey, aiProvider, scraperProvider, videoFormat, contentType }: BatchModeProps) {
  const [groups, setGroups] = useState<BatchGroup[]>([{
    id: Math.random().toString(36).substring(7),
    name: 'Group 1',
    introVideo: null,
    outroVideo: null,
    bgMusic: null,
    channelName: '',
    showSocialOverlay: true,
    showQRCode: true,
    showStockFootage: true,
    useStockFootageOnly: false,
    items: [{ id: Math.random().toString(36).substring(7), amazonUrl: '', affiliateLink: '', alibabaAffiliateLink: '', status: 'idle' }],
    exportMethod: 'cpu', // Default to CPU for better reliability in batch
    isExpanded: true
  }]);

  const [isProcessing, setIsProcessing] = useState(false);
  const [concurrency, setConcurrency] = useState(() => {
    const saved = localStorage.getItem('batch_concurrency');
    if (saved) return parseInt(saved, 10);
    // Dynamic default: 4 or hardware concurrency (clamped to 2-8 for safety by default)
    const hc = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    return Math.min(8, Math.max(2, hc));
  });

  const handleConcurrencyChange = (val: number) => {
    const n = Math.max(1, Math.min(32, val));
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
  const nextGroupNumber = useRef(2); 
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
  const ITEM_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes

  const processItem = async (group: BatchGroup, item: BatchItem, fileIndex: number, groupDirHandle: any, multiGroupMode: boolean) => {
    return Promise.race([
      _processItemInner(group, item, fileIndex, groupDirHandle, multiGroupMode),
      new Promise<void>((_, reject) =>
        setTimeout(() => reject(new Error('Item timed out after 10 minutes — a network call or render step hung. The item has been marked as failed.')), ITEM_TIMEOUT_MS)
      )
    ]);
  };

  const _processItemInner = async (group: BatchGroup, item: BatchItem, fileIndex: number, groupDirHandle: any, multiGroupMode: boolean) => {
    let audioUrl = '';
    const safeGroupName = group.name.replace(/[^a-zA-Z0-9_\-\s]/gi, '_').trim();
    const customPrefix = multiGroupMode ? `${safeGroupName}_` : '';
    
    try {
      // 1. Scrape — auto-retry up to 2 times with 3 s back-off for transient failures
      updateItem(group.id, item.id, { status: 'scraping', error: undefined, retryAttempt: 0 });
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
      const loadImg = (cleanedSrc: string) => new Promise<{src: string, resolution: number}>((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ src: cleanedSrc, resolution: img.naturalWidth * img.naturalHeight });
        img.onerror = () => resolve({ src: cleanedSrc, resolution: 0 });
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

      // 2. & 3. Generate Script, Audio, and Metadata Concurrently
      updateItem(group.id, item.id, { status: 'generating_metadata' }); // Show SEO/Audio combining state
      
      // Generate Content DNA for this product — ensures each video is unique
      const dna = generateContentDNA(productTitle);
      console.log(`[ContentDNA] ${productTitle}: ${describeDNA(dna)}`);
      
      const audioPromise = (async () => {
        updateItem(group.id, item.id, { status: 'generating_audio' });
        
        let attempts = 0;
        const MAX_ATTEMPTS = 3;
        
        while (attempts < MAX_ATTEMPTS) {
          attempts++;
          
          let script = await generateScriptByAngle(aiProvider, productTitle, contentType, dna.scriptAngle, attempts);
          script = cleanScript(script);
          
          let ttsRes: Response | null = null;
          for (let ttsAttempt = 0; ttsAttempt < 1; ttsAttempt++) {
            // AbortController: bail after 130 s if the server hasn't responded.
            // Server route timeout is 120 s, so this client guard is a safety net.
            const ttsAbort = new AbortController();
            const ttsAbortTimer = setTimeout(() => ttsAbort.abort(), 130_000);
            try {
              ttsRes = await fetch('/api/tts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  text: script,
                  voice: dna.voice.voice  // Use DNA-selected voice persona
                }),
                signal: ttsAbort.signal,
              });
            } catch (fetchErr: any) {
              if (fetchErr.name === 'AbortError') {
                throw new Error('TTS request timed out after 130 seconds. Please check your connection and try again.');
              }
              throw fetchErr;
            } finally {
              clearTimeout(ttsAbortTimer);
            }
            if (ttsRes.ok) break;
          }

          if (!ttsRes || !ttsRes.ok) throw new Error("Failed to fetch audio from Edge TTS globally");
          const blob = await ttsRes.blob();
          
          if (contentType === 'long') {
            // Duration estimate based on the actual ffmpeg output bitrate (192 kbps stereo).
            // 192 kbps = 24,000 bytes/sec. Using 6000 (48 kbps) was 4× too low and caused
            // the loop to always think the script was too short, triggering 2 extra TTS calls.
            const BYTES_PER_SEC = 24_000;
            const estimatedDuration = blob.size / BYTES_PER_SEC;
            console.log(`Batch item "long" script duration: ${Math.floor(estimatedDuration / 60)}m ${Math.floor(estimatedDuration % 60)}s (Size: ${blob.size} bytes)`);
            
            if (estimatedDuration < 360 && attempts < MAX_ATTEMPTS) {
              console.warn(`Batch script too short (${Math.round(estimatedDuration)}s), regenerating (Attempt ${attempts + 1})...`);
              continue;
            }
          }

          return { url: URL.createObjectURL(blob), script };
        }
        throw new Error("Failed to generate a script of sufficient length after multiple attempts.");
      })();

      const [audioResult, metaDataObj, productFeatures] = await Promise.all([
        audioPromise, 
        generateMetadata(aiProvider, productTitle, item.affiliateLink, group.channelName, item.alibabaAffiliateLink, dna.titleFormula),
        extractFeatures(aiProvider, productTitle)
      ]);

      // Thumbnail generation removed — user creates thumbnails externally

      
      let bgVideoUrls: string[] | undefined = undefined;
      if (group.showStockFootage || group.useStockFootageOnly) {
        try {
          const { generateMultipleStockVideoKeywords, generateStockVideoKeywords } = await import('./utils/aiUtils');
          
          // ── fetchStockVideo: 20s AbortController on every Pexels call ──────────
          // Without this, a slow/unresponsive Pexels API blocks the entire pipeline.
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
      
      audioUrl = audioResult.url;

      // Measure real audio duration for accurate chapters.
      // 20s timeout guard: onloadedmetadata can silently never fire on Windows
      // with certain MP3 headers, causing an infinite hang without this guard.
      const batchAudioDuration: number = await new Promise<number>((resolve) => {
        const a = new Audio(audioUrl);
        const fallbackTimer = setTimeout(() => {
          console.warn('batchAudioDuration: onloadedmetadata timed out after 20s — using 0 fallback');
          resolve(0);
        }, 20_000);
        a.onloadedmetadata = () => { clearTimeout(fallbackTimer); resolve(a.duration || 0); };
        a.onerror = () => { clearTimeout(fallbackTimer); resolve(0); };
      });

      // Get intro/outro durations from group files
      const getBatchFileDuration = (file: File | null): Promise<number> =>
        !file ? Promise.resolve(0) : new Promise((resolve) => {
          const v = document.createElement('video');
          v.onloadedmetadata = () => { resolve(v.duration || 0); URL.revokeObjectURL(v.src); };
          v.onerror = () => { resolve(0); URL.revokeObjectURL(v.src); };
          v.src = URL.createObjectURL(file);
        });

      const [batchIntroDur, batchOutroDur] = await Promise.all([
        getBatchFileDuration(group.introVideo),
        getBatchFileDuration(group.outroVideo),
      ]);

      const batchChapters = generateChapters({
        introDuration: batchIntroDur,
        outroDuration: batchOutroDur,
        audioDuration: batchAudioDuration,
        contentType,
      });

      // Inject chapters AFTER the affiliate link lines so the buying link always
      // appears first in the description (easier for viewers to click).
      const fullTextExport = metaDataObj.fullText.replace(
        /^(DESCRIPTION:\n(?:Click here[^\n]*\n)*\n*)/m,
        `$1${batchChapters}\n\n`
      );

      // 4. Render Video
      updateItem(group.id, item.id, { status: 'rendering', progress: 0, phase: 'preparing' });
      
      let directStream: any = undefined;
      let videoWritable: any = undefined;
      let ext = 'mp4';
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('video/webm')) {
        ext = 'webm'; // Fallback logic, renderVideoBlob will choose appropriate one.
      }
      
      let txtFileHandle: any;
      const safeTitle = (scrapeData.productTitle || 'item').replace(/[^a-z0-9]/gi, '_').substring(0, 50);
      if (groupDirHandle) {
        const videoFileHandle = await groupDirHandle.getFileHandle(`${customPrefix}${safeTitle}.${ext}`, { create: true });
        videoWritable = await videoFileHandle.createWritable();
        directStream = videoWritable;
        txtFileHandle = await groupDirHandle.getFileHandle(`${customPrefix}${safeTitle}.txt`, { create: true });
      }

      const renderFn = group.exportMethod === 'cpu' ? renderVideoWebCodecs : renderVideoBlob;
      const videoBlob = await renderFn(
        group.useStockFootageOnly ? [] : allImages, 
        audioUrl, 
        group.introVideo, 
        group.outroVideo, 
        group.bgMusic, 
        (progress, phase) => {
          updateItem(group.id, item.id, { progress, phase });
        }, 
        videoFormat, 
        directStream, 
        productFeatures, 
        group.showSocialOverlay, 
        group.channelName, 
        group.showQRCode, 
        item.affiliateLink,
        bgVideoUrls,
        dna.themeIndex,
        dna.ctaVariant,
        dna.overlayLayout
      );

      // 5. Save
      updateItem(group.id, item.id, { status: 'saving' });
      if (groupDirHandle) {
        if (videoWritable) {
           if (videoBlob) {
             await videoWritable.write(videoBlob);
           }
           await videoWritable.close(); // Ensure the stream is flushed to disk
        }
        const txtWritable = await txtFileHandle.createWritable();
        await txtWritable.write(fullTextExport);
        await txtWritable.close();


      } else if (videoBlob) {
        // Fallback if no directory handler
        const prefix = multiGroupMode ? `${group.name}_` : '';
        const blobExt = videoBlob.type.includes('mp4') ? 'mp4' : 'webm';
        downloadFile(videoBlob, `${prefix}${safeTitle}.${blobExt}`);
        downloadFile(fullTextExport, `${prefix}${safeTitle}.txt`);

      }

      updateItem(group.id, item.id, { status: 'completed' });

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

    if (groupDirHandle && groupDirHandle.requestPermission) {
        try {
            await groupDirHandle.requestPermission({ mode: 'readwrite' });
        } catch (e) {
            console.warn("Permission to directory might be required", e);
        }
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
      channelName: localStorage.getItem('channelName') || '',
      showSocialOverlay: localStorage.getItem('showSocialOverlay') !== 'false',
      showQRCode: localStorage.getItem('showQRCode') !== 'false',
      showStockFootage: localStorage.getItem('showStockFootage') !== 'false',
      useStockFootageOnly: localStorage.getItem('useStockFootageOnly') === 'true',
      exportMethod: (localStorage.getItem('exportMethod') as 'live' | 'cpu') || 'cpu',
      items: [createNewItem()],
      isExpanded: true
    }]);
  };

  const removeGroup = (groupId: string) => {
    if (groups.length <= 1) return;
    setGroups(prev => prev.filter(g => g.id !== groupId));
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
      channelName: source.channelName,
      showSocialOverlay: source.showSocialOverlay,
      showQRCode: source.showQRCode,
      showStockFootage: source.showStockFootage,
      useStockFootageOnly: source.useStockFootageOnly,
      exportMethod: source.exportMethod,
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
    setGroups(prev => prev.map(g => {
      if (g.id === groupId) {
        return { ...g, items: g.items.map(i => i.id === itemId ? { ...i, ...updates } : i) };
      }
      return g;
    }));
  };

  const toggleGroupExpanded = (groupId: string) => {
    setGroups(prev => prev.map(g => g.id === groupId ? { ...g, isExpanded: !g.isExpanded } : g));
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

    // Clear dead OPFS files safely so we don't leak disk space across sessions
    await clearOldOpfsFiles();

    // Set global concurrency for the rendering semaphore
    setGlobalConcurrency(concurrency);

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

    if (baseDirHandleRef.current && 'requestPermission' in baseDirHandleRef.current) {
      try {
        const permission = await baseDirHandleRef.current.requestPermission({ mode: 'readwrite' });
        if (permission !== 'granted') {
          baseDirHandleRef.current = null; // permission denied, fallback to re-select
        }
      } catch (err) {
        baseDirHandleRef.current = null;
      }
    }

    const claimedIds = new Set<string>();
    // ── ROOT-CAUSE FIX: use a flag instead of relying on `return` to skip finally.
    // In JS/TS, `return` inside a `try` block ALWAYS runs the `finally` block.
    // Previously the code assumed `return` would skip `setIsProcessing(false)`,
    // which is wrong — causing a brief flash to isProcessing=false before re-starting.
    // With this flag, the finally block only clears state if we are truly done.
    let autoRestartScheduled = false;

    try {
      // Define a worker function that pulls from the shared queue.
      // Workers keep looping until no idle items are found after a short poll period.
      // POLL_INTERVAL_MS is intentionally short (1.5s) so newly freed slots are picked
      // up quickly without burning CPU.
      const runWorker = async () => {
        const MAX_IDLE_POLLS = 8;     // up to 8 × 1500ms = 12s patience after last idle item
        const POLL_INTERVAL_MS = 1500;
        let idlePolls = 0;

        while (workerRunningRef.current) {
          let nextWork: { group: BatchGroup, item: BatchItem, index: number } | null = null;

          // Scan ALL groups for the next unclaimed idle item.
          // claimedIds is a synchronous Set so there is no race even when multiple
          // workers execute this block at the same JS tick.
          for (const group of groupsRef.current) {
            const validItems = group.items.filter(i => i.amazonUrl.trim() !== '');
            for (let i = 0; i < validItems.length; i++) {
              const item = validItems[i];
              if (item.status === 'idle' && !claimedIds.has(item.id)) {
                claimedIds.add(item.id);
                updateItem(group.id, item.id, { status: 'scraping' });
                nextWork = { group, item, index: i + 1 };
                break;
              }
            }
            if (nextWork) break;
          }

          if (!nextWork) {
            // Nothing idle right now. Check whether sibling workers are still active
            // (they may complete and reveal newly queued items via the UI, so we keep
            //  polling rather than exiting immediately).
            const anyActive = groupsRef.current.some(g =>
              g.items.some(i => ['scraping', 'generating_audio', 'generating_metadata', 'rendering', 'saving'].includes(i.status))
            );
            if (anyActive && idlePolls < MAX_IDLE_POLLS) {
              idlePolls++;
              await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));
              continue;
            }
            // Truly nothing left — exit this worker.
            break;
          }

          idlePolls = 0; // reset patience counter since we found real work
          const { group, item, index } = nextWork;

          let groupDirHandle = groupDirHandlesRef.current[group.id];
          if (!groupDirHandle && baseDirHandleRef.current) {
            try {
              const safeName = group.name.replace(/[^a-zA-Z0-9_\-\s]/gi, '_').trim() || 'Export';
              groupDirHandle = await baseDirHandleRef.current.getDirectoryHandle(safeName, { create: true });
              groupDirHandlesRef.current[group.id] = groupDirHandle;
            } catch(e) {
              groupDirHandle = baseDirHandleRef.current;
            }
          }

          const multiGroupMode = groupsRef.current.filter(g => g.items.some(i => i.amazonUrl.trim() !== '')).length > 1;

          // processItem handles its own status updates; errors are caught inside it.
          await processItem(group, item, index, groupDirHandle, multiGroupMode);

          // Brief cooldown between items — lets the GC breathe and React flush state.
          await resetAudioContext();
          await new Promise(r => setTimeout(r, 1500));
        }
      };

      // Spawn N concurrent workers
      const workers = Array.from({ length: concurrency }, () => runWorker());
      await Promise.all(workers);

      // ── AUTO-RESTART (root-cause fixed) ─────────────────────────────────────
      // Workers can exit if all in-flight items finished simultaneously and no
      // new idle items were detected within the poll window. If there are still
      // idle items (e.g. user added rows mid-batch), restart automatically.
      const hasRemainingIdle = groupsRef.current.some(g =>
        g.items.some(i => i.amazonUrl.trim() !== '' && i.status === 'idle')
      );
      if (hasRemainingIdle) {
        console.log('[Batch] Workers finished but idle items remain — auto-restarting pipeline...');
        autoRestartScheduled = true;   // ← tells finally to NOT clear isProcessing
        workerRunningRef.current = false;
        // Small delay lets React flush any pending state updates before re-entry.
        setTimeout(() => startBatch(), 300);
      }

    } finally {
      // Only tear down the "processing" UI state if we are NOT about to restart.
      // (Previously `return` was used here, which is incorrect — `return` in a
      //  `try` block does NOT skip `finally` in JavaScript/TypeScript.)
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
    acc + g.items.filter(i => i.amazonUrl.trim() !== '').reduce((sum, i) => sum + (i.status === 'completed' ? 100 : (i.progress ?? 0)), 0)
  , 0);
  const globalProgress = validItemsCount === 0 ? 0 : Math.round(totalItemProgress / validItemsCount);

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="max-w-3xl mx-auto text-center mb-8">
        <h2 className="text-3xl font-semibold tracking-tight mb-3">Amazon Video Creator Batch Generator</h2>
        <p className="text-zinc-500">
          Create groups with their own intro, outro, and background music. URLs inside each group will be saved in separate folders. (Limit: 100 per group).
        </p>
      </div>

      <div className="flex justify-end items-center gap-3 mb-6 max-w-5xl mx-auto">
        <div className="flex items-center gap-3 px-4 py-2 bg-zinc-50 border border-zinc-200 rounded-xl" title="Number of videos to process simultaneously. Default is based on CPU cores.">
          <div className="flex flex-col">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] font-black text-zinc-400 uppercase leading-none">Parallelism</span>
              <button 
                onClick={() => handleConcurrencyChange(navigator.hardwareConcurrency || 8)}
                className="text-[9px] font-bold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-100 hover:bg-indigo-100 transition-colors"
                title="Set to max CPU cores"
              >
                TURBO
              </button>
            </div>
            <div className="flex items-center gap-3">
              <input 
                type="range" 
                min="1" max="32" 
                value={concurrency} 
                onChange={(e) => handleConcurrencyChange(parseInt(e.target.value))}
                className="w-24 h-1.5 bg-zinc-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
              />
              <span className="text-sm font-black text-indigo-600 min-w-[12px]">{concurrency}</span>
            </div>
          </div>
        </div>
        <button
          onClick={() => {
            if (confirm('Are you sure you want to clear all groups and items?')) {
              setGroups([{ id: Math.random().toString(36).substring(7), items: [{ id: Math.random().toString(36).substring(7), amazonUrl: '', affiliateLink: '', alibabaAffiliateLink: '', status: 'idle' }], isExpanded: true, name: 'Main Category', channelName: '', showSocialOverlay: true, showQRCode: true, showStockFootage: true, exportMethod: 'cpu', introVideo: null, outroVideo: null, bgMusic: null }]);
            }
          }}
          disabled={isProcessing}
          className="flex items-center gap-2 px-4 py-2 bg-white border border-red-200 text-red-600 rounded-md text-sm font-bold hover:bg-red-50 transition-colors disabled:opacity-50"
        >
          <Trash2 size={16} />
          Clear All
        </button>
        <button
          onClick={addGroup}
          className="flex items-center gap-2 px-4 py-2 bg-white border border-zinc-200 text-zinc-900 rounded-md text-sm font-bold hover:bg-zinc-50 transition-colors disabled:opacity-50"
        >
          <Plus size={16} />
          Add New Group
        </button>
      </div>

      <div className="space-y-6 max-w-5xl mx-auto">
        <AnimatePresence>
          {groups.map((group, groupIndex) => (
            <motion.div
              key={group.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white border border-zinc-200 rounded-2xl shadow-sm overflow-hidden"
            >
              <div 
                className={`flex items-center justify-between p-4 cursor-pointer transition-colors hover:bg-zinc-50 ${group.isExpanded ? 'border-b border-zinc-100' : ''}`}
                onClick={() => toggleGroupExpanded(group.id)}
              >
                <div className="flex items-center gap-3 flex-1 overflow-hidden">
                  <button className="text-zinc-400 hover:text-zinc-600">
                    {group.isExpanded ? <ChevronDown size={20} /> : <ChevronRight size={20} />}
                  </button>
                  <label onClick={e => e.stopPropagation()} className="sr-only">Group Name</label>
                  <input
                    type="text"
                    value={group.name}
                    onChange={(e) => updateGroup(group.id, { name: e.target.value })}
                    onClick={e => e.stopPropagation()}
                    placeholder="Group Folder Name"
                    className="font-semibold text-lg bg-transparent border-none outline-none focus:ring-0 placeholder:text-zinc-300 w-full px-2"
                  />
                </div>
                <div className="flex items-center gap-3" onClick={e => e.stopPropagation()}>
                  <span className="text-xs font-medium bg-zinc-100 text-zinc-600 px-2.5 py-1 rounded-full">
                    {group.items.length} items
                  </span>
                  <button
                    onClick={() => duplicateGroupSettings(group.id)}
                    className="p-1.5 text-zinc-400 hover:text-indigo-600 transition-colors"
                    title="Duplicate group settings (adds a new empty group with these media files)"
                  >
                    <Copy size={16} />
                  </button>
                  <button
                    onClick={() => removeGroup(group.id)}
                    disabled={groups.length <= 1 || isProcessing}
                    className="p-1.5 text-zinc-400 hover:text-red-500 disabled:opacity-30 transition-colors"
                    title="Delete group"
                  >
                    <Trash2 size={16} />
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
                    <div className="p-6">
                      <div className="flex justify-between items-center mb-4">
                        <div className="text-sm font-medium text-zinc-700">Group Settings</div>
                        <button
                          onClick={() => selectFolderForGroup(group.id)}
                          className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors disabled:opacity-50"
                        >
                          <FolderOutput size={14} />
                          {group.hasCustomFolder ? `Output: ${group.customFolderName}` : 'Select Output Folder'}
                        </button>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8 p-5 bg-zinc-50 rounded-xl border border-zinc-100">
                        <div className="flex flex-col gap-2">
                          <label className="text-xs font-semibold text-zinc-600 uppercase tracking-wider">Intro Video</label>
                          <input 
                            type="file" 
                            accept="video/mp4,video/webm"
                            onChange={(e) => updateGroup(group.id, { introVideo: e.target.files?.[0] || null })}
                            className="text-xs text-zinc-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-white file:border file:border-zinc-200 file:text-zinc-700 hover:file:bg-zinc-50 w-full"
                          />
                        </div>
                        <div className="flex flex-col gap-2">
                          <label className="text-xs font-semibold text-zinc-600 uppercase tracking-wider">Outro Video</label>
                          <input 
                            type="file" 
                            accept="video/mp4,video/webm"
                            onChange={(e) => updateGroup(group.id, { outroVideo: e.target.files?.[0] || null })}
                            className="text-xs text-zinc-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-white file:border file:border-zinc-200 file:text-zinc-700 hover:file:bg-zinc-50 w-full"
                          />
                        </div>
                        <div className="flex flex-col gap-2">
                          <label className="text-xs font-semibold text-zinc-600 uppercase tracking-wider">Background Music</label>
                          <input 
                            type="file" 
                            accept="audio/mpeg,audio/wav,audio/ogg"
                            onChange={(e) => updateGroup(group.id, { bgMusic: e.target.files?.[0] || null })}
                            className="text-xs text-zinc-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-white file:border file:border-zinc-200 file:text-zinc-700 hover:file:bg-zinc-50 w-full"
                          />
                        </div>

                        <div className="flex-1 flex flex-col gap-1.5">
                          <label className="text-xs font-semibold text-zinc-600 uppercase tracking-wider">Channel Name (for #Tags)</label>
                          <input 
                            type="text" 
                            placeholder="e.g. TechReviewPro"
                            value={group.channelName}
                            onChange={(e) => updateGroup(group.id, { channelName: e.target.value })}
                            className="px-3 py-1.5 bg-white border border-zinc-200 rounded-md text-xs focus:ring-1 focus:ring-indigo-500 outline-none"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-4 mt-2 sm:mt-0 pt-2 sm:pt-0">
                          <div className="flex items-center gap-2">
                            <input 
                              type="checkbox" 
                              id={`social-${group.id}`}
                              checked={group.showSocialOverlay}
                              onChange={(e) => updateGroup(group.id, { showSocialOverlay: e.target.checked })}
                              className="w-4 h-4 text-indigo-600 border-zinc-300 rounded focus:ring-indigo-500 cursor-pointer"
                            />
                            <label htmlFor={`social-${group.id}`} className="text-xs font-medium text-zinc-600 cursor-pointer">Subscribe Overlay</label>
                          </div>
                          <div className="flex items-center gap-2">
                            <input 
                              type="checkbox" 
                              id={`qr-${group.id}`}
                              checked={group.showQRCode}
                              onChange={(e) => updateGroup(group.id, { showQRCode: e.target.checked })}
                              className="w-4 h-4 text-indigo-600 border-zinc-300 rounded focus:ring-indigo-500 cursor-pointer"
                            />
                            <label htmlFor={`qr-${group.id}`} className="text-xs font-medium text-zinc-600 cursor-pointer">Affiliate QR Code</label>
                          </div>
                          <div className="flex items-center gap-2">
                            <input 
                              type="checkbox" 
                              id={`stock-${group.id}`}
                              checked={group.showStockFootage}
                              onChange={(e) => updateGroup(group.id, { showStockFootage: e.target.checked })}
                              className="w-4 h-4 text-indigo-600 border-zinc-300 rounded focus:ring-indigo-500 cursor-pointer"
                            />
                            <label htmlFor={`stock-${group.id}`} className="text-xs font-medium text-zinc-600 cursor-pointer">Stock B-Roll</label>
                          </div>
                          <div className="flex items-center gap-2">
                            <input 
                              type="checkbox" 
                              id={`stock-only-${group.id}`}
                              checked={group.useStockFootageOnly || false}
                              onChange={(e) => updateGroup(group.id, { useStockFootageOnly: e.target.checked })}
                              className="w-4 h-4 text-indigo-600 border-zinc-300 rounded focus:ring-indigo-500 cursor-pointer"
                            />
                            <label htmlFor={`stock-only-${group.id}`} className="text-xs font-medium text-zinc-600 cursor-pointer" title="Bypass product images for full-screen b-roll">Stock-Only</label>
                          </div>

                          <div className="flex items-center gap-2 px-2 py-1 bg-white border border-zinc-200 rounded-lg shadow-sm">
                            <label className="text-xs font-semibold text-zinc-500 uppercase tracking-tight mr-1">Method:</label>
                            <select
                              value={group.exportMethod}
                              onChange={(e) => updateGroup(group.id, { exportMethod: e.target.value as 'live' | 'cpu' })}
                              className="text-xs font-bold text-indigo-600 bg-transparent border-none outline-none focus:ring-0 cursor-pointer p-0"
                            >
                              <option value="cpu">CPU (Reliable)</option>
                              <option value="live">Live (Fast)</option>
                            </select>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-3">
                        <div className="space-y-3">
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
                      </div>

                      <div className="mt-4 pt-4 border-t border-zinc-100 flex flex-wrap gap-3 items-center justify-between">
                        {/* Left: single-add + bulk-add controls */}
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            onClick={() => addItem(group.id)}
                            disabled={group.items.length >= 100}
                            className="text-sm font-medium text-indigo-600 hover:text-indigo-700 disabled:opacity-50 flex items-center gap-1.5 bg-indigo-50 px-3 py-1.5 rounded-md transition-colors"
                          >
                            <Plus size={15} /> Add 1
                          </button>

                          {/* Quick-add presets */}
                          {[5, 10, 25].map(n => (
                            <button
                              key={n}
                              onClick={() => addBulkItems(group.id, n)}
                              disabled={group.items.length >= 100}
                              className="text-sm font-medium text-indigo-600 hover:text-indigo-700 disabled:opacity-50 flex items-center gap-1 bg-indigo-50 px-3 py-1.5 rounded-md transition-colors"
                            >
                              +{n}
                            </button>
                          ))}

                          {/* Custom count input + add */}
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={1}
                              max={100}
                              value={getBulkCount(group.id)}
                              onChange={e => setBulkCount(group.id, parseInt(e.target.value) || 1)}
                              className="w-16 px-2 py-1.5 border border-zinc-200 rounded-md text-sm text-center focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 outline-none disabled:opacity-60"
                            />
                            <button
                              onClick={() => addBulkItems(group.id, getBulkCount(group.id))}
                              disabled={group.items.length >= 100}
                              className="text-sm font-medium text-indigo-600 hover:text-indigo-700 disabled:opacity-50 flex items-center gap-1.5 bg-indigo-50 px-3 py-1.5 rounded-md transition-colors"
                              title="Add custom number of rows"
                            >
                              <ListPlus size={15} /> Add
                            </button>
                          </div>

                          <span className="text-xs text-zinc-400">{group.items.length}/100 rows</span>
                        </div>

                        {/* Right: clear completed/errored rows */}
                        {group.items.some(i => i.status === 'completed' || i.status === 'error') && (
                          <button
                            onClick={() => clearDoneItems(group.id)}
                            disabled={isProcessing}
                            className="text-sm font-medium text-zinc-500 hover:text-red-500 flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-zinc-200 hover:border-red-300 transition-colors"
                          >
                            <Trash2 size={14} /> Clear done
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

        <div className="mt-12 flex flex-col items-center gap-4 pb-16">
          <div className="flex items-center gap-3">
            <button
              onClick={startBatch}
              disabled={!hasAnyValidLinks}
              className="flex items-center justify-center gap-2 px-8 py-4 bg-zinc-900 hover:bg-zinc-800 text-white rounded-full font-semibold shadow-lg shadow-zinc-200 transition-all hover:scale-105 active:scale-95 disabled:opacity-70 disabled:hover:scale-100"
            >
              <Play size={20} className="fill-current" />
              <span>{isProcessing ? 'Add to Current Queue' : 'Start Export process'}</span>
            </button>

            {/* Retry errors button — only visible when there are failed items and not currently running */}
            {totalErrors > 0 && !isProcessing && (
              <button
                onClick={retryErrorsAndStart}
                className="flex items-center gap-2 px-6 py-4 bg-red-50 border border-red-200 text-red-600 hover:bg-red-100 rounded-full font-semibold transition-all hover:scale-105 active:scale-95"
              >
                Retry {totalErrors} error{totalErrors !== 1 ? 's' : ''}
              </button>
            )}
          </div>

          {totalErrors > 0 && !isProcessing && (
            <p className="text-xs text-zinc-400">Hover over any red "Error" status to see the exact error message.</p>
          )}

          {isProcessing && validItemsCount > 0 && (
            <div className="w-full max-w-md mt-6 bg-zinc-100 rounded-full h-2.5 overflow-hidden border border-zinc-200">
              <div 
                className="bg-indigo-600 h-2.5 rounded-full transition-all duration-500 ease-out" 
                style={{ width: `${globalProgress}%` }}
              ></div>
              <p className="text-center text-xs text-zinc-500 mt-2 font-medium">Overal Progress: {completedItemsCount} / {validItemsCount} completed</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
