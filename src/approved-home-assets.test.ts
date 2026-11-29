import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const APPROVED = resolve(ROOT, "public/approved-home");

const MANDATORY = [
  "hero-approved-worker.jpg",
  "capture-card-photo.png",
  "board-card-photo.png",
  "diagnostics-card-photo.png",
  "recent-scaffold-photo.png",
  "recent-pipe-photo.png",
  "brand-mark.png",
] as const;

describe("approved Home graphic assets", () => {
  it("ships mandatory founder-supplied Home photographs", () => {
    for (const name of MANDATORY) {
      expect(existsSync(resolve(APPROVED, name)), name).toBe(true);
    }
    expect(existsSync(resolve(ROOT, "docs/APPROVED_HOME_ASSET_MAPPING.md"))).toBe(
      true,
    );

    const hero = readFileSync(resolve(APPROVED, "hero-approved-worker.jpg"));
    expect(hero[0]).toBe(0xff);
    expect(hero[1]).toBe(0xd8);

    const capture = readFileSync(resolve(APPROVED, "capture-card-photo.png"));
    expect(capture[0]).toBe(0x89);
    expect(capture[1]).toBe(0x50);

    const html = readFileSync(resolve(ROOT, "index.html"), "utf8");
    expect(html).toContain('src="/approved-home/brand-mark.png"');
    expect(html).toContain("<title>UnfiniTRA AI</title>");
    expect(html).toContain('aria-label="UnfiniTRA AI"');
    expect(html).toContain('class="brand-title-word"');
    expect(html).toContain('class="brand-title-unfini">Unfini</span>');
    expect(html).toContain('class="brand-title-tra">TRA</span>');
    expect(html).toContain('class="brand-title-ai">AI</span>');
    expect(html).not.toContain("brand-title-kosylord");
    expect(html).not.toContain(">KOSYLORD<");
    expect(html).toContain("AI-Powered Unfinished Work &amp; Exception Control");
    expect(html).not.toContain('class="brand-tagline"');
    expect(html).not.toContain("FieldProof Hybrid");
    expect(html).not.toMatch(/FieldProof(?!-hybrid)/);
    expect(html).toContain('src="/approved-home/hero-approved-worker.jpg"');
    expect(html).toContain('src="/approved-home/capture-card-photo.png"');
    expect(html).toContain('src="/approved-home/board-card-photo.png"');
    expect(html).toContain('src="/approved-home/diagnostics-card-photo.png"');
    expect(html).not.toContain("View Issue Board");
    expect(html).not.toContain('src="/approved-home/hero-worker.jpg"');
    expect(html).not.toContain("/demo-assets/home-hero-worker.jpg");
    expect(html).not.toContain("sidebar-geo");

    // GATE 6.3V — geometric mark bytes must not change during rebrand.
    const brandMark = readFileSync(resolve(APPROVED, "brand-mark.png"));
    expect(createHash("sha256").update(brandMark).digest("hex")).toBe(
      "cf92e63e2a07e2800dd0959faec6ef4e8e4fbef589618a69b84cdccaf83d32b0",
    );

    const homeUi = readFileSync(resolve(ROOT, "src/home-ui.ts"), "utf8");
    expect(homeUi).toContain("/approved-home/recent-scaffold-photo.png");
    expect(homeUi).toContain("/approved-home/recent-pipe-photo.png");
    expect(homeUi).toContain("HOME_RECENT_LIVE_LIMIT");
    expect(homeUi).toContain("resolveHomeRecentPresentation");
  });
});
