import { describe, expect, it } from "vitest";
import type { StoredIssue } from "./board";
import { ISSUE_STATUSES } from "./board";
import {
  DEMO_ACTOR_ROLES,
  LIFECYCLE_TRANSITION_TABLE,
  applyLifecycleTransition,
  isTransitionAllowed,
  type DemoActorRole,
  type LifecycleTransitionRequest,
} from "./lifecycle";

const NOW = "2026-11-15T20:00:00.000Z";

function issue(overrides: Partial<StoredIssue> = {}): StoredIssue {
  return {
    id: "issue-1",
    originalNote: "Missing coupling",
    locationLabel: "Mechanical room A",
    title: "Missing pipe coupling",
    description: "Gap between pipe ends",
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
    clientSubmissionId: "issue-1",
    responsiblePerson: null,
    readinessCondition: null,
    ...overrides,
  };
}

function request(
  partial: Partial<LifecycleTransitionRequest> &
    Pick<LifecycleTransitionRequest, "issue" | "toStatus" | "actor">,
): LifecycleTransitionRequest {
  return {
    initiatedBy: "human",
    nowIso: NOW,
    ...partial,
  };
}

const APPROVED_EDGES: Array<{
  from: StoredIssue["status"];
  to: StoredIssue["status"];
  role: DemoActorRole;
  extra?: Partial<LifecycleTransitionRequest>;
}> = [
  { from: "OPEN", to: "BLOCKED", role: "Worker" },
  {
    from: "BLOCKED",
    to: "READY_TO_RESUME",
    role: "Foreman",
    extra: { explicitConfirmation: true, notes: "Coupling delivered and fitted." },
  },
  { from: "READY_TO_RESUME", to: "WORK_REPORTED_DONE", role: "Worker" },
  { from: "WORK_REPORTED_DONE", to: "PENDING_VERIFICATION", role: "Worker" },
  {
    from: "PENDING_VERIFICATION",
    to: "VERIFIED_CLOSED",
    role: "Verifier",
    extra: { explicitConfirmation: true, notes: "Field verification complete." },
  },
  {
    from: "PENDING_VERIFICATION",
    to: "REOPENED",
    role: "Verifier",
    extra: { reason: "Leak still present after claimed fix." },
  },
  {
    from: "VERIFIED_CLOSED",
    to: "REOPENED",
    role: "Foreman",
    extra: { reason: "Regression found after closeout." },
  },
  { from: "REOPENED", to: "BLOCKED", role: "Worker" },
  { from: "REOPENED", to: "READY_TO_RESUME", role: "Foreman" },
];

describe("lifecycle transition table", () => {
  it("covers every approved state and only approved edges", () => {
    for (const status of ISSUE_STATUSES) {
      expect(LIFECYCLE_TRANSITION_TABLE[status]).toBeDefined();
    }
    expect(LIFECYCLE_TRANSITION_TABLE.OPEN).toEqual(["BLOCKED"]);
    expect(LIFECYCLE_TRANSITION_TABLE.WORK_REPORTED_DONE).toEqual([
      "PENDING_VERIFICATION",
    ]);
    expect(isTransitionAllowed("WORK_REPORTED_DONE", "VERIFIED_CLOSED")).toBe(
      false,
    );
  });
});

describe("approved transitions", () => {
  for (const edge of APPROVED_EDGES) {
    it(`allows ${edge.from} -> ${edge.to} for demo role ${edge.role}`, () => {
      const source = issue({
        status: edge.from,
        blocker: edge.from === "BLOCKED",
        title: "Preserve me",
        originalNote: "Keep note",
      });
      const frozen = structuredClone(source);
      const result = applyLifecycleTransition(
        request({
          issue: source,
          toStatus: edge.to,
          actor: { label: "Demo Person", role: edge.role },
          ...edge.extra,
        }),
      );
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.issue.status).toBe(edge.to);
        expect(result.issue.title).toBe("Preserve me");
        expect(result.issue.originalNote).toBe("Keep note");
        expect(result.issue.updatedAt).toBe(NOW);
        expect(result.audit.type).toBe("status_transition");
        expect(result.audit.previousStatus).toBe(edge.from);
        expect(result.audit.nextStatus).toBe(edge.to);
        expect(result.audit.actorLabel).toBe("Demo Person");
        expect(result.audit.actorRole).toBe(edge.role);
        expect(result.audit.initiation).toBe("human");
        expect(result.audit.humanConfirmed).toBe(true);
        expect(result.audit.at).toBe(NOW);
      }
      expect(source).toEqual(frozen);
    });
  }
});

