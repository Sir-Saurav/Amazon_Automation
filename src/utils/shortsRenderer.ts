import { createIsolatedAudioContext, closeAudioContextSafe, renderMutex, trimSilence, ensureStereoBuffer, decodeAudioDataSafe, getPerceptualGain, drawTrustQrCard, formatLinkLabel, trustQrCardHeight } from './videoUtils';
import { VideoPreBufferManager } from './videoPreBufferManager';
import { finalizeRecordedVideo } from './frameSequence';
import { generateQRCode } from './qrUtils';
import { CAPTION_DELAY_SEC } from './longformOverlays';
import type { ShortsShot, ShortsPlan } from './shortsEngine';

export interface RenderShortsOptions {
  plan: ShortsPlan;
  productImages: Array<{ src: string; alt?: string }>;
  stockVideos?: Array<{ id: string; url: string; query: string }>;
  audioBlob: Blob;
  bgMusicFile?: File | Blob | string | null;
  bgMusicVolume?: number;
  affiliateLink?: string;
  onProgress: (progress: number, phase: string) => void;
  targetFps?: number;
}

export async function renderShortsVideoBlob(options: RenderShortsOptions): Promise<Blob> {
  const {
    plan,
    productImages,
    audioBlob,
    bgMusicFile,
    bgMusicVolume = 0.20,
    affiliateLink = '',
    onProgress,
    targetFps = 30,
  } = options;

  const releaseLock = await renderMutex.acquire();

  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let audioContext: AudioContext | null = null;
  let audioBuffer: AudioBuffer | null = null;
  let mainSourceNode: AudioBufferSourceNode | null = null;
  let bgGainNode: GainNode | null = null;
  let bgMediaSource: MediaElementAudioSourceNode | null = null;
  let bgAudioEl: HTMLAudioElement | null = null;
  let bgMusicUrl: string | null = null;
  let dest: MediaStreamAudioDestinationNode | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;

  const loadedImages: HTMLImageElement[] = [];
  let preloadedQrImage: HTMLImageElement | null = null;
  
  // VideoPreBufferManager for smooth video playback in shorts
  const videoManager = new VideoPreBufferManager();

  try {
    onProgress(5, 'Initializing 9:16 Full HD Canvas (1080x1920)...');

    const W = 1080;
    const H = 1920;
    // Always-on QR card geometry (top band, above the product card at H*0.28).
    const QR_CARD_W = W * 0.80;
    const QR_CARD_Y = H * 0.05;
    canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Failed to get 2D context for vertical canvas');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // 1. Audio Decode & Setup with silence trimming & true stereo guarantee
    audioContext = await createIsolatedAudioContext();

    const audioArrayBuffer = await audioBlob.arrayBuffer();
    const rawAudio = await decodeAudioDataSafe(audioContext, audioArrayBuffer);
    audioBuffer = ensureStereoBuffer(audioContext, trimSilence(audioContext, rawAudio));
    const duration = Math.max(audioBuffer.duration, 5);

    onProgress(12, 'Generating High-Resolution Scannable QR Code & Preloading Assets...');

    // 2. Pre-generate Large High-Resolution QR Code (300px+ Matrix for Instant Mobile Camera Scan)
    const directBuyUrl = affiliateLink || plan.affiliateLink || '';
    if (directBuyUrl) {
      try {
        const qrDataUrl = await generateQRCode(directBuyUrl, true);
        if (qrDataUrl) {
          preloadedQrImage = await new Promise<HTMLImageElement | null>((resolve) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = qrDataUrl;
          });
        }
      } catch (qrErr) {
        console.warn('QR Code generation warning:', qrErr);
      }
    }

    // 3. Preload All Scraped Product Images (via proxy to guarantee CORS clean canvas)
    for (const imgData of productImages) {
      if (!imgData.src) continue;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const url = imgData.src.startsWith('data:') ? imgData.src : `/api/proxy-image?url=${encodeURIComponent(imgData.src)}`;
      img.src = url;
      await new Promise<void>((res) => {
        img.onload = () => res();
        img.onerror = () => res();
      });
      if (img.width > 0 && img.height > 0) {
        loadedImages.push(img);
      }
    }

    // 4. Audio Nodes Setup
    dest = audioContext.createMediaStreamDestination();
    dest.channelCount = 2;
    dest.channelCountMode = 'explicit';
    dest.channelInterpretation = 'speakers';

    // Keep audio context actively running in background tabs using a silent keep-alive node
    let keepAliveOsc: OscillatorNode | null = null;
    try {
      keepAliveOsc = audioContext.createOscillator();
      keepAliveOsc.frequency.value = 0;
      const keepAliveGain = audioContext.createGain();
      keepAliveGain.gain.value = 0;
      keepAliveOsc.connect(keepAliveGain);
      keepAliveGain.connect(dest);
      keepAliveOsc.start();
    } catch (_) {}

    mainSourceNode = audioContext.createBufferSource();
    mainSourceNode.buffer = audioBuffer;
    mainSourceNode.connect(dest);

    if (bgMusicFile) {
      try {
        const isBlob = typeof Blob !== 'undefined' && bgMusicFile instanceof Blob;
        bgMusicUrl = isBlob ? URL.createObjectURL(bgMusicFile as Blob) : (bgMusicFile as string);
        bgAudioEl = new Audio(bgMusicUrl);
        bgAudioEl.crossOrigin = 'anonymous';
        bgAudioEl.loop = true;
        bgMediaSource = audioContext.createMediaElementSource(bgAudioEl);
        bgGainNode = audioContext.createGain();
        bgGainNode.gain.setValueAtTime(getPerceptualGain(bgMusicVolume), audioContext.currentTime);
        bgMediaSource.connect(bgGainNode);
        bgGainNode.connect(dest);
        bgAudioEl.play().catch((e) => console.warn('Shorts bgMusic play error:', e));
      } catch (bgErr) {
        console.warn('Shorts bgMusic setup warning:', bgErr);
      }
    }

    // 5. MediaRecorder Stream Setup
    const canvasStream = canvas.captureStream(targetFps);
    const combinedTracks = [
      ...canvasStream.getVideoTracks(),
      ...dest.stream.getAudioTracks(),
    ];
    stream = new MediaStream(combinedTracks);

    const mimeTypes = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm',
    ];
    let selectedMime = mimeTypes.find(m => MediaRecorder.isTypeSupported(m)) || 'video/webm';

    recorder = new MediaRecorder(stream, {
      mimeType: selectedMime,
      videoBitsPerSecond: 5_500_000, // 5.5 Mbps crisp Full HD 1080p vertical video (saves >50% bandwidth & storage)
    });

    const recordedChunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) recordedChunks.push(e.data);
    };

    recorder.start(100);
    mainSourceNode.start(0);

    const startTime = performance.now();
    // Planned shot timestamps are estimates; stretch them onto the REAL voiceover length so
    // on-screen captions stay in sync with what is being said.
    const rawShots = plan.shotList || [];
    const planEnd = rawShots.reduce((m, s) => Math.max(m, Number(s.endSec) || 0), 0);
    const shotScale = planEnd > 0 && duration > 0 ? duration / planEnd : 1;
    const shots = rawShots.map(s => ({ ...s, startSec: s.startSec * shotScale, endSec: s.endSec * shotScale }));

    const getActiveShot = (curSec: number): { shot: ShortsShot; index: number } => {
      const idx = shots.findIndex(s => curSec >= s.startSec && curSec < s.endSec);
      if (idx >= 0) return { shot: shots[idx], index: idx };
      const fallbackIdx = Math.min(Math.floor((curSec / Math.max(duration, 1)) * Math.max(shots.length, 1)), Math.max(shots.length - 1, 0));
      const shot = shots[fallbackIdx] || {
        timeRange: '0:00-0:04',
        startSec: 0,
        endSec: 4,
        spokenLine: '',
        onScreenText: plan.firstFrameText,
        visualType: 'product_image',
        visualQueryOrIndex: 0,
        transition: 'cut'
      };
      return { shot, index: fallbackIdx };
    };

    onProgress(25, 'Rendering Cinematic YouTube Short (1080x1920)...');

    // Floating particles state for ambient tech particles
    const particles = Array.from({ length: 32 }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      radius: 1.5 + Math.random() * 2.5,
      speed: 0.4 + Math.random() * 0.8,
      alpha: 0.15 + Math.random() * 0.35,
    }));

    // 6. High-Retention Animation Frame Render Loop (Worker-based ticker: immune to background tab throttling)
    let shortsWorker: Worker | null = null;
    let shortsWorkerUrl: string | null = null;

    await new Promise<void>((resolve, reject) => {
      let isDone = false;
      const renderFrame = () => {
        if (!ctx || !canvas || isDone) return;

        if (audioContext && audioContext.state === 'suspended') {
          audioContext.resume().catch(() => {});
        }

        const now = performance.now();
        const elapsedSec = (now - startTime) / 1000;

        // Allow 0.4s tail hold so the final audio words & reverb fully flush into the recording stream
        if (elapsedSec >= duration + 0.4) {
          isDone = true;
          resolve();
          return;
        }

        const pct = Math.min(100, Math.round((elapsedSec / (duration + 0.4)) * 100));
        onProgress(25 + Math.round(pct * 0.7), `Rendering Short: ${pct}%`);

        const { shot: activeShot, index: shotIdx } = getActiveShot(elapsedSec);
        const shotSpan = Math.max(0.1, activeShot.endSec - activeShot.startSec);
        const rawShotProgress = Math.max(0, Math.min(1, (elapsedSec - activeShot.startSec) / shotSpan));

        // Smooth cubic Hermite ease-in-out progress for butter-smooth camera movement
        const easeProgress = rawShotProgress < 0.5
          ? 4 * rawShotProgress * rawShotProgress * rawShotProgress
          : 1 - Math.pow(-2 * rawShotProgress + 2, 3) / 2;

        // ── A. DEEP SPACE GRADIENT BASE ──
        const bgGrad = ctx.createLinearGradient(0, 0, W, H);
        bgGrad.addColorStop(0, '#050711');
        bgGrad.addColorStop(0.5, '#090D1C');
        bgGrad.addColorStop(1, '#03050B');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, W, H);

        // ── B. DYNAMIC AMBIENT AURA GLOWS ──
        ctx.save();
        const glowPulse = Math.sin(elapsedSec * 1.5) * 0.15 + 0.85;
        const aura1 = ctx.createRadialGradient(W * 0.3, H * 0.35, 50, W * 0.3, H * 0.35, 550);
        aura1.addColorStop(0, `rgba(56, 189, 248, ${0.22 * glowPulse})`);
        aura1.addColorStop(0.6, `rgba(99, 102, 241, ${0.12 * glowPulse})`);
        aura1.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = aura1;
        ctx.fillRect(0, 0, W, H);

        const aura2 = ctx.createRadialGradient(W * 0.75, H * 0.65, 80, W * 0.75, H * 0.65, 600);
        aura2.addColorStop(0, `rgba(244, 63, 94, ${0.15 * glowPulse})`);
        aura2.addColorStop(0.7, `rgba(168, 85, 247, ${0.08 * glowPulse})`);
        aura2.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = aura2;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();

        // ── C. FLOATING AMBIENT TECH PARTICLES ──
        ctx.save();
        for (const p of particles) {
          p.y -= p.speed;
          if (p.y < 0) p.y = H + 10;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(148, 163, 184, ${p.alpha})`;
          ctx.fill();
        }
        ctx.restore();

        // ── D. PRODUCT IMAGE COMPOSITION WITH SMOOTH MOTION & CROSS-FADE ──
        if (loadedImages.length > 0) {
          const curImg = loadedImages[shotIdx % loadedImages.length] || loadedImages[0];
          const prevImg = loadedImages[(shotIdx - 1 + loadedImages.length) % loadedImages.length] || curImg;

          // Cross-fade ease factor for seamless transitions between shots (first 25% of shot)
          const crossFadeRaw = shotIdx > 0 ? Math.min(1, rawShotProgress / 0.25) : 1;
          const crossFadeEase = crossFadeRaw * crossFadeRaw * (3 - 2 * crossFadeRaw);

          // 1. Ambient Blurred Backdrop Layer
          ctx.save();
          ctx.filter = 'blur(45px) brightness(0.24) saturate(1.3)';
          const bgScale = Math.max(W / curImg.width, H / curImg.height) * (1.25 + Math.sin(elapsedSec * 0.6) * 0.03);
          const bgW = curImg.width * bgScale;
          const bgH = curImg.height * bgScale;
          ctx.drawImage(curImg, (W - bgW) / 2, (H - bgH) / 2, bgW, bgH);
          ctx.restore();

          // 2. Foreground Product Showcase Card & Cinematic Ken-Burns
          const drawProductSubject = (img: HTMLImageElement, cameraIndex: number, progress: number, alpha: number) => {
            if (!img || alpha <= 0) return;

            let zoom = 1.0;
            let panX = 0;
            let panY = 0;

            const motionMode = cameraIndex % 4;
            if (motionMode === 0) {
              // Smooth Zoom In
              zoom = 1.0 + progress * 0.09;
              panY = -8 + progress * 16;
            } else if (motionMode === 1) {
              // Smooth Pan Left to Right with subtle float
              zoom = 1.05;
              panX = (-28 + progress * 56);
            } else if (motionMode === 2) {
              // Smooth Zoom Out with elevation
              zoom = 1.10 - progress * 0.08;
              panY = (12 - progress * 24);
            } else {
              // Smooth Pan Right to Left with subtle scale
              zoom = 1.05;
              panX = (28 - progress * 56);
            }

            const cardW = W * 0.90;
            const cardH = H * 0.44;
            const cardX = (W - cardW) / 2;
            const cardY = H * 0.28;

            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

            // Glassmorphism Product Showcase Pedestal Card
            ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
            ctx.shadowBlur = 40;
            ctx.shadowOffsetY = 20;

            const cardGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
            cardGrad.addColorStop(0, 'rgba(18, 24, 43, 0.92)');
            cardGrad.addColorStop(1, 'rgba(8, 12, 24, 0.96)');
            ctx.fillStyle = cardGrad;

            ctx.beginPath();
            ctx.roundRect(cardX, cardY, cardW, cardH, 32);
            ctx.fill();

            // Glowing Card Border
            ctx.lineWidth = 2.5;
            const borderGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
            borderGrad.addColorStop(0, 'rgba(56, 189, 248, 0.7)');
            borderGrad.addColorStop(0.5, 'rgba(168, 85, 247, 0.4)');
            borderGrad.addColorStop(1, 'rgba(56, 189, 248, 0.7)');
            ctx.strokeStyle = borderGrad;
            ctx.stroke();

            // Inner Product Image Fit
            const innerPad = 40;
            const maxImgW = cardW - innerPad * 2;
            const maxImgH = cardH - innerPad * 2;
            const fitScale = Math.min(maxImgW / img.width, maxImgH / img.height) * zoom;
            const fw = img.width * fitScale;
            const fh = img.height * fitScale;
            const fx = cardX + (cardW - fw) / 2 + panX;
            const fy = cardY + (cardH - fh) / 2 + panY;

            ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
            ctx.shadowBlur = 30;
            ctx.shadowOffsetY = 15;
            ctx.drawImage(img, fx, fy, fw, fh);

            ctx.restore();
          };

          // Draw transitioning previous image if blending
          if (crossFadeEase < 1 && prevImg !== curImg) {
            drawProductSubject(prevImg, shotIdx - 1, 1.0, 1 - crossFadeEase);
          }
          // Draw active current image
          drawProductSubject(curImg, shotIdx, easeProgress, crossFadeEase);
        }

        // ── E. VIGNETTE & CONTRAST GRADIENTS ──
        const vignette = ctx.createLinearGradient(0, 0, 0, H);
        vignette.addColorStop(0, 'rgba(0,0,0,0.82)');
        vignette.addColorStop(0.15, 'rgba(0,0,0,0.20)');
        vignette.addColorStop(0.72, 'rgba(0,0,0,0.18)');
        vignette.addColorStop(1, 'rgba(0,0,0,0.94)');
        ctx.fillStyle = vignette;
        ctx.fillRect(0, 0, W, H);

        // ── F. 0:00–0:03 HIGH-IMPACT PATTERN INTERRUPT HOOK ──
        if (elapsedSec < 3.2) {
          ctx.save();
          const hookScale = elapsedSec < 0.35 ? 1.08 - (elapsedSec / 0.35) * 0.08 : 1.0;
          // Sits just under the always-on QR card (top) and above the product card (H*0.28).
          ctx.translate(W / 2, QR_CARD_Y + trustQrCardHeight(QR_CARD_W) + 58);
          ctx.scale(hookScale, hookScale);

          const hookText = (plan.firstFrameText || activeShot.onScreenText || 'WATCH BEFORE BUYING!').toUpperCase();
          ctx.font = '900 48px "Impact", "Montserrat", "Arial Black", sans-serif';
          ctx.textAlign = 'center';

          const textMetrics = ctx.measureText(hookText);
          const boxW = Math.min(W * 0.92, textMetrics.width + 80);
          const boxH = 92;

          // Glowing neon yellow pill
          ctx.shadowColor = '#FFE500';
          ctx.shadowBlur = 32;
          ctx.fillStyle = '#FFE500';
          ctx.beginPath();
          ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 22);
          ctx.fill();

          // Black bold text
          ctx.shadowBlur = 0;
          ctx.fillStyle = '#000000';
          ctx.fillText(hookText, 0, 16);
          ctx.restore();
        }

        // ── G. Clean trust QR card (shared design). Visible from the very first frame so viewers can
        // scan at any moment; the hook pill is laid out below it. Never claims "verified" or "Prime".
        if (preloadedQrImage) {
          const appear = 1;
          {
            const cardW = QR_CARD_W;
            drawTrustQrCard(ctx, {
              x: (W - cardW) / 2,
              y: QR_CARD_Y,
              width: cardW,
              qr: preloadedQrImage,
              linkLabel: formatLinkLabel(directBuyUrl),
              accent: '#38BDF8',
              appear,
              t: elapsedSec,
              subtitle: 'Amazon product page · link in description',
            });
          }
        }

        // ── H. GADGETLENS VERDICT SCORE BADGE (0:40–0:50) ──
        // Shown while the verdict line is spoken (falls back to 72-86% of the runtime), and only
        // when the plan has a real score: never a hardcoded "verified" number.
        const verdictShot = shots.find(sh => (sh as any).role === 'verdict');
        const inVerdict = verdictShot
          ? elapsedSec >= verdictShot.startSec && elapsedSec < verdictShot.endSec + 1.2
          : elapsedSec >= duration * 0.72 && elapsedSec <= duration * 0.86;
        if (plan.score > 0 && inVerdict) {
          ctx.save();
          const scoreX = W / 2;
          const scoreY = H * 0.63; // above the caption zone so the two never collide
          const scoreVal = plan.score.toFixed(1);

          ctx.fillStyle = 'rgba(11, 15, 25, 0.95)';
          ctx.strokeStyle = '#38BDF8';
          ctx.lineWidth = 4.5;
          ctx.shadowColor = 'rgba(56, 189, 248, 0.6)';
          ctx.shadowBlur = 28;
          ctx.beginPath();
          ctx.roundRect(scoreX - 240, scoreY - 60, 480, 120, 26);
          ctx.fill();
          ctx.stroke();

          ctx.shadowBlur = 0;
          ctx.fillStyle = '#94A3B8';
          ctx.font = '800 22px -apple-system, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('OUR SCORE', scoreX, scoreY - 16);

          ctx.fillStyle = '#38BDF8';
          ctx.font = '900 56px "Impact", "Montserrat", "Arial Black", sans-serif';
          ctx.fillText(`${scoreVal} / 10`, scoreX, scoreY + 42);
          ctx.restore();
        }

        // ── I. CENTER SAFE-ZONE HORMOZI-STYLE DYNAMIC SUBTITLES ──
        // Subtitles trail the voice by CAPTION_DELAY_SEC (shared with long videos, tunable in .env)
        // so the text never appears before the words are spoken.
        const captionShot = getActiveShot(Math.max(0, elapsedSec - CAPTION_DELAY_SEC)).shot;
        const captionRaw = elapsedSec < CAPTION_DELAY_SEC ? '' : (captionShot.onScreenText || captionShot.spokenLine);
        const inOutroCta = elapsedSec >= Math.max(0, duration - 5.0);
        if (captionRaw && !inOutroCta) {
          ctx.save();
          const isCon = captionRaw.toLowerCase().includes('con') ||
                        captionRaw.toLowerCase().includes('drawback') ||
                        captionRaw.toLowerCase().includes('expensive') ||
                        captionRaw.toLowerCase().includes('warning') ||
                        captionRaw.toLowerCase().includes('flaw');

          ctx.font = '900 44px "Impact", "Montserrat", "Arial Black", sans-serif';
          ctx.textAlign = 'center';

          const words = captionRaw.split(' ');
          const line1 = words.slice(0, 4).join(' ');
          const line2 = words.slice(4, 9).join(' ');

          const capY = H * 0.75;
          const capWidth = Math.min(W * 0.90, Math.max(ctx.measureText(line1).width, line2 ? ctx.measureText(line2).width : 0) + 70);
          const capHeight = line2 ? 148 : 90;

          // Frosted background capsule
          ctx.fillStyle = isCon ? 'rgba(185, 28, 28, 0.95)' : 'rgba(8, 12, 26, 0.92)';
          ctx.strokeStyle = isCon ? '#F87171' : '#FACC15';
          ctx.lineWidth = 3.5;
          ctx.shadowColor = isCon ? 'rgba(239, 68, 68, 0.5)' : 'rgba(250, 204, 21, 0.45)';
          ctx.shadowBlur = 24;

          ctx.beginPath();
          ctx.roundRect((W - capWidth) / 2, capY - 52, capWidth, capHeight, 24);
          ctx.fill();
          ctx.stroke();

          // Plain subtitles: both lines in white, no highlighted words.
          ctx.shadowBlur = 0;
          ctx.fillStyle = '#FFFFFF';
          if (line2) {
            ctx.fillText(line1.toUpperCase(), W / 2, capY);
            ctx.fillText(line2.toUpperCase(), W / 2, capY + 54);
          } else {
            ctx.fillText(line1.toUpperCase(), W / 2, capY + 12);
          }
          ctx.restore();
        }

        // ── J. CTA OUTRO BANNER (last 5 s): takes the caption's place, above YouTube's bottom UI ──
        if (inOutroCta) {
          ctx.save();
          const appear = Math.min(1, (elapsedSec - Math.max(0, duration - 5.0)) * 3);
          ctx.globalAlpha = appear;
          const ctaY = H * 0.75;
          const bw = 760, bh = 104;
          ctx.fillStyle = '#FFFFFF';
          ctx.shadowColor = 'rgba(2, 6, 23, 0.45)';
          ctx.shadowBlur = 30;
          ctx.shadowOffsetY = 10;
          ctx.beginPath();
          ctx.roundRect(W / 2 - bw / 2, ctaY - bh / 2, bw, bh, bh / 2);
          ctx.fill();
          ctx.shadowColor = 'transparent';
          // drawn arrow (emoji glyphs render inconsistently on Windows)
          const ax = W / 2 - bw / 2 + 64, ay = ctaY + 2 + Math.sin(elapsedSec * 5) * 4;
          ctx.fillStyle = '#16A34A';
          ctx.beginPath(); ctx.arc(ax, ctaY, 34, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.beginPath(); ctx.moveTo(ax, ay - 16); ctx.lineTo(ax, ay + 14); ctx.moveTo(ax - 12, ay + 3); ctx.lineTo(ax, ay + 15); ctx.lineTo(ax + 12, ay + 3); ctx.stroke();
          ctx.fillStyle = '#0F172A';
          ctx.font = '800 38px Inter, "Segoe UI", sans-serif';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText("Today's price: link in description", ax + 54, ctaY + 2, bw - 150);
          ctx.restore();
        }
      };

      const workerBlob = new Blob([
        `let interval;
         self.onmessage = function(e) {
           if (e.data === 'start') {
             interval = setInterval(() => self.postMessage('tick'), 1000 / ${targetFps});
           } else if (e.data === 'stop') {
             clearInterval(interval);
             self.close();
           }
         };`
      ], { type: 'application/javascript' });
      shortsWorkerUrl = URL.createObjectURL(workerBlob);
      shortsWorker = new Worker(shortsWorkerUrl);
      shortsWorker.onmessage = () => {
        try { renderFrame(); } catch (err) { reject(err); }
      };
      shortsWorker.postMessage('start');
    });

    if (shortsWorker) {
      shortsWorker.postMessage('stop');
      shortsWorker.terminate();
      shortsWorker = null;
    }
    if (shortsWorkerUrl) {
      URL.revokeObjectURL(shortsWorkerUrl);
      shortsWorkerUrl = null;
    }

    onProgress(95, 'Finalizing YouTube Short Video...');
    const resultBlob = await new Promise<Blob>((res, rej) => {
      const stopTimeout = setTimeout(() => {
        if (recordedChunks.length > 0) {
          res(new Blob(recordedChunks, { type: selectedMime }));
        } else {
          rej(new Error('MediaRecorder timed out while finalizing Short'));
        }
      }, 8000);

      recorder!.onstop = () => {
        clearTimeout(stopTimeout);
        const finalMime = selectedMime.toLowerCase().includes('webm') ? 'video/webm' : 'video/mp4';
        const finalBlob = new Blob(recordedChunks, { type: finalMime });
        res(finalBlob);
      };

      try {
        if (recorder && recorder.state !== 'inactive') {
          recorder.stop();
        } else {
          clearTimeout(stopTimeout);
          const finalMime = selectedMime.toLowerCase().includes('webm') ? 'video/webm' : 'video/mp4';
          res(new Blob(recordedChunks, { type: finalMime }));
        }
      } catch (recErr) {
        clearTimeout(stopTimeout);
        if (recordedChunks.length > 0) {
          const finalMime = selectedMime.toLowerCase().includes('webm') ? 'video/webm' : 'video/mp4';
          res(new Blob(recordedChunks, { type: finalMime }));
        } else {
          rej(recErr);
        }
      }
    });

    // Live recordings lack a duration/seek index ("unplayable until fully loaded"); remux fixes it.
    onProgress(98, 'Indexing video for smooth playback...');
    const playableBlob = (await finalizeRecordedVideo(resultBlob)) || resultBlob;

    onProgress(100, 'YouTube Short Ready!');
    return playableBlob;

  } finally {
    // Release all video elements and GPU resources
    try {
      videoManager.releaseAll();
      console.log('✓ Released shorts video resources');
    } catch (e) {
      console.warn('Shorts VideoPreBufferManager cleanup warning:', e);
    }
    
    if (bgAudioEl) {
      bgAudioEl.pause();
      bgAudioEl.src = '';
    }
    if (bgMusicUrl && typeof Blob !== 'undefined' && bgMusicFile instanceof Blob) {
      try { URL.revokeObjectURL(bgMusicUrl); } catch (_) {}
    }
    if (mainSourceNode) {
      try { mainSourceNode.stop(); } catch {}
      mainSourceNode.disconnect();
    }
    if (dest) dest.disconnect();
    if (stream) {
      stream.getTracks().forEach(t => t.stop());
    }
    await closeAudioContextSafe(audioContext);
    releaseLock();
  }
}



