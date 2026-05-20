import { useEffect, useRef } from 'react';
import { drawRichOverlay } from './utils/videoUtils';
import { VIDEO_THEMES } from './utils/contentDNA';
import { generateQRCode } from './utils/qrUtils';
import type { CTAVariant, OverlayLayout } from './utils/contentDNA';

interface CiManifest {
  jobId: string;
  productTitle: string;
  images: { src: string; alt: string }[];
  audioUrl: string;
  metadataText: string;
  productFeatures: string[];
  bgVideoUrls?: string[];
  settings: {
    videoFormat: 'landscape' | 'portrait';
    showSocialOverlay: boolean;
    showQRCode: boolean;
    channelName: string;
    affiliateLink: string;
    videoThemeIndex: number;
    ctaVariant: CTAVariant;
    overlayLayout: OverlayLayout;
  };
}

function setStatus(msg: string) {
  const el = document.getElementById('status');
  if (el) el.textContent = msg;
  console.log(`[CI] ${msg}`);
}

export default function CiRunner() {
  const started = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    (async () => {
      const params = new URLSearchParams(window.location.search);
      const jobId = params.get('jobId');
      if (!jobId) {
        (window as any).__CI_STATUS__ = 'error';
        (window as any).__CI_ERROR__ = 'Missing jobId query param';
        setStatus('Error: missing jobId');
        return;
      }

      try {
        setStatus(`Loading job ${jobId}…`);
        const res = await fetch(`/api/ci/jobs/${jobId}/manifest`);
        if (!res.ok) throw new Error(`Manifest ${res.status}`);
        const data: CiManifest = await res.json();

        // Expose render function for Playwright
        (window as any).renderSlide = async (slideIndex: number) => {
          if (!canvasRef.current || !data) return false;
          const canvas = canvasRef.current;
          const ctx = canvas.getContext('2d');
          if (!ctx) return false;

          const isPortrait = data.settings.videoFormat === 'portrait';
          canvas.width = isPortrait ? 1080 : 1920;
          canvas.height = isPortrait ? 1920 : 1080;

          // Clear
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          // Draw Image
          const imgData = data.images[slideIndex % data.images.length];
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.src = imgData.src.startsWith('data:') 
            ? imgData.src 
            : `/api/proxy-image?url=${encodeURIComponent(imgData.src)}`;
          
          await new Promise((resolve) => {
            img.onload = resolve;
            img.onerror = resolve;
          });

          if (img.complete && img.width > 0) {
            const scale = Math.max(canvas.width / img.width, canvas.height / img.height);
            const w = img.width * scale;
            const h = img.height * scale;
            ctx.save();
            ctx.filter = 'blur(20px) brightness(0.3)';
            ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
            ctx.restore();

            const scaleFit = Math.min(canvas.width / img.width, canvas.height / img.height);
            const wf = img.width * scaleFit;
            const hf = img.height * scaleFit;
            ctx.drawImage(img, (canvas.width - wf) / 2, (canvas.height - hf) / 2, wf, hf);
          }

          // Draw Overlay
          const theme = VIDEO_THEMES[data.settings.videoThemeIndex % VIDEO_THEMES.length];
          drawRichOverlay(
            ctx,
            canvas,
            2, // fixed elapsed time for static screenshot (shows elements fully)
            4, // timePerSlide
            data.settings.videoFormat,
            data.productFeatures,
            (window as any).__QR_IMAGE__ || null,
            data.settings.showSocialOverlay,
            300, // total duration (arbitrary for static)
            data.settings.channelName,
            theme,
            data.settings.ctaVariant,
            data.settings.overlayLayout
          );

          return true;
        };

        // Pre-load QR image into global for renderSlide
        if (data.settings.showQRCode && data.settings.affiliateLink) {
           const qrDataUrl = await generateQRCode(data.settings.affiliateLink);
           const img = new Image();
           img.src = qrDataUrl;
           await new Promise((r) => { img.onload = r; img.onerror = r; });
           (window as any).__QR_IMAGE__ = img;
        }

        (window as any).__CI_READY__ = true;
        setStatus('Ready for screenshots');
      } catch (err: any) {
        console.error(err);
        (window as any).__CI_STATUS__ = 'error';
        (window as any).__CI_ERROR__ = err?.message || String(err);
        setStatus(`Error: ${err?.message || err}`);
      }
    })();
  }, []);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center font-sans">
      <div id="status" className="mb-4 text-zinc-400">Initializing...</div>
      <canvas 
        ref={canvasRef} 
        className="bg-black shadow-2xl border border-zinc-800"
        style={{ maxWidth: '80%', maxHeight: '80vh', objectFit: 'contain' }}
      />
    </div>
  );
}
