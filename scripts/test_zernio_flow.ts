/**
 * End-to-end test of the Zernio publisher against a local mock of Zernio's API (no real posting).
 * Covers: board create, presign + PUT upload (video + cover), post with scheduledFor and Pinterest
 * fields, idempotency key, hand-off → "remote", status sync → "published", stats mapping, cancel.
 * Backs up and restores data/pinterest state files. Run: npx tsx scripts/test_zernio_flow.ts
 */
import fs from 'fs';
import path from 'path';
import http from 'http';

const ROOT = path.resolve('data/pinterest');
const FILES = ['queue.json', 'settings.json', 'zernio.json', 'boards.json'];
const backup = new Map<string, string | null>();
for (const f of FILES) { const p = path.join(ROOT, f); backup.set(f, fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null); }
const restore = () => { for (const [f, c] of backup) { const p = path.join(ROOT, f); if (c === null) { if (fs.existsSync(p)) fs.rmSync(p); } else fs.writeFileSync(p, c); } };

let fails = 0;
const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  → ${detail}`}`); if (!ok) fails++; };

const calls: { method: string; url: string; body: any; headers: http.IncomingHttpHeaders; bytes: number }[] = [];
let postStatus = 'scheduled';
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks);
    let body: any = null;
    try { body = raw.length && /json/.test(String(req.headers['content-type'])) ? JSON.parse(raw.toString()) : null; } catch { /* binary */ }
    calls.push({ method: req.method!, url: req.url!, body, headers: req.headers, bytes: raw.length });
    const send = (code: number, o: any) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const u = req.url!;
    if (req.headers.authorization !== 'Bearer test-key' && !u.startsWith('/upload')) return send(401, { error: 'bad key', code: 'invalid_credentials' });
    if (req.method === 'GET' && u === '/v1/accounts') return send(200, { accounts: [{ _id: 'acc1', platform: 'pinterest', username: 'bellebliss' }, { _id: 'x', platform: 'tiktok' }] });
    if (req.method === 'GET' && u === '/v1/accounts/acc1/pinterest-boards') return send(200, { boards: [{ id: 'b-existing', name: 'Amazon Fashion Finds' }] });
    if (req.method === 'POST' && u === '/v1/accounts/acc1/pinterest-boards') return send(200, { board: { id: `b-${body.name.length}`, name: body.name } });
    if (req.method === 'POST' && u === '/v1/media/presign') return send(200, { uploadUrl: `http://127.0.0.1:${port}/upload/${body.filename}`, publicUrl: `https://media.zernio.com/temp/${body.filename}`, key: 'k' });
    if (req.method === 'PUT' && u.startsWith('/upload/')) { res.writeHead(200); return res.end(); }
    if (req.method === 'POST' && u === '/v1/posts') return send(201, { post: { _id: 'post1', status: body.publishNow ? 'published' : 'scheduled', platforms: [{ platform: 'pinterest', status: body.publishNow ? 'published' : 'pending' }] } });
    if (req.method === 'GET' && u === '/v1/posts/post1') return send(200, { post: { _id: 'post1', status: postStatus, platforms: [{ platform: 'pinterest', status: postStatus, platformPostId: '998877', platformPostUrl: 'https://www.pinterest.com/pin/998877/' }] } });
    if (req.method === 'GET' && u.startsWith('/v1/analytics?postId=post1')) return send(200, { postId: 'post1', analytics: { impressions: 1200, saves: 40, clicks: 25, views: 600 } });
    if (req.method === 'DELETE' && u === '/v1/posts/post1') return send(200, { ok: true });
    send(404, { error: `mock: no route ${req.method} ${u}` });
  });
});
let port = 0;

