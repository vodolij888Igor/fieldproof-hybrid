# README media provenance (GATE 6.6 / 6.6A)

| File | Source | Notes |
| --- | --- | --- |
| `brand-mark.png` | Copy of `public/approved-home/brand-mark.png` | Approved product mark bytes |
| `01-home.png` | Live production `https://unfinitra-ai.web.app` | Guest session; no writes |
| `02-capture-issue.png` | Live production | Example photo loaded locally; **Analyze not run** |
| `04-human-review.png` | Isolated judge emulator + Vite (`VITE_E2E_TEST_PROPOSAL`) | **TEST PROPOSAL — NOT AI INFERENCE**; shows editable fields + Confirm/Reject (GATE 6.6A reframed) |
| `05-issue-board.png` | Isolated judge emulator + Vite | Synthetic demo sample issue (pre-transition board) |
| `06-issue-detail.png` | Isolated judge emulator + Vite | Lifecycle controls before UI transition (GATE 6.6A) |
| `06b-lifecycle-after-transition.png` | Isolated judge emulator + Vite | After genuine UI `OPEN → BLOCKED` (GATE 6.6A) |
| `07-audit-history.png` | Isolated judge emulator + Vite | Audit includes Status transition + create (`SYNTHETIC DEMO SAMPLE`) (GATE 6.6A) |
| `08-hybrid-diagnostics.png` | Live production | Connection panel only; **no AI checks pressed** |

No production Firestore writes, Storage uploads, or paid Analyze calls were performed to create these screenshots.
No founder emulator port `8080` was used.
No suitable previously captured genuine `on_device` / `in_cloud` screenshot with verified provenance was available for README media under the no-paid-AI rule; Hybrid evidence remains founder-verified written claims only.
