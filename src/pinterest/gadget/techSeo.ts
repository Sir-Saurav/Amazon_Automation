/**
 * Gadget Space search copy (titles + descriptions), finalised when a design is scheduled.
 *
 * Lessons from BelleBliss (2026-12-05: 428 pins → ~120 impressions) baked in from day one:
 *  - Every title is unique on the account, 40-100 chars, search phrase FIRST.
 *  - Each design of a product targets a DIFFERENT search: 0 the product search, 1 the setup/room idea
 *    of its board, 2 the feature people look for, 3 the gift/season search. Near-identical affiliate
 *    pins read as spam to Pinterest; different angles read as different useful pins.
 *  - Description: the search phrase in the first sentence, 2 grounded feature lines, who it's for,
 *    a reason to tap, the link, the disclosure, ≤ 3 hashtags.
 */
import { fixCase } from '../pinSeo';
import { GADGET_DISCLOSURE, activeTechThemes, gadgetBoardByKey } from './brand';
import { clean, type TechPack } from './techCopy';

const BOARD_ANGLE: Record<string, string> = {
  desk_setup: 'desk setup idea', gaming_setup: 'gaming setup idea', smart_home: 'smart home gadget', audio: 'wireless audio pick',
  phone_accessories: 'phone accessory worth it', travel_tech: 'travel tech essential', kitchen_gadgets: 'kitchen gadget idea',
  fitness_tech: 'fitness tech find', car_gadgets: 'car gadget idea', creator_gear: 'creator gear idea', home_office: 'home office essential',
  lighting: 'room lighting idea', self_care_tech: 'self care gadget', tech_gifts: 'tech gift idea', stocking_stuffers: 'stocking stuffer idea',
  dorm_tech: 'dorm room essential', cool_gadgets: 'cool gadget', amazon_tech: 'Amazon tech find',
};

const shortTitle = (t: string) => {
  let s = fixCase(t).replace(/\bUsb\b/g, 'USB').replace(/\bUsb-c\b/gi, 'USB-C').replace(/\bWi-fi\b/g, 'Wi-Fi').replace(/\bLed\b/g, 'LED').replace(/\bRgb\b/g, 'RGB').replace(/\bAnc\b/g, 'ANC').replace(/\bHdmi\b/g, 'HDMI').replace(/\bIphone\b/g, 'iPhone').replace(/\bMagsafe\b/g, 'MagSafe');
  if (s.length > 100) s = s.slice(0, 100).replace(/\s+\S*$/, '').replace(/[:|&,\-–]\s*$/, '');
  return s;
};

/** Keep model tokens (HS103, R1280T) in their original case after fixCase lowered them. */
function restoreTokens(t: string, pack: TechPack): string {
  let out = t;
  for (const tok of clean(pack.shortName).split(' ')) if (/[A-Z].*\d|\d.*[A-Z]|^[A-Z]{2,}$/.test(tok)) out = out.replace(new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'ig'), tok);
  return out;
}

