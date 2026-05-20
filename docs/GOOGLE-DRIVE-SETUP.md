# Google Drive setup (service account)

Use this so GitHub Actions uploads finished MP4 and SEO `.txt` files to your Drive (~2 GB batches) without GitHub artifact limits.

## 1. Create a Google Cloud project

1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Create a project (e.g. `amazon-video-creator`).
3. **APIs & Services → Library** → enable **Google Drive API**.

## 2. Create a service account

1. **APIs & Services → Credentials → Create credentials → Service account**.
2. Name it (e.g. `github-actions-uploader`).
3. Skip optional role grants (not required for Drive file upload).
4. Open the new service account → **Keys → Add key → JSON**.
5. Download the JSON file. **Keep it private.**

## 3. Create a Drive folder and share it

1. In [Google Drive](https://drive.google.com), create a folder, e.g. `Amazon Video Creator Output`.
2. Open the folder. The URL looks like:
   ```
   https://drive.google.com/drive/folders/1ABCdefGHIjkLmNoPqRstUvWxYz
   ```
3. Copy the ID: `1ABCdefGHIjkLmNoPqRstUvWxYz` → this is `GOOGLE_DRIVE_FOLDER_ID`.
4. Click **Share** → add the service account email from the JSON (`client_email`, e.g. `github-actions-uploader@your-project.iam.gserviceaccount.com`).
5. Set permission to **Editor** → Send.

> The service account does not use your personal Google login. It only accesses folders explicitly shared with it.

## 4. Add GitHub secrets

| Secret | Value |
|--------|--------|
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Paste the **entire** contents of the downloaded JSON file (one line is fine). |
| `GOOGLE_DRIVE_FOLDER_ID` | The folder ID from step 3. |

## 5. Run a workflow

After a successful run, open the **Summary** tab on the workflow run for a link to the batch folder, or go to your shared Drive folder — each run creates a subfolder:

`amazon-videos-YYYY-MM-DD-run-<github-run-id>`

## Troubleshooting

| Error | Fix |
|-------|-----|
| `403` / `notFound` on folder create | Share the parent folder with the service account email as **Editor**. |
| `GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON` | Paste the full JSON; no extra quotes around the whole secret. |
| Upload slow | Normal for 300–400 MB files; resumable upload is used automatically. |
| Files not in “My Drive” root | They live inside the folder you shared; check subfolders per run. |

## Local test

```powershell
$env:GOOGLE_SERVICE_ACCOUNT_JSON = Get-Content .\service-account.json -Raw
$env:GOOGLE_DRIVE_FOLDER_ID = "your-folder-id"
npm run ci:upload
```

Requires `ci-workspace/*/output/` from a prior `npm run ci:run`.
