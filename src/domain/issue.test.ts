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
      fixtureId: "synthetic-jpeg-missing-coupling",
      workerNote: "no",
      locationLabel: "Bay 1",
    });
    expect(result.ok).toBe(false);
  });

  it("accepts valid capture and normalizes location", () => {
    const result = validateWorkerCapture({
      fixtureId: "synthetic-png-missing-coupling",
      workerNote: "Missing coupling between pipe A and B",
      locationLabel: "  ",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.locationLabel).toBe("unknown");
    }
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
      fixtureId: "synthetic-jpeg-missing-coupling" as const,
      workerNote: "Gap where coupling should be",
      locationLabel: "Mechanical room A",
    },
    inferenceSource: "on_device",
    edited: {
      title: "Missing pipe coupling",
      description: "Two pipe ends lack a coupling",
      category: "plumbing",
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