export function techSeoTitle(pack: TechPack, variant: number, boardKey: string, used: Iterable<string> = []): string {
  const taken = new Set([...used].map((t) => clean(t).toLowerCase()));
  const k = (i: number) => pack.searchPhrases[i % Math.max(1, pack.searchPhrases.length)] || `${pack.productType} ideas`;
  const name = pack.shortName;
  const f0 = pack.features[variant % Math.max(1, pack.features.length)];
  const f1 = pack.features[(variant + 1) % Math.max(1, pack.features.length)];
  const angle = BOARD_ANGLE[boardKey] || gadgetBoardByKey(boardKey)?.name.toLowerCase() || 'cool gadget';
  const theme = activeTechThemes()[0];
  const spec = pack.specs[0];
  const lname = name.toLowerCase();
  // A phrase the name already contains ("smart plug" in "Kasa Smart Plug HS103") would make the title stutter.
  const fresh = (i: number) => { for (let j = 0; j < pack.searchPhrases.length; j++) { const q = k(i + j); if (!lname.includes(q.toLowerCase())) return q; } return angle; };
  // The board's own search phrase where the pack has one (gift board → gift phrase), else its angle.
  const bw = (gadgetBoardByKey(boardKey)?.name || '').toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  const boardPhrase = pack.searchPhrases.find((q) => bw.some((w) => q.toLowerCase().includes(w)) && !lname.includes(q.toLowerCase())) || angle;
  const feat = (f: typeof f0) => (f ? f.headline.charAt(0).toUpperCase() + f.headline.slice(1) : '');
  // "<feature> with the <name>" only when the feature line doesn't already name the product.
  const nameWords = lname.split(/\W+/).filter((w) => w.length > 3);
  const withName = (f: typeof f0) => (!f ? name : nameWords.some((w) => f.headline.toLowerCase().includes(w)) ? `${name} – ${feat(f)}` : `${feat(f)} with the ${name}`);
  const angles: string[][] = [
    [lname.includes(k(0).toLowerCase()) ? `${name}: ${feat(f0)} | ${fresh(1)}` : `${k(0)}: ${name} | ${feat(f0)}`, `${fresh(0)}: the ${name} explained`],
    [`${boardPhrase}: ${withName(f1)}`, `${boardPhrase}: ${name}`],
    [`${withName(f0)} | ${fresh(2)}`, spec ? `${name} (${spec.label} ${spec.value}): ${fresh(2)}` : `${fresh(2)} pick: ${name}`],
    theme ? [`${theme.keywords[0]}: ${name}${f0 ? ` (${feat(f0)})` : ''}`, `${theme.keywords[1] || theme.keywords[0]}: ${name}`] : [`${pack.productType} worth knowing about: ${name}`, `${fresh(3)}: ${name}`],
  ];
  const gift = /gift|stocking/.test(boardKey);
  const first = gift ? 3 : variant % 3;
  const order = [first, ...[0, 1, 2, 3].map((x) => (first + 1 + x) % 4).filter((x) => x !== first)].slice(0, 4);
  const cands = [...order.flatMap((a) => angles[a]), ...pack.pins.map((p) => p.title)];
  for (let i = 4; i < pack.searchPhrases.length && i < 10; i++) cands.push(`${k(i)}: ${name}`);
  for (const c of cands) {
    const t = restoreTokens(shortTitle(c), pack);
    if (t.length >= 40 && !taken.has(t.toLowerCase())) return t;
  }
  let n = 2;
  const base = restoreTokens(shortTitle(`${k(0)}: ${name}`), pack).slice(0, 88);
  while (taken.has(`${base} (idea ${n})`.toLowerCase())) n++;
  return `${base} (Idea ${n})`;
}

const sentence = (s: string) => { const t = clean(s).replace(/[,;:]$/, ''); return /[.!?]$/.test(t) ? t : `${t}.`; };
const lc1 = (s: string) => (s && !/^[A-Z]{2,}\b/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const uc1 = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function techSeoDescription(pack: TechPack, variant: number, title: string, boardKey: string, link: string, linkInDescription = true): string {
  const lead = pack.searchPhrases.find((k) => title.toLowerCase().includes(k)) || pack.searchPhrases[variant % Math.max(1, pack.searchPhrases.length)] || `${pack.productType} ideas`;
  const fs = pack.features;
  const a = fs[variant % Math.max(1, fs.length)];
  const b = fs.length > 1 ? fs[(variant + 1) % fs.length] : undefined;
  const board = gadgetBoardByKey(boardKey);
  const parts: string[] = [sentence(`${uc1(lead)}: the ${pack.shortName}`)];
  if (a) parts.push(sentence(a.sub ? `${a.headline}: ${lc1(a.sub)}` : a.headline));
  if (b) parts.push(sentence(b.sub ? `${b.headline}: ${lc1(b.sub)}` : b.headline));
  if (pack.forYou[variant % Math.max(1, pack.forYou.length)]) parts.push(sentence(`Worth a look if ${pack.forYou[variant % pack.forYou.length]}`));
  if (pack.specs.length) parts.push(sentence(`Key specs: ${pack.specs.slice(0, 3).map((s) => `${s.label.toLowerCase()} ${s.value}`).join(', ')}`));
  parts.push('Tap the link for the full specs, real reviews and today\'s price on Amazon.');
  let body = parts.join(' ');
  if (body.length > 520) body = body.slice(0, 520).replace(/\s+\S*$/, '').replace(/[,;:]$/, '') + '.';
  const tags = Array.from(new Set([lead, pack.productType, board && !board.match.includes('*') ? board.name.split(' ')[0] + ' ' + (board.name.split(' ')[1] || '') : 'gadgets']
    .map((t) => `#${t.toLowerCase().replace(/[^a-z0-9]/g, '')}`))).filter((t) => t.length > 3).slice(0, 3).join(' ');
  return [body, linkInDescription && link ? `Shop it here: ${link}` : '', GADGET_DISCLOSURE, tags].filter(Boolean).join('\n').slice(0, 800);
}
