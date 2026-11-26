import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");

describe("photorealistic demo assets", () => {
  it("keeps both scenario JPEGs and provenance docs in-repo", () => {
    const missing = resolve(ROOT, "public/demo-assets/missing-pipe-coupling.jpg");
    const area = resolve(ROOT, "public/demo-assets/area-inaccessible.jpg");
    const provenance = resolve(ROOT, "public/demo-assets/PROVENANCE.md");
    expect(existsSync(missing)).toBe(true);
    expect(existsSync(area)).toBe(true);
    expect(existsSync(provenance)).toBe(true);

    const missingBytes = readFileSync(missing);
    const areaBytes = readFileSync(area);
    expect(missingBytes[0]).toBe(0xff);
    expect(missingBytes[1]).toBe(0xd8);
    expect(areaBytes[0]).toBe(0xff);
    expect(areaBytes[1]).toBe(0xd8);
    expect(missingBytes.equals(areaBytes)).toBe(false);

    const note = readFileSync(provenance, "utf8");
    expect(note).toContain("synthetic AI-generated");
    expect(note).toContain("missing-pipe-coupling.jpg");
    expect(note).toContain("area-inaccessible.jpg");
  });
});
