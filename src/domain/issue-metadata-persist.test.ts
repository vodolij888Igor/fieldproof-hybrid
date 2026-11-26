import { describe, expect, it } from "vitest";
import type { StoredIssue } from "./board";
import {
  evaluateMetadataPersistence,
  type PersistMetadataRequest,
} from "./issue-metadata-persist";
import { filterStoredIssues, normalizeStoredIssue } from "./board";

const NOW = "2026-11-16T22:10:00.000Z";

function issue(overrides: Partial<StoredIssue> = {}): StoredIssue {
  return {
    id: "issue-47a-persist",
    originalNote: "Area blocked",
    locationLabel: "Corridor B",
    title: "Scaffold blocks access",
    description: "Access route obstructed",
    category: "general",
    blocker: true,
    suggestedNextAction: "Clear path",
    status: "OPEN",
    createdAt: "2026-11-15T12:00:00.000Z",
    updatedAt: "2026-11-15T12:00:00.000Z",
    inferenceSource: "on_device",
    humanConfirmed: true,
    imageProvenance: "synthetic_fixture",
    syntheticFixtureId: "synthetic-jpeg-area-inaccessible",
    userImageFileName: null,
    userImageMimeType: null,
    photoEvidenceStatus: "absent",
    photoStoragePath: null,
    photoContentType: null,
    photoByteLength: null,
    photoUploadedAt: null,
    photoBoundIssueId: null,
    aiSuggestedLocation: null,
    clientSubmissionId: "issue-47a-persist",
    responsiblePerson: null,
    readinessCondition: null,
    ...overrides,
  };
}

function request(
  partial: Partial<PersistMetadataRequest> = {},
): PersistMetadataRequest {
  return {
    issueId: "issue-47a-persist",
    expectedResponsiblePerson: null,
    expectedReadinessCondition: null,
    responsiblePersonInput: "Sam Ortiz",
    readinessConditionInput: "",
    actor: { label: "Demo Foreman", role: "Foreman" },
    nowIso: NOW,
    clientRequestId: "meta-req-1",
    ...partial,
  };
}

describe("evaluateMetadataPersistence", () => {
  it("proposes a write for assign + readiness and keeps status unchanged", () => {
    const source = issue({ status: "BLOCKED", blocker: true });
    const result = evaluateMetadataPersistence({
      persistedIssue: source,
      existingAudit: { exists: false },
      request: request({
        responsiblePersonInput: "Sam Ortiz",
        readinessConditionInput: "Path cleared pending sign-off",
      }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.needsWrite).toBe(true);
      expect(result.alreadyApplied).toBe(false);
      expect(result.issue.responsiblePerson).toBe("Sam Ortiz");
      expect(result.issue.readinessCondition).toBe(
        "Path cleared pending sign-off",
      );
      expect(result.issue.status).toBe("BLOCKED");
      expect(result.audit.changedFields).toEqual([
        "responsiblePerson",
        "readinessCondition",
      ]);
      expect(result.auditEventId).toBe("meta-req-1");
    }
  });

  it("supports read-after-write shape via normalizeStoredIssue including legacy nulls", () => {
    const written = issue({
      responsiblePerson: "Sam Ortiz",
      readinessCondition: "Ready after inspection",
      updatedAt: NOW,
    });
    const raw = {
      ...written,
      // Omit optional fields to simulate older docs mixed with new writes.
    };
    delete (raw as { userImageFileName?: string | null }).userImageFileName;
    const normalized = normalizeStoredIssue(raw, written.id);
    expect(normalized?.responsiblePerson).toBe("Sam Ortiz");
    expect(normalized?.readinessCondition).toBe("Ready after inspection");
    expect(normalized?.userImageFileName).toBeNull();
  });

  it("handles missing legacy responsible/readiness as null", () => {
    const raw = {
      originalNote: "note",
      locationLabel: "Bay 1",
      title: "Title",
      description: "Desc",
      category: "general",
      blocker: false,
      suggestedNextAction: "Check",
      status: "OPEN",
      createdAt: "2026-11-15T12:00:00.000Z",
      updatedAt: "2026-11-15T12:00:00.000Z",
      inferenceSource: "on_device",
      humanConfirmed: true,
      // no responsiblePerson / readinessCondition keys
    };
    const normalized = normalizeStoredIssue(raw, "legacy-1");
    expect(normalized?.responsiblePerson).toBeNull();
    expect(normalized?.readinessCondition).toBeNull();
  });

  it("replays duplicate clientRequestId without a second write", () => {
    const persisted = issue({
      responsiblePerson: "Sam Ortiz",
      updatedAt: NOW,
    });
    const result = evaluateMetadataPersistence({
      persistedIssue: persisted,
      existingAudit: {
        exists: true,
        issueId: "issue-47a-persist",
        type: "issue_metadata_updated",
        nextResponsiblePerson: "Sam Ortiz",
        nextReadinessCondition: null,
      },
      request: request({
        expectedResponsiblePerson: null,
        responsiblePersonInput: "Sam Ortiz",
      }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.alreadyApplied).toBe(true);
      expect(result.needsWrite).toBe(false);
      expect(result.issue.responsiblePerson).toBe("Sam Ortiz");
    }
  });

  it("rejects duplicate request when audit payload conflicts", () => {
    const result = evaluateMetadataPersistence({
      persistedIssue: issue({ responsiblePerson: "Other" }),
      existingAudit: {
        exists: true,
        issueId: "issue-47a-persist",
        type: "issue_metadata_updated",
        nextResponsiblePerson: "Other",
        nextReadinessCondition: null,
      },
      request: request({ responsiblePersonInput: "Sam Ortiz" }),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("DUPLICATE_REQUEST_CONFLICT");
    }
  });

  it("rejects stale metadata when baseline no longer matches", () => {
    const result = evaluateMetadataPersistence({
      persistedIssue: issue({ responsiblePerson: "Already Changed" }),
      existingAudit: { exists: false },
      request: request({
        expectedResponsiblePerson: null,
        responsiblePersonInput: "Sam Ortiz",
      }),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("STALE_METADATA");
    }
  });

  it("attributes audit fields for board filter integration after update", () => {
    const result = evaluateMetadataPersistence({
      persistedIssue: issue(),
      existingAudit: { exists: false },
      request: request({ responsiblePersonInput: "Casey Ng" }),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const filtered = filterStoredIssues([result.issue], {
      status: "ALL_UNRESOLVED",
      blocker: "ALL",
      responsible: "Casey Ng",
    });
    expect(filtered.map((i) => i.id)).toEqual(["issue-47a-persist"]);
    const unassigned = filterStoredIssues([result.issue], {
      status: "ALL_UNRESOLVED",
      blocker: "ALL",
      responsible: "UNASSIGNED",
    });
    expect(unassigned).toHaveLength(0);
    expect(result.audit.actorLabel).toBe("Demo Foreman");
    expect(result.audit.actorRole).toBe("Foreman");
    expect(result.audit.humanConfirmed).toBe(true);
  });

  it("does not invent READY_TO_RESUME from readiness metadata alone", () => {
    const result = evaluateMetadataPersistence({
      persistedIssue: issue({ status: "BLOCKED", blocker: true }),
      existingAudit: { exists: false },
      request: request({
        responsiblePersonInput: "",
        readinessConditionInput: "All prerequisites met",
      }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.issue.status).toBe("BLOCKED");
      expect(result.issue.blocker).toBe(true);
    }
  });
});
