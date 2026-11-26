import { describe, expect, it } from "vitest";
import type { StoredIssue } from "./board";
import {
  FIRESTORE_UNAVAILABLE_USER_MESSAGE,
  assertsNoFalseConnectionSuccess,
  classifyFirestoreListLoad,
  formatConfiguredProjectLabel,
  formatLegacyEmulatorSidebarCopy,
} from "./firestore-load-honesty";

function issue(id: string): StoredIssue {
  return {
    id,
    originalNote: "n",
    locationLabel: "Bay",
    title: id,
    description: "d",
    category: "general",
    blocker: false,
    suggestedNextAction: "a",
    status: "OPEN",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    inferenceSource: "SYNTHETIC DEMO SAMPLE — NOT AI INFERENCE",
    humanConfirmed: true,
    imageProvenance: "synthetic_fixture",
    syntheticFixtureId: "synthetic-jpeg-generic-field",
    userImageFileName: null,
    userImageMimeType: null,
    photoEvidenceStatus: "absent",
    photoStoragePath: null,
    photoContentType: null,
    photoByteLength: null,
    photoUploadedAt: null,
    photoBoundIssueId: null,
    aiSuggestedLocation: null,
    clientSubmissionId: id,
    responsiblePerson: null,
    readinessCondition: null,
  };
}

describe("GATE 5.4C-R2 firestore load honesty", () => {
  it("classifies successful read with records", () => {
    const outcome = classifyFirestoreListLoad({
      ok: true,
      issues: [issue("a"), issue("b")],
    });
    expect(outcome.kind).toBe("ok_with_records");
    if (outcome.kind === "ok_with_records") {
      expect(outcome.issues.map((i) => i.id)).toEqual(["a", "b"]);
    }
  });

  it("classifies successful read with zero records as empty (not unavailable)", () => {
    const outcome = classifyFirestoreListLoad({ ok: true, issues: [] });
    expect(outcome).toEqual({ kind: "ok_empty", issues: [] });
    expect(outcome.kind).not.toBe("unavailable");
  });

  it("classifies failed/unavailable read with user-facing message", () => {
    const outcome = classifyFirestoreListLoad({
      ok: false,
      error: new Error("UNAVAILABLE"),
    });
    expect(outcome.kind).toBe("unavailable");
    if (outcome.kind === "unavailable") {
      expect(outcome.message).toBe(FIRESTORE_UNAVAILABLE_USER_MESSAGE);
      expect(outcome.message).toMatch(/Local database unavailable/i);
    }
  });

  it("never formats a false Connected success from project id", () => {
    const label = formatConfiguredProjectLabel("fieldproof-hybrid");
    expect(label).toBe("Configured · fieldproof-hybrid");
    expect(assertsNoFalseConnectionSuccess(label)).toBe(true);
    expect(label.toLowerCase().startsWith("connected")).toBe(false);

    const sidebar = formatLegacyEmulatorSidebarCopy();
    expect(sidebar.title).toBe("Emulator configured");
    expect(sidebar.meta).toMatch(/not a live health check/i);
    expect(assertsNoFalseConnectionSuccess(sidebar.title)).toBe(true);
  });
});
