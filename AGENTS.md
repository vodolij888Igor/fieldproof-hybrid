# UnfiniTRA AI — Agent instructions

Public product name: **UnfiniTRA AI** (GATE 6.4A / 6.5B).
Company: **KOSYLORD SYSTEMS**.
GitHub repository: **`https://github.com/vodolij888Igor/unfinitra-ai`**.
Primary Hosting: **`https://unfinitra-ai.web.app`** (deploy target `hosting:primary`).
Legacy Hosting backup: `https://fieldproof-hybrid.web.app`.
Technical Firebase project ID remains **`fieldproof-hybrid`**.

## Founder Firestore emulator safety (mandatory)

The founder/dev persistence path is **legacy Firestore Emulator**:

- Project: `fieldproof-hybrid`
- Host/port: `127.0.0.1:8080`
- Collection: `issues/` (flat)

This emulator holds **in-memory** data. Force-killing it without a prior `emulators:export` destroys unexported records.

### Explicitly prohibited

- Broad Java process kills (`Get-Process java | Stop-Process`, `Stop-Process -Name java`, killing all JVMs)
- `taskkill` against shared/unowned emulator processes (only kill PIDs **this session spawned** and owns)
- Killing, resetting, or reclaiming founder port **8080**
- `clearFirestore`, collection wipes, or reseeding founder records from test scripts
- Importing a snapshot **over** a running founder emulator without explicit founder approval
- Destructive integration/rules/E2E suites against project `fieldproof-hybrid` on port **8080**

### Required for destructive suites

Use **isolated** demo/test projects and ports only (e.g. `:8081` / `:8082` / `:8083`, `demo-*` / `*-test` project IDs). Never retarget founder `:8080`.

### Before any risky work

Prefer export to a **new** timestamped folder under `.qa-screenshots/`. See `docs/FOUNDER_LOCAL_DATA_SAFETY.md`.

### UI honesty

Never present a configured Firebase `projectId` as proof of a live backend connection. Distinguish **empty collection** from **backend unavailable**.
