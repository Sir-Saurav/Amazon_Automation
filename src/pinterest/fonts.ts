/**
 * Brand fonts, inlined as base64 @font-face so render pages need no network and every frame uses
 * the exact same typography. Downloaded once from Google Fonts (OFL licensed) and cached on disk.
 */
import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { PIN_ROOT } from './store';

const CACHE = path.join(PIN_ROOT, 'fonts_v2.css'); // v2: + Caveat handwriting
const CSS_URL = 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,400;1,500'
  + '&family=Jost:wght@300;400;500;600&family=Pinyon+Script&family=Caveat:wght@500;600;700&display=block';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

const FALLBACK_CSS = `/* offline fallback: system fonts */`;

let memo: string | null = null;

export async function getFontCss(): Promise<string> {
  if (memo) return memo;
  const css = await fetchFontCss(CACHE, CSS_URL);
  if (css !== FALLBACK_CSS) memo = css; // retry the download next time if it failed
  return css;
}

const memoBy = new Map<string, string>();
/** Gadget Space type: Space Grotesk (display), Inter (text), JetBrains Mono (spec labels). All OFL. */
export async function getTechFontCss(): Promise<string> {
  const url = 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700&display=block';
  if (memoBy.has(url)) return memoBy.get(url)!;
  const css = await fetchFontCss(path.join(PIN_ROOT, 'fonts_tech_v1.css'), url);
  if (css !== FALLBACK_CSS) memoBy.set(url, css);
  return css;
}

async function fetchFontCss(CACHE: string, CSS_URL: string): Promise<string> {
  try {
    if (fs.existsSync(CACHE) && fs.statSync(CACHE).size > 10_000) return fs.readFileSync(CACHE, 'utf8');
  } catch { /* re-download */ }
  try {
    const css: string = (await axios.get(CSS_URL, { headers: { 'User-Agent': UA }, timeout: 15000 })).data;
    // Keep latin + latin-ext subsets only (smaller pages, faster renders).
    const blocks = css.split(/(?=\/\*\s*[a-z-]+\s*\*\/)/i).filter((b) => /\/\*\s*(latin|latin-ext)\s*\*\//i.test(b));
    let out = '';
    for (const block of blocks) {
      const m = block.match(/url\((https:[^)]+\.woff2)\)/);
      if (!m) continue;
      const font = await axios.get(m[1], { responseType: 'arraybuffer', headers: { 'User-Agent': UA }, timeout: 15000 });
      out += block.replace(m[1], `data:font/woff2;base64,${Buffer.from(font.data).toString('base64')}`) + '\n';
    }
    if (out.length > 10_000) {
      fs.writeFileSync(CACHE, out);
      return out;
    }
  } catch (e: any) {
    console.warn('[Pinterest] Could not download brand fonts, using system fallback:', e?.message || e);
  }
  return FALLBACK_CSS;
}
