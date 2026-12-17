import { normalizeChannelFilters, type ChannelFilterMap } from './productFilter';
export interface YouTubeChannelConfig {
  id: string;
  name: string;
  channelId: string;
  apiKey: string;
  dailyLimit: number;
  uploadsToday: number;
  remainingToday?: number;
  lastUploadDate: string;
  isConnected?: boolean;
  hasOAuthConfig?: boolean;
  isQuotaExceeded?: boolean;
  /** Focus plan: paused channels get no uploads. */
  paused?: boolean;
  /** Uploads in the last 24 h split by kind, and every upload recorded for this channel. */
  uploadsLong24h?: number;
  uploadsShort24h?: number;
  uploadsTotal?: number;
  status?: 'connected' | 'expired' | 'unauthorized' | 'no_credentials';
  statusMessage?: string;
  /** Channel can set thumbnails/comments through another channel's Cloud project when its own quota runs out. */
  hasBackup?: boolean;
  /** Backup login expired (Google revoked its refresh token); needs a reconnect. */
  backupExpired?: boolean;
  backupClientOf?: string;
  isBackupProvider?: boolean;
  cloudProject?: string;
  pendingThumbnails?: number;
  pendingUploads?: number;
  uploadResumeAt?: number;
  wrongChannelLogin?: boolean;
  loginChannelTitle?: string;
}

export interface YouTubeUploadParams {
  channelIdOrAlias: string;
  videoBlob: Blob;
  thumbnailBlob?: Blob;
  title: string;
  description: string;
  amazonUrl?: string;
  pinnedComment?: string;
  tags?: string[];
  privacyStatus?: 'public' | 'unlisted' | 'private';
  allowDuplicate?: boolean;
  onProgress?: (progress: number) => void;
  /** 'long' or 'short': each has its own daily cap and publish slots on the server. */
  videoKind?: 'long' | 'short';
  /** Amazon ASIN: the same product never goes to two channels within the repeat window. */
  asin?: string;
  /** YouTube category id (28 Science & Technology, 26 Howto & Style). */
  categoryId?: string;
  /** Niche playlist on the channel (created on first use). */
  playlistTitle?: string;
  /** Product facts for the server's channel-filter check (the server refuses off-niche uploads). */
  productTitle?: string;
  productPrice?: string;
  productBreadcrumb?: string[];
  /** Buying guides: every product in the video. */
  guideProducts?: { title: string; price?: string; breadcrumb?: string[] }[];
}

export interface YouTubeUploadResult {
  success: boolean;
  videoId?: string;
  videoUrl?: string;
  error?: string;
  isQuotaExceeded?: boolean;
  /** Channel was paused (YouTube upload limit / safety cap); the server saved the video and uploads it later. */
  queued?: boolean;
  resumeAt?: number;
  channelName?: string;
  /** Scheduled public time (ISO) when the server uploaded it private + publishAt. */
  publishAt?: string;
  /** Not uploaded on purpose: paused channel, or product already on another channel. */
  skipped?: boolean;
  gadgetLensSync?: {
    success: boolean;
    message: string;
    data?: any;
  } | null;
}

/**
 * Fetch all configured YouTube channels and their current upload status / quota.
 */
export async function fetchYouTubeChannels(forceCheck = false): Promise<YouTubeChannelConfig[]> {
  try {
    const url = forceCheck ? '/api/youtube/channels?forceCheck=true' : '/api/youtube/channels';
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.channels || [];
  } catch (err) {
    console.warn('Failed to fetch YouTube channels:', err);
    return [];
  }
}

/**
 * Fetch 1-click Google OAuth URL to authorize a YouTube channel.
 */
