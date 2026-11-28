# Approved Home Asset Mapping

**Status:** Founder-approved Home graphic assets for competition visual fidelity.
**Directory:** `public/approved-home/`
**Rule:** Use these browser paths in the live Home UI. Do not substitute alternate photographs.

## Mandatory photographic surfaces

| Role | Source file | Browser URL | Rendered element |
| --- | --- | --- | --- |
| Hero worker photo | `hero-approved-worker.jpg` (1280×720; exact bytes of `public/demo-assets/home-hero-worker.jpg`, Cursor GenerateImage synthetic 2026-11-21; founder-approved competition use 2026-11-28) | `/approved-home/hero-approved-worker.jpg` | `.home-hero-media img` |
| Capture Issue card photo | `capture-card-photo.png` | `/approved-home/capture-card-photo.png` | `.home-feature-card[data-workspace-jump="capture"] .home-feature-photo` |
| Issue Board card photo | `board-card-photo.png` | `/approved-home/board-card-photo.png` | `.home-feature-card[data-workspace-jump="board"] .home-feature-photo` |
| Diagnostics card photo | `diagnostics-card-photo.png` | `/approved-home/diagnostics-card-photo.png` | `.home-feature-card[data-workspace-jump="diagnostics"] .home-feature-photo` |
| Recent scaffold example | `recent-scaffold-photo.png` | `/approved-home/recent-scaffold-photo.png` | Recent issue thumb for `area-inaccessible` synthetic fixtures |
| Recent pipe example | `recent-pipe-photo.png` | `/approved-home/recent-pipe-photo.png` | Recent issue thumb for `missing-pipe-coupling` synthetic fixtures |

## Brand mark (preserve current corrected mark)

| Role | Source file | Browser URL | Rendered element |
| --- | --- | --- | --- |
| Geometric logo | `brand-mark.png` | `/approved-home/brand-mark.png` | `img.brand-mark` |

## Design references (not page backgrounds)

| File | Role |
| --- | --- |
| `scripts/design-references/home/home-approved-reference.png` | Full-screen visual target |
| `scripts/design-references/home/sidebar-reference.jpeg` | Sidebar fidelity |
| `scripts/design-references/home/hero-text-reference.jpeg` | Hero copy / benefits |
| `scripts/design-references/home/hero-photo-reference.jpeg` | Hero crop guide |
| `scripts/design-references/home/cards-how-recent-reference.jpeg` | Cards / How / Recent |

## Integrity rules

- Photographs may be reused with `object-fit` / crop positioning.
- Do **not** rasterize interactive controls, headings, buttons, or entire panels as a screenshot background.
- Recent thumbs above are **Example** decorative surfaces for known synthetic fixtures only — never label them as worker-uploaded evidence.
- Empty Firestore → truthful empty state (no fake production records).
