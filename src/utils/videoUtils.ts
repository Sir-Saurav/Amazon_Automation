import { generateQRCode } from './qrUtils';
import { VIDEO_THEMES, OVERLAY_LAYOUTS, type VideoTheme, type OverlayLayout, type CTAVariant } from './contentDNA';
import { Muxer as WebMMuxer, ArrayBufferTarget as WebMTarget, FileSystemWritableFileStreamTarget as WebMFileTarget } from 'webm-muxer';
import { Muxer as MP4Muxer, ArrayBufferTarget as MP4Target, FileSystemWritableFileStreamTarget as MP4FileTarget } from 'mp4-muxer';

// --- SHARED RENDERING UTILITIES ---
let noiseCanvas: HTMLCanvasElement | null = null;
const getNoiseCanvas = () => {
  if (noiseCanvas) return noiseCanvas;
  noiseCanvas = document.createElement('canvas');
  noiseCanvas.width = 512; // Larger tile = fewer drawImage calls per frame (12 vs 144)
  noiseCanvas.height = 512;
  const nCtx = noiseCanvas.getContext('2d');
  if (nCtx) {
    const idata = nCtx.createImageData(512, 512);
    const data = idata.data;
    for (let i = 0; i < data.length; i += 4) {
      const val = Math.random() * 255;
      data[i] = val;
      data[i+1] = val;
      data[i+2] = val;
      data[i+3] = 35; // Subtle opacity
    }
    nCtx.putImageData(idata, 0, 0);
  }
  return noiseCanvas;
};

const drawFilmGrain = (ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, elapsed: number) => {
  const noise = getNoiseCanvas();
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  
  // Shift the grain based on elapsed time to create dynamic noise
  const offsetX = (Math.floor(elapsed * 60) * 17) % 512;
  const offsetY = (Math.floor(elapsed * 60) * 23) % 512;
  
  for (let x = -512 + offsetX; x < canvas.width; x += 512) {
    for (let y = -512 + offsetY; y < canvas.height; y += 512) {
      ctx.drawImage(noise, x, y);
    }
  }
  ctx.restore();
};

