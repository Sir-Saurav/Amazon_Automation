/**
 * CI pipeline: scrape → script/TTS/metadata → headless Canvas/WebCodecs render (Playwright).
 * Run: npm run ci:run
 * Env: CI_PRODUCTS_JSON, CI_API_BASE, PORT, plus all API keys from .env
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { spawn, type ChildProcess } from 'child_process';
import { chromium } from 'playwright';
import { cleanAmazonImageUrl } from '../src/utils/imageUtils';
import { generateContentDNA } from '../src/utils/contentDNA';
import {
  generateScriptByAngle,
  generateMetadata,
  extractFeatures,
  generateChapters,
  generateMultipleStockVideoKeywords,
  type AIProvider,
} from '../src/utils/aiUtils';

const API_BASE = process.env.CI_API_BASE || `http://127.0.0.1:${process.env.PORT || 4000}`;
process.env.CI_API_BASE = API_BASE;

const WORKSPACE = path.join(process.cwd(), 'ci-workspace');
const MAX_PRODUCTS = Number(process.env.CI_MAX_PRODUCTS || 6);
const RENDER_TIMEOUT_MS = Number(process.env.CI_RENDER_TIMEOUT_MS || 45 * 60 * 1000);
const ITEM_PREP_TIMEOUT_MS = Number(process.env.CI_ITEM_PREP_TIMEOUT_MS || 12 * 60 * 1000);

const AI_PROVIDER = (process.env.CI_AI_PROVIDER || 'groq') as AIProvider;
const SCRAPER_PROVIDER = process.env.CI_SCRAPER_PROVIDER || 'scrapingbee';
const CONTENT_TYPE = (process.env.CI_CONTENT_TYPE || 'long') as 'standard' | 'short' | 'long';
const VIDEO_FORMAT = (process.env.CI_VIDEO_FORMAT || 'landscape') as 'landscape' | 'portrait';
const CHANNEL_NAME = process.env.CI_CHANNEL_NAME || '';
const SHOW_STOCK = process.env.CI_SHOW_STOCK_FOOTAGE !== 'false';
const SHOW_QR = process.env.CI_SHOW_QR_CODE !== 'false';
const SHOW_SOCIAL = process.env.CI_SHOW_SOCIAL_OVERLAY !== 'false';

interface ProductInput {
  amazonUrl: string;
  affiliateLink: string;
}

function parseProducts(): ProductInput[] {
  const raw = process.env.CI_PRODUCTS_JSON;
  if (!raw) {
    throw new Error('CI_PRODUCTS_JSON is required, e.g. [{"amazonUrl":"...","affiliateLink":"..."}]');
  }
  const list = JSON.parse(raw) as ProductInput[];
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error('CI_PRODUCTS_JSON must be a non-empty array');
  }
  return list.slice(0, MAX_PRODUCTS);
}

async function waitForServer(timeoutMs = 120_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${API_BASE}/api/ping`);
      if (r.ok) return;
    } catch {
      /* retry */
    }
    await sleep(1500);
  }
  throw new Error(`Server not ready at ${API_BASE} after ${timeoutMs}ms`);
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function startServer(): ChildProcess {
  const env = {
    ...process.env,
    CI: 'true',
    OPEN_BROWSER: 'false',
    NODE_ENV: 'production',
    DOCKER: 'true',
    PYTHON: process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
    PORT: String(process.env.PORT || 4000),
  };
  return spawn('npx', ['tsx', 'server.ts'], {
    cwd: process.cwd(),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
    detached: true,
  });
}

