# FieldProof Hybrid Inference Spike

Minimal, isolated TypeScript browser harness to validate **real** Firebase AI Logic Hybrid Inference for the Google #BuildHybridAI 2026 hackathon.

This is a technical feasibility spike only. It is **not** the FieldProof product MVP.

Official references:

- [Hybrid inference get started (Web)](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started)
- [Hybrid configuration options (Web)](https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options)
- [App Check debug provider (Web)](https://firebase.google.com/docs/app-check/web/debug-provider)

## Requirements

- Node.js 20+ (tested with Node 24)
- Desktop Chrome 139+ for on-device inference
- Firebase project `fieldproof-hybrid` with:
  - Firebase Web App registered
  - Gemini Developer API configured in Firebase AI Logic
  - App Check with reCAPTCHA Enterprise
  - Firebase AI Logic App Check enforcement enabled
- Founder-provided Firebase Web config + reCAPTCHA Enterprise **site key**

## Setup

```bash
npm install
copy .env.example .env.local
```

Edit `.env.local` with real values from Firebase Console → Project settings → Your apps, and App Check → Apps (reCAPTCHA Enterprise site key).

Do **not** invent configuration values. Do **not** commit `.env.local`.

## GATE 4.1 — local Firestore emulator (required for Confirm and Save)

Persistence is **emulator-only**. This spike does not write to production Firestore.

```bash
npm run emulators:firestore
```

Uses `firebase.emulator.json` + `firestore.emulator.rules` (open, local-only).

Default deployable `firestore.rules` remain **deny-all**. Do **not** run `firebase deploy`.

Optional `.env.local` keys (defaults shown in `.env.example`):

- `VITE_USE_FIRESTORE_EMULATOR=true`
- `VITE_FIRESTORE_EMULATOR_HOST=127.0.0.1`
- `VITE_FIRESTORE_EMULATOR_PORT=8080`

## GATE 4.8c — visitor-scoped persistence (optional, isolated)

Default product mode remains **legacy** flat `issues/` on the founder/dev emulator (`:8080`).

To exercise Anonymous Auth + `visitors/{uid}/issues` against committed `firestore.judge.rules` (never production):

```bash
npm run emulators:judge
```

Uses `firebase.emulator.judge-integration.json`:

- Project: `demo-fieldproof-judge-integration`
- Auth emulator: `127.0.0.1:9098`
- Firestore emulator: `127.0.0.1:8083` with `firestore.judge.rules`

Then set in `.env.local` (do **not** use port `8080` in visitor mode):

```bash
VITE_PERSISTENCE_MODE=visitor
VITE_FIRESTORE_EMULATOR_HOST=127.0.0.1
VITE_FIRESTORE_EMULATOR_PORT=8083
VITE_AUTH_EMULATOR_HOST=127.0.0.1
VITE_AUTH_EMULATOR_PORT=9098
VITE_JUDGE_PROJECT_ID=demo-fieldproof-judge-integration
```

Automated Client SDK suite (owns its emulator processes; never touches `:8080`):

```bash
npm run test:judge-integration
```

Production `firestore.rules` stay deny-all. `firestore.judge.rules` are **not** deployed by this gate. Demo Worker/Foreman/Verifier labels are not Auth roles.

## Start localhost test

```bash
npm run dev
```

Open `http://localhost:5173` in desktop Chrome.

### Chrome on-device prerequisites

1. Chrome Desktop ≥ 139
2. Enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`
3. Restart Chrome
4. Optionally pre-download Gemini Nano via Chrome DevTools (see Firebase docs)

## App Check debug token (localhost)

App Check is enforced for Firebase AI Logic. Localhost cannot pass reCAPTCHA attestation.

**Do not add `localhost` to reCAPTCHA allowed domains.**

This harness sets `self.FIREBASE_APPCHECK_DEBUG_TOKEN = true` **only on localhost**, **before** `initializeAppCheck`.

### Register the debug token

1. Run `npm run dev` and open the app on localhost.
2. Open Chrome DevTools → Console.
3. Find a log similar to: `AppCheck debug token: "…uuid…"`.
4. Firebase Console → **Security → App Check → Apps**.
5. Open the overflow menu for **FieldProof Hybrid Web** → **Manage debug tokens**.
6. Register the token from the console.
7. Reload the page, then run cloud / hybrid tests.

Keep the debug token private. Never commit it. Never display it in the UI. If leaked, delete it in the console immediately.

## Test controls

### GATE 4.1 — product vertical slice

1. Choose synthetic JPEG or PNG fixture
2. Enter worker note + location (blank → `unknown`)
3. **Analyze with AI** → real Hybrid `PREFER_ON_DEVICE` structured proposal
4. Review/edit AI fields (unverified). Worker location stays authoritative.
5. **Confirm and Save** → one OPEN issue in emulator + audit event
6. **Reject Proposal** → no write
7. Reload / refresh → load saved issue by id

### GATE 4.2 — read-only Issue Board

1. Board loads issues via Firestore `getDocs` (emulator only)
2. Default filter: unresolved statuses (excludes `VERIFIED_CLOSED` unless chosen)
3. Filters: status, blocker, responsible person (`Unassigned` when missing)
4. **Refresh board** performs a fresh read

### GATE 4.3 — read-only Issue Detail + audit

1. Select a board card
2. Fresh `getDoc` loads persisted fields (missing optionals → Not specified / Unknown / Unassigned)
3. `getDocs` loads `issues/{id}/audit` history
4. No writes and no status transitions while viewing

### GATE 1 — text hybrid

| Control | Action |
| --- | --- |
| **A. Initialize device model** | User-click call to `initializeDeviceModel()` with progress |
| **B. ONLY_ON_DEVICE** | `InferenceMode.ONLY_ON_DEVICE` + `generateContent` |
| **C. ONLY_IN_CLOUD** | `InferenceMode.ONLY_IN_CLOUD` + `generateContent` |
| **D. PREFER_ON_DEVICE** | `InferenceMode.PREFER_ON_DEVICE` + fallback behavior |

### GATE 2 — image + structured JSON (synthetic fixtures only)

| Control | Action |
| --- | --- |
| **E. JPEG ONLY_ON_DEVICE** | Synthetic JPEG + multimodal `generateContent` |
| **F. PNG ONLY_ON_DEVICE** | Synthetic PNG + multimodal `generateContent` |
| **G. JPEG ONLY_IN_CLOUD** | Synthetic JPEG cloud multimodal |
| **H. Structured JSON ONLY_ON_DEVICE** | `onDeviceParams.promptOptions.responseConstraint` |
| **I. Structured JSON ONLY_IN_CLOUD** | `inCloudParams.generationConfig.responseMimeType` + `responseSchema` |
| **J/K. Combined JPEG + JSON** | Multimodal + structured (on-device / in-cloud) |

Each inference test reports:

- requested mode
- actual `result.response.inferenceSource` from the SDK
- `result.response.text()`
- elapsed time
- JSON parse / required-field validation (structured tests)
- real errors (with sensitive values redacted)

Success is only claimed when the SDK returns a valid result. Sources are never hardcoded. AI JSON is always an **unverified proposal**. No automatic cloud/device inference — founder clicks only.

## GATE 4.7b — isolated multi-issue emulator integration

Multi-issue reliability tests use a **dedicated** Firestore emulator on
`127.0.0.1:8081` with project id `fieldproof-hybrid-test`
(`firebase.emulator.test.json`). They never write to the founder/dev emulator
on port `8080`.

```bash
# Full suite: start isolated emulator → integration tests → export →
# restart with --import → restore verification → stop
npm run test:integration
```

Manual isolated emulator (optional):

```bash
npm run emulators:firestore:test
# in another shell, with the test emulator already running:
npx vitest run --config vitest.integration.config.ts
```

Export / import:

```bash
# Official Firebase CLI (while isolated test emulator is running):
npx firebase-tools emulators:export ./.emulator-test-snapshots/gate47b-official-cli --force --only firestore --project fieldproof-hybrid-test

# Clean restart from an official export (does not touch the :8080 founder session):
npx firebase-tools emulators:start --only firestore --config firebase.emulator.test.json --project fieldproof-hybrid-test --import ./.emulator-test-snapshots/gate47b-official-cli
```

On some Windows hosts, `emulators:export` can fail with `EPERM` during the
final rename. `npm run test:integration` still proves restore using a durable
JSON snapshot under `.emulator-test-snapshots/gate47b-latest/`
(`scripts/snapshot-test-emulator.mjs` + `scripts/restore-snapshot-to-emulator.mjs`),
always against port `8081` only.

Snapshots under `.emulator-test-snapshots/` are gitignored. Do **not** import
test data over the founder/dev emulator database.

Seeded documents use `inferenceSource: synthetic_test_seed` and are **not**
AI inference evidence.

## Build / unit tests

```bash
npm run build
npm test
```

Live emulator integration tests are **not** part of `npm test`; use
`npm run test:integration`.

## Security / IP boundaries

- Synthetic construction prompt / fixtures only
- No employer/client data
- No credentials in git
- No public repo / deployment from this spike
- No billing changes
- No production Firestore writes from GATE 4.1
- Firebase SDK only (`firebase/app`, `firebase/app-check`, `firebase/ai`, `firebase/firestore`) — no direct Chrome `LanguageModel` calls, Genkit, REST mocks, or AI Studio substitutes in the harness path