const drawAutoIntro = (
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  elapsed: number,
  channelName: string,
  videoFormat: 'landscape' | 'portrait'
) => {
  const isPortrait = videoFormat === 'portrait';
  const duration = 5; 
  const progress = Math.min(1, elapsed / duration);
  
  // Custom Easing: Spring-like entrance for the first 1s
  const springProgress = elapsed < 1.2 
    ? 1 - Math.cos((elapsed / 1.2) * (Math.PI * 0.5)) * Math.exp(-elapsed * 2) 
    : 1;

  // 1. High-Energy Visual Glitch (First 0.4s only)
  let glitchOffset = 0;
  if (elapsed < 0.4) {
    glitchOffset = Math.sin(elapsed * 40) * 15 * (1 - elapsed / 0.4);
    if (Math.random() > 0.85) {
      ctx.save();
      ctx.fillStyle = 'rgba(99, 102, 241, 0.2)'; // Indigo Glitch Slice
      ctx.fillRect(0, Math.random() * canvas.height, canvas.width, 20);
      ctx.restore();
    }
  }

  // 2. Dynamic Mesh-Gradient Background
  ctx.save();
  const bgGrad = ctx.createRadialGradient(
    canvas.width / 2 + Math.sin(elapsed * 0.5) * 100, canvas.height / 2 + Math.cos(elapsed * 0.3) * 100, 0,
    canvas.width / 2, canvas.height / 2, canvas.width * 1.1
  );
  bgGrad.addColorStop(0, '#1e1b4b'); // indigo-950
  bgGrad.addColorStop(0.5, '#0f172a'); // slate-900
  bgGrad.addColorStop(1, '#020617'); // slate-950
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Floating Particles
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 40; i++) {
    const seed = i * 1.5;
    const px = (Math.sin(elapsed * 0.2 + seed) * 0.5 + 0.5) * canvas.width;
    const py = (Math.cos(elapsed * 0.15 + seed * 2) * 0.5 + 0.5) * canvas.height;
    ctx.fillStyle = 'rgba(129, 140, 248, 0.1)';
    ctx.beginPath();
    ctx.arc(px, py, Math.random() * 4 + 1, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 3. Central Branding
  ctx.save();
  const introFade = Math.min(1, elapsed * 2);
  const outroFade = Math.max(0, Math.min(1, (duration - elapsed) * 2.5));
  ctx.globalAlpha = introFade * outroFade;

  // Glitch horizontal offset
  ctx.translate(canvas.width / 2 + glitchOffset, canvas.height / 2);
  
  const scale = 0.85 + (springProgress * 0.15) + (progress * 0.05); 
  ctx.scale(scale, scale);

  const text = (channelName ? channelName : "PRODUCT REVIEW").toUpperCase();
  
  // Background Shadow Text for Depth
  ctx.save();
  ctx.globalAlpha = 0.04 * introFade;
  ctx.font = `900 ${isPortrait ? '220px' : '300px'} Montserrat, sans-serif`;
  ctx.fillStyle = 'white';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, Math.sin(elapsed * 0.2) * 40, Math.cos(elapsed * 0.1) * 20);
  ctx.restore();

  // Premium Glow
  ctx.shadowColor = 'rgba(99, 102, 241, 0.9)';
  ctx.shadowBlur = 40 * springProgress;
  
  // Premium Gradient Text
  const textGrad = ctx.createLinearGradient(-400, 0, 400, 0);
  textGrad.addColorStop(0, '#818cf8'); 
  textGrad.addColorStop(0.5, '#f8fafc'); 
  textGrad.addColorStop(1, '#818cf8'); 
  
  ctx.fillStyle = textGrad;
  ctx.font = `900 ${isPortrait ? '110px' : '150px'} Montserrat, Segoe UI, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.letterSpacing = '14px';
  ctx.fillText(text, 0, 0);

  // Shimmer Sweep Effect
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  const shimmerX = -1200 + (elapsed * 650) % 2400;
  const sweepGrad = ctx.createLinearGradient(shimmerX, 0, shimmerX + 300, 0);
  sweepGrad.addColorStop(0, 'transparent');
  sweepGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.5)');
  sweepGrad.addColorStop(1, 'transparent');
  ctx.fillStyle = sweepGrad;
  ctx.fillRect(-1000, -200, 2000, 400);
  ctx.restore();

  // Subtitle with premium styling
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(148, 163, 184, 0.9)';
  ctx.font = `bold ${isPortrait ? '34px' : '42px'} Segoe UI, sans-serif`;
  ctx.letterSpacing = '20px';
  ctx.fillText("EXCLUSIVE PREVIEW", 0, isPortrait ? 130 : 160);

  // Underline Glow
  const lineW = (isPortrait ? 280 : 380) * springProgress;
  ctx.lineWidth = 4;
  const lineGrad = ctx.createLinearGradient(-lineW, 0, lineW, 0);
  lineGrad.addColorStop(0, 'transparent');
  lineGrad.addColorStop(0.5, '#6366f1');
  lineGrad.addColorStop(1, 'transparent');
  ctx.strokeStyle = lineGrad;
  ctx.beginPath();
  ctx.moveTo(-lineW, isPortrait ? 190 : 220);
  ctx.lineTo(lineW, isPortrait ? 190 : 220);
  ctx.stroke();

  ctx.restore();

  // Cinematic Vignette
  const vignette = ctx.createRadialGradient(
    canvas.width / 2, canvas.height / 2, canvas.width * 0.4,
    canvas.width / 2, canvas.height / 2, canvas.width * 0.75
  );
  vignette.addColorStop(0, 'transparent');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.6)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  drawFilmGrain(ctx, canvas, elapsed);
};

export const drawRichOverlay = (
  ctx: CanvasRenderingContext2D, 
  canvas: HTMLCanvasElement, 
  elapsed: number, 
  timePerSlide: number,
  videoFormat: 'landscape' | 'portrait',
  productFeatures: string[],
  qrCodeImage: HTMLImageElement | null,
  showSocialOverlay: boolean,
  slideshowDuration: number,
  channelName: string,
  theme: VideoTheme = VIDEO_THEMES[0],
  ctaVariant: CTAVariant = { main: 'GET THE LINK', sub: 'Check description below' },
  overlayLayout: OverlayLayout = 'classic'
) => {
  const isPortrait = videoFormat === 'portrait';
  
  // Apply film grain texture
  drawFilmGrain(ctx, canvas, elapsed);

  ctx.save();
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'transparent';
  
  // 1. Draw Product Features (Right Side)
  if (productFeatures && productFeatures.length > 0) {
    const featuresToDraw = productFeatures.slice(0, 4);
    const featureX = isPortrait ? canvas.width * 0.75 : canvas.width * 0.82;
    const startY = isPortrait ? canvas.height * 0.28 : canvas.height * 0.35;
    const spacing = isPortrait ? 160 : 135;

    featuresToDraw.forEach((feature, idx) => {
      const entryDelay = idx * 0.15 + 0.1;
      const entryProgress = Math.min(1, Math.max(0, (elapsed - entryDelay) * 2.5));
      if (entryProgress <= 0) return;

      // Easing: bounce effect
      const easedProgress = entryProgress < 1 ? 1 - Math.pow(1 - entryProgress, 3) : 1;

      ctx.save();
      ctx.globalAlpha = entryProgress;
      const animOffset = (1 - easedProgress) * 40;
      
      const boxWidth = isPortrait ? 380 : 460;
      const boxHeight = isPortrait ? 120 : 100;
      const bx = featureX - boxWidth / 2 + animOffset;
      const by = startY + idx * spacing - boxHeight / 2;

      // Premium Glassmorphism Box
      // Main background
      ctx.fillStyle = 'rgba(15, 23, 42, 0.7)'; // Deep slate
      ctx.beginPath();
      ctx.roundRect(bx, by, boxWidth, boxHeight, 20);
      ctx.fill();

      // Frosted Highlight
      const highlightGrad = ctx.createLinearGradient(bx, by, bx + boxWidth, by + boxHeight);
      highlightGrad.addColorStop(0, 'rgba(255, 255, 255, 0.1)');
      highlightGrad.addColorStop(0.5, 'transparent');
      highlightGrad.addColorStop(1, 'rgba(255, 255, 255, 0.05)');
      ctx.fillStyle = highlightGrad;
      ctx.fill();

      // Border
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Accent Bar with Glow — use theme palette
      const accentColors = theme.featureAccents;
      const accentColor = accentColors[idx % accentColors.length];
      ctx.fillStyle = accentColor;
      ctx.save();
      ctx.shadowColor = accentColor;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.roundRect(bx + 10, by + 20, 5, boxHeight - 40, 2.5);
      ctx.fill();
      ctx.restore();

      // Icon / Bullet (Diamond shape)
      ctx.save();
      ctx.translate(bx + 38, by + boxHeight / 2);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.fillRect(-6, -6, 12, 12);
      ctx.restore();

      // Typography
      ctx.fillStyle = 'white';
      ctx.font = `900 ${isPortrait ? '28px' : '26px'} Inter, Segoe UI, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.letterSpacing = '0.5px';
      
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;
      
      const paddingLeft = 65;
      const paddingRight = 25;
      const maxWidth = boxWidth - paddingLeft - paddingRight;
      
      ctx.fillText(feature.toUpperCase(), bx + paddingLeft, by + boxHeight / 2 + 1, maxWidth);
      
      ctx.restore();
    });
  }

  // 2 & 4. Unified Left Purchase Panel — CTA text stacked above QR code, anchored bottom-left
  {
    const ctaDelay    = 0.15;
    const ctaProgress = Math.min(1, Math.max(0, (elapsed - ctaDelay) * 2));
    const ctaEased    = ctaProgress < 1 ? 1 - Math.pow(1 - ctaProgress, 3) : 1;
    const ctaSlideIn  = Math.round((1 - ctaEased) * -55); // slides in from left

    const hasQR = !!(qrCodeImage && qrCodeImage.complete && qrCodeImage.naturalWidth > 0);

    // ── Panel geometry ─────────────────────────────────────────────────────────
    const pML   = isPortrait ? 36 : 50;           // panel left margin
    const pW    = isPortrait ? 405 : 335;          // panel width
    const pCX   = pML + pW / 2 + ctaSlideIn;     // panel center-X

    // Row measurements
    const mainFS  = isPortrait ? 76 : 64;
    const subFS   = isPortrait ? 33 : 28;
    const qrSz    = isPortrait ? 222 : 178;
    const badgeH  = isPortrait ? 35 : 29;
    const badgePB = isPortrait ? 26 : 20;
    const mainH   = mainFS + 10;
    const mainPB  = isPortrait ? 18 : 14;
    const subH    = subFS + 8;
    const subPB   = isPortrait ? 14 : 10;
    const arrowH  = isPortrait ? 56 : 46;
    const sepH    = isPortrait ? 26 : 20;
    const qrBlockH = hasQR
      ? (qrSz + 20 + (isPortrait ? 46 : 38) + (isPortrait ? 14 : 10))
      : 0;

    const contentH = badgeH + badgePB + mainH + mainPB + subH + subPB + arrowH + sepH + qrBlockH;
    const pPad  = isPortrait ? 26 : 20;
    const pH    = contentH + pPad * 2;
    const pMB   = isPortrait ? 60 : 52;
    const pY    = canvas.height - pMB - pH;
    const pX    = pML + ctaSlideIn;

    ctx.save();
    ctx.globalAlpha = ctaProgress;

    // ── Left-side readability wash (improves text legibility over product images) ──
    const leftWash = ctx.createLinearGradient(0, 0, pML + pW + 80, 0);
    leftWash.addColorStop(0,   'rgba(0,0,0,0.52)');
    leftWash.addColorStop(0.65, 'rgba(0,0,0,0.14)');
    leftWash.addColorStop(1,   'transparent');
    ctx.fillStyle = leftWash;
    ctx.fillRect(0, 0, pML + pW + 80, canvas.height);

    // ── Glassmorphism panel shadow + fill ─────────────────────────────────────
    ctx.save();
    ctx.shadowColor = theme.accentColor + '38';
    ctx.shadowBlur  = 40;
    ctx.fillStyle   = 'rgba(4, 8, 20, 0.80)';
    ctx.beginPath();
    ctx.roundRect(pX, pY, pW, pH, 22);
    ctx.fill();
    ctx.restore();

    // Panel inner top gleam
    const gleam = ctx.createLinearGradient(pX, pY, pX, pY + pH * 0.5);
    gleam.addColorStop(0, 'rgba(255,255,255,0.065)');
    gleam.addColorStop(1, 'transparent');
    ctx.fillStyle = gleam;
    ctx.beginPath();
    ctx.roundRect(pX, pY, pW, pH, 22);
    ctx.fill();

    // Panel border
    ctx.strokeStyle = theme.accentColor + '30';
    ctx.lineWidth   = 1.5;
    ctx.beginPath();
    ctx.roundRect(pX, pY, pW, pH, 22);
    ctx.stroke();

    // Animated left accent bar (pulsing glow)
    const barPulse = 0.75 + Math.sin(elapsed * 2.5) * 0.25;
    ctx.save();
    ctx.shadowColor  = theme.accentColor;
    ctx.shadowBlur   = 16 * barPulse;
    const accentBar  = ctx.createLinearGradient(0, pY + 25, 0, pY + pH - 25);
    accentBar.addColorStop(0, theme.accentColor);
    accentBar.addColorStop(1, theme.ctaGradient[2]);
    ctx.fillStyle    = accentBar;
    ctx.globalAlpha  = 0.85 + 0.15 * barPulse;
    ctx.beginPath();
    ctx.roundRect(pX + 2, pY + 25, 5, pH - 50, 2.5);
    ctx.fill();
    ctx.restore();

    // ── "HOT DEAL" badge ──────────────────────────────────────────────────────
    let curY = pY + pPad;
    const badgeW = isPortrait ? 152 : 128;
    const badgeX = pCX - badgeW / 2;
    const bdGrad = ctx.createLinearGradient(badgeX, 0, badgeX + badgeW, 0);
    bdGrad.addColorStop(0, theme.accentColor);
    bdGrad.addColorStop(1, theme.ctaGradient[2]);
    ctx.save();
    ctx.fillStyle    = bdGrad;
    ctx.shadowColor  = theme.accentColor + '80';
    ctx.shadowBlur   = 16;
    ctx.beginPath();
    ctx.roundRect(badgeX, curY, badgeW, badgeH, badgeH / 2);
    ctx.fill();
    ctx.shadowBlur   = 0;
    ctx.fillStyle    = 'white';
    ctx.font         = `800 ${isPortrait ? '16px' : '13px'} Inter, Segoe UI, sans-serif`;
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.letterSpacing = '1.2px';
    ctx.fillText('🔥 HOT DEAL', pCX, curY + badgeH / 2 + 1);
    ctx.restore();
    curY += badgeH + badgePB;

    // ── Main CTA Text ─────────────────────────────────────────────────────────
    const ctaGrad = ctx.createLinearGradient(pCX - 170, curY, pCX + 170, curY);
    ctaGrad.addColorStop(0,   theme.ctaGradient[0]);
    ctaGrad.addColorStop(0.5, theme.ctaGradient[1]);
    ctaGrad.addColorStop(1,   theme.ctaGradient[2]);
    ctx.fillStyle     = ctaGrad;
    ctx.font          = `900 ${mainFS}px Montserrat, Segoe UI, sans-serif`;
    ctx.textAlign     = 'center';
    ctx.textBaseline  = 'middle';
    ctx.shadowColor   = theme.ctaGradient[2] + '55';
    ctx.shadowBlur    = 26;
    ctx.shadowOffsetY = 5;
    ctx.letterSpacing = '1px';
    ctx.fillText(ctaVariant.main, pCX, curY + mainH / 2, pW - 32);
    curY += mainH + mainPB;

    // Shimmer sweep over CTA text
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const shimPos = -280 + (elapsed * 500) % 1100;
    const sweep   = ctx.createLinearGradient(pCX + shimPos, 0, pCX + shimPos + 150, 0);
    sweep.addColorStop(0,   'transparent');
    sweep.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    sweep.addColorStop(1,   'transparent');
    ctx.fillStyle = sweep;
    ctx.fillRect(pX + 8, curY - mainH - mainPB - 2, pW - 16, mainH + 4);
    ctx.restore();

    // ── Sub text ──────────────────────────────────────────────────────────────
    ctx.save();
    ctx.shadowBlur    = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle     = 'rgba(220, 230, 242, 0.85)';
    ctx.font          = `600 ${subFS}px Segoe UI, Roboto, sans-serif`;
    ctx.textAlign     = 'center';
    ctx.textBaseline  = 'middle';
    ctx.letterSpacing = '0.3px';
    ctx.fillText(ctaVariant.sub, pCX, curY + subH / 2, pW - 32);
    ctx.restore();
    curY += subH + subPB;

    // ── Animated arrow (pointing down toward QR code) ─────────────────────────
    const bounce = Math.sin(elapsed * 4) * 5;
    ctx.save();
    ctx.shadowBlur    = 0;
    ctx.shadowOffsetY = 0;
    ctx.translate(pCX, curY + arrowH / 2 + bounce);
    ctx.strokeStyle = theme.accentColor;
    ctx.lineWidth   = 9;
    ctx.lineCap     = 'round';
    ctx.lineJoin    = 'round';
    ctx.shadowBlur  = 12;
    ctx.shadowColor = theme.accentColor + '80';
    ctx.beginPath();
    ctx.moveTo(-19, -9);
    ctx.lineTo(0, 11);
    ctx.lineTo(19, -9);
    ctx.stroke();
    ctx.restore();
    curY += arrowH;

    // ── Separator line ────────────────────────────────────────────────────────
    const sepGrd = ctx.createLinearGradient(pX + 22, 0, pX + pW - 22, 0);
    sepGrd.addColorStop(0,   'transparent');
    sepGrd.addColorStop(0.5, theme.accentColor + '77');
    sepGrd.addColorStop(1,   'transparent');
    ctx.shadowBlur    = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle   = sepGrd;
    ctx.lineWidth     = 1.5;
    ctx.beginPath();
    ctx.moveTo(pX + 22, curY);
    ctx.lineTo(pX + pW - 22, curY);
    ctx.stroke();
    curY += sepH;

    // ── QR Code ───────────────────────────────────────────────────────────────
    if (hasQR && qrCodeImage) {
      const qrFade = Math.min(1, Math.max(0, (elapsed - 0.3) * 2.5));
      ctx.save();
      ctx.globalAlpha *= qrFade;

      const qx = pML + Math.floor((pW - qrSz) / 2) + ctaSlideIn;
      const qy = curY + 4;

      // QR white card
      ctx.fillStyle   = 'rgba(255,255,255,0.97)';
      ctx.shadowBlur  = 22;
      ctx.shadowColor = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.roundRect(qx - 9, qy - 9, qrSz + 18, qrSz + 18, 16);
      ctx.fill();
      ctx.strokeStyle = theme.accentColor + '28';
      ctx.lineWidth   = 1;
      ctx.stroke();

      ctx.drawImage(qrCodeImage, qx, qy, qrSz, qrSz);

      // "SCAN TO BUY" pill button (theme-colored)
      const btnW  = isPortrait ? 185 : 155;
      const btnH  = isPortrait ? 44 : 36;
      const btnX  = qx + (qrSz - btnW) / 2;
      const btnY  = qy + qrSz + (isPortrait ? 12 : 8);
      const bsGrd = ctx.createLinearGradient(btnX, 0, btnX + btnW, 0);
      bsGrd.addColorStop(0, theme.accentColor);
      bsGrd.addColorStop(1, theme.ctaGradient[2]);
      ctx.fillStyle   = bsGrd;
      ctx.shadowBlur  = 15;
      ctx.shadowColor = theme.accentColor + '50';
      ctx.beginPath();
      ctx.roundRect(btnX, btnY, btnW, btnH, btnH / 2);
      ctx.fill();
      ctx.fillStyle    = 'white';
      ctx.font         = `900 ${isPortrait ? '19px' : '16px'} Inter, Segoe UI, sans-serif`;
      ctx.textAlign    = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowBlur   = 0;
      ctx.letterSpacing = '1px';
      ctx.fillText('SCAN TO BUY', btnX + btnW / 2, btnY + btnH / 2 + 1);
      ctx.restore();
    }

    ctx.restore();
  }

  // 5. Social Overlay - Modern YouTube style
  if (showSocialOverlay) {
    const startShow = slideshowDuration * 0.45;
    const endShow = slideshowDuration * 0.75;
    
    if (elapsed >= startShow && elapsed <= endShow) {
      ctx.save();
      const animTime = 0.6;
      const alpha = elapsed < startShow + animTime ? (elapsed - startShow) / animTime :
                   elapsed > endShow - animTime ? (endShow - elapsed) / animTime : 1;
      
      const easedAlpha = alpha < 1 ? 1 - Math.pow(1 - alpha, 3) : 1;
      ctx.globalAlpha = easedAlpha;
      
      const bannerW = 480;
      const bannerH = 90;
      const bannerX = (canvas.width - bannerW) / 2;
      const bannerY = canvas.height - (isPortrait ? 220 : 180);
      
      // Shadow layer
      ctx.shadowBlur = 50;
      ctx.shadowColor = 'rgba(0,0,0,0.3)';
      ctx.fillStyle = 'rgba(255, 255, 255, 1)';
      ctx.beginPath();
      ctx.roundRect(bannerX, bannerY, bannerW, bannerH, 45);
      ctx.fill();
      
      // Channel Avatart Circle (Placeholder)
      ctx.fillStyle = theme.accentColor;
      ctx.beginPath();
      ctx.arc(bannerX + 45, bannerY + 45, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'white';
      ctx.font = 'bold 30px Inter';
      ctx.textAlign = 'center';
      ctx.fillText(channelName ? channelName[0].toUpperCase() : 'P', bannerX + 45, bannerY + 56);
      
      // Subscribe Button
      const btnW = 180;
      const btnH = 54;
      const btnX = bannerX + bannerW - btnW - 18;
      const btnY = bannerY + (bannerH - btnH) / 2;
      
      ctx.fillStyle = '#ff0000';
      ctx.beginPath();
      ctx.roundRect(btnX, btnY, btnW, btnH, 27);
      ctx.fill();
      
      ctx.fillStyle = 'white';
      ctx.font = '900 20px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SUBSCRIBE', btnX + btnW/2, btnY + 34);
      
      // Channel Name
      ctx.fillStyle = '#0f172a';
      ctx.font = '900 24px Inter, sans-serif';
      ctx.textAlign = 'left';
      const displayName = channelName ? `@${channelName}` : 'Join the Channel';
      ctx.fillText(displayName.toUpperCase(), bannerX + 90, bannerY + 55);
      
      ctx.restore();
    }
  }

  // 6. Global Cinematic Effects
  // Subtle Ambient Light Leak / Wash
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const washX = Math.sin(elapsed * 0.2) * 200;
  const washGrad = ctx.createRadialGradient(
    canvas.width * 0.8 + washX, 0, 0,
    canvas.width * 0.8 + washX, 0, canvas.width * 0.4
  );
  // Use theme accent for the ambient light wash
  washGrad.addColorStop(0, theme.accentColor + '14'); // 8% opacity
  washGrad.addColorStop(1, 'transparent');
  ctx.fillStyle = washGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();

  // Persistent Cinematic Vignette
  ctx.save();
  const vignette = ctx.createRadialGradient(
    canvas.width / 2, canvas.height / 2, canvas.width * 0.45,
    canvas.width / 2, canvas.height / 2, canvas.width * 0.85
  );
  vignette.addColorStop(0, 'transparent');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.4)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();

  ctx.restore();
};

