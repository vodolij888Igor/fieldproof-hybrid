# GATE 5.5A — Publication preflight

**Date:** 2026-11-24
**HEAD:** `c9b1a584feeeb882ae545c36fadeeb000a2f6523` (`master`)
**Verdict:** **NOT READY for public publication** — local engineering quality is strong; legal, hosting, judge-access, and license gates remain founder decisions.

This gate is an audit only. No commit, push, deploy, license file, or emulator mutation was performed.

---

## 1. Change inventory since HEAD (~109 porcelain entries)

### Required app / runtime (stage candidates)

| Area | Paths (representative) |
|---|---|
| Product UI / shell | `index.html`, `src/style.css`, `src/shell.ts`, `src/shell-chrome-ui.ts`, `src/home-ui.ts`, `src/gate41-ui.ts`, `src/gate41-analyze.ts`, `src/gate42-ui.ts`, `src/main.ts` |
| Domain / persistence | `src/domain/*`, `src/issue-persistence.ts`, `src/demo-sample-init.ts`, `src/persistence-mode.ts`, `src/visitor-auth.ts`, `src/firebase.ts`, `src/production-config.ts` |
| Photo evidence (pending work) | `src/photo-storage.ts`, `src/photo-evidence-ui.ts`, `src/domain/photo-evidence*.ts` |
| Firebase config (deny-all prod) | `firebase.json`, `firestore.rules`, `storage.rules`, `firestore.judge.rules`, `storage.judge.rules`, emulator JSON helpers |
| Package | `package.json`, `package-lock.json` |
| Agent safety | `AGENTS.md`, `.cursor/rules/founder-emulator-safety.mdc` |

### Tests and scripts (stage selectively)

- Unit/integration/rules test sources under `src/**/*.test.ts`, `src/integration/`, `src/rules/`
- Safe runners: `scripts/verify-production-build.mjs`, `scripts/run-rules-tests.mjs`, `scripts/run-judge-integration.mjs`, `scripts/run-emulator-integration.mjs`, `scripts/run-gate48d-browser-e2e.mjs`, `scripts/run-storage-rules-tests.mjs`, `scripts/run-gate54c-photo-evidence.mjs`
- Many `scripts/capture-*.mjs` / CSS patch helpers — **dev QA only**; optional for public OSS tree

### Documentation (stage candidates)

- `README.md`, `docs/GATE54*.md`, `docs/FOUNDER_LOCAL_DATA_SAFETY.md`, `docs/APPROVED_HOME_ASSET_MAPPING.md`, `docs/GATE55A_PUBLICATION_PREFLIGHT.md` (this file)
- Provenance: `public/demo-assets/PROVENANCE.md`, `public/approved-home/PROVENANCE.md`

### Synthetic / approved media (stage with provenance)

- `public/demo-assets/*` (synthetic AI demo photos — documented)
- `public/approved-home/*` (Home fidelity surfaces — documented; founder-supplied / regenerated from demo-assets)
- `public/brand-mark.svg`

### Generated / private QA artifacts (**do not stage**)

| Path / pattern | Risk |
|---|---|
| `.qa-screenshots/` | Private QA screenshots, Chrome profiles, emulator backups — **gitignored** |
| `.emulator-test-snapshots/` | Test exports — **gitignored** |
| `firebase-export-*/` | Leftover export dirs — **gitignored** |
| `dist/` | Build output — **gitignored** |
| `*.log` | Emulator/debug logs — **gitignored** |
| `scripts/design-references/**` (large mockups) | Design-only; README says do not commit unless separately approved — **FOUNDER DECISION** |

### Secrets / sensitive (**never stage**)

| Path | Notes |
|---|---|
| `.env.local` | Live Firebase + reCAPTCHA keys — **gitignored** |
| App Check debug token values | Must never appear in repo/chat; only `= true` flag on localhost DEV |
| Chrome user-data under `.qa-screenshots/` | Profiles may hold tokens — gitignored |

**Note:** `.env.production` is **tracked** and currently contains **mode flags only** (no API keys). Keep it free of secrets; consider gitignore hardening in a later gate (**FOUNDER DECISION**).

