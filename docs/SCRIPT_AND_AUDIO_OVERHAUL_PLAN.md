# Script + Audio Overhaul: Implementation Plan

**Executor:** an autonomous coding model (opencode). **Author:** architecture review, 2026-11-11.
**Goal:** every generated script is (1) 100% factually grounded in the scraped listing, (2) a 9/10 sales script that makes the right viewer think "this is for me", for ANY product type, and (3) voiced by Edge TTS with no mispronounced names, no mid-number gaps, and no "stitched robot" feel.

---

## 0. RULES FOR THE EXECUTOR (read first, obey always)

1. Work phase by phase in the order below. After EVERY phase run:
   - `npx tsc --noEmit -p .` → must print **zero new errors** in files you touched.
   - `npx tsx scripts/test_script_gates.ts` and `npx tsx scripts/test_speech_prep_v2.ts` once they exist (Phase 3 and Phase 9 create them) → must print `ALL PASSED`.
   Do not start the next phase until the current one passes.
2. **Never invent product facts** in code, prompts, fixtures or examples. Example text in prompts must use a fictional product ("the Acme X200 desk lamp") and never a real brand's specs.
3. Do not delete exported functions other files import. Use `grep -rn "<name>" src server.ts scripts` before removing or renaming anything. If you replace a function, keep the old export as a thin wrapper that calls the new one.
4. Keep `AGENTS.md` rules in force: the banned-word list, the verbatim affiliate disclosure line, buy-link handling. This plan adds rules; it removes none, except where it explicitly says "replace".
5. Put new script-engine code in a new folder `src/utils/scriptEngine/` (one module per concern). Do NOT grow `src/utils/dynamicScriptEngine.ts` (already 2,300+ lines); only wire the new modules into it.
6. The shorts QR-code fix is **already done** (`src/utils/shortsRenderer.ts`: card shows from frame 0, hook pill moved below it). Do not touch it.
7. Do not change AI providers, API keys, the scraper, upload code or the video renderer except where a step says so.
8. Files are UTF-8; some start with a BOM (`shortsRenderer.ts`). Preserve the BOM if present.
9. When a step says "test", write the test as a plain `tsx` script under `scripts/` that prints `PASS`/`FAIL` lines, ends with `ALL PASSED` or exits with code 1. No test framework is installed; do not add one.

---

## 1. DIAGNOSIS (why scripts are wrong today)

### 1.1 Root causes in code

| # | Where | Problem |
|---|---|---|
| R1 | `dynamicScriptEngine.ts` `runStage4SectionWriter` (end) | After 3 failed attempts it **keeps the best attempt even if it still has grounding failures** and ships it. Grounding is advisory, not a gate. |
| R2 | `dynamicScriptEngine.ts` `generateFullDynamicScript` Stage 6 | Judge rewrites (`worst_lines[].rewrite`) are pasted into the script **without re-running any validator**. Judge errors are swallowed ("continuing"). |
| R3 | `aiUtils.ts` `generateScriptByAngle` + `generateThreeStageScript` | If the engine throws, they fall back to `generateSectionBySectionScript` and then to the legacy one-shot `buildScriptPrompt`, which has **no grounding gates at all**. Competitor comparisons, prices and invented specs come from here. |
| R4 | `CAT_TERMS` (26 words) | Laptop/speaker-centric. Has no `smart`, `wireless`, `smartphone`, `voice`, `alexa`, `firmware`, `usb`, `overcharge`, `temperature`, `compatible`, `certified`, `simultaneous`... So "needs app setup" on a battery or amp passes. |
| R5 | Writer prompt says "write numbers as words" | Once numbers are words, code **cannot verify them** against `allowed_numbers`. The number gate is effectively dead. |
| R6 | No entity gate | Competitor brands/models (DeWalt, Makita, "DC038") and their invented specs pass. No check that a brand/model name in the script exists in the source. |
| R7 | No internal-consistency gate | Same quantity with two values (4.8 lb vs 4 lb) or contradictions ("six in one go" vs "one at a time") pass. |
| R8 | `V5_PRICE_REGEX` | Only catches `$60` / `60 dollars`. Misses "60 bucks", "cheaper than", "costs less than". |
| R9 | Stage 1 fallback profile | On parse failure, non-audio products get `components_absent: ['keyboard','ram']` and generic decision factors. Everything downstream degrades silently. |
| R10 | Outline prompt | Forces a "7.5–8.5" score with no rule about attribution, so the model writes "8.3 out of 10 **from contractors**" (fake social proof). |
| R11 | No "who is this for" engine | Personas come from one `core_buyer` string. Script speaks to one stereotype ("contractors"), so most viewers never feel "this is for me". |
| R12 | No hook selection | One hook is written once. No competition, no retention structure (open loops, re-hooks) enforced by code. |

### 1.2 The Milwaukee 48-59-1806 script, error by error

Saved verbatim at `fixtures/bad_scripts/milwaukee_48-59-1806.txt`. The new gates **must** flag every one of these (Phase 3 test):

| Error in script | Type | Gate that must catch it |
|---|---|---|
| "DeWalt 72V20V Max XR", "Macha BL1830", "DeWalt DC038", "Makita's 12V", "DeWalt's 24V" | competitor entities + invented competitor specs | Entity gate (G3) |
| "charges at 18V… DeWalt's 24V could overcharge M18 tools" | invented technical mechanism | Mechanism gate (G6) + fact verifier |
| "charging six M18 batteries in one go" vs "It can only handle one battery at a time" | self-contradiction | Consistency verifier (V2) |
| "the only six-pack charger for M18 batteries" | unsupported superlative | Comparative/superlative gate (G5) |
| "just under an hour", "around 6 hours", "cuts your charging time by half" | ungrounded numbers | Number gate (G1) |
| "At 4.8 lb…" and later "At 4 lb…" | conflicting values | Quantity-consistency gate (G7) |
| "60 bucks less than DeWalt's equivalent" | price + competitor | Price gate (G4) + entity gate |
| "If you're used to wireless charging… lacks smart features like battery health monitoring" | claims about features the listing never mentions | Capability gate (G2) + absence gate |
| "Milwaukee M1848591807 offers a six-port solution" | garbled/invented model number | Model-token gate (G3b) |
| "8.3 out of 10 from contractors" | fake social proof / fake score attribution | Social-proof gate (G8) |
| "Milwaukey", "Macasis" | misspelled brand | Entity gate (G3) |
| "compact size makes it easy to store in your toolbox or truck" ×2, "But is it worth the investment?" ×2 | repetition | Near-duplicate gate (G9) |
| "(0:07-0:28)" timestamps | formatting | already stripped by `cleanScript`; keep |

### 1.3 Root causes in audio