export const createWavUrl = (base64Audio: string) => {
  const binaryString = atob(base64Audio);
  const pcmData = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    pcmData[i] = binaryString.charCodeAt(i);
  }

  // Check if it already has a RIFF header (starts with 'RIFF')
  if (binaryString.startsWith('RIFF')) {
    const blob = new Blob([pcmData], { type: 'audio/wav' });
    return URL.createObjectURL(blob);
  } else if (binaryString.startsWith('ID3') || binaryString.startsWith('\xFF\xFB') || binaryString.startsWith('\xFF\xF3') || binaryString.startsWith('\xFF\xF2')) {
    const blob = new Blob([pcmData], { type: 'audio/mpeg' });
    return URL.createObjectURL(blob);
  } else if (binaryString.startsWith('OggS')) {
    const blob = new Blob([pcmData], { type: 'audio/ogg' });
    return URL.createObjectURL(blob);
  }

  const createWavHeader = (dataLength: number, sampleRate: number, numChannels: number, bitsPerSample: number) => {
    const buffer = new ArrayBuffer(44);
    const view = new DataView(buffer);
    const writeString = (offset: number, string: string) => {
      for (let i = 0; i < string.length; i++) {
        view.setUint8(offset + i, string.charCodeAt(i));
      }
    };
    writeString(0, 'RIFF');
    view.setUint32(4, 36 + dataLength, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
    view.setUint16(32, numChannels * (bitsPerSample / 8), true);
    view.setUint16(34, bitsPerSample, true);
    writeString(36, 'data');
    view.setUint32(40, dataLength, true);
    return new Uint8Array(buffer);
  };

  const wavHeader = createWavHeader(pcmData.length, 24000, 1, 16);
  const wavBytes = new Uint8Array(wavHeader.length + pcmData.length);
  wavBytes.set(wavHeader, 0);
  wavBytes.set(pcmData, wavHeader.length);

  const blob = new Blob([wavBytes], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
};

let sharedAudioCtx: AudioContext | null = null;
export const getAudioContext = () => {
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
  }
  return sharedAudioCtx;
};

/**
 * Call this after each render completes to close the AudioContext and free all
 * decoded AudioBuffers from memory. A fresh context is created on the next
 * getAudioContext() call so the next render always starts clean.
 */
export const resetAudioContext = async () => {
  // We no longer close the singleton to prevent "max limit" issues.
  // Instead, we just suspend it to clear hardware state between runs.
  // The disconnect() and nulling in renderVideoBlob handles the actual memory.
  if (sharedAudioCtx && sharedAudioCtx.state === 'running') {
    try {
      await sharedAudioCtx.suspend();
    } catch (e) {}
  }
};

export const clearOldOpfsFiles = async () => {
  try {
    if ('storage' in navigator && 'getDirectory' in (navigator as any).storage) {
      const root = await (navigator as any).storage.getDirectory() as FileSystemDirectoryHandle;
      // @ts-ignore
      for await (const [name, handle] of root.entries()) {
        if (name.startsWith('_video_render_')) {
          await root.removeEntry(name);
        }
      }
    }
  } catch(e) {
    console.warn("Could not clear old OPFS files");
  }
};

export const decodeAudioDataSafe = (audioCtx: AudioContext, audioData: ArrayBuffer): Promise<AudioBuffer> => {
  return new Promise((resolve, reject) => {
    // 500 error JSONs returned as audio/mpeg are usually very small (< 1kb)
    // whereas even a 1s 48kbps mono MP3 is ~6kb.
    if (audioData.byteLength < 200) {
      const decoder = new TextDecoder();
      const text = decoder.decode(audioData);
      if (text.includes('"error"')) {
        try {
          const errJson = JSON.parse(text);
          return reject(new Error(errJson.error || "Server returned a TTS error"));
        } catch(e) {}
      }
      return reject(new Error(`Audio data too small to decode (${audioData.byteLength} bytes). The server might have returned an error.`));
    }

    const promise = audioCtx.decodeAudioData(
      audioData,
      (decoded) => resolve(decoded),
      (err) => {
        console.error("decodeAudioData internal error:", err);
        reject(new Error(`Unable to decode audio data (${audioData.byteLength} bytes). The format might be unsupported or corrupted.`));
      }
    );
    if (promise) {
      promise.catch((err) => {
        console.error("decodeAudioData promise error:", err);
        reject(new Error(`Unable to decode audio data (${audioData.byteLength} bytes): ${err.message || 'Unknown error'}`));
      });
    }
  });
};

export const trimSilence = (audioCtx: AudioContext, buffer: AudioBuffer): AudioBuffer => {
  const channelData = buffer.getChannelData(0);
  let startOffset = 0;
  for (let i = 0; i < channelData.length; i++) {
    if (Math.abs(channelData[i]) > 0.05) { // Threshold increased from 0.01 to 0.05 to skip breath noise / MP3 header noise
      startOffset = Math.max(0, i - Math.floor(buffer.sampleRate * 0.05)); // keep 50ms of padding
      break;
    }
  }
  if (startOffset === 0) return buffer;
  const newLength = buffer.length - startOffset;
  const newBuffer = audioCtx.createBuffer(buffer.numberOfChannels, newLength, buffer.sampleRate);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    newBuffer.getChannelData(c).set(buffer.getChannelData(c).subarray(startOffset));
  }
  return newBuffer;
};

/**
 * Upmix a mono AudioBuffer to stereo by duplicating the single channel.
 * If the buffer already has 2+ channels it is returned unchanged.
 * This ensures the MediaRecorder always encodes proper stereo audio.
 */
export const ensureStereoBuffer = (audioCtx: AudioContext, buffer: AudioBuffer): AudioBuffer => {
  if (buffer.numberOfChannels >= 2) return buffer;
  const stereo = audioCtx.createBuffer(2, buffer.length, buffer.sampleRate);
  const src = buffer.getChannelData(0);
  stereo.getChannelData(0).set(src);
  stereo.getChannelData(1).set(src);
  return stereo;
};

/**
 * Connect `sourceNode` to `dest` through an explicit stereo splitter→merger chain.
 * This forces browsers (Chrome, Firefox, Edge) to route both L and R channels
 * into the MediaStreamAudioDestinationNode instead of silently collapsing to mono.
 *
 * @param sourceNode   - The audio node whose output should be routed stereo.
 * @param merger       - A shared ChannelMergerNode(2) already connected to `dest`.
 * @param audioCtx     - The active AudioContext.
 * @param leftInput    - Which merger input index to use for the left channel (default 0).
 * @param rightInput   - Which merger input index to use for the right channel (default 1).
 */
const connectStereo = (
  sourceNode: AudioNode,
  merger: ChannelMergerNode,
  audioCtx: AudioContext,
  leftInput: number = 0,
  rightInput: number = 1
): void => {
  const splitter = audioCtx.createChannelSplitter(2);
  sourceNode.connect(splitter);
  splitter.connect(merger, 0, leftInput);  // Left channel  → merger input 0
  splitter.connect(merger, 1, rightInput); // Right channel → merger input 1
};

