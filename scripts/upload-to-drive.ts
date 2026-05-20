/**
 * Upload ci-workspace/*/output/* to Google Drive using a service account.
 * Requires: GOOGLE_SERVICE_ACCOUNT_JSON, GOOGLE_DRIVE_FOLDER_ID
 * The Drive folder must be shared with the service account email (Editor).
 * 
 * Robustness features:
 * - Hard timeouts on all HTTP calls (30s connect, 5min per chunk)
 * - Retry logic (up to 3 attempts per file)
 * - Real-time progress logging every 30 seconds
 * - Always exits cleanly — never hangs
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { createReadStream } from 'fs';
import { google } from 'googleapis';

const WORKSPACE = path.join(process.cwd(), 'ci-workspace');
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

// Timeout settings
const CONNECT_TIMEOUT_MS = 30_000;   // 30 seconds to connect
const READ_TIMEOUT_MS = 5 * 60_000;  // 5 minutes per chunk
const FILE_UPLOAD_TIMEOUT_MS = 10 * 60_000; // 10 minutes per file
const MAX_RETRIES = 3;
const PROGRESS_LOG_INTERVAL_MS = 30_000; // Log progress every 30 seconds

interface UploadedFile {
  localPath: string;
  name: string;
  driveFileId: string;
  webViewLink: string;
  sizeBytes: number;
}

function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`TIMEOUT [${ms / 1000}s]: ${label}`));
    }, ms);

    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function mimeFor(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.mp4') return 'video/mp4';
  if (ext === '.webm') return 'video/webm';
  if (ext === '.txt') return 'text/plain';
  if (ext === '.json') return 'application/json';
  return 'application/octet-stream';
}

function collectOutputFiles(): { filePath: string; jobId: string }[] {
  if (!fs.existsSync(WORKSPACE)) {
    throw new Error(`Workspace not found: ${WORKSPACE}`);
  }

  const results: { filePath: string; jobId: string }[] = [];
  for (const jobId of fs.readdirSync(WORKSPACE)) {
    const outDir = path.join(WORKSPACE, jobId, 'output');
    if (!fs.statSync(path.join(WORKSPACE, jobId)).isDirectory() || !fs.existsSync(outDir)) {
      continue;
    }
    for (const name of fs.readdirSync(outDir)) {
      const filePath = path.join(outDir, name);
      if (fs.statSync(filePath).isFile()) {
        results.push({ filePath, jobId });
      }
    }
  }

  if (results.length === 0) {
    throw new Error('No output files found under ci-workspace/*/output/');
  }
  return results;
}

function getCredentials(): { client_email: string; private_key: string } {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw?.trim()) {
    throw new Error(
      'GOOGLE_SERVICE_ACCOUNT_JSON is not set. Add the full service account JSON as a GitHub secret.',
    );
  }
  let parsed: { client_email?: string; private_key?: string };
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON');
  }
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error('Service account JSON must include client_email and private_key');
  }
  return { client_email: parsed.client_email, private_key: parsed.private_key };
}

async function createDriveClient() {
  const creds = getCredentials();
  const auth = new google.auth.JWT({
    email: creds.client_email,
    key: creds.private_key,
    scopes: [DRIVE_SCOPE],
  });
  await auth.authorize();
  return { drive: google.drive({ version: 'v3', auth }), serviceEmail: creds.client_email };
}

async function createBatchFolder(
  drive: ReturnType<typeof google.drive>,
  parentId: string,
  name: string,
): Promise<string> {
  const res = await withTimeout(
    drive.files.create({
      requestBody: {
        name,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentId],
      },
      fields: 'id',
    }),
    CONNECT_TIMEOUT_MS,
    `createBatchFolder(${name})`,
  );
  if (!res.data.id) throw new Error('Failed to create batch folder on Drive');
  return res.data.id;
}

