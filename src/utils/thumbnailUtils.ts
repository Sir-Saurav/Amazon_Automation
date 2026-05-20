import { cleanAmazonImageUrl } from './imageUtils';
import thumbBg1 from '../assets/thumb_bg_1.png';
import thumbBg2 from '../assets/thumb_bg_2.png';
import thumbBg3 from '../assets/thumb_bg_3.png';
import type { ThumbnailLayout } from './contentDNA';

const BG_IMAGES = [thumbBg1, thumbBg2, thumbBg3];

export interface ThumbnailData {
  productTitle: string;
  imageSrc: string;
  price?: string;
  channelName?: string;
  layout?: ThumbnailLayout; // Which of the 5 layouts to use
}

// ──── Helper utilities ────────────────────────────────────────────────────────

const loadImg = (src: string, crossOrigin?: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const i = new Image();
    if (crossOrigin) i.crossOrigin = crossOrigin;
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    i.src = src;
  });

/** Extract spec tokens from a product title. */
function extractSpecs(productTitle: string): string[] {
  const tokenize = productTitle.replace(/[^\w\s\-\.]/g, ' ').split(/\s+/).filter(Boolean);
  const specRegex = /^(\d+[\.\ d]*\s*(Hz|GB|TB|MP|mAh|W|ms|inch|"|mm|cm|fps|Gbps|Mbps|V|A|kg|lb|g|oz|dpi|cd|nits|lm|hrs?|min|sec|s)|\d+[A-Z][a-zA-Z]*|[A-Z][A-Z0-9\-]{1,8})$/i;
  const raw: string[] = [];
  for (const t of tokenize) {
    if (specRegex.test(t) && !['THE','AND','FOR','WITH','PRO','NOT','ITS','YOU','THIS','THAT','HAS','ARE','WAS','BUT','ALL','NEW'].includes(t.toUpperCase())) {
      raw.push(t.toUpperCase());
    }
  }
  const unique = Array.from(new Set(raw));
  const fallback = ['TOP RATED', 'PREMIUM', 'MUST HAVE', 'BEST VALUE'];
  return [
    unique[0] || fallback[0],
    unique[1] || fallback[1],
    unique[2] || fallback[2],
    unique[3] || fallback[3],
  ];
}

/** Auto-size header text to fit within maxWidth. */
function autoSizeText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxFs: number, minFs: number, fontStyle: string): number {
  let fs = maxFs;
  ctx.font = `${fontStyle} ${fs}px "Arial Black", Impact, sans-serif`;
  while (ctx.measureText(text).width > maxWidth && fs > minFs) {
    fs -= 4;
    ctx.font = `${fontStyle} ${fs}px "Arial Black", Impact, sans-serif`;
  }
  return fs;
}

// ──── Layout A: "Reaction" — Enhanced MrBeast style ──────────────────────────
async function drawReactionLayout(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, data: ThumbnailData, bgImg: HTMLImageElement, productImg: HTMLImageElement) {
  const W = canvas.width, H = canvas.height;
  const specs = extractSpecs(data.productTitle);

  // Background
  ctx.fillStyle = '#050510';
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(bgImg, 0, 0, W, H);

  // Dark vignette
  const vig = ctx.createRadialGradient(960, 540, 300, 960, 540, 1200);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  // Attention banner strip at the very top
  const bannerH = 100;
  const bannerGrad = ctx.createLinearGradient(0, 0, W, 0);
  bannerGrad.addColorStop(0, '#ef4444');
  bannerGrad.addColorStop(0.5, '#dc2626');
  bannerGrad.addColorStop(1, '#b91c1c');
  ctx.fillStyle = bannerGrad;
  ctx.fillRect(0, 0, W, bannerH);
  ctx.fillStyle = 'white';
  ctx.font = '900 52px "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.letterSpacing = '4px';
  ctx.fillText('⚡ YOU NEED TO SEE THIS ⚡', W / 2, bannerH / 2);

  // Product centerpiece
  const maxPW = 850, maxPH = 580;
  const pScale = Math.min(maxPW / productImg.width, maxPH / productImg.height);
  const pw = productImg.width * pScale, ph = productImg.height * pScale;
  const px = W / 2 - pw / 2, py = H / 2 - ph / 2 + 70;

  // Layered glow
  ctx.save();
  ctx.shadowColor = 'rgba(255,180,0,0.55)'; ctx.shadowBlur = 120;
  ctx.drawImage(productImg, px, py, pw, ph); ctx.restore();
  ctx.save();
  ctx.shadowColor = 'rgba(0,180,255,0.7)'; ctx.shadowBlur = 50;
  ctx.drawImage(productImg, px, py, pw, ph); ctx.restore();
  ctx.drawImage(productImg, px, py, pw, ph);

  // Spec badges
  const drawBadge = (text: string, bx: number, by: number, rot: number) => {
    ctx.save();
    ctx.translate(bx, by); ctx.rotate(rot * Math.PI / 180);
    ctx.font = '900 42px "Arial Black", Arial, sans-serif';
    const tw = ctx.measureText(text).width, pad = 30, bw = tw + pad * 2, bh = 68;
    ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12;
    ctx.fillStyle = 'rgba(12,12,28,0.92)';
    ctx.beginPath(); ctx.roundRect(-bw/2,-bh/2,bw,bh,16); ctx.fill();
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.strokeStyle = '#FFD700'; ctx.lineWidth = 5; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,215,0,0.3)'; ctx.lineWidth = 12; ctx.stroke();
    ctx.fillStyle = '#FFFFFF'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 2);
    ctx.restore();
  };
  drawBadge(specs[0], 250, 340, -8);
  drawBadge(specs[1], 1670, 310, 7);
  drawBadge(specs[2], 220, 810, -5);
  drawBadge(specs[3], 1700, 790, 6);

  // Header text
  ctx.save(); ctx.translate(W / 2, 195); ctx.rotate(-3 * Math.PI / 180);
  const titleTokens = data.productTitle.replace(/[^a-zA-Z0-9 ]/g,'').split(' ').filter(w => w.length > 2);
  let header = titleTokens.slice(0,4).join(' ').toUpperCase();
  if (header.length < 8) header = 'UNBELIEVABLE VALUE';
  if (!header.endsWith('!')) header += '!';
  autoSizeText(ctx, header, 1650, 130, 70, '900');
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#000'; ctx.lineWidth = 36; ctx.strokeText(header, 0, 0);
  ctx.strokeStyle = '#FFF'; ctx.lineWidth = 12; ctx.strokeText(header, 0, 0);
  const goldGrad = ctx.createLinearGradient(0, -65, 0, 65);
  goldGrad.addColorStop(0, '#FFFFCC'); goldGrad.addColorStop(0.35, '#FFD700');
  goldGrad.addColorStop(0.7, '#FFA500'); goldGrad.addColorStop(1, '#FF8C00');
  ctx.fillStyle = goldGrad; ctx.fillText(header, 0, 0);
  ctx.restore();

  // Shocked emoji
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 35; ctx.shadowOffsetY = 15;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '250px Arial'; ctx.fillText('😱', 180, 920);
  ctx.translate(370, 820); ctx.rotate(25 * Math.PI / 180);
  ctx.font = '200px Arial'; ctx.fillText('👉', 0, 0);
  ctx.restore();

  // Price tag
  ctx.save();
  const tagCX = W / 2, tagCY = 970;
  ctx.strokeStyle = '#888'; ctx.lineWidth = 4; ctx.setLineDash([12,6]);
  ctx.beginPath(); ctx.moveTo(tagCX, tagCY-100); ctx.lineTo(tagCX, tagCY-50); ctx.stroke();
  ctx.setLineDash([]); ctx.translate(tagCX, tagCY);
  ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 35; ctx.shadowOffsetY = 15;
  const priceLabel = data.price ? `FROM ${data.price}` : 'BEST DEAL';
  ctx.font = '900 72px "Arial Black", sans-serif';
  const labelW = ctx.measureText(priceLabel).width + 100, labelH = 110;
  const tagGrad = ctx.createLinearGradient(-labelW/2, 0, labelW/2, 0);
  tagGrad.addColorStop(0,'#D4A017'); tagGrad.addColorStop(0.3,'#FFD700');
  tagGrad.addColorStop(0.7,'#FFBE0B'); tagGrad.addColorStop(1,'#D4A017');
  ctx.fillStyle = tagGrad;
  ctx.beginPath(); ctx.roundRect(-labelW/2,-labelH/2,labelW,labelH,20); ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = 'rgba(100,70,0,0.6)'; ctx.lineWidth = 4; ctx.stroke();
  ctx.fillStyle = '#1a1a1a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(priceLabel, 0, 4);
  ctx.restore();

  // Duration badge
  _drawDurationBadge(ctx, W, H, data.productTitle);
}

