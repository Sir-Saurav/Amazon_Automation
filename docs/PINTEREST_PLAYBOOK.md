# BelleBliss Fashions: Pinterest Playbook (0 → 100)

How the studio works, what you do by hand once, and the growth plan it follows.

---

## Where the photos come from

You never supply images. For each product the studio downloads the listing's own hi-res gallery for the colour shown on the page (up to 7 photos at 1500 px), skips video thumbnails, colour swatches and customer photos, and sorts studio shots from lifestyle shots automatically. It doesn't pull photos from Google or other sites, because those belong to other people.

## 1. What the system does

```
Amazon link ─► scrape listing (fabric, fit, features, care, buyer quotes, selected-colour photos)
            ─► fact list (code) ─► AI copy: hooks, overlays, styling, 4 SEO title/description variants
            ─► fact gate (code): drops any fabric / feature / number not in the listing, any price, banned words
            ─► 2 videos (1080×1920, 12–15 s) + 2 static pins (1000×1500)
            ─► queue: each design gets its own title, board and day ─► auto-publish ─► analytics ─► better designs
```

Open the app → **Pinterest** (top right). Tabs: Create, Library, Schedule, Find products, Connect & brand, Insights.

### Designs

| Video | Why it works on Pinterest |
|---|---|
| **Editorial Lookbook** | Hook → 3 details → how to style it → shop card. Reads like a magazine page, not an ad. |
| **Style It 3 Ways** | The most-saved fashion format: three occasions, three outfits. |
| **Moodboard Collage** | Polaroids on textured paper. Pure "aesthetic", high save rate. |
| **Close-up Details** | Slow pans over fabric with fact captions. For quality-focused buyers. |

| Static pin | |
|---|---|
| **Hero arch** | Big photo in an arch frame + serif headline. |
| **Collage** | 3 photos + "How to style the …" band. |
| **Style notes** | Photo + 3 numbered detail notes. |

Design rules built in:
- The hook is readable on frame 1 (feeds autoplay muted; the first frame decides the scroll).
- Text sits inside the centre 2:3 area (Pinterest may crop 9:16 video to 2:3 and puts UI at the bottom).
- White-background Amazon photos are blended onto a blush/linen/champagne backdrop, so they look like an editorial shoot.
- Six palettes (Blush, Champagne, Sage, Noir, Mocha, Coastal) chosen per product (party dress → Noir), so the profile grid looks curated.
- No prices anywhere. They change daily, and Amazon forbids showing stale prices.
- Every description ends with the Amazon disclosure + `#CommissionsEarned`.

---

## 2. One-time setup (about 20 minutes)

