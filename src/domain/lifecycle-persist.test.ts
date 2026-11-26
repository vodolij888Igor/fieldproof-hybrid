import { describe, expect, it } from "vitest";
import type { StoredIssue } from "./board";
import {
  evaluateLifecyclePersistence,
  type PersistLifecycleRequest,
} from "./lifecycle-persist";
import { listAllowedTransitionsForDemoRole } from "./lifecycle";

const NOW = "2026-11-15T21:00:00.000Z";

function issue(overrides: Partial<StoredIssue> = {}): StoredIssue {
  return {
    id: "issue-44b",
    originalNote: "Missing coupling",
    locationLabel: "Mechanical room A",
    title: "Preserve title",
    description: "Preserve description",
    category: "plumbing",
    blocker: false,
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
    aiSuggestedLocation: null,
    clientSubmissionId: "issue-44b",
    responsiblePerson: null,
    readinessCondition: null,
    ...overrides,
  };
}

function request(
  partial: Partial<PersistLifecycleRequest> &
    Pick<PersistLifecycleRequest, "expectedStatus" | "toStatus">,
): PersistLifecycleRequest {
  return {
    issueId: "issue-44b",
    actor: { label: "Demo Worker", role: "Worker" },
    nowIso: NOW,
    clientRequestId: "req-1",
    ...partial,
  };
}

describe("listAllowedTransitionsForDemoRole", () => {
  it("derives options from the locked table without inventing edges", () => {
    expect(listAllowedTransitionsForDemoRole("OPEN", "Worker")).toEqual([
      "BLOCKED",
    ]);
    expect(
      listAllowedTransitionsForDemoRole("BLOCKED", "Worker"),
    ).toEqual([]);
    expect(
      listAllowedTransitionsForDemoRole("BLOCKED", "Foreman"),
    ).toEqual(["READY_TO_RESUME"]);
    expect(
      listAllowedTransitionsForDemoRole("WORK_REPORTED_DONE", "Verifier"),
    ).toEqual([]);
  });
});