// ──── Layout B: "Comparison Deal" — Split screen before/after ────────────────
async function drawComparisonLayout(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, data: ThumbnailData, productImg: HTMLImageElement) {
  const W = canvas.width, H = canvas.height;
  const midX = W * 0.52;

  // Left side (dark/problem)
  ctx.fillStyle = '#1a0a0a';
  ctx.fillRect(0, 0, midX, H);
  
  // Left diagonal stripe detail
  ctx.save();
  ctx.fillStyle = 'rgba(239,68,68,0.12)';
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(midX * 0.6, 0);
  ctx.lineTo(midX * 0.4, H); ctx.lineTo(0, H);
  ctx.fill();
  ctx.restore();

  // Right side (bright/solution)
  const rightGrad = ctx.createLinearGradient(midX, 0, W, H);
  rightGrad.addColorStop(0, '#052e16');
  rightGrad.addColorStop(1, '#022c22');
  ctx.fillStyle = rightGrad;
  ctx.fillRect(midX, 0, W - midX, H);

  // Diagonal separator line
  ctx.save();
  ctx.strokeStyle = 'white';
  ctx.lineWidth = 8;
  ctx.shadowColor = 'rgba(255,255,255,0.8)';
  ctx.shadowBlur = 20;
  ctx.beginPath();
  ctx.moveTo(midX - 60, 0);
  ctx.lineTo(midX + 60, H);
  ctx.stroke();
  ctx.restore();

  // "BEFORE" grid pattern left
  ctx.save();
  ctx.globalAlpha = 0.06;
  for (let x = 0; x < midX; x += 60) {
    ctx.strokeStyle = '#ff4444';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  ctx.restore();

  // Left label: BEFORE / OLD WAY
  ctx.save();
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(0, 0, midX, 100);
  ctx.fillStyle = 'white';
  ctx.font = '900 56px "Arial Black", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('❌  OLD WAY', midX * 0.45, 50);
  
  // Left crossed-out text
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = '700 48px Arial, sans-serif';
  ctx.fillText('OVERPRICED', midX * 0.45, H * 0.45);
  ctx.fillStyle = 'rgba(255,100,100,0.8)';
  ctx.fillText('DISAPPOINTING', midX * 0.45, H * 0.55);
  ctx.fillText('OUTDATED', midX * 0.45, H * 0.65);
  // X-out lines
  ctx.strokeStyle = 'rgba(239,68,68,0.8)';
  ctx.lineWidth = 4;
  [H * 0.45, H * 0.55, H * 0.65].forEach(y => {
    ctx.beginPath(); ctx.moveTo(60, y - 24); ctx.lineTo(midX - 60, y + 24); ctx.stroke();
  });
  ctx.restore();

  // Right label: UPGRADE
  ctx.save();
  ctx.fillStyle = '#16a34a';
  ctx.fillRect(midX, 0, W - midX, 100);
  ctx.fillStyle = 'white';
  ctx.font = '900 56px "Arial Black", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('✅  THIS WINS', midX + (W - midX) * 0.5, 50);
  ctx.restore();

  // Product on right side with glow
  const maxPW = 640, maxPH = 560;
  const pScale = Math.min(maxPW / productImg.width, maxPH / productImg.height);
  const pw = productImg.width * pScale, ph = productImg.height * pScale;
  const px = midX + (W - midX) * 0.5 - pw / 2;
  const py = H * 0.5 - ph / 2 + 60;

  ctx.save();
  ctx.shadowColor = 'rgba(74,222,128,0.7)'; ctx.shadowBlur = 80;
  ctx.drawImage(productImg, px, py, pw, ph); ctx.restore();
  ctx.drawImage(productImg, px, py, pw, ph);

  // Green checkmarks right
  const checks = ['✓ WORTH IT', '✓ AMAZING VALUE', '✓ TOP QUALITY'];
  ctx.font = '700 40px Arial, sans-serif';
  ctx.textAlign = 'left';
  checks.forEach((c, i) => {
    ctx.fillStyle = '#4ade80';
    ctx.fillText(c, midX + 30, H * 0.42 + i * 60);
  });

  // Big header
  ctx.save(); ctx.translate(W / 2, H - 130); ctx.rotate(-2 * Math.PI / 180);
  const title = 'WHY I SWITCHED TO THIS!';
  autoSizeText(ctx, title, 1700, 100, 60, '900');
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#000'; ctx.lineWidth = 28; ctx.strokeText(title, 0, 0);
  ctx.strokeStyle = '#FFF'; ctx.lineWidth = 10; ctx.strokeText(title, 0, 0);
  const hGrad = ctx.createLinearGradient(-800, 0, 800, 0);
  hGrad.addColorStop(0, '#86efac'); hGrad.addColorStop(0.5, '#ffffff'); hGrad.addColorStop(1, '#86efac');
  ctx.fillStyle = hGrad; ctx.fillText(title, 0, 0);
  ctx.restore();

  _drawDurationBadge(ctx, W, H, data.productTitle);
}

// ──── Layout C: "Neon Cyber" — Black + electric-blue glow ────────────────────
async function drawNeonCyberLayout(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, data: ThumbnailData, productImg: HTMLImageElement) {
  const W = canvas.width, H = canvas.height;
  const specs = extractSpecs(data.productTitle);

  // Pure black background
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);

  // Subtle grid
  ctx.save();
  ctx.globalAlpha = 0.08;
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 80) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke(); }
  for (let y = 0; y < H; y += 80) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke(); }
  ctx.restore();

  // Radial glow from center
  const centerGlow = ctx.createRadialGradient(W/2, H/2, 0, W/2, H/2, 700);
  centerGlow.addColorStop(0, 'rgba(34,211,238,0.08)');
  centerGlow.addColorStop(1, 'transparent');
  ctx.fillStyle = centerGlow;
  ctx.fillRect(0, 0, W, H);

  // Top bright strip
  const topGrad = ctx.createLinearGradient(0, 0, W, 0);
  topGrad.addColorStop(0, 'transparent');
  topGrad.addColorStop(0.3, '#22d3ee');
  topGrad.addColorStop(0.7, '#a78bfa');
  topGrad.addColorStop(1, 'transparent');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, W, 6);

  // Same strip at bottom
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, H - 6, W, 6);

  // Product with neon outline
  const maxPW = 820, maxPH = 620;
  const pScale = Math.min(maxPW / productImg.width, maxPH / productImg.height);
  const pw = productImg.width * pScale, ph = productImg.height * pScale;
  const px = W/2 - pw/2, py = H/2 - ph/2 + 50;

  // Electric blue outer glow layers
  for (let g = 0; g < 3; g++) {
    ctx.save();
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 60 + g * 40;
    ctx.drawImage(productImg, px, py, pw, ph);
    ctx.restore();
  }
  // Purple inner glow
  ctx.save();
  ctx.shadowColor = '#a78bfa';
  ctx.shadowBlur = 30;
  ctx.drawImage(productImg, px, py, pw, ph);
  ctx.restore();
  ctx.drawImage(productImg, px, py, pw, ph);

  // Hexagonal stat panels
  const drawHexPanel = (text: string, hx: number, hy: number) => {
    ctx.save();
    ctx.translate(hx, hy);
    const size = 75;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const ax = size * Math.cos((Math.PI / 3) * i - Math.PI / 6);
      const ay = size * Math.sin((Math.PI / 3) * i - Math.PI / 6);
      if (i === 0) ctx.moveTo(ax, ay); else ctx.lineTo(ax, ay);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(0,0,0,0.85)';
    ctx.fill();
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 15;
    ctx.stroke();
    ctx.fillStyle = '#22d3ee';
    ctx.font = '900 26px "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowBlur = 0;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };
  drawHexPanel(specs[0], 180, 300);
  drawHexPanel(specs[1], 1740, 320);
  drawHexPanel(specs[2], 160, 780);
  drawHexPanel(specs[3], 1760, 760);

  // Slanted header — stencil/cyber style
  ctx.save(); ctx.translate(W / 2, 135); ctx.rotate(-4 * Math.PI / 180);
  const titleTokens = data.productTitle.replace(/[^a-zA-Z0-9 ]/g,'').split(' ').filter(w=>w.length>2);
  let header = titleTokens.slice(0,4).join(' ').toUpperCase();
  if (header.length < 8) header = 'NEXT LEVEL TECH';
  if (!header.endsWith('!')) header += '!';
  autoSizeText(ctx, header, 1700, 130, 70, '900');
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#000'; ctx.lineWidth = 30; ctx.strokeText(header, 0, 0);
  ctx.strokeStyle = '#0e7490'; ctx.lineWidth = 8; ctx.strokeText(header, 0, 0);
  ctx.shadowColor = '#22d3ee'; ctx.shadowBlur = 30;
  const cGrad = ctx.createLinearGradient(0,-65,0,65);
  cGrad.addColorStop(0, '#a5f3fc'); cGrad.addColorStop(0.5, '#22d3ee'); cGrad.addColorStop(1, '#0891b2');
  ctx.fillStyle = cGrad;
  ctx.fillText(header, 0, 0);
  ctx.restore();

  // Bottom tagline
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = '#a78bfa';
  ctx.font = '700 48px "Arial", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  ctx.fillText('// FUTURE IS HERE //', W/2, H - 40);
  ctx.restore();

  _drawDurationBadge(ctx, W, H, data.productTitle);
}

