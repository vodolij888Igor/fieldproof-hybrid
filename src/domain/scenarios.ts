/**
 * Demo example presets for Capture Issue.
 *
 * UnfiniTRA AI is trade-agnostic Unfinished Work & Exception Control.
 * These three cases illustrate the product; they do not define or limit it.
 * AI inference is never faked from presets.
 */

import type { FixtureId } from "./issue";

export type ScenarioId =
  | "missing-pipe-coupling"
  | "area-inaccessible"
  | "damaged-fitting";

export type FixtureMime = "image/jpeg" | "image/png";

/** Default multimodal attachment when no demo example is loaded. */
export const GENERIC_FIXTURE_JPEG: FixtureId = "synthetic-jpeg-generic-field";
export const GENERIC_FIXTURE_PNG: FixtureId = "synthetic-png-generic-field";

export const GENERIC_FIXTURE_IDS: readonly FixtureId[] = [
  GENERIC_FIXTURE_JPEG,
  GENERIC_FIXTURE_PNG,
];

export interface ScenarioDefinition {
  id: ScenarioId;
  name: string;
  summary: string;
  sampleWorkerNote: string;
  sampleLocation: string;
  /** Context only when this demo image is attached — not product business rules. */
  imageContextHint: string;
  jpegFixtureId: FixtureId;
  pngFixtureId: FixtureId;
}

export const SCENARIO_DEFINITIONS: readonly ScenarioDefinition[] = [
  {
    id: "missing-pipe-coupling",
    name: "Missing Pipe Coupling",
    summary:
      "Demo only: two separated pipe ends with a missing coupling (synthetic photo illustration).",
    sampleWorkerNote:
      "Pipe A and Pipe B cannot be connected because the required coupling is missing.",
    sampleLocation: "Mechanical Room A — Level 2",
    imageContextHint:
      "Attached image is a synthetic AI-generated demo photograph of two galvanized pipe ends with a missing coupling. Label: SYNTHETIC DEMO DATA. Not a real jobsite photo or worker upload.",
    jpegFixtureId: "synthetic-jpeg-missing-coupling",
    pngFixtureId: "synthetic-png-missing-coupling",
  },
  {
    id: "area-inaccessible",
    name: "Area Inaccessible",
    summary:
      "Demo only: work zone obstructed by temporary scaffolding/barriers (synthetic photo illustration).",
    sampleWorkerNote:
      "Installation work cannot continue because the mechanical work area is blocked by other activities.",
    sampleLocation: "Service Corridor B — Level 1",
    imageContextHint:
      "Attached image is a synthetic AI-generated demo photograph of a work zone blocked by scaffolding and barriers. Label: SYNTHETIC DEMO DATA. Not a real jobsite photo or worker upload.",
    jpegFixtureId: "synthetic-jpeg-area-inaccessible",
    pngFixtureId: "synthetic-png-area-inaccessible",
  },
  {
    id: "damaged-fitting",
    name: "Damaged Fitting",
    summary:
      "Demo only: clearly visible cracked/damaged pipe fitting (synthetic diagram).",
    sampleWorkerNote:
      "The pipe fitting appears damaged and requires human inspection before installation can continue.",
    sampleLocation: "Mechanical Room C — Level 3",
    imageContextHint:
      "Attached image is a synthetic demo diagram of a cracked/damaged fitting on a pipe run. Label: SYNTHETIC DEMO DATA. Not a real jobsite photo.",
    jpegFixtureId: "synthetic-jpeg-damaged-fitting",
    pngFixtureId: "synthetic-png-damaged-fitting",
  },
] as const;

export const DEMO_FIXTURE_IDS: readonly FixtureId[] =
  SCENARIO_DEFINITIONS.flatMap((s) => [s.jpegFixtureId, s.pngFixtureId]);

export const ALL_FIXTURE_IDS: readonly FixtureId[] = [
  ...GENERIC_FIXTURE_IDS,
  ...DEMO_FIXTURE_IDS,
];

/** Distinct visual scene keys — each demo must draw a different diagram. */
export const SCENARIO_VISUAL_KEYS: Readonly<Record<ScenarioId, string>> = {
  "missing-pipe-coupling": "gap-no-coupling-two-pipes",
  "area-inaccessible": "scaffold-barrier-blocked-zone",
  "damaged-fitting": "cracked-fitting-on-pipe-run",
};

export function isScenarioId(value: unknown): value is ScenarioId {
  return (
    typeof value === "string" &&
    SCENARIO_DEFINITIONS.some((scenario) => scenario.id === value)
  );
}

export function getScenarioById(id: ScenarioId): ScenarioDefinition {
  const found = SCENARIO_DEFINITIONS.find((scenario) => scenario.id === id);
  if (!found) {
    throw new Error(`Unknown scenario id: ${id}`);
  }
  return found;
}

export function isGenericFixtureId(fixtureId: FixtureId): boolean {
  return (GENERIC_FIXTURE_IDS as readonly string[]).includes(fixtureId);
}

export function tryScenarioIdFromFixtureId(
  fixtureId: FixtureId,
): ScenarioId | null {
  for (const scenario of SCENARIO_DEFINITIONS) {
    if (
      scenario.jpegFixtureId === fixtureId ||
      scenario.pngFixtureId === fixtureId
    ) {
      return scenario.id;
    }
  }
  return null;
}

export function scenarioIdFromFixtureId(fixtureId: FixtureId): ScenarioId {
  const id = tryScenarioIdFromFixtureId(fixtureId);
  if (!id) {
    throw new Error(`Fixture id is not a demo scenario fixture: ${fixtureId}`);
  }
  return id;
}

export function fixtureIdForScenario(
  scenarioId: ScenarioId,
  mime: FixtureMime,
): FixtureId {
  const scenario = getScenarioById(scenarioId);
  return mime === "image/jpeg" ? scenario.jpegFixtureId : scenario.pngFixtureId;
}

export function genericFixtureIdForMime(mime: FixtureMime): FixtureId {
  return mime === "image/jpeg" ? GENERIC_FIXTURE_JPEG : GENERIC_FIXTURE_PNG;
}

export function mimeFromFixtureId(fixtureId: FixtureId): FixtureMime {
  return fixtureId.includes("-jpeg-") ? "image/jpeg" : "image/png";
}

export function isKnownFixtureId(value: unknown): value is FixtureId {
  return (
    typeof value === "string" &&
    (ALL_FIXTURE_IDS as readonly string[]).includes(value)
  );
}

/** True when note/location differ from the selected demo sample presets. */
export function hasUnsavedScenarioEdits(args: {
  scenarioId: ScenarioId;
  workerNote: string;
  locationLabel: string;
}): boolean {
  const scenario = getScenarioById(args.scenarioId);
  return (
    args.workerNote.trim() !== scenario.sampleWorkerNote ||
    args.locationLabel.trim() !== scenario.sampleLocation
  );
}

export function buildScenarioSample(args: {
  scenarioId: ScenarioId;
  mime: FixtureMime;
}): {
  fixtureId: FixtureId;
  workerNote: string;
  locationLabel: string;
} {
  const scenario = getScenarioById(args.scenarioId);
  return {
    fixtureId: fixtureIdForScenario(args.scenarioId, args.mime),
    workerNote: scenario.sampleWorkerNote,
    locationLabel: scenario.sampleLocation,
  };
}