export async function fetchChannelAuthUrl(channelId: string): Promise<{ authUrl: string }> {
  const res = await fetch(`/api/youtube/auth-url?channelId=${encodeURIComponent(channelId)}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!data.success || !data.authUrl) throw new Error(data.error || 'Failed to get auth URL');
  return { authUrl: data.authUrl };
}

/**
 * Disconnect a YouTube channel (clear OAuth tokens).
 */
export async function disconnectYouTubeChannel(channelId: string): Promise<boolean> {
  const res = await fetch('/api/youtube/disconnect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelId }),
  });
  const data = await res.json();
  return Boolean(data.success);
}

/**
 * Manually update channel keys/tokens.
 */
export async function saveChannelCredentials(channelId: string, payload: { clientId?: string; clientSecret?: string; refreshToken?: string }): Promise<boolean> {
  const res = await fetch('/api/youtube/save-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelId, ...payload }),
  });
  const data = await res.json();
  return Boolean(data.success);
}

/** Would uploading this product to this channel repeat an earlier upload (20-day rule)? Checked before rendering. */
export async function checkProductRepeat(channelId: string, asinOrUrl: string, kind: 'long' | 'short' = 'long'): Promise<{ repeat: boolean; message?: string; channelName?: string; freeOn?: string }> {
  try {
    const isAsin = /^[A-Z0-9]{10}$/i.test(asinOrUrl.trim());
    const qs = new URLSearchParams({ channelId, kind, ...(isAsin ? { asin: asinOrUrl.trim() } : { url: asinOrUrl }) });
    const res = await fetch(`/api/youtube/product-repeat?${qs.toString()}`);
    if (res.ok) return await res.json();
  } catch (_) {}
  return { repeat: false }; // server unreachable: the upload step still enforces the rule
}

/** Channel product filters (falls back to the built-in defaults if the server is unreachable). */
export async function fetchChannelFilters(): Promise<ChannelFilterMap> {
  try {
    const res = await fetch('/api/channel-filters');
    if (res.ok) {
      const j = await res.json();
      if (j?.filters) return normalizeChannelFilters(j.filters);
    }
  } catch (_) {}
  return normalizeChannelFilters(null);
}

/**
 * Upload a generated video blob directly to YouTube.
 */
export async function uploadVideoToYouTube(params: YouTubeUploadParams, retriesLeft = 0): Promise<YouTubeUploadResult> {
  const { channelIdOrAlias, videoBlob, thumbnailBlob, title, description, amazonUrl, pinnedComment, tags = [], privacyStatus = 'public', allowDuplicate, onProgress, videoKind, asin, categoryId, playlistTitle } = params;

  const doUpload = (): Promise<YouTubeUploadResult> => {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      const formData = new FormData();

      const isWebm = (videoBlob.type && videoBlob.type.includes('webm')) || false;
      const mime = isWebm ? 'video/webm' : 'video/mp4';
      const ext = isWebm ? 'webm' : 'mp4';
      // Guarantee explicit video MIME type so FormData multipart boundary never defaults to text/plain
      const cleanVideoBlob = (videoBlob.type && videoBlob.type.startsWith('video/'))
        ? videoBlob
        : new Blob([videoBlob], { type: mime });

      formData.append('video', cleanVideoBlob, `video.${ext}`);
      if (thumbnailBlob) {
        formData.append('thumbnail', thumbnailBlob, 'thumbnail.jpg');
      }
      formData.append('channelId', channelIdOrAlias);
      formData.append('title', title);
      formData.append('description', description);
      if (amazonUrl) {
        formData.append('amazonUrl', amazonUrl);
      }
      if (pinnedComment) {
        formData.append('pinnedComment', pinnedComment);
      }
      if (allowDuplicate !== undefined) {
        formData.append('allowDuplicate', allowDuplicate ? 'true' : 'false');
      }
      formData.append('tags', JSON.stringify(tags));
      formData.append('privacyStatus', privacyStatus);
      if (videoKind) formData.append('videoKind', videoKind);
      if (asin) formData.append('asin', asin);
      if (categoryId) formData.append('categoryId', categoryId);
      if (playlistTitle) formData.append('playlistTitle', playlistTitle);
      if (params.productTitle) formData.append('productTitle', params.productTitle);
      if (params.productPrice) formData.append('productPrice', params.productPrice);
      if (params.productBreadcrumb?.length) formData.append('productBreadcrumb', JSON.stringify(params.productBreadcrumb));
      if (params.guideProducts?.length) formData.append('guideProducts', JSON.stringify(params.guideProducts));

      // Set generous 30-minute timeout for large video uploads
      xhr.timeout = 30 * 60 * 1000;

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && onProgress) {
          const percent = Math.round((event.loaded / event.total) * 100);
          onProgress(percent);
        }
      };

      xhr.onload = () => {
        try {
          const json = JSON.parse(xhr.responseText);
          const isQuota = Boolean(json.isQuotaExceeded || json.error?.includes('uploadLimitExceeded') || json.error?.includes('daily upload limit') || json.error?.includes('exceeded the number of videos'));
          if (xhr.status >= 200 && xhr.status < 300 && json.success) {
            resolve({
              success: true,
              videoId: json.videoId,
              videoUrl: json.videoUrl || `https://youtu.be/${json.videoId}`,
              channelName: json.channelName,
              gadgetLensSync: json.gadgetLensSync,
              publishAt: json.publishAt,
            });
          } else {
            resolve({
              success: false,
              error: json.error || `Upload failed with status ${xhr.status}`,
              isQuotaExceeded: isQuota,
              queued: Boolean(json.queued),
              resumeAt: json.resumeAt,
              skipped: Boolean(json.paused || json.productRepeat),
              channelName: json.channelName,
            });
          }
        } catch (err: any) {
          resolve({
            success: false,
            error: `Failed to parse response: ${xhr.responseText.substring(0, 100)}`,
          });
        }
      };

      xhr.onerror = () => {
        resolve({
          success: false,
          error: 'Network error during video upload to YouTube',
        });
      };

      xhr.ontimeout = () => {
        resolve({
          success: false,
          error: 'Upload request timed out after 30 minutes',
        });
      };

      xhr.onabort = () => {
        resolve({
          success: false,
          error: 'Upload request was aborted',
        });
      };

      xhr.open('POST', '/api/youtube/upload');
      xhr.send(formData);
    });
  };

  const res = await doUpload();

  // If initial attempt failed with a network or request aborted error, auto-retry once after 2 seconds (skip if daily quota exceeded)
  if (!res.success && retriesLeft > 0 && !res.isQuotaExceeded && (res.error?.includes('Network error') || res.error?.includes('aborted') || res.error?.includes('500'))) {
    console.warn(`[YouTube API Upload] Initial attempt failed (${res.error}), retrying upload in 2s...`);
    await new Promise((r) => setTimeout(r, 2000));
    return uploadVideoToYouTube(params, retriesLeft - 1);
  }

  return res;
}