async function apiScrape(url: string) {
  const res = await fetch(`${API_BASE}/api/scrape`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, provider: SCRAPER_PROVIDER }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Scrape failed ${res.status}`);
  return data as {
    productTitle: string;
    mainImages: { src: string; alt: string }[];
    relatedImages: { src: string; alt: string }[];
    productVideos?: string[];
  };
}

async function apiTts(text: string, voice: string): Promise<Buffer> {
  const res = await fetch(`${API_BASE}/api/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as any).error || `TTS failed ${res.status}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function apiStockVideo(keyword: string): Promise<string | undefined> {
  const res = await fetch(`${API_BASE}/api/stock-video`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keyword }),
  });
  const data = await res.json();
  return data.videoUrl as string | undefined;
}

async function downloadFile(url: string, dest: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed: ${res.status} ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1000) throw new Error(`File too small (${buf.length} bytes): ${url}`);
  fs.writeFileSync(dest, buf);
}

async function validateVideo(vPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    // Check if file is a valid video and has a moov atom (for mp4)
    const proc = spawn('ffprobe', ['-v', 'error', '-show_format', '-show_streams', vPath], { shell: false });
    proc.on('close', (code) => resolve(code === 0));
    proc.on('error', () => resolve(false));
  });
}

async function prepareJob(product: ProductInput, index: number): Promise<string> {
  const jobId = `job-${Date.now()}-${index}`;
  const jobDir = path.join(WORKSPACE, jobId);
  fs.mkdirSync(jobDir, { recursive: true });
  fs.mkdirSync(path.join(jobDir, 'output'), { recursive: true });
  const clipsDir = path.join(jobDir, 'clips');
  fs.mkdirSync(clipsDir, { recursive: true });

  console.log(`\n[${index + 1}] Scraping ${product.amazonUrl}`);
  let scrape = await apiScrape(product.amazonUrl);

  // Download product videos if found
  const productVideoPaths: string[] = [];
  if (scrape.productVideos?.length) {
    console.log(`[${index + 1}] Found ${scrape.productVideos.length} product video(s). Downloading...`);
    for (let i = 0; i < scrape.productVideos.length; i++) {
      const vUrl = scrape.productVideos[i];
      const vPath = path.join(clipsDir, `product_video_${i}.mp4`);
      try {
        await downloadFile(vUrl, vPath);
        const isValid = await validateVideo(vPath);
        if (isValid) {
          productVideoPaths.push(vPath);
        } else {
          console.warn(`[${index + 1}] Video ${vUrl} is invalid or corrupted (moov atom missing). Skipping.`);
          fs.unlinkSync(vPath); // remove bad file
        }
      } catch (e) {
        console.warn(`[${index + 1}] Failed to download video ${vUrl}:`, e);
      }
    }
    console.log(`[${index + 1}] Downloaded and validated ${productVideoPaths.length} product video clip(s)`);
  }

  const getValidImages = (s: typeof scrape) => {
    return [...(s.mainImages || []), ...(s.relatedImages || [])]
      .map((img) => ({ ...img, src: cleanAmazonImageUrl(img.src) }))
      .filter((img) => img.src && !img.src.includes('transparent-pixel') && !img.src.includes('gif'));
  };

  let validImages = getValidImages(scrape);

  if (validImages.length < 3) {
    console.warn(`[${index + 1}] Only ${validImages.length} images found — retrying with delay…`);
    await sleep(8000);
    scrape = await apiScrape(product.amazonUrl);
    validImages = getValidImages(scrape);
  }

  // Final fallback: if still no images, try to get several from Pexels using the title
  if (validImages.length === 0) {
    console.warn(`[${index + 1}] Amazon scraping failed to find images. Attempting Pexels fallback…`);
    try {
      const keywords = await generateMultipleStockVideoKeywords(AI_PROVIDER, scrape.productTitle || 'Product', 2);
      for (const kw of keywords) {
        const pexelsRes = await fetch(`${API_BASE}/api/stock-video`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ keyword: kw, type: 'image' }),
        });
        const pexelsData = await pexelsRes.json();
        if (pexelsData.imageUrl) {
          validImages.push({ src: pexelsData.imageUrl, alt: scrape.productTitle || 'Product image' });
        }
      }
    } catch (e) {
      console.error(`[${index + 1}] Pexels fallback failed:`, e);
    }
  }

  // Last resort placeholder if even Pexels failed
  if (validImages.length === 0) {
    console.warn(`[${index + 1}] All image sources failed. Using emergency placeholder.`);
    validImages.push({ 
      src: 'https://images.pexels.com/photos/3183150/pexels-photo-3183150.jpeg', 
      alt: scrape.productTitle || 'Product' 
    });
  }

  const productTitle = scrape.productTitle || 'Product';
  const dna = generateContentDNA(productTitle);
  console.log(`[${index + 1}] DNA: ${dna.videoTheme.name} / ${dna.voice.name}`);

  let script = '';
  let audioBuffer: Buffer | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    script = await generateScriptByAngle(AI_PROVIDER, productTitle, CONTENT_TYPE, dna.scriptAngle, attempt);
    audioBuffer = await apiTts(script, dna.voice.voice);
    if (CONTENT_TYPE !== 'long' || audioBuffer.length / 24_000 >= 360) break;
    console.warn(`[${index + 1}] Script too short (attempt ${attempt}), retrying…`);
  }
  if (!audioBuffer) throw new Error('TTS produced no audio');

  const [meta, features] = await Promise.all([
    generateMetadata(AI_PROVIDER, productTitle, product.affiliateLink, CHANNEL_NAME, undefined, dna.titleFormula),
    extractFeatures(AI_PROVIDER, productTitle),
  ]);

  const audioPath = path.join(jobDir, 'audio.mp3');
  fs.writeFileSync(audioPath, audioBuffer);

  const audioDuration = await probeMp3Duration(audioPath);
  const chapters = generateChapters({
    introDuration: 0,
    outroDuration: 0,
    audioDuration,
    contentType: CONTENT_TYPE,
  });

  let fullText = meta.fullText;
  if (product.affiliateLink) {
    fullText = fullText.replace(
      /^(DESCRIPTION:\n(?:Click here[^\n]*\n)*\n*)/m,
      `$1${chapters}\n\n`,
    );
  } else {
    fullText = `${chapters}\n\n${fullText}`;
  }

  let bgVideoUrls: string[] | undefined;
  if (SHOW_STOCK) {
    try {
      const keywords = await generateMultipleStockVideoKeywords(AI_PROVIDER, productTitle, 3);
      const urls = await Promise.all(keywords.map((k) => apiStockVideo(k)));
      bgVideoUrls = urls.filter(Boolean) as string[];
    } catch (e) {
      console.warn(`[${index + 1}] Stock footage skipped:`, e);
    }
  }

  const unique = Array.from(new Map(validImages.map((i) => [i.src, i])).values());

  // Absolute last resort: if somehow unique is still empty, add a placeholder
  if (unique.length === 0) {
    console.warn(`[${index + 1}] Final check: No unique images. Adding emergency placeholder.`);
    unique.push({ 
      src: 'https://images.pexels.com/photos/3183150/pexels-photo-3183150.jpeg', 
      alt: productTitle 
    });
  }

  const manifest = {
    jobId,
    productTitle,
    images: unique.slice(0, 30),
    audioUrl: `${API_BASE}/api/ci/jobs/${jobId}/audio.mp3`,
    metadataText: fullText,
    productFeatures: features,
    bgVideoUrls: bgVideoUrls?.length ? bgVideoUrls : undefined,
    productVideoPaths: productVideoPaths.length ? productVideoPaths : undefined,
    settings: {
      videoFormat: VIDEO_FORMAT,
      showSocialOverlay: SHOW_SOCIAL,
      showQRCode: SHOW_QR,
      channelName: CHANNEL_NAME,
      affiliateLink: product.affiliateLink,
      videoThemeIndex: dna.themeIndex,
      ctaVariant: dna.ctaVariant,
      overlayLayout: dna.overlayLayout,
    },
  };

  fs.writeFileSync(path.join(jobDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(jobDir, 'status.json'), JSON.stringify({ status: 'prepared' }));
  console.log(`[${index + 1}] Job prepared: ${jobId} (${unique.length} images)`);
  return jobId;
}

async function probeMp3Duration(filePath: string): Promise<number> {
  return new Promise((resolve) => {
    const proc = spawn(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
      { shell: false },
    );
    let out = '';
    proc.stdout?.on('data', (d) => (out += d.toString()));
    proc.on('close', () => {
      const n = parseFloat(out.trim());
      resolve(Number.isFinite(n) && n > 0 ? n : fs.statSync(filePath).size / 24_000);
    });
    proc.on('error', () => resolve(fs.statSync(filePath).size / 24_000));
  });
}

async function renderJob(jobId: string, productIndex: number): Promise<void> {
  const jobDir = path.join(WORKSPACE, jobId);
  const outDir = path.join(jobDir, 'output');
  const framesDir = path.join(jobDir, 'frames');
  fs.mkdirSync(framesDir, { recursive: true });
  
  const manifestPath = path.join(jobDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  const safeName = manifest.productTitle.replace(/[^a-z0-9]/gi, '_').slice(0, 50);
  const outputBaseName = `Product${productIndex + 1}_${safeName}`;
  
  const audioPath = path.join(jobDir, 'audio.mp3');
  const audioDuration = await probeMp3Duration(audioPath);
  
  const url = `${API_BASE}/ci.html?jobId=${jobId}`;

  const browser = await chromium.launch({
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
    ],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2, // Force 2x resolution for screenshots
    });
    const page = await context.newPage();

    console.log(`  Playwright → ${url}`);
    await page.goto(url, { waitUntil: 'networkidle', timeout: 120_000 });

    // Wait for __CI_READY__ with timeout
    try {
      await page.waitForFunction(() => (window as any).__CI_READY__ === true, { timeout: 60_000 });
    } catch (e) {
      const status = await page.evaluate(() => document.getElementById('status')?.textContent);
      throw new Error(`Frontend failed to ready: ${status}`);
    }

    const TOTAL_SLIDES = 26;
    const imagesCount = manifest.images.length;
    const durationPerImage = 2.0; // 2 seconds per image as requested
    
    console.log(`  Capturing ${imagesCount} product images at 2x resolution...`);
    for (let i = 0; i < imagesCount; i++) {
      process.stdout.write(`  Rendering image ${i + 1} of ${imagesCount}\r`);
      const success = await page.evaluate(({sIdx, iIdx}) => (window as any).renderSlide(sIdx, iIdx), {sIdx: 0, iIdx: i});
      if (!success) throw new Error(`Failed to render image ${i}`);
      await sleep(300);
      const imagePath = path.join(framesDir, `image_${String(i).padStart(3, '0')}.png`);
      // 2x scale for crisp images as requested
      await page.locator('canvas').screenshot({ 
        path: imagePath, 
        omitBackground: true,
        scale: 'device' // This uses the devicePixelRatio which is 2 for high-dpi (Playwright defaults to 1.0 but we can set it)
      });
    }
    console.log(`\n  Image capture complete.`);

    const videoOut = path.join(outDir, `${outputBaseName}.mp4`);
    const txtOut = path.join(outDir, `${outputBaseName}.txt`);
    fs.writeFileSync(txtOut, manifest.metadataText);

    // Prepare FFmpeg assembly
    console.log(`  FFmpeg → ${videoOut}`);

    // Create slideshow concat file
    const slideshowConcatPath = path.join(jobDir, 'slideshow_concat.txt');
    let slideshowContent = '';
    const totalImagesNeeded = Math.ceil(audioDuration / durationPerImage) + 1;
    for (let i = 0; i < totalImagesNeeded; i++) {
      const imgIdx = i % imagesCount;
      const imagePath = path.join(framesDir, `image_${String(imgIdx).padStart(3, '0')}.png`).replace(/\\/g, '/');
      slideshowContent += `file '${imagePath}'\nduration ${durationPerImage}\n`;
    }
    // Final entry for concat
    const lastImgPath = path.join(framesDir, `image_${(totalImagesNeeded-1) % imagesCount}.png`).replace(/\\/g, '/');
    slideshowContent += `file '${lastImgPath}'\n`;
    fs.writeFileSync(slideshowConcatPath, slideshowContent);

    // Prepare Background Video (if any)
    let bgArgs: string[] = [];
    let filterComplex = '';
    const hasProductVideos = manifest.productVideoPaths && manifest.productVideoPaths.length > 0;

    if (hasProductVideos) {
      console.log(`  Using ${manifest.productVideoPaths.length} product video(s) as background.`);
      // Concat product videos first if multiple
      const bgConcatPath = path.join(jobDir, 'bg_concat.txt');
      let bgContent = '';
      let validBgCount = 0;
      for (const vPath of manifest.productVideoPaths) {
        if (fs.existsSync(vPath) && fs.statSync(vPath).size > 1000) {
          bgContent += `file '${vPath.replace(/\\/g, '/')}'\n`;
          validBgCount++;
        }
      }
      
      if (validBgCount > 0) {
        fs.writeFileSync(bgConcatPath, bgContent);
        // FFmpeg command to loop the concatenated product videos to match audio duration
        // and overlay the slideshow frames
        bgArgs = ['-f', 'concat', '-safe', '0', '-stream_loop', '-1', '-i', bgConcatPath];
        // Apply Ken Burns zoom to foreground images
        filterComplex = '[0:v]scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1[bg];[1:v]zoompan=z=\'min(zoom+0.001,1.3)\':d=50:x=\'iw/2-(iw/zoom/2)\':y=\'ih/2-(ih/zoom/2)\':s=1920x1080[fg];[bg][fg]overlay=0:0[v]';
      } else {
        console.warn('  All product videos were invalid. Falling back to black background.');
        bgArgs = ['-f', 'lavfi', '-i', `color=c=black:s=1920x1080:d=${audioDuration}`];
        filterComplex = '[1:v]zoompan=z=\'min(zoom+0.001,1.3)\':d=50:x=\'iw/2-(iw/zoom/2)\':y=\'ih/2-(ih/zoom/2)\':s=1920x1080[v]';
      }
    } else {
      console.log(`  No product videos found. Using black background fallback.`);
      bgArgs = ['-f', 'lavfi', '-i', `color=c=black:s=1920x1080:d=${audioDuration}`];
      filterComplex = '[1:v]zoompan=z=\'min(zoom+0.001,1.3)\':d=50:x=\'iw/2-(iw/zoom/2)\':y=\'ih/2-(ih/zoom/2)\':s=1920x1080[v]';
    }

    await new Promise<void>((resolve, reject) => {
      // MAJOR IMPROVEMENT 2: High Quality FFmpeg Settings
      const ffmpegArgs = [
        '-y',
        ...bgArgs,
        '-f', 'concat', '-safe', '0', '-i', slideshowConcatPath,
        '-i', audioPath,
        '-filter_complex', filterComplex,
        '-map', '[v]',
        '-map', '2:a',
        '-c:v', 'libx264',
        '-preset', 'slow',
        '-crf', '18',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', '192k',
        '-ar', '44100',
        '-shortest',
        '-movflags', '+faststart',
        videoOut
      ];

      console.log(`  Executing high-quality FFmpeg encode (CRF 18, slow preset)...`);
      const ffmpeg = spawn('ffmpeg', ffmpegArgs, { shell: false });

      let errOutput = '';
      ffmpeg.stderr.on('data', (d) => errOutput += d.toString());

      ffmpeg.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg exited with code ${code}: ${errOutput}`));
      });
    });

    console.log(`  ✓ Video saved: ${path.basename(videoOut)}`);
    fs.writeFileSync(path.join(jobDir, 'status.json'), JSON.stringify({ status: 'completed', files: [`${safeName}.mp4`, `${safeName}.txt`] }));
  } catch (err: any) {
    console.error(`  Render failed: ${err.message}`);
    throw err;
  } finally {
    await browser.close();
  }
}

