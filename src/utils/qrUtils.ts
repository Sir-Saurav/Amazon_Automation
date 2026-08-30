import QRCode from 'qrcode';
import { getOptimizedAffiliateLink } from './deepLinkUtils';

/**
 * Generates a QR code data URL from a string.
 * Automatically wraps Amazon affiliate links with smart mobile deep-linking
 * unless direct link is explicitly requested.
 */
export const generateQRCode = async (text: string, enableSmartDeepLink: boolean = true): Promise<string> => {
  try {
    const targetUrl = enableSmartDeepLink ? getOptimizedAffiliateLink(text, true) : text;
    return await QRCode.toDataURL(targetUrl, {
      margin: 2,
      scale: 10,
      color: {
        dark: '#000000',
        light: '#ffffff'
      }
    });
  } catch (err) {
    console.error('Failed to generate QR code', err);
    return '';
  }
};

/**
 * Helper to draw a QR code onto a canvas context.
 */
export const drawQRCodeOnCanvas = async (
  ctx: CanvasRenderingContext2D,
  dataUrl: string,
  x: number,
  y: number,
  size: number
) => {
  if (!dataUrl) return;
  
  return new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = () => {
      // Draw a subtle border/background for the QR
      ctx.save();
      ctx.fillStyle = 'white';
      ctx.shadowBlur = 20;
      ctx.shadowColor = 'rgba(0,0,0,0.2)';
      ctx.beginPath();
      ctx.roundRect(x - 5, y - 5, size + 10, size + 10, 12);
      ctx.fill();
      
      ctx.drawImage(img, x, y, size, size);
      ctx.restore();
      resolve();
    };
    img.onerror = () => resolve();
    img.src = dataUrl;
  });
};