describe("prohibited transitions", () => {
  it("rejects every same-state transition", () => {
    for (const status of ISSUE_STATUSES) {
      const result = applyLifecycleTransition(
        request({
          issue: issue({ status }),
          toStatus: status,
          actor: { label: "A", role: "Foreman" },
          reason: "n/a",
          explicitConfirmation: true,
          notes: "n/a",
        }),
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe("SAME_STATE");
      }
    }
  });

  it("rejects WORK_REPORTED_DONE -> VERIFIED_CLOSED jump", () => {
    const result = applyLifecycleTransition(
      request({
        issue: issue({ status: "WORK_REPORTED_DONE" }),
        toStatus: "VERIFIED_CLOSED",
        actor: { label: "Verifier One", role: "Verifier" },
        explicitConfirmation: true,
        notes: "Should not matter",
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("TRANSITION_NOT_ALLOWED");
    }
  });

  it("rejects OPEN -> VERIFIED_CLOSED and other unapproved edges", () => {
    const illegal: Array<[StoredIssue["status"], StoredIssue["status"]]> = [
      ["OPEN", "READY_TO_RESUME"],
      ["OPEN", "VERIFIED_CLOSED"],
      ["BLOCKED", "WORK_REPORTED_DONE"],
      ["READY_TO_RESUME", "PENDING_VERIFICATION"],
      ["VERIFIED_CLOSED", "OPEN"],
    ];
    for (const [from, to] of illegal) {
      const result = applyLifecycleTransition(
        request({
          issue: issue({ status: from }),
          toStatus: to,
          actor: { label: "A", role: "Foreman" },
          reason: "x",
          explicitConfirmation: true,
          notes: "y",
        }),
      );
      expect(result.ok).toBe(false);
    }
  });
});

describe("human actor and initiation safeguards", () => {
  it("rejects missing human actor label", () => {
    const result = applyLifecycleTransition(
      request({
        issue: issue(),
        toStatus: "BLOCKED",
        actor: { label: "   ", role: "Worker" },
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("INVALID_ACTOR");
    }
  });

  it("rejects invalid demo role", () => {
    const result = applyLifecycleTransition(
      request({
        issue: issue(),
        toStatus: "BLOCKED",
        actor: { label: "Alex", role: "Admin" as DemoActorRole },
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("INVALID_ROLE");
    }
  });

  it("rejects role not permitted for the edge", () => {
    const result = applyLifecycleTransition(
      request({
        issue: issue({ status: "BLOCKED", blocker: true }),
        toStatus: "READY_TO_RESUME",
        actor: { label: "Worker One", role: "Worker" },
        explicitConfirmation: true,
        notes: "Cleared",
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("ROLE_NOT_PERMITTED");
    }
  });

  it("rejects AI initiation and missing human initiation", () => {
    const ai = applyLifecycleTransition(
      request({
        issue: issue(),
        toStatus: "BLOCKED",
        actor: { label: "Bot", role: "Worker" },
        initiatedBy: "ai",
      }),
    );
    expect(ai.ok).toBe(false);
    if (!ai.ok) {
      expect(ai.code).toBe("AI_INITIATION_FORBIDDEN");
    }

    const missing = applyLifecycleTransition(
      request({
        issue: issue(),
        toStatus: "BLOCKED",
        actor: { label: "Alex", role: "Worker" },
        initiatedBy: "system",
      }),
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.code).toBe("MISSING_HUMAN_INITIATION");
    }
  });

  it("documents only the approved demo roles", () => {
    expect(DEMO_ACTOR_ROLES).toEqual(["Worker", "Foreman", "Verifier"]);
  });
});

describe("reason and confirmation requirements", () => {
  it("requires reason when reopening", () => {
    const result = applyLifecycleTransition(
      request({
        issue: issue({ status: "VERIFIED_CLOSED" }),
        toStatus: "REOPENED",
        actor: { label: "Foreman A", role: "Foreman" },
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("MISSING_REASON");
    }
  });

  it("requires confirmation and notes for blocker clearance", () => {
    const noConfirm = applyLifecycleTransition(
      request({
        issue: issue({ status: "BLOCKED", blocker: true }),
        toStatus: "READY_TO_RESUME",
        actor: { label: "Foreman A", role: "Foreman" },
        notes: "Cleared",
      }),
    );
    expect(noConfirm.ok).toBe(false);
    if (!noConfirm.ok) {
      expect(noConfirm.code).toBe("MISSING_CONFIRMATION");
    }

    const noNotes = applyLifecycleTransition(
      request({
        issue: issue({ status: "BLOCKED", blocker: true }),
        toStatus: "READY_TO_RESUME",
        actor: { label: "Foreman A", role: "Foreman" },
        explicitConfirmation: true,
      }),
    );
    expect(noNotes.ok).toBe(false);
    if (!noNotes.ok) {
      expect(noNotes.code).toBe("MISSING_NOTES");
    }
  });

  it("requires confirmation and notes for verified closeout", () => {
    const result = applyLifecycleTransition(
      request({
        issue: issue({ status: "PENDING_VERIFICATION" }),
        toStatus: "VERIFIED_CLOSED",
        actor: { label: "Verifier A", role: "Verifier" },
        explicitConfirmation: true,
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("MISSING_NOTES");
    }
  });
});

describe("history and field preservation", () => {
  it("records priorClosureStatus when reopening from VERIFIED_CLOSED", () => {
    const source = issue({
      status: "VERIFIED_CLOSED",
      title: "Closed title",
      description: "Closed description",
    });
    const result = applyLifecycleTransition(
      request({
        issue: source,
        toStatus: "REOPENED",
        actor: { label: "Foreman A", role: "Foreman" },
        reason: "Regression found",
      }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.audit.priorClosureStatus).toBe("VERIFIED_CLOSED");
      expect(result.audit.reason).toBe("Regression found");
      expect(result.issue.title).toBe("Closed title");
      expect(result.issue.description).toBe("Closed description");
    }
  });

  it("sets blocker true on BLOCKED and false on clearance", () => {
    const blocked = applyLifecycleTransition(
      request({
        issue: issue({ status: "OPEN", blocker: false }),
        toStatus: "BLOCKED",
        actor: { label: "Worker A", role: "Worker" },
      }),
    );
    expect(blocked.ok).toBe(true);
    if (blocked.ok) {
      expect(blocked.issue.blocker).toBe(true);
    }

    const cleared = applyLifecycleTransition(
      request({
        issue: issue({ status: "BLOCKED", blocker: true }),
        toStatus: "READY_TO_RESUME",
        actor: { label: "Foreman A", role: "Foreman" },
        explicitConfirmation: true,
        notes: "Material arrived",
      }),
    );
    expect(cleared.ok).toBe(true);
    if (cleared.ok) {
      expect(cleared.issue.blocker).toBe(false);
      expect(cleared.audit.notes).toBe("Material arrived");
    }
  });

  it("does not mutate the input issue object", () => {
    const source = issue({ status: "OPEN" });
    const before = structuredClone(source);
    applyLifecycleTransition(
      request({
        issue: source,
        toStatus: "BLOCKED",
        actor: { label: "Worker A", role: "Worker" },
      }),
    );
    expect(source).toEqual(before);
  });
});
