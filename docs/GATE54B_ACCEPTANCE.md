# GATE 5.4B — Real User-Image → Hybrid AI Acceptance

**Date:** 2026-11-24
**Workspace:** `C:\projects\fieldproof-hybrid-spike`
**HEAD:** `c9b1a584feeeb882ae545c36fadeeb000a2f6523`
**Overall verdict:** **NO-GO** for core competition MVP acceptance
*(gallery/upload path proven; live Hybrid proposal + human-confirm persist chain not completed)*

No commit, push, or deploy was performed.

---

## Step verdicts

| Step | Verdict | Notes |
|---|---|---|
| A Gallery file selection | **PASS** | Real Upload Photo path; JPEG bytes; preview; Replace/Remove; note/location preserved; no inference on select |
| B Real Hybrid Analyze | **FAIL** | ONE Analyze attempted; on-device not ready (`LanguageModel`=`downloadable`); cloud fallback rejected by App Check (**401** invalid debug token). No successful `inferenceSource` |
| C Human review | **NOT VERIFIED** | Blocked on B |
| D Firestore persist | **NOT VERIFIED** | Blocked on B (emulator was reachable; no new issue written by this gate) |
| E Home/Board/reload | **NOT VERIFIED** | Blocked on B |
| F Lifecycle | **NOT VERIFIED** | Blocked on B (unit lifecycle suite still green — not a substitute) |
| G Cloud fallback evidence | **CLOUD_FALLBACK_NOT_REVERIFIED** | Historical founder verification (Nov 2026) exists in prior context; not re-run this gate |
| H Release safety | **PASS** | No production writes; deny-all rules unchanged; no App Check bypass; secrets redacted; synthetic JPEG only |
| I Regression | **PASS** | `npm test` 155/155; `npm run build` PASS; `verify:production-build` PASS; `git diff --check` PASS |

---

## 1. Initial Git HEAD / status

- Branch: `master`
- HEAD: `c9b1a58 chore: prepare secure Firebase production release`
- Remote: none
- Working tree: substantial prior uncommitted Gate 5.x work preserved
- This gate added: `scripts/run-gate54b-real-image-acceptance.mjs`, evidence under `.qa-screenshots/gate54b-real-image/`, this report

---

## 2. Actual image source

| Field | Value |
|---|---|
| Path | `.qa-screenshots/gate54b-real-image/gate54b-synthetic-missing-coupling.jpg` |
| MIME | `image/jpeg` |
| Bytes | 46121 |
| Origin | Independently created synthetic construction JPEG (PIL). **Not** demo preset / `getFixtureInlinePart` |
| Visible defect | Missing coupling gap + drip labeling |

---

## 3. Real SDK call and inferenceSource

| Field | Value |
|---|---|
| Browser | Chrome/158.0.8127.37 |
| Firebase npm | 12.19.0 (`package-lock.json`) |
| Mode | Product path `InferenceMode.PREFER_ON_DEVICE` (`src/gate41-analyze.ts`) |
| On-device probe | `LanguageModel` present; availability **`downloadable`** (not ready) |
| Cloud model (fallback) | `gemini-3.5-flash-lite` (configured in `src/firebase.ts`) |
| Result | **FAIL** — App Check token invalid on cloud request |
| `inferenceSource` | **Not obtained** (do not invent `on_device` / `in_cloud`) |
| Duration | ~1s to hard App Check failure |

Sanitized error (from evidence):

> AI: Error fetching … `gemini-3.5-flash-lite:generateContent`: **[401] Firebase App Check token is invalid**

Console also showed App Check debug-token registration prompt and a **403** App Check fetch status (token values redacted in evidence).

---

## 4. Proposal quality

**NOT VERIFIED** — no structured proposal returned.

---

## 5. Human review evidence

**NOT VERIFIED** — blocked on B.

---

## 6. Firestore issue ID / audit

**NOT VERIFIED** — no confirm/save from this gate.
Firestore emulator `:8080` preflight **PASS**. Production rules remain deny-all (hash recorded in session notes).

---

## 7. Home / Board / reload

**NOT VERIFIED** for the new user-upload record.

---

## 8. Photo persistence limitation

**Code-trace verdict (unchanged from Gate 5.4A):**

- Capture holds user JPEG/PNG **session bytes** for Analyze only (`AnalyzeImagePayload.userImageBytes`).
- Confirm persists **metadata** (`imageProvenance: user_upload`, filename, MIME) — **not** image bytes (`buildConfirmedOpenIssue`).
- Board detail explicitly states original photo unavailable / metadata only; **no demo substitution** for user uploads (`gate42-ui.ts`).

**Judge cannot reopen original submitted image bytes after reload.** Competition-honesty gap; Storage deferred to founder-approved follow-up.

---

## 9. Lifecycle

**UI lifecycle on new record: NOT VERIFIED.**
Unit suite `src/domain/lifecycle.test.ts` still **PASS** (24 tests) — contract only.

