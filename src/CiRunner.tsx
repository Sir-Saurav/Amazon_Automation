import { useEffect, useRef } from 'react';
import { renderVideoWebCodecs } from './utils/videoUtils';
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

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export default function CiRunner() {
  const started = useRef(false);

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
        const manifest: CiManifest = await res.json();

        const proxySrc = (src: string) =>
          src.startsWith('data:')
            ? src
            : `/api/proxy-image?url=${encodeURIComponent(src)}`;

        const images = manifest.images.map((img) => ({
          ...img,
          src: proxySrc(img.src),
        }));

        setStatus(`Rendering: ${manifest.productTitle}…`);

        const blob = await renderVideoWebCodecs(
          images,
          manifest.audioUrl,
          null,
          null,
          null,
          (progress, phase) => setStatus(`Render ${progress}% — ${phase}`),
          manifest.settings.videoFormat,
          null,
          manifest.productFeatures,
          manifest.settings.showSocialOverlay,
          manifest.settings.channelName,
          manifest.settings.showQRCode,
          manifest.settings.affiliateLink,
          manifest.bgVideoUrls,
          manifest.settings.videoThemeIndex,
          manifest.settings.ctaVariant,
          manifest.settings.overlayLayout,
        );

        if (!blob) throw new Error('Render returned no blob');

        const safeName = manifest.productTitle.replace(/[^a-z0-9]/gi, '_').slice(0, 50);
        setStatus('Saving downloads…');
        triggerDownload(blob, `${safeName}.mp4`);
        triggerDownload(new Blob([manifest.metadataText], { type: 'text/plain' }), `${safeName}.txt`);

        (window as any).__CI_STATUS__ = 'done';
        setStatus('Done');
      } catch (err: any) {
        console.error(err);
        (window as any).__CI_STATUS__ = 'error';
        (window as any).__CI_ERROR__ = err?.message || String(err);
        setStatus(`Error: ${err?.message || err}`);
      }
    })();
  }, []);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-8 font-sans">
      <h1 className="text-xl font-semibold mb-2">CI headless render</h1>
      <p className="text-zinc-400 text-sm">Playwright drives this page; output is captured via browser download.</p>
    </div>
  );
}
