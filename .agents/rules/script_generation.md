# Tech Review & YouTube Script Generation Rules: 8-Stage Dynamic Engine (v2 — Truth Machine)

## Core Architecture
All script generation for products in this workspace follows the **8-Stage Dynamic Script Engine** (implemented in `src/utils/scriptEngine/` + `src/utils/dynamicScriptEngine.ts`). **Fail-closed**: every AI stage can return `needs_review` instead of script text; a `needs_review` script is NEVER rendered, uploaded, or shipped — a human reviews it (UI red banner, batch/CI skip, CI saves it to `ci-workspace/_needs_review/`).

1. **Stage 0: Identity & Contamination Check (Code)**: Normalize dimensions & numbers ending in `.99`, check model tokens against body, build clean `spoken_name` (e.g. "the Edifier R1280T"), never leave trailing adjectives ("powered").
2. **Stage 0.5: Fact Sheet (AI extraction + Code verification)**: Every fact is quote-anchored — the exact source sentence must appear in the scraped data, verified mechanically in `factSheet.ts`. Unverifiable quotes are dropped. Bullets, specs and reviews become atomic facts; the product title is a T1 fact. A shared, cached Fact Sheet feeds BOTH long-form and shorts (one extraction per product). Code-derived facts guarantee grounding even when the AI extraction is thin.
3. **Stage 1: Category Profile + Buyer Map (AI + Code)**: `product_type` in plain words, `never_mention` (≥ 8 features the facts do NOT confirm — these may never be spoken, not even to say they are missing), decision factors ranked, `primary_keyword`. The Buyer Map adds 4–6 grounded personas (`who / pain / moment / fact_ids / outcome`) plus "not for" entries; personas with invalid fact ids are dropped; < 2 personas → `needs_review`.
4. **Stage 2: Evidence Brief with Clusters (AI)**: Feature bank (`id`, `cluster`, `number`, `plain_meaning`, `scenario`, `payoff`), honest limits, social proof, allowed numbers.
5. **Stage 3: Hook Tournament + Retention Outline (AI + Code)**: Six hooks (pain mirror, surprising number, outcome picture, honest question, who it's for, contrast), each ≤ 32 words with `fact_ids`. Code runs the full claim gates on every hook; clickbait phrases disqualify. An AI judge scores survivors; ties prefer the pain mirror. The retention outline (fixed section order, dynamic bodies) is validated in code: required Hook → Promise → Is this for you order, open loop planted AND closed in Honest Limits, every fact id in exactly one section, ≥ 85% fact coverage. Legacy outline is only a structural fallback.
6. **Stage 4: Section Writer (AI, digits + fact_ids)**: Fixed universal system prompt (`STAGE4_SECTION_WRITER_SYSTEM_PROMPT`). Each section sees ONLY its assigned facts, personas, `NEVER_MENTION`, and the previous 2 sentences. **The writer outputs DIGITS with units ("4.8 lb", "16GB") — speech prep converts them to words for TTS.** Every sentence is emitted as `{sentence, fact_ids, role}` (claim/framing/persona/transition/limit/verdict/cta/disclosure). Retries with per-sentence gate feedback; salvage drops hard-failed sentences (never pads with filler); a middle gap gets ONE gated bridge transition sentence, else stays empty.
7. **Stage 5/5.5: Code Gates + AI Verifier (the truth machine)**:
   - **G1 Component Grounding**: `CAT_TERMS = ["screen","display","bezel","battery","fan","keyboard","touchpad","camera","webcam","bluetooth","wifi","hdmi","remote","app","subwoofer","waterproof","dishwasher","warranty","resolution","refresh rate","noise","viewing angle","processor","ram","storage","bass"]` — reject any term present in script but absent from source data and the absent list.
   - **G2 Number Grounding**: cited numbers must exist in the fact sheet (writer per-sentence `fact_ids` when present; otherwise sheet-wide).
   - **G3 Price Grounding** (no prices), **G4 Superlatives/Comparisons** ("the only/best/fastest" only if a fact says so), **G5 Mechanism Claims** ("this ensures / prevents / won't overheat" only if stated), **G6 Brand/Entity** (no competitors, no invented models), **G7 Social Proof** (opinions only from review facts, phrased "buyers say"), **G8 Consistency** (later sentence may not contradict an earlier one), **G9 Repetition** (words ≥ 6 chars ≤ 4× per script except allowed vocabulary), **G10 Banned Phrases** (list below).
   - **AI Verifier V1** (per section, batched): each sentence labeled SUPPORTED / FRAMING / UNSUPPORTED / CONTRADICTED against its cited facts + `never_mention`. UNSUPPORTED/CONTRADICTED → one targeted rewrite (re-gated), else dropped. **V2** checks whole-script consistency; the LATER sentence of a repeated/contradicting pair is dropped or rewritten. Verifier down → fail closed (UNSUPPORTED).
8. **Stage 6: Judge Pass (AI, fail-closed)**: Scores 1–10 on 9 rubric criteria (hook, self-identification, feature density, benefit translation, flow, spoken naturalness, honest balance, verdict clarity, SEO). Rubric gate: average ≥ 9.0 AND each score ≥ 8. Pipeline `ready` additionally requires average ≥ 8.5, zero hard gate issues, and no judge error. Fails → 1 rewrite round of the 3 worst lines (re-gated), then `needs_review`.
9. **Stage 7: Speech Prep & TTS (Code)**: The engine no longer pre-preps — `generateEdgeTTS` in `server.ts` is the single prep call site (`prepSpeech` is idempotent). Synthesis is paragraph-chunked (`buildSpeechChunks`): ONE constant house rate (1.05×, persona rates multiply), 250 ms lead-in, 380 ms paragraph / 520 ms verdict pauses, gentle −50 dB chunk-edge trim with 10 ms edge fades, and exactly ONE `loudnorm` pass on the stitched file. See "Speech Prep Rules" below.

Shorts (`src/utils/shortsEngine.ts`) run the SAME truth machine: shared Fact Sheet, claim gates, per-sentence verifier, fail-closed S4 judge. Structure: hook (≤ 12–14 words) → "If you're [persona]…" → 3 strongest facts as problem→payoff → one honest limit → buy-if/skip-if verdict → verbatim affiliate disclosure → single CTA. 120–150 words (45–58 s); below 84 words after drops → `needs_review`.

The legacy planner API (`generateShortsPlan`, `fetchShortsStockAssets`, `ShortsPlan`, `ShortsShot`) is preserved for `BatchMode.tsx` / `shortsRenderer.ts`: shot timestamps are estimates that the renderer stretches onto the real voiceover length; `score = 0` hides the verdict badge (never a hardcoded number); the affiliate link is passed through verbatim.

---

## The Principle: Generate the Structure from the Product
Fixed templates (such as forcing "display, build, graphics" slots) fail on non-laptop products. This dynamic architecture eliminates wrong-product hallucinations (like inventing screens or viewing angles for bookshelf speakers) via three core pillars:
1. **Identity Lock**: Code confirms what the product is before writing. The model token must appear in the body data. Spoken names are built in code as Brand + Model ("the Edifier R1280T").
2. **Category Intelligence**: The AI first works out what buyers of this kind of product care about, using only the scraped data as evidence, and clusters features into meaningful benefits. The outline is built from those clusters.
3. **Grounding Gates**: Code AND the verifier reject any component, number, or claim the scraped data doesn't support.

---

## Clickable & Accurate Direct Buy Links (YouTube Description Box)
To ensure the direct buy link is clickable and 100% accurate in YouTube's description box:
1. **Zero Truncation**: Short domains (`amzn.to`, `a.co`, `amzn.eu`, `geni.us`, etc.) and full links with query parameters (`tag`, `linkCode`, `linkId`, `camp`, etc.) are preserved verbatim. Never strip query parameters from valid affiliate links.
2. **Link Isolation**: The affiliate link is placed on its own line under `🛒 Direct Buy Link (Amazon):` completely isolated from emojis, punctuation, brackets, or commas so YouTube parses it as a clickable link.
3. **Chapter Placement**: Chapters are inserted *after* the buy link block, guaranteeing that the Direct Buy Link remains cleanly at the top of the description box.

---

## Stage 0: Identity & Contamination Check (Code)
Before scraped data is passed to the AI:
- Model token (e.g. `r1280t`) extracted from title must appear in bullets or specs. If missing, flag as possible wrong data.
- Normalize screen dimensions: Convert `"15.6 in"`, `"15.6-in"`, `"15 6-in"`, `"15.6\""` to `"15.6 inch"`.
- Normalize resolution: Convert `"1920x1080"` and `"1920 x 1080"` to `"nineteen twenty by ten eighty"`.
- Clean scrape artifacts & bad decimal numbers:
  - Any spec ending in `.99` (e.g., `7.99 GB` or `7. 99 GB`): Round or convert (e.g. `7.99 → 8 GB`).
  - If a stated "maximum" value (RAM, storage) is equal to or below the installed value, or ends in `.99`, treat it as **"NOT UPGRADEABLE"** and flag as a limitation, never a feature (computing category only).
- Generate a natural spoken name (e.g., `"the Edifier R1280T"`, `"this Lenovo 15.6 inch laptop"`, `"this Govee motion sensor light"`). Never read raw Amazon titles aloud.
- **Spoken-name policy (`spokenName.ts`)**: pure part numbers (`isPurePartNumber`, e.g. "48-59-1806") are never spoken — the name falls back to Brand + category ("the Milwaukee gadget"). Dual-brand names are simplified ("Anker Soundcore 2" → "the Soundcore 2").
- Thin Scrape Guard: If body text is under 250 characters, flag for review (data grade C → `needs_review`).

---

## Stage 0.5: Fact Sheet (AI extraction + Code verification)
- Every fact carries `id`, `kind`, `text`, `quote`, `numbers[]`, `tier`. The quote must literally appear in the scraped source — verified in code, not trusted from the AI.
- Facts are tiered (T1 = identity/title, T2 = specs/bullets, T3 = reviews/absence/compat). Low tier count or < 5 verified facts → `needs_review`.
- One Fact Sheet per product (WeakMap cache), shared by long-form and shorts.

## Stage 1: Category Profile + Buyer Map (AI + Code)
- Profile V2 consumes ONLY the Fact Sheet: `product_type`, `how_it_is_used`, `components_present`, `never_mention` (≥ 8), `buyer_decision_factors` (ranked, mapped to fact ids), `vocabulary`, `primary_keyword`, `confidence`, `conflict`. `never_mention` is mirrored into `components_absent` for compatibility.
- Confidence low → `needs_review`.
- Buyer Map: 4–6 personas (`who`, `pain`, `moment`, `fact_ids`, `outcome`) + up to 2 "not for". Code drops personas whose fact ids don't exist; < 2 survivors → `needs_review`.

---

## Stage 2: Evidence Brief Prompt (AI)
Builds selling brief from scraped data and category profile:
- Clusters named dynamically from what buyers care about for THIS product type.
- Feature bank with exact numbers, evidence (`SPEC` or `REVIEW`), plain meaning, scenario, and payoff.
- Limits from reviews, specs, and absent features.
- `allowed_numbers`: every number in data that may be cited.

---

## Stage 3: Hook Tournament + Retention Outline (AI + Code)
- Six hooks per archetype (pain mirror, surprising number, outcome picture, honest question, who it's for, contrast), 1–2 sentences, ≤ 32 words, each with `fact_ids`.
- Code gates every hook (full claim gates + clickbait filter + spoken name / primary keyword in the first 2 sentences). AI judge scores survivors on stop / specificity / truth / curiosity; tie → pain mirror wins.
- Retention outline (fixed order, dynamic bodies): Hook (winner verbatim) → Promise + open loop (~35–45 w) → Is this for you (3–4 personas, ~70–100 w) → body per feature cluster (≥ 3 facts per standalone section, small clusters merged, ordered by decision-factor rank, persona callback + re-hook) → Honest limits (closes the loop, only grounded limits — never invent a weakness) → Proof (only if review/rating facts exist) → Verdict (buy-if/skip-if, channel score 7.5–9.0 framed as "my score", verbatim disclosure, single CTA).
- Code validation: section order, verdict last, loop planted + closed, fact id used at most once, ≥ 85% coverage (soft). Invalid after 2 attempts → legacy outline fallback (still fully gated downstream).

---

## Stage 4: Section Writer (AI)
Fixed universal system prompt:
- **Truth rules**: cite `fact_ids` on every factual sentence; numbers as digits with units exactly as in the fact; never mention `NEVER_MENTION` items (not even to deny them); no competitor brands/models; no invented mechanisms, comparisons, or superlatives; buyer opinions only from review facts; no personal-testing claims.
- **Selling rules**: problem → fact → payoff; speak to "you"; rotate personas; specs become outcomes; every section ends making the next feel necessary.
- **Spoken style**: 6–18 word sentences, contractions, one idea per sentence, varied openings, no more than one question per section, no headings/markdown/emojis; say the product as `SPOKEN_NAME` or "it".
- Section sees ONLY its assigned facts, personas, `NEVER_MENTION`, and the last 2 sentences of the previous section.
- Output: JSON `[{sentence, fact_ids, role}]`. Retries carry per-sentence gate feedback; hard-failed sentences are dropped (never filler); one gated bridge sentence may fill a middle gap; a section below 70% of its word floor is skipped.

---

## Stage 5: Code Gates G1–G10 + Stage 5.5 AI Verifier
After each section (and again over the whole script):
1. **G1 Component Grounding**: `CAT_TERMS` list above; reject terms absent from source data and absent list.
2. **G2 Number Grounding**: cited numbers must exist in the fact sheet (or `allowed_numbers` from the brief).
3. **G3 Price**: no price numbers, savings, or deal language; say "check the current price in the description."
4. **G4 Superlatives**: "the only / the best / the fastest" only when a fact states it.
5. **G5 Mechanism**: "this ensures / prevents / won't overheat" only when a fact states the mechanism.
6. **G6 Entities**: no competitor brands or invented model numbers.
7. **G7 Social Proof**: buyer opinions only from review facts ("buyers say/mention"); ratings only from rating facts.
8. **G8 Consistency**: a later sentence may not contradict an earlier one.
9. **G9 Repetition**: words of 6+ chars max 4 times across the script (except approved category vocabulary).
10. **G10 Banned Phrases**: see list below.
- Auto-retries (up to 3) append the per-sentence issues list; salvage drops hard-failed sentences; word floor 70%.
- **AI Verifier (V1 per section / V2 whole script)** labels every sentence SUPPORTED / FRAMING / UNSUPPORTED / CONTRADICTED. UNSUPPORTED/CONTRADICTED → one targeted rewrite (re-gated) else dropped; V2 drops the later of a contradicting/repeating pair. Verifier unavailable → fail closed.

---

## Stage 6: AI Judge Pass (fail-closed)
Strict rubric scoring (1–10 on 9 criteria): hook, self-identification, feature density, benefit translation, flow and momentum, spoken naturalness, honest balance, verdict clarity, SEO.
- Rubric gate: **average ≥ 9.0 AND every score ≥ 8** (`passed`). Rewrites the 3–5 worst lines once; the rewrite is re-gated.
- Pipeline `ready` requires: zero hard gate issues AND judge average ≥ 8.5 AND no judge error. Anything else → `needs_review`.
- Judge unparseable → fail closed (`needs_review`), never default scores.

---

## Stage 7: Speech Prep & Affiliate Disclosure
- **Verbatim Disclosure Line**:
  `"The link below is an affiliate link, so I may earn a small commission at no extra cost to you."`
- **Never claim**: `"This video is sponsored"`.
- **No price numbers**: State *"check the current price in the description."*
- **Final Sentence**: Must be the single calm, confident CTA.
- **Digits in, words out**: the writer emits digits ("3.5A", "16GB", "17.7 inches"); `speechPrep.ts` converts them to spoken words ("three point five amps", "sixteen gigabyte DDR5", "seventeen point seven inch") — one constant house rate 1.05×, no per-sentence jitter, grouped part numbers ("48-59-1806") read as ranges, pure part numbers never spoken at all.
- **Synthesis (server.ts)**: paragraph chunks via `buildSpeechChunks` (250/380/520 ms pauses), gentle −50 dB chunk-edge trim with 10 ms fades, exactly ONE `loudnorm=I=-16:TP=-1.5:LRA=9` pass on the stitched file.
- **Pronunciation workflow**: word-specific fixes live in `src/utils/scriptEngine/pronunciation.ts` + `data/pronunciation.json` (code changes go through `npm run pron:audition` to audition respellings; TTS mispronunciations get pronunciation respellings, e.g. `subbase` → `sub bass`).

---

## Banned Words & Phrases
`\b(perfect\w*|great|solid|reliable|immersive|impressive|seamless|gamechanger|powerhouse|unparalleled|revolutionary|sponsored)\b|no \w+ is perfect|what are you waiting for|in terms of|when it comes to|let's dive|in conclusion|standout feature|has you covered`

Do NOT repeat any word of 6+ chars more than 4 times across the whole script (except approved category vocabulary).
End script on single CTA sentence preceded by verbatim affiliate disclosure: *"The link below is an affiliate link, so I may earn a small commission at no extra cost to you."*

---

## Evaluation
- Fixtures live in `fixtures/*_raw.json` (scraped live with the app's own scraper via `scripts/collect_fixtures.ts`; never hand-written).
- `npm run eval:scripts` (`scripts/eval_scripts.ts`) runs every fixture through the full engine in long mode, writes `data/eval/<slug>.txt` + `<slug>.report.json`, prints a summary table (status / words / facts used / hard / soft / judge), and exits 1 if a `ready` script carries hard issues. `needs_review` is a valid fail-closed outcome, not a harness error.
