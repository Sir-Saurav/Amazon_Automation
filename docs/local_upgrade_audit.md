Amazon Video Creator — local-first upgrade audit
Full-repo review after cloning from GitHub onto a Ryzen 7 7445HS laptop (16 GB RAM, Radeon 740M and/or a 6 GB discrete GPU). Goal: run the pipeline locally at full quality, then raise throughput without crashing Chrome.

Do not treat this clone as plug-and-play
There is no .env in the repo (correct — it is gitignored). README still describes an old two-key AI Studio setup. The real stack needs Python edge-tts, system or bundled FFmpeg, at least one AI key, and Chrome — not just npm run dev. PowerShell also blocks npm.ps1 until execution policy is fixed.
16 GB
RAM — hard ceiling
2
Safe concurrent renders
8
Current batch default (too high)
CPU
Canvas path today (GPU unused)
What this system actually is
Express (`server.ts`) scrapes Amazon, calls Groq/Gemini/Cloudflare (with failover), synthesizes speech via Python `edge-tts`, and proxies images so the browser can encode video. The UI (`App.tsx` / `BatchMode.tsx`) renders 1080p slideshows with WebCodecs (“CPU / Fast”) or MediaRecorder (“Live”). A second path (`scripts/ci-orchestrate.ts` + Playwright) exists for GitHub Actions and Drive upload. That cloud path is optional now that the machine can do the heavy work.

Local pipeline (keep this)
Source: repo files as of this audit — not a runtime trace.

Share of wall-clock time (typical long video)
Encode dominates
Blockers before it will run well on this laptop
Priority	Issue	Why it bites you	Fix
P0
No .env after clone	AI and optional scrapers never load. Server starts; generation fails.	Copy .env.example → .env. Add GROQ_API_KEY and/or GEMINI_API_KEY first.
P0
Python edge-tts missing	TTS is Python CLI only. Node packages msedge-tts / google-tts-api are unused.	Install Python 3.11+, then pip install -r requirements.txt. Confirm python --version.
P0
ffmpeg not on PATH	server.ts spawn('ffmpeg') for stereo + chunk concat. ffmpeg-static is installed but never imported.	Wire ffmpeg-static into spawn(), or install FFmpeg and add it to PATH.
P0
PowerShell npm.ps1 blocked	npm run dev fails before the app starts.	Set-ExecutionPolicy CurrentUser RemoteSigned, or npm.cmd run dev / run.bat.
P1
README vs real config	Docs say GEMINI + ScrapingBee only. Failover is Groq → Gemini → Cloudflare.	Rewrite README for local-first Windows. Keep GitHub Actions as optional.
P1
Amazon scrape without a paid key	Direct axios fetch often hits CAPTCHA. Paid scrapers are optional fallbacks.	Add SCRAPINGBEE_API_KEY (or Scrapfly/Crawbase) for reliable product pages.
16 GB RAM budget if you batch-render
Batch mode defaults concurrency to navigator.hardwareConcurrency clamped to 2–8. A 12-thread 7445HS therefore starts at 8 parallel 1080p encodes. Chrome + Node + decoded product images will thrash or OOM long before the GPU is the bottleneck.

RAM budget at concurrency 2 (GB, approximate)
16 GB total
Approximate GB, not a profiler dump. Rule: default concurrency 2; max 3 on this machine. Never 8.

Local-first (recommended)
Use Chrome (not Edge-only, not Firefox). Keep the tab focused. Export method: CPU / Fast (WebCodecs). Save to a disk folder via the File System Access API.

Leave GitHub Actions idle. Drive upload is only needed if you still want cloud output.

Cloud path (keep, do not default)
Playwright + /ci.html + Drive. Fine as a backup when you travel, but ubuntu-latest is slower than this laptop and still needs the same API secrets.

Do not dual-maintain two renderers. Local UI and CI should share the same WebCodecs path (they mostly do).