(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => { port = (server.address() as any).port; r(); }));
  process.env.ZERNIO_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.ZERNIO_API_KEY = 'test-key';
  try {
    for (const f of ['queue.json', 'boards.json', 'zernio.json']) { const p = path.join(ROOT, f); if (fs.existsSync(p)) fs.rmSync(p); }
    const Z = await import('../src/pinterest/zernio');
    const S = await import('../src/pinterest/scheduler');
    S.saveSettings({ publisher: 'zernio', autopublish: true, handoffHours: 72 });

    const accounts = await Z.listPinterestAccounts();
    check('only Pinterest accounts listed', accounts.length === 1 && accounts[0]._id === 'acc1', JSON.stringify(accounts));
    Z.saveZernio({ accountId: 'acc1', username: 'bellebliss' });
    check('publisher ready', S.publisherReady());

    const prod = path.join(ROOT, 'products', 'B0D8SKX6MC');
    const video = fs.readdirSync(prod).find((f) => /^video_.*\.mp4$/.test(f));
    if (!video) throw new Error('need a rendered video in data/pinterest/products/B0D8SKX6MC (run the studio once)');
    const cover = path.join(prod, video.replace('.mp4', '_cover.jpg'));
    const at = new Date(Date.now() + 26 * 3600_000).toISOString();
    const item = S.enqueue({ packId: 'test', kind: 'video', template: 'threeways', file: path.join(prod, video), cover, coverTime: 1.4,
      title: 'Velvet Maxi Dress Outfit for Holiday Parties', description: 'desc', altText: 'alt', link: 'https://www.amazon.com/dp/B0D8SKX6MC?tag=t-20',
      boardKey: 'holiday', extraBoards: ['dresses', 'date_night'], at });
    check('no board-save follow-ups with Zernio', S.loadQueue().filter((i) => i.kind === 'save').length === 0, JSON.stringify(S.loadQueue().map((i) => i.kind)));

    await S.tick();
    const after = S.loadQueue().find((i) => i.id === item.id)!;
    check('handed off within 72 h window → remote', after.status === 'remote' && after.remotePostId === 'post1', `${after.status} ${after.error || ''}`);
    check('board created for missing key', calls.some((c) => c.method === 'POST' && c.url.endsWith('/pinterest-boards') && c.body?.name === 'Holiday Party Outfits'));
    const puts = calls.filter((c) => c.method === 'PUT');
    check('video + cover uploaded (2 PUTs with bytes)', puts.length === 2 && puts.every((p) => p.bytes > 10_000), puts.map((p) => `${p.url}:${p.bytes}`).join(', '));
    const post = calls.find((c) => c.method === 'POST' && c.url === '/v1/posts')!;
    const psd = post?.body?.platforms?.[0]?.platformSpecificData || {};
    check('post has scheduledFor = slot (Zernio posts it)', post?.body?.scheduledFor === at && !post.body.publishNow, JSON.stringify(post?.body));
    check('Pinterest fields: title, boardId, link, coverImageUrl', psd.title?.startsWith('Velvet') && !!psd.boardId && psd.link?.includes('tag=') && psd.coverImageUrl?.includes('_cover.jpg'), JSON.stringify(psd));
    check('mediaItems video url from presign', post?.body?.mediaItems?.[0]?.type === 'video' && post.body.mediaItems[0].url.startsWith('https://media.zernio.com/'), JSON.stringify(post?.body?.mediaItems));
    check('idempotency key set', post?.headers['idempotency-key'] === `bellebliss-${item.id}`, String(post?.headers['idempotency-key']));
    check('timezone sent', post?.body?.timezone === 'America/New_York');

    // Slot time arrives → Zernio published it → sync picks that up.
    S.updateItem(item.id, { scheduledAt: new Date(Date.now() - 60_000).toISOString() });
    postStatus = 'published';
    await S.syncRemote();
    const pub = S.loadQueue().find((i) => i.id === item.id)!;
    check('status synced → published with pin URL', pub.status === 'published' && pub.pinId === '998877' && pub.remoteUrl?.includes('998877'), JSON.stringify(pub));

    S.updateItem(item.id, { publishedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() });
    await S.refreshAnalytics();
    const st = S.loadQueue().find((i) => i.id === item.id)!.stats;
    check('stats mapped (impressions/saves/clicks)', st?.IMPRESSION === 1200 && st?.SAVE === 40 && st?.OUTBOUND_CLICK === 25, JSON.stringify(st));

    // Cancel a pin Zernio is holding.
    S.updateItem(item.id, { status: 'remote' });
    await S.cancelItem(item.id);
    check('cancel deletes on Zernio + removes locally', calls.some((c) => c.method === 'DELETE' && c.url === '/v1/posts/post1') && !S.loadQueue().some((i) => i.id === item.id));
  } catch (e: any) {
    console.error('ERROR', e?.message || e);
    fails++;
  } finally {
    restore();
    server.close();
  }
  console.log(fails ? `\n${fails} failure(s)` : '\nAll Zernio flow checks passed.');
  process.exit(fails ? 1 : 0);
})();
