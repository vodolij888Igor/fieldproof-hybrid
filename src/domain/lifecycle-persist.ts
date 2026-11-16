/**
 * GATE 4.4b — pure evaluation for persisting a human lifecycle transition.
 *
 * No Firestore SDK calls here. The persistence layer wraps this result in a
 * runTransaction. Demo roles are labels only — not production authorization.
 * Server-side authn/authz is NOT implemented.
 */

import type { IssueLifecycleStatus, StoredIssue } from "./board";
import {
  applyLifecycleTransition,
  type DemoActor,
  type LifecycleAuditEvent,
  type LifecycleErrorCode,
  type LifecycleResult,
} from "./lifecycle";

export type PersistLifecycleErrorCode =
  | LifecycleErrorCode
  | "ISSUE_NOT_FOUND"
  | "STALE_STATUS"
  | "DUPLICATE_REQUEST_CONFLICT"
  | "EMULATOR_REQUIRED"
  | "INVALID_REQUEST_ID"
  | "PERSISTENCE_FAILED";

export interface PersistLifecycleRequest {
  issueId: string;
  /** Status shown when the human started this action (optimistic concurrency). */
  expectedStatus: IssueLifecycleStatus;
  toStatus: IssueLifecycleStatus;
  actor: DemoActor;
  reason?: string;
  notes?: string;
  explicitConfirmation?: boolean;
  /** Explicit timestamp for deterministic evaluation. */
  nowIso: string;
  /**
   * Stable id for this human click / submission.
   * Used as the audit document id so transaction retries stay idempotent.
   */
  clientRequestId: string;
}

export interface ExistingAuditSnapshot {
  exists: boolean;
  previousStatus?: IssueLifecycleStatus | null;
  nextStatus?: IssueLifecycleStatus | null;
  issueId?: string | null;
}

export type PersistLifecycleEvaluation =
  | {
      ok: true;
      alreadyApplied: boolean;
      issue: StoredIssue;
      audit: LifecycleAuditEvent;
      auditEventId: string;
      /** When false, caller must write issue + audit inside the same transaction. */
      needsWrite: boolean;
    }
  | {
      ok: false;
      code: PersistLifecycleErrorCode;
      error: string;
    };

function asLifecycleFailure(
  result: Extract<LifecycleResult, { ok: false }>,
): PersistLifecycleEvaluation {
  return {
    ok: false,
    code: result.code,
    error: result.error,
  };
}

/**
 * Decide whether a human transition may be persisted, using the authoritative
 * domain engine. Does not mutate inputs and does not write.
 */
export function evaluateLifecyclePersistence(args: {
  persistedIssue: StoredIssue | null;
  existingAudit: ExistingAuditSnapshot;
  request: PersistLifecycleRequest;
}): PersistLifecycleEvaluation {
  const { persistedIssue, existingAudit, request } = args;
  const requestId = request.clientRequestId?.trim() ?? "";

  if (!requestId) {
    return {
      ok: false,
      code: "INVALID_REQUEST_ID",
      error: "clientRequestId is required for idempotent audit persistence.",
    };
  }

  if (!persistedIssue) {
    return {
      ok: false,
      code: "ISSUE_NOT_FOUND",
      error: `Issue ${request.issueId} was not found in Firestore.`,
    };
  }

  if (persistedIssue.id !== request.issueId) {
    return {
      ok: false,
      code: "ISSUE_NOT_FOUND",
      error: "Persisted issue id does not match the requested issue id.",
    };
  }

  // Idempotent retry: audit already written for this human request.
  if (existingAudit.exists) {
    const matches =
      existingAudit.issueId === request.issueId &&
      existingAudit.previousStatus === request.expectedStatus &&
      existingAudit.nextStatus === request.toStatus;
    if (!matches) {
      return {
        ok: false,
        code: "DUPLICATE_REQUEST_CONFLICT",
        error:
          "clientRequestId already has an audit event that does not match this transition.",
      };
    }
    if (persistedIssue.status !== request.toStatus) {
      return {
        ok: false,
        code: "DUPLICATE_REQUEST_CONFLICT",
        error:
          "Audit event exists for this request, but issue status does not match the recorded transition.",
      };
    }
    const replayAudit: LifecycleAuditEvent = {
      type: "status_transition",
      issueId: request.issueId,
      previousStatus: request.expectedStatus,
      nextStatus: request.toStatus,
      at: request.nowIso.trim(),
      actorLabel: request.actor.label.trim(),
      actorRole: request.actor.role,
      reason: request.reason?.trim() ? request.reason.trim() : null,
      notes: request.notes?.trim() ? request.notes.trim() : null,
      humanConfirmed: true,
      initiation: "human",
      priorClosureStatus:
        request.toStatus === "REOPENED" &&
        (request.expectedStatus === "VERIFIED_CLOSED" ||
          request.expectedStatus === "PENDING_VERIFICATION")
          ? request.expectedStatus
          : null,
    };
    return {
      ok: true,
      alreadyApplied: true,
      needsWrite: false,
      issue: persistedIssue,
      audit: replayAudit,
      auditEventId: requestId,
    };
  }

  if (persistedIssue.status !== request.expectedStatus) {
    return {
      ok: false,
      code: "STALE_STATUS",
      error: `Stale transition rejected: expected ${request.expectedStatus}, persisted is ${persistedIssue.status}.`,
    };
  }

  const domainResult = applyLifecycleTransition({
    issue: persistedIssue,
    toStatus: request.toStatus,
    actor: request.actor,
    initiatedBy: "human",
    nowIso: request.nowIso,
    reason: request.reason,
    notes: request.notes,
    explicitConfirmation: request.explicitConfirmation,
  });

  if (!domainResult.ok) {
    return asLifecycleFailure(domainResult);
  }

  return {
    ok: true,
    alreadyApplied: false,
    needsWrite: true,
    issue: domainResult.issue,
    audit: domainResult.audit,
    auditEventId: requestId,
  };
}