describe("evaluateLifecyclePersistence", () => {
  it("allows an approved transition and proposes issue + audit writes", () => {
    const source = issue({ status: "OPEN" });
    const frozen = structuredClone(source);
    const result = evaluateLifecyclePersistence({
      persistedIssue: source,
      existingAudit: { exists: false },
      request: request({
        expectedStatus: "OPEN",
        toStatus: "BLOCKED",
        actor: { label: "Demo Worker", role: "Worker" },
      }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.needsWrite).toBe(true);
      expect(result.alreadyApplied).toBe(false);
      expect(result.issue.status).toBe("BLOCKED");
      expect(result.issue.title).toBe("Preserve title");
      expect(result.audit.previousStatus).toBe("OPEN");
      expect(result.audit.nextStatus).toBe("BLOCKED");
      expect(result.audit.initiation).toBe("human");
      expect(result.auditEventId).toBe("req-1");
    }
    expect(source).toEqual(frozen);
  });

  it("rejects forbidden transitions and does not propose a write", () => {
    const result = evaluateLifecyclePersistence({
      persistedIssue: issue({ status: "WORK_REPORTED_DONE" }),
      existingAudit: { exists: false },
      request: request({
        expectedStatus: "WORK_REPORTED_DONE",
        toStatus: "VERIFIED_CLOSED",
        actor: { label: "Verifier", role: "Verifier" },
        explicitConfirmation: true,
        notes: "Should not matter",
      }),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("TRANSITION_NOT_ALLOWED");
    }
  });

  it("enforces human confirmation and notes for clearance/closeout", () => {
    const clearance = evaluateLifecyclePersistence({
      persistedIssue: issue({ status: "BLOCKED", blocker: true }),
      existingAudit: { exists: false },
      request: request({
        expectedStatus: "BLOCKED",
        toStatus: "READY_TO_RESUME",
        actor: { label: "Foreman A", role: "Foreman" },
        notes: "Cleared",
      }),
    });
    expect(clearance.ok).toBe(false);
    if (!clearance.ok) {
      expect(clearance.code).toBe("MISSING_CONFIRMATION");
    }

    const closeout = evaluateLifecyclePersistence({
      persistedIssue: issue({ status: "PENDING_VERIFICATION" }),
      existingAudit: { exists: false },
      request: request({
        expectedStatus: "PENDING_VERIFICATION",
        toStatus: "VERIFIED_CLOSED",
        actor: { label: "Verifier A", role: "Verifier" },
        explicitConfirmation: true,
      }),
    });
    expect(closeout.ok).toBe(false);
    if (!closeout.ok) {
      expect(closeout.code).toBe("MISSING_NOTES");
    }
  });

  it("rejects missing actor label and missing reopen reason", () => {
    const actor = evaluateLifecyclePersistence({
      persistedIssue: issue({ status: "OPEN" }),
      existingAudit: { exists: false },
      request: request({
        expectedStatus: "OPEN",
        toStatus: "BLOCKED",
        actor: { label: "  ", role: "Worker" },
      }),
    });
    expect(actor.ok).toBe(false);
    if (!actor.ok) {
      expect(actor.code).toBe("INVALID_ACTOR");
    }

    const reason = evaluateLifecyclePersistence({
      persistedIssue: issue({ status: "VERIFIED_CLOSED" }),
      existingAudit: { exists: false },
      request: request({
        expectedStatus: "VERIFIED_CLOSED",
        toStatus: "REOPENED",
        actor: { label: "Foreman A", role: "Foreman" },
      }),
    });
    expect(reason.ok).toBe(false);
    if (!reason.ok) {
      expect(reason.code).toBe("MISSING_REASON");
    }
  });

  it("rejects stale status conflicts before any write proposal", () => {
    const result = evaluateLifecyclePersistence({
      persistedIssue: issue({ status: "BLOCKED", blocker: true }),
      existingAudit: { exists: false },
      request: request({
        expectedStatus: "OPEN",
        toStatus: "BLOCKED",
        actor: { label: "Demo Worker", role: "Worker" },
      }),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("STALE_STATUS");
    }
  });

  it("rejects missing issue and empty request id without proposing writes", () => {
    const missing = evaluateLifecyclePersistence({
      persistedIssue: null,
      existingAudit: { exists: false },
      request: request({ expectedStatus: "OPEN", toStatus: "BLOCKED" }),
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.code).toBe("ISSUE_NOT_FOUND");
    }

    const badId = evaluateLifecyclePersistence({
      persistedIssue: issue(),
      existingAudit: { exists: false },
      request: request({
        expectedStatus: "OPEN",
        toStatus: "BLOCKED",
        clientRequestId: "   ",
      }),
    });
    expect(badId.ok).toBe(false);
    if (!badId.ok) {
      expect(badId.code).toBe("INVALID_REQUEST_ID");
    }
  });

  it("treats matching existing audit as already applied (no second write)", () => {
    const persisted = issue({ status: "BLOCKED", blocker: true });
    const result = evaluateLifecyclePersistence({
      persistedIssue: persisted,
      existingAudit: {
        exists: true,
        issueId: "issue-44b",
        previousStatus: "OPEN",
        nextStatus: "BLOCKED",
      },
      request: request({
        expectedStatus: "OPEN",
        toStatus: "BLOCKED",
        clientRequestId: "req-dup",
      }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.alreadyApplied).toBe(true);
      expect(result.needsWrite).toBe(false);
      expect(result.auditEventId).toBe("req-dup");
    }
  });

  it("preserves prior closure on reopen after verified closeout", () => {
    const source = issue({
      status: "VERIFIED_CLOSED",
      title: "Closed title",
    });
    const result = evaluateLifecyclePersistence({
      persistedIssue: source,
      existingAudit: { exists: false },
      request: request({
        expectedStatus: "VERIFIED_CLOSED",
        toStatus: "REOPENED",
        actor: { label: "Foreman A", role: "Foreman" },
        reason: "Regression found",
        clientRequestId: "req-reopen",
      }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.needsWrite).toBe(true);
      expect(result.issue.status).toBe("REOPENED");
      expect(result.issue.title).toBe("Closed title");
      expect(result.audit.priorClosureStatus).toBe("VERIFIED_CLOSED");
      expect(result.audit.reason).toBe("Regression found");
    }
  });

  it("never allows AI initiation through the persistence evaluator", () => {
    // Persistence path hard-codes initiatedBy: "human" via applyLifecycleTransition.
    // Forbidden jumps and role checks still apply; AI cannot be supplied here.
    const result = evaluateLifecyclePersistence({
      persistedIssue: issue({ status: "OPEN" }),
      existingAudit: { exists: false },
      request: request({
        expectedStatus: "OPEN",
        toStatus: "VERIFIED_CLOSED",
        actor: { label: "Bot", role: "Worker" },
      }),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("TRANSITION_NOT_ALLOWED");
    }
  });

  it("documents atomic write intent: success needs both issue and audit payloads", () => {
    const result = evaluateLifecyclePersistence({
      persistedIssue: issue({ status: "READY_TO_RESUME" }),
      existingAudit: { exists: false },
      request: request({
        expectedStatus: "READY_TO_RESUME",
        toStatus: "WORK_REPORTED_DONE",
        actor: { label: "Worker A", role: "Worker" },
      }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.needsWrite).toBe(true);
      expect(result.issue).toBeTruthy();
      expect(result.audit.type).toBe("status_transition");
      expect(result.auditEventId).toBeTruthy();
    }
  });
});
