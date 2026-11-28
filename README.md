# FieldProof Hybrid

English **Web / Chrome** competition MVP for Google **#BuildHybridAI 2026**:
**AI-Powered Field Work & Exception Control**.

Workers capture a field exception (note, location, JPEG/PNG), run **real**
[Firebase AI Logic Hybrid](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started)
inference (`PREFER_ON_DEVICE` with controlled cloud recovery), **human-review**
the unverified AI proposal, then Confirm and Save. Issues persist with a
**deterministic lifecycle**, audit history, and (in visitor mode) the **original
uploaded photo** in Firebase Storage.

This repository is the **competition entry**. It is **not** a verified public
Hosting deployment and **not** the future KOSYLORD SYSTEMS commercial product.

## License and IP boundary

- **License:** [Apache License 2.0](./LICENSE) (full official text).
- **Founder approval:** Apache-2.0 approved **2026-11-25** for this **FieldProof Hybrid competition repository only**.
- **NOTICE:** See [NOTICE](./NOTICE) for copyright, synthetic-media provenance, and trademark notes.
- **Commercial separation:** Future **KOSYLORD SYSTEMS** products remain separate. Do not assume this Apache grant covers unrelated commercial IP, trademarks, or private data.
- Synthetic demo/Home assets: see `public/demo-assets/PROVENANCE.md` and `public/approved-home/PROVENANCE.md`. The app code license does **not** magically re-license third-party images obtained outside this repo.

## Release posture (honest)

| Area | Status |
| --- | --- |
| Local Chrome + Firebase emulators (Confirm/Save, lifecycle, visitor photos) | Functional (founder-accepted) |
| Unit tests + production build verify | Functional |
| Deployable `firestore.rules` / `storage.rules` | **Visitor-scoped production rules** (GATE 6.2): Anonymous Auth required, `request.auth.uid` must match the path UID, append-only audit, no deletes, everything else denied. Verified by isolated emulator rules tests only — **not deployed yet** |
| Client production Firestore / Storage path | **Implemented, code only** (GATE 5.5E-A): visitor-scoped `visitors/{uid}/…` after real Anonymous Auth; no emulator, no legacy flat paths. **Not verified live** (rules not yet deployed; App Check, Auth, AI Logic and Hosting unverified in production) |
| Firebase Hosting / public judge URL | **Not verified** — do not claim production Hosting |
| Devpost submission package | Separate founder gate |

Official Hybrid docs:

