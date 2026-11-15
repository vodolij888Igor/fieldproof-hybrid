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

## Build check

```bash
npm run build
```

## Security / IP boundaries

- Synthetic construction prompt only
- No employer/client data
- No credentials in git
- No public repo / deployment from this spike
- No billing changes
- Firebase SDK only (`firebase/app`, `firebase/app-check`, `firebase/ai`) — no direct Chrome `LanguageModel` calls, Genkit, REST mocks, or AI Studio substitutes in the harness path
