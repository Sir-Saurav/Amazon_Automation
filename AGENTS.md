# AGENTS Guidelines for Amazon_Automation

## Dynamic Script Engine Architecture (Universal Product Support)
All script generation in this workspace must strictly follow the **8-Stage Dynamic Script Engine** defined in [.agents/rules/script_generation.md](file:///c:/Users/Lenovo/Downloads/Amazon_Automation/.agents/rules/script_generation.md).

### The Principle: Generate Structure from the Product
Fixed templates (such as forcing "display, build, graphics" slots) fail on non-laptop products. This dynamic architecture eliminates wrong-product hallucinations (like inventing screens or viewing angles for bookshelf speakers) via three core pillars:
1. **Identity Lock**: Code compares title, model token, bullets, and specs before any AI call. If model tokens are missing or data is thin, it flags for human review. Spoken name is built from brand + model (e.g., "the Edifier R1280T") and never leaves trailing adjectives ("powered").
2. **Category Intelligence**: The AI profiles what buyers of this product type judge first using *only* the scraped data as evidence, clustering features into meaningful benefits. The outline is planned dynamically from these clusters rather than fixed templates.
3. **Grounding Gates**: Code rejects any component, number, or claim unsupported by the scraped data.

---

### The 8-Stage Pipeline (fail-closed truth machine):
Every stage can return `needs_review` instead of script text; a `needs_review` script is NEVER rendered, uploaded, or shipped (UI red banner, batch/CI skip; CI saves it to `ci-workspace/_needs_review/`). New engine modules live in `src/utils/scriptEngine/` (one module per concern).

| Stage | Type | Job |
|---|---|---|
| **0** | **Code** | **Identity & Contamination Check**: Normalize dimensions, clean `.99` numbers, check model tokens against body, build clean spoken name (pure part numbers never spoken; `spokenName.ts`). |
| **0.5** | **AI+Code** | **Fact Sheet** (`factSheet.ts`): every fact quote-verified against the scraped data in code (bullets/specs/reviews → atomic facts, title as T1). One cached sheet per product, shared by long-form and shorts. < 5 verified facts → `needs_review`. |
| **1** | **AI** | **Category Profile + Buyer Map** (`buyerMap.ts`): plain-words product type, `never_mention` (>= 8 unconfirmed features), ranked decision factors, `primary_keyword`; 4-6 grounded personas (`who/pain/moment/fact_ids/outcome`) + "not for". Low confidence or < 2 personas → `needs_review`. |
| **2** | **AI** | **Evidence Brief**: Clusters, feature bank (`id`, `cluster`, `number`, `plain_meaning`, `scenario`, `payoff`), honest limits, social proof, allowed numbers. |
| **3** | **AI+Code** | **Hook Tournament + Retention Outline** (`hooks.ts`): 6 hooks (pain mirror, surprising number, outcome picture, honest question, who it's for, contrast) code-gated + AI-judged (tie -> pain mirror); retention outline (Hook -> Promise+open loop -> Is this for you -> body clusters -> Honest limits (closes loop) -> Proof -> Verdict) validated in code (order, loop closed, fact ids unique, >= 85% coverage). |
| **4** | **AI** | **Section Writer**: Fixed universal system prompt. Each section sees only its assigned facts, personas, `NEVER_MENTION`, and previous 2 sentences. Outputs `{sentence, fact_ids, role}`; writes DIGITS with units (speech prep converts to words). Retries with per-sentence gate feedback; salvage drops hard-failed sentences; one gated bridge sentence fills middle gaps. |
| **5** | **Code** | **Gates G1-G10**: component grounding (`CAT_TERMS = ["screen","display","bezel","battery","fan","keyboard","touchpad","camera","webcam","bluetooth","wifi","hdmi","remote","app","subwoofer","waterproof","dishwasher","warranty","resolution","refresh rate","noise","viewing angle","processor","ram","storage","bass"]`), number grounding, price, superlatives/comparisons, mechanism claims, brand/entity, social proof, consistency, repetition, banned phrases. |
| **5.5** | **AI** | **Verifier** (`verifier.ts`): V1 per sentence (SUPPORTED / FRAMING / UNSUPPORTED / CONTRADICTED vs cited facts) -> targeted rewrite (re-gated) or drop; V2 whole-script consistency -> later sentence dropped/rewritten. Verifier down -> fail closed. |
| **6** | **AI** | **Judge Pass**: Scores 1-10 on 9 rubric criteria (hook, self-identification, feature density, benefit translation, flow, spoken naturalness, honest balance, verdict clarity, SEO). Rubric gate: average >= 9.0 and each >= 8; pipeline `ready` needs hard=0 AND judge avg >= 8.5 AND no judge error. Rewrites 3 worst lines once (re-gated); unparseable judge -> `needs_review`. |
| **7** | **Code** | **Speech Prep & Audio Polish** (`speechPrep.ts`): writer digits -> spoken words ("3.5A" -> "three point five amps"), one constant house rate 1.05x (no per-sentence jitter), paragraph-chunk synthesis (`buildSpeechChunks`, 250/380/520 ms pauses), gentle -50 dB chunk-edge trim + 10 ms fades, exactly ONE `loudnorm` pass; prep happens exactly once in `server.ts` `generateEdgeTTS`. |

---

### Shorts & Evaluation
- Shorts (`src/utils/shortsEngine.ts`) run the SAME truth machine (shared Fact Sheet, claim gates, verifier, fail-closed S4 judge). Structure: hook (<= 12-14 words) -> "If you're [persona]..." -> 3 strongest facts -> one honest limit -> buy-if/skip-if verdict -> verbatim disclosure -> single CTA. 120-150 words; below 84 after drops -> `needs_review`.
- Fixtures are scraped LIVE with the app's own scraper (`scripts/collect_fixtures.ts`); never hand-write fixture data. `npm run eval:scripts` runs every fixture through the engine and reports per-product status / facts / hard issues / judge average.

---

### Clickable & Accurate Direct Buy Links
- **Zero Character Loss**: Official short links (`amzn.to`, `a.co`, `amzn.eu`, `geni.us`, etc.) and all tracking parameters (`tag`, `linkCode`, `linkId`, `camp`, etc.) are preserved 100% verbatim.
- **YouTube Link Isolation**: In YouTube descriptions, the URL is isolated on its own line directly below `🛒 Direct Buy Link (Amazon):` so YouTube renders it as a clickable link.
- **Chapter Placement**: Chapters are always inserted *after* the buy link block, guaranteeing that the Direct Buy Link remains cleanly at the top of the description.

### Banned Words & Phrases
`perfect`, `great`, `solid`, `reliable`, `immersive`, `impressive`, `seamless`, `gamechanger`, `powerhouse`, `unparalleled`, `revolutionary`, `sponsored`, `"no [X] is perfect"`, `"has you covered"`, `"what are you waiting for"`, `"in terms of"`, `"when it comes to"`, `"let's dive"`, `"in conclusion"`, `"standout feature"`.
Do NOT repeat any word of 6+ chars more than 4 times across the whole script (except approved category vocabulary).
End script on single CTA sentence preceded by verbatim affiliate disclosure: *"The link below is an affiliate link, so I may earn a small commission at no extra cost to you."*