Code that is leaving performance on the table
File	Today	Next-level change
src/utils/videoUtils.ts	getContext(..., willReadFrequently: true) forces CPU canvas. VideoEncoder has no hardwareAcceleration: prefer-hardware.	GPU 2D canvas + prefer-hardware H.264. Fallback to software if configure() throws.
src/BatchMode.tsx	Default concurrency = hardware threads (up to 8).	Default 2. Cap at 3. Warn in UI when RAM is 16 GB.
server.ts	spawn('ffmpeg') requires a system binary. PYTHON env only, no py launcher fallback.	Use ffmpeg-static path. On Windows try py -3 then python.
package.json	Dead deps: google-tts-api, msedge-tts, kill-port. clean script is rm -rf (Unix).	Drop unused packages. Windows-safe clean. engines: node >= 20.
run.bat / install.bat	run.bat still prints Eric/Emma voices. install.bat builds then shortcut; runtime still tsx + Vite.	Health-check Python, ffmpeg, .env. Align voice list with Ryan-first. NODE_OPTIONS already 8 GB — keep it.
README.md	AI Studio ZIP + two keys. Port 3000. No Python/FFmpeg.	Local Windows runbook: port 4000, keys, pip, ffmpeg-static, Chrome.
What not to “upgrade”
Do not add a second Python video renderer (MoviePy/OpenCV). The browser WebCodecs path already matches YouTube 1080p (8 Mbps H.264).

Do not raise batch concurrency to “use the GPU.” Encode is already serialized behind a mutex in videoUtils; extra workers mostly multiply decode + RAM, not FPS.

Do not scrape Amazon with raw Playwright from your home IP as the primary scraper — CAPTCHA and account risk. Keep ScrapingBee (or equivalent) as the reliable path; keep direct-fetch as last resort.

Do not commit .env or service-account JSON. The gitignore is already correct.

Implementation order
Phase 0 makes it boot. Phase 1 makes it fast on this GPU. Phase 2 is product polish after it actually produces videos.


To-dos
9

Phase 0 — Create .env from .env.example; add Groq and/or Gemini keys

Phase 0 — Install Python + edge-tts; verify python -m edge_tts --list-voices

Phase 0 — Use ffmpeg-static in server.ts (and CI spawn) so Windows does not need a global ffmpeg

Phase 0 — Fix PowerShell policy or document npm.cmd / run.bat as the launcher

Phase 1 — WebCodecs prefer-hardware + drop willReadFrequently so the 6 GB / 740M GPU actually encodes

Phase 1 — Batch default concurrency 2, hard cap 3, RAM-aware UI copy

Phase 1 — /api/health: python, ffmpeg, which AI keys are present (never the key values)

Phase 2 — Local-first README; stale run.bat banner; prune dead npm deps

Phase 2 — Paid scraper key + keep failover; optional Playwright scrape only behind a flag
Keys you actually need locally
Variable	Required to run	Notes
GROQ_API_KEY or GEMINI_API_KEY	Yes (one is enough)	Failover order is Groq → Gemini → Cloudflare
CLOUDFLARE_API_KEY + ACCOUNT_ID	No	Third AI fallback
SCRAPINGBEE_API_KEY (or Scrapfly/Crawbase)	Strongly yes	Direct Amazon fetch is unreliable
PEXELS_API_KEY	No	Stock B-roll if that overlay is on
GOOGLE_SERVICE_ACCOUNT_JSON	No for laptop	Only npm run ci:upload
Best operating profile on this hardware
Chrome, single focused tab, export = CPU / Fast, batch concurrency = 2, long videos one-at-a-time if they are 6–7 minutes. That uses the GPU for encode (after Phase 1) without saturating 16 GB. Live Recording is real-time only — a 7-minute video takes ~7 minutes; WebCodecs should be several times faster once hardware encode is enabled.
Audit of Amazon_Automation source (server.ts, App.tsx, BatchMode.tsx, videoUtils.ts, ci-orchestrate.ts, package.json, README, workflow). No production run was executed in this pass.