---

## 10. Cloud fallback evidence and gaps

| Item | Status |
|---|---|
| Historical founder browser verification (Nov 2026): `ONLY_IN_CLOUD` / forced fallback → `in_cloud` | Prior context only |
| Fresh cloud success this gate | **No** |
| This gate cloud attempt | Fallback attempted → **App Check 401** (no successful generation) |
| Label | **CLOUD_FALLBACK_NOT_REVERIFIED** |

Supported conditions for cloud: valid App Check attestation, Firebase AI Logic access, `gemini-3.5-flash-lite`, network. Deployed Hosting build still unverified for cloud.

---

## 11. App Check / security findings

| Check | Result |
|---|---|
| Production `firestore.rules` | Deny-all unchanged |
| App Check provider in code | reCAPTCHA Enterprise; localhost DEV sets debug provider `true` (no committed UUID) |
| Automated QA Chrome profile | Emitted **new** debug token → **not** accepted → AI 401 |
| Bypass introduced | **No** |
| Secrets in evidence | Redacted |
| `.env.local` | Gitignored (secrets) |
| `.env.production` | Tracked; **non-secret** persistence/emulator policy flags only |
| Synthetic image rights | QA-created synthetic artwork; safe for internal evidence |

**P0 blocker:** Live Hybrid Analyze in automated/fresh Chrome requires a **already-registered** App Check debug token for that browser profile, **or** a ready on-device model so cloud is not required. Gate forbids creating new debug tokens / uncontrolled model downloads / App Check handling changes.

---

## 12. Test / build outputs

| Command | Result |
|---|---|
| `npm test` | **155/155 PASS** |
| `npm run build` | **PASS** |
| `npm run verify:production-build` | **PASS** (DEV emulator string WARN expected) |
| `git diff --check` | **PASS** |

Logs: `.qa-screenshots/gate54b-real-image/npm-*.log`

---

## 13. Screenshot / evidence paths

- `.qa-screenshots/gate54b-real-image/gate54b-evidence.json`
- `.qa-screenshots/gate54b-real-image/gate54b-synthetic-missing-coupling.jpg`
- `.qa-screenshots/gate54b-real-image/01-capture-user-jpeg-selected.png` — user JPEG in Capture (**PASS**)
- `.qa-screenshots/gate54b-real-image/02-ai-proposal-inference-source.png` — post-Analyze attempt (no proposal chip; failure captured in JSON)
- `docs/GATE54B_ACCEPTANCE.md` — this report
- `scripts/run-gate54b-real-image-acceptance.mjs` — reproducible harness

Missing (blocked): human-reviewed proposal, Board confirm, audit, post-reload screenshots for the new issue.

---

## 14. Remaining P0 / P1 blockers

**P0**

1. Complete ONE successful Capture Analyze with real `inferenceSource` in a Chrome profile that already has a **registered** App Check debug token (founder’s normal Chrome), **or** authorize registering the QA profile token (founder action in Console — do not paste tokens into chat/repo).
2. Prefer on-device readiness in that same profile (`LanguageModel` available/readily) before relying on cloud.
3. If cloud is required: founder authorization for **one** `gemini-3.5-flash-lite` Hybrid call under existing billing/App Check.
4. After successful Analyze: human edit → Confirm → emulator persist → Board/Home/reload → full lifecycle on that issue.

**P1**

- Optional recorded cloud-fallback re-verification once App Check path is healthy.
- Competition packaging still separate (LICENSE already founder-approved for separate competition repo; public remote; Hosting judge access).

---

## 15. Files changed this gate

| Path | Change |
|---|---|
| `scripts/run-gate54b-real-image-acceptance.mjs` | New acceptance harness |
| `docs/GATE54B_ACCEPTANCE.md` | This report |
| `.qa-screenshots/gate54b-real-image/**` | Evidence (gitignored) |

No product UI/SDK/rules changes in this gate.

---

## 16. Final git status (summary)

- HEAD unchanged: `c9b1a58`
- Uncommitted prior product work preserved
- New untracked: acceptance script + this doc (+ gitignored QA artifacts)

---

## 17. Recommended single next release action

**GATE 5.4B-R1 — Founder Chrome live Analyze completion**

In the founder’s normal Chrome profile (where App Check debug token is already registered and OptGuide on-device cache exists):

1. Open `http://localhost:5173/` (Vite + Firestore emulator `:8080` already running).
2. Capture → Upload the synthetic JPEG under `.qa-screenshots/gate54b-real-image/`.
3. Run **one** Analyze with AI.
4. Record `inferenceSource`, human-edit one field, Confirm to emulator, Board/Detail/Audit, reload, then lifecycle sequence.
5. Save screenshots into `.qa-screenshots/gate54b-real-image/` and update this report to GO if all steps pass.

**STOP for founder review.**
