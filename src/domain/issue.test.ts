import { describe, expect, it } from "vitest";
import {
  buildConfirmedOpenIssue,
  findForbiddenCompletionClaims,
  normalizeWorkerLocation,
  validateEditableProposal,
  validateWorkerCapture,
} from "./issue";

describe("normalizeWorkerLocation", () => {
  it("preserves unknown for blank input", () => {
    expect(normalizeWorkerLocation("")).toBe("unknown");
    expect(normalizeWorkerLocation("   ")).toBe("unknown");
  });

  it("trims explicit worker location", () => {
    expect(normalizeWorkerLocation("  Zone B / riser 3  ")).toBe(
      "Zone B / riser 3",
    );
  });
});

describe("validateWorkerCapture", () => {
  it("rejects short notes", () => {
    const result = validateWorkerCapture({
      image: {
        kind: "synthetic_fixture",
        fixtureId: "synthetic-jpeg-missing-coupling",
      },
      workerNote: "no",
      locationLabel: "Bay 1",
    });
    expect(result.ok).toBe(false);
  });

  it("accepts valid capture and normalizes location", () => {
    const result = validateWorkerCapture({
      image: {
        kind: "synthetic_fixture",
        fixtureId: "synthetic-png-missing-coupling",
      },
      workerNote: "Missing coupling between pipe A and B",
      locationLabel: "  ",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.locationLabel).toBe("unknown");
    }
  });

  it("accepts generic capture and demo fixture families", () => {
    const fixtures = [
      "synthetic-jpeg-generic-field",
      "synthetic-jpeg-missing-coupling",
      "synthetic-png-area-inaccessible",
      "synthetic-jpeg-damaged-fitting",
    ] as const;
    for (const fixtureId of fixtures) {
      const result = validateWorkerCapture({
        image: { kind: "synthetic_fixture", fixtureId },
        workerNote: "Field observation for capture fixture validation",
        locationLabel: "Level 2 corridor",
      });
      expect(result.ok).toBe(true);
    }
  });

  it("accepts free-text notes for non-plumbing trades", () => {
    const result = validateWorkerCapture({
      image: {
        kind: "synthetic_fixture",
        fixtureId: "synthetic-jpeg-generic-field",
      },
      workerNote: "Conduit run blocked by stored insulation bundles",
      locationLabel: "Electrical closet C",
    });
    expect(result.ok).toBe(true);
  });

  it("accepts user upload image metadata without treating it as a fixture", () => {
    const result = validateWorkerCapture({
      image: {
        kind: "user_upload",
        mimeType: "image/jpeg",
        fileName: "bay-photo.jpg",
        byteLength: 2048,
      },
      workerNote: "Drywall seam open near ceiling grid",
      locationLabel: "Room 12",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.image.kind).toBe("user_upload");
    }
  });

  it("rejects unknown fixture ids", () => {
    const result = validateWorkerCapture({
      image: {
        kind: "synthetic_fixture",
        // @ts-expect-error intentional invalid fixture for runtime guard
        fixtureId: "synthetic-jpeg-not-real",
      },
      workerNote: "Long enough note for validation",
      locationLabel: "Bay 1",
    });
    expect(result.ok).toBe(false);
  });
});

describe("forbidden completion claims", () => {
  it("detects disallowed assertions", () => {
    expect(
      findForbiddenCompletionClaims("Work has been completed on the riser"),
    ).not.toBeNull();
    expect(findForbiddenCompletionClaims("Missing coupling observed")).toBeNull();
  });
});