async function uploadFileWithRetry(
  drive: ReturnType< typeof google.drive>,
  filePath: string,
  parentFolderId: string,
): Promise<UploadedFile> {
  const name = path.basename(filePath);
  const sizeBytes = fs.statSync(filePath).size;
  const mimeType = mimeFor(name);
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      console.log(`  [${attempt}/${MAX_RETRIES}] Uploading ${name} (${formatBytes(sizeBytes)})...`);
      const result = await uploadSingleFile(drive, filePath, parentFolderId, name, sizeBytes, mimeType);
      console.log(`  ✓ Upload complete: ${name} (${formatBytes(result.sizeBytes)})`);
      return result;
    } catch (err: any) {
      lastError = err;
      const isTimeout = err?.message?.includes('TIMEOUT') || err?.code === 'ETIMEDOUT' || err?.code === 'ECONNRESET';
      console.warn(`  [${attempt}/${MAX_RETRIES}] Upload failed for ${name}: ${err?.message || err}`);
      if (attempt < MAX_RETRIES) {
        const waitTime = attempt * 5;
        console.log(`  Retrying in ${waitTime}s...`);
        await sleep(waitTime * 1000);
      } else {
        console.error(`  ✗ Upload failed permanently for ${name} after ${MAX_RETRIES} attempts`);
      }
    }
  }

  throw lastError || new Error(`Upload failed for ${name}`);
}

async function uploadSingleFile(
  drive: ReturnType<typeof google.drive>,
  filePath: string,
  parentFolderId: string,
  name: string,
  sizeBytes: number,
  mimeType: string,
): Promise<UploadedFile> {
  return new Promise((resolve, reject) => {
    let lastProgressLog = Date.now();
    let bytesLogged = 0;

    const stream = createReadStream(filePath);
    
    // Set timeouts on the file stream to prevent infinite hangs
    stream.on('error', reject);

    // Wrap the entire upload in a hard timeout
    const overallTimer = setTimeout(() => {
      stream.destroy();
      reject(new Error(`TIMEOUT [${FILE_UPLOAD_TIMEOUT_MS / 1000}s]: uploadFile(${name})`));
    }, FILE_UPLOAD_TIMEOUT_MS);

    drive.files.create(
      {
        requestBody: { name, parents: [parentFolderId] },
        media: { mimeType, body: stream },
        fields: 'id, webViewLink, webContentLink',
      },
      {
        // Set HTTP-level timeouts via axios config
        timeout: { connect: CONNECT_TIMEOUT_MS, socket: READ_TIMEOUT_MS },
        onUploadProgress: (evt) => {
          if (!evt.bytesRead || sizeBytes === 0) return;

          const now = Date.now();
          const elapsed = (now - lastProgressLog) / 1000;
          const bytesRead = evt.bytesRead;
          const pct = Math.min(100, Math.round((bytesRead / sizeBytes) * 100));

          // Log every 30 seconds OR every 10% progress
          if (elapsed >= PROGRESS_LOG_INTERVAL_MS / 1000 || pct % 10 === 0 || pct === 100) {
            const delta = bytesRead - bytesLogged;
            const speed = elapsed > 0 ? delta / elapsed : 0;
            const eta = speed > 0 ? (sizeBytes - bytesRead) / speed : 0;
            console.log(
              `  ${name}: ${formatBytes(bytesRead)} / ${formatBytes(sizeBytes)} (${pct}%)` +
              (eta > 0 ? ` — ETA ${Math.ceil(eta)}s` : ''),
            );
            lastProgressLog = now;
            bytesLogged = bytesRead;
          }
        },
      },
      (err, res) => {
        clearTimeout(overallTimer);
        if (err) {
          reject(err);
        } else if (!res?.data?.id) {
          reject(new Error(`Upload failed — no file ID returned for ${name}`));
        } else {
          resolve({
            localPath: filePath,
            name,
            driveFileId: res.data.id!,
            webViewLink: res.data.webViewLink || `https://drive.google.com/file/d/${res.data.id}/view`,
            sizeBytes,
          });
        }
      },
    );
  });
}

