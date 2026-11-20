import React, { useEffect, useState } from 'react';
import { BarChart3, RefreshCw, ChevronDown, ChevronRight } from 'lucide-react';

/**
 * Focus-plan feedback loop: per channel, views / retention / click-through for the last 28 days,
 * best and worst videos, averages by video type, and the plan's checkpoint tips.
 * Data comes from GET /api/youtube/analytics (refreshed by the server every 12 hours).
 */
type TypeStat = { count: number; avgViews: number; avgViewPct?: number; avgCtr?: number };
type Video = { videoId: string; title: string; kind: string; videoType: string; views: number; avgViewPct?: number; ctr?: number };
type ChannelReport = {
  name: string;
  source: string;
  error?: string;
  summary: {
    totalViews28d: number;
    subsGained28d: number;
    recentLongCount: number;
    recentLongAvgViews: number;
    byType: Record<string, TypeStat>;
    top: Video[];
    bottom: Video[];
    tips: string[];
  };
};

const TYPE_LABEL: Record<string, string> = {
  'long:review': 'Reviews', 'long:guide': 'Buying guides', 'long:comparison': 'Comparisons',
  'short:review': 'Shorts', 'short:guide': 'Shorts (guide)', 'short:comparison': 'Shorts (vs)',
};

export default function ChannelAnalyticsPanel() {
  const [data, setData] = useState<{ updatedAt?: string; channels: Record<string, ChannelReport> } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);

  const load = async (refresh = false) => {
    setLoading(true);
    setError('');
    try {
      const r = await fetch(`/api/youtube/analytics${refresh ? '?refresh=1' : ''}`);
      const j = await r.json();
      if (!j.success) throw new Error(j.error || 'Could not load analytics');
      setData(j);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (open && !data) load(false); }, [open]);

  const entries = Object.entries(data?.channels || {}) as [string, ChannelReport][];
  return (
    <div className="mb-3 rounded-xl border border-zinc-700/60 bg-zinc-900/70">
      <div className="flex items-center justify-between px-3 py-2">
        <button onClick={() => setOpen(o => !o)} className="flex items-center gap-2 text-xs font-bold text-zinc-100">
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <BarChart3 size={14} className="text-sky-400" />
          Channel analytics (last 28 days)
          {data?.updatedAt && <span className="font-normal text-zinc-500">updated {new Date(data.updatedAt).toLocaleString()}</span>}
        </button>
        {open && (
          <button onClick={() => load(true)} disabled={loading} className="flex items-center gap-1 px-2 py-1 text-[11px] rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-200 disabled:opacity-50">
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> {loading ? 'Loading...' : 'Refresh now'}
          </button>
        )}
      </div>
      {open && (
        <div className="px-3 pb-3 space-y-3">
          {error && <div className="text-xs text-rose-400">{error}</div>}
          {!error && entries.length === 0 && !loading && <div className="text-xs text-zinc-400">No data yet. Click "Refresh now".</div>}
          {entries.map(([id, ch]) => (
            <div key={id} className="rounded-lg border border-zinc-800 bg-zinc-950/50 p-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-xs font-bold text-zinc-100">{ch.name}</span>
                <span className="text-[11px] text-zinc-400">
                  {ch.summary.totalViews28d.toLocaleString()} views · +{ch.summary.subsGained28d} subs · last 14 days: {ch.summary.recentLongCount} long videos, avg {ch.summary.recentLongAvgViews} views
                </span>
              </div>
              {ch.error && <div className="mt-1 text-[11px] text-amber-400">{ch.error}</div>}
              <div className="mt-2 flex flex-wrap gap-2">
                {(Object.entries(ch.summary.byType) as [string, TypeStat][]).map(([k, t]) => (
                  <span key={k} className="text-[11px] px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-300">
                    {TYPE_LABEL[k] || k}: {t.count} · avg {t.avgViews} views{t.avgViewPct !== undefined ? ` · ${t.avgViewPct}% watched` : ''}{t.avgCtr !== undefined ? ` · ${t.avgCtr}% CTR` : ''}
                  </span>
                ))}
              </div>
              {ch.summary.tips.length > 0 && (
                <ul className="mt-2 list-disc pl-4 text-[11px] text-sky-300 space-y-0.5">
                  {ch.summary.tips.map((t, i) => <li key={i}>{t}</li>)}
                </ul>
              )}
              <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
                <div>
                  <div className="font-semibold text-emerald-400">Best videos (make follow-ups on these topics)</div>
                  {ch.summary.top.map(v => (
                    <a key={v.videoId} href={`https://youtu.be/${v.videoId}`} target="_blank" rel="noreferrer" className="block truncate text-zinc-300 hover:text-white">
                      {v.views} · {v.title}
                    </a>
                  ))}
                </div>
                <div>
                  <div className="font-semibold text-rose-400">Weakest long videos (older than 7 days)</div>
                  {ch.summary.bottom.map(v => (
                    <a key={v.videoId} href={`https://youtu.be/${v.videoId}`} target="_blank" rel="noreferrer" className="block truncate text-zinc-400 hover:text-white">
                      {v.views} · {v.title}
                    </a>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
