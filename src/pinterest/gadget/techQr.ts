/**
 * Gadget Space QR code: rounded modules, accent-coloured finder eyes and a small orbit badge in the
 * centre (error correction H keeps it scannable). It encodes the direct tagged amazon.com link,
 * never a redirect page (an auto-forwarding bridge earns no commission).
 */
import QRCode from 'qrcode';
import type { TechPalette } from './brand';

export function techQrSvg(url: string, p: TechPalette, sizePx = 340): string {
  const qr = QRCode.create(url, { errorCorrectionLevel: 'H' });
  const n = qr.modules.size;
  const quiet = 2;
  const total = n + quiet * 2;
  const isFinder = (r: number, c: number) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  const badge = Math.ceil(n * 0.2) | 1;
  const b0 = Math.floor((n - badge) / 2);
  const inBadge = (r: number, c: number) => r >= b0 && r < b0 + badge && c >= b0 && c < b0 + badge;
  const mods: string[] = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (!qr.modules.get(r, c) || isFinder(r, c) || inBadge(r, c)) continue;
    mods.push(`<rect x="${c + quiet + 0.1}" y="${r + quiet + 0.1}" width="0.8" height="0.8" rx="0.3"/>`);
  }
  const eye = (r: number, c: number) => {
    const x = c + quiet, y = r + quiet;
    return `<rect x="${x + 0.5}" y="${y + 0.5}" width="6" height="6" rx="1.8" fill="none" stroke="${p.accent}" stroke-width="1"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="0.9" fill="#0D1424"/>`;
  };
  const cx = quiet + n / 2, cy = quiet + n / 2, R = badge / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${sizePx}" height="${sizePx}" shape-rendering="geometricPrecision">
  <rect width="${total}" height="${total}" rx="${total * 0.08}" fill="#FFFFFF"/>
  <g fill="#0D1424">${mods.join('')}</g>${eye(0, 0)}${eye(0, n - 7)}${eye(n - 7, 0)}
  <rect x="${cx - R}" y="${cy - R}" width="${R * 2}" height="${R * 2}" rx="${R * 0.55}" fill="${p.accent}"/>
  <ellipse cx="${cx}" cy="${cy}" rx="${R * 0.72}" ry="${R * 0.3}" fill="none" stroke="#fff" stroke-width="${R * 0.12}" transform="rotate(-28 ${cx} ${cy})"/>
  <circle cx="${cx}" cy="${cy}" r="${R * 0.26}" fill="#fff"/>
</svg>`;
}