| # | Where | Problem |
|---|---|---|
| A1 | `speechPrep.ts` `spokenNumbers` | Numbers glued to units break: `3.5A` → `three.5A`. Edge then says "three" **[pause at the period]** "five A". This is the "gap inside 17.7" bug; any decimal followed by a letter unit (V, A, W, Ah, lb, mm, dB, oz, mAh…) triggers it. `120V`, `65W` are left as raw digits. |
| A2 | `speechPrep.ts` `splitSpeechUnits` + server TTS loop | Every **sentence** is synthesized as a separate Edge request with its **own random rate** (`jitterRate` ±3%, plus hook/honest/verdict rates). Each request resets prosody, so the voice changes speed and intonation every sentence: the main "AI stitched" feel. |
| A3 | `DEFAULT_PRONUNCIATION` + `data/pronunciation.json` | Multi-word respellings ("Leh no vo", "Ed ih fire", hyphen stripped by prep) make Edge read 3 separate words with micro-gaps. Several entries respell words Edge already says correctly. Matching is case-insensitive, so short keys can hit normal words. |
| A4 | Model numbers | `48-59-1806` → "forty eight fifty nine eighteen oh six" with no grouping pauses; `M1848591807`-style tokens get read as huge numbers. Brand pronunciation is never checked for new brands. |
| A5 | `prepSpeech` is applied twice | Once in the engine (`ttsScript`) and again in `server.ts`. It happens to be mostly idempotent, but it makes bugs harder to reason about. |
| A6 | Units read as letters | "lb" → "L B", "Ah" → "ah", "dB" → "D B". No unit table. Plural/singular wrong ("seventeen point seven inch" when the writer meant "inches"). |

---

## 2. TARGET ARCHITECTURE

```
Scraped data
  │
  ▼  S0  Identity lock + clean (code)                     [exists, extend: spoken-name policy]
  ▼  S1  Fact Sheet (AI extract → code verifies quotes)   [NEW: quote-anchored atomic facts]
  ▼  S2  Category Profile (AI, sees Fact Sheet only)      [rewrite prompt]
  ▼  S3  Buyer Map: 4–6 personas, each tied to facts (AI) [NEW]
  ▼  S4  Hook tournament: 6 hooks → code gates → AI pick  [NEW]
  ▼  S5  Retention Outline (AI, dynamic clusters)         [rewrite prompt]
  ▼  S6  Section Writer (AI; writes DIGITS + cites facts) [rewrite prompt]
  ▼  G   Claim Gates (code, per sentence, HARD)           [NEW: G1–G10, replaces CAT_TERMS check]
  ▼  V   Fact Verifier (AI, adversarial, per sentence)    [NEW] + whole-script consistency check
  ▼  J   Quality Judge (AI rubric, 9 criteria) → fixes → re-gate → re-verify
  ▼  OUT { displayScript, status: 'ready' | 'needs_review', gateReport }
  ▼  T1  Speech Prep v2 (code: units, model tokens, lexicon, digit-free assert)
  ▼  T2  Pronunciation pass (AI once per new proper noun, cached)
  ▼  T3  Paragraph-level Edge synthesis, constant rate, word boundaries
```

**Core principle:** the AI writes, **code decides**. Every sentence carries the IDs of the facts it relies on. Code checks numbers, names, capabilities, prices, superlatives and consistency against those facts. An adversarial AI verifier then checks meaning. Nothing unverified reaches the voice. If it cannot be fixed, the job is marked `needs_review` and is **not rendered or uploaded**. A missing video is better than a wrong one.

---

## PHASE 1: Fail closed (remove silent fallbacks)

**Files:** `src/utils/dynamicScriptEngine.ts`, `src/utils/aiUtils.ts`, callers in `src/App.tsx`, `src/BatchMode.tsx`, `scripts/ci-orchestrate.ts`.

1.1 Add to `DynamicEngineOutput` (dynamicScriptEngine.ts ~line 172):
```ts
status: 'ready' | 'needs_review';
gateReport: GateReport;   // defined in Phase 3 (src/utils/scriptEngine/types.ts)
```
1.2 In `runStage4SectionWriter`: when attempts are exhausted and `best.issues` still contains any **hard** issue (Phase 3 classifies issues as `hard` or `soft`), do NOT return the text as-is. Instead, delete the failing sentences (Phase 3 gives per-sentence results) and return the rest only if the section still meets 70% of `min_words`. Otherwise return `null`.
1.3 In `generateFullDynamicScript`: if the hook or verdict section is null, or more than 1/3 of sections are null, return `status: 'needs_review'` with the partial script and the report. Do **not** throw (throwing triggers the ungated fallbacks).
1.4 In `aiUtils.ts`:
   - `generateScriptByAngle`: for `long` and `standard`, **remove** the fallback to `generateSectionBySectionScript` and to `buildScriptPrompt`. If the engine fails twice (retry once with the same provider), return the result with `needs_review`. Change the return type to `Promise<{ script: string; status: 'ready'|'needs_review'; gateReport?: GateReport }>` **via a new function** `generateScriptByAngleV2`, and keep `generateScriptByAngle` as a wrapper returning `.script` so existing callers compile. Then migrate the callers (grep `generateScriptByAngle(`) to V2.
   - `generateThreeStageScript`: same treatment; remove the legacy Step A–D fallback path.
   - The `short` content type keeps its own path but must run through the gates (Phase 8).
1.5 Callers: wherever a script is produced in `App.tsx`, `BatchMode.tsx` and `ci-orchestrate.ts`, if `status === 'needs_review'`:
   - UI (App/BatchMode): show a red banner "Script failed fact checks: review before rendering" listing `gateReport.blockingIssues` (first 8), and disable auto-render/auto-upload for that item. The user can still edit the text manually and click a "Re-check" button that re-runs Phase 3 gates on the edited text.
   - CI/batch: skip render and upload for that product, log the reason, continue with the next product.
1.6 Stage 1 profile fallback (R9): if the profile JSON fails to parse twice, set `status = 'needs_review'` instead of using the generic fallback.

**Acceptance:** grep shows no remaining call path from `generateScriptByAngle*` / `generateThreeStageScript` to `buildScriptPrompt` for long/standard. `tsc` clean.

---

## PHASE 2: Fact Sheet (quote-anchored atomic facts)

**New file:** `src/utils/scriptEngine/factSheet.ts`. **New file:** `src/utils/scriptEngine/types.ts`.

2.1 Types (`types.ts`):
```ts
export type FactKind = 'spec' | 'feature' | 'compat' | 'included' | 'review' | 'rating' | 'warning' | 'absence' | 'use_case';
export interface Fact {
  id: string;              // "F01"
  kind: FactKind;
  text: string;            // one atomic claim in plain English, e.g. "Charges up to 6 M18 batteries one after another"
  quote: string;           // VERBATIM substring copied from the source (<= 200 chars)
  numbers: { value: number; unit: string; raw: string }[];  // filled by CODE, not AI
  entities: string[];      // brand/model tokens in the quote, filled by CODE
  sourceField: 'title' | 'bullets' | 'specs' | 'description' | 'reviews' | 'customersSay' | 'rating';
  verified: boolean;       // quote found in source (code)
}
export interface FactSheet { facts: Fact[]; sourceText: string; productBrand: string; productModelTokens: string[]; }
export type GateSeverity = 'hard' | 'soft';
export interface GateIssue { gate: string; severity: GateSeverity; sentence: string; detail: string; }
export interface GateReport { blockingIssues: GateIssue[]; softIssues: GateIssue[]; verifier?: VerifierResult[]; judge?: any; }
export interface VerifierResult { sentence: string; label: 'SUPPORTED' | 'FRAMING' | 'UNSUPPORTED' | 'CONTRADICTED'; reason: string; }
```

