import { describe, expect, it } from "vitest";
import { validateEncodedImageBytes } from "../fixtures";
import { buildAnalyzePrompt } from "./analyze-prompt";
import {
  ALL_FIXTURE_IDS,
  DEMO_FIXTURE_IDS,
  GENERIC_FIXTURE_IDS,
  GENERIC_FIXTURE_JPEG,
  SCENARIO_DEFINITIONS,
  SCENARIO_VISUAL_KEYS,
  buildScenarioSample,
  fixtureIdForScenario,
  genericFixtureIdForMime,
  getScenarioById,
  hasUnsavedScenarioEdits,
  isGenericFixtureId,
  isKnownFixtureId,
  mimeFromFixtureId,
  tryScenarioIdFromFixtureId,
  type ScenarioId,
} from "./scenarios";

describe("GATE 4.6 demo catalog (optional presets only)", () => {
  it("defines exactly three distinct demo examples", () => {
    expect(SCENARIO_DEFINITIONS).toHaveLength(3);
    const ids = SCENARIO_DEFINITIONS.map((s) => s.id);
    expect(new Set(ids).size).toBe(3);
  });

  it("keeps generic capture fixtures separate from demo fixtures", () => {
    expect(GENERIC_FIXTURE_IDS).toHaveLength(2);
    expect(DEMO_FIXTURE_IDS).toHaveLength(6);
    expect(ALL_FIXTURE_IDS).toHaveLength(8);
    expect(isGenericFixtureId(GENERIC_FIXTURE_JPEG)).toBe(true);
    expect(isGenericFixtureId("synthetic-jpeg-missing-coupling")).toBe(false);
    expect(tryScenarioIdFromFixtureId(GENERIC_FIXTURE_JPEG)).toBeNull();
  });

  it("keeps visual scene keys independent", () => {
    expect(new Set(Object.values(SCENARIO_VISUAL_KEYS)).size).toBe(3);
  });

  it("maps mime types correctly for every fixture id", () => {
    for (const fixtureId of ALL_FIXTURE_IDS) {
      const mime = mimeFromFixtureId(fixtureId);
      if (fixtureId.includes("-jpeg-")) {
        expect(mime).toBe("image/jpeg");
      } else {
        expect(mime).toBe("image/png");
      }
      expect(isKnownFixtureId(fixtureId)).toBe(true);
    }
  });

  it("loads independent demo sample note and location presets", () => {
    const samples = SCENARIO_DEFINITIONS.map((scenario) =>
      buildScenarioSample({ scenarioId: scenario.id, mime: "image/jpeg" }),
    );
    expect(new Set(samples.map((s) => s.workerNote)).size).toBe(3);
    expect(new Set(samples.map((s) => s.locationLabel)).size).toBe(3);
    expect(samples[0]?.locationLabel).toBe("Mechanical Room A — Level 2");
    expect(samples[1]?.locationLabel).toBe("Service Corridor B — Level 1");
    expect(samples[2]?.locationLabel).toBe("Mechanical Room C — Level 3");
  });

  it("preserves edits unless demo sample is explicitly rebuilt", () => {
    const scenarioId: ScenarioId = "area-inaccessible";
    const sample = buildScenarioSample({ scenarioId, mime: "image/png" });
    expect(
      hasUnsavedScenarioEdits({
        scenarioId,
        workerNote: sample.workerNote,
        locationLabel: sample.locationLabel,
      }),
    ).toBe(false);
    expect(
      hasUnsavedScenarioEdits({
        scenarioId,
        workerNote: "Panel cover missing on east wall",
        locationLabel: sample.locationLabel,
      }),
    ).toBe(true);
  });

  it("fixture helpers stay stable", () => {
    expect(fixtureIdForScenario("damaged-fitting", "image/jpeg")).toBe(
      "synthetic-jpeg-damaged-fitting",
    );
    expect(genericFixtureIdForMime("image/png")).toBe(
      "synthetic-png-generic-field",
    );
    expect(getScenarioById("missing-pipe-coupling").name).toBe(
      "Missing Pipe Coupling",
    );
  });
});

describe("trade-agnostic analyze prompt", () => {
  it("does not hardcode pipe-only business rules for generic capture", () => {
    const prompt = buildAnalyzePrompt({
      image: { kind: "synthetic_fixture", fixtureId: GENERIC_FIXTURE_JPEG },
      workerNote: "Outlet box is blocked by stored drywall sheets",
      locationLabel: "Unit 4B",
    });
    expect(prompt).toContain("trade-agnostic");
    expect(prompt).toContain("electrical");
    expect(prompt).toContain("HVAC");
    expect(prompt).toContain("drywall");
    expect(prompt).toContain("Outlet box is blocked");
    expect(prompt).not.toContain("missing coupling");
    expect(prompt).not.toMatch(/"title"\s*:/);
  });

  it("adds demo image context only when a demo fixture is attached", () => {
    const prompt = buildAnalyzePrompt({
      image: {
        kind: "synthetic_fixture",
        fixtureId: "synthetic-jpeg-area-inaccessible",
      },
      workerNote: "Area blocked",
      locationLabel: "Corridor",
    });
    expect(prompt).toContain("scaffolding");
    expect(prompt).toContain("SYNTHETIC DEMO DATA");
    expect(prompt).toContain("trade-agnostic");
  });

  it("labels worker uploads as user-supplied, not synthetic fixtures", () => {
    const prompt = buildAnalyzePrompt({
      image: {
        kind: "user_upload",
        mimeType: "image/jpeg",
        fileName: "site-note.jpg",
        byteLength: 1234,
      },
      workerNote: "Ceiling tile displaced",
      locationLabel: "Lobby",
    });
    expect(prompt).toContain("worker-supplied");
    expect(prompt).toContain("site-note.jpg");
    expect(prompt).toContain("not a synthetic demo fixture");
  });

  it("keeps distinct demo image context hints", () => {
    const hints = SCENARIO_DEFINITIONS.map((s) => s.imageContextHint);
    expect(new Set(hints).size).toBe(3);
    for (const hint of hints) {
      expect(hint).toContain("SYNTHETIC DEMO DATA");
    }
  });
});

describe("encoded image signature helper", () => {
  it("accepts valid JPEG SOI and PNG signatures", () => {
    const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0);
    const png = Uint8Array.of(
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0,
    );
    expect(validateEncodedImageBytes("image/jpeg", jpeg)).toBe(true);
    expect(validateEncodedImageBytes("image/png", png)).toBe(true);
  });
});
