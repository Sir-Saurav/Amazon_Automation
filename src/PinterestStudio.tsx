import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, Loader2, Calendar, Send, Trash2, RefreshCw, Link2, Search, Wand2, BarChart3, Palette, CheckCircle2, AlertTriangle, Download, Play, Pause, Plus, Heart, Clock, ExternalLink, Image as ImageIcon, Film, Youtube } from 'lucide-react';

// ── types mirrored from src/pinterest (kept loose on purpose) ────────────────────────────────
interface PinCopy { title: string; description: string; altText: string; keywords: string[] }
interface QueueItem {
  id: string; packId: string; kind: 'video' | 'image' | 'save'; template: string; title: string; description: string; boardKey: string;
  scheduledAt: string; status: string; error?: string; pinId?: string; sandbox?: boolean; remoteUrl?: string; stats?: Record<string, number>;
  productName?: string; boardName?: string; fileRel?: string | null; coverRel?: string | null;
}
interface Asset { id: string; kind: 'video' | 'image'; template: string; file: string; cover?: string; seconds?: number; copyIndex: number; boardKey: string; queueId?: string; queue?: QueueItem | null }
interface Pack {
  id: string; asin?: string; shortName: string; productType: string; sourceTitle: string; link: string; url: string; palette: string; createdAt: string;
  hooks: string[]; details: { headline: string; sub: string; factIds: string[] }[]; styling: { occasion: string; line: string }[]; endLine: string;
  pins: PinCopy[]; boards: string[]; facts: { id: string; text: string; kind: string }[]; warnings: string[]; source: string; assets: Asset[]; imageCount: number;
}
interface Status {
  brand: { name: string; tagline: string }; profileKit: { displayName: string; usernameIdeas: string[]; bio: string; category: string }; disclosure: string;
  guard: { paused: boolean; pausedUntil: string | null; pauseKind: string | null; pauseReason: string | null; failuresLastHour: number; sentLast24h: number; plannedNext24h: number; safeDailyCap: number; zernioDailyCap: number; account: { ok: boolean; canPost: boolean; needsReconnect: boolean; cooldownUntil?: string; issues: string[]; checkedAt: string } | null };
  publisher: 'zernio' | 'pinterest'; ready: boolean; zernio: { hasKey: boolean; accountId?: string; username?: string; displayName?: string };
  connected: boolean; sandbox: boolean; user: any; hasAppCreds: boolean; appId: string; redirectUri: string; scopes: string[];
  settings: any; capToday: number; gapMinutes?: number; queue: { scheduled: number; published: number; failed: number }; musicFiles: string[]; musicDir: string;
  themes: { key: string; label: string; daysToPeak: number; urgency: number; keywords: string[]; searches: string[] }[];
  videoTemplates: Record<string, { label: string; blurb: string }>; imageTemplates: Record<string, { label: string }>;
  voices: { id: string; label: string; default?: boolean }[];
  boards: { key: string; name: string; description: string }[]; boardMap: Record<string, { id: string; name: string; sandbox: boolean }>;
}
interface Job { id: string; status: 'running' | 'done' | 'error'; step: string; pct: number; log: string[]; packId?: string; error?: string }

// Two Pinterest accounts share this studio: BelleBliss (fashion, /api/pinterest) and Gadget Space (tech, /api/gadget-pins).
type BrandKey = 'bellebliss' | 'gadgetspace';
let BRAND: BrandKey = 'bellebliss';
const isGadget = () => BRAND === 'gadgetspace';
const apiBase = () => (isGadget() ? '/api/gadget-pins' : '/api/pinterest');
const fileUrl = (rel?: string | null, download = false) => (rel ? `${apiBase()}/file?p=${encodeURIComponent(rel)}${download ? '&download=1' : ''}` : '');

async function api<T = any>(url: string, opts: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = opts;
  if (url.startsWith('/api/pinterest/')) url = apiBase() + url.slice('/api/pinterest'.length);
  const r = await fetch(url, { ...rest, headers: { 'Content-Type': 'application/json', ...(rest.headers || {}) }, body: json !== undefined ? JSON.stringify(json) : rest.body });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error || `HTTP ${r.status}`);
  return data as T;
}

type Tab = 'create' | 'library' | 'queue' | 'youtube' | 'discover' | 'brand' | 'insights';

const card = 'bg-white/[0.04] border border-white/10 rounded-2xl';
const btn = 'inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
const btnRose = `${btn} bg-rose-500 hover:bg-rose-400 text-white`;
const btnGhost = `${btn} bg-white/5 hover:bg-white/10 text-zinc-200 border border-white/10`;
const input = 'w-full px-3 py-2 bg-black/30 border border-white/10 rounded-xl text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-rose-400/60';

function fmtWhen(iso: string) {
  const d = new Date(iso);
  const local = d.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const et = d.toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
  return `${local} (${et} ET)`;
}

const BRANDS: { key: BrandKey; label: string; sub: string }[] = [
  { key: 'bellebliss', label: 'BelleBliss Fashions', sub: "Women's fashion" },
  { key: 'gadgetspace', label: 'Gadget Space', sub: 'Tech & gadgets' },
];

export default function PinterestStudio() {
  const [brand, setBrand] = useState<BrandKey>(() => (typeof localStorage !== 'undefined' && localStorage.getItem('pinterestBrand') === 'gadgetspace' ? 'gadgetspace' : 'bellebliss'));
  BRAND = brand;
  const pick = (b: BrandKey) => { BRAND = b; localStorage.setItem('pinterestBrand', b); setBrand(b); };
  return (
    <div>
      <div className="max-w-6xl mx-auto px-4 pt-6 flex gap-2">
        {BRANDS.map((b) => (
          <button key={b.key} onClick={() => pick(b.key)} className={`px-4 py-2 rounded-xl border text-sm text-left ${brand === b.key ? (b.key === 'gadgetspace' ? 'border-cyan-400/60 bg-cyan-500/10 text-cyan-100' : 'border-rose-400/60 bg-rose-500/10 text-rose-100') : 'border-white/10 text-zinc-400 hover:text-white'}`}>
            <div className="font-medium">{b.label}</div><div className="text-[11px] opacity-70">{b.sub}</div>
          </button>
        ))}
      </div>
      <StudioInner key={brand} />
    </div>
  );
}

