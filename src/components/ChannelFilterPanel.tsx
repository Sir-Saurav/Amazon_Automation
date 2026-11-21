import React, { useEffect, useMemo, useState } from 'react';
import { Filter, ChevronDown, ChevronRight, Save, RotateCcw, Search, Loader2 } from 'lucide-react';
import { PRODUCT_TYPE_OPTIONS, DEFAULT_CHANNEL_FILTERS, normalizeChannelFilters, type ChannelFilterMap, type TypeRule } from '../utils/productFilter';
import { CHANNEL_PERSONAS, FOCUS_CHANNEL_IDS } from '../utils/channelPersonas';

/**
 * Channel filters: which product types each focus channel uploads, price limits per type and
 * blocked words. The batch routes every product by these filters, and the server refuses any
 * upload that does not match (data/channel_filters.json). Includes a tester: paste an Amazon title.
 */
type TestResult = {
  channelId: string | null;
  reason: string;
  price: number | null;
  classification: { typeLabel: string; confidence: string; reason: string };
  perChannel: Record<string, { ok: boolean; reason: string }>;
};

const chName = (id: string) => CHANNEL_PERSONAS[id]?.name || id;

export default function ChannelFilterPanel() {
  const [open, setOpen] = useState(false);
  const [filters, setFilters] = useState<ChannelFilterMap | null>(null);
  const [saved, setSaved] = useState<string>('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [testTitle, setTestTitle] = useState('');
  const [testPrice, setTestPrice] = useState('');
  const [test, setTest] = useState<TestResult | null>(null);

  const load = async () => {
    try {
      const r = await fetch('/api/channel-filters');
      const j = await r.json();
      const f = normalizeChannelFilters(j.filters);
      setFilters(f);
      setSaved(JSON.stringify(f));
    } catch {
      setFilters(normalizeChannelFilters(null));
      setStatus('Could not load saved filters; showing defaults.');
    }
  };
  useEffect(() => { if (open && !filters) load(); }, [open]);

  const dirty = filters ? JSON.stringify(filters) !== saved : false;

  // Types claimed by more than one channel (the first channel in routing order wins).
  const conflicts = useMemo(() => {
    const owner = new Map<string, string[]>();
    if (!filters) return owner;
    for (const id of FOCUS_CHANNEL_IDS) for (const r of filters[id]?.rules || []) owner.set(r.type, [...(owner.get(r.type) || []), id]);
    return owner;
  }, [filters]);

  const update = (id: string, fn: (rules: TypeRule[]) => TypeRule[]) => {
    if (!filters) return;
    setFilters({ ...filters, [id]: { ...filters[id], rules: fn(filters[id].rules) } });
  };
  const toggleType = (id: string, type: string) => update(id, rules => rules.some(r => r.type === type) ? rules.filter(r => r.type !== type) : [...rules, { type }]);
  const setLimit = (id: string, type: string, key: 'minPrice' | 'maxPrice', v: string) =>
    update(id, rules => rules.map(r => r.type === type ? { ...r, [key]: v.trim() === '' ? undefined : Number(v) } : r));

  const save = async () => {
    if (!filters) return;
    setBusy(true);
    try {
      const r = await fetch('/api/channel-filters', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filters }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Save failed');
      const f = normalizeChannelFilters(j.filters);
      setFilters(f);
      setSaved(JSON.stringify(f));
      setStatus('Saved. New batches use these filters right away.');
    } catch (e: any) {
      setStatus(`Not saved: ${e.message}`);
    } finally {
      setBusy(false);
    }
  };

  const runTest = async () => {
    if (!testTitle.trim()) return;
    if (dirty) { setStatus('Save your changes first; the tester uses the saved filters.'); return; }
    try {
      const r = await fetch('/api/channel-filters/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: testTitle, price: testPrice || undefined }) });
      setTest(await r.json());
    } catch (e: any) {
      setStatus(`Test failed: ${e.message}`);
    }
  };

  return (
    <div className="mb-3 rounded-xl border border-zinc-800 bg-zinc-900/40">
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center justify-between px-3 py-2 text-left">
        <span className="flex items-center gap-2 text-sm font-semibold text-zinc-200">
          <Filter size={14} className="text-sky-400" /> Channel filters
          <span className="text-[11px] font-normal text-zinc-500">which products each channel uploads; off-niche products are never uploaded</span>
        </span>
        {open ? <ChevronDown size={14} className="text-zinc-500" /> : <ChevronRight size={14} className="text-zinc-500" />}
      </button>

      {open && (
        <div className="px-3 pb-3 space-y-3">
          {!filters ? (
            <div className="flex items-center gap-2 text-xs text-zinc-400"><Loader2 size={13} className="animate-spin" /> Loading filters…</div>
          ) : (
            <>
              {/* Tester */}
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5">
                <div className="text-[11px] font-semibold text-zinc-300 mb-1.5">Test a product</div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input value={testTitle} onChange={e => setTestTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && runTest()}
                    placeholder="Paste the Amazon product title" className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs text-zinc-100" />
                  <input value={testPrice} onChange={e => setTestPrice(e.target.value)} onKeyDown={e => e.key === 'Enter' && runTest()}
                    placeholder="Price, e.g. 449" className="sm:w-28 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs text-zinc-100" />
                  <button onClick={runTest} className="flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-sky-600/80 hover:bg-sky-600 text-xs font-semibold text-white">
                    <Search size={12} /> Check
                  </button>
                </div>
                {test && (
                  <div className="mt-2 text-[11px] leading-relaxed">
                    <div className={test.channelId ? 'text-emerald-300' : 'text-rose-300'}>
                      {test.channelId ? `→ Uploads to ${chName(test.channelId)}` : '✗ Not uploaded to any channel'} · {test.classification.typeLabel} ({test.classification.reason})
                    </div>
                    <ul className="mt-1 text-zinc-400">
                      {(Object.entries(test.perChannel) as [string, { ok: boolean; reason: string }][]).map(([id, v]) => (
                        <li key={id}><span className={v.ok ? 'text-emerald-400' : 'text-zinc-500'}>{v.ok ? '✓' : '·'}</span> {chName(id)}: {v.reason}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Per-channel editors */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                {FOCUS_CHANNEL_IDS.map(id => {
                  const f = filters[id];
                  if (!f) return null;
                  const on = new Set(f.rules.map(r => r.type));
                  return (
                    <div key={id} className="rounded-lg border border-zinc-800 bg-zinc-950/50 p-2.5">
                      <div className="flex items-baseline justify-between mb-1.5">
                        <span className="text-xs font-bold text-zinc-100">{chName(id)}</span>
                        <span className="text-[10px] text-zinc-500">{CHANNEL_PERSONAS[id]?.niche?.label}</span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {PRODUCT_TYPE_OPTIONS.map(t => {
                          const active = on.has(t.id);
                          const shared = (conflicts.get(t.id) || []).length > 1 && active;
                          return (
                            <button key={t.id} onClick={() => toggleType(id, t.id)}
                              title={shared ? `Also on ${(conflicts.get(t.id) || []).filter(x => x !== id).map(chName).join(', ')}: the first channel in routing order gets it` : ''}
                              className={`px-1.5 py-0.5 rounded-md border text-[10px] transition-all ${active
                                ? shared ? 'bg-amber-500/20 border-amber-500/60 text-amber-100' : 'bg-sky-500/20 border-sky-500/60 text-sky-100'
                                : 'bg-transparent border-zinc-800 text-zinc-500 hover:text-zinc-300'}`}>
                              {t.label}
                            </button>
                          );
                        })}
                      </div>
                      {f.rules.filter(r => ['laptop', 'chromebook', 'desktop'].includes(r.type) || r.minPrice !== undefined || r.maxPrice !== undefined).map(r => (
                        <div key={r.type} className="mt-1.5 flex items-center gap-1.5 text-[10px] text-zinc-400">
                          <span className="w-28 truncate">{PRODUCT_TYPE_OPTIONS.find(t => t.id === r.type)?.label} price</span>
                          <span>min $</span>
                          <input value={r.minPrice ?? ''} onChange={e => setLimit(id, r.type, 'minPrice', e.target.value)} className="w-16 bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-zinc-100" />
                          <span>max $</span>
                          <input value={r.maxPrice ?? ''} onChange={e => setLimit(id, r.type, 'maxPrice', e.target.value)} className="w-16 bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-zinc-100" />
                        </div>
                      ))}
                      <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-zinc-400">
                        <span className="shrink-0">Block words</span>
                        <input value={f.blockWords.join(', ')}
                          onChange={e => setFilters({ ...filters, [id]: { ...f, blockWords: e.target.value.split(',').map(w => w.trim().toLowerCase()).filter(Boolean) } })}
                          className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-zinc-100" />
                      </div>
                      <label className="mt-1.5 flex items-center gap-1.5 text-[10px] text-zinc-400">
                        <input type="checkbox" checked={f.requirePriceForLimits}
                          onChange={e => setFilters({ ...filters, [id]: { ...f, requirePriceForLimits: e.target.checked } })} />
                        Skip products with a price limit when the price is unknown
                      </label>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button onClick={save} disabled={!dirty || busy} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600/80 hover:bg-emerald-600 disabled:opacity-40 text-xs font-semibold text-white">
                  {busy ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save filters
                </button>
                <button onClick={() => setFilters(normalizeChannelFilters(JSON.parse(JSON.stringify(DEFAULT_CHANNEL_FILTERS))))} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300">
                  <RotateCcw size={12} /> Reset to defaults
                </button>
                {status && <span className="text-[11px] text-zinc-400">{status}</span>}
              </div>
              <p className="text-[10px] leading-snug text-zinc-500">
                How it works: the product type comes from the Amazon category and the product noun at the start of the title (so "Laptop Backpack" is a bag, not a laptop).
                Accessories, replacement parts and unclear titles are skipped. A picked channel is overridden when the product belongs to another channel, and the server refuses any off-filter upload.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
