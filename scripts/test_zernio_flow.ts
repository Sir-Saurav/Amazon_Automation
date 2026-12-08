/**
 * End-to-end tests of the Zernio publisher + publish guard against a local mock of Zernio's API.
 * Nothing is posted anywhere. Backs up and restores data/pinterest state files.
 * Run: npx tsx scripts/test_zernio_flow.ts   (needs one rendered video in data/pinterest/products/*)
 */
import fs from 'fs';
import path from 'path';
import http from 'http';

const ROOT = path.resolve('data/pinterest');
const FILES = ['queue.json', 'settings.json', 'zernio.json', 'boards.json', 'guard.json'];
const backup = new Map<string, string | null>();
for (const f of FILES) { const p = path.join(ROOT, f); backup.set(f, fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null); }
const restore = () => { for (const [f, c] of backup) { const p = path.join(ROOT, f); if (c === null) { if (fs.existsSync(p)) fs.rmSync(p); } else fs.writeFileSync(p, c); } };

let fails = 0;
const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  → ${detail}`}`); if (!ok) fails++; };

// ── mock Zernio ──
type Call = { method: string; url: string; body: any; headers: http.IncomingHttpHeaders; bytes: number };
const calls: Call[] = [];
const mock = {
  postMode: 'ok' as 'ok' | 'user_content' | 'cooldown429' | 'publish207' | 'dup409',
  postStatus: 'scheduled',
  postError: { message: '', category: '' },
  rateLimitedUntil: null as string | null,
  postCounter: 0,
};
let port = 0;
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks);
    let body: any = null;
    try { body = raw.length && /json/.test(String(req.headers['content-type'])) ? JSON.parse(raw.toString()) : null; } catch { /* binary */ }
    calls.push({ method: req.method!, url: req.url!, body, headers: req.headers, bytes: raw.length });
    const send = (code: number, o: any, h: Record<string, string> = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...h }); res.end(JSON.stringify(o)); };
    const u = req.url!;
    if (u.startsWith('/upload/')) { res.writeHead(200); return res.end(); }
    if (req.headers.authorization !== 'Bearer test-key') return send(401, { error: 'bad key', code: 'invalid_credentials' });
    if (req.method === 'GET' && u === '/v1/accounts') return send(200, { accounts: [{ _id: 'acc1', platform: 'pinterest', username: 'bellebliss', isActive: true, rateLimitedUntil: mock.rateLimitedUntil }, { _id: 'x', platform: 'tiktok' }] });
    if (req.method === 'GET' && u.startsWith('/v1/accounts/health')) return send(200, { accounts: [{ accountId: 'acc1', status: 'healthy', canPost: true, needsReconnect: false, issues: [] }] });
    if (req.method === 'GET' && u === '/v1/accounts/acc1/pinterest-boards') return send(200, { boards: [{ id: 'b-existing', name: 'Amazon Fashion Finds' }] });
    if (req.method === 'POST' && u === '/v1/accounts/acc1/pinterest-boards') return send(200, { board: { id: `b-${body.name.length}`, name: body.name } });
    if (req.method === 'POST' && u === '/v1/media/presign') return send(200, { uploadUrl: `http://127.0.0.1:${port}/upload/${body.filename}`, publicUrl: `https://media.zernio.com/temp/${body.filename}`, key: 'k', expiresIn: 3600 });
    if (req.method === 'POST' && u === '/v1/posts') {
      const id = `post${++mock.postCounter}`;
      if (mock.postMode === 'user_content') return send(400, { error: 'title too long', type: 'invalid_request_error', code: 'invalid_field_value' });
      if (mock.postMode === 'cooldown429') return send(429, { error: 'Account is in a publishing cooldown', code: 'rate_limited', details: { retryAfterSeconds: 1200 } }, { 'Retry-After': '1200' });
      if (mock.postMode === 'dup409') return send(409, { error: 'Duplicate content', accountId: 'acc1', platform: 'pinterest', existingPostId: 'post-existing' });
      if (mock.postMode === 'publish207') return send(207, { post: { _id: id, status: 'failed', platforms: [{ platform: 'pinterest', status: 'failed', errorMessage: 'Invalid URL or request data.', errorCategory: 'user_content' }] }, error: 'All platforms failed' });
      return send(201, { post: { _id: id, status: body.publishNow ? 'published' : 'scheduled', platforms: [{ platform: 'pinterest', status: body.publishNow ? 'published' : 'pending', ...(body.publishNow ? { platformPostId: `pin-${id}` } : {}) }] } });
    }
    const gm = u.match(/^\/v1\/posts\/([\w-]+)$/);
    if (req.method === 'GET' && gm) return send(200, { post: { _id: gm[1], status: mock.postStatus, platforms: [{ platform: 'pinterest', status: mock.postStatus, platformPostId: '998877', platformPostUrl: 'https://www.pinterest.com/pin/998877/', errorMessage: mock.postError.message || undefined, errorCategory: mock.postError.category || undefined }] } });
    if (req.method === 'GET' && u.startsWith('/v1/analytics?postId=')) return send(200, { analytics: { impressions: 1200, saves: 40, clicks: 25, views: 600 } });
    if (req.method === 'DELETE' && gm) return send(200, { ok: true });
    send(404, { error: `mock: no route ${req.method} ${u}` });
  });
});

