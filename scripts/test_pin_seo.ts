/**
 * Checks the Pinterest search copy (src/pinterest/pinSeo.ts) on every real product pack, and the earned
 * daily cap. Read-only: nothing is written or posted.
 * Run: npx tsx scripts/test_pin_seo.ts
 */
import { listPacks } from '../src/pinterest/studio';
import { seoTitle, seoDescription, searchPhrases, fixCase, tidyDetail, PIN_DISCLOSURE } from '../src/pinterest/pinSeo';
import * as S from '../src/pinterest/scheduler';
import { BANNED_WORDS } from '../src/pinterest/brand';

let fails = 0;
const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  → ${detail}`}`); if (!ok) fails++; };

const packs = listPacks();
const used: string[] = [];
const bad: Record<string, string[]> = { len: [], dup: [], casing: [], lead: [], tags: [], disclosure: [], brand: [], banned: [], raw: [], sameAngle: [] };
for (const p of packs) {
  const brand = p.sourceTitle.split(' ')[0];
  const mine: string[] = [];
  for (const a of p.assets) {
    const t = seoTitle(p, a.copyIndex, a.boardKey, used);
    const d = seoDescription(p, a.copyIndex, t, a.boardKey, p.link);
    if (t.length < 40 || t.length > 100) bad.len.push(t);
    if (used.map((x) => x.toLowerCase()).includes(t.toLowerCase())) bad.dup.push(t);
    if (/'S\b/.test(t)) bad.casing.push(t);
    const first = d.split(/(?<=\.)\s/)[0].toLowerCase();
    if (!searchPhrases(p, a.boardKey).some((k) => first.includes(k))) bad.lead.push(first);
    if ((d.match(/#\w+/g) || []).length > 3) bad.tags.push(t);
    if (!d.includes(PIN_DISCLOSURE) || !d.includes(p.link)) bad.disclosure.push(t);
    if (brand.length > 3 && /^[A-Z][a-z]+[A-Z]|^[A-Z]{4,}$/.test(brand) && t.includes(brand)) bad.brand.push(t);
    const text = `${t} ${d.replace(/https?:\S+/g, '')}`;
    for (const w of BANNED_WORDS) if (new RegExp(`\\b${w}\\b`, 'i').test(text)) bad.banned.push(`${w}: ${t}`);
    if (/shell\s*\d|[A-Z]{5,} [A-Z]{4,}:/.test(d)) bad.raw.push(t);
    mine.push(t);
    used.push(t);
  }
  // A product's designs must not share the same opening (different search angles).
  const heads = mine.map((t) => t.split(/[:|]/)[0].trim().toLowerCase());
  if (mine.length >= 3 && new Set(heads).size < Math.min(3, mine.length)) bad.sameAngle.push(mine.join(' / '));
}
check(`titles 40-100 chars (${used.length} designs)`, !bad.len.length, bad.len.slice(0, 3).join(' | '));
check('no title reused anywhere on the account', !bad.dup.length, bad.dup.slice(0, 3).join(' | '));
check("casing fixed (no \"Year'S\")", !bad.casing.length, bad.casing.slice(0, 3).join(' | '));
check('search phrase in the first sentence', !bad.lead.length, bad.lead.slice(0, 3).join(' | '));
check('≤ 3 hashtags', !bad.tags.length);
check('affiliate link + disclosure in every description', !bad.disclosure.length);
check('no banned house words', !bad.banned.length, bad.banned.slice(0, 3).join(' | '));
check('no raw listing codes / shouting', !bad.raw.length, bad.raw.slice(0, 3).join(' | '));
check("a product's designs use different angles", bad.sameAngle.length <= Math.ceil(packs.length * 0.05), `${bad.sameAngle.length}: ${bad.sameAngle.slice(0, 2).join(' || ')}`);

check('fixCase', fixCase("new year'S eve outfit: nye sequin v-neck dress") === "New Year's Eve Outfit: NYE Sequin V-Neck Dress", fixCase("new year'S eve outfit: nye sequin v-neck dress"));
check('tidyDetail drops codes and shouting', tidyDetail('Shell1:75%Nylon, 18%Lurex, 7% Spandex; Shell 2 : 100% polyester') === null && tidyDetail('CHIC DESIGN: this dress has a sweetheart neckline') === 'This dress has a sweetheart neckline', String(tidyDetail('CHIC DESIGN: this dress has a sweetheart neckline')));

// Earned cap: suppressed reach → small, distinct volume; strong reach → more.
const mk = (imp: number, n: number): S.QueueItem[] => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, packId: 'p', kind: 'image', template: 'x', title: 't', description: '', altText: '', link: '', boardKey: 'b', status: 'published', attempts: 0, createdAt: '', scheduledAt: new Date(Date.now() - 5 * 86_400_000).toISOString(), publishedAt: new Date(Date.now() - 5 * 86_400_000).toISOString(), stats: { IMPRESSION: imp } } as S.QueueItem));
check('earned cap: ~0 reach → 5/day', S.earnedCap(mk(1, 40)) === 5);
check('earned cap: too little data → 5/day', S.earnedCap(mk(500, 5)) === 5);
check('earned cap: 60 avg → 8/day', S.earnedCap(mk(60, 40)) === 8);
check('earned cap: 400 avg → 18/day', S.earnedCap(mk(400, 40)) === 18);
const t = S.traction();
console.log(`  live account: ${t.pins} pins with stats (3-30 days old), avg ${t.avgImpressions} impressions → earned cap ${S.earnedCap()}/day`);

console.log(fails ? `\n${fails} check(s) FAILED` : '\nAll Pinterest SEO checks passed.');
process.exit(fails ? 1 : 0);
