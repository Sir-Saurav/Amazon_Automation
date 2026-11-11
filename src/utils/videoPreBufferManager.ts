/**
 * Tracks <video> elements created during a render so they can all be released
 * (paused, detached, src cleared) in one call — prevents decoder/GPU leaks between renders.
 */
export class VideoPreBufferManager {
  private videos = new Set<HTMLVideoElement>();
  private objectUrls = new Set<string>();

  /** Create (and track) a hidden, muted video element that decodes reliably off-screen. */
  create(src: string, opts: { loop?: boolean } = {}): HTMLVideoElement {
    const v = document.createElement('video');
    v.crossOrigin = 'anonymous';
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.loop = !!opts.loop;
    Object.assign(v.style, {
      position: 'fixed', top: '0', left: '0', width: '16px', height: '16px',
      opacity: '0.02', pointerEvents: 'none', zIndex: '-9999',
    });
    document.body.appendChild(v);
    v.src = src;
    this.videos.add(v);
    if (src.startsWith('blob:')) this.objectUrls.add(src);
    return v;
  }

  track(v: HTMLVideoElement): HTMLVideoElement {
    this.videos.add(v);
    return v;
  }

  releaseAll(): void {
    this.videos.forEach(v => {
      try {
        v.pause();
        v.removeAttribute('src');
        v.load();
        v.remove();
      } catch {}
    });
    this.videos.clear();
    this.objectUrls.forEach(u => { try { URL.revokeObjectURL(u); } catch {} });
    this.objectUrls.clear();
  }
}