- [Hybrid inference get started (Web)](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started)
- [Hybrid configuration options (Web)](https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options)
- [App Check debug provider (Web)](https://firebase.google.com/docs/app-check/web/debug-provider)

## Product workflow

1. **Home** — brand-locked landing; Recent Field Issues (max 3) from the same persisted store as the Board.
2. **Capture Issue** — upload/take JPEG or PNG (or synthetic demo fixtures), enter worker note + location.
3. **Analyze with AI** — Firebase AI Logic Hybrid `InferenceMode.PREFER_ON_DEVICE` multimodal structured proposal (`src/gate41-analyze.ts`, `src/firebase.ts`).
4. **Human review** — edit title/description/category/blocker/next action. Worker location stays authoritative. AI output is an **unverified proposal**.
5. **Confirm and Save** or **Reject** — Confirm writes one OPEN issue + audit; Reject writes nothing.
6. **Issue Board / Detail** — filters, search, ownership/readiness, lifecycle transitions, audit trail.
7. **Photos (visitor mode)** — after Confirm, exact user JPEG/PNG bytes upload to Storage under `visitors/{uid}/issues/{issueId}/evidence/original.jpg|png` (≤ 5 MiB). Home, Board, and Detail show that original after reload.

### What AI does **not** do

- AI does **not** perform physical safety verification, certification, or automatic closeout.
- Lifecycle transitions are **human-driven** and deterministic; demo Worker / Foreman / Verifier labels are **simulation UI**, not real Auth RBAC.

## Firebase AI Logic Hybrid (actual SDK usage)

- Package: `firebase` ^12.5+ (`firebase/app`, `firebase/app-check`, `firebase/ai`, `firebase/firestore`, `firebase/auth`, `firebase/storage` as used).
- Init: `getAI` + `GoogleAIBackend` + `getGenerativeModel` with hybrid `InferenceMode`.
- Product Analyze requests **`PREFER_ON_DEVICE`**. Per the SDK, this mode **automatically uses the cloud model when no on-device model is available**. GATE 6.2: before the first Analyze of a session the user sees a disclosure that the selected photo, note and location may be processed by Google's cloud AI and must accept it; declining sends nothing. `analyzeIssueWithHybridAi` refuses cloud-capable modes without that consent. The SDK-reported `inferenceSource` is shown on every proposal.
- Controlled recovery may request **`ONLY_IN_CLOUD`** only after a separate **explicit per-request confirmation** in the UI (never automatic after an on-device runtime error).
- App Check: `initializeAppCheck` with **reCAPTCHA Enterprise** provider. Firebase AI Logic requires App Check.
- Diagnostics A–K (lab panel) also call the real SDK when clicked — not mocked. GATE 6.2: cloud-capable diagnostics (C, G, I, K, and D `PREFER_ON_DEVICE`) ask for an explicit cost confirmation on **every** click; on-device-only diagnostics do not.

On-device inference requires **desktop Chrome ≥ 139** and the Prompt API multimodal flag (see below). Availability depends on the user’s machine and model download state.

## Photo persistence (important)

| Mode | User-upload photo after Confirm |
| --- | --- |
| **Visitor** (Anonymous Auth + judge Auth/Firestore/Storage emulators) | **Persisted** in Storage; Firestore keeps references + `photoEvidenceStatus` (never raw base64 in Firestore) |
| **Legacy** founder Firestore emulator (`:8080`, no Auth UID) | Photo Storage **not available** — status `legacy_unavailable` / honest “Photo not stored” |
| **Production build** (current) | Real Storage path on the production app (never an emulator), authorized by the visitor-scoped `storage.rules` once deployed; until then uploads fail and are reported as `upload_failed` (no fake success) |

Synthetic fixture illustrations remain available via fixture ids and are labeled **Example** — they never substitute for a missing user upload.

Older docs that said “all worker photo bytes are session-only” are **outdated** for visitor mode.

## Anonymous visitor isolation

In visitor mode, issues and evidence live under `visitors/{uid}/…`.

- Each anonymous Auth UID only sees **its own** visitor subtree (per the deployable `firestore.rules` / `storage.rules`, proven in isolated emulator tests).
- Restoring emulator exports does **not** restore a browser’s anonymous session. A **new** anonymous UID must not be treated as the owner of another UID’s records.

## Requirements

- Node.js 20+ (tested with Node 24)
- Desktop Chrome 139+ for on-device Hybrid inference
- Firebase project with: Web App, Firebase AI Logic (Gemini Developer API), App Check (reCAPTCHA Enterprise), Auth, Firestore, Storage (for visitor photo path)
- Founder-provided Web config + reCAPTCHA Enterprise **site key** (public client values — still do not invent them)

### Chrome on-device prerequisites

1. Chrome Desktop ≥ 139
2. Enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`
3. Restart Chrome
4. Optionally pre-download the on-device model (see Firebase Hybrid docs)

## Setup

```bash
npm install
copy .env.example .env.local
```

Fill `.env.local` from Firebase Console → Project settings → Your apps, and App Check → Apps (reCAPTCHA Enterprise site key).

**Do not invent values. Do not commit `.env.local`.**

### Environment variables (names only)

Required for the app (values from your Firebase project):

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY`

Local emulator / mode flags (see `.env.example`):

- `VITE_USE_FIRESTORE_EMULATOR`
- `VITE_FIRESTORE_EMULATOR_HOST` / `VITE_FIRESTORE_EMULATOR_PORT`
- `VITE_PERSISTENCE_MODE` (`legacy` or `visitor`)
- `VITE_AUTH_EMULATOR_HOST` / `VITE_AUTH_EMULATOR_PORT` (visitor)
- `VITE_STORAGE_EMULATOR_HOST` / `VITE_STORAGE_EMULATOR_PORT` (visitor photos)
- `VITE_JUDGE_PROJECT_ID` (visitor demo project id)
- `VITE_E2E_TEST_PROPOSAL` — **DEV test harness only**; must stay false for production builds

Committed `.env.production` contains **mode policy flags only** (no secrets).

## Firebase emulators

### Legacy Firestore (flat `issues/`, default DEV)

```bash
npm run emulators:firestore
```

- Config: `firebase.emulator.json` + open `firestore.emulator.rules` (local-only)
- Typical: `127.0.0.1:8080`
- Confirm/Save works; **user photo Storage is not available** in this mode

### Visitor Auth + Firestore + Storage (recommended for photo persistence)

```bash
npm run emulators:judge
```

- Config: `firebase.emulator.judge-integration.json`
- Project: `demo-fieldproof-judge-integration`
- Auth `:9098`, Firestore `:8083` (`firestore.rules`), Storage `:9199` (`storage.rules`), hub `:4403`

Example `.env.local` visitor flags (do **not** point visitor mode at founder `:8080`):

```bash
VITE_PERSISTENCE_MODE=visitor
VITE_USE_FIRESTORE_EMULATOR=true
VITE_FIRESTORE_EMULATOR_HOST=127.0.0.1
VITE_FIRESTORE_EMULATOR_PORT=8083
VITE_AUTH_EMULATOR_HOST=127.0.0.1
VITE_AUTH_EMULATOR_PORT=9098
VITE_STORAGE_EMULATOR_HOST=127.0.0.1
VITE_STORAGE_EMULATOR_PORT=9199
VITE_JUDGE_PROJECT_ID=demo-fieldproof-judge-integration
```

Deployable `firestore.rules` and `storage.rules` are the visitor-scoped production rules; the emulator configs load these same files. `firestore.judge.rules` / `storage.judge.rules` are byte-identical mirrors (a unit test fails on drift). Nothing in this README deploys rules.

## App Check (localhost)

App Check is required for Firebase AI Logic. Localhost cannot pass normal reCAPTCHA attestation.

**Do not add `localhost` to production reCAPTCHA allowed domains.**

On localhost DEV only, the app sets `self.FIREBASE_APPCHECK_DEBUG_TOKEN = true` **before** `initializeAppCheck` so the SDK can print a debug token in the console. Register that token in Firebase Console → App Check → Manage debug tokens.

- Never commit a concrete debug token UUID.
- Never display it in the product UI.
- If leaked, delete it in the Console immediately.
- Production / release builds must not enable the debug provider (`npm run verify:production-build` checks for this).

## Start the app

```bash
npm run dev
```

Open `http://localhost:5173` (or your configured Vite host/port) in desktop Chrome.

## Tests and build

```bash
npm test
npm run build
npm run verify:production-build
```

Emulator-backed suites (separate processes; never use to wipe founder data):

```bash
npm run test:integration          # isolated FS :8081
npm run test:rules                # isolated rules harness
npm run test:judge-integration    # visitor Auth/FS
npm run test:storage-rules        # Storage rules unit tests
npm run test:photo-evidence       # visitor photo SDK proof (scripted)
```

`npm test` does **not** start emulators or call live paid inference.

## Controlled cloud fallback

`PREFER_ON_DEVICE` itself uses the cloud model automatically when the browser has no on-device model; that is why the first Analyze of a session requires the cloud-processing disclosure to be accepted.

If on-device inference fails at runtime, the Capture UI may offer cloud recovery. The user must **confirm** before `ONLY_IN_CLOUD` runs. Automatic cloud retry after an on-device runtime failure is disabled in product policy.

Cloud calls still require a valid App Check token and may incur quota/billing on a real Firebase project. This repo does not authorize billing changes.

## Security / IP boundaries

- Synthetic / licensed demo assets only in the publication tree
- No employer/client field photos in the intended public commit
- No credentials or App Check debug token values in git
- Production Firestore/Storage access is limited client-side to the authenticated visitor's own paths; server-side, the deployed deny-all rules still reject every request until a founder-authorized rules gate
- Demo actor names/roles are **simulations**, not authorization
- AI proposals are unverified; humans own Confirm and lifecycle decisions