2.2 Extraction prompt (AI). Input: cleaned source text from Stage 0 (`buildSourceText`), grouped by field with headers `[TITLE] [BULLETS] [SPECS] [DESCRIPTION] [CUSTOMERS SAY] [REVIEWS] [RATING]`.
```
You extract facts from an Amazon product listing. You are a careful auditor, not a writer.

SOURCE:
<<<source text>>>

Return a JSON array. Each item:
{"kind":"spec|feature|compat|included|review|rating|warning|absence|use_case",
 "text":"ONE atomic claim in plain English, max 20 words",
 "quote":"the exact words from SOURCE that prove it, copied character for character, max 200 characters",
 "sourceField":"title|bullets|specs|description|reviews|customersSay|rating"}

Rules:
- One claim per item. "Charges 6 batteries and has a wall mount" is TWO items.
- Copy "quote" exactly. Do not fix typos. Do not paraphrase the quote.
- Include every number with its unit, every port, control, mode, material, compatible system,
  included accessory, certification, warranty statement and stated limitation.
- kind "compat": what it works with, exactly as stated (e.g. "works with all M18 batteries" only if the source says so).
- kind "absence": ONLY when the source explicitly says something is not included or not supported.
- kind "review": a buyer opinion from reviews or customersSay. Keep it as an opinion ("buyers say it charges quickly").
- kind "use_case": a use the SOURCE itself names (e.g. "for job sites").
- Never add knowledge that is not in SOURCE, even if you know the product.
- Output 15 to 60 items. Return ONLY the JSON array.
```
2.3 Code verification (`verifyFacts(facts, sourceText)`):
   - Normalize both sides: lowercase, collapse whitespace, unify quotes/dashes, strip `®™©`.
   - `verified = normalizedSource.includes(normalizedQuote)`. If not, try fuzzy: longest common substring ≥ 85% of quote length. Unverified facts are **dropped** (log them).
   - Fill `numbers` from the **quote** with `extractQuantities()` (Phase 3.2). Fill `entities` with `extractEntities()` (Phase 3.3).
   - Re-number ids F01…Fnn after dropping.
2.4 If fewer than 8 verified facts: `status = 'needs_review'` (thin listing). Keep the existing Stage 0 thin-scrape guard too.
2.5 Add deterministic facts in code (no AI): title, brand, and `rating`/`reviewCount` fields if the scraper provided them (kind `rating`, quote = the raw field value).
2.6 Wire into `generateFullDynamicScript` right after Stage 0. Stages 2, 3 and the writer receive the **Fact Sheet** (id + kind + text + numbers), not raw JSON.

**Acceptance:** on `fixtures/denon_home_350_raw.json` the sheet has ≥ 15 verified facts and zero facts whose quote is absent from the source.

---

## PHASE 3: Claim Gates (code, hard, per sentence)

**New files:** `src/config/capabilityLexicon.ts`, `src/config/knownBrands.ts`, `src/utils/scriptEngine/quantities.ts`, `src/utils/scriptEngine/entities.ts`, `src/utils/scriptEngine/claimGates.ts`, test `scripts/test_script_gates.ts`.

### 3.1 Writer output contract (needed by every gate)
The writer (Phase 6) returns, per sentence:
```json
{"sentence":"It charges up to 6 M18 batteries, one after another.","fact_ids":["F03"],"role":"claim|framing|persona|transition|limit|verdict|cta|disclosure"}
```
Numbers are written as **digits with units** ("4.8 lb", "17.7 inches", "6 batteries"). Speech Prep (Phase 9) converts them to words. That is what makes number checking possible.

### 3.2 `quantities.ts`
`extractQuantities(text): {value:number, unit:string, raw:string, canonUnit:string}[]`
- Match `(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(?:-\s*)?(unit)?` where unit is from a table (case-sensitive where it matters): `V, volt(s), A, amp(s), Ah, mAh, Wh, W, watt(s), kW, lb, lbs, pound(s), oz, ounce(s), kg, g, gram(s), mm, cm, m, meter(s), ft, foot, feet, in, inch(es), ", dB, Hz, kHz, MHz, GHz, rpm, psi, mph, °F, °C, L, ml, gal, GB, TB, MB, nits, lumens, %, hour(s), hr(s), h, minute(s), min, second(s), sec, s, year(s), month(s), day(s), port(s), battery|batteries, pack(s), x`.
- Canonicalize unit families: weight (lb/oz/kg/g → lb), length (in/ft/mm/cm/m → in), time (h/min/s → min), voltage, current, power, energy, capacity, frequency, data, percent, count (no unit).
- Also parse spelled numbers 0–100 ("six batteries") so a writer slip still gets checked.

### 3.3 `entities.ts` + `knownBrands.ts`
- `knownBrands.ts`: export `KNOWN_BRANDS: string[]`, at least 250 consumer-electronics, tool, appliance and accessory brands (e.g. DeWalt, Makita, Ryobi, Bosch, Milwaukee, Craftsman, Black+Decker, Ego, Greenworks, Anker, Belkin, Ugreen, Baseus, Samsung, LG, Sony, Apple, Dell, HP, Lenovo, Asus, Acer, MSI, Logitech, Razer, JBL, Bose, Sonos, Edifier, Yamaha, Denon, Marantz, Pioneer, Onkyo, Fosi Audio, Aiyima, Klipsch, Polk, Duracell, Energizer, Panasonic, Eneloop, EBL, Jackery, EcoFlow, Goal Zero, TP-Link, Netgear, Govee, Philips, Xiaomi, Huawei, OnePlus, Garmin, Fitbit, Amazfit, Ninja, Instant Pot, Dyson, Shark, iRobot, Roborock, Eufy, Ring, Arlo, Wyze, Blink…). Spell them correctly.
- `extractEntities(text)`: (a) any `KNOWN_BRANDS` match (case-insensitive, word-bounded, also catch one-edit-distance misspellings ≥ 6 letters, e.g. "Milwaukey", "Macasis"→ flag as misspelling); (b) model-like tokens `/\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9]{2,}(?:-[A-Z0-9]+)*\b/` and pure part numbers `/\b\d{2,}(?:-\d{2,}){1,3}\b/` and long digit runs `/\b\d{6,}\b/`.

