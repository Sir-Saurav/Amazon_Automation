/**
 * Tests of the BelleBliss YouTube Shorts pipeline (src/pinterest/youtube.ts) against a local mock of
 * Zernio's API. Nothing is uploaded anywhere. Backs up and restores the YouTube state files.
 * Run: npx tsx scripts/test_youtube_shorts.ts   (needs rendered videos in data/pinterest/products/*)
 */
import fs from 'fs';
import path from 'path';
import http from 'http';

const ROOT = path.resolve('data/pinterest');
const FILES = ['youtube.json', 'youtube_queue.json', 'zernio.json'];
const backup = new Map<string, string | null>();
for (const f of FILES) { const p = path.join(ROOT, f); backup.set(f, fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null); }
const restore = () => { for (const [f, c] of backup) { const p = path.join(ROOT, f); if (c === null) { if (fs.existsSync(p)) fs.rmSync(p); } else fs.writeFileSync(p, c); } };

let fails = 0;
const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  → ${detail}`}`); if (!ok) fails++; };

const calls: { method: string; url: string; body: any }[] = [];
const mock = { postMode: 'ok' as 'ok' | 'limit' | 'bad', counter: 0, playlists: [] as { id: string; title: string }[] };
let port = 0;
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks);
    let body: any = null;
    try { body = raw.length && /json/.test(String(req.headers['content-type'])) ? JSON.parse(raw.toString()) : null; } catch { /* binary */ }
    calls.push({ method: req.method!, url: req.url!, body });
    const send = (code: number, o: any) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const u = req.url!;
    if (u.startsWith('/upload/')) { res.writeHead(200); return res.end(); }
    if (req.headers.authorization !== 'Bearer test-key') return send(401, { error: 'bad key' });
    if (req.method === 'GET' && u === '/v1/accounts') return send(200, { accounts: [{ _id: 'pin1', platform: 'pinterest', profileId: { _id: 'prof1' } }, { _id: 'yt1', platform: 'youtube', displayName: 'BelleBliss Fashions', isActive: true }] });
    if (req.method === 'GET' && u.startsWith('/v1/connect/youtube?')) return send(200, { authUrl: `https://accounts.google.com/o/oauth2/auth?x=1&${u.split('?')[1]}`, state: 's' });
    if (req.method === 'GET' && u === '/v1/accounts/yt1/youtube-playlists') return send(200, { playlists: mock.playlists });
    if (req.method === 'POST' && u === '/v1/accounts/yt1/youtube-playlists') { const p = { id: `PL${mock.playlists.length + 1}`, title: body.title }; mock.playlists.push(p); return send(200, { playlist: p }); }
    if (req.method === 'POST' && u === '/v1/media/presign') return send(200, { uploadUrl: `http://127.0.0.1:${port}/upload/${body.filename}`, publicUrl: `https://media.zernio.com/temp/${body.filename}` });
    if (req.method === 'POST' && u === '/v1/posts') {
      const id = `ytpost${++mock.counter}`;
      if (mock.postMode === 'bad') return send(400, { error: 'title invalid' });
      if (mock.postMode === 'limit') return send(207, { post: { _id: id, status: 'failed', platforms: [{ platform: 'youtube', status: 'failed', errorMessage: 'The user has exceeded the number of videos they may upload (uploadLimitExceeded)' }] } });
      return send(201, { post: { _id: id, status: body.publishNow ? 'published' : 'scheduled', platforms: [{ platform: 'youtube', status: body.publishNow ? 'published' : 'pending', ...(body.publishNow ? { platformPostUrl: `https://www.youtube.com/shorts/${id}` } : {}) }] } });
    }
    const gm = u.match(/^\/v1\/posts\/([\w-]+)$/);
    if (req.method === 'GET' && gm) return send(200, { post: { _id: gm[1], status: 'published', platforms: [{ platform: 'youtube', status: 'published', platformPostUrl: `https://www.youtube.com/shorts/${gm[1]}` }] } });
    if (req.method === 'GET' && u.startsWith('/v1/analytics?postId=')) return send(200, { analytics: { views: 3400, likes: 120, comments: 9 } });
    send(404, { error: `mock: no route ${req.method} ${u}` });
  });
});

