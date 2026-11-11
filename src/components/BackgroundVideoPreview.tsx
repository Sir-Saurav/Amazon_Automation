import React, { useEffect, useRef, useMemo } from 'react';

interface BackgroundVideoPreviewProps {
  urls: string[];
  audioProgress: number;
  audioDuration: number;
  isPlaying: boolean;
}

export const BackgroundVideoPreview: React.FC<BackgroundVideoPreviewProps> = ({
  urls,
  audioProgress,
  audioDuration,
  isPlaying,
}) => {
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const pauseTimeoutsRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  // Ensure all external URLs are routed through the proxy with CORS and byte-range streaming
  const normalizedUrls = useMemo(() => {
    return urls.map((u) => {
      if (typeof u === 'string' && (u.startsWith('http://') || u.startsWith('https://'))) {
        return `/api/proxy-video?url=${encodeURIComponent(u)}`;
      }
      return u;
    });
  }, [urls]);

  const activeIdx = useMemo(() => {
    if (!audioDuration || audioDuration <= 0 || normalizedUrls.length === 0) return 0;
    return Math.min(
      Math.floor((audioProgress / audioDuration) * normalizedUrls.length),
      normalizedUrls.length - 1
    );
  }, [audioProgress, audioDuration, normalizedUrls.length]);

  const prevActiveIdxRef = useRef<number>(-1);

  useEffect(() => {
    // If not playing, pause all videos immediately
    if (!isPlaying) {
      pauseTimeoutsRef.current.forEach((t) => clearTimeout(t));
      pauseTimeoutsRef.current.clear();
      videoRefs.current.forEach((v) => {
        if (v && !v.paused) {
          try { v.pause(); } catch (_) {}
        }
      });
      prevActiveIdxRef.current = -1;
      return;
    }

    const currentActive = activeIdx;
    const isNewActive = prevActiveIdxRef.current !== currentActive;
    prevActiveIdxRef.current = currentActive;

    const activeVideo = videoRefs.current[currentActive];
    if (activeVideo) {
      // Clear any pending pause timeout on the active video
      const pendingTimeout = pauseTimeoutsRef.current.get(currentActive);
      if (pendingTimeout) {
        clearTimeout(pendingTimeout);
        pauseTimeoutsRef.current.delete(currentActive);
      }

      if (isNewActive) {
        // Reset to beginning when switching to this clip for seamless start
        activeVideo.currentTime = 0;
      }
      if (activeVideo.paused) {
        activeVideo.play().catch((err) => {
          console.warn('[BackgroundVideoPreview] Auto-play prevented or buffering:', err);
        });
      }
    }

    // Pre-warm the upcoming next clip so when the transition arrives, it decodes instantly with zero buffering lag
    if (normalizedUrls.length > 1) {
      const nextIdx = (currentActive + 1) % normalizedUrls.length;
      const nextVideo = videoRefs.current[nextIdx];
      if (nextVideo && nextVideo.paused) {
        nextVideo.play().catch(() => {});
      }
    }

    // Gracefully pause other inactive videos after the 700ms crossfade animation completes
    normalizedUrls.forEach((_, idx) => {
      const nextIdx = (currentActive + 1) % normalizedUrls.length;
      if (idx !== currentActive && idx !== nextIdx) {
        if (!pauseTimeoutsRef.current.has(idx)) {
          const timeoutId = setTimeout(() => {
            const v = videoRefs.current[idx];
            if (v && !v.paused && idx !== activeIdx && idx !== ((activeIdx + 1) % normalizedUrls.length)) {
              try { v.pause(); } catch (_) {}
            }
            pauseTimeoutsRef.current.delete(idx);
          }, 800);
          pauseTimeoutsRef.current.set(idx, timeoutId);
        }
      }
    });
  }, [isPlaying, activeIdx, normalizedUrls]);

  // Cleanup all timeouts on unmount
  useEffect(() => {
    return () => {
      pauseTimeoutsRef.current.forEach((t) => clearTimeout(t));
      pauseTimeoutsRef.current.clear();
      videoRefs.current.forEach((v) => {
        if (v && !v.paused) {
          try { v.pause(); } catch (_) {}
        }
      });
    };
  }, []);

  return (
    <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none bg-black">
      {normalizedUrls.map((url, idx) => {
        const isActive = idx === activeIdx;
        return (
          <video
            key={url}
            ref={(el) => {
              videoRefs.current[idx] = el;
            }}
            src={url}
            className={`absolute inset-0 w-full h-full object-cover brightness-[0.4] transition-opacity duration-700 ease-in-out transform-gpu ${
              isActive ? 'opacity-100 z-10' : 'opacity-0 z-0'
            }`}
            style={{ willChange: 'opacity' }}
            loop
            muted
            playsInline
            preload="auto"
            onEnded={(e) => {
              // Seamless continuous loop fallback
              const v = e.currentTarget;
              v.currentTime = 0;
              v.play().catch(() => {});
            }}
          />
        );
      })}
    </div>
  );
};