class RenderSemaphore {
  private queue: Array<() => void> = [];
  private activeCount = 0;
  private maxConcurrent = 1;

  setMaxConcurrent(n: number) {
    this.maxConcurrent = n;
    // If we increased the limit, immediately drain as many as we can from the queue
    while (this.queue.length > 0 && this.activeCount < this.maxConcurrent) {
      this.activeCount++;
      const next = this.queue.shift();
      if (next) next();
    }
  }

  async acquire(): Promise<() => void> {
    if (this.activeCount < this.maxConcurrent) {
      this.activeCount++;
      return () => this.release();
    }
    return new Promise<() => void>((resolve) => {
      this.queue.push(() => {
        resolve(() => this.release());
      });
    });
  }

  private release() {
    if (this.queue.length > 0) {
      const next = this.queue.shift();
      if (next) next();
      // activeCount remains same: one finishes, one starts
    } else {
      this.activeCount = Math.max(0, this.activeCount - 1);
    }
  }
}

export const renderMutex = new RenderSemaphore();
export const setGlobalConcurrency = (n: number) => renderMutex.setMaxConcurrent(n);

export const renderVideoBlob = async (
  allImages: any[], 
  audioUrl: string, 
  introVideo: File | null, 
  outroVideo: File | null,
  bgMusic: File | null,
  onProgress: (progress: number, phase: string) => void,
  videoFormat: 'landscape' | 'portrait' = 'landscape',
  directStream?: FileSystemWritableFileStream | null,
  productFeatures: string[] = [],
  showSocialOverlay: boolean = true,
  channelName: string = '',
  showQRCode: boolean = false,
  affiliateLink: string = '',
  bgVideoUrls?: string[],
  videoThemeIndex: number = 0,
  ctaVariant: CTAVariant = { main: 'GET THE LINK', sub: 'Check description below' },
  overlayLayout: OverlayLayout = 'classic'
): Promise<Blob | null> => {
  const releaseLock = await renderMutex.acquire();
  
  // Hoist variables for finally block scope
  let slideshowWorker: Worker | null = null;
  let slideshowWorkerUrl: string | null = null;
  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let bgAudioEl: HTMLAudioElement | null = null;
  let bgMediaSource: MediaElementAudioSourceNode | null = null;
  let bgMusicUrl: string | null = null;
  let mainSourceNode: AudioBufferSourceNode | null = null;
  let bgGainNode: GainNode | null = null;
  let dest: MediaStreamAudioDestinationNode | null = null;
  let audioBuffer: AudioBuffer | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let bgCanvas1: HTMLCanvasElement | null = null;
  let bgCanvas2: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let loadedImages: HTMLImageElement[] = [];
  let qrDataUrl: string = '';
  let bgVideoElement: HTMLVideoElement | null = null;

  try {
    // 0. Pre-generate QR Code if needed
    if (showQRCode && affiliateLink) {
      qrDataUrl = await generateQRCode(affiliateLink);
    }
    
    // 0.1 Load background video if provided
    let bgVideoSwaps = 0;
    if (bgVideoUrls && bgVideoUrls.length > 0) {
      bgVideoElement = document.createElement('video');
      bgVideoElement.crossOrigin = 'anonymous';
      bgVideoElement.src = bgVideoUrls[0];
      bgVideoElement.loop = true;
      bgVideoElement.muted = true;
      bgVideoElement.playsInline = true;
      
      // Off-screen rendering: Browsers need the element in the DOM to decode efficiently
      bgVideoElement.style.position = 'fixed';
      bgVideoElement.style.top = '0';
      bgVideoElement.style.left = '0';
      bgVideoElement.style.width = '10px';
      bgVideoElement.style.height = '10px';
      bgVideoElement.style.opacity = '0.05'; // Prevent aggressive throttling by setting > 0.01 opacity
      bgVideoElement.style.pointerEvents = 'none';
      bgVideoElement.style.zIndex = '-9999';
      document.body.appendChild(bgVideoElement);

      await new Promise((resolve) => {
        bgVideoElement!.onloadedmetadata = () => resolve(true);
        bgVideoElement!.onerror = () => resolve(false);
      });
      // Delay play() until slideshow actually starts to save CPU during intro
    }

    const isPortrait = videoFormat === 'portrait';
    canvas = document.createElement('canvas');
    canvas.width = isPortrait ? 1080 : 1920;
    canvas.height = isPortrait ? 1920 : 1080;
    ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error("Failed to get canvas context");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const getVideoDuration = (file: File): Promise<number> => {
      return new Promise((resolve) => {
        const video = document.createElement('video');
        video.onloadedmetadata = () => {
          resolve(video.duration);
          URL.revokeObjectURL(video.src);
        };
        video.onerror = () => {
          resolve(0);
          URL.revokeObjectURL(video.src);
        };
        video.src = URL.createObjectURL(file);
      });
    };

    let introDuration = 0;
    let outroDuration = 0;
    if (introVideo) {
      introDuration = await getVideoDuration(introVideo);
    } else {
      introDuration = 0; // AUTO-INTRO DURATION removed
    }
    if (outroVideo) outroDuration = await getVideoDuration(outroVideo);

    // Preload the QR code image for synchronous rendering
    let preloadedQrImage: HTMLImageElement | null = null;
    if (qrDataUrl) {
      preloadedQrImage = await new Promise<HTMLImageElement>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(img); // Handle error silently
        img.src = qrDataUrl;
      });
    }

  loadedImages = (await Promise.all(allImages.map(img => {
    return new Promise<HTMLImageElement | null>((resolve) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => {
        if (image.width === 0 || image.height === 0) {
          console.warn("Image has 0 dimensions, skipping:", img.src);
          resolve(null);
        } else {
          resolve(image);
        }
      };
      image.onerror = (e) => {
        console.error("Failed to load image:", img.src, e);
        resolve(null);
      };
      if (img.src.startsWith('data:')) {
        image.src = img.src;
      } else {
        image.src = `/api/proxy-image?url=${encodeURIComponent(img.src)}`;
      }
      
      // Use image.decode() to ensure the browser has already decoded the bitmap
      // and pushed it to the GPU/Cache before we ever try to draw it.
      image.decode()
        .then(() => {
          if (image.width > 0 && image.height > 0) {
            resolve(image);
          } else {
            console.warn("Decoded image has 0 dimensions:", img.src);
            resolve(null);
          }
        })
        .catch(() => {
          // Fallback if decode() fails on older browsers or weird images
          if (image.complete && image.width > 0) resolve(image);
          else image.onload = () => {
            if (image.width > 0) resolve(image);
            else resolve(null);
          };
        });
    });
  }))).filter((img): img is HTMLImageElement => img !== null);

  if (loadedImages.length === 0) {
    throw new Error("Failed to load any images for export");
  }

  // Two reusable canvases for blurred backgrounds (to avoid OOM from applying filter every frame)
  bgCanvas1 = document.createElement('canvas');
  bgCanvas1.width = canvas.width;
  bgCanvas1.height = canvas.height;
  const bgCtx1 = bgCanvas1.getContext('2d', { alpha: false });
  
  bgCanvas2 = document.createElement('canvas');
  bgCanvas2.width = canvas.width;
  bgCanvas2.height = canvas.height;
  const bgCtx2 = bgCanvas2.getContext('2d', { alpha: false });

  let cachedBgImg1: HTMLImageElement | null = null;
  let cachedBgImg2: HTMLImageElement | null = null;

  const updateCachedBg = (bgCtx: CanvasRenderingContext2D, img: HTMLImageElement) => {
    if (!bgCtx) return;
    bgCtx.fillStyle = '#18181b';
    bgCtx.fillRect(0, 0, canvas.width, canvas.height);
    bgCtx.filter = 'blur(25px) brightness(0.3)';
    const bgScale = Math.max(canvas.width / img.width, canvas.height / img.height);
    const bgW = img.width * bgScale;
    const bgH = img.height * bgScale;
    bgCtx.drawImage(img, (canvas.width - bgW) / 2, (canvas.height - bgH) / 2, bgW, bgH);
    bgCtx.filter = 'none';
  };

    const audioCtx = getAudioContext();
    if (audioCtx.state === 'suspended') {
      try {
        await audioCtx.resume();
      } catch (e) {
        console.warn("Could not resume AudioContext", e);
      }
    }
    dest = audioCtx.createMediaStreamDestination();
    // Force stereo on the destination node itself
    dest.channelCount = 2;
    dest.channelCountMode = 'explicit';
    dest.channelInterpretation = 'speakers';

    // Create a shared stereo ChannelMerger that sits between all audio sources and
    // the destination. Connecting sources through splitter→merger forces the browser
    // to write explicit L/R channel data rather than collapsing to mono.
    const stereoMerger = audioCtx.createChannelMerger(2);
    stereoMerger.channelCountMode = 'explicit';
    stereoMerger.channelInterpretation = 'speakers';
    stereoMerger.connect(dest);

    stream = canvas.captureStream(30);
    stream.addTrack(dest.stream.getAudioTracks()[0]);

  let mimeType = '';
  if (MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')) mimeType = 'video/webm;codecs=vp9,opus';
  else if (MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')) mimeType = 'video/webm;codecs=vp8,opus';
  else if (MediaRecorder.isTypeSupported('video/webm')) mimeType = 'video/webm';
  else if (MediaRecorder.isTypeSupported('video/mp4;codecs=avc1,mp4a.40.2')) mimeType = 'video/mp4;codecs=avc1,mp4a.40.2';
  else if (MediaRecorder.isTypeSupported('video/mp4')) mimeType = 'video/mp4';

  // 8 Mbps — matches YouTube's recommended upload bitrate for 1080p30.
  // Higher than the old 5 Mbps, giving sharper product image frames with less compression.
  const BIT_RATE = 8_000_000;
  // 192 kbps stereo Opus — ensures the encoder doesn't silently downmix to mono at lower bitrates
  const AUDIO_BIT_RATE = 192_000;
  const options = mimeType
    ? { mimeType, videoBitsPerSecond: BIT_RATE, audioBitsPerSecond: AUDIO_BIT_RATE }
    : { videoBitsPerSecond: BIT_RATE, audioBitsPerSecond: AUDIO_BIT_RATE };
  recorder = new MediaRecorder(stream, options);
  
  const extension = mimeType.includes('mp4') ? 'video/mp4' : 'video/webm';

  // --- Memory-safe recording ---
  // If the File System Access API is available, stream recorded chunks directly
  // to a temporary file on disk so we never accumulate hundreds of MB in RAM.
  // We write to a unique name in the Origin Private File System (OPFS) which
  // doesn't require a user prompt and is automatically cleaned up by the browser.
  let opfsFile: FileSystemFileHandle | null = null;
  let opfsWritable: FileSystemWritableFileStream | null = null;
  const chunks: Blob[] = []; // fallback when OPFS is unavailable

  try {
    if ('storage' in navigator && 'getDirectory' in (navigator as any).storage) {
      const root = await (navigator as any).storage.getDirectory() as FileSystemDirectoryHandle;
      opfsFile = await root.getFileHandle(`_video_render_${Date.now()}.${extension.split('/')[1]}`, { create: true });
      opfsWritable = await opfsFile.createWritable();
    }
  } catch (e) {
    console.warn('OPFS not available, accumulating chunks in RAM', e);
    opfsFile = null;
    opfsWritable = null;
  }

  let isWriting = false;
  const writeQueue: Blob[] = [];

  const processWriteQueue = async () => {
    if (isWriting) return;
    isWriting = true;
    try {
      while (writeQueue.length > 0) {
        const data = writeQueue.shift();
        if (!data) continue;
        try {
          if (directStream) {
            await directStream.write(data);
          } else if (opfsWritable) {
            await opfsWritable.write(data);
          } else {
            chunks.push(data);
          }
        } catch (err) {
          console.error('Video chunk write error', err);
        }
      }
    } finally {
      isWriting = false;
    }
  };

  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) {
      writeQueue.push(e.data);
      processWriteQueue();
    }
  };

  const recordingPromise = new Promise<Blob | null>((resolve, reject) => {
    // Safety timeout to prevent infinite UI hang at 100%
    const globalTimeout = setTimeout(() => {
       console.error("Recording promise timed out!");
       resolve(null);
    }, 600000); // 10 minute absolute max

    recorder.onstop = async () => {
      onProgress(100, 'finalizing');
      // Drain the write queue before resolving with a safety timeout (10s)
      const stopLimit = Date.now() + 10000;
      while ((isWriting || writeQueue.length > 0) && Date.now() < stopLimit) {
        await new Promise(r => setTimeout(r, 100));
      }
      clearTimeout(globalTimeout);

      try {
        if (directStream) {
          resolve(null);
        } else if (opfsWritable && opfsFile) {
          try {
            await opfsWritable.close();
          } catch(e) {
            console.error("Closing OPFS failed", e);
          }
          const file = await opfsFile.getFile();
          resolve(file);
        } else {
          resolve(new Blob(chunks, { type: extension }));
        }
      } catch (err) {
        console.error('Final blob generation failed', err);
        reject(err);
      }
    };
    recorder.onerror = (e) => reject(e);
  });

  // --- Pre-fetch and decode main audio ---
  // Moved to the pre-decoding phase below for consistency

  // Hoist audio nodes so they can be aggressively disconnected in the finally block
  // NOTE: these variables are already declared at the top of renderVideoBlob for the finally block.

  if (bgMusic) {
    try {
      bgMusicUrl = URL.createObjectURL(bgMusic);
      bgAudioEl = new Audio(bgMusicUrl);
      bgAudioEl.loop = true;
      bgMediaSource = audioCtx.createMediaElementSource(bgAudioEl);
    } catch (e) {
      console.error("Failed to set up background music", e);
    }
  }

  // Draw the first image (or black frame) synchronously onto the canvas BEFORE
  // starting the recorder, so the encoder never sees a blank frame at the start.
  // --- PRE-DECODING PHASE ---
  // Decode all audio upfront to avoid blocking the main thread during recording.
  // This is the single biggest fix for "FPS drops at beginning".
  onProgress(0, 'pre-processing');
  
  const decodeFileAudio = async (file: File | null) => {
    if (!file) return null;
    try {
      const buffer = await file.arrayBuffer();
      return await decodeAudioDataSafe(audioCtx, buffer);
    } catch (e) {
      console.warn("Failed to pre-decode audio for file", file.name, e);
      return null;
    }
  };

  const [mainAudioBuffer, introAudioBuffer, outroAudioBuffer] = await Promise.all([
    fetch(audioUrl).then(r => r.arrayBuffer()).then(b => decodeAudioDataSafe(audioCtx, b)).then(b => trimSilence(audioCtx, b)).then(b => ensureStereoBuffer(audioCtx, b)),
    decodeFileAudio(introVideo).then(b => b ? ensureStereoBuffer(audioCtx, b) : null),
    decodeFileAudio(outroVideo).then(b => b ? ensureStereoBuffer(audioCtx, b) : null)
  ]);

  audioBuffer = mainAudioBuffer;

  // High-Quality Warmup: Draw the first frame several times before the first timer tick.
  // This guarantees the first encoded chunk has a solid keyframe and prevents the
  // common "first 0.5s freeze" in browser MediaRecorder implementations.
  if (!introVideo && loadedImages.length > 0) {
    const firstImg = loadedImages[0];
    if (cachedBgImg1 !== firstImg) {
      updateCachedBg(bgCtx1!, firstImg);
      cachedBgImg1 = firstImg;
    }
    for (let i = 0; i < 5; i++) {
      ctx.drawImage(bgCanvas1, 0, 0);
      const s = Math.min(canvas.width / firstImg.width, canvas.height / firstImg.height);
      ctx.drawImage(firstImg, (canvas.width - firstImg.width * s) / 2, (canvas.height - firstImg.height * s) / 2, firstImg.width * s, firstImg.height * s);
      drawRichOverlay(ctx!, canvas!, 0, 4, videoFormat, productFeatures, preloadedQrImage, showSocialOverlay, audioBuffer?.duration || 0, channelName, VIDEO_THEMES[videoThemeIndex % VIDEO_THEMES.length], ctaVariant, overlayLayout);
    }
  } else {
    // If we have an intro video, warm up with a black frame to prevent slideshow flash
    ctx.fillStyle = '#18181b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < 5; i++) {
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  }

  // timeslice so ondataavailable fires every 1000ms, not only at stop() to reduce I/O overhead
  recorder.start(1000);

  // Give the encoder ~300 ms to stabilize before audio/animation start.
  await new Promise(r => setTimeout(r, 300));

  const playVideo = async (file: File, preDecodedAudio?: AudioBuffer | null) => {
    return new Promise<void>((resolve) => {
      const video = document.createElement('video');
      video.playsInline = true;
      video.muted = true;
      
      video.style.position = 'fixed';
      video.style.top = '0';
      video.style.left = '0';
      video.style.width = '200px';
      video.style.height = '200px';
      video.style.opacity = '0.05'; // Prevent aggressive throttling in Chrome for hidden background videos
      video.style.zIndex = '-9999';
      video.style.pointerEvents = 'none';
      document.body.appendChild(video);

      let sourceNode: AudioBufferSourceNode | MediaElementAudioSourceNode | null = null;
      let sourceStarted = false;
      let isDone = false; // Prevents double-resolve
      
      // Use pre-decoded audio if available, otherwise NO audio
      if (preDecodedAudio) {
        sourceNode = audioCtx.createBufferSource();
        (sourceNode as AudioBufferSourceNode).buffer = preDecodedAudio;
        // Route through splitter→merger to guarantee stereo into the dest node
        connectStereo(sourceNode, stereoMerger, audioCtx);
        video.muted = true; // Video audio is handled by the pre-decoded buffer
      } else {
        // DO NOT fallback to MediaElementSource. It causes the video to permanently stall 
        // in Chromium when connected to a MediaStreamDestination without speakers.
        // If pre-decoding failed, assume the intro/outro video has no audio track.
        console.warn("Pre-decoded audio is null. Playing video without audio track, avoiding Web Audio stalling.");
        video.muted = true;
      }

      // Small secondary canvas for high-performance "fast blur"
      const blurCanvas = document.createElement('canvas');
      blurCanvas.width = 128;
      blurCanvas.height = Math.round(128 * (canvas!.height / canvas!.width));
      const blurCtx = blurCanvas.getContext('2d', { alpha: false });

      let cleanupWorker: (() => void) | null = null;
      const cleanup = () => {
        if (cleanupWorker) cleanupWorker();
        video.onended = null;
        video.onerror = null;
        video.oncanplay = null;
        if (sourceNode && sourceStarted) {
          try { 
            if (sourceNode instanceof AudioBufferSourceNode) {
              sourceNode.stop(); 
            }
          } catch(e){}
        }
        URL.revokeObjectURL(video.src);
        video.remove();
        blurCanvas.width = 0; blurCanvas.height = 0;
      };

      const finishOnce = () => {
        if (isDone) return;
        isDone = true;
        cleanup();
        resolve();
      };
      
      video.onerror = (e) => {
        console.error("Intro/outro video error:", e);
        finishOnce();
      };

      const draw = () => {
        if (isDone) return;
        
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          // --- FAST BLUR BACKGROUND ---
          if (blurCtx) {
            blurCtx.drawImage(video, 0, 0, blurCanvas.width, blurCanvas.height);
            ctx.save();
            ctx.globalAlpha = 1;
            ctx.drawImage(blurCanvas, 0, 0, canvas.width, canvas.height);
            
            ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.restore();
          } else {
            ctx.fillStyle = '#18181b';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
          }

          const scale = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
          const w = video.videoWidth * scale;
          const h = video.videoHeight * scale;
          const x = (canvas.width - w) / 2;
          const y = (canvas.height - h) / 2;
          
          ctx.drawImage(video, x, y, w, h);
          drawFilmGrain(ctx!, canvas!, video.currentTime);
        }
      };
      
      video.addEventListener('play', () => {
        if (!sourceStarted && sourceNode) {
          if (sourceNode instanceof AudioBufferSourceNode) {
            // Start the audio buffer — let it play for its full duration
            sourceNode.start(0);
            
            // Explicitly resolve when the audio finishes playing
            sourceNode.onended = () => {
              if (video.ended) {
                 finishOnce();
              }
            };
          }
          sourceStarted = true;
        }

        // Determine the effective playback duration:
        // Use the LONGER of video duration and pre-decoded audio duration
        // so the intro audio is never cut short.
        const videoDuration = video.duration > 0 ? video.duration : 10;
        const audioDuration = preDecodedAudio ? preDecodedAudio.duration : 0;
        const effectiveDuration = Math.max(videoDuration, audioDuration);
        
        // When the video ends but audio is still playing, keep drawing the last frame
        video.onended = () => {
          if (preDecodedAudio && audioDuration > videoDuration) {
            // Video finished but audio still playing — keep drawing last frame
            // The failsafe timeout below will resolve when audio finishes
            console.log(`Intro video ended, but audio has ${(audioDuration - videoDuration).toFixed(1)}s remaining. Continuing...`);
          } else {
            finishOnce();
          }
        };

        // Failsafe timeout based on the effective (longer) duration
        const maxDurationMs = effectiveDuration * 1000 + 3000;
        setTimeout(() => {
          if (!isDone) {
            console.warn("Forcing intro/outro video end due to timeout:", file.name);
            finishOnce();
          }
        }, maxDurationMs);

        const workerBlob = new Blob([
          `let interval;
           self.onmessage = function(e) {
             if (e.data === 'start') {
               interval = setInterval(() => self.postMessage('tick'), 1000 / 30);
             } else if (e.data === 'stop') {
               clearInterval(interval);
               self.close();
             }
           };`
        ], { type: 'application/javascript' });
        const workerUrl = URL.createObjectURL(workerBlob);
        const ticker = new Worker(workerUrl);
        
        cleanupWorker = () => {
          ticker.postMessage('stop');
          ticker.terminate();
          URL.revokeObjectURL(workerUrl);
        };
        
        ticker.onmessage = () => draw();
        ticker.postMessage('start');
      });

      video.src = URL.createObjectURL(file);
      const attemptPlay = () => {
        video.play().catch(err => {
          console.error("Video play failed completely:", err);
          finishOnce();
        });
      };

      if (video.readyState >= 3) {
        attemptPlay();
      } else {
        video.oncanplay = attemptPlay;
      }
      video.load();
    });
  };



  // Slideshow worker references — already declared at the top of renderVideoBlob for the finally block.

  if (introVideo) {
    onProgress(0, 'intro');
    await playVideo(introVideo, introAudioBuffer);
    // Immediately draw first frame so canvas is never blank between phases
    if (loadedImages.length > 0) {
      const img = loadedImages[0];
      const scale = Math.min(canvas.width / img.width, canvas.height / img.height);
      ctx.fillStyle = '#18181b';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (cachedBgImg1 !== img) {
        updateCachedBg(bgCtx1!, img);
        cachedBgImg1 = img;
      }
      ctx.globalAlpha = 1;
      ctx.drawImage(bgCanvas1, 0, 0);
      ctx.drawImage(img, (canvas.width - img.width * scale) / 2, (canvas.height - img.height * scale) / 2, img.width * scale, img.height * scale);
      drawRichOverlay(ctx!, canvas!, 0, 4, videoFormat, productFeatures, preloadedQrImage, showSocialOverlay, audioBuffer?.duration || 0, channelName, VIDEO_THEMES[videoThemeIndex % VIDEO_THEMES.length], ctaVariant, overlayLayout);
    }
  } else {
    // AUTO INTRO PHASE REMOVED
    onProgress(0, 'intro');
  }

  onProgress(0, 'slideshow');
  
  if (bgVideoElement) {
    try { 
      await bgVideoElement.play(); 
    } catch(e) {
      console.warn("Auto-play failed for background video", e);
    }
  }

  const slideshowPromise = new Promise<void>((resolve, reject) => {
    try {
      mainSourceNode = audioCtx.createBufferSource();
      mainSourceNode.buffer = audioBuffer;
      // Route through splitter→merger to guarantee stereo into the dest node
      connectStereo(mainSourceNode, stereoMerger, audioCtx);
      const audioStartTime = audioCtx.currentTime;

      let playbackRate = 1.0;
      let duration = audioBuffer!.duration;

      if (videoFormat === 'portrait') {
        const MAX_TOTAL_TIME = 59.5;
        const availableSlideshowTime = MAX_TOTAL_TIME - (introDuration + outroDuration);
        const safeTime = Math.max(5.0, availableSlideshowTime);
        if (duration > safeTime) {
          playbackRate = duration / safeTime;
          duration = safeTime;
        }
      }

      mainSourceNode.playbackRate.value = playbackRate; // Played at natural frequency - resolved 'underwater' sound
      mainSourceNode.start(audioStartTime);

      if (bgAudioEl && bgMediaSource) {
        try {
          bgGainNode = audioCtx.createGain();
          // Adjust background music volume: lower it if there's a voiceover, otherwise keep it at 25%
          bgGainNode.gain.value = 0.25; 
          bgMediaSource.connect(bgGainNode);
          // Route through splitter→merger to guarantee stereo into the dest node
          connectStereo(bgGainNode, stereoMerger, audioCtx);
          bgAudioEl.play().catch(e => console.error("bg audio play error", e));
        } catch (e) {
          console.error("Failed to start background music", e);
        }
      }

      const timePerImage = 4;
      const fadeDuration = 0.5;
      const startTime = audioStartTime;
      const systemStartTime = performance.now() / 1000;
      let done = false;
      let lastProgressUpdate = -1;

      const easeInOutSine = (x: number) => -(Math.cos(Math.PI * x) - 1) / 2;

      const drawFrame = () => {
        if (done) return;
        ctx!.globalAlpha = 1;
        ctx!.shadowBlur = 0;
        ctx!.shadowColor = 'transparent';
        ctx!.filter = 'none';

        let elapsed = audioCtx.currentTime - startTime;
        if (audioCtx.state === 'suspended' || elapsed <= 0) {
           elapsed = ((performance.now() / 1000) - systemStartTime) * playbackRate;
        }
        const progress = Math.min(100, Math.round((elapsed / duration) * 100));
        
        if (progress !== lastProgressUpdate) {
          lastProgressUpdate = progress;
          onProgress(progress, 'slideshow');
        }

        if (elapsed >= duration) {
          done = true;
          try { mainSourceNode?.stop(); } catch(e) {}
          if (bgAudioEl) bgAudioEl.pause();
          resolve();
          return;
        }

        // --- DRAW BACKGROUND ---
        if (bgVideoElement) {
           // Direct B-Roll rendering
           ctx!.drawImage(bgVideoElement, 0, 0, canvas!.width, canvas!.height);
           
           if (bgVideoUrls && bgVideoUrls.length > 0) {
             const timePerClip = duration / bgVideoUrls.length;
             const expectedIndex = Math.min(Math.floor(elapsed / timePerClip), bgVideoUrls.length - 1);
             if (expectedIndex !== bgVideoSwaps) {
                 bgVideoSwaps = expectedIndex;
                 bgVideoElement.src = bgVideoUrls[expectedIndex];
                 bgVideoElement.load();
                 bgVideoElement.play().catch(() => {});
             }
           }
        } else {
           // Blurred background cross-fade
           if (loadedImages.length > 0) {
             const imgIndex = Math.floor(elapsed / timePerImage) % loadedImages.length;
             const img = loadedImages[imgIndex];
             if (cachedBgImg1 !== img) {
               updateCachedBg(bgCtx1!, img);
               cachedBgImg1 = img;
             }
             ctx!.drawImage(bgCanvas1!, 0, 0);
           }
        }

        if (loadedImages.length > 0) {
          const timeIntoSlide = elapsed % timePerImage;
          const imgIndex = Math.floor(elapsed / timePerImage) % loadedImages.length;
          const nextImgIndex = (imgIndex + 1) % loadedImages.length;
          const img = loadedImages[imgIndex];
          const nextImg = loadedImages[nextImgIndex];

          // KEN BURNS 2.0 (Diagonal Drift + Zoom)
          const currentZoom = 1.0 + ((timeIntoSlide / timePerImage) * 0.15);
          const driftX = Math.sin(imgIndex * 1.5 + elapsed * 0.1) * 30;
          const driftY = Math.cos(imgIndex * 1.5 + elapsed * 0.1) * 30;

          const scale1 = Math.min(canvas!.width / img.width, canvas!.height / img.height) * currentZoom;
          const w1 = img.width * scale1;
          const h1 = img.height * scale1;
          const x1 = (canvas!.width - w1) / 2 + driftX;
          const y1 = (canvas!.height - h1) / 2 + driftY;
          ctx!.drawImage(img, x1, y1, w1, h1);

          let fadeAlpha = timeIntoSlide >= (timePerImage - fadeDuration)
            ? (timeIntoSlide - (timePerImage - fadeDuration)) / fadeDuration
            : 0;
          fadeAlpha = easeInOutSine(fadeAlpha); 

          if (fadeAlpha > 0 && loadedImages.length > 1) {
            if (!bgVideoElement) {
              if (cachedBgImg2 !== nextImg) {
                updateCachedBg(bgCtx2!, nextImg);
                cachedBgImg2 = nextImg;
              }
              ctx!.globalAlpha = fadeAlpha;
              ctx!.drawImage(bgCanvas2!, 0, 0);
            }
            
            ctx!.globalAlpha = fadeAlpha;
            const scale2 = Math.min(canvas!.width / nextImg.width, canvas!.height / nextImg.height);
            const w2 = nextImg.width * scale2;
            const h2 = nextImg.height * scale2;
            const x2 = (canvas!.width - w2) / 2;
            const y2 = (canvas!.height - h2) / 2;
            ctx!.drawImage(nextImg, x2, y2, w2, h2);
            ctx!.globalAlpha = 1;
          }
        }

        drawRichOverlay(ctx!, canvas!, elapsed, timePerImage, videoFormat, productFeatures, preloadedQrImage, showSocialOverlay, duration, channelName, VIDEO_THEMES[videoThemeIndex % VIDEO_THEMES.length], ctaVariant, overlayLayout);

        // --- DRAW QR CODE (Final 15 seconds) ---
        // Handled inside drawRichOverlay for consistency and synchronous drawing
      };

      const workerBlob = new Blob([
        `let interval;
         self.onmessage = function(e) {
           if (e.data === 'start') {
             interval = setInterval(() => self.postMessage('tick'), 1000 / 30);
           } else if (e.data === 'stop') {
             clearInterval(interval);
             self.close();
           }
         };`
      ], { type: 'application/javascript' });
      slideshowWorkerUrl = URL.createObjectURL(workerBlob);
      slideshowWorker = new Worker(slideshowWorkerUrl);
      slideshowWorker.onmessage = () => {
        try { if (!done) drawFrame(); } catch(err) { done = true; reject(err); }
      };
      slideshowWorker.postMessage('start');
    } catch (err) {
      reject(err);
    }
  });

  await slideshowPromise;

  // Cleanup slideshow assets immediately so they don't consume CPU/GPU during outro
  if (slideshowWorker) {
    slideshowWorker.postMessage('stop');
    slideshowWorker.terminate();
    slideshowWorker = null;
  }
  if (slideshowWorkerUrl) {
    URL.revokeObjectURL(slideshowWorkerUrl);
    slideshowWorkerUrl = null;
  }
  if (bgVideoElement) {
    try { bgVideoElement.pause(); } catch (e) {}
  }

  if (outroVideo) {
    onProgress(0, 'outro');
    await playVideo(outroVideo, outroAudioBuffer);
  }

  if (recorder && recorder.state !== 'inactive') recorder.stop();
  return await recordingPromise; // returns whatever final blob comes from recorder

  } finally {
    if (slideshowWorker) {
      slideshowWorker.postMessage('stop');
      slideshowWorker.terminate();
    }
    if (slideshowWorkerUrl) URL.revokeObjectURL(slideshowWorkerUrl);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    if (stream) stream.getTracks().forEach(track => track.stop());
    loadedImages.forEach(img => { try { img.src = ''; } catch(e) {} });
    (loadedImages as any[]).length = 0;
    try { 
      if (ctx && canvas) {
        ctx.clearRect(0, 0, canvas.width, canvas.height); 
        canvas.width = 0; canvas.height = 0;
      }
      if (bgCanvas1) { bgCanvas1.width = 0; bgCanvas1.height = 0; }
      if (bgCanvas2) { bgCanvas2.width = 0; bgCanvas2.height = 0; }
    } catch(e) {}
    if (bgAudioEl) {
      bgGainNode = null; // Break circular ref
      bgAudioEl.pause();
      bgAudioEl.removeAttribute('src');
      bgAudioEl.load();
    }
    if (bgMusicUrl) URL.revokeObjectURL(bgMusicUrl);
    if (bgVideoElement) {
      try {
        bgVideoElement.pause();
        bgVideoElement.removeAttribute('src');
        bgVideoElement.load();
        bgVideoElement.remove(); // Remove from DOM!
      } catch(e) {}
      bgVideoElement = null;
    }

    try {
      if (mainSourceNode) {
        try { mainSourceNode.stop(); } catch(e) {}
        mainSourceNode.disconnect();
        mainSourceNode.buffer = null;
        mainSourceNode = null;
      }
      if (bgGainNode) { bgGainNode.disconnect(); bgGainNode = null; }
      if (bgMediaSource) { bgMediaSource.disconnect(); bgMediaSource = null; }
      if (dest) dest.disconnect();
    } catch(err) {
      console.warn('Audio cleanup warning', err);
    }
    (audioBuffer as any) = null;
    releaseLock();
  }
};