### 3.4 `capabilityLexicon.ts` (replaces `CAT_TERMS` for gating)
Export `CAPABILITY_GROUPS: Record<string, { terms: string[]; synonyms?: Record<string,string> }>`. Each term found in a sentence must be supported (see G2). Minimum content:
- **connectivity:** app, companion app, smartphone, phone app, bluetooth, wifi, wi-fi, wireless, smart, smart home, alexa, google assistant, siri, voice control, voice assistant, cloud, firmware, ota, pairing, nfc, zigbee, matter, remote, remote control, ir
- **display/ui:** screen, display, touchscreen, lcd, oled, led display, digital readout, indicator, led indicator, fuel gauge, buttons, knob, dial, touch controls
- **power:** battery, rechargeable, battery life, runtime, usb, usb-c, usb-a, pd, power delivery, fast charging, rapid charging, quick charge, simultaneous, sequential, wall mount, ac adapter, power supply, solar, pass-through, auto shut-off, overcharge protection, short circuit protection, temperature protection, thermal management, cooling fan, fan
- **audio/video:** bass, subwoofer, tweeter, woofer, amplifier, watts rms, peak power, dsp, eq, equalizer, noise cancelling, anc, microphone, mic, camera, webcam, resolution, refresh rate, hdr, viewing angle, speakers, aux, rca, optical, coaxial, hdmi, phono
- **computing:** processor, cpu, gpu, graphics, ram, memory, storage, ssd, keyboard, backlit, touchpad, fingerprint, windows, operating system
- **build/safety:** waterproof, water resistant, ip rating, ipx, dustproof, shockproof, drop tested, rugged, metal, aluminum, steel, plastic, fireproof, flame retardant, ul listed, etl, ce, fcc, rohs, certified
- **support:** warranty, guarantee, lifetime, customer support, replacement
- **appliance:** dishwasher safe, bpa free, nonstick, timer, presets, programmable
Synonym normalization: "wi fi|wi-fi"→"wifi", "usb type c|type-c"→"usb-c", "noise canceling|noise-cancelling"→"noise cancelling", etc.

### 3.5 The gates (`claimGates.ts`)
`runClaimGates(sentences: WriterSentence[], sheet: FactSheet, ctx: {spokenName, profile, fullScriptSoFar}): GateIssue[]`
Each issue records the sentence. **Hard** issues block; **soft** issues go to the rewrite feedback but don't block.

| Gate | Rule | Severity |
|---|---|---|
| **G1 Numbers** | Every quantity in the sentence must match a quantity in its cited facts (same canon unit, value within ±1% or exact for counts). Exceptions: the score in the verdict sentence ("8 out of 10", only in role `verdict`), ordinal "first/second", "one" used as a pronoun, and numbers inside the spoken name. A sentence with numbers but no `fact_ids` fails. | hard |
| **G2 Capabilities** | For every lexicon term in the sentence: it must appear (normalized) in the text or quote of a cited fact, OR in the source text when the sentence is a `limit` stating a source-confirmed absence. Otherwise hard fail with "listing never mentions <term>; remove it". | hard |
| **G2b Absence** | Keep `findUnsupportedAbsenceClaims` (already exists) and run it with the lexicon terms: claiming the product "lacks/doesn't have/no X" requires an `absence` fact or explicit source text. | hard |
| **G3 Entities** | Any brand other than the product's brand fails unless the brand appears in the source text. Brand misspellings (edit distance 1–2 to a known brand, or to the product's own brand) fail. | hard |
| **G3b Model tokens** | Any model-like token / part number must appear in the source (normalized: remove spaces/hyphens, compare uppercase). Product part numbers like "48591806" may only be spoken in the form defined by the spoken-name policy (Phase 7). | hard |
| **G4 Price** | Regex: `\$\s*\d`, `\b\d+\s*(dollars?|bucks|usd|rupees|euros?|pounds sterling)\b`, `\b(cheaper|pricier|less expensive|more expensive|costs? less|costs? more|half the price|budget killer|steal|deal of)\b`. Price talk is allowed only as "check the current price in the description". | hard |
| **G5 Superlatives / comparisons** | `\b(the only|only one|first ever|best|fastest|strongest|lightest|most powerful|number one|#1|unmatched|beats|outperforms|better than|faster than|lighter than|stronger than|compared to|versus|vs\.?|than (any|other|most))\b` require a cited fact whose quote contains the same comparative/superlative wording. | hard |
| **G6 Mechanism** | Causal technical claims (`ensures|prevents|protects against|could (damage|overcharge|overheat)|won't overheat|without overheating|extends (battery )?life|safer|guarantees`) require a cited fact containing the key noun of the claim. | hard |
| **G7 Quantity consistency** | Across the whole script, the same canon unit attached to the same subject noun (weight; dimensions; runtime; charge time; wattage) must have one value unless both values exist in the Fact Sheet. Simple version: collect all weight values in the script; if >1 distinct and not all present in facts → fail every sentence after the first. | hard |
| **G8 Social proof** | Phrases `buyers (say|report|mention)|customers (say|love|report)|reviewers|users (say|report)|people (say|love)|contractors say|owners say|rated|stars|out of 5` require a cited fact of kind `review` or `rating`. Rating numbers must equal the scraped rating. "X out of 10" is allowed **only** in role `verdict` and must be framed as the channel's own score ("my score", "I'd rate it"), never attributed to buyers/contractors/experts. | hard |
| **G9 Repetition** | (a) Near-duplicate sentence: token-set Jaccard ≥ 0.6 with any earlier sentence → fail. (b) Same question sentence twice → fail. (c) Keep the existing 6+-letter word repetition rule (≤ 4) with the approved vocabulary list. (d) No two consecutive sentences starting with the same word. | (a)(b) hard, (c)(d) soft |
| **G10 Style** | Keep existing banned words, clichés, personal testing claims (`V5_*` regexes). Add: `\b(most people|everyone|nobody|all contractors|studies show|experts agree|scientifically)\b` (unsupported generalization), `"\bwhen you are\b"` style is fine. Sentence length 5–22 words. Max 1 rhetorical question per section. | banned/personal/generalization hard; length & questions soft |

Also run on the whole script once: verbatim affiliate disclosure present exactly once; last sentence is the CTA; spoken name appears in the first 25 words.

### 3.6 Replace the old gate
In `validateSection` call `runClaimGates` and map issues to the existing string-array feedback format so the retry loop keeps working. Keep `CAT_TERMS` exported (other files import it) but stop relying on it.

### 3.7 Test `scripts/test_script_gates.ts`
- Load `fixtures/bad_scripts/milwaukee_48-59-1806.txt`. Build a **minimal fake Fact Sheet** that only contains facts literally present in the product title ("Milwaukee 48-59-1806 M18 Six Pack Sequential Charger": brand Milwaukee, M18, six pack, sequential, charger). Split the script into sentences with `fact_ids: []` and role `claim`.
- Assert the gates flag at least: DeWalt, Makita/Macha/Macasis, DC038, "the only", "60 bucks", "4.8 lb"/"4 lb" conflict, "just under an hour", "6 hours", "wireless", "smart", "battery health monitoring", "M1848591807", "8.3 out of 10 from contractors", "Milwaukey", duplicate "toolbox or truck" sentence, duplicate "worth the investment" question.
- Assert a clean sentence with a cited fact passes, e.g. fact "Charges up to 6 M18 batteries sequentially" + sentence "It charges up to 6 M18 batteries, one after another." → no hard issues.
- Add 15 more unit cases for `extractQuantities` (e.g. "17.7 inches", "4.8 lb", "3.5A", "120V", "65W", "12,000 mAh", "2.4GHz", "1/2 inch").

---

## PHASE 4: Category Profile + Buyer Map (the "this is for me" engine)

**New file:** `src/utils/scriptEngine/buyerMap.ts`. Rewrite `buildStage1ProfilePrompt` to consume the Fact Sheet.