1. **Business account.** In Pinterest: Settings → Account management → convert to a Business account. Business accounts unlock analytics and the API.
2. **Profile.** Connect & brand tab → *Render profile picture, cover & board covers*. Upload `data/pinterest/brand/profile_picture.png` and `profile_cover.jpg`. Copy the display name, username and bio from the Profile kit.
3. **Connect through Zernio (default, no Pinterest developer approval needed).**
   - Create a free account at zernio.com (the free plan covers 2 connected accounts) and connect your Pinterest **business** account there.
   - In Zernio → API keys, create a key. In the studio's **Connect & brand** tab, paste it into the Zernio card → *Save* → *Find my Pinterest account*. The app checks the key with Zernio first, then stores it as `ZERNIO_API_KEY` in your `.env` file (never committed to git). Don't paste it anywhere else.
   - Pins are handed to Zernio up to 72 h before their slot with the exact time (`scheduledFor`), so Zernio posts them on time even if this PC is off. The PC only needs to run at least once every 3 days to hand over the next batch.
   - Zernio has no "save pin to another board" call, so the extra board saves are skipped. Each design still goes to its own board.
   - *Advanced:* the direct Pinterest API (needs Pinterest's Standard access approval) is still available under "Advanced" and can be switched back on any time.
4. **Boards.** Click *Create all brand boards* (16 boards whose names are real searches: "Amazon Fashion Finds", "Holiday Party Outfits", "Work Outfits & Business Casual"…). Later, set each board's cover from the `board_*.jpg` images.
5. **Music (optional).** Put royalty-free tracks you are licensed to use in `channel_assets/bellebliss/music/` (soft acoustic, lo-fi, piano). Without music, videos have a silent track. That is fine, because most Pinterest viewers watch muted.
6. **Claim a website (later).** If you build a BelleBliss site, claim it in Pinterest settings. Claimed domains get attribution, a profile badge and better distribution.

---

## 3. Growth plan

### Phase 1: Days 1–14 · "Look like a real brand"
- The studio caps you at **3 new pins/day**, spaced ≥80 min apart, at US lunch/evening times (Eastern). Weekends get morning slots too.
- Make 10–15 products first, so every board has 5+ pins before you push volume.
- Mix: about 50% video, 50% static. Videos win reach; static pins win outbound clicks.
- Save 5–10 pins/day by hand from other fashion accounts to your boards. Pinterest likes active curators, and empty-looking boards don't rank.

### Phase 2: Days 15–45 · "Volume + seasonality"
- Cap rises to **5/day**, then **7/day** from day 45.
- Follow the **What to pin right now** panel. Pinterest users plan 45–90 days ahead, so holiday/NYE content goes out in November and Valentine's in December/early January.
- Use **Find products** → seasonal chips, sorted by Amazon best-seller rank (real demand). Or turn on **Autopilot** (2/day) to find, create and schedule automatically.
- Each product produces 4 *fresh pins* over about a week (different design + title + board each). Pinterest rewards fresh pins and penalises the same pin re-posted.
- 3 and 8 days after a pin goes live, it is also saved to 1–2 more relevant boards.

### Phase 3: Days 45–90 · "Double down on what works"
- **Insights** pulls per-pin stats every 12 h. Design score = (saves + 2 × outbound clicks) / 1,000 impressions.
- Once a design has 3+ pins with data, new products get the best designs first; 20% of the time the studio still tests the others.
- Look at *Top pins*: make more designs for those products, and more products like them (same category / price feel).

### Phase 4: 90+ days · "Scale"
- Cap 10/day. Keep 2–3 Autopilot products/day plus your own picks.
- Refresh evergreen winners every 4–6 weeks with a *new* design (Library → Add another fresh design).
- Consider Idea-style content, a claimed website, and (later) Pinterest ads on proven pins.

---

## 3a. What's in every video (and why it doesn't look AI-made)

**Every video is a 40–55 s story (9–11 scenes) that answers what a shopper needs to know before buying, so she finishes thinking "yes, this is for me":**

| Beat | What she sees and hears | Why |
|---|---|---|
| Hook | The desire line on the first frame (no blank start) | Muted autoplay decides the scroll in about 1 s |
| Meet the … | The product's big moment: full-bleed lifestyle photo, "meet the" in script | Gives it a name she remembers |
| 2–4 details | Fabric, fit and features from the listing, each as its own scene | Turns facts into feelings; nothing invented |
| Buyer quote | A real review sentence on a lined note card (when reviews exist) | Social proof that isn't ours |
| Where to wear it | Occasions + pairings (3 looks, a polaroid board or a styling panel) | She imagines the moment she wears it |
| Every angle | One big frame flipping through the gallery, thumbnails lighting up | Answers "what does the back look like?" |
| Why you'll love it / Which one's you? | Three reasons ticked by hand, or the 3 looks side by side with "tell me in the comments" | Recap before the ask; comments help reach |
| Size & fit | Every listed size as a chip (XS–XXL…), the fit in plain words, photo with a drawn tape measure | "Will it fit me?" is the #1 reason fashion shoppers hesitate |
| Pick your colour | A real swatch for every listed colour, the one shown circled by hand | "Does it come in my colour?" — answered before she clicks |
| It's for you if… | 3 lines she recognises herself in + an honest *Good to know* sticky note (fit, care, length) | Honesty builds trust; she decides inside the video |
| End card | Arch photo, name, cute QR, "save this … tap the link or scan the code", soft bokeh | Saves are Pinterest's strongest signal, then clicks |

Extra touches: outfit-formula chips on each look ("the sweater dress + knee-high boots + chunky scarf"), a rotating *BelleBliss pick* stamp on the reveal, drifting bokeh light. Sizes and colours come from the listing's own size/colour pickers (scraped, never written by AI); a scene is skipped when the listing doesn't answer that question. No star ratings or prices are shown: they change, and a stale one in a video can't be updated.

**The link and the QR:** you never paste an affiliate link. The studio builds it from the product's ASIN and your tag (`AMAZON_ASSOCIATE_TAG` in .env, default `saurav80600-20`): `https://www.amazon.com/dp/<ASIN>?tag=saurav80600-20`. The same link is the pin's clickable link, the "Shop it here" line and the QR code. If a pasted URL has no ASIN, your tag is still forced onto it.

The four designs (Editorial, Style it 3 ways, Moodboard, Close-up) use the same story with different scene styles, so four videos of one product never look alike. A soft background track sits under the voice. Your own tracks in `channel_assets/bellebliss/music/` always win; with the folder empty, the studio generates a calm music-box/pad bed (*Soft background music* toggle). Audio is mastered to about −15 LUFS, encoded H.264 High + AAC 192 kbps.

- **Female voiceover** (Ava by default; Emma, Jenny, Aria or Sonia selectable, with a *Hear* preview). Each scene lasts exactly as long as its spoken line, so the video breathes like a creator edit. Spoken lines are 6–14 words, one per scene. The fallback voice chain is female-only.
- **Captions** of the voice (most people watch muted), chunked like real subtitles.
- **Cute QR sticker** on the end card: rounded "pearl" dots, heart centre, "scan to shop ♡". It encodes the **direct tagged amazon.com link** (no redirect page, which would earn no commission). It was tested: it decodes to the exact affiliate link even at 40% size.
- **Link in the pin:** the pin's own clickable link is always the affiliate link. With *Write the shop link in the description*, the same link is also printed above the disclosure.
- **Human feel:**
  - Mixed cuts (hard cut, wipe, slide, zoom) instead of one crossfade.
  - Handheld camera drift and eased pushes.
  - Film grain, a warm grade, vignette and light leaks.
  - Hand-drawn underlines, hearts and arrows; marker highlights; handwritten notes.
  - A **real buyer quote** (picked verbatim from reviews by code, never written by AI) on a lined note card, when the listing has reviews.
  - Stock AI phrases ("elevate", "must-have", "versatile", "on repeat"…) are banned.
- **Real clips (optional):** *Use real clips from the listing's video* cuts 4.5 s of the listing's own video (the model walking, fabric moving). It looks the least AI-like, but those clips belong to the seller or creator who filmed them, so it's off by default. Amazon often only serves 480p, so clips are lightly sharpened.

## 3b. How uploads are paced so Zernio never errors

Zernio's published limits (docs.zernio.com/guides/rate-limits and its OpenAPI spec, checked 2026-11-13) and what the studio does about each:

| Zernio rule | Studio behaviour |
|---|---|
| 25 Pinterest posts/day per account | Never more than **24 in any rolling 24 h** (your setting: 24/day; one slot of headroom under Zernio's 25 for a retry). With the cap on *auto* it ramps 10 → 15 → 24. |
| Best time to post | **Videos take a prime-time slot** (12:00–14:00 or 19:30–22:45 ET, Pinterest's busiest browsing hours) when one is free within the next 4 hours; image pins keep filling the gaps. |
| 25 posts/hour per account | Pins are **spread evenly over your posting window** (default 06:00–22:30 ET): 24 pins/day → **one every 40 min**, never closer than the *Gap* setting, max **4 per hour**. The planner checks the same rolling 24 h / 1 h limits as the hand-off guard, so planned pins are never bounced. Times can be typed any way ("6:00 am", "22:30"); an empty or invalid time falls back to the default window instead of breaking the schedule. |
| 60 API requests/min (free plan) | Client self-limits to 40/min; at most 2 hand-offs per minute; honours `Retry-After`. |
| **Account cooldown**: one spam/abuse failure, or 10+ failed posts in an hour, blocks posting 10→20→40 min (up to 24 h) **and fails pending posts inside it** | Every pin passes a **local preflight** (H.264, 4 s–15 min, ≤2 GB, aspect, title ≤100, description ≤800, https link) before anything is sent. **2 failures in an hour → 2-hour safety pause.** If Zernio reports a cooldown, publishing pauses until it ends, and pins inside it are moved to fresh slots. |
| Account health / disconnected token | Checked (cached 15 min) before every hand-off. If the account can't post, everything waits (nothing fails) until it's fixed; then press **Resume**. |
| Same content+media within 24 h → 409 duplicate | Every design is a unique file. On a 409 the studio links the pin to the existing Zernio post instead of failing. |
| Idempotency-Key replays the first answer for 24 h | Each attempt gets its own key (`…-a0`, `…-a1`), so a retry really retries. |
| 207 = created but Pinterest rejected | Treated as a failure with Pinterest's own reason, never shown as published. |
| Uploaded media auto-deletes after 7 days | Pins are handed over at most 72 h ahead (hard limit 120 h). |
| PC was off and slots were missed | Missed pins get **new future slots**, never a catch-up burst. |

Failure handling: **content problems** (bad file, rejected by Pinterest) → marked *Failed* with the reason, so you can fix and reschedule. **Temporary problems** (Pinterest/Zernio outage) → retried up to 2 times at new slots, 90+ min apart. **Account problems** → pause and wait for you.

The Schedule tab shows: pins sent in the last 24 h vs. the cap, pins planned for the next 24 h, failures this hour, Zernio account health, and any pause with its reason and a **Resume** button.

## 4. SEO rules the copy engine follows

- **Title (≤100 chars):** main search phrase first ("Velvet Maxi Dress Outfit for Holiday Parties"). 4 variants per product: occasion, season, styling, the find itself.
- **Description (≤800):** 2–3 natural sentences with 2–3 search phrases, then the disclosure and 3–5 hashtags. Hashtags carry little ranking weight, but they're harmless.
- **Alt text:** built from listing facts (the AI can't see the photos, so it's not allowed to describe scenes).
- **Boards:** keyword names + keyword descriptions. Each pin goes to the most specific board first.
- **Links:** full `amazon.com/dp/ASIN?tag=…` links. They're safer on Pinterest than shorteners, and they open the Amazon app with attribution.

---

## 5. Honest limits and rules

- **Zernio:** tested against a mock of its API (field names from Zernio's published OpenAPI spec). The first real pin with your key is the live test. Watch the Schedule tab: "With Zernio" → "Published", with a link to the pin.
- **The app must run at least every ~3 days** to hand pins to Zernio, and whenever you want Autopilot to create new products. Direct-API mode needs it running at each post time.
- **Direct API Trial access = sandbox only.** Nothing is public until Pinterest grants Standard access.
- **Amazon product photos.** Amazon licenses product images for Associates, but its terms limit editing them and using them outside approved tools. The studio crops, tints and frames them, just as the YouTube pipeline already uses scraped images. If you want zero risk on your best sellers, add your own try-on photos or request creator content.
- **Amazon disclosure** is required on every pin with a link (added automatically). Keep "As an Amazon Associate I earn from qualifying purchases" in your bio too.
- **Spam signals to avoid:** many identical pins, the same link many times a day, 20+ pins in an hour. The scheduler prevents these. Don't bypass it with *Publish now* in bulk.
- Free AI models sometimes return weak or lowercase copy. The engine repairs casing and drops unsupported lines, but glance at titles in Library before scheduling (copy is editable there).

---

## 6. Files

| Path | What |
|---|---|
| `src/pinterest/brand.ts` | Brand name, voice, palettes, fonts, boards, profile kit, disclosure |
| `src/pinterest/seasonal.ts` | Seasonal calendar → what to pin now + discovery searches |
| `src/pinterest/copyEngine.ts` | Fact extraction, AI prompt, fact gates, casing, fallback copy |
| `src/pinterest/templates.ts` | All video / image / brand-kit designs (HTML + CSS animation) |
| `src/pinterest/renderer.ts` | Headless Edge/Chrome frame capture → ffmpeg H.264 |
| `src/pinterest/zernio.ts` | Zernio publisher (default): accounts, boards, presigned upload, scheduled posts, status, stats |
| `src/pinterest/api.ts` | Direct Pinterest API v5 (advanced): OAuth, sandbox, media upload, pins, saves, analytics |
| `src/pinterest/scheduler.ts` | Queue, best-time slots, ramp, spacing rules, publishing, template scores |
| `src/pinterest/studio.ts` | Pipeline orchestration + `/api/pinterest/*` routes + background jobs |
| `src/PinterestStudio.tsx` | The studio UI |
| `data/pinterest/` | Packs, rendered media, queue, tokens (git-ignored) |
| `scripts/pinterest_smoke.ts` | Offline render test: `npm run pinterest:smoke` |
| `scripts/test_pinterest_copy.ts` | Copy-gate unit checks: `npm run test:pinterest` |
| `scripts/test_zernio_flow.ts` | Zernio publish flow against a local mock: `npm run test:zernio` |
