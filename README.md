# UnfiniTRA AI

English **Web / Chrome** competition MVP for Google **#BuildHybridAI 2026**, by **KOSYLORD SYSTEMS**:
**AI-Powered Unfinished Work & Exception Control**.

Workers capture a field exception (note, location, JPEG/PNG), run **real**
[Firebase AI Logic Hybrid](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started)
inference (`PREFER_ON_DEVICE` with controlled cloud recovery), **human-review**
the unverified AI proposal, then Confirm and Save. Issues persist with a
**deterministic lifecycle**, audit history, and the **original uploaded photo**
in Firebase Storage (visitor mode).

This repository is the **competition entry** for the public product **UnfiniTRA AI**.
Technical Firebase / GitHub identifiers remain `fieldproof-hybrid` for continuity
(see [docs/REBRANDING_CHANGELOG.md](./docs/REBRANDING_CHANGELOG.md)). A public Hosting
domain rename and GitHub repository rename are separate founder-approved gates.

## Judge access (live)

| Item | Detail |
| --- | --- |
| Live app | https://fieldproof-hybrid.web.app *(temporary legacy technical URL)* |
| Account | **No registration** — Firebase **Anonymous Authentication** creates a visitor session |
| Examples | Judges may use the built-in synthetic example photos |
| AI proposals | **Unverified drafts** — require human review before Confirm and Save |
| On-device AI | Verified on **desktop Chrome** (Prompt API / Chrome ≥ 139 prerequisites) |
| Cloud fallback | Available subject to **explicit consent** and runtime model availability |
| Isolation | Judge sessions do **not** automatically share another visitor’s issues |

## License and IP boundary

- **License:** [Apache License 2.0](./LICENSE) (full official text).
- **Founder approval:** Apache-2.0 approved **2026-11-25** for this competition repository only (historical public name: FieldProof Hybrid; current public name: **UnfiniTRA AI**).
- **NOTICE:** See [NOTICE](./NOTICE) for copyright, synthetic-media provenance, and trademark notes.
- **Commercial separation:** Broader **KOSYLORD SYSTEMS** commercial products remain separate unless explicitly stated. Do not assume this Apache grant covers unrelated commercial IP, trademarks, or private data.
- Synthetic demo/Home assets: see `public/demo-assets/PROVENANCE.md` and `public/approved-home/PROVENANCE.md`.

## Release posture (honest)

| Area | Status |
| --- | --- |
| Local Chrome + Firebase emulators | Functional (founder-accepted) |
| Unit / rules / judge / storage-rules tests + production build verify | Functional |
| Deployable visitor-scoped `firestore.rules` / `storage.rules` | In use for production visitor paths; continuously verified by isolated emulator rules tests |
| Production Anonymous Auth | **Verified** — new guest sessions work on the live Hosting site |
| Production Firestore create / readback | **Verified** (founder) |
| Production lifecycle transitions + audit | **Verified** (founder) |
| Production Storage JPEG upload + image readback after refresh | **Verified** (founder) |
| Firebase AI Logic Hybrid | **Verified** — founder observed both `on_device` and `in_cloud` inference sources in tests |
| Firebase Hosting | **Live** — https://fieldproof-hybrid.web.app |
| Not claimed in this README | Universal browser coverage; server-side App Check enforcement audit; mobile on-device AI; full production security property proofs beyond visitor-scoped rules + founder-verified flows |

## Product workflow

1. **Home** — brand-locked landing; Recent Field Issues (max 3) from the same persisted store as the Board.
2. **Capture Issue** — upload/take JPEG or PNG (or synthetic demo fixtures), enter worker note + location.
3. **Analyze with AI** — Firebase AI Logic Hybrid `InferenceMode.PREFER_ON_DEVICE` multimodal structured proposal.
4. **Human review** — edit title/description/category/blocker/next action. Worker location stays authoritative. AI output is an **unverified proposal**.
5. **Confirm and Save** or **Reject** — Confirm writes one OPEN issue + audit; Reject writes nothing.
6. **Issue Board / Detail** — filters, search, ownership/readiness, lifecycle transitions, audit trail.
7. **Photos (visitor mode)** — after Confirm, exact user JPEG/PNG bytes upload to Storage under `visitors/{uid}/issues/{issueId}/evidence/original.jpg|png` (≤ 5 MiB).

### What AI does **not** do

- AI does **not** perform physical safety verification, certification, or automatic closeout.
- Lifecycle transitions are **human-driven** and deterministic; demo Worker / Foreman / Verifier labels are **simulation UI**, not real Auth RBAC.

## Firebase AI Logic Hybrid (actual SDK usage)

