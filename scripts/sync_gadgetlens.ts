import fs from 'fs';
import path from 'path';
import axios from 'axios';
import dotenv from 'dotenv';

dotenv.config();
if (fs.existsSync(path.resolve(process.cwd(), '.env.local'))) {
  dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), override: true });
}

function extractAsinFromUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const match = url.match(/(?:dp|gp\/product|d)\/([A-Z0-9]{10})/i);
  return match ? match[1].toUpperCase() : undefined;
}

async function main() {
  console.log('====================================================');
  console.log('  GadgetLens Video Backfill & Sync Utility');
  console.log('====================================================\n');

  const webhookUrl = (process.env.GADGETLENS_WEBHOOK_URL || process.env.TECHLENS_WEBHOOK_URL || 'https://gadgetlens.store/api/webhook/video').trim();
  const rawSecret = process.env.GADGETLENS_WEBHOOK_SECRET || process.env.TECHLENS_WEBHOOK_SECRET || '';
  const webhookSecret = rawSecret.replace(/^["']|["']$/g, '').trim();

  if (!webhookSecret || webhookSecret.includes('change-this-to-a-long-random-secret')) {
    console.error('❌ Error: GADGETLENS_WEBHOOK_SECRET is not configured or empty in .env');
    console.error('Please open .env and set:');
    console.error('  GADGETLENS_WEBHOOK_SECRET=your_actual_token_here');
    console.error('Make sure to SAVE the file (Ctrl + S) before running this command.\n');
    process.exit(1);
  }

  console.log(`📡 Target Webhook: ${webhookUrl}`);
  console.log(`🔑 Secret: ${webhookSecret.substring(0, 4)}••••`);

  const historyPath = path.join(process.cwd(), 'uploaded_history.json');
  const channelsPath = path.join(process.cwd(), 'youtube_channels.json');

  if (!fs.existsSync(historyPath)) {
    console.error('❌ uploaded_history.json not found in working directory.');
    process.exit(1);
  }

  const historyRaw = fs.readFileSync(historyPath, 'utf-8');
  const history: any[] = JSON.parse(historyRaw);

  let channels: any[] = [];
  if (fs.existsSync(channelsPath)) {
    try {
      channels = JSON.parse(fs.readFileSync(channelsPath, 'utf-8'));
    } catch {}
  }

  const validVideos = history.filter((h) => Boolean(h.videoId));
  console.log(`\nFound ${validVideos.length} uploaded videos in history.`);
  console.log('Starting sync to GadgetLens...\n');

  let successCount = 0;
  let errorCount = 0;

  for (let i = 0; i < validVideos.length; i++) {
    const item = validVideos[i];
    const channel = channels.find((c) => c.id === item.channelId || c.channelId === item.channelId) || { name: 'Gadget Verse' };
    const asin = extractAsinFromUrl(item.amazonUrl);
    const progressStr = `[${i + 1}/${validVideos.length}]`;

    const payload = {
      youtubeId: item.videoId,
      title: item.title,
      description: item.description || '',
      thumbnail: `https://img.youtube.com/vi/${item.videoId}/maxresdefault.jpg`,
      tags: item.tags || [],
      duration: item.duration || '10:00',
      channelName: channel.name,
      productAsin: asin,
      publishedAt: item.uploadedAt || new Date().toISOString(),
      webhookSecret,
      secret: webhookSecret,
    };

    try {
      const response = await axios.post(webhookUrl, payload, {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${webhookSecret}`,
          'x-webhook-secret': webhookSecret,
          'x-api-key': webhookSecret,
        },
        timeout: 15_000,
      });

      console.log(`✓ ${progressStr} Synced: "${item.title.substring(0, 45)}..." (${item.videoId}) → ASIN: ${asin || 'None'}`);
      successCount++;
    } catch (err: any) {
      const msg = err.response?.data?.error || err.response?.data?.message || err.message;
      const status = err.response?.status ? ` [HTTP ${err.response.status}]` : '';
      console.error(`✗ ${progressStr} Failed: "${item.title.substring(0, 40)}..." → ${msg}${status}`);
      errorCount++;

      // If Unauthorized (401), stop early and guide the user
      if (err.response?.status === 401 && i === 0) {
        console.error('\n' + '='.repeat(60));
        console.error('  ⚠️  AUTHENTICATION ERROR (HTTP 401 Unauthorized)');
        console.error('='.repeat(60));
        console.error('The website rejected the webhook secret token.');
        console.error('Most common causes & fixes:');
        console.error('  1. VERCEL NOT REDEPLOYED:');
        console.error('     After adding GADGETLENS_WEBHOOK_SECRET on Vercel, you');
        console.error('     MUST click Deployments -> ... -> Redeploy.');
        console.error('  2. SECRET MISMATCH:');
        console.error('     Ensure the exact same token starting with "' + webhookSecret.substring(0, 4) + '..." is');
        console.error('     pasted in Vercel as "GADGETLENS_WEBHOOK_SECRET".');
        console.error('='.repeat(60) + '\n');
        process.exit(1);
      }
    }

    // Small delay to prevent rate-limiting webhooks
    await new Promise((r) => setTimeout(r, 200));
  }

  console.log('\n====================================================');
  console.log(`  Sync Complete! Summary:`);
  console.log(`  - Total Processed: ${validVideos.length}`);
  console.log(`  - Successfully Synced: ${successCount}`);
  console.log(`  - Failed: ${errorCount}`);
  console.log('====================================================\n');
}

main().catch((err) => {
  console.error('Fatal sync error:', err);
  process.exit(1);
});
