# GATE 5.4A — Competition Release Readiness

> Historical gate evidence. Public product brand as of **2026-11-29 (GATE 6.4A)** is
> **UnfiniTRA AI** (KOSYLORD SYSTEMS). Hosting status in this document reflects 2026-11-24
> and is superseded by later release gates (primary Hosting: https://unfinitra-ai.web.app;
> legacy backup: https://fieldproof-hybrid.web.app).

FieldProof Hybrid · Google #BuildHybridAI 2026
Report date: 2026-11-24
Scope: stabilization fixes + honest readiness assessment. **No commit, push, deploy, or license selection in this gate.**

## 1. Working features (local Chrome + Firestore emulator)

- Home (founder-locked design): navigation, feature jumps, How it works, Recent Field Issues from **real** persisted records (max 3).
- Capture Issue: take/upload JPEG/PNG, drag/drop, demo fixtures, Hybrid Analyze (`PREFER_ON_DEVICE`), human edit/Confirm/Reject.
- Issue Board: list, filters, refresh, detail, ownership/readiness metadata, deterministic lifecycle, audit history.
- Global search (Enter + Search button) against persisted issues; opens Board with reveal.
- Three synthetic demo samples (idempotent emulator init): Missing Pipe Coupling (BLOCKED), Area Inaccessible (OPEN), Damaged Fitting (PENDING_VERIFICATION).
- Automated suites: unit, rules, integration, judge visitor isolation, browser E2E.
- Production safeguards: deployable `firestore.rules` deny-all; client write refusal off-emulator; App Check Enterprise provider in code; debug token localhost-DEV only.

## 2. Fixes completed in GATE 5.4A

| Fix | Root cause / change | Evidence |
| --- | --- | --- |
| Board thumbnails for Area + Missing Pipe | Sync `applyPreview` ran while `!card.isConnected` (card not yet appended). Preview now loads **after** `listEl.append(card)`. | Browser smoke: all three board cards `hasImg: true` |
| Sidebar status honesty | Legacy emulator incorrectly claimed “Anonymous Auth”. Now distinguishes legacy emulator / visitor+UID / visitor without UID / production visitor writes-closed. | Live sidebar meta text |
| Topbar identity honesty | “Guest Visitor” + Anonymous Auth title on legacy mode. Now “Local Demo” when no Auth UID. | Topbar profile title/name |
| Remove Add Note | Disabled nonfunctional chrome removed from product UI. | `index.html` detail action row |
| Stale Capture error | Startup/sync missing last-issue id no longer paints a permanent Capture error; fresh Capture stays actionable. Manual reload still surfaces real errors. | `gate41-ui.ts` `onReloadSaved` |

## 3. Three-issue thumbnail results

| Issue | Home | Board list | Detail evidence |
| --- | --- | --- | --- |
| Area Inaccessible | Sample illustration | Sample illustration (fixed) | Example photo via fixture preview |
| Missing Pipe Coupling | Sample illustration | Sample illustration (fixed) | Example photo via fixture preview |
| Damaged Fitting | Sample illustration | Sample illustration | Example photo via fixture preview |

Synthetic illustrations are labeled as examples — not worker uploads.

## 4. User-uploaded image persistence verdict

**Exact behavior**

1. Capture holds user JPEG/PNG **bytes in session memory only** (`activeImage` / analyze payload).
2. Analyze sends bytes to Hybrid SDK as inline multimodal data.
3. Confirm persists Firestore fields including `imageProvenance: "user_upload"`, `userImageFileName`, `userImageMimeType` — **not** image bytes (`saveConfirmedOpenIssue` payload = issue fields only; domain docs state bytes never stored).
4. Board Detail for user uploads shows: original photo unavailable; metadata only; **no synthetic substitute**.
5. Browser reload cannot reopen the original submitted image bytes.

**Judge implication**

- Judges **cannot** reopen the actual uploaded photo after refresh from Firestore alone.
- Synthetic fixtures remain reopenable via fixture id → demo asset / generated preview.
- This is a **competition-critical honesty gap** for claims about “persisted field evidence photos,” but **not** a blocker if the product/Devpost text accurately states: *worker photo bytes are session-only for Analyze; Firestore keeps metadata and synthetic demo illustrations only.*

**Smallest secure next step (founder-approved follow-up only)**

- Optional Firebase Storage (or similar) with App Check + Auth + strict object rules, storing only visitor-owned blobs, never substituting demo images for user uploads.
- **Not implemented in 5.4A** (explicitly out of scope without founder gate).

## 5. Real Hybrid AI proof status

| Item | Status |
| --- | --- |
| SDK imported and called | Proven in source (`firebase/ai`, `gate41-analyze.ts`, Diagnostics A–K) |
| `PREFER_ON_DEVICE` + structured JSON + multimodal | Proven in source |
| Actual `response.inferenceSource` required | Proven in source |
| Fresh live Analyze run in this gate | **Not executed** (policy: no automatic paid/cloud/device download) |
| Test/demo markers never fake `on_device`/`in_cloud` | Proven |

## 6. App Check verification status

| Item | Status |
| --- | --- |
| `ReCaptchaEnterpriseProvider` in app init | Proven (`src/firebase.ts`) |
| Debug token only localhost DEV | Proven |
| Production build rejects inlined debug token | Proven (`production-config.ts` + tests) |
| Console “enforcement enabled” for AI Logic | **Founder Console verification still required** |

## 7. Production judge-access risks

- Deployable rules remain **deny-all**.
- Client refuses production Firestore writes.
- No public Hosting URL established in this gate.
- Publishing the working tree without cleaning `.env.local`, QA screenshots, or authorizing a license is unsafe.

## 8. Judge-access strategy comparison (not implemented)

### A. Documented local Chrome + Firebase emulators

**Prerequisites:** Public repo + LICENSE (founder-approved), English README runbook, Node 20+, Chrome 139+, Firebase web config for App Check/AI, registered App Check debug token for localhost, `npm run emulators:firestore` (legacy) or judge emulators for visitor mode.

**Limitations:** Judges must install/run locally; on-device Nano needs Chrome flags/model download; not a one-click URL.

**Security:** Production remains deny-all; emulator data stays local.

**Recommendation:** Viable **fallback** if Hosting cannot be secured before deadline.

### B. Public Firebase Hosting + secure anonymous visitor persistence

**Prerequisites:** Founder-approved open visitor Security Rules (not deny-all), production Anonymous Auth, App Check enforcement, Hosting deploy of release build, release env without emulator/debug flags, LICENSE + public repo, monitoring for abuse.

**Limitations:** Requires a dedicated security gate; anonymous write abuse risk if rules are weak; photo bytes still not persisted unless Storage gate lands.

**Recommendation:** **Preferred for judging convenience**, but only after an explicit founder-approved **GATE 5.4B / 5.5 security+hosting** gate. **Do not deploy under deny-all pretending the product persists.**

## 9. Remaining P0 / P1 blockers

### P0
1. Founder-approved **open-source license** (not selected in this gate).
2. Public GitHub/GitLab remote + releasable commit of the working tree.
3. Judge access path chosen and completed (A or B).
4. Devpost submission + ≤3 minute English YouTube demo.
5. If claiming hosted persistence: founder-approved visitor rules + write path (not deny-all).

### P1
1. Founder Console confirmation: App Check enforcement + AI Logic configured.
2. Optional recorded live Hybrid Analyze evidence (`inferenceSource` screenshot) under safe conditions.
3. README/Devpost wording must disclose session-only user photo bytes.
4. Freeze/commit uncommitted Gate 5.1–5.4A work after founder review.

## 10. Security / IP findings (paths only; no secret values)

| Path / area | Risk |
| --- | --- |
| `.env.local`, `.env.production` | Local secrets — gitignored; must never be committed/published |
| `.env.example` | Placeholder keys only — review before publish |
| `.qa-screenshots/` (incl. chrome profiles/cache) | May contain App Check debug logs / local state — now gitignored; scrub before any share |
| `docs/gate51-founder-checklist.md` | Mentions debug-token process — OK if no live token values |
| `public/demo-assets/*`, `public/approved-home/*` | Synthetic assets with PROVENANCE.md — founder must confirm redistribution rights for chosen LICENSE |
| No `LICENSE` file | Blocks compliant public open-source publication |

## 11. Exact steps before submission

1. Founder reviews this report and authorizes LICENSE choice.
2. Founder approves commit of the stabilized working tree (exclude secrets/QA).
3. Create public remote; push releasable tag/commit.
4. Choose judge access A or B; complete only the approved path.
5. Record ≤3 min YouTube; fill Devpost (English); disclose Hybrid usage + photo persistence honesty.
6. Smoke: Capture Confirm, Board lifecycle, Search, Home/Board thumbs, visitor isolation if applicable.
7. Submit before internal Nov 29 / hard deadline Nov 30 2026 2:00 PM PT.

## 12. Screenshot / automation evidence paths

- `.qa-screenshots/gate54a/` (created by smoke capture in this gate)
- Prior: `.qa-screenshots/gate53-audit/`, `.qa-screenshots/gate52-demo-sync/`
- Suites: `npm test`, `test:rules`, `test:integration`, `test:judge-integration`, `test:browser-e2e`
