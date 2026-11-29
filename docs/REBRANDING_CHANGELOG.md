# Public product rebranding changelog

## 2026-11-29 — GATE 6.5B (documentation + Hosting target)

| Item | Value |
| --- | --- |
| Primary public Hosting URL | **`https://unfinitra-ai.web.app`** |
| Legacy Hosting backup | `https://fieldproof-hybrid.web.app` (working backup; not auto-deployed by `hosting:primary`) |
| GitHub repository | **`https://github.com/vodolij888Igor/unfinitra-ai`** |
| Firebase project ID | `fieldproof-hybrid` (unchanged) |
| Hosting deploy target | `primary` → site ID `unfinitra-ai` |
| Intended deploy command | `firebase deploy --only hosting:primary --project fieldproof-hybrid` |
| npm package name | `unfinitra-ai` |

## 2026-11-29 — GATE 6.4A (founder-approved)

| Item | Value |
| --- | --- |
| Previous public names | `FieldProof Hybrid` → interim `KOSYLORD UnfiniTRA AI` |
| **Current public name** | **`UnfiniTRA AI`** |
| Official subtitle | `AI-Powered Unfinished Work & Exception Control` |
| Company | **KOSYLORD SYSTEMS** |
| Sidebar | Locked: `Unfini` (white) + `TRA` (turquoise) + gap + `AI` (white); no KOSYLORD text; logo unchanged |
| Founder approval date | **2026-11-29** |
| Functional scope changes | **None** |
| Brand mark asset | Unchanged — `/approved-home/brand-mark.png` |

### Technical identifiers retained (not renamed)

- Firebase project ID: `fieldproof-hybrid`
- Legacy Hosting site / domain: `https://fieldproof-hybrid.web.app` (working backup)
- Primary Hosting site / domain: `https://unfinitra-ai.web.app`
- GitHub repository: `vodolij888Igor/unfinitra-ai` (renamed from `fieldproof-hybrid`)
- Environment variable names (including `FIELDPROOF_*` test harness vars)
- Firestore / Storage path schemas
- Auth identifiers, App Check configuration keys, and schema fields
- Demo fixture paths and historical gate evidence filenames
- Client custom events such as `fieldproof:issues-changed` (internal; not product branding)

Historical documentation and commit messages that refer to **FieldProof Hybrid** remain as traceability evidence of earlier gates. Current user-facing branding is **UnfiniTRA AI**.

## 2026-11-28 — GATE 6.3V (superseded by 6.4A)

Interim public name exploration: `KOSYLORD UnfinTRA AI` / `KOSYLORD UnfiniTRA AI`.
Sidebar wordmark and spacing refined; public identity finalized in GATE 6.4A as **UnfiniTRA AI**.
