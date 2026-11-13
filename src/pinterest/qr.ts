/**
 * Cute, on-brand QR code for the affiliate link (inline SVG for the templates).
 *
 * Rounded "pearl" modules, soft rounded finder eyes in the accent colour and a tiny heart badge in the
 * centre. Error correction H (30%) keeps it scannable with the badge covering the middle. The encoded
 * URL is the direct tagged amazon.com link: never a redirect page (an auto-forwarding bridge earns no
 * commission under the Associates agreement).
 */
import QRCode from 'qrcode';

export interface QrStyle { ink: string; eye: string; bg: string; heart: string }

const isFinder = (r: number, c: number, n: number) =>
  (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);

export function cuteQrSvg(url: string, style: QrStyle, sizePx = 360): string {
  const qr = QRCode.create(url, { errorCorrectionLevel: 'H' });
  const n = qr.modules.size;
  const quiet = 2;
  const total = n + quiet * 2;
  const cell = 1;
  const parts: string[] = [];
  // centre badge area (kept clear of modules for a clean heart)
  const badge = Math.ceil(n * 0.22) | 1;
  const b0 = Math.floor((n - badge) / 2);
  const inBadge = (r: number, c: number) => r >= b0 && r < b0 + badge && c >= b0 && c < b0 + badge;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.modules.get(r, c) || isFinder(r, c, n) || inBadge(r, c)) continue;
      const x = c + quiet, y = r + quiet;
      parts.push(`<rect x="${x + 0.08}" y="${y + 0.08}" width="${cell - 0.16}" height="${cell - 0.16}" rx="0.42"/>`);
    }
  }
  const eye = (r: number, c: number) => {
    const x = c + quiet, y = r + quiet;
    return `<rect x="${x + 0.5}" y="${y + 0.5}" width="6" height="6" rx="2.1" fill="none" stroke="${style.eye}" stroke-width="1"/>`
      + `<rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="1.1" fill="${style.eye}"/>`;
  };
  const cx = quiet + n / 2, cy = quiet + n / 2;
  const hr = badge * 0.5;
  // heart path centred on (cx, cy)
  const s = hr * 0.62;
  const heart = `M ${cx} ${cy + s * 0.75} C ${cx - s * 1.25} ${cy - s * 0.05}, ${cx - s * 0.75} ${cy - s * 1.05}, ${cx} ${cy - s * 0.38} C ${cx + s * 0.75} ${cy - s * 1.05}, ${cx + s * 1.25} ${cy - s * 0.05}, ${cx} ${cy + s * 0.75} Z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${sizePx}" height="${sizePx}" shape-rendering="geometricPrecision">
  <rect width="${total}" height="${total}" rx="${total * 0.1}" fill="${style.bg}"/>
  <g fill="${style.ink}">${parts.join('')}</g>
  ${eye(0, 0)}${eye(0, n - 7)}${eye(n - 7, 0)}
  <circle cx="${cx}" cy="${cy}" r="${hr}" fill="${style.bg}"/>
  <circle cx="${cx}" cy="${cy}" r="${hr * 0.86}" fill="none" stroke="${style.eye}" stroke-width="0.35"/>
  <path d="${heart}" fill="${style.heart}"/>
</svg>`;
}
