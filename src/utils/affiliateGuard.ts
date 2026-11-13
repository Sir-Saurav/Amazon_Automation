/**
 * Affiliate Link Guard — last line of defence before any text reaches YouTube
 * (video description, pinned comment, queued comments).
 *
 * Guarantees, for every Amazon link in the text:
 *  1. amazon.com links carry the owner's tag (missing → added, someone else's → replaced).
 *     All other params (linkCode, linkId, th, psc…) are kept verbatim.
 *  2. App-scheme links (com.amazon.mobile.shopping[.web]://, intent://…amazon…) are rewritten to the
 *     plain https link. Amazon documents Universal Links / App Links (plain https) as the way links
 *     open the Amazon app with attribution preserved; custom schemes are undocumented for Associates.
 *  3. amzn.to / a.co short links are KEPT VERBATIM when they resolve to the owner's tag. If one resolves
 *     to no tag (e.g. a.co links from the Amazon app's normal Share button) or a foreign tag, it is
 *     replaced with the full tagged https link. Resolution reads only the redirect header
 *     (maxRedirects: 0), so the Amazon product page is never loaded and no click is generated.
 *
 * Never adds redirects, bridges or cloaking: an auto-forwarding intermediate page is an Amazon
 * "Redirecting Link" (no commission, Commission Income Statement §2(e); Participation Req. §6(v)).
 */
import axios from 'axios';

export const DEFAULT_OWN_TAG = 'saurav80600-20';

const SHORT_HOSTS = new Set(['amzn.to', 'a.co', 'amzn.com', 'amzn.eu', 'amzn.in', 'amzn.asia']);
// Any URL-ish token: https?://…, or an app scheme pointing at Amazon.
const URL_TOKEN = /(?:https?:\/\/|com\.amazon\.mobile\.shopping(?:\.web)?:\/\/|intent:\/\/)[^\s<>"'`]+/gi;
const TRAILING = /[)\].,;:!?'"`]+$/;

export interface GuardChange { from: string; to: string; reason: string }

function ownTag(): string {
  return (typeof process !== 'undefined' && process.env?.AMAZON_ASSOCIATE_TAG) || DEFAULT_OWN_TAG;
}

/** Fix one amazon.com URL synchronously. Returns null if it is not an amazon.com URL. */
export function fixAmazonComUrl(raw: string, tag = ownTag()): { url: string; reason?: string } | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www\.|smile\.|m\.)/, '');
  if (host !== 'amazon.com') return null;
  const existing = u.searchParams.get('tag');
  const wasHttp = u.protocol === 'http:';
  u.protocol = 'https:';
  if (existing === tag) return wasHttp ? { url: u.href, reason: 'http → https' } : { url: raw };
  u.searchParams.set('tag', tag);
  return { url: u.href, reason: existing ? `replaced foreign tag "${existing}"` : 'added missing tag' };
}

/** Convert an app-scheme Amazon link to plain https (keeps path + query). */
function schemeToHttps(raw: string): string | null {
  const m = /^com\.amazon\.mobile\.shopping(?:\.web)?:\/\/(.+)$/i.exec(raw);
  if (m) {
    const rest = m[1].replace(/^\/+/, '');
    return /^(www\.)?amazon\./i.test(rest) ? `https://${rest}` : `https://www.amazon.com/${rest}`;
  }
  const i = /^intent:\/\/([^#]+)#Intent;.*$/i.exec(raw);
  if (i && /amazon\./i.test(i[1])) return `https://${i[1]}`;
  return null;
}

/** Read the redirect target of a short link without following it to Amazon. */
async function peekRedirect(url: string): Promise<string | null> {
  try {
    const r = await axios.get(url, {
      maxRedirects: 0,
      timeout: 6000,
      validateStatus: (s) => s >= 300 && s < 400,
      headers: { 'User-Agent': 'Mozilla/5.0 (link-check)' },
    });
    const loc = r.headers?.location;
    return loc ? new URL(loc, url).href : null;
  } catch {
    return null; // network error / non-redirect: caller keeps the original link
  }
}

const shortCache = new Map<string, string | null>();

/**
 * Rewrite every Amazon link in `text` so it credits the owner. Safe to call on any text;
 * non-Amazon links are untouched. Returns the new text and a list of changes made.
 */
export async function guardAffiliateLinks(text: string, opts: { resolveShortLinks?: boolean } = {}): Promise<{ text: string; changes: GuardChange[] }> {
  if (!text) return { text, changes: [] };
  const tag = ownTag();
  const changes: GuardChange[] = [];
  const tokens = Array.from(new Set(text.match(URL_TOKEN) || []));
  const replacements = new Map<string, string>();

  for (const token of tokens) {
    // intent:// links end in "…;end;" — that ";" belongs to the link, not the sentence.
    const trail = /^intent:\/\//i.test(token) ? '' : (token.match(TRAILING) || [''])[0];
    const raw = trail ? token.slice(0, -trail.length) : token;
    let fixed = raw;
    let reason = '';

    const fromScheme = schemeToHttps(raw);
    if (fromScheme) { fixed = fromScheme; reason = 'app-scheme link → https'; }

    let host = '';
    try { host = new URL(fixed).hostname.toLowerCase().replace(/^www\./, ''); } catch { /* not a URL */ }

    if (SHORT_HOSTS.has(host) && opts.resolveShortLinks !== false) {
      if (!shortCache.has(fixed)) shortCache.set(fixed, await peekRedirect(fixed));
      const dest = shortCache.get(fixed);
      if (dest) {
        let destTag: string | null = null;
        try { destTag = new URL(dest).searchParams.get('tag'); } catch { /* ignore */ }
        if (destTag !== tag) {
          const f = fixAmazonComUrl(dest, tag);
          if (f) { fixed = f.url; reason = `short link resolved to ${destTag ? `foreign tag "${destTag}"` : 'no tag'} → full tagged link`; }
        }
      }
    } else {
      const f = fixAmazonComUrl(fixed, tag);
      if (f && f.reason) { fixed = f.url; reason = reason ? `${reason}; ${f.reason}` : f.reason; }
    }

    if (fixed !== raw) {
      changes.push({ from: raw, to: fixed, reason });
      replacements.set(token, fixed + trail);
    }
  }
  // Single pass over whole tokens, so a link that is a prefix of another link is never corrupted.
  const out = replacements.size ? text.replace(URL_TOKEN, (m) => replacements.get(m) ?? m) : text;
  return { text: out, changes };
}