---

## 2. Security / IP scan (sanitized)

| Finding | Category | Severity |
|---|---|---|
| No private keys / PEM / raw App Check UUID tokens found in tracked/untracked source scanned for this gate | Credentials | PASS (scan) |
| `.env.local` present locally with Firebase/reCAPTCHA keys | Secrets on disk | Expected; must stay gitignored |
| `FIREBASE_APPCHECK_DEBUG_TOKEN = true` only on localhost DEV in `src/firebase.ts` | App Check | PASS pattern; production verify rejects inlined `=true` |
| Demo/Home images have PROVENANCE docs; synthetic Cursor-generated demo photos | IP / media | PASS for demo-assets; approved-home mapped |
| `scripts/design-references/*` large mockups | Third-party/design IP | **FOUNDER DECISION** before public tree |
| Employer/customer field photos | IP | Not found in publication candidates; lost founder AI issue was local emulator-only |
| No public `git remote` | Publication | NOT VERIFIED / blocker for GitHub |
| No `LICENSE` file | Legal | **FOUNDER DECISION** (do not invent) |

---

## 3. Firebase AI Logic Hybrid — runtime proof paths

| Concern | Path |
|---|---|
| SDK import | `src/firebase.ts` — `getAI`, `getGenerativeModel`, `GoogleAIBackend`, `InferenceMode` from `firebase/ai` |
| App Check | `src/firebase.ts` — `initializeAppCheck` + `ReCaptchaEnterpriseProvider` |
| Capture Analyze | `src/gate41-analyze.ts` — `createModel` + `PREFER_ON_DEVICE` / explicit `ONLY_IN_CLOUD` |
| Cloud consent | `src/domain/analyze-error.ts`, `src/gate41-ui.ts` — confirm dialog before cloud recovery |
| Diagnostics A–K | `src/main.ts`, `src/ai-test.ts` |
| Package | `package.json` → `firebase` `^12.5.0` |

Not replaced by a direct Chrome Prompt API wrapper for product Analyze.

---

## 4. Production / judge-access review

| Topic | Status |
|---|---|
| App Check Enterprise provider in code | Present |
| Anonymous Auth (visitor mode) | `src/visitor-auth.ts` |
| Deployable Firestore rules | `firestore.rules` **deny-all** |
| Candidate visitor rules | `firestore.judge.rules` — **not** wired in `firebase.json` |
| Deployable Storage rules | `storage.rules` **deny-all** |
| Candidate visitor Storage | `storage.judge.rules` — emulator/tests only |
| Hosting config | `firebase.json` → `dist` SPA rewrite + security headers |
| Production client writes | Refused while deny-all (`issue-persistence.ts`) |
| Cloud fallback | Explicit human consent only |
| Billing / Blaze | **NOT VERIFIED** as enabled; Storage/AI cloud imply future Blaze — **FOUNDER DECISION** |
| Public judge access | **FAIL** until Hosting + Auth/rules/App Check plan approved |

---

## 5. Photo Storage implementation status

| Layer | Status |
|---|---|
| Working source in pending tree | **Yes** — `photo-storage.ts`, Confirm upload path, Board/Home/Detail loaders, domain validators |
| Emulator / rules proof | Documented in `docs/GATE54C_PHOTO_EVIDENCE.md`; storage rules unit + photo-evidence scripts exist |
| Production readiness | **No** — deny-all `storage.rules`; init refused in production builds; Blaze not confirmed |
| This gate | Did **not** implement or change Storage |

---

## 6. Responsive / mobile (existing evidence only)

| Evidence | Result |
|---|---|
| `index.html` viewport meta | Present |
| `src/style.css` `@media` | ~4 breakpoints (layout polish exists) |
| Capture `capture="environment"` | Noted in `docs/GATE51B_*` |
| On-device Hybrid AI on mobile Chrome | **NOT VERIFIED / do not claim** |

---

## 7. Safe checks executed (this gate)

