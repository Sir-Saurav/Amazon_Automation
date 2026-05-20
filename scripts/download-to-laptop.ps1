# Download the small drive-summary artifact from the latest workflow run.
# For full videos, use Google Drive (see docs/GOOGLE-DRIVE-SETUP.md) — Drive desktop sync
# is the recommended way to get ~2GB batches on your laptop.
# Requires: GitHub CLI (gh) — https://cli.github.com/

param(
    [string]$OutputDir = "output-from-cloud",
    [string]$Workflow = "Amazon Video Creator"
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
    Write-Error "GitHub CLI (gh) is not installed. Install from https://cli.github.com/ then run: gh auth login"
}

$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

Write-Host "Finding latest successful run for workflow: $Workflow"
$runId = gh run list --workflow $Workflow --status success --limit 1 --json databaseId -q '.[0].databaseId'
if (-not $runId) {
    Write-Error "No successful runs found. Trigger a workflow first."
}

$dest = Join-Path $repoRoot $OutputDir
if (Test-Path $dest) {
    Remove-Item -Recurse -Force $dest
}
New-Item -ItemType Directory -Path $dest | Out-Null

Write-Host "Downloading drive-summary artifact from run $runId to $dest"
gh run download $runId -n "drive-summary-$runId" -D $dest 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Trying any artifact from this run..."
    gh run download $runId -D $dest
}

Write-Host ""
Write-Host "Done. Files saved to:"
Write-Host "  $dest"
Get-ChildItem -Path $dest -Recurse -File | ForEach-Object { Write-Host "  $($_.FullName)" }