describe("buildConfirmedOpenIssue", () => {
  const base = {
    proposalSessionId: "session-1",
    worker: {
      image: {
        kind: "synthetic_fixture" as const,
        fixtureId: "synthetic-jpeg-missing-coupling" as const,
      },
      workerNote: "Gap where coupling should be",
      locationLabel: "Mechanical room A",
    },
    inferenceSource: "on_device",
    edited: {
      title: "Missing pipe coupling",
      description: "Two pipe ends lack a coupling",
      category: "general",
      blocker: true,
      suggestedNextAction: "Install correct coupling and re-check fit",
    },
    aiSuggestedLocation: "Somewhere guessed by AI",
    nowIso: "2026-11-15T12:00:00.000Z",
  };

  it("uses worker location, not AI location", () => {
    const result = buildConfirmedOpenIssue(base);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.issue.locationLabel).toBe("Mechanical room A");
      expect(result.issue.aiSuggestedLocation).toBe("Somewhere guessed by AI");
      expect(result.issue.status).toBe("OPEN");
      expect(result.issue.humanConfirmed).toBe(true);
      expect(result.issue.imageProvenance).toBe("synthetic_fixture");
      expect(result.issue.syntheticFixtureId).toBe(
        "synthetic-jpeg-missing-coupling",
      );
      expect(result.issue.userImageFileName).toBeNull();
      expect(result.audit.type).toBe("issue_created");
    }
  });

  it("preserves unknown worker location", () => {
    const result = buildConfirmedOpenIssue({
      ...base,
      worker: { ...base.worker, locationLabel: "" },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.issue.locationLabel).toBe("unknown");
    }
  });

  it("rejects forbidden edited claims", () => {
    const result = buildConfirmedOpenIssue({
      ...base,
      edited: {
        ...base.edited,
        description: "Safety was verified after inspection",
      },
    });
    expect(result.ok).toBe(false);
  });

  it("requires inferenceSource", () => {
    const result = buildConfirmedOpenIssue({
      ...base,
      inferenceSource: "  ",
    });
    expect(result.ok).toBe(false);
  });

  it("keeps scenario-specific fixture ids independent on confirm", () => {
    const a = buildConfirmedOpenIssue({
      ...base,
      proposalSessionId: "session-area",
      worker: {
        image: {
          kind: "synthetic_fixture",
          fixtureId: "synthetic-jpeg-area-inaccessible",
        },
        workerNote: "Area blocked by scaffolding",
        locationLabel: "Service Corridor B — Level 1",
      },
    });
    const b = buildConfirmedOpenIssue({
      ...base,
      proposalSessionId: "session-damage",
      worker: {
        image: {
          kind: "synthetic_fixture",
          fixtureId: "synthetic-png-damaged-fitting",
        },
        workerNote: "Fitting cracked and needs inspection",
        locationLabel: "Mechanical Room C — Level 3",
      },
    });
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) {
      expect(a.issue.syntheticFixtureId).toBe(
        "synthetic-jpeg-area-inaccessible",
      );
      expect(b.issue.syntheticFixtureId).toBe(
        "synthetic-png-damaged-fitting",
      );
      expect(a.issue.id).not.toBe(b.issue.id);
    }
  });

  it("records user upload provenance without fixture id or image bytes", () => {
    const result = buildConfirmedOpenIssue({
      ...base,
      proposalSessionId: "session-upload",
      worker: {
        image: {
          kind: "user_upload",
          mimeType: "image/png",
          fileName: "corridor-block.png",
          byteLength: 4096,
        },
        workerNote: "Access blocked by temporary materials",
        locationLabel: "Corridor B",
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.issue.imageProvenance).toBe("user_upload");
      expect(result.issue.syntheticFixtureId).toBeNull();
      expect(result.issue.userImageFileName).toBe("corridor-block.png");
      expect(result.issue.userImageMimeType).toBe("image/png");
      expect(JSON.stringify(result.issue)).not.toMatch(/iVBORw0KGgo/);
    }
  });
});

describe("validateEditableProposal", () => {
  it("requires core fields", () => {
    expect(
      validateEditableProposal({
        title: "",
        description: "d",
        category: "c",
        blocker: false,
        suggestedNextAction: "a",
      }).ok,
    ).toBe(false);
  });
});
