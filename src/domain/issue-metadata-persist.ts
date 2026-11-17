/**
 * GATE 4.7a — pure evaluation for persisting human ownership/readiness edits.
 *
 * No Firestore SDK calls. Persistence wraps this in a runTransaction.
 * Demo roles are labels only — not production authorization.
 */

import type { StoredIssue } from "./board";
import {
  applyIssueMetadataUpdate,
  type IssueMetadataAuditEvent,
  type MetadataErrorCode,
  type MetadataResult,
} from "./issue-metadata";
import type { DemoActor } from "./lifecycle";

export type PersistMetadataErrorCode =
  | MetadataErrorCode
  | "ISSUE_NOT_FOUND"
  | "STALE_METADATA"
  | "DUPLICATE_REQUEST_CONFLICT"
  | "EMULATOR_REQUIRED"
  | "INVALID_REQUEST_ID"
  | "PERSISTENCE_FAILED";

export interface PersistMetadataRequest {
  issueId: string;
  /** Optimistic concurrency against the values shown when editing began. */
  expectedResponsiblePerson: string | null;
  expectedReadinessCondition: string | null;
  responsiblePersonInput: string;
  readinessConditionInput: string;
  actor: DemoActor;
  nowIso: string;
  /**
   * Stable id for this human Save click.
   * Used as the audit document id so transaction retries stay idempotent.
   */
  clientRequestId: string;
}

export interface ExistingMetadataAuditSnapshot {
  exists: boolean;
  issueId?: string | null;
  type?: string | null;
  nextResponsiblePerson?: string | null;
  nextReadinessCondition?: string | null;
}

export type PersistMetadataEvaluation =
  | {
      ok: true;
      alreadyApplied: boolean;
      issue: StoredIssue;
      audit: IssueMetadataAuditEvent;
      auditEventId: string;
      needsWrite: boolean;
    }
  | {
      ok: false;
      code: PersistMetadataErrorCode;
      error: string;
    };

function asMetadataFailure(
  result: Extract<MetadataResult, { ok: false }>,
): PersistMetadataEvaluation {
  return {
    ok: false,
    code: result.code,
    error: result.error,
  };
}

function sameOptional(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const left = a == null || a.trim() === "" ? null : a.trim();
  const right = b == null || b.trim() === "" ? null : b.trim();
  return left === right;
}

/**
 * Decide whether a human metadata edit may be persisted.
 * Does not mutate inputs and does not write.
 */
export function evaluateMetadataPersistence(args: {
  persistedIssue: StoredIssue | null;
  existingAudit: ExistingMetadataAuditSnapshot;
  request: PersistMetadataRequest;
}): PersistMetadataEvaluation {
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

  const intended = applyIssueMetadataUpdate({
    issue: {
      ...persistedIssue,
      responsiblePerson: request.expectedResponsiblePerson,
      readinessCondition: request.expectedReadinessCondition,
    },
    responsiblePersonInput: request.responsiblePersonInput,
    readinessConditionInput: request.readinessConditionInput,
    actor: request.actor,
    initiatedBy: "human",
    nowIso: request.nowIso,
  });

  // Idempotent retry: audit already written for this human Save.
  if (existingAudit.exists) {
    if (
      !intended.ok ||
      existingAudit.issueId !== request.issueId ||
      existingAudit.type !== "issue_metadata_updated" ||
      !sameOptional(
        existingAudit.nextResponsiblePerson,
        intended.audit.nextResponsiblePerson,
      ) ||
      !sameOptional(
        existingAudit.nextReadinessCondition,
        intended.audit.nextReadinessCondition,
      )
    ) {
      return {
        ok: false,
        code: "DUPLICATE_REQUEST_CONFLICT",
        error:
          "clientRequestId already has an audit event that does not match this metadata update.",
      };
    }

    if (
      !sameOptional(
        persistedIssue.responsiblePerson,
        intended.audit.nextResponsiblePerson,
      ) ||
      !sameOptional(
        persistedIssue.readinessCondition,
        intended.audit.nextReadinessCondition,
      )
    ) {
      return {
        ok: false,
        code: "DUPLICATE_REQUEST_CONFLICT",
        error:
          "Audit event exists for this request, but issue metadata does not match the recorded update.",
      };
    }

    return {
      ok: true,
      alreadyApplied: true,
      needsWrite: false,
      issue: persistedIssue,
      audit: intended.audit,
      auditEventId: requestId,
    };
  }

  if (
    !sameOptional(
      persistedIssue.responsiblePerson,
      request.expectedResponsiblePerson,
    ) ||
    !sameOptional(
      persistedIssue.readinessCondition,
      request.expectedReadinessCondition,
    )
  ) {
    return {
      ok: false,
      code: "STALE_METADATA",
      error:
        "Stale metadata edit rejected: responsible person or readiness condition changed since this form was loaded.",
    };
  }

  // Re-evaluate against the authoritative persisted issue (not the expected clone).
  const domainResult = applyIssueMetadataUpdate({
    issue: persistedIssue,
    responsiblePersonInput: request.responsiblePersonInput,
    readinessConditionInput: request.readinessConditionInput,
    actor: request.actor,
    initiatedBy: "human",
    nowIso: request.nowIso,
  });

  if (!domainResult.ok) {
    return asMetadataFailure(domainResult);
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
