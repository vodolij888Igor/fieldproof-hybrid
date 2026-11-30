<div align="center">

<img src="docs/readme-media/brand-mark.png" alt="UnfiniTRA AI mark" width="72" />

# UnfiniTRA AI

### AI-Powered Unfinished Work & Exception Control

**Capture what is unfinished. Understand what is blocking progress.<br/>
Keep every issue visible until a person verifies completion.**

English **Web / Chrome** competition MVP for Google **[#BuildHybridAI 2026](https://firebasehybridaihackathon.devpost.com/rules)** — powered by real [Firebase AI Logic Hybrid Inference](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started).

[**Live demo**](https://unfinitra-ai.web.app) · [**Source**](https://github.com/vodolij888Igor/unfinitra-ai) · [**Apache-2.0**](./LICENSE)

<em>No registration — Anonymous Authentication opens a guest session automatically.</em>

<br/>

<img src="docs/readme-media/01-home.png" alt="UnfiniTRA AI Home screen with approved brand, hero, and How it Works" width="100%" />

<p><sub>Production Home — https://unfinitra-ai.web.app</sub></p>

</div>

---

## The problem

On construction and field jobs, work is constantly interrupted by missing materials, inaccessible areas, damaged components, and trade dependencies.

Those exceptions often disappear into phone photos, chat threads, handwritten notes, and memory. A job can look complete while unfinished work is still blocking the next trade — and nobody can reconstruct what happened.

UnfiniTRA AI exists to make unfinished work **visible, reviewable, and trackable** until a person verifies completion.

---

## The solution

| Step | What happens |
| --- | --- |
| **Capture** | Worker attaches a JPEG/PNG, writes a short note, and records location |
| **Analyze** | Real Firebase AI Logic Hybrid Inference proposes a structured issue draft |
| **Review** | A person edits, confirms, or rejects the unverified proposal |
| **Track** | Issues persist with blockers, ownership/readiness labels, and filters |
| **Verify** | Human-driven lifecycle transitions + append-only audit history |

**AI proposes. Humans decide. The system tracks.**

AI does **not** certify safety, perform physical inspection, or close work on its own.

---

## Product walkthrough

### 1. Capture the exception

Load a photo (or a synthetic practice example), describe what you see, and set the worker location. Location stays **authoritative** — AI does not overwrite it on confirm.

<img src="docs/readme-media/02-capture-issue.png" alt="Capture Issue with example pipe photo, worker note, location, and Analyze with AI" width="100%" />

<p><sub>Production Capture Issue — practice example loaded (not a real jobsite photo). Analyze was not run for this documentation capture.</sub></p>

### 2. Human review before anything is saved

Every proposal is an **unverified draft**. Editable fields, Confirm, and Reject keep people in control.

<img src="docs/readme-media/04-human-review.png" alt="Human review panel with TEST PROPOSAL banner stating not AI inference" width="100%" />

<p><sub><strong>Isolated synthetic UI fixture</strong> (local judge emulator). Banner explicitly reads <code>TEST PROPOSAL — NOT AI INFERENCE</code>. This documents the review controls — not a live Hybrid SDK response.</sub></p>

### 3. Track unfinished work on the Issue Board

Confirmed issues appear on the board with status, blocker flag, location, and next action.

<img src="docs/readme-media/05-issue-board.png" alt="Issue Board with Missing Pipe Coupling OPEN blocker and detail overview" width="100%" />

<p><sub><strong>Isolated synthetic demo</strong> (Anonymous Auth + judge emulator). Demo sample <code>demo-sample-missing-pipe-coupling</code> — not production visitor data.</sub></p>

### 4. Ownership, readiness, and lifecycle

Responsible person and readiness are human-entered labels (simulation UI — not production RBAC). Lifecycle actions are human-initiated through the normal UI — AI cannot authorize status changes.

<img src="docs/readme-media/06-issue-detail.png" alt="Issue detail Lifecycle tab showing Human Lifecycle Actions with OPEN status and Apply Transition" width="100%" />

<p><sub>Isolated synthetic demo — Lifecycle controls before transition (<code>OPEN</code>, next status <code>BLOCKED</code>, Apply Transition).</sub></p>

<img src="docs/readme-media/06b-lifecycle-after-transition.png" alt="Issue Board after genuine OPEN to BLOCKED lifecycle transition via UI" width="100%" />

<p><sub>Same isolated session after a real UI transition: board + detail show <code>BLOCKED</code> (not a direct Firestore edit).</sub></p>

### 5. Audit history stays attached

Every create/transition records who acted, when, and how the record was formed — including a truthful `inferenceSource` marker on create events.

<img src="docs/readme-media/07-audit-history.png" alt="Audit History showing Status transition OPEN to BLOCKED and synthetic create event" width="100%" />

<p><sub>Isolated synthetic demo — Audit History after the UI transition: <code>Status transition</code> (<code>OPEN → BLOCKED</code>, actor Demo Foreman A) plus the original create event marked <code>SYNTHETIC DEMO SAMPLE — NOT AI INFERENCE</code>.</sub></p>

---

## Real Hybrid AI — the competition differentiator

UnfiniTRA AI uses the official **Firebase AI Logic** JavaScript SDK with hybrid inference — not a mocked model and not a screenshot of fake output.

### What the product actually does

- Package: `firebase` ^12.5+ (`firebase/ai`, App Check, Auth, Firestore, Storage)
- Init: `getAI` + `GoogleAIBackend` + `getGenerativeModel` with hybrid `InferenceMode`
- Product Analyze uses **`InferenceMode.PREFER_ON_DEVICE`**
- Per Firebase docs/SDK behavior, this mode can use the **cloud model when no on-device model is available**
- Before the first Analyze of a session, the user sees a **cloud-processing disclosure** and must accept; declining sends nothing
- The SDK-reported **`inferenceSource`** is shown on proposals (`on_device` or `in_cloud`)
- Controlled recovery may request **`ONLY_IN_CLOUD`** only after a separate explicit confirmation
- App Check uses **reCAPTCHA Enterprise** in production (`debug` provider is localhost DEV-only)

### Why hybrid matters here

| Mode | Value for field exceptions |
| --- | --- |
| **`on_device`** | Keeps photo + note on the device when Chrome’s on-device model is available |
| **`in_cloud`** | Preserves Analyze availability when on-device is missing — only after consent |

On-device inference requires **desktop Chrome ≥ 139** and the Prompt API multimodal flag. Availability depends on the machine and model download state. This app does **not** claim universal offline operation.

### Verified evidence (honest)

- Founder-verified production runs observed both **`on_device`** and **`in_cloud`** inference sources.
- New branded domain successfully returned a real cloud inference response (founder-verified).
- Documentation screenshots in this README **intentionally do not** invoke paid Analyze solely for media. Hybrid Diagnostics below shows the production connection panel with **App Check debug mode: off** and empty inference fields until a check is run.

<img src="docs/readme-media/08-hybrid-diagnostics.png" alt="Diagnostics connection status on production showing App Check debug mode off" width="100%" />

<p><sub>Production Diagnostics — connection metadata only. No diagnostic AI buttons were pressed for this capture.</sub></p>

---

## Human-in-the-loop safety

- AI output is always an **unverified proposal**
- Worker location from capture remains authoritative
- Confirm writes one OPEN issue + audit; Reject writes nothing
- Demo Worker / Foreman / Verifier labels are **simulation UI**, not real Auth RBAC
- AI cannot authorize lifecycle transitions or mark work verified-closed

---

## Issue lifecycle

Human-driven states implemented in the product:

```mermaid
stateDiagram-v2
  [*] --> OPEN: Confirm and Save
  OPEN --> BLOCKED: Worker/Foreman
  BLOCKED --> READY_TO_RESUME: Foreman
  READY_TO_RESUME --> WORK_REPORTED_DONE: Worker
  WORK_REPORTED_DONE --> PENDING_VERIFICATION: Worker/Foreman
  PENDING_VERIFICATION --> VERIFIED_CLOSED: Verifier
  PENDING_VERIFICATION --> REOPENED: Verifier/Foreman
  VERIFIED_CLOSED --> REOPENED: Foreman/Verifier
  REOPENED --> BLOCKED: Worker/Foreman
  REOPENED --> READY_TO_RESUME: Foreman
```

Blockers, readiness text, and audit events stay attached to the issue so unfinished work cannot silently vanish.

---

## Architecture

```mermaid
flowchart TB
  subgraph Browser["Desktop Chrome — browser / client"]
    UI[Browser UI<br/>Home · Capture · Board · Diagnostics]
    HybridSDK[Firebase AI Logic Hybrid SDK<br/>runs in the client]
    OnDevice[On-device model<br/>executes in desktop Chrome]
    AuthClient[Firebase Authentication<br/>Anonymous Auth client]
    AppCheck[App Check client<br/>reCAPTCHA Enterprise]
  end

  subgraph Consent["Consent-controlled cloud use"]
    Disclose[Cloud-processing disclosure<br/>accept before any cloud Analyze request]
  end

  subgraph FirebaseCloud["Firebase project fieldproof-hybrid"]
    CloudGemini[Cloud Gemini inference<br/>Firebase AI Logic backend]
    FS[(Cloud Firestore<br/>visitors/uid/issues + audit)]
    ST[(Cloud Storage<br/>evidence photos)]
    Host[Firebase Hosting<br/>unfinitra-ai.web.app]
  end

  Host --> UI
  UI --> HybridSDK
  HybridSDK -->|"PREFER_ON_DEVICE"| OnDevice
  UI -->|"before cloud Analyze"| Disclose
  Disclose -->|"accepted — then cloud request"| HybridSDK
  HybridSDK -->|"cloud path after consent"| CloudGemini
  UI --> AuthClient --> FS
  UI --> ST
  AppCheck --> HybridSDK
  AppCheck --> CloudGemini
```

On-device inference runs **inside desktop Chrome**, not inside Firebase Cloud. Cloud Gemini is used only after the user accepts the cloud-processing disclosure — consent happens before the cloud inference request is sent.

| Layer | Implementation |
| --- | --- |
| UI | TypeScript, Vite, product shell (Home / Capture / Board / Diagnostics) |
| AI | Firebase AI Logic Hybrid · `PREFER_ON_DEVICE` · structured JSON proposal |
| Auth | Firebase Anonymous Authentication (no signup) |
| Data | Visitor-scoped Firestore `visitors/{uid}/issues` + audit |
| Photos | Cloud Storage under `visitors/{uid}/issues/{issueId}/evidence/…` (≤ 5 MiB) |
| Hosting | Firebase Hosting site `unfinitra-ai` → https://unfinitra-ai.web.app |

Technical Firebase project ID remains `fieldproof-hybrid`. Legacy Hosting backup: https://fieldproof-hybrid.web.app

---

## Try the live demo

1. Open **[https://unfinitra-ai.web.app](https://unfinitra-ai.web.app)**
2. Wait for **Visitor connected** (Anonymous Auth — no registration)
3. Go to **Capture Issue**
4. Optionally open **Try with an example photo** and load a synthetic practice case
5. Read the cloud disclosure, then **Analyze with AI** (may use on-device or cloud)
6. Review the draft → **Confirm and Save** or **Reject**
7. Open **Issue Board** → inspect detail, lifecycle, and audit

Guest sessions are **isolated** — judges do not automatically see another visitor’s issues.

**Chrome tip for on-device:** Desktop Chrome ≥ 139, enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`, restart, optionally pre-download the on-device model (see Firebase Hybrid docs).

---

## Run locally

```bash
npm install
cp .env.example .env.local
npm run dev
```

Windows PowerShell: `Copy-Item .env.example .env.local` (instead of `cp`).

Open `http://localhost:5173` in desktop Chrome.

Fill `.env.local` from Firebase Console (Web app config + reCAPTCHA Enterprise **site key**).
**Do not invent values. Do not commit `.env.local`.**

### Environment variable names only

`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY`

Local emulator / mode flags (see `.env.example`): `VITE_USE_FIRESTORE_EMULATOR`, emulator host/port vars, `VITE_PERSISTENCE_MODE`, `VITE_JUDGE_PROJECT_ID`, `VITE_E2E_TEST_PROPOSAL` (DEV harness only).

### Emulators

```bash
npm run emulators:firestore   # legacy flat issues/ — typically :8080
npm run emulators:judge       # visitor Auth+Firestore+Storage on isolated ports
```

Do **not** point visitor mode at a founder legacy `:8080` session you do not own.

### Production build verify

```bash
npm test
npm run build:release
npm run verify:production-build
```

Intended Hosting deploy (authorized gates only):

```bash
firebase deploy --only hosting:primary --project fieldproof-hybrid
```

Deploys `dist/` to Hosting site **`unfinitra-ai` only** (does not deploy Security Rules).

---

## Testing & verification (scope)

| Area | Status |
| --- | --- |
| Unit tests | 237 passing locally (GATE 6.5 era) |
| Firestore / Storage rules tests | Isolated emulator suites |
| Production Anonymous Auth | Verified on live Hosting |
| Production Firestore / Storage / lifecycle | Founder-verified previously |
| Hybrid `on_device` + `in_cloud` | Founder-observed on real Analyze runs |
| App Check token deep audit | Not claimed as complete in this README |
| Universal browser / mobile on-device | Not claimed |

`npm test` does not start emulators or call live paid inference.

---

## Limitations & license

- On-device AI: desktop Chrome prerequisites; not guaranteed on every machine
- Cloud Analyze requires consent and may incur Firebase / Google AI usage
- Visitor data is scoped to the anonymous UID; sessions are not shared automatically
- AI never certifies physical safety or regulatory compliance
- Synthetic demo photos are **examples**, not real jobsite evidence — see `public/demo-assets/PROVENANCE.md` and `public/approved-home/PROVENANCE.md`

**License:** [Apache License 2.0](./LICENSE)
**Attribution / provenance / trademarks:** [NOTICE](./NOTICE)

---

<div align="center">

**UnfiniTRA AI** — unfinished work, kept visible.

[Live demo](https://unfinitra-ai.web.app) · [GitHub](https://github.com/vodolij888Igor/unfinitra-ai)

</div>