| Command | Result |
|---|---|
| `npm test` | **180 PASS** / 25 files |
| `npm run build` | **PASS** |
| `npm run verify:production-build` | **PASS** (WARN: DEV emulator connector strings still in bundle; PROD must keep disabled) |
| `git diff --check` | **PASS** |
| Founder emulator `:8080` | **Still HTTP 200**; three demos unchanged |

Not run: integration, rules-emulator, browser E2E, live AI.

---

## 8. Release matrix

| Item | Mark |
|---|---|
| Unit tests green | **PASS** |
| Production build + verify script | **PASS** |
| Hybrid SDK wired in product Analyze | **PASS** |
| Deployable Firestore/Storage deny-all present | **PASS** |
| Secret scan of candidate tree (no printed values) | **PASS** |
| Demo asset provenance documented | **PASS** |
| Approved-home asset mapping documented | **PASS** |
| Design-reference mockups cleared for public repo | **FOUNDER DECISION** |
| OSS LICENSE chosen + file present | **FOUNDER DECISION** |
| Public GitHub remote | **FAIL** (none) |
| Production visitor rules authorized for deploy | **FOUNDER DECISION** / **FAIL** for live judges |
| Firebase Hosting live URL for judges | **NOT VERIFIED** |
| App Check production domains / quotas | **NOT VERIFIED** |
| Blaze billing acknowledged | **FOUNDER DECISION** |
| Photo Storage production enablement | **FOUNDER DECISION** |
| Mobile on-device AI claim | **FAIL** (must not claim) |
| Competition video | **NOT VERIFIED** |
| Devpost submission | **NOT VERIFIED** |
| Safe initial local commit completed | **FAIL** (explicitly not done this gate) |

---

## 9. Proposed safe Git staging manifest (for founder-approved commit later)

**Include (after founder OK):**

```
# Core product
index.html src/ public/demo-assets/ public/approved-home/ public/brand-mark.svg
package.json package-lock.json tsconfig*.json vite.config.* vitest*.config.ts
firebase.json firestore.rules storage.rules firestore.emulator*.json
firebase.emulator.json firebase.emulator.judge-integration.json firebase.emulator.test.json
firestore.judge.rules storage.judge.rules firestore.emulator.rules
.env.example .gitignore README.md AGENTS.md .cursor/rules/founder-emulator-safety.mdc
docs/*.md

# Tests + essential runners
src/**/*.test.ts src/integration/ src/rules/ src/test-support/
scripts/verify-production-build.mjs
scripts/run-rules-tests.mjs scripts/run-judge-integration.mjs
scripts/run-emulator-integration.mjs scripts/run-gate48d-browser-e2e.mjs
scripts/run-storage-rules-tests.mjs scripts/run-gate54c-photo-evidence.mjs
scripts/capture-gate54c-photo-ui.mjs
# other scripts: founder-select
```

**Exclude:**

```
.env.local
.qa-screenshots/
.emulator-test-snapshots/
firebase-export-*/
dist/ node_modules/ *.log
scripts/design-references/   # unless founder explicitly approves
```

**Do not** generate `LICENSE` until founder names the license.

---

## 10. Ordered release path (recommended)

1. **Production security readiness** — founder authorizes visitor rules vs keep deny-all; App Check domains; Blaze.
2. **Photo persistence decision** — ship Storage code as emulator-only vs authorize production Storage.
3. **Founder-selected OSS license** — then add `LICENSE` in a dedicated gate.
4. **Safe initial local commit** — using staging manifest above (no push).
5. **Public GitHub repository** — create remote; push after secret review.
6. **Judge access** — Hosting deploy + documented Chrome + App Check path; no fake AI claims.
7. **Video + Devpost** — after a stable public URL and honest capability statements.

---

## 11. P0 blockers before safe public publication

1. Choose and approve OSS license (no file yet).
2. Decide production Firestore/Storage rules posture for judges (deny-all blocks real persistence).
3. Confirm Blaze / quota / App Check production configuration.
4. Approve staging manifest (especially design-references + which scripts).
5. Perform first local commit + create public remote (separate gates).
6. Hosted judge URL + video/Devpost package.

**Next ONE gate:** **GATE 5.5B — Founder license selection + approved local staging commit plan** (still no push/deploy unless explicitly ordered).