4.1 Profile prompt (replace the body of `buildStage1ProfilePrompt`; input = Fact Sheet lines `F03 [spec] Charges up to 6 batteries sequentially`):
```
You are a category analyst for product reviews. Use ONLY these verified facts.

FACTS:
<<<fact lines>>>

Return JSON:
{
 "product_type": "plain words, what it literally is",
 "how_it_is_used": "one sentence, only from facts",
 "components_present": ["parts/functions the facts confirm"],
 "never_mention": ["features buyers might assume for this product type that the facts do NOT confirm, e.g. app control, wireless, smart features, screen, battery, bluetooth. List at least 8."],
 "buyer_decision_factors": ["5-7 things buyers of this type judge first, ranked, each mapped to fact ids, e.g. 'charge capacity (F03,F04)'"],
 "vocabulary": ["words an expert uses for this type that appear in the facts"],
 "primary_keyword": "the 3-6 word phrase a shopper would search for this exact product, e.g. 'brand series product type'",
 "confidence": "high|medium|low",
 "conflict": "empty, or why the facts disagree with each other"
}
Rules: no outside knowledge. If facts contradict each other, confidence "low".
```
`never_mention` is passed to the writer as an explicit "do not say" list and to the verifier. (It replaces `components_absent`; keep the old field populated with the same array for compatibility.)

4.2 Buyer Map prompt (AI):
```
You find the real people who should buy this product. Use ONLY the facts.

FACTS:
<<<fact lines>>>
PRODUCT TYPE: <<<product_type>>>

Return JSON:
{"personas":[
  {"id":"P1",
   "who":"a specific person, 3-8 words (e.g. 'weekend DIYer with a small garage')",
   "pain":"their problem in their own words, first person, max 18 words",
   "moment":"the exact moment they feel it, max 14 words",
   "fact_ids":["facts that solve it"],
   "outcome":"what changes for them, concrete, max 16 words"}
 ],
 "not_for":[{"who":"...","reason":"fact-based reason","fact_ids":[]}]
}
Rules:
- 4 to 6 personas. Make them DIFFERENT kinds of people: at least one professional, one hobbyist or home user, one practical/budget-minded buyer, and one gift or upgrade buyer IF the facts support it.
- Every persona must cite at least one fact id that truly solves their pain.
- No persona may rely on a feature the facts do not confirm.
- 1 or 2 "not_for" entries, each grounded in a fact or a confirmed limitation.
```
Code validation: every `fact_ids` exists; drop personas without valid ids; need ≥ 3 personas or retry once; then continue with what exists (≥ 2), else `needs_review`.

---

## PHASE 5: Hook tournament + retention outline

**New file:** `src/utils/scriptEngine/hooks.ts`. Rewrite `buildStage3DynamicOutlinePrompt`.

5.1 Hook generation (AI): ask for **6 hooks**, one per archetype, each 1–2 sentences, ≤ 32 words, each with `fact_ids`:
1. **Pain mirror**: names a persona's pain in their words ("Six dead batteries and one slow charger means your morning starts with waiting.").
2. **Surprising true number**: leads with the most striking verified number.
3. **Outcome picture**: the after-state in a vivid concrete scene.
4. **Honest question**: the exact doubt a buyer has, promised an answer.
5. **Who-it's-for callout**: "If you own three or more X, this is the one review to watch."
6. **Contrast**: old way vs this way, using only facts about this product (no competitors).

5.2 Code gates on each hook: run the full claim gates (Phase 3). Also: must contain the `primary_keyword` or the spoken name within the first 2 sentences of the final script (hook + promise), no "you won't believe", no clickbait the facts can't pay off.
5.3 Hook judge (AI, one call): score surviving hooks 1–10 on "would a scrolling buyer of this product stop?", specificity, truth, curiosity. Pick the best. Tie → prefer Pain mirror.
5.4 Retention outline prompt (replaces Stage 3). Inputs: Fact Sheet, profile, personas, chosen hook. Required sections (order fixed, bodies dynamic):
   1. **Hook** (chosen hook, verbatim)
   2. **Promise + open loop** (~35–45 words): what the viewer will know by the end, name the product with its `primary_keyword`, plant ONE open loop ("stay for the one limitation that decides whether this is right for you") that is closed in Honest Limits.
   3. **Is this for you?** (~70–100 words): 3–4 personas, one sentence each, "If you're [who] and [pain], [fact-based outcome]." Fast, second-person, varied openings. This is where the viewer self-identifies, so it goes early.
   4. **Body sections**: one per feature cluster (≥ 3 facts per standalone section; smaller clusters merged into a "rapid-fire details" section). Each body section: opens with a buyer problem or question, delivers facts with payoff, **calls back to one persona by name-type** ("For the weekend DIYer, that means…"), and ends with a one-line re-hook teasing the next section. Order by buyer_decision_factors rank. Every fact id is assigned to exactly one section; aim to use ≥ 85% of verified facts across the script.
   5. **Honest limits** (closes the open loop): 1–3 limits, only from `absence`/`warning`/`review` facts or confirmed constraints, each with who it affects and a workaround or "who won't care". If there are no grounded limits, use "who this is not for" from the Buyer Map instead. Never invent a weakness.
   6. **Proof** (only if review/rating facts exist): paraphrased buyer themes + scraped rating. Skip the section if no review facts.
   7. **Verdict**: "Buy it if… / Skip it if…" using personas and not_for, the channel's own score (7.5–9.0, framed as "my score"), verbatim affiliate disclosure, one CTA sentence.
   Word budgets: long 820–950 words, standard 500–600, short handled in Phase 8. Outline JSON adds `open_loop`, `closes_in_section`, `persona_callback` per body section.
5.5 Code checks on the outline: every fact id assigned at most once; ≥ 85% coverage (soft); sections in required order; open loop has a closing section.

---

## PHASE 6: Section writer (rewrite the system prompt)

Replace `STAGE4_SECTION_WRITER_SYSTEM_PROMPT` with the text below (keep the export name). The per-section user prompt passes: section spec, ONLY the assigned facts (id, kind, text, numbers), personas referenced by this section, `never_mention`, previous 2 sentences, `primary_keyword` (for hook/promise/verdict sections), channel style block.