function StudioInner() {
  const [tab, setTab] = useState<Tab>('create');
  const [status, setStatus] = useState<Status | null>(null);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);

  const refresh = useCallback(async () => {
    try {
      const [s, p, q] = await Promise.all([api<Status>('/api/pinterest/status'), api<{ packs: Pack[] }>('/api/pinterest/packs'), api<{ items: QueueItem[] }>('/api/pinterest/queue')]);
      setStatus(s); setPacks(p.packs); setQueue(q.items);
    } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  // Poll running jobs.
  useEffect(() => {
    if (!jobs.some((j) => j.status === 'running')) return;
    const t = setInterval(async () => {
      const next = await Promise.all(jobs.map((j) => (j.status === 'running' ? api<Job>(`/api/pinterest/jobs/${j.id}`).catch(() => j) : Promise.resolve(j))));
      setJobs(next);
      if (next.some((j, i) => j.status !== 'running' && jobs[i].status === 'running')) refresh();
    }, 1500);
    return () => clearInterval(t);
  }, [jobs, refresh]);

  const startCreate = async (url: string, opts: { videoTemplates?: string[]; imageTemplates?: string[]; autoSchedule?: boolean } = {}) => {
    setError(null);
    try {
      const { jobId } = await api<{ jobId: string }>('/api/pinterest/create', { method: 'POST', json: { url, ...opts } });
      setJobs((js) => [{ id: jobId, status: 'running', step: 'Starting…', pct: 0, log: [] }, ...js]);
    } catch (e: any) { setError(e.message); }
  };

  const tabs: { key: Tab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { key: 'create', label: 'Create', icon: <Wand2 size={15} /> },
    { key: 'library', label: 'Library', icon: <ImageIcon size={15} />, badge: packs.length },
    { key: 'queue', label: 'Schedule', icon: <Calendar size={15} />, badge: status?.queue.scheduled },
    ...(isGadget() ? [] : [{ key: 'youtube' as Tab, label: 'YouTube Shorts', icon: <Youtube size={15} /> }]),
    { key: 'discover', label: 'Find products', icon: <Search size={15} /> },
    { key: 'brand', label: 'Connect & brand', icon: <Palette size={15} /> },
    { key: 'insights', label: 'Insights', icon: <BarChart3 size={15} /> },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 text-zinc-100">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <div className="text-[11px] tracking-[0.35em] uppercase text-rose-300/80 font-medium">Pinterest studio</div>
          {isGadget()
            ? <><h2 className="text-3xl font-semibold tracking-tight">Gadget <span className="text-cyan-300">Space</span></h2>
              <p className="text-sm text-zinc-400 mt-1">Studio-cut tech pins (video + image) with real specs from the listing, SEO titles per board, scheduled at the best times.</p></>
            : <><h2 className="text-3xl font-semibold tracking-tight" style={{ fontFamily: 'Georgia, serif' }}>BelleBliss <span className="italic text-rose-300">Fashions</span></h2>
              <p className="text-sm text-zinc-400 mt-1">Editorial video &amp; image pins for women's fashion, written from the real listing, scheduled at the best times.</p></>}
        </div>
        {status && (
          <div className="flex items-center gap-2 text-xs">
            <span className={`px-3 py-1.5 rounded-full border ${status.ready ? 'border-emerald-400/40 text-emerald-300 bg-emerald-400/10' : 'border-amber-400/40 text-amber-300 bg-amber-400/10'}`}>
              {status.ready
                ? status.publisher === 'zernio' ? `Zernio → Pinterest${status.zernio.username ? ` · @${status.zernio.username}` : ''}` : `Pinterest API${status.user?.username ? ` · @${status.user.username}` : ''}`
                : 'Not connected yet'}
            </span>
            {status.ready && status.publisher === 'pinterest' && status.sandbox && <span className="px-3 py-1.5 rounded-full border border-sky-400/40 text-sky-300 bg-sky-400/10">Sandbox (trial access)</span>}
            <span className={`px-3 py-1.5 rounded-full border ${status.settings.autopublish ? 'border-rose-400/40 text-rose-300 bg-rose-400/10' : 'border-white/10 text-zinc-400'}`}>
              Auto-publish {status.settings.autopublish ? 'on' : 'off'} · {status.capToday}/day
            </span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1 p-1 bg-white/5 border border-white/10 rounded-xl mb-6 w-fit">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)} className={`px-3 py-1.5 rounded-lg text-sm flex items-center gap-2 ${tab === t.key ? 'bg-rose-500/20 text-rose-100' : 'text-zinc-400 hover:text-white'}`}>
            {t.icon}{t.label}{t.badge ? <span className="text-[10px] bg-white/10 rounded-full px-1.5">{t.badge}</span> : null}
          </button>
        ))}
      </div>

      {error && <div className="mb-4 p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-red-200 text-sm flex gap-2"><AlertTriangle size={16} className="shrink-0 mt-0.5" />{error}<button className="ml-auto text-red-300" onClick={() => setError(null)}>×</button></div>}
      {notice && <div className="mb-4 p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-200 text-sm flex gap-2"><CheckCircle2 size={16} className="shrink-0 mt-0.5" />{notice}<button className="ml-auto" onClick={() => setNotice(null)}>×</button></div>}

      <JobsPanel jobs={jobs} onOpen={() => setTab('library')} onDismiss={(id) => setJobs((js) => js.filter((j) => j.id !== id))} />

      {status && tab === 'create' && <CreateTab status={status} onCreate={startCreate} />}
      {status && tab === 'library' && <LibraryTab status={status} packs={packs} refresh={refresh} setError={setError} setNotice={setNotice} setJobs={setJobs} />}
      {status && tab === 'queue' && <QueueTab status={status} queue={queue} refresh={refresh} setError={setError} setNotice={setNotice} />}
      {status && tab === 'youtube' && <YouTubeTab status={status} setError={setError} setNotice={setNotice} />}
      {status && tab === 'discover' &&<DiscoverTab status={status} onCreate={(url) => { startCreate(url, { autoSchedule: false }); setNotice('Started — follow progress above, designs land in Library.'); }} setError={setError} setNotice={setNotice} />}
      {status && tab === 'brand' && <BrandTab status={status} refresh={refresh} setError={setError} setNotice={setNotice} />}
      {status && tab === 'insights' && <InsightsTab status={status} setError={setError} />}
      {!status && !error && <div className="flex items-center gap-2 text-zinc-400"><Loader2 className="animate-spin" size={16} /> Loading studio…</div>}
    </div>
  );
}

function JobsPanel({ jobs, onOpen, onDismiss }: { jobs: Job[]; onOpen: () => void; onDismiss: (id: string) => void }) {
  if (!jobs.length) return null;
  return (
    <div className="space-y-2 mb-6">
      {jobs.map((j) => (
        <div key={j.id} className={`${card} p-4`}>
          <div className="flex items-center gap-3 text-sm">
            {j.status === 'running' ? <Loader2 size={16} className="animate-spin text-rose-300" /> : j.status === 'done' ? <CheckCircle2 size={16} className="text-emerald-400" /> : <AlertTriangle size={16} className="text-red-400" />}
            <span className="flex-1">{j.status === 'error' ? j.error : j.step}</span>
            {j.status === 'done' && <button className="text-rose-300 hover:text-rose-200" onClick={onOpen}>Open in Library →</button>}
            {j.status !== 'running' && <button className="text-zinc-500 hover:text-white" onClick={() => onDismiss(j.id)}>×</button>}
          </div>
          {j.status === 'running' && <div className="mt-3 h-1.5 bg-white/10 rounded-full overflow-hidden"><div className="h-full bg-gradient-to-r from-rose-400 to-amber-300 transition-all" style={{ width: `${j.pct}%` }} /></div>}
        </div>
      ))}
    </div>
  );
}

// ── Create ──────────────────────────────────────────────────────────────────────────────────
function CreateTab({ status, onCreate }: { status: Status; onCreate: (url: string, o: any) => void }) {
  const [urls, setUrls] = useState('');
  const [vts, setVts] = useState<string[]>([]);
  const [its, setIts] = useState<string[]>([]);
  const [autoSchedule, setAutoSchedule] = useState(false);
  const toggle = (arr: string[], set: (v: string[]) => void, k: string) => set(arr.includes(k) ? arr.filter((x) => x !== k) : [...arr, k]);
  const list = urls.split(/[\s,]+/).filter((u) => /amazon\.|amzn\.|a\.co/i.test(u));
  return (
    <div className="grid lg:grid-cols-[1.4fr_1fr] gap-6">
      <div className={`${card} p-6 space-y-5`}>
        <div>
          <label className="text-sm font-medium">{isGadget() ? 'Amazon tech product links' : 'Amazon fashion links'}</label>
          <p className="text-xs text-zinc-500 mb-2">One per line. Each product becomes several fresh pins (different design, title and board each).</p>
          <textarea className={`${input} h-28 font-mono`} placeholder="https://www.amazon.com/dp/B0..." value={urls} onChange={(e) => setUrls(e.target.value)} />
        </div>
        <div>
          <div className="text-sm font-medium mb-2 flex items-center gap-2"><Film size={14} /> Video designs <span className="text-xs text-zinc-500 font-normal">(none selected = auto-pick {status.settings.defaultVideoTemplates}, weighted by what performs)</span></div>
          <div className="grid sm:grid-cols-2 gap-2">
            {Object.entries(status.videoTemplates).map(([k, t]) => (
              <button key={k} onClick={() => toggle(vts, setVts, k)} className={`text-left p-3 rounded-xl border transition-colors ${vts.includes(k) ? 'border-rose-400/60 bg-rose-500/10' : 'border-white/10 hover:border-white/20'}`}>
                <div className="text-sm font-medium">{t.label}</div><div className="text-xs text-zinc-400 mt-0.5">{t.blurb}</div>
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="text-sm font-medium mb-2 flex items-center gap-2"><ImageIcon size={14} /> Static pin designs <span className="text-xs text-zinc-500 font-normal">(static pins drive most outbound clicks)</span></div>
          <div className="flex flex-wrap gap-2">
            {Object.entries(status.imageTemplates).map(([k, t]) => (
              <button key={k} onClick={() => toggle(its, setIts, k)} className={`px-3 py-1.5 rounded-lg border text-sm ${its.includes(k) ? 'border-rose-400/60 bg-rose-500/10' : 'border-white/10 hover:border-white/20'}`}>{t.label}</button>
            ))}
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={autoSchedule} onChange={(e) => setAutoSchedule(e.target.checked)} /> Schedule automatically at the next best time slots</label>
        <button className={btnRose} disabled={!list.length} onClick={() => { list.forEach((u) => onCreate(u, { videoTemplates: vts, imageTemplates: its, autoSchedule })); setUrls(''); }}>
          <Sparkles size={16} /> Create {list.length > 1 ? `${list.length} products` : 'pins'}
        </button>
      </div>
      <div className="space-y-4">
        <VideoSoulCard status={status} />
        <div className={`${card} p-5`}>
          <div className="text-sm font-medium mb-3 flex items-center gap-2"><Calendar size={14} /> What to pin right now</div>
          <p className="text-xs text-zinc-400 mb-3">Pinterest users plan 45–90 days ahead. These seasons are rising in search now:</p>
          <div className="space-y-2">
            {status.themes.map((t) => (
              <div key={t.key} className="flex items-center gap-3 text-sm">
                <div className="w-16 h-1.5 bg-white/10 rounded-full overflow-hidden"><div className="h-full bg-rose-400" style={{ width: `${Math.round(t.urgency * 100)}%` }} /></div>
                <span className="flex-1">{t.label}</span>
                <span className="text-xs text-zinc-500">{t.daysToPeak >= 0 ? `peaks in ${t.daysToPeak}d` : 'last days'}</span>
              </div>
            ))}
          </div>
        </div>
        <div className={`${card} p-5 text-xs text-zinc-400 space-y-2`}>
          <div className="text-sm font-medium text-zinc-200">How each pin is made</div>
          <p>1. The listing is read; fabric, fit, features and buyer quotes become a fact list.</p>
          <p>2. AI writes hooks, overlays and 4 SEO title/description variants. Code drops any line with a fabric, feature or number not in the listing, any price, and banned words.</p>
          <p>3. Videos are rendered frame by frame at 1080×1920 (12–15 s, hook on the first frame, text inside the 2:3 safe area). White-background photos get the blush-paper treatment.</p>
          <p>4. Each design goes to a different board on a different day.</p>
          {!status.musicFiles.length && <p className="text-amber-300/90">No music yet: drop royalty-free tracks into <code className="text-amber-200">channel_assets/bellebliss/music</code>. Until then, videos have a silent track (most Pinterest viewers watch muted anyway).</p>}
        </div>
      </div>
    </div>
  );
}

function VideoSoulCard({ status }: { status: Status }) {
  const [st, setSt] = useState(status.settings);
  const [busy, setBusy] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const save = async (patch: any) => {
    const next = { ...st, ...patch };
    setSt(next);
    try { await api('/api/pinterest/settings', { method: 'POST', json: patch }); } catch (e: any) { setErr(e.message); }
  };
  const preview = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await api<{ file: string }>('/api/pinterest/voice/preview', { method: 'POST', json: { voice: st.voice } });
      setPreviewUrl(`${fileUrl(r.file)}&t=${Date.now()}`);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const Toggle = ({ k, label, hint }: { k: string; label: string; hint?: string }) => (
    <label className="flex items-start gap-2 text-sm cursor-pointer">
      <input type="checkbox" className="mt-1" checked={!!st[k]} onChange={(e) => save({ [k]: e.target.checked })} />
      <span>{label}{hint && <span className="block text-[11px] text-zinc-500">{hint}</span>}</span>
    </label>
  );
  return (
    <div className={`${card} p-5 space-y-3`}>
      <div className="text-sm font-medium flex items-center gap-2"><Heart size={14} className="text-rose-300" /> Voice, QR &amp; feel</div>
      <Toggle k="voiceEnabled" label="Female voiceover" hint="Warm narration timed to each scene. Videos run about 15–20 s." />
      {st.voiceEnabled && (
        <div className="flex gap-2 items-center">
          <select className={input} value={st.voice} onChange={(e) => { save({ voice: e.target.value }); setPreviewUrl(null); }}>
            {status.voices.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
          </select>
          <button className={btnGhost} disabled={busy} onClick={preview}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} Hear</button>
        </div>
      )}
      {previewUrl && <audio src={previewUrl} controls autoPlay className="w-full h-9" />}
      <Toggle k="captions" label="Captions of the voice" hint="Most people scroll Pinterest with the sound off." />
      <Toggle k="qrCode" label="Cute QR code on the end card" hint="Scans straight to your tagged Amazon link (no redirect pages)." />
      <Toggle k="linkInDescription" label="Write the shop link in the description too" hint="The pin's own link button is always your affiliate link." />
      <Toggle k="musicBed" label="Soft background music" hint="A calm generated music bed under the voice (used when your music folder is empty; your own tracks always win)." />
      <Toggle k="useClips" label="Use real clips from the listing's video" hint="Real fabric movement looks far less AI-made. Note: these clips belong to the seller or creator who made them." />
      {err && <div className="text-xs text-red-300">{err}</div>}
    </div>
  );
}

// ── Library ─────────────────────────────────────────────────────────────────────────────────
function LibraryTab({ status, packs, refresh, setError, setNotice, setJobs }: { status: Status; packs: Pack[]; refresh: () => void; setError: (s: string | null) => void; setNotice: (s: string | null) => void; setJobs: React.Dispatch<React.SetStateAction<Job[]>> }) {
  const [openId, setOpenId] = useState<string | null>(packs[0]?.id || null);
  const open = packs.find((p) => p.id === openId) || null;
  if (!packs.length) return <div className={`${card} p-10 text-center text-zinc-400`}>No products yet. Paste an Amazon link in <b>Create</b> or pick one in <b>Find products</b>.</div>;
  return (
    <div className="grid lg:grid-cols-[260px_1fr] gap-6">
      <div className="space-y-2 max-h-[75vh] overflow-y-auto pr-1">
        {packs.map((p) => {
          const thumb = p.assets.find((a) => a.kind === 'image')?.file || p.assets.find((a) => a.cover)?.cover;
          return (
            <button key={p.id} onClick={() => setOpenId(p.id)} className={`w-full flex gap-3 p-2 rounded-xl border text-left ${openId === p.id ? 'border-rose-400/50 bg-rose-500/10' : 'border-white/10 hover:border-white/20'}`}>
              {thumb ? <img src={fileUrl(thumb)} className="w-12 h-16 object-cover rounded-lg" /> : <div className="w-12 h-16 bg-white/5 rounded-lg" />}
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{p.shortName}</div>
                <div className="text-xs text-zinc-500">{p.assets.length} designs · {p.assets.filter((a) => a.queueId).length} scheduled</div>
                <div className="text-[10px] text-zinc-600">{new Date(p.createdAt).toLocaleDateString()}</div>
              </div>
            </button>
          );
        })}
      </div>
      {open && <div key={open.id} className="min-w-0"><PackEditor status={status} pack={open} refresh={refresh} setError={setError} setNotice={setNotice} setJobs={setJobs} /></div>}
    </div>
  );
}

function PackEditor({ status, pack, refresh, setError, setNotice, setJobs }: { status: Status; pack: Pack; refresh: () => void; setError: (s: string | null) => void; setNotice: (s: string | null) => void; setJobs: React.Dispatch<React.SetStateAction<Job[]>> }) {
  const [pins, setPins] = useState<PinCopy[]>(pack.pins);
  const [saving, setSaving] = useState(false);
  const [showFacts, setShowFacts] = useState(false);
  const boardName = (k: string) => status.boards.find((b) => b.key === k)?.name || k;

  const save = async (extra: any = {}) => {
    setSaving(true);
    try { await api(`/api/pinterest/packs/${pack.id}`, { method: 'PUT', json: { pins, ...extra } }); refresh(); } catch (e: any) { setError(e.message); } finally { setSaving(false); }
  };
  const schedule = async (assetIds?: string[]) => {
    try {
      await save();
      const r = await api<{ items: QueueItem[] }>('/api/pinterest/schedule', { method: 'POST', json: { packId: pack.id, assetIds } });
      setNotice(r.items.length ? `Scheduled ${r.items.length} pin(s): ${r.items.map((i) => fmtWhen(i.scheduledAt)).join(', ')}` : 'Nothing new to schedule.');
      refresh();
    } catch (e: any) { setError(e.message); }
  };
  const render = async (kind: 'video' | 'image', template: string) => {
    try {
      const { jobId } = await api<{ jobId: string }>(`/api/pinterest/packs/${pack.id}/render`, { method: 'POST', json: { kind, template } });
      setJobs((js) => [{ id: jobId, status: 'running', step: `Rendering ${template} for ${pack.shortName}…`, pct: 0, log: [] }, ...js]);
    } catch (e: any) { setError(e.message); }
  };
  const removeAsset = async (id: string) => { await api(`/api/pinterest/packs/${pack.id}/assets/${id}`, { method: 'DELETE' }).catch((e) => setError(e.message)); refresh(); };
  const setAsset = async (id: string, patch: any) => { await api(`/api/pinterest/packs/${pack.id}`, { method: 'PUT', json: { assets: [{ id, ...patch }] } }).catch((e) => setError(e.message)); refresh(); };
  const removePack = async () => { if (!confirm(`Delete ${pack.shortName} and its files? Scheduled pins are removed too.`)) return; await api(`/api/pinterest/packs/${pack.id}`, { method: 'DELETE' }); refresh(); };

  return (
    <div className="space-y-5 min-w-0">
      <div className={`${card} p-5`}>
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex-1 min-w-0">
            <div className="text-xs uppercase tracking-[0.25em] text-rose-300/80">{pack.productType}</div>
            <h3 className="text-xl font-semibold" style={{ fontFamily: 'Georgia, serif' }}>{pack.shortName}</h3>
            <p className="text-xs text-zinc-500 truncate">{pack.sourceTitle}</p>
            <a href={pack.link} target="_blank" rel="noreferrer" className="text-xs text-rose-300 inline-flex items-center gap-1 mt-1"><Link2 size={12} />{pack.link}</a>
          </div>
          <div className="flex gap-2">
            <button className={btnRose} onClick={() => schedule()} disabled={pack.assets.every((a) => a.queueId)}><Calendar size={15} /> Schedule all</button>
            <button className={btnGhost} onClick={removePack}><Trash2 size={15} /></button>
          </div>
        </div>
        {pack.warnings.length > 0 && (
          <details className="mt-3 text-xs text-amber-200/90"><summary className="cursor-pointer">{pack.warnings.length} line(s) were dropped by the fact check — click to see</summary><ul className="mt-2 space-y-1 list-disc pl-5 text-amber-200/70">{pack.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></details>
        )}
        {pack.source === 'fallback' && <p className="mt-2 text-xs text-amber-300">AI was unavailable, so house-template copy was used. Review the titles before scheduling.</p>}
      </div>

      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {pack.assets.map((a) => (
          <div key={a.id} className={`${card} overflow-hidden`}>
            <div className="bg-black/40 flex justify-center">
              {a.kind === 'video'
                ? <video src={fileUrl(a.file)} poster={fileUrl(a.cover)} controls loop muted playsInline className="h-80 aspect-[9/16] object-cover" />
                : <img src={fileUrl(a.file)} className="h-80 aspect-[2/3] object-cover" />}
            </div>
            <div className="p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium text-sm">{a.kind === 'video' ? status.videoTemplates[a.template]?.label : status.imageTemplates[a.template]?.label}</span>
                {a.seconds && <span className="text-zinc-500">{a.seconds.toFixed(1)}s</span>}
              </div>
              <select className={input} value={a.boardKey} disabled={!!a.queueId} onChange={(e) => setAsset(a.id, { boardKey: e.target.value })}>
                {status.boards.map((b) => <option key={b.key} value={b.key}>{b.name}</option>)}
              </select>
              <select className={input} value={a.copyIndex} disabled={!!a.queueId} onChange={(e) => setAsset(a.id, { copyIndex: Number(e.target.value) })}>
                {pins.map((p, i) => <option key={i} value={i}>Copy {i + 1}: {p.title.slice(0, 48)}</option>)}
              </select>
              {a.queue ? (
                <div className={`flex items-center gap-1 ${a.queue.status === 'published' ? 'text-emerald-300' : a.queue.status === 'failed' ? 'text-red-300' : 'text-sky-300'}`}>
                  <Clock size={12} /> {a.queue.status === 'published' ? 'Published' : a.queue.status === 'failed' ? `Failed: ${a.queue.error}` : `${a.queue.status === 'remote' ? 'With Zernio' : 'Scheduled'} ${fmtWhen(a.queue.scheduledAt)}`} · {boardName(a.queue.boardKey)}
                </div>
              ) : (
                <div className="flex gap-2">
                  <button className={`${btnGhost} !px-2 !py-1 text-xs`} onClick={() => schedule([a.id])}><Calendar size={12} /> Schedule</button>
                  <a className={`${btnGhost} !px-2 !py-1 text-xs`} href={fileUrl(a.file, true)}><Download size={12} /></a>
                  <button className={`${btnGhost} !px-2 !py-1 text-xs ml-auto`} onClick={() => removeAsset(a.id)}><Trash2 size={12} /></button>
                </div>
              )}
            </div>
          </div>
        ))}
        <div className={`${card} p-4 flex flex-col gap-2 justify-center text-sm`}>
          <div className="text-zinc-400 text-xs mb-1">Add another fresh design</div>
          {Object.entries(status.videoTemplates).map(([k, t]) => <button key={k} className={`${btnGhost} justify-start`} onClick={() => render('video', k)}><Plus size={14} /><Film size={14} /> {t.label}</button>)}
          {Object.entries(status.imageTemplates).map(([k, t]) => <button key={k} className={`${btnGhost} justify-start`} onClick={() => render('image', k)}><Plus size={14} /><ImageIcon size={14} /> {t.label}</button>)}
        </div>
      </div>

      <div className={`${card} p-5 space-y-4`}>
        <div className="flex items-center justify-between">
          <div className="text-sm font-medium">Pin copy variants (SEO title · description · alt text)</div>
          <button className={btnGhost} onClick={() => save()} disabled={saving}>{saving ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Save copy</button>
        </div>
        {pins.map((p, i) => (
          <div key={i} className="space-y-2 border-t border-white/5 pt-3">
            <div className="flex items-center gap-2 text-xs text-zinc-500">Copy {i + 1} <span className={p.title.length > 100 ? 'text-red-400' : ''}>{p.title.length}/100</span></div>
            <input className={input} value={p.title} onChange={(e) => setPins(pins.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
            <textarea className={`${input} h-28`} value={p.description} onChange={(e) => setPins(pins.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} />
            <input className={`${input} text-xs`} value={p.altText} onChange={(e) => setPins(pins.map((x, j) => (j === i ? { ...x, altText: e.target.value } : x)))} />
            {p.keywords?.length > 0 && <div className="flex flex-wrap gap-1">{p.keywords.map((k) => <span key={k} className="text-[10px] px-2 py-0.5 rounded-full bg-white/5 text-zinc-400">{k}</span>)}</div>}
          </div>
        ))}
      </div>

      <div className={`${card} p-5 text-sm`}>
        <div className="grid md:grid-cols-3 gap-4">
          <div><div className="text-xs text-zinc-500 mb-1">Hooks</div>{pack.hooks.map((h, i) => <div key={i} className="italic" style={{ fontFamily: 'Georgia, serif' }}>“{h}”</div>)}</div>
          <div><div className="text-xs text-zinc-500 mb-1">{isGadget() ? 'Feature cards' : 'Detail overlays'}</div>{pack.details.map((d, i) => <div key={i}><b>{d.headline}</b> — <span className="text-zinc-400">{d.sub}</span> <span className="text-[10px] text-zinc-600">{d.factIds.join(',')}</span></div>)}</div>
          <div><div className="text-xs text-zinc-500 mb-1">{isGadget() ? 'Who it suits' : 'Styling'}</div>{(pack.styling || []).map((s, i) => <div key={i}><b>{s.occasion}</b>: <span className="text-zinc-400">{s.line}</span></div>)}</div>
        </div>
        <button className="text-xs text-rose-300 mt-3" onClick={() => setShowFacts(!showFacts)}>{showFacts ? 'Hide' : 'Show'} verified fact list ({pack.facts.length})</button>
        {showFacts && <ul className="mt-2 text-xs text-zinc-400 space-y-1">{pack.facts.map((f) => <li key={f.id}><span className="text-zinc-600">{f.id} [{f.kind}]</span> {f.text}</li>)}</ul>}
        <p className="text-[11px] text-zinc-600 mt-3">Overlay text is baked into the video. To change it, edit via the API/pack file and add a fresh design.</p>
      </div>
    </div>
  );
}

// ── Queue ───────────────────────────────────────────────────────────────────────────────────
function QueueTab({ status, queue, refresh, setError, setNotice }: { status: Status; queue: QueueItem[]; refresh: () => void; setError: (s: string | null) => void; setNotice: (s: string | null) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<'upcoming' | 'published' | 'failed'>('upcoming');
  const items = queue.filter((i) => (filter === 'upcoming' ? ['scheduled', 'publishing', 'paused', 'remote'].includes(i.status) : filter === 'failed' ? ['failed', 'skipped'].includes(i.status) : i.status === filter));
  const toggleAuto = async () => { await api('/api/pinterest/settings', { method: 'POST', json: { autopublish: !status.settings.autopublish } }).catch((e) => setError(e.message)); refresh(); };
  const publishNow = async (id: string) => {
    setBusy(id);
    try { await api(`/api/pinterest/queue/${id}/publish`, { method: 'POST' }); setNotice('Published.'); } catch (e: any) { setError(e.message); } finally { setBusy(null); refresh(); }
  };
  const patch = async (id: string, body: any) => { await api(`/api/pinterest/queue/${id}`, { method: 'PATCH', json: body }).catch((e) => setError(e.message)); refresh(); };
  const del = async (id: string) => { await api(`/api/pinterest/queue/${id}`, { method: 'DELETE' }).catch((e) => setError(e.message)); refresh(); };

  // Group by local day.
  const groups = useMemo(() => {
    const m = new Map<string, QueueItem[]>();
    for (const i of items) {
      const k = new Date(i.scheduledAt).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
      m.set(k, [...(m.get(k) || []), i]);
    }
    return Array.from(m.entries());
  }, [items]);

  return (
    <div className="space-y-5">
      <div className={`${card} p-5 flex flex-wrap items-center gap-4`}>
        <div className="flex-1 min-w-[240px]">
          <div className="text-sm font-medium">Auto-publish</div>
          <div className="text-xs text-zinc-400">When on, every scheduled pin goes out at its time. Today's cap: {status.capToday} new pins, one every {status.gapMinutes ?? status.settings.minGapMinutes} min ({status.settings.activeStart}–{status.settings.activeEnd}), times in {status.settings.timezone}.</div>
          {!status.ready && <div className="text-xs text-amber-300 mt-1">Connect Zernio (or the Pinterest API) first, in the Connect &amp; brand tab.</div>}
          {status.publisher === 'zernio' && <div className="text-xs text-zinc-500 mt-1">With Zernio, pins are handed over up to {status.settings.handoffHours} h before their slot and Zernio posts them on time, even if this PC is off then.</div>}
        </div>
        <button className={status.settings.autopublish ? btnGhost : btnRose} onClick={toggleAuto} disabled={!status.ready && !status.settings.autopublish}>
          {status.settings.autopublish ? <><Pause size={15} /> Pause auto-publish</> : <><Play size={15} /> Turn on auto-publish</>}
        </button>
      </div>
      <PaceCard status={status} refresh={refresh} setError={setError} setNotice={setNotice} />
      {status.publisher === 'zernio' && <GuardPanel status={status} refresh={refresh} setError={setError} setNotice={setNotice} />}
      <div className="flex gap-2">
        {(['upcoming', 'published', 'failed'] as const).map((f) => <button key={f} onClick={() => setFilter(f)} className={`px-3 py-1.5 rounded-lg text-sm border ${filter === f ? 'border-rose-400/60 bg-rose-500/10' : 'border-white/10 text-zinc-400'}`}>{f[0].toUpperCase() + f.slice(1)}</button>)}
      </div>
      {!items.length && <div className={`${card} p-8 text-center text-zinc-500 text-sm`}>Nothing here yet.</div>}
      {groups.map(([day, list]) => (
        <div key={day}>
          <div className="text-xs uppercase tracking-[0.2em] text-zinc-500 mb-2">{day}</div>
          <div className="space-y-2">
            {list.map((i) => (
              <div key={i.id} className={`${card} p-3 flex items-center gap-3`}>
                {i.kind === 'save' ? <div className="w-10 h-14 rounded-lg bg-white/5 flex items-center justify-center"><Heart size={14} className="text-rose-300" /></div>
                  : i.kind === 'video' ? <img src={fileUrl(i.coverRel)} className="w-10 h-14 object-cover rounded-lg" /> : <img src={fileUrl(i.fileRel)} className="w-10 h-14 object-cover rounded-lg" />}
                <div className="flex-1 min-w-0">
                  <div className="text-sm truncate">{i.kind === 'save' ? `Save to another board: ${i.productName}` : i.title}</div>
                  <div className="text-xs text-zinc-500">{new Date(i.scheduledAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} ({new Date(i.scheduledAt).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })} ET) · {i.boardName} · {i.kind} · {i.template}{i.sandbox ? ' · sandbox' : ''}</div>
                  {i.status === 'remote' && <div className="text-xs text-sky-300">Handed to Zernio: posts automatically at this time</div>}
                  {i.error && <div className={`text-xs truncate ${i.status === 'skipped' ? 'text-zinc-500' : 'text-red-300'}`}>{i.error}</div>}
                  {i.stats && <div className="text-xs text-emerald-300">{i.stats.IMPRESSION || 0} views · {i.stats.SAVE || 0} saves · {i.stats.OUTBOUND_CLICK || 0} clicks</div>}
                </div>
                {i.status !== 'published' && (
                  <div className="flex gap-1">
                    {i.kind !== 'save' && <button className={`${btnGhost} !px-2 !py-1 text-xs`} disabled={!status.ready || busy === i.id} onClick={() => publishNow(i.id)}>{busy === i.id ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Now</button>}
                    <button className={`${btnGhost} !px-2 !py-1 text-xs`} onClick={() => patch(i.id, { status: i.status === 'paused' ? 'scheduled' : 'paused' })}>{i.status === 'paused' ? <Play size={12} /> : <Pause size={12} />}</button>
                    <button className={`${btnGhost} !px-2 !py-1 text-xs`} onClick={() => del(i.id)}><Trash2 size={12} /></button>
                  </div>
                )}
                {i.status === 'published' && (i.remoteUrl || (i.pinId && !i.sandbox)) && <a className="text-rose-300" target="_blank" rel="noreferrer" href={i.remoteUrl || `https://www.pinterest.com/pin/${i.pinId}/`}><ExternalLink size={14} /></a>}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}


// ── YouTube Shorts (BelleBliss Fashions channel via Zernio) ───────────────────────────────────
interface YtItem {
  id: string; packId: string; assetId: string; title: string; description: string; tags: string[]; boardKey: string; firstComment: string;
  scheduledAt: string; status: string; attempts: number; error?: string; url?: string; stats?: { views: number; likes: number; comments: number }; coverRel?: string | null;
}
interface YtStatus {
  settings: { enabled: boolean; autoAdd: boolean; perDay: number; timezone: string; handoffHours: number; accountId?: string; username?: string; displayName?: string; pausedUntil?: string; pausedReason?: string; playlists: Record<string, string> };
  ready: boolean; hasZernioKey: boolean; slots: string[]; maxPerDay: number;
  counts: { scheduled: number; remote: number; published: number; failed: number }; today: number; views: number; lastPlannedAt: string | null; items: YtItem[];
}

function YouTubeTab({ status, setError, setNotice }: { status: Status; setError: (s: string | null) => void; setNotice: (s: string | null) => void }) {
  const [yt, setYt] = useState<YtStatus | null>(null);
  const [accounts, setAccounts] = useState<{ _id: string; username?: string; displayName?: string }[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<'upcoming' | 'published' | 'failed'>('upcoming');
  const load = useCallback(async () => { try { setYt(await api<YtStatus>('/api/pinterest/youtube')); } catch (e: any) { setError(e.message); } }, [setError]);
  const loadAccounts = useCallback(async () => { try { setAccounts((await api<{ accounts: any[] }>('/api/pinterest/youtube/accounts')).accounts); } catch (e: any) { setError(e.message); } }, [setError]);
  useEffect(() => { load(); if (status.zernio.hasKey) loadAccounts(); }, [load, loadAccounts, status.zernio.hasKey]);
  useEffect(() => {
    const t = setInterval(load, 30_000);
    const onFocus = () => { load(); if (status.zernio.hasKey) loadAccounts(); };
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(t); window.removeEventListener('focus', onFocus); };
  }, [load, loadAccounts, status.zernio.hasKey]);

  const run = async (key: string, fn: () => Promise<any>, ok?: string) => {
    setBusy(key);
    try { const r = await fn(); if (r?.settings) setYt(r); else await load(); if (ok) setNotice(ok); } catch (e: any) { setError(e.message); } finally { setBusy(null); }
  };
  const connect = () => run('connect', async () => {
    const { authUrl } = await api<{ authUrl: string }>('/api/pinterest/youtube/connect');
    window.open(authUrl, '_blank', 'width=560,height=720');
  }, 'Sign in with the Google account that owns BelleBliss Fashions, pick the channel, then come back here.');
  const pick = (accountId: string) => run('pick', () => api('/api/pinterest/youtube/account', { method: 'POST', json: { accountId } }), 'YouTube channel connected. Your Pinterest videos are being scheduled as Shorts.');
  const save = (patch: any) => run('save', () => api('/api/pinterest/youtube/settings', { method: 'POST', json: patch }));

  if (!yt) return <div className="flex items-center gap-2 text-zinc-400"><Loader2 className="animate-spin" size={16} /> Loading…</div>;
  const s = yt.settings;
  const paused = s.pausedUntil && new Date(s.pausedUntil).getTime() > Date.now();
  const items = yt.items.filter((i) => (filter === 'upcoming' ? ['scheduled', 'uploading', 'remote'].includes(i.status) : filter === 'failed' ? i.status === 'failed' : i.status === 'published'));
  const daysOfBacklog = yt.counts.scheduled ? Math.ceil(yt.counts.scheduled / s.perDay) : 0;

  return (
    <div className="space-y-5">
      <div className={`${card} p-5`}>
        <div className="flex flex-wrap items-start gap-4">
          <div className="w-11 h-11 rounded-xl bg-red-500/15 border border-red-400/30 flex items-center justify-center"><Youtube size={20} className="text-red-300" /></div>
          <div className="flex-1 min-w-[260px]">
            <div className="text-sm font-medium">BelleBliss Fashions on YouTube</div>
            <div className="text-xs text-zinc-400 mt-0.5">Every Pinterest video is also published as a YouTube Short (vertical, under 60 s) through Zernio. No Google Cloud project is needed, and your 13 tech channels' upload quota is never touched.</div>
            {s.accountId
              ? <div className="text-xs text-emerald-300 mt-2 flex items-center gap-1"><CheckCircle2 size={12} /> Connected: {s.displayName || s.username || s.accountId}</div>
              : <div className="text-xs text-amber-300 mt-2">{status.zernio.hasKey ? 'Not connected yet. Connect the channel below.' : 'Add your Zernio API key in Connect & brand first.'}</div>}
          </div>
          {s.accountId && (
            <button className={s.enabled ? btnGhost : btnRose} disabled={busy === 'save'} onClick={() => save({ enabled: !s.enabled })}>
              {s.enabled ? <><Pause size={15} /> Pause Shorts</> : <><Play size={15} /> Turn on Shorts</>}
            </button>
          )}
        </div>

        {status.zernio.hasKey && !s.accountId && (
          <div className="mt-4 p-4 rounded-xl border border-white/10 bg-black/20 space-y-3 text-sm">
            <ol className="list-decimal ml-5 space-y-1 text-zinc-300 text-xs">
              <li>Click <b>Connect YouTube</b>. Google opens: sign in with the account that owns <b>BelleBliss Fashions</b> and choose that channel.</li>
              <li>Come back here and pick the channel below. (You can also connect it in the Zernio dashboard: Accounts → Connect → YouTube.)</li>
              <li>Zernio's free plan includes 2 accounts: your Pinterest + this channel.</li>
            </ol>
            <div className="flex flex-wrap items-center gap-2">
              <button className={btnRose} disabled={busy === 'connect'} onClick={connect}>{busy === 'connect' ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />} Connect YouTube</button>
              <button className={btnGhost} onClick={loadAccounts}><RefreshCw size={14} /> I've connected it</button>
            </div>
            {accounts && accounts.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {accounts.map((a) => <button key={a._id} className={btnGhost} disabled={busy === 'pick'} onClick={() => pick(a._id)}><Youtube size={14} className="text-red-300" /> Use {a.displayName || a.username || a._id}</button>)}
              </div>
            )}
            {accounts && accounts.length === 0 && <div className="text-xs text-zinc-500">No YouTube channel in Zernio yet.</div>}
          </div>
        )}
      </div>

      {s.accountId && (
        <>
          {paused && (
            <div className="p-3 rounded-xl border border-amber-400/40 bg-amber-400/10 text-amber-100 text-sm flex flex-wrap items-center gap-3">
              <AlertTriangle size={16} />
              <div className="flex-1 min-w-[220px]"><b>Paused</b> until {new Date(s.pausedUntil!).toLocaleString()}. <span className="text-amber-200/80">{s.pausedReason}</span></div>
              <button className={btnGhost} onClick={() => save({ resume: true })}>Resume</button>
            </div>
          )}
          <div className={`${card} p-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm`}>
            <div className="font-medium flex items-center gap-2"><Clock size={14} /> Pace</div>
            <label className="flex items-center gap-2 text-zinc-300">Shorts per day
              <select className="px-2 py-1 bg-black/30 border border-white/10 rounded-lg text-sm" value={s.perDay} onChange={(e) => save({ perDay: Number(e.target.value) })}>
                {Array.from({ length: yt.maxPerDay }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
              </select></label>
            <span className="text-xs text-zinc-500">at {yt.slots.join(', ')} ET · one product per day</span>
            <label className="flex items-center gap-2 text-zinc-300 text-xs ml-auto">
              <input type="checkbox" checked={s.autoAdd} onChange={(e) => save({ autoAdd: e.target.checked })} /> Add every new Pinterest video automatically
            </label>
            {!s.autoAdd && <button className={`${btnGhost} !py-1 text-xs`} disabled={busy === 'add'} onClick={() => run('add', () => api('/api/pinterest/youtube/add-all', { method: 'POST' }), 'Added all Pinterest videos that were not on YouTube yet.')}><Plus size={12} /> Add all videos now</button>}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              ['Waiting', `${yt.counts.scheduled}`, daysOfBacklog ? `≈ ${daysOfBacklog} days of Shorts` : 'queue empty'],
              ['Handed to YouTube', `${yt.counts.remote}`, 'goes public at its time, PC can be off'],
              ['Published', `${yt.counts.published}`, `${yt.views.toLocaleString()} views so far`],
              ['Failed', `${yt.counts.failed}`, yt.counts.failed ? 'see the Failed list' : 'all good'],
            ].map(([k, v, sub]) => (
              <div key={k} className={`${card} p-3`}><div className="text-xs text-zinc-500">{k}</div><div className="text-xl font-semibold">{v}</div><div className="text-[11px] text-zinc-500">{sub}</div></div>
            ))}
          </div>
          <div className="text-[11px] text-zinc-500">Shorts description links are not clickable on YouTube, so every video ends with the QR code and the link is also written in the description and the first comment. Each upload: keyword-first title + #shorts, Howto &amp; Style category, a playlist per board, tags from the pin keywords, and the Amazon disclosure.</div>
          <div className="flex gap-2">
            {(['upcoming', 'published', 'failed'] as const).map((f) => <button key={f} onClick={() => setFilter(f)} className={`px-3 py-1.5 rounded-lg text-sm border ${filter === f ? 'border-rose-400/60 bg-rose-500/10' : 'border-white/10 text-zinc-400'}`}>{f[0].toUpperCase() + f.slice(1)}</button>)}
          </div>
          {!items.length && <div className={`${card} p-8 text-center text-zinc-500 text-sm`}>{filter === 'upcoming' && !s.enabled ? 'Turn on Shorts to start scheduling your Pinterest videos.' : 'Nothing here yet.'}</div>}
          <div className="space-y-2">
            {items.map((i) => (
              <div key={i.id} className={`${card} p-3`}>
                <div className="flex items-center gap-3">
                  {i.coverRel ? <img src={fileUrl(i.coverRel)} className="w-10 h-16 object-cover rounded-lg" /> : <div className="w-10 h-16 rounded-lg bg-white/5" />}
                  <button className="flex-1 min-w-0 text-left" onClick={() => setOpen(open === i.id ? null : i.id)}>
                    <div className="text-sm truncate">{i.title}</div>
                    <div className="text-xs text-zinc-500">{fmtWhen(i.scheduledAt)} · {status.boards.find((b) => b.key === i.boardKey)?.name || i.boardKey}</div>
                    {i.status === 'remote' && <div className="text-xs text-sky-300">Uploaded to YouTube (private until this time)</div>}
                    {i.status === 'uploading' && <div className="text-xs text-sky-300">Uploading…</div>}
                    {i.error && i.status !== 'published' && <div className={`text-xs truncate ${i.status === 'failed' ? 'text-red-300' : 'text-amber-300'}`}>{i.error}</div>}
                    {i.stats && <div className="text-xs text-emerald-300">{i.stats.views} views · {i.stats.likes} likes · {i.stats.comments} comments</div>}
                  </button>
                  {['scheduled', 'failed'].includes(i.status) && (
                    <div className="flex gap-1">
                      <button className={`${btnGhost} !px-2 !py-1 text-xs`} disabled={!yt.ready || busy === i.id} onClick={() => run(i.id, () => api(`/api/pinterest/youtube/${i.id}/publish`, { method: 'POST' }), 'Published to YouTube.')}>{busy === i.id ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Now</button>
                      <button className={`${btnGhost} !px-2 !py-1 text-xs`} onClick={() => run(`rm${i.id}`, () => api(`/api/pinterest/youtube/${i.id}/remove`, { method: 'POST' }))}><Trash2 size={12} /></button>
                    </div>
                  )}
                  {i.url && <a className="text-red-300" target="_blank" rel="noreferrer" href={i.url}><ExternalLink size={14} /></a>}
                </div>
                {open === i.id && (
                  <div className="mt-3 space-y-2 text-xs">
                    <pre className="whitespace-pre-wrap font-sans text-zinc-300 bg-black/30 border border-white/10 rounded-xl p-3">{i.description}</pre>
                    <div className="text-zinc-400"><b className="text-zinc-300">Tags:</b> {i.tags.join(', ')}</div>
                    <div className="text-zinc-400"><b className="text-zinc-300">First comment:</b> {i.firstComment}</div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function PaceCard({ status, refresh, setError, setNotice }: { status: Status; refresh: () => void; setError: (s: string | null) => void; setNotice: (s: string | null) => void }) {
  const s = status.settings;
  const save = async (patch: any) => { try { await api('/api/pinterest/settings', { method: 'POST', json: patch }); refresh(); } catch (e: any) { setError(e.message); } };
  const compact = async () => { try { const r = await api<{ moved: number }>('/api/pinterest/queue/compact', { method: 'POST' }); setNotice(`Re-packed ${r.moved} pin(s) into the earliest free times.`); refresh(); } catch (e: any) { setError(e.message); } };
  const sel = 'px-2 py-1 bg-black/30 border border-white/10 rounded-lg text-sm';
  return (
    <div className={`${card} p-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm`}>
      <div className="font-medium flex items-center gap-2"><Clock size={14} /> Pace</div>
      <label className="flex items-center gap-2 text-zinc-300">Pins per day
        <select className={sel} value={String(s.dailyCap)} onChange={(e) => save({ dailyCap: e.target.value === 'auto' ? 'auto' : Number(e.target.value) })}>
          <option value="auto">Auto (earned from reach)</option>{[3, 5, 8, 12, 18, 24].map((n) => <option key={n} value={n}>{n}</option>)}
        </select></label>
      <label className="flex items-center gap-2 text-zinc-300">Gap between pins
        <select className={sel} value={s.minGapMinutes} onChange={(e) => save({ minGapMinutes: Number(e.target.value) })}>{[10, 15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} min</option>)}</select></label>
      <label className="flex items-center gap-2 text-zinc-300">Same product
        <select className={sel} value={s.samePackGapMinutes} onChange={(e) => save({ samePackGapMinutes: Number(e.target.value) })}>{[20, 30, 60, 120, 240].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`}</option>)}</select></label>
      <label className="flex items-center gap-2 text-zinc-300">Hours (ET)
        <input type="time" step={300} className={`${sel} w-28`} key={`s${s.activeStart}`} defaultValue={s.activeStart} onBlur={(e) => e.target.value && e.target.value !== s.activeStart && save({ activeStart: e.target.value })} />–<input type="time" step={300} className={`${sel} w-28`} key={`e${s.activeEnd}`} defaultValue={s.activeEnd} onBlur={(e) => e.target.value && e.target.value !== s.activeEnd && save({ activeEnd: e.target.value })} /></label>
      <span className="text-zinc-500 text-xs">Up to {status.capToday} pins/day · one every {status.gapMinutes ?? s.minGapMinutes} min</span>
      <button className={`${btnGhost} !py-1 text-xs ml-auto`} onClick={compact}><RefreshCw size={12} /> Re-pack schedule now</button>
    </div>
  );
}

function GuardPanel({ status, refresh, setError, setNotice }: { status: Status; refresh: () => void; setError: (s: string | null) => void; setNotice: (s: string | null) => void }) {
  const g = status.guard;
  const [busy, setBusy] = useState(false);
  const act = async (url: string, ok: string) => { setBusy(true); try { await api(url, { method: 'POST' }); setNotice(ok); refresh(); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  const kindLabel: Record<string, string> = { cooldown: 'Zernio cooldown', reconnect: 'Account needs attention', breaker: 'Safety pause', manual: 'Paused' };
  return (
    <div className={`${card} p-5 space-y-3`}>
      {g.paused && (
        <div className="p-3 rounded-xl border border-amber-400/40 bg-amber-400/10 text-amber-100 text-sm flex flex-wrap items-center gap-3">
          <AlertTriangle size={16} />
          <div className="flex-1 min-w-[220px]"><b>{kindLabel[g.pauseKind || 'manual']}</b> until {g.pausedUntil ? new Date(g.pausedUntil).toLocaleString() : '?'}. <span className="text-amber-200/80">{g.pauseReason}</span><div className="text-xs text-amber-200/60 mt-1">Pins that fall inside the pause are moved to fresh slots automatically. Nothing is lost.</div></div>
          <button className={btnGhost} disabled={busy} onClick={() => act('/api/pinterest/guard/resume', 'Resumed. The account was re-checked.')}>Resume</button>
        </div>
      )}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
        <div><div className="text-xs text-zinc-500">Sent in last 24 h</div><div className="text-lg font-semibold">{g.sentLast24h} <span className="text-xs text-zinc-500 font-normal">/ {g.safeDailyCap} safe max (Zernio limit {g.zernioDailyCap})</span></div></div>
        <div><div className="text-xs text-zinc-500">Planned next 24 h</div><div className="text-lg font-semibold">{g.plannedNext24h}</div></div>
        <div><div className="text-xs text-zinc-500">Failures this hour</div><div className={`text-lg font-semibold ${g.failuresLastHour ? 'text-amber-300' : ''}`}>{g.failuresLastHour} <span className="text-xs text-zinc-500 font-normal">(pauses at 2)</span></div></div>
        <div><div className="text-xs text-zinc-500">Zernio account</div>
          <div className={`text-sm font-medium ${!g.account ? 'text-zinc-400' : g.account.ok ? 'text-emerald-300' : 'text-red-300'}`}>{!g.account ? 'Not checked yet' : g.account.ok ? 'Healthy, can post' : g.account.needsReconnect ? 'Reconnect needed' : 'Cannot post right now'}</div>
          {g.account && <div className="text-[10px] text-zinc-500">checked {new Date(g.account.checkedAt).toLocaleTimeString()}</div>}
        </div>
      </div>
      {g.account && g.account.issues.length > 0 && <div className="text-xs text-red-200/80">{g.account.issues.join(' · ')}</div>}
      <div className="flex items-center gap-2">
        <button className={`${btnGhost} !py-1 text-xs`} disabled={busy || !status.ready} onClick={() => act('/api/pinterest/guard/check', 'Zernio account checked.')}><RefreshCw size={12} /> Check account now</button>
        <span className="text-[11px] text-zinc-500">Before every hand-off: local file check, account health, max {g.safeDailyCap}/day, max 4 per hour. Missed slots get new times instead of a burst.</span>
      </div>
    </div>
  );
}

// ── Discover ───────────────────────────────────────────────────────────────────────────────
function DiscoverTab({ status, onCreate, setError, setNotice }: { status: Status; onCreate: (url: string) => void; setError: (s: string | null) => void; setNotice: (s: string | null) => void }) {
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [res, setRes] = useState<{ products: any[]; terms: string[]; errors: string[] } | null>(null);
  const [autoCount, setAutoCount] = useState(2);
  const run = async (query?: string) => {
    setLoading(true);
    try { setRes(await api(`/api/pinterest/discover${query ? `?q=${encodeURIComponent(query)}` : ''}`)); } catch (e: any) { setError(e.message); } finally { setLoading(false); }
  };
  const autopilot = async () => {
    try { await api('/api/pinterest/autopilot/run', { method: 'POST', json: { count: autoCount } }); setNotice(`Autopilot started: finding ${autoCount} trending products, creating and scheduling their pins (watch the server log; results appear in Library).`); } catch (e: any) { setError(e.message); }
  };
  const saveAuto = async (enabled: boolean) => { await api('/api/pinterest/settings', { method: 'POST', json: { autopilot: { ...status.settings.autopilot, enabled, perDay: autoCount } } }); setNotice(enabled ? `Daily autopilot on: ${autoCount} new product(s) per day.` : 'Daily autopilot off.'); };
  return (
    <div className="space-y-5">
      <div className={`${card} p-5 space-y-3`}>
        <div className="flex gap-2">
          <input className={input} placeholder={isGadget() ? 'e.g. magnetic wireless charger' : 'e.g. women satin midi dress'} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && run(q)} />
          <button className={btnRose} onClick={() => run(q || undefined)} disabled={loading}>{loading ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />} Search</button>
        </div>
        <div className="flex flex-wrap gap-2">
          {status.themes.flatMap((t) => t.searches.slice(0, 2)).slice(0, 8).map((s) => <button key={s} onClick={() => { setQ(s); run(s); }} className="text-xs px-3 py-1 rounded-full border border-white/10 hover:border-rose-400/50 text-zinc-300">{s}</button>)}
        </div>
      </div>
      <div className={`${card} p-5 flex flex-wrap items-center gap-3`}>
        <Wand2 size={16} className="text-rose-300" />
        <div className="flex-1 min-w-[220px] text-sm">Autopilot: pick the best-selling seasonal products, create designs and schedule them.</div>
        <select className={`${input} !w-24`} value={autoCount} onChange={(e) => setAutoCount(Number(e.target.value))}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select>
        <button className={btnGhost} onClick={autopilot}>Run now</button>
        <button className={status.settings.autopilot?.enabled ? btnGhost : btnRose} onClick={() => saveAuto(!status.settings.autopilot?.enabled)}>{status.settings.autopilot?.enabled ? 'Stop daily' : 'Run daily'}</button>
      </div>
      {res?.errors?.length ? <div className="text-xs text-amber-300">{res.errors.join(' · ')}</div> : null}
      {res && <div className="text-xs text-zinc-500">Searched: {res.terms.join(', ')} · sorted by Amazon best-seller rank (real demand)</div>}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {res?.products.map((p) => (
          <div key={p.asin} className={`${card} overflow-hidden flex flex-col`}>
            <img src={p.primaryImage} className="h-56 w-full object-contain bg-white" />
            <div className="p-3 text-xs space-y-1 flex-1 flex flex-col">
              <div className="text-sm line-clamp-2">{p.title}</div>
              <div className="text-zinc-500">{p.websiteSalesRank ? `#${p.websiteSalesRank.toLocaleString()} overall` : p.salesRank ? `#${p.salesRank.rank} in ${p.salesRank.category}` : 'no rank data'}</div>
              <div className="flex-1" />
              <button className={`${p.alreadyMade ? btnGhost : btnRose} justify-center mt-2`} onClick={() => onCreate(p.canonicalUrl || `https://www.amazon.com/dp/${p.asin}`)}><Sparkles size={13} /> {p.alreadyMade ? 'Make more designs' : 'Create pins'}</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Brand / connection ────────────────────────────────────────────────────────────────────
function BrandTab({ status, refresh, setError, setNotice }: { status: Status; refresh: () => void; setError: (s: string | null) => void; setNotice: (s: string | null) => void }) {
  const [appId, setAppId] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [kit, setKit] = useState<string[]>([]);
  useEffect(() => { api<{ files: string[] }>('/api/pinterest/brand-kit').then((r) => setKit(r.files)).catch(() => {}); }, []);
  const run = async (fn: () => Promise<any>, ok: string) => { setBusy(true); try { await fn(); setNotice(ok); refresh(); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  const copy = (t: string) => { navigator.clipboard.writeText(t).then(() => setNotice('Copied.')); };
  const [zKey, setZKey] = useState('');
  const [zAccounts, setZAccounts] = useState<{ _id: string; username?: string; displayName?: string }[]>([]);
  const [showDirect, setShowDirect] = useState(status.publisher === 'pinterest');
  const z = status.zernio;
  const saveZKey = () => run(async () => {
    const r = await api<{ accounts: any[]; selected: string | null }>('/api/pinterest/zernio/key', { method: 'POST', json: { apiKey: zKey } });
    setZAccounts(r.accounts);
    setZKey('');
    if (!r.accounts.length) throw new Error('Key works, but no Pinterest account is connected in Zernio yet. Connect Pinterest in your Zernio dashboard, then click "Find my Pinterest account".');
  }, 'Zernio key saved.');
  const loadZAccounts = () => run(async () => {
    const r = await api<{ accounts: any[] }>('/api/pinterest/zernio/accounts');
    setZAccounts(r.accounts);
    if (r.accounts.length === 1 && !z.accountId) await api('/api/pinterest/zernio/account', { method: 'POST', json: { accountId: r.accounts[0]._id } });
  }, 'Accounts loaded.');

  return (
    <div className="grid lg:grid-cols-2 gap-6">
      <div className={`${card} p-5 space-y-4 lg:col-span-2 border-rose-400/30`}>
        <div className="flex items-center gap-2">
          <div className="text-sm font-medium flex items-center gap-2"><Send size={15} /> Publish through Zernio <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-200">recommended</span></div>
          {status.publisher === 'zernio' ? <span className="ml-auto text-xs text-emerald-300">Active publisher</span>
            : <button className={`${btnGhost} ml-auto !py-1 text-xs`} onClick={() => run(() => api('/api/pinterest/settings', { method: 'POST', json: { publisher: 'zernio' } }), 'Zernio is now the publisher.')}>Use Zernio</button>}
        </div>
        <p className="text-xs text-zinc-400">No Pinterest developer approval needed. Zernio's free plan covers 2 connected accounts. Pins are handed to Zernio with their time slot, so they go out on time even when this PC is off.</p>
        <div className="grid md:grid-cols-3 gap-4 text-sm">
          <div className="space-y-2">
            <div className="text-xs text-zinc-500">1. Create a free account at zernio.com and connect your Pinterest <b>business</b> account there.</div>
            <a className={`${btnGhost} text-xs`} href="https://zernio.com" target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open zernio.com</a>
          </div>
          <div className="space-y-2">
            <div className="text-xs text-zinc-500">2. In Zernio → API keys, create a key and paste it here.{isGadget() && <> Use the Zernio login that owns <b>Gadget Space</b> (a different workspace from BelleBliss); saved as <code>{(z as any).keyEnv}</code>.</>}</div>
            {z.hasKey && <div className="text-xs text-emerald-300">Key saved ✓</div>}
            <div className="flex gap-2">
              <input className={input} type="password" placeholder={z.hasKey ? 'Replace key…' : 'Zernio API key'} value={zKey} onChange={(e) => setZKey(e.target.value)} />
              <button className={btnRose} disabled={busy || !zKey} onClick={saveZKey}>Save</button>
            </div>
          </div>
          <div className="space-y-2">
            <div className="text-xs text-zinc-500">3. Pick the Pinterest account, then create the brand boards.</div>
            {z.accountId ? <div className="text-xs text-emerald-300">{z.hasKey ? 'Posting as' : 'Will post as'} @{z.username || z.displayName || z.accountId} ✓</div> : null}
            <div className="flex flex-wrap gap-2">
              <button className={btnGhost} disabled={busy || !z.hasKey} onClick={loadZAccounts}>Find my Pinterest account</button>
              {zAccounts.length > 1 && (
                <select className={input} value={z.accountId || ''} onChange={(e) => run(() => api('/api/pinterest/zernio/account', { method: 'POST', json: { accountId: e.target.value } }), 'Account selected.')}>
                  <option value="" disabled>Choose account</option>
                  {zAccounts.map((a) => <option key={a._id} value={a._id}>@{a.username || a.displayName || a._id}</option>)}
                </select>
              )}
              <button className={btnRose} disabled={busy || status.publisher !== 'zernio' || !z.accountId} onClick={() => run(() => api('/api/pinterest/boards/setup', { method: 'POST', json: {} }), `All ${isGadget() ? 'Gadget Space' : 'BelleBliss'} boards are ready on Pinterest.`)}>Create all brand boards</button>
            </div>
          </div>
        </div>
        <p className="text-[11px] text-zinc-500">Zernio has no "save pin to another board" call, so the extra board saves are skipped with Zernio. Each design still goes to its own board.</p>
      </div>

      {!isGadget() && <div className="lg:col-span-2"><button className="text-xs text-zinc-500 hover:text-zinc-300" onClick={() => setShowDirect(!showDirect)}>{showDirect ? '▾' : '▸'} Advanced: direct Pinterest API (needs Pinterest developer approval)</button></div>}
      {showDirect && !isGadget() && <div className={`${card} p-5 space-y-4`}>
        <div className="text-sm font-medium flex items-center gap-2"><Link2 size={15} /> Direct Pinterest API
          {status.publisher === 'pinterest' ? <span className="ml-auto text-xs text-emerald-300">Active publisher</span>
            : <button className={`${btnGhost} ml-auto !py-1 text-xs`} disabled={!status.connected} onClick={() => run(() => api('/api/pinterest/settings', { method: 'POST', json: { publisher: 'pinterest' } }), 'Direct Pinterest API is now the publisher.')}>Use direct API</button>}
        </div>
        {status.connected ? (
          <div className="space-y-3 text-sm">
            <div className="text-emerald-300">Connected{status.user?.username ? ` as @${status.user.username}` : ''} ({status.user?.account_type || 'account'})</div>
            <label className="flex items-center gap-2"><input type="checkbox" checked={status.sandbox} onChange={(e) => run(() => api('/api/pinterest/sandbox', { method: 'POST', json: { sandbox: e.target.checked } }), e.target.checked ? 'Sandbox mode on.' : 'Live mode on: pins will be public.')} /> Sandbox mode (required while your app has Trial access)</label>
            <div className="flex gap-2">
              <button className={btnRose} disabled={busy} onClick={() => run(() => api('/api/pinterest/boards/setup', { method: 'POST', json: {} }), `All ${isGadget() ? 'Gadget Space' : 'BelleBliss'} boards are ready on Pinterest.`)}>Create all brand boards</button>
              <button className={btnGhost} disabled={busy} onClick={() => run(() => api('/api/pinterest/disconnect', { method: 'POST' }), 'Disconnected.')}>Disconnect</button>
            </div>
            <div className="text-xs text-zinc-500">{Object.keys(status.boardMap).length} of {status.boards.length} boards linked.</div>
          </div>
        ) : (
          <div className="space-y-4 text-sm">
            <ol className="text-xs text-zinc-400 list-decimal pl-5 space-y-1">
              <li>On developers.pinterest.com → My apps → your app, add this redirect URI: <code className="text-rose-200 break-all">{status.redirectUri}</code> <button className="text-rose-300" onClick={() => copy(status.redirectUri)}>copy</button></li>
              <li>Paste the App ID and App secret here, save, then click Connect.</li>
              <li>While Pinterest is reviewing (Trial access), keep Sandbox mode on. Pins go to the sandbox and are not public yet.</li>
            </ol>
            <div className="grid grid-cols-2 gap-2">
              <input className={input} placeholder={status.appId || 'App ID'} value={appId} onChange={(e) => setAppId(e.target.value)} />
              <input className={input} placeholder="App secret" type="password" value={appSecret} onChange={(e) => setAppSecret(e.target.value)} />
            </div>
            <div className="flex gap-2">
              <button className={btnGhost} disabled={busy || !appId || !appSecret} onClick={() => run(() => api('/api/pinterest/credentials', { method: 'POST', json: { appId, appSecret } }), 'Saved to .env.')}>Save app keys</button>
              <a className={`${btnRose} ${!status.hasAppCreds ? 'pointer-events-none opacity-50' : ''}`} href="/api/pinterest/oauth/start" target="_blank" rel="noreferrer">Connect with Pinterest</a>
            </div>
            <div className="border-t border-white/10 pt-3">
              <div className="text-xs text-zinc-400 mb-2">Or paste an access token (the developer portal can generate a sandbox token for Trial apps):</div>
              <div className="flex gap-2">
                <input className={input} placeholder="pina_…" type="password" value={token} onChange={(e) => setToken(e.target.value)} />
                <button className={btnGhost} disabled={busy || !token} onClick={() => run(() => api('/api/pinterest/token', { method: 'POST', json: { accessToken: token, sandbox: true } }), 'Token saved and verified.')}>Use token</button>
              </div>
            </div>
          </div>
        )}
      </div>}

      <div className={`${card} p-5 space-y-3 text-sm`}>
        <div className="text-sm font-medium flex items-center gap-2"><Palette size={15} /> Profile kit (paste into Pinterest → Edit profile)</div>
        <Field label="Display name" value={status.profileKit.displayName} onCopy={copy} />
        <Field label="Username ideas" value={status.profileKit.usernameIdeas.join(' · ')} onCopy={copy} />
        <Field label="Bio" value={status.profileKit.bio} onCopy={copy} multiline />
        <Field label="Account type" value={status.profileKit.category} onCopy={copy} />
        <button className={btnRose} disabled={busy} onClick={() => run(async () => setKit((await api<{ files: string[] }>('/api/pinterest/brand-kit', { method: 'POST' })).files), 'Brand kit rendered.')}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} Render profile picture, cover &amp; board covers</button>
        {kit.length > 0 && <div className="grid grid-cols-4 gap-2">{kit.map((f) => <a key={f} href={fileUrl(f, true)} title={f}><img src={fileUrl(f)} className="w-full aspect-[2/3] object-cover rounded-lg border border-white/10" /></a>)}</div>}
      </div>

      <div className={`${card} p-5 lg:col-span-2`}>
        <div className="text-sm font-medium mb-3">Board architecture (every board name is a real Pinterest search)</div>
        <div className="grid md:grid-cols-2 gap-3 text-xs">
          {status.boards.map((b) => (
            <div key={b.key} className="p-3 rounded-xl border border-white/10">
              <div className="flex items-center gap-2 text-sm"><span className="font-medium">{b.name}</span>{status.boardMap[b.key] && <CheckCircle2 size={13} className="text-emerald-400" />}</div>
              <div className="text-zinc-500 mt-1">{b.description}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Field({ label, value, onCopy, multiline }: { label: string; value: string; onCopy: (t: string) => void; multiline?: boolean }) {
  return (
    <div>
      <div className="flex justify-between text-xs text-zinc-500"><span>{label}</span><button className="text-rose-300" onClick={() => onCopy(value)}>copy</button></div>
      <div className={`mt-1 p-2 rounded-lg bg-black/30 border border-white/5 ${multiline ? 'whitespace-pre-wrap' : 'truncate'}`}>{value}</div>
    </div>
  );
}

// ── Insights ───────────────────────────────────────────────────────────────────────────────
function InsightsTab({ status, setError }: { status: Status; setError: (s: string | null) => void }) {
  const [data, setData] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const load = useRef(async () => { setData(await api('/api/pinterest/analytics')); });
  useEffect(() => { load.current().catch((e) => setError(e.message)); }, [setError]);
  const refreshNow = async () => { setBusy(true); try { setData(await api('/api/pinterest/analytics/refresh', { method: 'POST' })); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  const totals = (data?.pins || []).reduce((a: any, p: any) => ({ imp: a.imp + (p.stats?.IMPRESSION || 0), saves: a.saves + (p.stats?.SAVE || 0), clicks: a.clicks + (p.stats?.OUTBOUND_CLICK || 0) }), { imp: 0, saves: 0, clicks: 0 });
  const top = [...(data?.pins || [])].sort((a: any, b: any) => ((b.stats?.SAVE || 0) + 2 * (b.stats?.OUTBOUND_CLICK || 0)) - ((a.stats?.SAVE || 0) + 2 * (a.stats?.OUTBOUND_CLICK || 0))).slice(0, 8);
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <button className={btnRose} onClick={refreshNow} disabled={busy || !status.ready}>{busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Pull latest stats</button>
        <span className="text-xs text-zinc-500">{status.publisher === 'pinterest' && status.sandbox ? 'Sandbox pins have no analytics. Stats appear once you publish live.' : 'Stats refresh automatically every 12 hours. Pins need about a day before numbers show.'}</span>
      </div>
      <div className="grid grid-cols-3 gap-4">
        {[['Impressions', totals.imp], ['Saves', totals.saves], ['Outbound clicks', totals.clicks]].map(([k, v]) => (
          <div key={k as string} className={`${card} p-5`}><div className="text-xs text-zinc-500">{k}</div><div className="text-2xl font-semibold mt-1">{(v as number).toLocaleString()}</div></div>
        ))}
      </div>
      <div className={`${card} p-5`}>
        <div className="text-sm font-medium mb-1">Design performance</div>
        <div className="text-xs text-zinc-500 mb-3">Score = (saves + 2 × outbound clicks) per 1,000 impressions. Once a design has 3+ pins with stats, new products get the best designs first (20% of the time the studio still tests others).</div>
        {!data?.templates?.length ? <div className="text-xs text-zinc-500">No data yet.</div> : (
          <table className="w-full text-sm"><thead className="text-xs text-zinc-500"><tr><th className="text-left py-1">Design</th><th className="text-right">Pins</th><th className="text-right">Impr.</th><th className="text-right">Saves</th><th className="text-right">Clicks</th><th className="text-right">Score</th></tr></thead>
            <tbody>{data.templates.map((t: any) => <tr key={t.template} className="border-t border-white/5"><td className="py-1.5">{status.videoTemplates[t.template]?.label || status.imageTemplates[t.template]?.label || t.template}</td><td className="text-right">{t.pins}</td><td className="text-right">{t.impressions}</td><td className="text-right">{t.saves}</td><td className="text-right">{t.outbound}</td><td className="text-right text-rose-300">{t.score}</td></tr>)}</tbody></table>
        )}
      </div>
      {top.length > 0 && (
        <div className={`${card} p-5`}>
          <div className="text-sm font-medium mb-3">Top pins: make more like these</div>
          <div className="space-y-2">{top.map((p: any) => <div key={p.id} className="flex items-center gap-3 text-sm"><span className="flex-1 truncate">{p.title}</span><span className="text-xs text-zinc-400">{p.stats?.IMPRESSION || 0} · {p.stats?.SAVE || 0} saves · {p.stats?.OUTBOUND_CLICK || 0} clicks</span></div>)}</div>
        </div>
      )}
    </div>
  );
}
