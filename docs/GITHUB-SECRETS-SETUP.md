# GitHub Actions secrets setup

If you see **`GEMINI_API_KEY secret is missing`** but you already added keys, the secret is usually in the **wrong place** or has the **wrong name**.

## Correct location (step by step)

1. Open **your repository on GitHub** (the one where Actions runs — check the URL in the Actions tab).
2. Click **Settings** (repo settings, not your profile).
3. Left sidebar: **Secrets and variables** → **Actions**.
4. Open the **Repository secrets** tab.
5. Click **New repository secret**.
6. **Name:** `GEMINI_API_KEY` — type exactly, all caps, underscores.
7. **Secret:** paste only the key value from your local `.env` (no quotes).
8. Click **Add secret**.
9. Repeat for every name in `secrets_template.txt`.

Direct link (replace `YOUR_USER` and `YOUR_REPO`):

`https://github.com/YOUR_USER/YOUR_REPO/settings/secrets/actions`

## Common mistakes

| Mistake | What happens |
|--------|----------------|
| Secret under **Environment secrets** but workflow has no `environment:` | Workflow cannot see it → "missing" |
| Secret under **Dependabot** or **Codespaces** tab | Actions workflow cannot see it |
| Name typo: `GEMINI_KEY`, `GEMINI_API`, `gemini_api_key` | Must be exactly `GEMINI_API_KEY` |
| Secrets on **fork** but workflow runs on **original** repo (or vice versa) | Each repo needs its own secrets |
| Empty value pasted (accidental newline only) | Count shows 0 chars in preflight |
| Organization secret not allowed for this repository | Repo cannot read it |

## Required secret names (copy exactly)

```
GROQ_API_KEY
GEMINI_API_KEY
GOOGLE_SERVICE_ACCOUNT_JSON
GOOGLE_DRIVE_FOLDER_ID
```

Cloudflare (fallback #3 — both required for Cloudflare to work):

```
CLOUDFLARE_API_KEY
CLOUDFLARE_ACCOUNT_ID
```

Optional (scraping, stock video, extra AI):

```
SCRAPINGBEE_API_KEY
PEXELS_API_KEY
DEEPSEEK_API_KEY
SAMBANOVA_API_KEY
```

## Verify without exposing keys

After pushing the latest workflow, open a run and check the **Preflight** step. You should see:

```
✓ GEMINI_API_KEY: 39 characters
```

If it says **NOT SET**, the name or location is still wrong.

## Still stuck?

1. Delete the secret on GitHub and create it again as `GEMINI_API_KEY`.
2. Confirm you pushed the latest code to the **same branch** you run the workflow from (`main`).
3. On the failed run page, check the repository name at the top — secrets must be on **that** repo.
