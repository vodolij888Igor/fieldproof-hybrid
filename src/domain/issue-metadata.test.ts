import { describe, expect, it } from "vitest";
import type { StoredIssue } from "./board";
import {
  applyIssueMetadataUpdate,
  normalizeReadinessConditionInput,
  normalizeResponsiblePersonInput,
} from "./issue-metadata";

const NOW = "2026-11-16T22:00:00.000Z";

function issue(overrides: Partial<StoredIssue> = {}): StoredIssue {
  return {
    id: "issue-47a",
    originalNote: "Missing coupling",
    locationLabel: "Mechanical room A",
    title: "Preserve title",
    description: "Preserve description",
    category: "plumbing",
    blocker: true,
    suggestedNextAction: "Install coupling",
    status: "OPEN",
    createdAt: "2026-11-15T12:00:00.000Z",
    updatedAt: "2026-11-15T12:00:00.000Z",
    inferenceSource: "on_device",
    humanConfirmed: true,
    imageProvenance: "synthetic_fixture",
    syntheticFixtureId: "synthetic-jpeg-missing-coupling",
    userImageFileName: null,
    userImageMimeType: null,
    photoEvidenceStatus: "absent",
    photoStoragePath: null,
    photoContentType: null,
    photoByteLength: null,
    photoUploadedAt: null,
    photoBoundIssueId: null,
    aiSuggestedLocation: "AI guess",
    clientSubmissionId: "issue-47a",
    responsiblePerson: null,
    readinessCondition: null,
    ...overrides,
  };
}

describe("normalizeResponsiblePersonInput / readiness", () => {
  it("maps blank input to null (Unassigned / Not specified semantics)", () => {
    expect(normalizeResponsiblePersonInput("   ")).toEqual({
      ok: true,
      value: null,
    });
    expect(normalizeReadinessConditionInput("\n\t")).toEqual({
      ok: true,
      value: null,
    });
  });

  it("rejects malformed responsible person input", () => {
    expect(normalizeResponsiblePersonInput("Sam\nRivera").ok).toBe(false);
    expect(
      normalizeResponsiblePersonInput(`x${"\u0000"}y`).ok,
    ).toBe(false);
    expect(normalizeResponsiblePersonInput("a".repeat(121)).ok).toBe(false);
  });

  it("rejects oversized readiness condition", () => {
    expect(normalizeReadinessConditionInput("b".repeat(501)).ok).toBe(false);
  });
});

