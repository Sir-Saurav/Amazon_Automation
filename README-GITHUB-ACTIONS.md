# GitHub Actions — Amazon Video Creator (cloud)

Run the full pipeline on GitHub’s servers so your laptop does not render video. The **same Canvas + WebCodecs renderer** used locally runs inside headless Chromium (Playwright).

Finished videos (~300–400 MB each, ~2 GB per batch) upload to **Google Drive** via a **service account** — no manual login during the workflow.

## Architecture

```
workflow_dispatch (you enter product links)
        ↓
GitHub Actions runner (Ubuntu)
        ↓
npm run ci:run
   ├─ scrape + AI script + Edge TTS + metadata  (Node APIs)
   └─ Playwright → /ci.html → renderVideoWebCodecs  (identical visuals)
        ↓
npm run ci:upload  →  Google Drive (service account)
        ↓
Your shared folder (syncs to laptop if Drive desktop app is installed)
```

## One-time setup

### 1. Create a public GitHub repository

Push this project. Use a **public** repo for unlimited Actions minutes on the free tier.

### 2. Add API secrets

In the repo: **Settings → Secrets and variables → Actions → New repository secret**

Copy every name from `secrets_template.txt` (Gemini, Groq, scrapers, Pexels, etc.).

### 3. Set up Google Drive (required for output)

Follow **[docs/GOOGLE-DRIVE-SETUP.md](docs/GOOGLE-DRIVE-SETUP.md)**:

1. Enable Google Drive API in Google Cloud.
2. Create a **service account** and download the JSON key.
3. Create a Drive folder and **share it with the service account email** (Editor).
4. Add GitHub secrets:
   - `GOOGLE_SERVICE_ACCOUNT_JSON` — entire JSON file contents
   - `GOOGLE_DRIVE_FOLDER_ID` — folder ID from the Drive URL

### 4. Security

- Never commit `.env` or the service account JSON (both are gitignored).
- Rotate API keys if they were ever exposed.

## Trigger a run

1. Open **Actions → Amazon Video Creator → Run workflow**.
2. **products** — one line per product (max 6):

   ```
   https://www.amazon.com/dp/B0XXXXXXXX|https://amzn.to/your-affiliate-link
   ```

3. Choose **content_type** `long` for ~6–7 minute videos.
4. When the run finishes, open the **Summary** tab for a link to the Drive batch folder.

Each run creates a subfolder:

`amazon-videos-YYYY-MM-DD-run-<id>/`

 containing all MP4 and `.txt` SEO files.

## Get files on your laptop

### Option A — Google Drive desktop (recommended)

Install [Google Drive for desktop](https://www.google.com/drive/download/) and sign in with the Google account that **owns** the output folder. Files appear in your synced local folder automatically.

### Option B — Browser

Open the batch folder link from the workflow **Summary** or from your shared Drive folder.

### Option C — Small artifact (links only)

The workflow uploads `drive-upload-summary.json` (~few KB) with direct links to each file. Download it from **Artifacts** if you only need URLs.

## Batch size

| Products | Approx. total upload | Notes |
|----------|----------------------|--------|
| 1        | ~350 MB              | Fastest |
| 6        | ~2 GB                | Supported via Drive (no GitHub artifact limit) |

Products are processed **one after another** on the runner for stable RAM.

## Local CI test (optional)

```powershell
$env:CI_PRODUCTS_JSON='[{"amazonUrl":"https://www.amazon.com/dp/...","affiliateLink":"https://amzn.to/..."}]'
$env:GOOGLE_SERVICE_ACCOUNT_JSON = Get-Content .\service-account.json -Raw
$env:GOOGLE_DRIVE_FOLDER_ID = "your-folder-id"
pip install edge-tts
npx playwright install chromium
npm run ci:run
npm run ci:upload
```

## Troubleshooting

| Issue | Fix |
|-------|-----|
| Drive `403` / folder not found | Share parent folder with service account **Editor**; verify folder ID. |
| TTS fails | Workflow installs `edge-tts`; check Actions log. |
| Render timeout | Increase `CI_RENDER_TIMEOUT_MS` in workflow (default 45 min/video). |
| Scrape empty | Retry; ScrapingBee may rate-limit. |

## Files

| Path | Purpose |
|------|---------|
| `.github/workflows/amazon-scraper.yml` | Workflow |
| `scripts/ci-orchestrate.ts` | Render pipeline |
| `scripts/upload-to-drive.ts` | Drive upload (service account) |
| `docs/GOOGLE-DRIVE-SETUP.md` | Drive setup guide |
| `secrets_template.txt` | All secret names |
