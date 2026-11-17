/**
 * GATE 4.7a — human-controlled responsible person and readiness condition.
 *
 * Reuses persisted fields on StoredIssue:
 * - responsiblePerson: string | null  (null/empty ⇒ Unassigned)
 * - readinessCondition: string | null (null/empty ⇒ Not specified)
 *
 * Pure TypeScript. No Firestore calls. No lifecycle transitions.
 * Demo actor roles are labels only — not production authorization.
 */

import type { StoredIssue } from "./board";
import {
  DEMO_ACTOR_ROLES,
  type DemoActor,
  type DemoActorRole,
} from "./lifecycle";

export const MAX_RESPONSIBLE_PERSON_LENGTH = 120;
export const MAX_READINESS_CONDITION_LENGTH = 500;

export type MetadataFieldName = "responsiblePerson" | "readinessCondition";

export interface IssueMetadataAuditEvent {
  type: "issue_metadata_updated";
  issueId: string;
  at: string;
  actorLabel: string;
  actorRole: DemoActorRole;
  humanConfirmed: true;
  initiation: "human";
  /** Only fields that actually changed. */
  changedFields: MetadataFieldName[];
  previousResponsiblePerson: string | null;
  nextResponsiblePerson: string | null;
  previousReadinessCondition: string | null;
  nextReadinessCondition: string | null;
}

export type MetadataErrorCode =
  | "INVALID_ACTOR"
  | "INVALID_ROLE"
  | "MISSING_HUMAN_INITIATION"
  | "AI_INITIATION_FORBIDDEN"
  | "INVALID_TIMESTAMP"
  | "INVALID_RESPONSIBLE_PERSON"
  | "INVALID_READINESS_CONDITION"
  | "CLOSED_ISSUE_READONLY"
  | "NO_CHANGES";

export type MetadataResult =
  | {
      ok: true;
      issue: StoredIssue;
      audit: IssueMetadataAuditEvent;
    }
  | {
      ok: false;
      code: MetadataErrorCode;
      error: string;
    };

export interface MetadataUpdateRequest {
  issue: StoredIssue;
  /**
   * Raw form values. Empty / whitespace ⇒ null (Unassigned / Not specified).
   */
  responsiblePersonInput: string;
  readinessConditionInput: string;
  actor: DemoActor;
  /** Must be explicitly "human". */
  initiatedBy: "human" | "ai" | string;
  nowIso: string;
}

function isDemoRole(value: unknown): value is DemoActorRole {
  return (
    typeof value === "string" &&
    (DEMO_ACTOR_ROLES as readonly string[]).includes(value)
  );
}

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    // Allow common whitespace (tab/LF/CR) only inside readiness; reject other C0/C1.
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      continue;
    }
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

/**
 * Normalize optional metadata text: trim; empty ⇒ null.
 * Does not invent Unassigned / Not specified strings into storage.
 */