export const downloadFile = (data: Blob | string, filename: string) => {
  const blob = typeof data === 'string' ? new Blob([data], { type: 'text/plain;charset=utf-8' }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 100);
};

export const renderVideoWebCodecs = async (
  allImages: any[], 
  audioUrl: string, 
  introVideo: File | null, 
  outroVideo: File | null,
  bgMusic: File | null,
  onProgress: (progress: number, phase: string) => void,
  videoFormat: 'landscape' | 'portrait' = 'landscape',
  directStream?: FileSystemWritableFileStream | null,
  productFeatures: string[] = [],
  showSocialOverlay: boolean = true,
  channelName: string = '',
  showQRCode: boolean = false,
  affiliateLink: string = '',
  bgVideoUrls?: string[],
  videoThemeIndex: number = 0,
  ctaVariant: CTAVariant = { main: 'GET THE LINK', sub: 'Check description below' },
  overlayLayout: OverlayLayout = 'classic'
): Promise<Blob | null> => {
  const releaseLock = await renderMutex.acquire();
  
  let encoderError: any = null;
  let videoEncoder: VideoEncoder | null = null;
  let audioEncoder: AudioEncoder | null = null;
  let audioCtx: AudioContext | null = null;
  let muxer: any = null;
  let introEl: HTMLVideoElement | null = null;
  let outroEl: HTMLVideoElement | null = null;
  let bgVideoElement: HTMLVideoElement | null = null;
  
  // Variables for cleanup in finally block
  let tickerWorker: Worker | null = null;
  let tickerUrl: string | null = null;
  let keepAliveOsc: OscillatorNode | null = null;

  try {
    if (typeof VideoEncoder === 'undefined') {
      throw new Error("WebCodecs (VideoEncoder) is not supported in this browser. Please use 'Live Recording' instead.");
    }

    const isPortrait = videoFormat === 'portrait';
    const width = isPortrait ? 1080 : 1920;
    const height = isPortrait ? 1920 : 1080;
    const fps = 30;
    const timePerFrame = 1 / fps;

    // 1. Setup Canvas
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    if (!ctx) throw new Error("Failed to get canvas context");
    
    // 2. Pre-fetch and decode Audio
    onProgress(0, 'pre-processing');
    audioCtx = getAudioContext();
    if (audioCtx.state === 'suspended') {
      try { await audioCtx.resume(); } catch(e) {}
    }
    
    // --- BACKGROUND TAB KEEP-ALIVE ---
    // Browsers aggressively throttle background tabs unless they are playing audio.
    // We create a silent oscillator to trick the browser into keeping the tab active.
    keepAliveOsc = audioCtx.createOscillator();
    const keepAliveGain = audioCtx.createGain();
    keepAliveGain.gain.value = 0.0001; // Extremely quiet but not zero to ensure it counts as "playing"
    keepAliveOsc.connect(keepAliveGain);
    keepAliveGain.connect(audioCtx.destination);
    keepAliveOsc.start();
    
    const [audioData, bgMusicBuffer, introAudioBuffer, outroAudioBuffer] = await Promise.all([
      fetch(audioUrl).then(r => r.arrayBuffer()).then(b => audioCtx!.decodeAudioData(b)).then(b => trimSilence(audioCtx!, b)),
      bgMusic ? bgMusic.arrayBuffer().then(b => audioCtx!.decodeAudioData(b)).catch(() => null) : Promise.resolve(null),
      introVideo ? introVideo.arrayBuffer().then(b => audioCtx!.decodeAudioData(b)).catch(() => null) : Promise.resolve(null),
      outroVideo ? outroVideo.arrayBuffer().then(b => audioCtx!.decodeAudioData(b)).catch(() => null) : Promise.resolve(null)
    ]);
    
    const rawDuration = audioData.duration;
    const duration = rawDuration; // Normal pace
    const totalFrames = Math.ceil(duration * fps);
    
    // 3. Setup Muxer & Encoder
    const { supported: aacSupported } = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      numberOfChannels: 2,
      sampleRate: 44100,
      bitrate: 128_000
    });
    const isMP4 = aacSupported; // Use MP4 if AAC is supported for Windows compatibility

    let muxerTarget: any;
    
    if (isMP4) {
      muxerTarget = directStream ? new MP4FileTarget(directStream as any) : new MP4Target();
      muxer = new MP4Muxer({
        target: muxerTarget,
        video: { codec: 'avc', width, height, frameRate: fps },
        audio: { codec: 'aac', sampleRate: 44100, numberOfChannels: 2 },
        fastStart: 'in-memory',
        firstTimestampBehavior: 'offset'
      });
    } else {
      muxerTarget = directStream ? new WebMFileTarget(directStream as any) : new WebMTarget();
      muxer = new WebMMuxer({
        target: muxerTarget,
        video: { codec: 'V_VP9', width, height, frameRate: fps },
        audio: { codec: 'A_OPUS', sampleRate: 44100, numberOfChannels: 2 },
        firstTimestampBehavior: 'offset'
      });
    }

    videoEncoder = new VideoEncoder({
      output: (chunk, metadata) => muxer.addVideoChunk(chunk, metadata),
      error: (e) => {
        console.error("VideoEncoder error:", e);
        encoderError = e;
      }
    });

    videoEncoder.configure({
      codec: isMP4 ? 'avc1.4D002A' : 'vp09.00.41.08',
      width,
      height,
      bitrate: 8_000_000, // 8 Mbps — YouTube-recommended for 1080p, sharper product frames
      latencyMode: 'quality'
    });

    audioEncoder = new AudioEncoder({
      output: (chunk, metadata) => muxer.addAudioChunk(chunk, metadata),
      error: (e) => console.error("AudioEncoder error:", e)
    });

    audioEncoder.configure({
      codec: isMP4 ? 'mp4a.40.2' : 'opus',
      numberOfChannels: 2,
      sampleRate: 44100,
      bitrate: 128_000
    });

    // 4. Load Images & Prepare Assets
    const qrDataUrl = showQRCode && affiliateLink ? await generateQRCode(affiliateLink) : '';
    let preloadedQrImage: HTMLImageElement | null = null;
    if (qrDataUrl) {
      preloadedQrImage = await new Promise<HTMLImageElement>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(img); // Handle error silently, just won't draw
        img.src = qrDataUrl;
      });
    }
    const loadedImages = await Promise.all(allImages.map(img => {
      return new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = img.src.startsWith('data:') ? img.src : `/api/proxy-image?url=${encodeURIComponent(img.src)}`;
      });
    }));

    // 5. Render Loop (Sync for-loop)
    const timePerImage = 4;
    const fadeDuration = 0.5;
    const totalSlideshowDuration = audioData.duration;
    
    // Video elements for intro/outro
    const createVideoEl = (file: File) => {
      const v = document.createElement('video');
      v.src = URL.createObjectURL(file);
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      v.style.position = 'fixed';
      v.style.opacity = '0.05';
      v.style.zIndex = '-9999';
      v.style.pointerEvents = 'none';
      document.body.appendChild(v);
      return v;
    };

    introEl = introVideo ? createVideoEl(introVideo) : null;
    outroEl = outroVideo ? createVideoEl(outroVideo) : null;
    let bgVideoSwaps = 0;
    if (bgVideoUrls && bgVideoUrls.length > 0) {
      bgVideoElement = document.createElement('video');
      bgVideoElement.crossOrigin = 'anonymous';
      bgVideoElement.src = bgVideoUrls[0];
      bgVideoElement.loop = true;
      bgVideoElement.muted = true;
      bgVideoElement.playsInline = true;
      bgVideoElement.style.position = 'fixed';
      bgVideoElement.style.opacity = '0.05';
      bgVideoElement.style.zIndex = '-9999';
      document.body.appendChild(bgVideoElement);
      await new Promise<void>(r => {
        bgVideoElement!.onloadedmetadata = () => r();
        bgVideoElement!.onerror = () => r();
      });
    }

    const waitForMetadata = (v: HTMLVideoElement | null) => {
      if (!v) return Promise.resolve();
      if (v.readyState >= 1) return Promise.resolve();
      return new Promise<void>(resolve => {
        v.onloadedmetadata = () => resolve();
        v.onerror = () => resolve();
        setTimeout(resolve, 5000); // 5 sec timeout to avoid infinite hang
      });
    };

    if (introEl) await waitForMetadata(introEl);
    if (outroEl) await waitForMetadata(outroEl);

    const introDuration = introVideo ? Math.max(introEl?.duration || 0, introAudioBuffer?.duration || 0) : 0;
    const outroDuration = outroVideo ? Math.max(outroEl?.duration || 0, outroAudioBuffer?.duration || 0) : 0;
    const totalVideoFrames = Math.ceil((introDuration + totalSlideshowDuration + outroDuration) * fps);

    const drawSlideshowFrame = async (elapsed: number) => {
      if (bgVideoElement) {
        const bgDuration = Math.max(0.1, bgVideoElement.duration || 10);
        const bgTime = elapsed % bgDuration;
        const safeBgTime = Math.min(bgTime, Math.max(0, bgDuration - 0.05));
        bgVideoElement.currentTime = safeBgTime;
        await new Promise<void>((resolve) => {
          let isResolved = false;
          const cleanup = () => { if (!isResolved) { isResolved = true; bgVideoElement!.onseeked = null; bgVideoElement!.onerror = null; resolve(); } };
          bgVideoElement!.onseeked = cleanup;
          bgVideoElement!.onerror = cleanup;
          setTimeout(cleanup, 2000);
        });
        const s = Math.min(width / (bgVideoElement.videoWidth || width), height / (bgVideoElement.videoHeight || height));
        ctx.drawImage(bgVideoElement, (width - (bgVideoElement.videoWidth || width)*s)/2, (height - (bgVideoElement.videoHeight || height)*s)/2, (bgVideoElement.videoWidth || width)*s, (bgVideoElement.videoHeight || height)*s);
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.fillRect(0, 0, width, height);
      } else {
        ctx.fillStyle = '#18181b';
        ctx.fillRect(0, 0, width, height);
      }

      const imgIndex = Math.floor(elapsed / timePerImage) % loadedImages.length;
      const nextImgIndex = (imgIndex + 1) % loadedImages.length;
      const img = loadedImages[imgIndex];
      const nextImg = loadedImages[nextImgIndex];

      const timeIntoSlide = elapsed % timePerImage;
      const currentZoom = 1.0 + ((timeIntoSlide / timePerImage) * 0.12);

      const s1 = Math.min(width/img.width, height/img.height) * currentZoom;
      ctx.drawImage(img, (width - img.width*s1)/2, (height - img.height*s1)/2, img.width*s1, img.height*s1);

      if (timeIntoSlide >= (timePerImage - fadeDuration)) {
        const alpha = (timeIntoSlide - (timePerImage - fadeDuration)) / fadeDuration;
        ctx.globalAlpha = alpha;
        const s2 = Math.min(width/nextImg.width, height/nextImg.height);
        ctx.drawImage(nextImg, (width - nextImg.width*s2)/2, (height - nextImg.height*s2)/2, nextImg.width*s2, nextImg.height*s2);
        ctx.globalAlpha = 1;
      }

      drawRichOverlay(ctx, canvas, elapsed, timePerImage, videoFormat, productFeatures, preloadedQrImage, showSocialOverlay, totalSlideshowDuration, channelName, VIDEO_THEMES[videoThemeIndex % VIDEO_THEMES.length], ctaVariant, overlayLayout);
    };

    const drawVideoFrame = async (v: HTMLVideoElement, time: number) => {
      // Safely clamp time slightly before the exact end to prevent End-of-Stream seek hangs
      const safeTime = Math.min(time, Math.max(0, v.duration - 0.05));
      v.currentTime = safeTime;
      
      // Wait for seek to complete, with a 2-second timeout fallback
      await new Promise<void>((resolve) => {
        let isResolved = false;
        const cleanup = () => {
          if (!isResolved) {
             isResolved = true;
             v.onseeked = null;
             v.onerror = null;
             resolve();
          }
        };
        v.onseeked = cleanup;
        v.onerror = cleanup;
        setTimeout(cleanup, 2000); // Failsafe
      });

      const s = Math.min(width / (v.videoWidth || width), height / (v.videoHeight || height));
      ctx.fillStyle = '#18181b';
      ctx.fillRect(0, 0, width, height);
      if (v.videoWidth && v.videoHeight) {
        ctx.drawImage(v, (width - v.videoWidth*s)/2, (height - v.videoHeight*s)/2, v.videoWidth*s, v.videoHeight*s);
      }
      drawFilmGrain(ctx, canvas, time);
    };

    onProgress(0, 'rendering');

    // Create a high-precision ticker in a background worker to bypass tab throttling.
    const workerBlob = new Blob([
      `let interval;
       self.onmessage = function(e) {
         if (e.data === 'tick') {
           self.postMessage('tock');
         }
       };`
    ], { type: 'application/javascript' });
    tickerUrl = URL.createObjectURL(workerBlob);
    tickerWorker = new Worker(tickerUrl);
    
    const nextFrame = () => new Promise(resolve => {
      tickerWorker.onmessage = () => resolve(true);
      tickerWorker.postMessage('tick');
    });

    // --- AUDIO PRE-MIXING ---
    // We mix all audio into a single master Float32Array upfront so we can interleave it during the video loop.
    const masterLength = Math.ceil((introDuration + totalSlideshowDuration + outroDuration) * 44100);
    const masterL = new Float32Array(masterLength);
    const masterR = new Float32Array(masterLength);
    
    const mixIntoBuffer = (source: AudioBuffer | null, offsetSeconds: number) => {
      if (!source) return;
      const offsetSamples = Math.floor(offsetSeconds * 44100);
      const stretchFactor = 1.0; 
      for (let channel = 0; channel < source.numberOfChannels; channel++) {
        const targetHalf = channel === 0 ? masterL : masterR;
        const sourceData = source.getChannelData(channel);
        for (let i = 0; i < masterLength - offsetSamples; i++) {
          const sourceIdx = i / stretchFactor;
          if (sourceIdx >= sourceData.length) break;
          const i1 = Math.floor(sourceIdx);
          const i2 = Math.min(sourceData.length - 1, i1 + 1);
          const f = sourceIdx - i1;
          targetHalf[i + offsetSamples] += sourceData[i1] * (1 - f) + sourceData[i2] * f;
        }
      }
    };

    mixIntoBuffer(introAudioBuffer, 0);
    mixIntoBuffer(audioData, introDuration);
    mixIntoBuffer(outroAudioBuffer, introDuration + totalSlideshowDuration);

    if (bgMusicBuffer) {
      const bgVol = 0.25;
      for (let i = 0; i < masterLength; i++) {
        const bgIdx = i % bgMusicBuffer.length;
        masterL[i] += bgMusicBuffer.getChannelData(0)[bgIdx] * bgVol;
        masterR[i] += bgMusicBuffer.getChannelData(1 % bgMusicBuffer.numberOfChannels)[bgIdx] * bgVol;
      }
    }

    let lastAudioTimestampUs = 0;
    const audioChunkSize = 4096;

    for (let i = 0; i < totalVideoFrames; i++) {
      if (encoderError) throw encoderError;
      
      const timestamp = i * timePerFrame;
      const timestampUs = Math.round(timestamp * 1_000_000);
      
      if (timestamp < introDuration) {
        if (introEl) {
          await drawVideoFrame(introEl, timestamp);
        } else {
          drawAutoIntro(ctx, canvas, timestamp, channelName, videoFormat);
        }
      } else if (timestamp < (introDuration + totalSlideshowDuration)) {
        await drawSlideshowFrame(timestamp - introDuration);
      } else if (outroEl) {
        await drawVideoFrame(outroEl, timestamp - introDuration - totalSlideshowDuration);
      }
      
      const frame = new VideoFrame(canvas, { timestamp: timestampUs });
      const keyFrame = i % 60 === 0; 
      videoEncoder.encode(frame, { keyFrame });
      frame.close();

      // --- INTERLEAVE AUDIO ---
      // Every few frames, submit audio up to the current video timestamp
      if (i % 5 === 0 || i === totalVideoFrames - 1) {
        const currentTargetAudioSamples = Math.floor(timestamp * 44100);
        const lastSentSamples = Math.floor((lastAudioTimestampUs / 1000000) * 44100);
        const samplesToSubmit = currentTargetAudioSamples - lastSentSamples;
        
        if (samplesToSubmit > 0) {
          const length = samplesToSubmit;
          const interleavedData = new Float32Array(length * 2);
          for (let j = 0; j < length; j++) {
            interleavedData[j * 2] = masterL[lastSentSamples + j];
            interleavedData[j * 2 + 1] = masterR[lastSentSamples + j];
          }
          
          const audioChunk = new AudioData({
            format: 'f32',
            sampleRate: 44100,
            numberOfFrames: length,
            numberOfChannels: 2,
            timestamp: lastAudioTimestampUs,
            data: interleavedData
          });
          audioEncoder.encode(audioChunk);
          audioChunk.close();
          lastAudioTimestampUs = Math.round(currentTargetAudioSamples / 44100 * 1_000_000);
        }
      }

      // Backpressure: Increased from 5 to 45 for better CPU saturation
      while (videoEncoder.encodeQueueSize > 45 || audioEncoder.encodeQueueSize > 45) {
        if (encoderError) throw encoderError;
        await new Promise(r => setTimeout(r, 2));
      }

      // Yield frequency decreased from 1 to 10 for lower overhead
      if (i % 10 === 0) {
        onProgress(Math.round((i / totalVideoFrames) * 100), 'rendering');
        await nextFrame();
      }
    }
    
    tickerWorker.terminate();
    URL.revokeObjectURL(tickerUrl);
    
    try { keepAliveOsc.stop(); } catch(e) {}

    // --- REMOVED SEQUENTIAL AUDIO ENCODING BLOCK ---
    // Audio is now interleaved above in the main loop for maximum efficiency.

    if (encoderError) throw encoderError;

    onProgress(100, 'finalizing');

    // Flush with timeout to prevent indefinite hangs
    const flushWithTimeout = (promise: Promise<void>, label: string, ms = 30000) => {
      return Promise.race([
        promise,
        new Promise<void>((_, reject) => setTimeout(() => reject(new Error(`${label} flush timed out after ${ms/1000}s`)), ms))
      ]);
    };

    await flushWithTimeout(videoEncoder.flush(), 'VideoEncoder');
    await flushWithTimeout(audioEncoder.flush(), 'AudioEncoder');
    muxer.finalize();

    if (directStream) {
      return null;
    }

    return new Blob([muxerTarget.buffer], { type: isMP4 ? 'video/mp4' : 'video/webm' });

  } catch (err: any) {
    console.error("WebCodecs Export Error:", err);
    throw err;
  } finally {
    if (typeof tickerWorker !== 'undefined' && tickerWorker) {
      tickerWorker.terminate();
    }
    if (typeof tickerUrl !== 'undefined' && tickerUrl) {
      URL.revokeObjectURL(tickerUrl);
    }
    if (typeof keepAliveOsc !== 'undefined' && keepAliveOsc) {
      try { keepAliveOsc.stop(); } catch(e) {}
    }
    if (introEl) {
      try { introEl.remove(); URL.revokeObjectURL(introEl.src); introEl.removeAttribute('src'); introEl.load(); } catch(e) {}
    }
    if (outroEl) {
      try { outroEl.remove(); URL.revokeObjectURL(outroEl.src); outroEl.removeAttribute('src'); outroEl.load(); } catch(e) {}
    }
    if (bgVideoElement) {
      try { bgVideoElement.remove(); URL.revokeObjectURL(bgVideoElement.src); bgVideoElement.removeAttribute('src'); bgVideoElement.load(); } catch(e) {}
    }
    if (videoEncoder && videoEncoder.state !== 'closed') {
      try { videoEncoder.close(); } catch(e) {}
    }
    if (audioEncoder && audioEncoder.state !== 'closed') {
      try { audioEncoder.close(); } catch(e) {}
    }
    // We no longer close the audioCtx to allow for reuse across multiple parallel renders.
    // The shared instance is managed globally.
    if (audioCtx && audioCtx.state === 'running') {
      // Small pause to let hardware rest without closing the entire bridge
      try { await audioCtx.suspend(); } catch(e) {}
    }
    releaseLock();
  }
};