// ──── Layout D: "Magazine Splash" — Diagonal stripe, overflow product ─────────
async function drawMagazineLayout(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, data: ThumbnailData, productImg: HTMLImageElement) {
  const W = canvas.width, H = canvas.height;

  // Dark base
  ctx.fillStyle = '#111';
  ctx.fillRect(0, 0, W, H);

  // Gold top-left diagonal slab
  ctx.save();
  ctx.fillStyle = '#d97706';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(W * 0.65, 0);
  ctx.lineTo(W * 0.35, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();
  // Lighter highlight inside
  ctx.fillStyle = 'rgba(253,186,116,0.3)';
  ctx.fill();
  ctx.restore();

  // Subtle texture over gold
  ctx.save();
  ctx.globalAlpha = 0.06;
  for (let x = 0; x < W * 0.65; x += 40) {
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke();
  }
  ctx.restore();

  // Magazine name top-left
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.7)';
  ctx.fillRect(0, 0, 420, 90);
  ctx.fillStyle = 'white';
  ctx.font = '900 56px "Arial Black", serif';
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText('PRO REVIEW', 30, 45);
  ctx.restore();

  // Product — large, overflowing the divide
  const maxPW = 900, maxPH = 720;
  const pScale = Math.min(maxPW / productImg.width, maxPH / productImg.height);
  const pw = productImg.width * pScale, ph = productImg.height * pScale;
  const px = W * 0.35 - pw * 0.35;
  const py = H / 2 - ph / 2 + 30;

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 60; ctx.shadowOffsetX = 15; ctx.shadowOffsetY = 15;
  ctx.drawImage(productImg, px, py, pw, ph);
  ctx.restore();
  ctx.drawImage(productImg, px, py, pw, ph);

  // Right side text block
  const textX = W * 0.7;
  ctx.save();
  ctx.fillStyle = 'rgba(253,186,116,0.9)';
  ctx.font = '700 36px Arial, sans-serif';
  ctx.textAlign = 'right'; ctx.textBaseline = 'top';
  ctx.fillText('PRODUCT OF THE YEAR', W - 50, 120);

  // Big title on dark right side
  const rightTitle = data.productTitle.split(' ').slice(0,5).join('\n').toUpperCase();
  ctx.fillStyle = 'white';
  ctx.font = '900 90px "Arial Black", sans-serif';
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 20;
  const lines = rightTitle.split('\n');
  const lineH = 95;
  const startY = H * 0.4 - (lines.length * lineH) / 2;
  lines.forEach((line, i) => {
    ctx.fillText(line, W - 50, startY + i * lineH);
  });

  // Gold accent rule
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(textX - 20, H * 0.65);
  ctx.lineTo(W - 50, H * 0.65);
  ctx.stroke();

  // Score / rating
  ctx.fillStyle = '#fbbf24';
  ctx.font = '900 130px "Arial Black", sans-serif';
  ctx.textAlign = 'right'; ctx.textBaseline = 'top';
  ctx.fillText('★★★★★', W - 50, H * 0.66);

  ctx.restore();

  // Bottom bar
  ctx.fillStyle = 'rgba(0,0,0,0.85)';
  ctx.fillRect(0, H - 110, W, 110);
  ctx.fillStyle = '#fbbf24';
  ctx.font = '900 64px "Arial Black", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('CLICK LINK IN DESCRIPTION  →', W / 2, H - 55);

  _drawDurationBadge(ctx, W, H, data.productTitle);
}