(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => { port = (server.address() as any).port; r(); }));
  process.env.ZERNIO_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.ZERNIO_API_KEY = 'test-key';
  try {
    for (const f of FILES) { const p = path.join(ROOT, f); if (fs.existsSync(p)) fs.rmSync(p); }
    const Z = await import('../src/pinterest/zernio');
    const S = await import('../src/pinterest/scheduler');
    const { preflight } = await import('../src/pinterest/preflight');
    S.saveSettings({ publisher: 'zernio', autopublish: true, handoffHours: 72, minGapMinutes: 80 });
    Z.saveZernio({ accountId: 'acc1', username: 'bellebliss' });

    const prodDir = fs.readdirSync(path.join(ROOT, 'products')).map((d) => path.join(ROOT, 'products', d)).find((d) => fs.readdirSync(d).some((f) => /^video_.*\.mp4$/.test(f)));
    if (!prodDir) throw new Error('need a rendered video in data/pinterest/products/* (create one product in the studio first)');
    const video = path.join(prodDir, fs.readdirSync(prodDir).find((f) => /^video_.*\.mp4$/.test(f))!);
    const cover = video.replace('.mp4', '_cover.jpg');
    const base = { kind: 'video' as const, template: 'threeways', file: video, cover, coverTime: 1.4, title: 'Velvet Maxi Dress Outfit for Holiday Parties', description: 'desc', altText: 'alt', link: 'https://www.amazon.com/dp/B0D8SKX6MC?tag=t-20', boardKey: 'holiday' };
    const reset = () => { for (const f of ['queue.json', 'guard.json']) { const p = path.join(ROOT, f); if (fs.existsSync(p)) fs.rmSync(p); } calls.length = 0; mock.postMode = 'ok'; mock.postStatus = 'scheduled'; mock.postError = { message: '', category: '' }; mock.rateLimitedUntil = null; };
    const posts = () => calls.filter((c) => c.method === 'POST' && c.url === '/v1/posts');
    const H = 3600_000;

    // 1. Preflight (local, before any API call)
    check('preflight passes the real rendered video', preflight({ ...base }).length === 0, preflight({ ...base }).join('; '));
    const badTitle = preflight({ ...base, title: 'x'.repeat(120) });
    check('preflight catches 120-char title', badTitle.some((p) => /title/.test(p)), badTitle.join('; '));
    check('preflight catches missing file', preflight({ ...base, file: video + '.missing' }).some((p) => /missing/.test(p)));
    check('preflight catches http link', preflight({ ...base, link: 'http://amazon.com/x' }).some((p) => /https/.test(p)));

    // 2. Happy path: hand-off inside window
    reset();
    const at = new Date(Date.now() + 26 * H).toISOString();
    const item = S.enqueue({ ...base, packId: 'p1', extraBoards: ['dresses'], at });
    check('no board-save follow-ups with Zernio', S.loadQueue().every((i) => i.kind !== 'save'));
    await S.tick();
    let it = S.loadQueue().find((i) => i.id === item.id)!;
    check('hand-off → remote, scheduledFor = slot', it.status === 'remote' && posts()[0]?.body?.scheduledFor === at, `${it.status} ${it.error || ''}`);
    check('idempotency key carries attempt (a0)', posts()[0]?.headers['idempotency-key'] === `bellebliss-${item.id}-a0`, String(posts()[0]?.headers['idempotency-key']));
    const psd = posts()[0]?.body?.platforms?.[0]?.platformSpecificData || {};
    check('Pinterest fields sent (title/boardId/link/cover)', !!psd.title && !!psd.boardId && psd.link?.includes('tag=') && psd.coverImageUrl?.includes('_cover'), JSON.stringify(psd));
    check('account health checked before hand-off', calls.some((c) => c.url === '/v1/accounts') && calls.findIndex((c) => c.url === '/v1/accounts') < calls.findIndex((c) => c.url === '/v1/posts'));
    S.updateItem(item.id, { scheduledAt: new Date(Date.now() - 60_000).toISOString() });
    mock.postStatus = 'published';
    await S.syncRemote();
    it = S.loadQueue().find((i) => i.id === item.id)!;
    check('sync → published with pin URL', it.status === 'published' && it.remoteUrl?.includes('998877'), JSON.stringify(it));

    // 3. Preflight failure never reaches Zernio
    reset();
    const bad = S.enqueue({ ...base, packId: 'p2', title: 'y'.repeat(130), at: new Date(Date.now() + 5 * H).toISOString() });
    await S.tick();
    it = S.loadQueue().find((i) => i.id === bad.id)!;
    check('bad pin → failed locally, 0 posts sent, no failure counted', it.status === 'failed' && /Preflight/.test(it.error || '') && posts().length === 0 && S.guardStatus().failuresLastHour === 0, `${it.status} posts=${posts().length} f=${S.guardStatus().failuresLastHour}`);

    // 4. Permanent rejection (400) → failed, counted
    reset();
    mock.postMode = 'user_content';
    const rej = S.enqueue({ ...base, packId: 'p3', at: new Date(Date.now() + 5 * H).toISOString() });
    await S.tick();
    it = S.loadQueue().find((i) => i.id === rej.id)!;
    check('400 → failed (needs a fix), 1 failure recorded', it.status === 'failed' && S.guardStatus().failuresLastHour === 1, `${it.status} ${S.guardStatus().failuresLastHour}`);

    // 5. Circuit breaker: 2nd failure in an hour → pause, further pins wait
    const rej2 = S.enqueue({ ...base, packId: 'p4', at: new Date(Date.now() + 9 * H).toISOString() });
    await S.tick();
    let g = S.guardStatus();
    check('2 failures/hour → safety pause (breaker)', g.paused && g.pauseKind === 'breaker', JSON.stringify(g));
    const sentBefore = posts().length;
    mock.postMode = 'ok';
    S.enqueue({ ...base, packId: 'p5', at: new Date(Date.now() + 12 * H).toISOString() });
    await S.tick();
    check('while paused nothing is sent', posts().length === sentBefore, `${posts().length} vs ${sentBefore}`);
    S.resumeGuard();
    check('Resume clears the pause', !S.guardStatus().paused);
    void rej2;

    // 6. Cooldown 429 (Retry-After 1200 s) → pause until it ends, pin moved past it, not marked failed
    reset();
    mock.postMode = 'cooldown429';
    const cd = S.enqueue({ ...base, packId: 'p6', at: new Date(Date.now() + 3 * H).toISOString() });
    await S.tick();
    it = S.loadQueue().find((i) => i.id === cd.id)!;
    g = S.guardStatus();
    check('cooldown → pause(kind cooldown), pin rescheduled after pause', g.paused && g.pauseKind === 'cooldown' && it.status === 'scheduled' && new Date(it.scheduledAt).getTime() > new Date(g.pausedUntil!).getTime(), `${JSON.stringify(g)} ${it.status} ${it.scheduledAt}`);
    check('cooldown 429 was not retried in a loop', posts().length === 1, String(posts().length));

    // 7. 207 (created but Pinterest rejected) → treated as failure
    reset();
    mock.postMode = 'publish207';
    const p207 = S.enqueue({ ...base, packId: 'p7', at: new Date(Date.now() + 4 * H).toISOString() });
    await S.publishItem(p207.id, { now: true }).catch(() => {});
    it = S.loadQueue().find((i) => i.id === p207.id)!;
    check('207 → failed with Pinterest reason (not shown as success)', it.status === 'failed' && /Invalid URL/.test(it.error || ''), `${it.status} ${it.error}`);

    // 8. 409 duplicate → adopt existing post instead of failing
    reset();
    mock.postMode = 'dup409';
    const dup = S.enqueue({ ...base, packId: 'p8', at: new Date(Date.now() + 4 * H).toISOString() });
    await S.tick();
    it = S.loadQueue().find((i) => i.id === dup.id)!;
    check('409 duplicate → linked to existing Zernio post', it.status === 'remote' && it.remotePostId === 'post-existing', `${it.status} ${it.remotePostId} ${it.error}`);

    // 9. Missed slots after downtime → fresh slots, no burst
    reset();
    const missed = [1, 2, 3, 4].map((n) => S.enqueue({ ...base, packId: `m${n}`, at: new Date(Date.now() - n * 5 * H).toISOString() }));
    await S.tick();
    const moved = missed.map((m) => S.loadQueue().find((i) => i.id === m.id)!);
    const times = moved.map((m) => new Date(m.scheduledAt).getTime()).sort((a, b) => a - b);
    const minGap = Math.min(...times.slice(1).map((t, i) => t - times[i]));
    check('4 missed pins → all moved to the future, ≥ gap apart', moved.every((m) => new Date(m.scheduledAt).getTime() > Date.now()) && minGap >= S.loadSettings().minGapMinutes * 60_000, `gap=${Math.round(minGap / 60000)}m ${moved.map((m) => m.status).join(',')}`);
    check('no publishNow burst', posts().every((p) => !p.body?.publishNow), String(posts().filter((p) => p.body?.publishNow).length));

    // 10. Caps: a 5th pin within one hour of four already-sent pins is moved, not sent
    reset();
    const t0 = Date.now() + 10 * H;
    for (const [n, off] of [[1, -50], [2, -35], [3, -20], [4, -5]] as const) { const x = S.enqueue({ ...base, packId: `c${n}`, at: new Date(t0 + off * 60_000).toISOString() }); S.updateItem(x.id, { status: 'remote', remotePostId: `r${n}` }); }
    const fifth = S.enqueue({ ...base, packId: 'c5', at: new Date(t0).toISOString() });
    S.updateItem(fifth.id, { scheduledAt: new Date(t0).toISOString() });
    await S.publishItem(fifth.id).catch(() => {});
    it = S.loadQueue().find((i) => i.id === fifth.id)!;
    check('5th pin inside one hour → rescheduled, 0 posts', it.status === 'scheduled' && new Date(it.scheduledAt).getTime() > t0 && posts().length === 0, `${it.status} ${it.scheduledAt} posts=${posts().length}`);

    // 10b. One pin per product per day: a product's 4 designs land on 4 different days
    reset();
    S.saveSettings({ minGapMinutes: 20, samePackGapMinutes: 60, activeStart: '00:00', activeEnd: '23:55' });
    const four = [1, 2, 3, 4].map((n) => S.enqueue({ ...base, packId: 'fast', boardKey: ['holiday', 'dresses', 'date_night', 'amazon_finds'][n - 1] }));
    const ft = four.map((x) => new Date(S.loadQueue().find((i) => i.id === x.id)!.scheduledAt).getTime()).sort((a, b) => a - b);
    const spanH = (ft[3] - ft[0]) / H;
    const days = new Set(ft.map((t) => S.localDayKey(new Date(t), 'America/New_York')));
    check('4 designs of one product go out on 4 different days (never the same link twice a day)', days.size === 4 && spanH <= 4 * 24, `span=${spanH.toFixed(2)}h days=${[...days].join(',')}`);
    const other = S.enqueue({ ...base, packId: 'other', boardKey: 'cozy' });
    const ot = new Date(S.loadQueue().find((i) => i.id === other.id)!.scheduledAt).getTime();
    const gapMs = S.effectiveGapMinutes(S.loadSettings()) * 60_000;
    check(`a different product keeps the even spacing (≥ ${gapMs / 60_000} min from every pin, no long hole)`, ft.every((t) => Math.abs(t - ot) >= gapMs - 1000) && ot <= ft[3] + gapMs + 5 * 60_000, new Date(ot).toISOString());

    // 10c. Times typed as "6:00 am" / erased are repaired, never stored broken ("Invalid time value")
    S.saveSettings({ activeStart: '6:00 am', activeEnd: '10:30 pm' });
    const tw = S.loadSettings();
    check('"6:00 am"–"10:30 pm" saved as 06:00–22:30', tw.activeStart === '06:00' && tw.activeEnd === '22:30', `${tw.activeStart}-${tw.activeEnd}`);
    S.saveSettings({ activeStart: '', activeEnd: '' });
    const te = S.loadSettings();
    let threw = '';
    try { S.findSlot([], { packId: 'z', boardKey: 'cozy' }).toISOString(); } catch (e: any) { threw = e.message; }
    check('erased times fall back to a valid window and slots still work', /^\d\d:\d\d$/.test(te.activeStart) && /^\d\d:\d\d$/.test(te.activeEnd) && !threw, `${te.activeStart}-${te.activeEnd} ${threw}`);
    S.saveSettings({ minGapMinutes: 80, activeStart: '07:00', activeEnd: '23:30' });

    // 11. Account in Zernio cooldown (rateLimitedUntil) → no hand-off at all
    reset();
    mock.rateLimitedUntil = new Date(Date.now() + 40 * 60_000).toISOString();
    S.enqueue({ ...base, packId: 'a1', at: new Date(Date.now() + 5 * H).toISOString() });
    await S.tick();
    g = S.guardStatus();
    check('account cooldown → paused, nothing sent', g.paused && g.pauseKind === 'cooldown' && posts().length === 0, `${JSON.stringify(g)} posts=${posts().length}`);

    // 12. Remote post fails later with a transient platform error → rescheduled, attempt+1, new key next time
    reset();
    const tr = S.enqueue({ ...base, packId: 't1', at: new Date(Date.now() + 2 * H).toISOString() });
    await S.tick();
    S.updateItem(tr.id, { scheduledAt: new Date(Date.now() - 60_000).toISOString() });
    mock.postStatus = 'failed';
    mock.postError = { message: 'Pinterest 503', category: 'platform_error' };
    await S.syncRemote();
    it = S.loadQueue().find((i) => i.id === tr.id)!;
    check('remote transient failure → rescheduled with attempts=1', it.status === 'scheduled' && it.attempts === 1 && !it.remotePostId, `${it.status} a=${it.attempts}`);
    mock.postStatus = 'scheduled'; mock.postError = { message: '', category: '' };
    S.resumeGuard();
    S.updateItem(tr.id, { scheduledAt: new Date(Date.now() + 3 * H).toISOString() });
    await S.tick();
    const last = posts()[posts().length - 1];
    check('retry uses a new idempotency key (a1)', last?.headers['idempotency-key'] === `bellebliss-${tr.id}-a1`, String(last?.headers['idempotency-key']));

    // 13. Stats mapping + cancel
    S.updateItem(tr.id, { status: 'published', publishedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(), via: 'zernio', remotePostId: 'post-x' });
    await S.refreshAnalytics();
    const st = S.loadQueue().find((i) => i.id === tr.id)!.stats;
    check('stats mapped (impressions/saves/clicks)', st?.IMPRESSION === 1200 && st?.SAVE === 40 && st?.OUTBOUND_CLICK === 25, JSON.stringify(st));
    S.updateItem(tr.id, { status: 'remote', remotePostId: 'post-x' });
    await S.cancelItem(tr.id);
    check('cancel deletes on Zernio + removes locally', calls.some((c) => c.method === 'DELETE' && c.url === '/v1/posts/post-x') && !S.loadQueue().some((i) => i.id === tr.id));

    // 14. Settings clamps
    S.saveSettings({ minGapMinutes: 5, dailyCap: 60, handoffHours: 400 });
    const s = S.loadSettings();
    check('settings clamped (gap≥10, cap≤24, hand-off≤120 h)', s.minGapMinutes === 10 && s.dailyCap === 24 && s.handoffHours === 120, JSON.stringify({ g: s.minGapMinutes, c: s.dailyCap, h: s.handoffHours }));
  } catch (e: any) {
    console.error('ERROR', e?.stack || e);
    fails++;
  } finally {
    restore();
    server.close();
  }
  console.log(fails ? `\n${fails} failure(s)` : '\nAll Zernio flow checks passed.');
  process.exit(fails ? 1 : 0);
})();