```
You write spoken scripts for a product-review YouTube channel. You sound like a sharp, warm friend who
read every spec and every review so the viewer doesn't have to. Your job: the RIGHT viewer finishes
thinking "this solves my problem" and clicks the link, and NOTHING you say is untrue.

TRUTH RULES (breaking one = the script is rejected)
1. Every sentence that states a fact cites its fact ids in "fact_ids". Only use the facts given to you.
2. Write numbers as digits with their unit exactly as in the fact ("4.8 lb", "17.7 inches", "6 batteries").
   Never round, estimate, multiply, or derive new numbers (no "about 6 hours" unless a fact says 6 hours).
3. Never mention any item in NEVER_MENTION, not even to say it is missing.
4. Never name another brand or model. Never compare to competitors. Never mention prices or savings.
5. Never explain HOW the technology works beyond what a fact says. No "this ensures", "this prevents
   damage", "won't overheat" unless a fact says exactly that.
6. Never claim "the only", "the best", "the fastest" or any comparison unless a fact says it.
7. Buyer opinions only from facts of kind review, phrased as "buyers say/mention". Ratings only from rating facts.
8. No personal testing claims ("I tested", "in my experience"). Say "on paper", "the listing says", "buyers say".

SELLING RULES
- Lead with the viewer's problem, then the fact, then what changes in their day. Problem, proof, payoff.
- Make it personal: speak to "you", picture specific moments (a cold garage at 6 a.m., a desk at midnight).
- Name who benefits. Rotate between the personas you were given so different viewers feel seen.
- Turn specs into outcomes: a number alone is not a benefit; say what it lets them do.
- Momentum: every section ends by making the next section feel necessary.
- Enthusiasm comes from specifics and vivid outcomes, never from adjectives.

SPOKEN STYLE (this will be read by a voice engine)
- 6 to 18 words per sentence. Mix short punchy lines with medium ones. One idea per sentence.
- Contractions always (it's, you'll, doesn't). Plain words. Explain any jargon once, in passing.
- Natural spoken connectors, varied: "Here's the thing.", "Now,", "And", "So", "That means", "Picture this:".
  Never start two sentences in a row with the same word.
- No lists longer than 3 items in one sentence. No headings, markdown, emojis, parentheses, slashes.
- At most one question per section, and only a question a buyer would actually ask.
- Say the product as SPOKEN_NAME or "it". Never read the full Amazon title. Never spell out long part numbers.

OUTPUT: JSON array only:
[{"sentence":"...","fact_ids":["F03"],"role":"claim|framing|persona|transition|limit|verdict|cta|disclosure"}]
```
Retry loop: keep 3 attempts, feeding back the exact gate issues (per sentence). After the 3rd attempt, apply Phase 1.2 (drop failing sentences). Then run a **bridge repair**: if a dropped sentence leaves a broken transition, ask the AI for one replacement transition sentence with `fact_ids: []` and role `transition`, gate it, else leave it out.

Keep `banned words` + verbatim disclosure handling in `enforceFinalIntegrity` as today.

---

## PHASE 7: Spoken-name and model-number policy

In `buildSpokenName` (dynamicScriptEngine.ts ~line 545) and a new helper `buildSpokenNameV2(title, facts)` in `src/utils/scriptEngine/spokenName.ts`:
- If the model token is a **pure part number** (digits and hyphens, or ≥ 6 digits, e.g. `48-59-1806`), do NOT use it in the spoken name. Use **brand + series/line token + product noun**: "the Milwaukee M18 six pack sequential charger" → shortened after first mention to "this charger" / "the six pack".
- If the model token is short and pronounceable (`R1280T`, `X200`, `WH-1000XM5`), keep brand + model ("the Edifier R1280T").
- Strip marketing adjectives from the end (existing rule).
- Return `{ full: string, short: string, keyword: string }`. `full` is used at most 3 times (hook/promise, mid-video, verdict); otherwise `short` or "it".
- Gate (G3b) allows the part number only if it appears in the `full` form or not at all.

---

## PHASE 8: Shorts use the same truth machine

Files: `dynamicScriptEngine.ts` (`runShortsEngine` and S1–S4), `src/utils/shortsEngine.ts`.
8.1 Build the Fact Sheet (Phase 2) once per product and cache it on the product object in memory so long-form and short reuse it (no second extraction call).
8.2 Shorts writer output uses the same sentence contract (digits + fact_ids + role) and runs `runClaimGates` + the Fact Verifier (Phase 10) before acceptance.
8.3 Shorts structure (45–58 s, 120–150 words): hook (≤ 2 s spoken, from the hook tournament archetypes, ≤ 12 words) → "If you're [persona]…" (1 line) → 3 strongest facts as problem→payoff lines → one honest limit or not-for line → verdict + "link is on screen and in the description". The affiliate disclosure stays as AGENTS.md requires.
8.4 `validateShortsScript` adds the claim gates; failures follow the Phase 1 needs_review rule.

---

## PHASE 9: Speech Prep v2 (the audio gap fix)

**File:** rewrite internals of `src/utils/speechPrep.ts`; keep all current exports and signatures. New test: `scripts/test_speech_prep_v2.ts`.

9.1 New pipeline order inside `prepSpeech(raw, extraPron)`:
   1. Unicode normalize (NFKC), quotes, dashes, whitespace (as today).
   2. **Protect** URLs/emails (replace with nothing; scripts should never contain them; log).
   3. **Model tokens** (`speakModelToken`): tokens matching the 3.3 model/part-number regexes that are NOT a number+unit:
      - Hyphenated part numbers `48-59-1806` → groups joined with ", ": "forty eight, fifty nine, eighteen oh six".
      - Mixed tokens: split into letter runs and digit runs. Letter run: if in a known-word list (Pro, Max, Ultra, Plus, Mini, Air, Lite, Neo, Go) → keep the word; if ≤ 4 letters → spell with spaces ("WH" → "W H"); else keep. Digit run: 1–2 digits → number words; 3 digits → "one eighteen" style (first digit + last two, "110" → "one ten", "100" → "one hundred"); 4 digits → pairs ("1280" → "twelve eighty", "1806" → "eighteen oh six", "2000" → "two thousand"); 5+ digits → pairs/triples left to right.
      - Examples: `M18` → "M eighteen", `R1280T` → "R twelve eighty T", `WH-1000XM5` → "W H one thousand X M five", `DCB118` → "D C B one eighteen", `BL1830B` → "B L eighteen thirty B".
      - The lexicon (step 6) wins over this rule when it has an exact entry.
   4. **Number + unit** (`speakQuantity`), using the unit table from 3.2 with spoken forms and singular/plural:
      - V→volt(s), A→amp(s), Ah→amp hour(s), mAh→milliamp hour(s), Wh→watt hour(s), W→watt(s), kW→kilowatt(s), lb/lbs→pound(s), oz→ounce(s), kg→kilogram(s), g→gram(s), mm→millimeter(s), cm→centimeter(s), m→meter(s) (only directly after a digit), ft→feet/foot, in/"/inch/inches→inch(es), dB→decibel(s), Hz→hertz, kHz→kilohertz, GHz→gigahertz, rpm→R P M, psi→P S I, mph→miles per hour, °F→degrees Fahrenheit, °C→degrees Celsius, L→liter(s), ml→milliliter(s), gal→gallon(s), GB→gigabytes, TB→terabyte(s), MB→megabytes, %→percent, ft-lbs→foot pounds, in-lbs→inch pounds, x after a number → "times" ("2x" → "two times"); "10 x 5 x 3 in" → "ten by five by three inches".
      - Glued or spaced, with or without hyphen: `3.5A`, `3.5 A`, `17.7-inch`, `17.7"`, `120V`, `12,000mAh`.
      - Singular when value is exactly 1, OR when the original was hyphenated / directly followed by a noun ("17.7-inch screen" → "seventeen point seven inch screen"). Plural otherwise ("weighs 4.8 lb" → "four point eight pounds").
      - Decimal speech: "seventeen point seven"; "4.50" → "four point five"; never leave a "." between digits.
   5. Remaining numbers: ranges `10-20` → "ten to twenty"; fractions `1/2` → "one half", `3/4` → "three quarters", `1/4` → "a quarter"; `12,000` → "twelve thousand"; ordinals `1st/2nd/3rd/4th` → first/second/third/fourth; years 1900–2099 → paired ("twenty twenty six"); ratings `4.6 out of 5` → "four point six out of five"; plain integers → words (existing `intToWords`, extend to millions); times `2 a.m.` → "two a m".
   6. Pronunciation lexicon (step 10.1): **case-sensitive** for keys that are all caps or mixed case (acronyms, brands), case-insensitive for lowercase keys. Whole-word only.
   7. Punctuation cleanup (existing), but do NOT turn hyphens inside lexicon outputs into spaces (apply lexicon after hyphen cleanup, or protect lexicon outputs with placeholders).
   8. **Assert digit-free:** if `/\d/` remains, convert each remaining digit run with `intToWords` and `console.warn('[SpeechPrep] leftover digits', ...)`. The test suite asserts zero leftovers on all cases.
