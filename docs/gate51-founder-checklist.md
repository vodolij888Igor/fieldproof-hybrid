# GATE 5.1 — Founder release readiness checklist

Do **not** perform Console/deploy actions until explicitly authorized.
GATE 5.1 prepares configuration and safety evidence only.

## Before first Hosting deploy

1. **Anonymous Authentication**
   - Firebase Console → Authentication → Sign-in method
   - Enable **Anonymous** for project `fieldproof-hybrid`
   - Do not enable unrelated providers for this MVP

2. **Production Firestore rules (review only)**
   - Candidate rules: `firestore.judge.rules` (visitor-scoped)
   - Deployable rules today: `firestore.rules` (**deny-all**) — keep until separately authorized
   - Do **not** deploy `firestore.emulator.rules` or `firestore.judge.rules` from GATE 5.1

3. **App Check + reCAPTCHA Enterprise domains**
   - Register Firebase Hosting domains for the production reCAPTCHA Enterprise key
     - `unfinitra-ai.web.app` *(primary)*
     - `unfinitra-ai.firebaseapp.com` *(if used)*
     - `fieldproof-hybrid.web.app` *(legacy backup)*
     - `fieldproof-hybrid.firebaseapp.com`
     - any custom domain later attached to Hosting
   - **Never** add `localhost` to the production reCAPTCHA key
   - Confirm App Check uses **reCAPTCHA Enterprise** (not debug provider) for the Web app
   - Review enforcement metrics for Firebase AI Logic / Firestore before enabling enforcement if not already on

4. **Quotas, billing, abuse protection**
   - Confirm Blaze/billing expectations for Hybrid AI + App Check assessments
   - Review abuse protection / App Check risk threshold
   - Confirm no unintended open security rules in production

5. **Production build env (local/CI)**
   - Prefer `npm run build:release` (forces visitor + emulator-off + E2E-off; does not read/print `.env.local`)
   - Committed `.env.production` carries non-secret release policy overrides
   - Real `VITE_FIREBASE_*` + `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY` for `fieldproof-hybrid` remain in founder local/CI env
   - Then: `npm run verify:production-build` (release build already runs verify)

6. **Authorize Hosting deploy (later gate)**
   - Intended command shape: `firebase deploy --only hosting:primary --project fieldproof-hybrid`
   - Target `primary` maps to Hosting site `unfinitra-ai` only (legacy `fieldproof-hybrid` site is not auto-deployed)
   - Do **not** include Firestore rules deploy until separately authorized
   - Client still refuses production Firestore writes until a dedicated write gate

7. **Post-deploy Hybrid smoke (hosted Chrome)**
   - Load Hosting URL over HTTPS
   - Confirm App Check attestation succeeds (no debug provider)
   - Run one **genuine** Hybrid inference only when founder authorizes paid usage
   - Confirm `inferenceSource` reports real `on_device` / `in_cloud`
   - Confirm test proposal injection is absent

## Explicitly out of scope for GATE 5.1

- Enabling Auth / deploying Hosting / changing production rules without founder approval
- Production Firestore writes
- Live paid AI during preparation
- Weakening deny-all rules
