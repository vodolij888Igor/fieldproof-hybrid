# Approved Home assets — provenance

Founder-supplied photographic and brand surfaces for Home visual fidelity.
See `docs/APPROVED_HOME_ASSET_MAPPING.md` for the live URL → element mapping.

| File | Role | Current pixels | Notes |
| --- | --- | --- | --- |
| `brand-mark.png` | Geometric turquoise mark (preserve current corrected logo) | 176×208 | Do not replace |
| `hero-approved-worker.jpg` | Hero right photograph | 486×197 | Matches `hero-photo-reference.jpeg`; soft at large DPR |
| `capture-card-photo.png` | Capture Issue card photograph | 720×900 | Regenerated from `public/demo-assets/home-card-capture.jpg` (1152×864) — phone/hand subject |
| `board-card-photo.png` | Issue Board card photograph | 720×900 | Regenerated from `public/demo-assets/home-card-board.jpg` (1152×864) — scaffolding |
| `diagnostics-card-photo.png` | Diagnostics card photograph | 720×900 | Regenerated from `public/demo-assets/home-card-diagnostics.jpg` (1152×864) — full laptop |
| `recent-scaffold-photo.png` | Recent Issues example thumb | 320×320 | From `demo-assets/area-inaccessible.jpg` (1280×720) |
| `recent-pipe-photo.png` | Recent Issues example thumb | 320×320 | From `demo-assets/missing-pipe-coupling.jpg` (1280×720) |

**Compositing pass note:** Earlier `*-card-photo.png` files were tiny screenshot crops from `cards-how-recent-reference.jpeg` (~120–165×155 intrinsic). CSS cannot recover that resolution. Same-subject higher-res files already in `public/demo-assets/` were written into the mandatory URLs above.

These are **not** worker-uploaded evidence. Synthetic Recent thumbs must remain labeled **Example**.

Older extract crops (`hero-worker.jpg`, `card-*.jpg`, `sidebar-ribbons.png`) are superseded for Home photography by the mandatory files above and must not be referenced by `index.html`.