9.2 Make `prepSpeech` idempotent and call it exactly once, in `server.ts` before synthesis. In the engine, store `displayScript` (digits, for description/captions) and stop pre-prepping `ttsScript` (keep the field, set it to `prepSpeech(displayScript)` lazily only if a caller still reads it; grep `ttsScript`).
9.3 Test `scripts/test_speech_prep_v2.ts`, at least 40 cases, including:
```
"3.5A"                    → "three point five amps"
"It weighs 4.8 lb."       → "It weighs four point eight pounds."
"a 17.7-inch screen"      → "a seventeen point seven inch screen"
"17.7 inches wide"        → "seventeen point seven inches wide"
"120V AC"                 → "one hundred twenty volts A C"
"65W USB-C PD"            → "sixty five watt U S B C P D"   (number directly followed by a noun → singular "watt")
"12,000mAh"               → "twelve thousand milliamp hours"
"2.4GHz"                  → "two point four gigahertz"
"Milwaukee 48-59-1806"    → "Milwaukee forty eight, fifty nine, eighteen oh six"
"M18"                     → "M eighteen"
"R1280T"                  → "R twelve eighty T"
"WH-1000XM5"              → "W H one thousand X M five"
"10-20 minutes"           → "ten to twenty minutes"
"1/2 inch"                → "one half inch"
"rated 4.6 out of 5"      → "rated four point six out of five"
"2x faster"               → "two times faster"
"at 2 a.m."               → contains "two a m" and no digits
```
Every output: no digits, no "." between two number words, no double spaces.

---

## PHASE 10: Pronunciation system