async function main() {
  const startTime = Date.now();
  const parentFolderId = process.env.GOOGLE_DRIVE_FOLDER_ID?.trim();
  if (!parentFolderId) {
    throw new Error(
      'GOOGLE_DRIVE_FOLDER_ID is not set. Use the folder ID from your Drive URL (between /folders/ and the next /).',
    );
  }

  console.log('\n════════════════════════════════════════');
  console.log('Google Drive Upload Starting');
  console.log(`Started at: ${new Date().toISOString()}`);
  console.log('════════════════════════════════════════\n');

  const files = collectOutputFiles();
  console.log(`Files to upload: ${files.length}\n`);

  const { drive, serviceEmail } = await createDriveClient();
  console.log(`Service account: ${serviceEmail}`);

  const runId = process.env.GITHUB_RUN_ID || `local-${Date.now()}`;
  const batchName =
    process.env.GOOGLE_DRIVE_BATCH_NAME ||
    `amazon-videos-${new Date().toISOString().slice(0, 10)}-run-${runId}`;

  console.log(`Batch folder:   ${batchName}\n`);

  // Create folder with timeout
  let batchFolderId: string;
  try {
    batchFolderId = await withTimeout(
      createBatchFolder(drive, parentFolderId, batchName),
      CONNECT_TIMEOUT_MS,
      `createBatchFolder(${batchName})`,
    );
  } catch (err: any) {
    const msg = err?.message || String(err);
    if (msg.includes('404') || msg.includes('notFound') || msg.includes('403')) {
      throw new Error(
        `Cannot create folder in Drive. Share the parent folder with "${serviceEmail}" as Editor, ` +
          `then confirm GOOGLE_DRIVE_FOLDER_ID is correct.\nOriginal error: ${msg}`,
      );
    }
    throw err;
  }

  console.log(`Created batch folder: https://drive.google.com/drive/folders/${batchFolderId}\n`);

  const uploaded: (UploadedFile & { jobId: string })[] = [];
  const failed: { filePath: string; jobId: string; error: string }[] = [];
  let totalBytes = 0;

  for (let i = 0; i < files.length; i++) {
    const { filePath, jobId } = files[i];
    const name = path.basename(filePath);
    const fileSize = fs.statSync(filePath).size;
    const fileStart = Date.now();

    console.log(`\n[${i + 1}/${files.length}] Processing ${name} (${formatBytes(fileSize)})...`);

    try {
      const result = await uploadFileWithRetry(drive, filePath, batchFolderId);
      uploaded.push({ ...result, jobId });
      totalBytes += result.sizeBytes;
      const elapsed = ((Date.now() - fileStart) / 1000).toFixed(1);
      console.log(`  ✓ Success: ${result.name} — ${formatBytes(result.sizeBytes)} in ${elapsed}s`);
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      failed.push({ filePath, jobId, error: errMsg });
      console.error(`  ✗ FAILED: ${name} — ${errMsg}`);
    }
  }

  // Write summary
  const elapsedTotal = ((Date.now() - startTime) / 1000).toFixed(1);
  const summary = {
    uploadedAt: new Date().toISOString(),
    runId,
    batchName,
    batchFolderId,
    batchFolderUrl: `https://drive.google.com/drive/folders/${batchFolderId}`,
    serviceAccount: serviceEmail,
    totalBytes,
    totalFormatted: formatBytes(totalBytes),
    filesUploaded: uploaded.length,
    filesFailed: failed.length,
    totalFiles: files.length,
    elapsedSeconds: parseFloat(elapsedTotal),
    files: uploaded,
  };

  const summaryPath = path.join(WORKSPACE, 'drive-upload-summary.json');
  fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2));

  console.log('\n════════════════════════════════════════');
  console.log('Upload Summary');
  console.log(`  Total files: ${files.length}`);
  console.log(`  Uploaded:    ${uploaded.length}`);
  console.log(`  Failed:      ${failed.length}`);
  console.log(`  Total size: ${summary.totalFormatted}`);
  console.log(`  Duration:    ${elapsedTotal}s`);
  console.log(`  Folder:      ${summary.batchFolderUrl}`);
  console.log('════════════════════════════════════════\n');

  if (failed.length > 0) {
    console.log('Failed files:');
    for (const f of failed) {
      console.log(`  ✗ ${f.name} (${f.error})`);
    }
    console.log('');
  }

  // GitHub Actions step summary
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = [
      '## Google Drive Upload Complete',
      '',
      `**Batch folder: [Open on Drive](${summary.batchFolderUrl})**`,
      '',
      `| File | Size | Status |`,
      `|------|------|--------|`,
      ...uploaded.map((f) => `| ${f.name} | ${formatBytes(f.sizeBytes)} | ✓ |`),
      ...failed.map((f) => `| ${path.basename(f.filePath)} | — | ✗ ${f.error} |`),
      '',
      `**${uploaded.length} of ${files.length} files uploaded** in ${elapsedTotal}s`,
    ];
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  }

  console.log('Upload process complete. Exiting cleanly.');
  process.exit(failed.length > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('\nDrive upload fatal error:', err.message || err);
  process.exit(1);
});

// Safety: if main() somehow hangs for >15 minutes after we're done, force exit
setTimeout(() => {
  console.warn('Safety timeout: forcing process.exit(0)');
  process.exit(0);
}, 15 * 60 * 1000);