// ──── Layout E: "Minimal Premium" — Editorial, clean, no emojis ───────────────
async function drawMinimalLayout(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, data: ThumbnailData, productImg: HTMLImageElement) {
  const W = canvas.width, H = canvas.height;

  // Clean off-white / warm gray background
  ctx.fillStyle = '#f5f5f4';
  ctx.fillRect(0, 0, W, H);

  // Subtle geometric accent blocks
  ctx.fillStyle = '#e7e5e4';
  ctx.fillRect(0, 0, W, 130); // top bar
  ctx.fillRect(0, H - 140, W, 140); // bottom bar

  // Thin accent line
  ctx.strokeStyle = '#1c1917';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(0, 130); ctx.lineTo(W, 130); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, H - 140); ctx.lineTo(W, H - 140); ctx.stroke();

  // Top bar: category label
  ctx.fillStyle = '#1c1917';
  ctx.font = '700 54px "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText('EDITOR\'S PICK', 60, 65);

  // Top right badge
  ctx.fillStyle = '#292524';
  ctx.beginPath(); ctx.roundRect(W - 260, 20, 220, 90, 12); ctx.fill();
  ctx.fillStyle = 'white';
  ctx.font = '900 38px Arial, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('TOP RATED', W - 150, 65);

  // Product — large and centered
  const maxPW = 920, maxPH = 680;
  const pScale = Math.min(maxPW / productImg.width, maxPH / productImg.height);
  const pw = productImg.width * pScale, ph = productImg.height * pScale;
  const px = W / 2 - pw / 2, py = 130 + (H - 270 - ph) / 2 + 20;

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.2)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 20;
  ctx.drawImage(productImg, px, py, pw, ph);
  ctx.restore();
  ctx.drawImage(productImg, px, py, pw, ph);

  // Small spec pills top-center
  const specs = extractSpecs(data.productTitle);
  const pillColors = ['#1c1917', '#44403c', '#292524'];
  specs.slice(0,3).forEach((spec, i) => {
    ctx.font = '700 30px Arial, sans-serif';
    const tw = ctx.measureText(spec).width;
    const px2 = W/2 - tw/2, pw2 = tw + 40, ph2 = 48;
    const bx = 150 + i * (pw2 + 20), by = 155;
    ctx.fillStyle = pillColors[i % pillColors.length];
    ctx.beginPath(); ctx.roundRect(bx, by, pw2, ph2, ph2 / 2); ctx.fill();
    ctx.fillStyle = 'white';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(spec, bx + pw2/2, by + ph2/2);
  });

  // Bottom bar: product name + CTA
  const shortTitle = data.productTitle.replace(/[^a-zA-Z0-9 ]/g,'').split(' ').slice(0,6).join(' ').toUpperCase();
  ctx.fillStyle = '#1c1917';
  ctx.font = `900 ${autoSizeText(ctx, shortTitle, 1100, 82, 44, '900')}px "Arial Black", sans-serif`;
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(shortTitle, 60, H - 85);

  ctx.fillStyle = '#57534e';
  ctx.font = '600 40px Arial, sans-serif';
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.fillText('LINK IN DESCRIPTION ↘', W - 60, H - 85);

  _drawDurationBadge(ctx, W, H, data.productTitle);
}