async function main() {
  const products = parseProducts();
  fs.mkdirSync(WORKSPACE, { recursive: true });

  console.log(`CI pipeline: ${products.length} product(s), API ${API_BASE}`);
  console.log('Building frontend…');
  await runCommand('npm', ['run', 'build']);

  console.log('Starting server…');
  const server = startServer();
  
  // Ensure stdout/stderr don't cause hanging
  server.stdout?.on('data', (d) => process.stdout.write(d.toString()));
  server.stderr?.on('data', (d) => process.stderr.write(d.toString()));
  server.on('error', (err) => console.error('Server process error:', err));

  const killServer = () => {
    console.log('Shutting down server...');
    try {
      // Kill the entire process group on Linux (kill 0 = kill own group)
      if (process.platform !== 'win32') {
        try {
          process.kill(-server.pid!, 'SIGKILL');
        } catch {
          server.kill('SIGKILL');
        }
      } else {
        server.kill('SIGKILL');
      }
    } catch {
      /* ignore */
    }
    setTimeout(() => {
      try {
        if (server.pid && !server.killed) {
          process.kill(server.pid, 'SIGKILL');
        }
      } catch {
        /* process already dead */
      }
    }, 3000);
  };
  process.on('exit', killServer);
  process.on('SIGINT', () => {
    killServer();
    process.exit(130);
  });

  try {
    await waitForServer();

    for (let i = 0; i < products.length; i++) {
      console.log(`\n════════════════════════════════════════`);
      console.log(`  Starting Product ${i + 1} of ${products.length}...`);
      console.log(`════════════════════════════════════════`);

      try {
        const jobId = await Promise.race([
          prepareJob(products[i], i),
          sleep(ITEM_PREP_TIMEOUT_MS).then(() => {
            throw new Error(`Prep timed out after ${ITEM_PREP_TIMEOUT_MS}ms`);
          }),
        ]);

        console.log(`\nRendering ${jobId}…`);
        await renderJob(jobId, i);
        console.log(`✓ Product ${i + 1} complete: ${jobId}`);
      } catch (err: any) {
        console.error(`❌ Failed to process Product ${i + 1}: ${err.message}`);
        // Continue to next product instead of failing entire pipeline
      }
    }

    console.log('\nAll jobs finished. Outputs in ci-workspace/*/output/');
  } finally {
    killServer();
    // Ensure process exits in CI environment
    setTimeout(() => {
      console.log('CI pipeline complete. Exiting.');
      process.exit(0);
    }, 2000);
  }
}

function runCommand(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: 'inherit', shell: true });
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`))));
  });
}

main().catch((err) => {
  console.error('CI pipeline failed:', err);
  process.exit(1);
});