describe("applyIssueMetadataUpdate", () => {
  it("assigns a responsible person without changing status", () => {
    const source = issue({ status: "BLOCKED", blocker: true });
    const frozen = structuredClone(source);
    const result = applyIssueMetadataUpdate({
      issue: source,
      responsiblePersonInput: "  Alex Rivera  ",
      readinessConditionInput: "",
      actor: { label: "Demo Foreman", role: "Foreman" },
      initiatedBy: "human",
      nowIso: NOW,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.issue.responsiblePerson).toBe("Alex Rivera");
      expect(result.issue.readinessCondition).toBeNull();
      expect(result.issue.status).toBe("BLOCKED");
      expect(result.issue.blocker).toBe(true);
      expect(result.issue.title).toBe("Preserve title");
      expect(result.issue.originalNote).toBe("Missing coupling");
      expect(result.issue.locationLabel).toBe("Mechanical room A");
      expect(result.issue.inferenceSource).toBe("on_device");
      expect(result.audit.type).toBe("issue_metadata_updated");
      expect(result.audit.changedFields).toEqual(["responsiblePerson"]);
      expect(result.audit.initiation).toBe("human");
      expect(result.audit.previousResponsiblePerson).toBeNull();
      expect(result.audit.nextResponsiblePerson).toBe("Alex Rivera");
    }
    expect(source).toEqual(frozen);
  });

  it("changes an existing responsible person", () => {
    const result = applyIssueMetadataUpdate({
      issue: issue({ responsiblePerson: "Sam" }),
      responsiblePersonInput: "Jordan Lee",
      readinessConditionInput: "",
      actor: { label: "Demo Worker", role: "Worker" },
      initiatedBy: "human",
      nowIso: NOW,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.issue.responsiblePerson).toBe("Jordan Lee");
      expect(result.audit.previousResponsiblePerson).toBe("Sam");
      expect(result.audit.nextResponsiblePerson).toBe("Jordan Lee");
    }
  });

  it("removes assignment back to Unassigned (null)", () => {
    const result = applyIssueMetadataUpdate({
      issue: issue({ responsiblePerson: "Sam" }),
      responsiblePersonInput: "   ",
      readinessConditionInput: "",
      actor: { label: "Demo Worker", role: "Worker" },
      initiatedBy: "human",
      nowIso: NOW,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.issue.responsiblePerson).toBeNull();
      expect(result.audit.changedFields).toEqual(["responsiblePerson"]);
      expect(result.audit.nextResponsiblePerson).toBeNull();
    }
  });

  it("sets and updates readiness condition without READY_TO_RESUME transition", () => {
    const setResult = applyIssueMetadataUpdate({
      issue: issue({ status: "BLOCKED", blocker: true }),
      responsiblePersonInput: "",
      readinessConditionInput: "Coupling delivered to site",
      actor: { label: "Demo Foreman", role: "Foreman" },
      initiatedBy: "human",
      nowIso: NOW,
    });
    expect(setResult.ok).toBe(true);
    if (setResult.ok) {
      expect(setResult.issue.readinessCondition).toBe(
        "Coupling delivered to site",
      );
      expect(setResult.issue.status).toBe("BLOCKED");
      expect(setResult.issue.status).not.toBe("READY_TO_RESUME");
    }

    const updateResult = applyIssueMetadataUpdate({
      issue: issue({
        status: "BLOCKED",
        readinessCondition: "Coupling delivered to site",
      }),
      responsiblePersonInput: "",
      readinessConditionInput: "Fit-up verified by foreman",
      actor: { label: "Demo Foreman", role: "Foreman" },
      initiatedBy: "human",
      nowIso: NOW,
    });
    expect(updateResult.ok).toBe(true);
    if (updateResult.ok) {
      expect(updateResult.issue.readinessCondition).toBe(
        "Fit-up verified by foreman",
      );
      expect(updateResult.issue.status).toBe("BLOCKED");
      expect(updateResult.audit.changedFields).toEqual(["readinessCondition"]);
    }
  });

  it("rejects no-op saves (explicit change required)", () => {
    const result = applyIssueMetadataUpdate({
      issue: issue({ responsiblePerson: "Sam", readinessCondition: "Ready" }),
      responsiblePersonInput: "Sam",
      readinessConditionInput: "Ready",
      actor: { label: "Demo", role: "Worker" },
      initiatedBy: "human",
      nowIso: NOW,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("NO_CHANGES");
    }
  });

  it("rejects AI initiation and missing actor", () => {
    const ai = applyIssueMetadataUpdate({
      issue: issue(),
      responsiblePersonInput: "Sam",
      readinessConditionInput: "",
      actor: { label: "Bot", role: "Worker" },
      initiatedBy: "ai",
      nowIso: NOW,
    });
    expect(ai.ok).toBe(false);
    if (!ai.ok) {
      expect(ai.code).toBe("AI_INITIATION_FORBIDDEN");
    }

    const actor = applyIssueMetadataUpdate({
      issue: issue(),
      responsiblePersonInput: "Sam",
      readinessConditionInput: "",
      actor: { label: "  ", role: "Worker" },
      initiatedBy: "human",
      nowIso: NOW,
    });
    expect(actor.ok).toBe(false);
    if (!actor.ok) {
      expect(actor.code).toBe("INVALID_ACTOR");
    }
  });

  it("keeps verified-closed issues read-only for metadata", () => {
    const result = applyIssueMetadataUpdate({
      issue: issue({ status: "VERIFIED_CLOSED", responsiblePerson: "Sam" }),
      responsiblePersonInput: "Jordan",
      readinessConditionInput: "n/a",
      actor: { label: "Demo Foreman", role: "Foreman" },
      initiatedBy: "human",
      nowIso: NOW,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("CLOSED_ISSUE_READONLY");
    }
  });

  it("preserves history-bearing fields when metadata changes", () => {
    const source = issue({
      status: "REOPENED",
      responsiblePerson: null,
      readinessCondition: null,
      createdAt: "2026-11-01T00:00:00.000Z",
      clientSubmissionId: "history-id",
    });
    const result = applyIssueMetadataUpdate({
      issue: source,
      responsiblePersonInput: "Casey",
      readinessConditionInput: "Parts on site",
      actor: { label: "Demo", role: "Worker" },
      initiatedBy: "human",
      nowIso: NOW,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.issue.createdAt).toBe("2026-11-01T00:00:00.000Z");
      expect(result.issue.clientSubmissionId).toBe("history-id");
      expect(result.issue.status).toBe("REOPENED");
      expect(result.issue.updatedAt).toBe(NOW);
    }
  });
});