// ──── Shared: YouTube duration badge ─────────────────────────────────────────
function _drawDurationBadge(ctx: CanvasRenderingContext2D, W: number, H: number, productTitle: string) {
  ctx.save();
  const dX = W - 50, dY = H - 50;
  const mins = 10 + (productTitle.length % 5);
  const secs = (productTitle.length * 7) % 60;
  const timeStr = `${mins}:${secs.toString().padStart(2, '0')}`;
  ctx.font = 'bold 36px Arial, sans-serif';
  const tm = ctx.measureText(timeStr);
  const dpx = 14, dpy = 10;
  const dbW = tm.width + dpx * 2, dbH = 48 + dpy * 2;
  ctx.fillStyle = 'rgba(0,0,0,0.88)';
  ctx.beginPath(); ctx.roundRect(dX - dbW, dY - dbH, dbW, dbH, 8); ctx.fill();
  ctx.fillStyle = '#FFF';
  ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
  ctx.fillText(timeStr, dX - dpx, dY - dpy);
  ctx.restore();
}

// ──── Main export: generateThumbnailBlob ─────────────────────────────────────

/**
 * Generates a high-impact YouTube thumbnail using one of 5 different layouts.
 * The layout is driven by the ContentDNA system so each product gets a different style.
 */
export async function generateThumbnailBlob(data: ThumbnailData): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 1920;
  canvas.height = 1080;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Failed to get canvas context');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const imgUrl = cleanAmazonImageUrl(data.imageSrc);
  const proxyUrl = `/api/proxy-image?url=${encodeURIComponent(imgUrl)}`;
  const layout = data.layout || 'reaction';

  // Layouts that need the background AI image
  const needsBg = layout === 'reaction';
  const bgSrc = BG_IMAGES[Math.floor(Math.random() * BG_IMAGES.length)];

  if (needsBg) {
    const [bgImg, productImg] = await Promise.all([
      loadImg(bgSrc),
      loadImg(proxyUrl, 'anonymous'),
    ]);
    await drawReactionLayout(ctx, canvas, data, bgImg, productImg);
  } else {
    const productImg = await loadImg(proxyUrl, 'anonymous');
    switch (layout) {
      case 'comparison': await drawComparisonLayout(ctx, canvas, data, productImg); break;
      case 'neon_cyber':  await drawNeonCyberLayout(ctx, canvas, data, productImg); break;
      case 'magazine':   await drawMagazineLayout(ctx, canvas, data, productImg); break;
      case 'minimal':    await drawMinimalLayout(ctx, canvas, data, productImg); break;
      default:           await drawReactionLayout(ctx, canvas, data, BG_IMAGES[0] as any, productImg);
    }
  }

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob!), 'image/jpeg', 0.95);
  });
}
