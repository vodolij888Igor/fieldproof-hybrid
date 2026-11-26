# GATE 5.4C — Persistent Photo Evidence (MVP v0.2 amendment)

**Status:** Local emulator / visitor-auth proof path
**Date:** 2026-11-24
**Not production Storage readiness.** Emulator PASS ≠ public judge readiness.

## MVP v0.2 amendment (changelog)

| Item | Change |
|---|---|
| Scope | Persist exact user-selected JPEG/PNG **after human Confirm**, via Firebase Storage |
| Firestore | Stores **references + status only** (never raw bytes / base64) |
| Limit | **5 MiB** max object size (`MAX_PHOTO_EVIDENCE_BYTES`) |
| Paths | `visitors/{uid}/issues/{issueId}/evidence/original.jpg\|png` |
| Binding | `photoBoundIssueId` must equal issue id; UI refuses cross-issue display |
| Home | Still max **3** recent cards; design unchanged |
| Demos | Synthetic fixtures unchanged; never substitute for missing user photos |
| Historical | Metadata-only records remain “Photo not stored” / honest status |
| AI | Capture Analyze / Hybrid inference unchanged; upload does not call AI |

### Cost / security impact

- **Firebase Blaze** is a future production dependency for Storage (and typical AI Logic cloud usage). This gate does **not** enable billing.
- Production `storage.rules` remain **deny-all** until a founder-authorized security/deployment gate.
- Candidate visitor rules: `storage.judge.rules` (emulator/tests only).
- Legacy Firestore emulator mode (**no Auth UID**) cannot securely write visitor Storage paths. Secure proof uses **visitor Anonymous Auth** integration. Legacy user uploads stay `legacy_unavailable` (honest “Photo not stored”).

## Object / reference design

Firestore fields on each issue:

- `photoEvidenceStatus`: `absent` \| `pending` \| `ready` \| `upload_failed` \| `ref_write_failed` \| `legacy_unavailable`
- `photoStoragePath`, `photoContentType`, `photoByteLength`, `photoUploadedAt`, `photoBoundIssueId`

Confirm flow (visitor):

1. Save OPEN issue + `issue_created` audit (`photoEvidenceStatus=pending` for user uploads).
2. Upload session bytes to Storage (exact MIME/size validated).
3. Write `photo_evidence_updated` audit + set status `ready` with path.
4. Partial failures set `upload_failed` or `ref_write_failed` (UI offers Retry; never claims success).

## Local modes

| Mode | Photo persistence |
|---|---|
| Legacy emulator (`:8080`, no Auth UID) | **Not available** — `legacy_unavailable` |
| Visitor Auth + FS + Storage emulators | Full upload + reference + Board/Home/Detail reload |
| Production build | Storage init refused; deny-all rules |

## Production dependencies (later gates)

1. Founder-approved Blaze / Storage enablement
2. Deploy visitor-scoped Storage rules (not deny-all) after security review
3. App Check + Auth for Hosting judges
4. Monitoring / abuse limits for uploads

## Partial-failure handling

| Case | Behavior |
|---|---|
| Issue saved, Storage upload failed | `photoEvidenceStatus=upload_failed`; Retry control; never claims stored |
| Upload ok, Firestore ref write failed | `ref_write_failed` (path retained for retry); honest error |
| Reload mid-upload | Session bytes gone → no silent ready; status stays pending/failed |
| Duplicate Confirm | Create idempotent; ready short-circuits re-upload |
| Legacy no-Auth mode | `legacy_unavailable` — no Storage write; “Photo not stored” |

## Browser UI proof artifacts

Screenshots (visitor Auth + Storage emulator; synthetic 1×1 PNG — thumbs appear as solid color blocks when scaled; download URL is Storage emulator `:9199`):

- `.qa-screenshots/gate54c/01-capture-review-user-png.png`
- `.qa-screenshots/gate54c/02-capture-saved-photo-ready.png`
- `.qa-screenshots/gate54c/03-board-with-photo.png`
- `.qa-screenshots/gate54c/04-detail-with-photo.png`
- `.qa-screenshots/gate54c/05-home-recent-with-photo.png`
- `.qa-screenshots/gate54c/06-board-after-reload.png`
- Evidence JSON: `.qa-screenshots/gate54c/gate54c-ui-evidence.json`
- SDK object proof: `.qa-screenshots/gate54c-photo-evidence/gate54c-evidence.json`

Home recent preview remains capped at **3** cards (unchanged design).

## Test commands

```bash
npm test
npm run build
npm run verify:production-build
npm run test:rules
npm run test:storage-rules
npm run test:photo-evidence
node scripts/capture-gate54c-photo-ui.mjs
npm run test:judge-integration
npm run test:browser-e2e
git diff --check
```

**Emulator PASS ≠ production Storage readiness.** Blaze billing, App Check, and founder-approved deploy of visitor Storage rules remain later gates.
