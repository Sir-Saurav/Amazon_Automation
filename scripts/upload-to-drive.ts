/**
 * Upload ci-workspace/*/output/* to Google Drive using a service account.
 * Requires: GOOGLE_SERVICE_ACCOUNT_JSON, GOOGLE_DRIVE_FOLDER_ID
 * The Drive folder must be shared with the service account email (Editor).
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { createReadStream } from 'fs';
import { google } from 'googleapis';

const WORKSPACE = path.join(process.cwd(), 'ci-workspace');
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

interface UploadedFile {
  localPath: string;
  name: string;
  driveFileId: string;
  webViewLink: string;
  sizeBytes: number;
}

function mimeFor(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.mp4') return 'video/mp4';
  if (ext === '.webm') return 'video/webm';
  if (ext === '.txt') return 'text/plain';
  if (ext === '.json') return 'application/json';
  return 'application/octet-stream';
}

function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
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
  const res = await drive.files.create({
    requestBody: {
      name,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId],
    },
    fields: 'id',
  });
  if (!res.data.id) throw new Error('Failed to create batch folder on Drive');
  return res.data.id;
}

async function uploadFile(
  drive: ReturnType<typeof google.drive>,
  filePath: string,
  parentFolderId: string,
): Promise<UploadedFile> {
  const name = path.basename(filePath);
  const sizeBytes = fs.statSync(filePath).size;
  const mimeType = mimeFor(name);

  console.log(`  Uploading ${name} (${formatBytes(sizeBytes)})…`);

  const res = await drive.files.create(
    {
      requestBody: { name, parents: [parentFolderId] },
      media: { mimeType, body: createReadStream(filePath) },
      fields: 'id, webViewLink, webContentLink',
    },
    {
      onUploadProgress: (evt) => {
        if (evt.bytesRead && sizeBytes > 0) {
          const pct = Math.min(100, Math.round((evt.bytesRead / sizeBytes) * 100));
          if (pct % 10 === 0) process.stdout.write(`\r  ${name}: ${pct}%`);
        }
      },
    },
  );
  process.stdout.write('\n');

  if (!res.data.id) throw new Error(`Upload failed for ${name}`);

  return {
    localPath: filePath,
    name,
    driveFileId: res.data.id,
    webViewLink: res.data.webViewLink || `https://drive.google.com/file/d/${res.data.id}/view`,
    sizeBytes,
  };
}

async function main() {
  const parentFolderId = process.env.GOOGLE_DRIVE_FOLDER_ID?.trim();
  if (!parentFolderId) {
    throw new Error(
      'GOOGLE_DRIVE_FOLDER_ID is not set. Use the folder ID from your Drive URL (between /folders/ and the next /).',
    );
  }

  const files = collectOutputFiles();
  const { drive, serviceEmail } = await createDriveClient();

  const runId = process.env.GITHUB_RUN_ID || `local-${Date.now()}`;
  const batchName =
    process.env.GOOGLE_DRIVE_BATCH_NAME ||
    `amazon-videos-${new Date().toISOString().slice(0, 10)}-run-${runId}`;

  console.log(`Service account: ${serviceEmail}`);
  console.log(`Parent folder:  ${parentFolderId}`);
  console.log(`Batch folder:   ${batchName}`);
  console.log(`Files to upload: ${files.length}\n`);

  let batchFolderId: string;
  try {
    batchFolderId = await createBatchFolder(drive, parentFolderId, batchName);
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
  let totalBytes = 0;

  for (const { filePath, jobId } of files) {
    const result = await uploadFile(drive, filePath, batchFolderId);
    uploaded.push({ ...result, jobId });
    totalBytes += result.sizeBytes;
    console.log(`  ✓ ${result.name}`);
  }

  const summary = {
    uploadedAt: new Date().toISOString(),
    runId,
    batchName,
    batchFolderId,
    batchFolderUrl: `https://drive.google.com/drive/folders/${batchFolderId}`,
    serviceAccount: serviceEmail,
    totalBytes,
    totalFormatted: formatBytes(totalBytes),
    files: uploaded,
  };

  const summaryPath = path.join(WORKSPACE, 'drive-upload-summary.json');
  fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2));

  console.log('\n════════════════════════════════════════');
  console.log('Google Drive upload complete');
  console.log(`Folder: ${summary.batchFolderUrl}`);
  console.log(`Total:  ${summary.totalFormatted} (${uploaded.length} files)`);
  console.log('════════════════════════════════════════\n');

  // Expose folder URL for GitHub Actions step summary
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = [
      '## Google Drive upload',
      '',
      `**[Open batch folder](${summary.batchFolderUrl})**`,
      '',
      `| File | Size | Link |`,
      `|------|------|------|`,
      ...uploaded.map(
        (f) => `| ${f.name} | ${formatBytes(f.sizeBytes)} | [open](${f.webViewLink}) |`,
      ),
    ];
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  }
}

main().catch((err) => {
  console.error('Drive upload failed:', err.message || err);
  process.exit(1);
});