(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => { port = (server.address() as any).port; r(); }));
  process.env.ZERNIO_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.ZERNIO_API_KEY = 'test-key';
  try {
    for (const f of FILES) { const p = path.join(ROOT, f); if (fs.existsSync(p)) fs.rmSync(p); }
    const Y = await import('../src/pinterest/youtube');
    const Z = await import('../src/pinterest/zernio');
    const { listPacks } = await import('../src/pinterest/studio');
    const { localDayKey, tzParts } = await import('../src/pinterest/scheduler');
    const { BANNED_WORDS } = await import('../src/pinterest/brand');
    Z.saveZernio({ accountId: 'pin1', username: 'bellebliss' });
    const packs = listPacks().filter((p) => p.assets.some((a) => a.kind === 'video'));
    if (!packs.length) throw new Error('need rendered Pinterest videos');
    const totalVideos = packs.reduce((n, p) => n + p.assets.filter((a) => a.kind === 'video' && fs.existsSync(path.join(ROOT, a.file))).length, 0);

    // ── SEO copy ──
    let titleOk = true, descOk = true, tagOk = true, bannedHit = '';
    for (const p of packs) {
      for (const a of p.assets.filter((x) => x.kind === 'video')) {
        const c = Y.buildYoutubeCopy(p, a.copyIndex, a.boardKey);
        if (c.title.length > 100 || !/#shorts$/.test(c.title)) titleOk = false;
        if (c.description.length > 5000 || !c.description.includes(p.link) || !c.description.includes('As an Amazon Associate') || c.description.includes('#CommissionsEarned')) descOk = false;
        const tagLen = c.tags.reduce((n, t) => n + t.length + (/\s/.test(t) ? 2 : 0), 0) + Math.max(0, c.tags.length - 1);
        if (tagLen > 500 || c.tags.some((t) => /[<>]/.test(t))) tagOk = false;
        const hashtags = c.description.match(/#\w+/g) || [];
        if (hashtags.length > 15) descOk = false;
        for (const w of BANNED_WORDS) if (new RegExp(`\\b${w}\\b`, 'i').test(`${c.title}\n${c.description}`.replace(/https?:\S+/g, ''))) bannedHit = `${w} in ${p.id}`;
      }
    }
    check('titles ≤ 100 chars and end with #shorts', titleOk);
    check('descriptions carry link + disclosure, ≤ 5000, ≤ 15 hashtags', descOk);
    check('tags within YouTube 500-char rule', tagOk);
    check('no banned house words in titles/descriptions', !bannedHit, bannedHit);
    const two = packs.find((p) => p.assets.filter((a) => a.kind === 'video').length >= 2);
    if (two) {
      const [a, b] = two.assets.filter((x) => x.kind === 'video');
      const c1 = Y.buildYoutubeCopy(two, a.copyIndex, a.boardKey);
      const c2 = Y.buildYoutubeCopy(two, b.copyIndex, b.boardKey, [c1.title]);
      check("a product's two videos get different titles", c1.title !== c2.title, c1.title);
    }
    check('colour codes cleaned', JSON.stringify(Y.cleanColors(['4#burnt Orange', 'P-black-2', '4#black', 'P-burgundy'])) === '["Burnt Orange","Black","Burgundy"]', JSON.stringify(Y.cleanColors(['4#burnt Orange', 'P-black-2', '4#black', 'P-burgundy'])));

    // ── connect ──
    const url = await Z.youtubeConnectUrl('http://localhost:4000/api/pinterest/youtube/connected');
    check('connect link uses the Pinterest profile', /profileId=prof1/.test(url) && /redirect_url=/.test(url), url);
    check('ticks do nothing before the channel is connected', (await Y.ytTick(listPacks), Y.loadYtQueue().length === 0));
    Y.saveYt({ accountId: 'yt1', displayName: 'BelleBliss Fashions', enabled: true, perDay: 3 });

    // ── planning ──
    const added = Y.autoAddAll(listPacks());
    check('every Pinterest video is queued once', added === totalVideos, `${added} vs ${totalVideos}`);
    check('re-running auto-add queues nothing twice', Y.autoAddAll(listPacks()) === 0);
    const q = Y.loadYtQueue();
    const tz = 'America/New_York';
    const perDay = new Map<string, typeof q>();
    for (const i of q) { const k = localDayKey(new Date(i.scheduledAt), tz); perDay.set(k, [...(perDay.get(k) || []), i]); }
    check('≤ 3 Shorts per ET day', [...perDay.values()].every((l) => l.length <= 3));
    check('one product per day', [...perDay.values()].every((l) => new Set(l.map((i) => i.packId)).size === l.length));
    const slots = new Set(Y.slotTimes(3));
    check('only at the peak slots (12:00, 17:00, 20:00 ET)', q.every((i) => { const p = tzParts(new Date(i.scheduledAt), tz); return slots.has(`${String(p.h).padStart(2, '0')}:${String(p.min).padStart(2, '0')}`); }));
    check('no two Shorts share a slot', new Set(q.map((i) => i.scheduledAt)).size === q.length);
    check('first slot is in the future', q.every((i) => new Date(i.scheduledAt).getTime() > Date.now()));
    Y.saveYt({ perDay: 5 });
    Y.replanYt();
    const q5 = Y.loadYtQueue();
    const days5 = new Set(q5.map((i) => localDayKey(new Date(i.scheduledAt), tz))).size;
    check('changing to 5/day re-plans into fewer days', days5 < perDay.size, `${days5} vs ${perDay.size}`);
    Y.saveYt({ perDay: 3 });
    Y.replanYt();

    // ── hand-off ──
    calls.length = 0;
    await Y.ytTick(listPacks);
    const sent = Y.loadYtQueue().filter((i) => i.status === 'remote');
    const posts = calls.filter((c) => c.method === 'POST' && c.url === '/v1/posts');
    check('due items are handed to Zernio (≤ 2 per tick)', sent.length >= 1 && sent.length <= 2 && posts.length === sent.length, `${sent.length} remote, ${posts.length} posts`);
    const body = posts[0]?.body;
    const psd = body?.platforms?.[0]?.platformSpecificData || {};
    check('post targets YouTube with scheduledFor', body?.platforms?.[0]?.platform === 'youtube' && !!body?.scheduledFor && !body?.publishNow);
    check('public, not for kids, Howto & Style', psd.visibility === 'public' && psd.madeForKids === false && psd.categoryId === '26');
    check('playlist from the Pinterest board', !!psd.playlistId && mock.playlists.length >= 1);
    check('first comment + tags sent', !!psd.firstComment && Array.isArray(body?.tags) && body.tags.length > 3);
    check('title sent ≤ 100', typeof psd.title === 'string' && psd.title.length <= 100 && /#shorts/.test(psd.title));
    const plBefore = mock.playlists.length;
    await Y.ytTick(listPacks);
    check('playlists are reused, not duplicated', mock.playlists.length <= plBefore + 2 && new Set(mock.playlists.map((p) => p.title)).size === mock.playlists.length);

    // ── sync + stats ──
    const synced = await Y.syncYtRemote();
    check('remote posts sync to published with a URL', synced >= 1 && Y.loadYtQueue().filter((i) => i.status === 'published').every((i) => /youtube\.com\/shorts\//.test(i.url || '')));
    await Y.refreshYtStats();
    check('views are collected', Y.ytStatus().views > 0);

    // ── failures ──
    mock.postMode = 'limit';
    const next = Y.loadYtQueue().find((i) => i.status === 'scheduled')!;
    await Y.publishYtItem(next.id).catch(() => {});
    const afterLimit = Y.loadYtQueue().find((i) => i.id === next.id)!;
    check('YouTube upload limit pauses the channel for a day', !!Y.loadYt().pausedUntil && afterLimit.status === 'scheduled' && new Date(afterLimit.scheduledAt).getTime() > Date.now() + 20 * 3600_000);
    calls.length = 0;
    await Y.ytTick(listPacks);
    check('no uploads while paused', !calls.some((c) => c.url === '/v1/posts'));
    Y.saveYt({ pausedUntil: undefined, pausedReason: undefined });
    mock.postMode = 'bad';
    const n2 = Y.loadYtQueue().find((i) => i.status === 'scheduled')!;
    await Y.publishYtItem(n2.id).catch(() => {});
    check('rejected content is marked failed (not retried forever)', Y.loadYtQueue().find((i) => i.id === n2.id)!.status === 'failed');
    mock.postMode = 'ok';
    const pubNow = await Y.publishYtItem(n2.id, { now: true });
    check('"Now" retries a failed Short and publishes it', pubNow.status === 'published');

    // ── missed slots ──
    const all = Y.loadYtQueue();
    const late = all.find((i) => i.status === 'scheduled')!;
    late.scheduledAt = new Date(Date.now() - 5 * 3600_000).toISOString();
    fs.writeFileSync(path.join(ROOT, 'youtube_queue.json'), JSON.stringify(all));
    calls.length = 0;
    Y.saveYt({ handoffHours: 1 });
    await Y.ytTick(listPacks);
    const moved = Y.loadYtQueue().find((i) => i.id === late.id)!;
    check('a slot missed while the PC was off moves forward (no burst)', new Date(moved.scheduledAt).getTime() > Date.now() || moved.status === 'remote');

    check('removing a waiting Short skips it', Y.removeYtItem(Y.loadYtQueue().find((i) => i.status === 'scheduled')!.id));
  } catch (e: any) {
    console.error('ERROR', e?.stack || e);
    fails++;
  } finally {
    restore();
    server.close();
    console.log(fails ? `\n${fails} check(s) FAILED` : '\nAll YouTube Shorts checks passed.');
    process.exit(fails ? 1 : 0);
  }
})();