- Package: `firebase` ^12.5+ (`firebase/app`, `firebase/app-check`, `firebase/ai`, `firebase/firestore`, `firebase/auth`, `firebase/storage` as used).
- Init: `getAI` + `GoogleAIBackend` + `getGenerativeModel` with hybrid `InferenceMode`.
- Product Analyze requests **`PREFER_ON_DEVICE`**. Per the SDK, this mode **automatically uses the cloud model when no on-device model is available**. Before the first Analyze of a session the user sees a disclosure and must accept cloud processing when needed; declining sends nothing. The SDK-reported `inferenceSource` is shown on every proposal.
- Controlled recovery may request **`ONLY_IN_CLOUD`** only after a separate **explicit per-request confirmation**.
- App Check: `initializeAppCheck` with **reCAPTCHA Enterprise** provider.

On-device inference requires **desktop Chrome ≥ 139** and the Prompt API multimodal flag. Availability depends on the user’s machine and model download state.

## Photo persistence

| Mode | User-upload photo after Confirm |
| --- | --- |
| **Visitor** (Anonymous Auth + visitor paths) | **Persisted** in Storage; Firestore keeps references + `photoEvidenceStatus` (never raw base64 in Firestore) |
| **Legacy** founder Firestore emulator (`:8080`, no Auth UID) | Photo Storage **not available** |
| **Production Hosting** | Real Storage on the production app; founder-verified JPEG upload and reload |

Synthetic fixture illustrations remain labeled **Example**.

## Anonymous visitor isolation

Issues and evidence live under `visitors/{uid}/…`. Each anonymous Auth UID only sees **its own** visitor subtree (per deployable rules, proven in isolated emulator tests). Restoring emulator exports does **not** restore a browser’s anonymous session.

## Requirements

- Node.js 20+ (tested with Node 24)
- Desktop Chrome 139+ for on-device Hybrid inference
- Firebase project with: Web App, Firebase AI Logic (Gemini Developer API), App Check (reCAPTCHA Enterprise), Auth, Firestore, Storage
- Founder-provided Web config + reCAPTCHA Enterprise **site key** (public client values — do not invent them)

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
- `VITE_AUTH_EMULATOR_HOST` / `VITE_AUTH_EMULATOR_PORT`
- `VITE_STORAGE_EMULATOR_HOST` / `VITE_STORAGE_EMULATOR_PORT`
- `VITE_JUDGE_PROJECT_ID`
- `VITE_E2E_TEST_PROPOSAL` — **DEV test harness only**; must stay false for production builds

Committed `.env.production` contains **mode policy flags only** (no secrets).

## Firebase emulators

### Legacy Firestore (flat `issues/`, default DEV)

```bash
npm run emulators:firestore
```

- Config: `firebase.emulator.json` + open `firestore.emulator.rules` (local-only)
- Typical: `127.0.0.1:8080`

### Visitor Auth + Firestore + Storage

```bash
npm run emulators:judge
```

- Config: `firebase.emulator.judge-integration.json`
- Project: `demo-fieldproof-judge-integration`
- Auth `:9098`, Firestore `:8083`, Storage `:9199`, hub `:4403`

Do **not** point visitor mode at founder `:8080`.

## App Check (localhost)

App Check is required for Firebase AI Logic. Localhost cannot pass normal reCAPTCHA attestation.

**Do not add `localhost` to production reCAPTCHA allowed domains.**

On localhost DEV only, the app sets `self.FIREBASE_APPCHECK_DEBUG_TOKEN = true` **before** `initializeAppCheck`. Register that token in Firebase Console → App Check → Manage debug tokens.

- Never commit a concrete debug token UUID.
- Never display it in the product UI.
- Production / release builds must not enable the debug provider (`npm run verify:production-build` checks for this).

## Start the app

```bash
npm run dev
```

Open `http://localhost:5173` in desktop Chrome.

Production Hosting: https://fieldproof-hybrid.web.app

## Tests and build

```bash
npm test
npm run build
npm run verify:production-build
```

Emulator-backed suites (never wipe founder data on `:8080`):

```bash
npm run test:integration
npm run test:rules
npm run test:judge-integration
npm run test:storage-rules
npm run test:photo-evidence
```

`npm test` does **not** start emulators or call live paid inference.

## Controlled cloud fallback

`PREFER_ON_DEVICE` uses the cloud model automatically when the browser has no on-device model; the first Analyze of a session requires the cloud-processing disclosure.

If on-device inference fails at runtime, the Capture UI may offer cloud recovery. The user must **confirm** before `ONLY_IN_CLOUD` runs.

Cloud calls still require a valid App Check token and may incur quota/billing on a real Firebase project.

## Security / IP boundaries

- Synthetic / licensed demo assets only in the publication tree
- No employer/client field photos in the intended public commit
- No credentials or App Check debug token values in git
- Production Firestore/Storage access is limited to the authenticated visitor’s own paths
- Demo actor names/roles are **simulations**, not authorization
- AI proposals are unverified; humans own Confirm and lifecycle decisions