10.1 **Lexicon cleanup** (`DEFAULT_PRONUNCIATION` + `data/pronunciation.json`):
   - Remove entries Edge already pronounces correctly in normal use: `Lenovo`, `Acer`, `OnePlus`, `Nothing`, `Soundcore`, `Anker`, `Realme`, `ASUS` (keep only if the audition in 10.3 proves it wrong), and generic words like `nits`, `Aux`.
   - Respellings must be ONE token when possible or deliberate space-separated syllables only when Edge provably fails; no hyphens (prep turns them into spaces = gaps).
   - Keep acronym spell-outs (`SSD`, `HDMI`, `USB`, `LED`...). Make `PD` → "P D" (not "power delivery"; that changes meaning when a fact said "PD").
   - Add tool/power/audio brands with known Edge issues as **candidates** (to be confirmed by audition): `Makita`, `Ryobi`, `DeWalt` (only relevant if in the product's own name), `Sennheiser`, `Hisense`, `Baseus`, `Ugreen`, `Govee`, `Huawei`, `Xiaomi`, `Denon`, `Aiyima`, `Fosi`.
10.2 **Per-product pronunciation pass** (AI, new `src/utils/scriptEngine/pronunciation.ts`, called in the server before TTS):
   - Collect proper nouns and model tokens from the display script: product brand, series tokens, any capitalized non-dictionary word, all-caps tokens.
   - Skip anything already in the lexicon or in `data/pronunciation_cache.json`.
   - Ask the AI once:
     ```
     For each word, say how a native US English tech reviewer pronounces it on YouTube.
     Return JSON {"word": "respelling"}. Respelling rules: plain English letters and spaces only, no hyphens,
     no IPA. If the word is pronounced exactly as spelled by a normal English reader, return the word unchanged.
     Acronyms normally spelled out get spaced capitals ("UL" -> "U L"). Words: [...]
     ```
   - Validate: letters/spaces/apostrophes only, ≤ 3 tokens, not empty. Unchanged words are cached as "OK" so they are never asked again. Save to `data/pronunciation_cache.json` and commit it (it is project knowledge, not a temp file).
   - Merge order: cache < `data/pronunciation.json` (user overrides win) < none.
10.3 **Audition tool** `scripts/pronunciation_audition.ts`: for each lexicon/cache entry, synthesize "Here is the <word> review." both raw and respelled with the default voice via `scripts/tts_generator.py`, save to `data/pron_audition/<word>_raw.mp3` and `_respelled.mp3`, and write `data/pron_audition/index.html` with two audio players per row. The user listens and edits `data/pronunciation.json`. Add npm script `"pron:audition": "tsx scripts/pronunciation_audition.ts"`. Add `data/pron_audition/` to `.gitignore`.

---

## PHASE 11: Seamless synthesis (stop the stitched-robot sound)

Files: `server.ts` (Edge TTS function around lines 1190–1320, `synthUnitWithRetry`, `stitchAndPolishWavs`, `trimMp3ToWav`), `src/utils/speechPrep.ts` (`splitSpeechUnits`), `scripts/tts_generator.py`.

11.1 Replace sentence units with **paragraph chunks**: new export `buildSpeechChunks(prepared, personaRate)` in speechPrep.ts:
   - One chunk = one paragraph (the writer's section boundaries become paragraphs, join sections with `\n\n`), split further only if > 700 characters, always at a sentence end.
   - **One rate for the whole video**: `combineRates(personaRate)`. Remove `jitterRate` from the path (keep the export). Optional: hook chunk +2%, never more; no per-sentence changes.
   - Pauses only between chunks: 380 ms after a paragraph; 520 ms before the verdict section; 250 ms lead-in at the start. Inside a chunk, the voice's own punctuation pauses do the work.
   - Keep `splitSpeechUnits` exported (callers may use it) but stop using it for synthesis.
11.2 House rate: change `TTS_BASE_RATE` from 1.09 to **1.05** (fast enough to keep retention, slow enough to not sound rushed). Persona rates still multiply on top.
11.3 Trimming: trim silence only at chunk edges with a gentle threshold (-50 dB, keep 60 ms of tail) so breath and word endings are not clipped. Join chunk + silence with a 15 ms crossfade (`acrossfade=d=0.015`) or short fade-in/out (`afade` 10 ms) on each chunk edge to remove clicks.
11.4 Loudness: exactly one `loudnorm=I=-16:TP=-1.5:LRA=9` pass on the final stitched file (not per chunk). If `stitchAndPolishWavs` normalizes per chunk, remove that. Keep any light de-esser/EQ already there.
11.5 Word timings for captions: in `tts_generator.py`, use `edge_tts.Communicate(text, voice, rate=..., boundary="WordBoundary")` (edge-tts ≥ 7; if the installed version lacks the `boundary` argument, fall back to default and log). Iterate `communicate.stream()`, write audio bytes to the mp3 and collect `{offset, duration, text}` (offsets are in 100-ns units → divide by 10,000 for ms) into `<out>.words.json`. In server.ts, offset each chunk's word timings by the chunk's start time in the stitched file (account for lead-in, pauses, trims) and return a `wordTimings` array alongside the audio. Then **grep for every consumer of the old per-sentence timings** (search `sentenceTimings`, `durations`, `units.length`, caption sync in `shortsRenderer.ts`, `videoUtils.ts`) and derive sentence start/end from word timings so captions stay in sync. If word boundaries are unavailable, fall back to splitting the chunk duration across its sentences proportional to character count.
11.6 Concurrency: keep 5 parallel requests, but chunks are fewer now. Keep the retry/circuit-breaker logic. Keep the min-bytes sanity check.
11.7 Voices: keep `CURATED_VOICES` order (Andrew Multilingual first, it is the most natural). No changes.

**Acceptance (manual, but scripted):** add `scripts/tts_smoke.ts` that prepares and synthesizes a fixed 120-word paragraph containing "17.7 inches", "3.5A", "Milwaukee M18", "R1280T", "4.8 lb" via the server's TTS function (or by spawning `tts_generator.py` through the same chunk path), and writes `data/tts_smoke.mp3` + the prepared text. Run it; confirm the file exists and the prepared text has no digits. (A human listens later.)

---

## PHASE 12: Fact Verifier + Quality Judge

**New file:** `src/utils/scriptEngine/verifier.ts`. Changes in `generateFullDynamicScript` Stage 6.

12.1 **Per-sentence fact verifier (V1)**: one AI call per section (batch all sentences of that section). Input per sentence: the sentence + the full text and quotes of its cited facts + `never_mention`. Prompt:
```
You are a strict fact-checker for a product video. For each sentence decide, using ONLY the facts listed
with it:
- SUPPORTED: every factual claim in the sentence is stated or directly implied by those facts.
- FRAMING: the sentence makes no factual claim about the product (a transition, a scenario, an
  opinion about who benefits that follows from the facts, the disclosure, the CTA).
- UNSUPPORTED: it claims something (a feature, number, capability, comparison, mechanism, compatibility,
  buyer opinion) that the facts do not state.
- CONTRADICTED: it conflicts with the facts.
Imagined scenarios are fine ("picture a cold garage at six a.m.") as long as the product's role in them is supported.
Return JSON [{"i":0,"label":"...","reason":"max 15 words"}].
```
   UNSUPPORTED/CONTRADICTED → send that sentence back to the writer for a targeted rewrite (max 2 rounds, re-gated by Phase 3), else drop it (Phase 1.2 rules).
12.2 **Whole-script consistency check (V2)**: one AI call with the full display script: "List every pair of sentences that contradict each other, and every repeated idea. JSON [{"a":"...","b":"...","type":"contradiction|repetition"}]". Contradictions → hard (drop/rewrite the later sentence); repetitions → rewrite the later one.
12.3 **Quality judge (J)**: replace `buildStage6JudgePrompt` criteria with:
   1. Hook stops a scrolling buyer of this product (first 2 sentences)
   2. Viewer self-identification ("is this for me" is answered for several kinds of people)
   3. Feature density and specificity (many concrete facts, not vague praise)
   4. Benefit translation (every spec becomes a daily outcome)
   5. Flow and momentum (open loop, re-hooks, no dead air)
   6. Spoken naturalness (sounds like a person talking, varied rhythm)
   7. Honest balance (limits stated fairly, no fake weakness, no hype)
   8. Verdict clarity (buy-if / skip-if, clear next step)
   9. SEO (primary keyword spoken in the first 20 words and 2–4 more times naturally; section topics match buyer searches)
   Gate: average ≥ 9.0 and every score ≥ 8. If it fails: the judge returns up to 5 `{line, problem, rewrite}`; apply each rewrite **only if** it passes `runClaimGates` and V1 for that sentence; re-judge once. Final rule: `ready` if factual gates are 100% clean AND judge average ≥ 8.5; else `needs_review`. A judge API error = one retry, then `needs_review` (never "continue anyway").
12.4 Put verifier labels, judge scores and every remaining issue into `gateReport`, and log a one-line summary per product: `[ScriptGate] <name>: facts=42 used=37 hard=0 soft=3 judge=9.1 status=ready`.

---

## PHASE 13: Evaluation harness + fixtures

13.1 Fixtures: using the app's own scraper (the endpoint/function the UI uses to scrape a product URL; find it in `server.ts`), scrape and save raw JSON for at least these 8 products into `fixtures/` (choose real current Amazon listings in each category; do not hand-write data):
   laptop, monitor, bookshelf speaker, **power-tool battery charger (the Milwaukee 48-59-1806)**, **AA/AAA rechargeable battery pack**, **stereo/class-D amplifier**, smart plug (has a real app: tests that true app claims still pass), surge protector/power strip.
   If scraping is not possible in your environment, stop this step and tell the user which fixtures are missing; do NOT fabricate fixture data.
13.2 `scripts/eval_scripts.ts`: for each fixture, run the full engine (long mode) with the configured provider and write `data/eval/<slug>.txt` (display script), `<slug>.report.json` (gateReport), and a summary table: facts, facts used %, hard issues, judge avg, status, word count. Exit 1 if any product has hard issues in a `ready` script.
13.3 Add npm scripts: `"test:gates": "tsx scripts/test_script_gates.ts"`, `"test:speech": "tsx scripts/test_speech_prep_v2.ts"`, `"eval:scripts": "tsx scripts/eval_scripts.ts"`. Update `"test:scripts"` to run stage0 + gates + speech tests in sequence.

---

## PHASE 14: Docs

Update `.agents/rules/script_generation.md` and the pipeline table in `AGENTS.md` to the new architecture (Section 2 diagram, gate list G1–G10, verifier, judge gate 9.0/8, fail-closed rule, digits-in-writer / words-in-speech rule, spoken-name policy, pronunciation workflow). Keep the banned-word list, disclosure line and link rules unchanged.

---

## 15. DEFINITION OF DONE (all must be true)

- [ ] `npx tsc --noEmit -p .` has no errors in any touched file.
- [ ] `npm run test:gates` prints ALL PASSED; every Milwaukee error in section 1.2 is flagged.
- [ ] `npm run test:speech` prints ALL PASSED; zero digits in any prepared output; "3.5A", "17.7 inches", "48-59-1806", "R1280T" read correctly.
- [ ] No long/standard/short script path can return text that skipped `runClaimGates` and the verifier (grep proof in your final report).
- [ ] Engine returns `status` + `gateReport`; UI shows the banner and blocks auto-render for `needs_review`; batch/CI skips render+upload for them.
- [ ] Scripts contain a "Is this for you?" section with 3–4 distinct personas, persona callbacks in body sections, an open loop that is closed, buy-if/skip-if verdict, channel-framed score, verbatim disclosure, single CTA.
- [ ] TTS synthesizes per paragraph with one constant rate; no `jitterRate` in the synthesis path; one loudnorm pass; captions still sync (verify on one short render).
- [ ] `data/pronunciation_cache.json` is created on first run; `npm run pron:audition` produces the audition page.
- [ ] `npm run eval:scripts` runs on available fixtures; final report lists per-product status, judge score and hard-issue count (must be 0 for `ready`).
- [ ] Final message to the user lists: files changed, tests run with output, fixtures missing (if any), and anything not verified.