export function normalizeOptionalMetadataText(
  raw: string,
  maxLength: number,
  fieldLabel: string,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (typeof raw !== "string") {
    return { ok: false, error: `${fieldLabel} must be text.` };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  if (trimmed.length > maxLength) {
    return {
      ok: false,
      error: `${fieldLabel} exceeds ${maxLength} characters.`,
    };
  }
  if (hasControlCharacters(trimmed)) {
    return {
      ok: false,
      error: `${fieldLabel} contains unsupported control characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function normalizeResponsiblePersonInput(
  raw: string,
): { ok: true; value: string | null } | { ok: false; error: string } {
  const result = normalizeOptionalMetadataText(
    raw,
    MAX_RESPONSIBLE_PERSON_LENGTH,
    "Responsible person",
  );
  if (!result.ok) {
    return result;
  }
  // Responsible person is a short label — reject embedded newlines.
  if (result.value != null && /[\r\n]/.test(result.value)) {
    return {
      ok: false,
      error: "Responsible person must be a single-line name or label.",
    };
  }
  return result;
}

export function normalizeReadinessConditionInput(
  raw: string,
): { ok: true; value: string | null } | { ok: false; error: string } {
  return normalizeOptionalMetadataText(
    raw,
    MAX_READINESS_CONDITION_LENGTH,
    "Readiness condition",
  );
}

/**
 * Apply a human metadata edit without changing status, blocker, title,
 * note, location, AI provenance, or other confirmed fields.
 * Setting readiness text never transitions to READY_TO_RESUME.
 */
export function applyIssueMetadataUpdate(
  request: MetadataUpdateRequest,
): MetadataResult {
  if (request.initiatedBy === "ai") {
    return {
      ok: false,
      code: "AI_INITIATION_FORBIDDEN",
      error: "AI cannot authorize responsible person or readiness edits.",
    };
  }
  if (request.initiatedBy !== "human") {
    return {
      ok: false,
      code: "MISSING_HUMAN_INITIATION",
      error: "Metadata updates require explicit human initiation.",
    };
  }

  const actorLabel = request.actor?.label?.trim() ?? "";
  if (!actorLabel) {
    return {
      ok: false,
      code: "INVALID_ACTOR",
      error: "Demo actor name/label is required.",
    };
  }
  if (!isDemoRole(request.actor.role)) {
    return {
      ok: false,
      code: "INVALID_ROLE",
      error: "Demo role must be Worker, Foreman, or Verifier (simulation only).",
    };
  }

  const nowIso = request.nowIso?.trim() ?? "";
  if (!nowIso || Number.isNaN(Date.parse(nowIso))) {
    return {
      ok: false,
      code: "INVALID_TIMESTAMP",
      error: "A valid ISO timestamp is required.",
    };
  }

  // Closed history is read-only; reopen first via the lifecycle workflow.
  if (request.issue.status === "VERIFIED_CLOSED") {
    return {
      ok: false,
      code: "CLOSED_ISSUE_READONLY",
      error:
        "Verified-closed issues are read-only for ownership/readiness. Reopen the issue first if a change is required.",
    };
  }

  const responsible = normalizeResponsiblePersonInput(
    request.responsiblePersonInput,
  );
  if (!responsible.ok) {
    return {
      ok: false,
      code: "INVALID_RESPONSIBLE_PERSON",
      error: responsible.error,
    };
  }

  const readiness = normalizeReadinessConditionInput(
    request.readinessConditionInput,
  );
  if (!readiness.ok) {
    return {
      ok: false,
      code: "INVALID_READINESS_CONDITION",
      error: readiness.error,
    };
  }

  const previousResponsible = request.issue.responsiblePerson;
  const previousReadiness = request.issue.readinessCondition;
  const nextResponsible = responsible.value;
  const nextReadiness = readiness.value;

  const changedFields: MetadataFieldName[] = [];
  if (previousResponsible !== nextResponsible) {
    changedFields.push("responsiblePerson");
  }
  if (previousReadiness !== nextReadiness) {
    changedFields.push("readinessCondition");
  }
  if (changedFields.length === 0) {
    return {
      ok: false,
      code: "NO_CHANGES",
      error: "No ownership or readiness changes to save.",
    };
  }

  const issue: StoredIssue = {
    ...request.issue,
    responsiblePerson: nextResponsible,
    readinessCondition: nextReadiness,
    updatedAt: nowIso,
    // Explicitly preserve lifecycle and confirmed capture fields.
    status: request.issue.status,
    blocker: request.issue.blocker,
    title: request.issue.title,
    originalNote: request.issue.originalNote,
    locationLabel: request.issue.locationLabel,
    inferenceSource: request.issue.inferenceSource,
    suggestedNextAction: request.issue.suggestedNextAction,
  };

  const audit: IssueMetadataAuditEvent = {
    type: "issue_metadata_updated",
    issueId: request.issue.id,
    at: nowIso,
    actorLabel,
    actorRole: request.actor.role,
    humanConfirmed: true,
    initiation: "human",
    changedFields,
    previousResponsiblePerson: previousResponsible,
    nextResponsiblePerson: nextResponsible,
    previousReadinessCondition: previousReadiness,
    nextReadinessCondition: nextReadiness,
  };

  return { ok: true, issue, audit };
}
