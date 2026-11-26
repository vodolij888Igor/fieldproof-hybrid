# Founder local Firestore data safety

## Verified snapshot (GATE 5.4C-R1)

`.qa-screenshots/gate54c-r1-firestore-backup-20261124-215833`

Contains official Firebase `emulators:export` output (`firebase-export-metadata.json` + `firestore_export/`).

## Create a fresh backup (while emulator is running)

Prefer TEMP then copy on Windows (avoids `EPERM` rename into `.qa-screenshots/`):

```powershell
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$temp = Join-Path $env:TEMP "fp-fs-export-$stamp"
$final = ".qa-screenshots/gate54c-r1-firestore-backup-$stamp"
npx firebase-tools emulators:export $temp --only firestore --project fieldproof-hybrid
Copy-Item -Recurse $temp $final
```

Never overwrite an existing backup directory — always use a new timestamp.

## FUTURE controlled restart with `--import`

Only during an intentional stop/start (not while the current founder session must stay up):

```powershell
npx firebase-tools emulators:start --only firestore --config firebase.emulator.json --project fieldproof-hybrid --import .qa-screenshots/gate54c-r1-firestore-backup-20261124-215833
```

**Warning:** `--import` loads snapshot data into emulator memory and can **overwrite** whatever was previously in that emulator process. Do not import over a live session that has unexported newer work.

## Force-kill warning

Force-killing the Java/Firestore emulator (`Stop-Process`, `taskkill` on unowned PIDs, broad JVM kills) **bypasses** normal shutdown and **does not** export. Unexported in-memory data is lost.

## Lost historical record

The founder-created AI issue `3654638b-f72a-4d10-8380-d55362f61cf4` (eight audit events, real `on_device` inference) is **not recoverable**. Recreating a similar issue would be a **new** record — never present it as the original history.

## Isolated tests only

Destructive suites must use isolated ports/projects (`:8081` / `:8082` / `:8083`, demo/test project IDs). Never clear or reset `fieldproof-hybrid` on `:8080`.
