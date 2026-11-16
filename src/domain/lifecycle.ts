/**
 * GATE 4.4a — deterministic issue lifecycle transition engine.
 *
 * Pure TypeScript. No UI. No Firestore persistence.
 * Demo actor roles are labels for competition UX only —
 * they are NOT production authentication or authorization.
 * Server-side authn/authz is NOT implemented by this engine.
 *
 * AI output must never authorize or trigger transitions.
 */

import type { IssueLifecycleStatus, StoredIssue } from "./board";
import { ISSUE_STATUSES } from "./board";

export const DEMO_ACTOR_ROLES = ["Worker", "Foreman", "Verifier"] as const;
export type DemoActorRole = (typeof DEMO_ACTOR_ROLES)[number];

export type TransitionInitiator = "human";

export interface DemoActor {
  /** Nonempty display label for the human initiating the transition. */
  label: string;
  /** Competition demo role label only — not authenticated authorization. */
  role: DemoActorRole;
}

export interface LifecycleTransitionRequest {
  issue: StoredIssue;
  toStatus: IssueLifecycleStatus;
  actor: DemoActor;
  /**
   * Must be explicitly "human".
   * AI-initiated or omitted initiation is rejected.
   */
  initiatedBy: TransitionInitiator | "ai" | string;
  /** Explicit ISO timestamp for deterministic tests. */
  nowIso: string;
  /** Required when reopening. */
  reason?: string;
  /** Supporting notes; required with confirmation for clearance/closeout. */
  notes?: string;
  /**
   * Explicit human confirmation checkbox/flag.
   * Required for blocker clearance and verified closeout.
   */
  explicitConfirmation?: boolean;
}

export interface LifecycleAuditEvent {
  type: "status_transition";
  issueId: string;
  previousStatus: IssueLifecycleStatus;
  nextStatus: IssueLifecycleStatus;
  at: string;
  actorLabel: string;
  actorRole: DemoActorRole;
  reason: string | null;
  notes: string | null;
  humanConfirmed: true;
  initiation: "human";
  /**
   * When reopening from a closed/pending state, records the status left behind
   * so prior closure remains visible in history.
   */
  priorClosureStatus: IssueLifecycleStatus | null;
}

export type LifecycleErrorCode =
  | "INVALID_STATUS"
  | "SAME_STATE"
  | "TRANSITION_NOT_ALLOWED"
  | "MISSING_HUMAN_INITIATION"
  | "AI_INITIATION_FORBIDDEN"
  | "INVALID_ACTOR"
  | "INVALID_ROLE"
  | "ROLE_NOT_PERMITTED"
  | "MISSING_REASON"
  | "MISSING_CONFIRMATION"
  | "MISSING_NOTES"
  | "INVALID_TIMESTAMP";

export type LifecycleResult =
  | {
      ok: true;
      issue: StoredIssue;
      audit: LifecycleAuditEvent;
    }
  | {
      ok: false;
      code: LifecycleErrorCode;
      error: string;
    };

/** Deterministic allowed edges: from -> to[]. */
export const LIFECYCLE_TRANSITION_TABLE: Readonly<
  Record<IssueLifecycleStatus, readonly IssueLifecycleStatus[]>
> = {
  OPEN: ["BLOCKED"],
  BLOCKED: ["READY_TO_RESUME"],
  READY_TO_RESUME: ["WORK_REPORTED_DONE"],
  WORK_REPORTED_DONE: ["PENDING_VERIFICATION"],
  PENDING_VERIFICATION: ["VERIFIED_CLOSED", "REOPENED"],
  VERIFIED_CLOSED: ["REOPENED"],
  REOPENED: ["BLOCKED", "READY_TO_RESUME"],
};

/**
 * Demo-role intent matrix from locked MVP competition contract.
 * These labels are NOT production authorization.
 */
export const TRANSITION_DEMO_ROLES: Readonly<
  Record<string, readonly DemoActorRole[]>
> = {
  "OPEN->BLOCKED": ["Worker", "Foreman"],
  "BLOCKED->READY_TO_RESUME": ["Foreman"],
  "READY_TO_RESUME->WORK_REPORTED_DONE": ["Worker"],
  "WORK_REPORTED_DONE->PENDING_VERIFICATION": ["Worker", "Foreman"],
  "PENDING_VERIFICATION->VERIFIED_CLOSED": ["Verifier"],
  "PENDING_VERIFICATION->REOPENED": ["Verifier", "Foreman"],
  "VERIFIED_CLOSED->REOPENED": ["Foreman", "Verifier"],
  "REOPENED->BLOCKED": ["Worker", "Foreman"],
  "REOPENED->READY_TO_RESUME": ["Foreman"],
};

function isLifecycleStatus(value: unknown): value is IssueLifecycleStatus {
  return (
    typeof value === "string" &&
    (ISSUE_STATUSES as readonly string[]).includes(value)
  );
}

function isDemoRole(value: unknown): value is DemoActorRole {
  return (
    typeof value === "string" &&
    (DEMO_ACTOR_ROLES as readonly string[]).includes(value)
  );
}

function edgeKey(
  from: IssueLifecycleStatus,
  to: IssueLifecycleStatus,
): string {
  return `${from}->${to}`;
}

function isReopenTransition(to: IssueLifecycleStatus): boolean {
  return to === "REOPENED";
}

function isBlockerClearance(
  from: IssueLifecycleStatus,
  to: IssueLifecycleStatus,
): boolean {
  return from === "BLOCKED" && to === "READY_TO_RESUME";
}

function isVerifiedCloseout(
  from: IssueLifecycleStatus,
  to: IssueLifecycleStatus,
): boolean {
  return from === "PENDING_VERIFICATION" && to === "VERIFIED_CLOSED";
}

function requiresExplicitConfirmation(
  from: IssueLifecycleStatus,
  to: IssueLifecycleStatus,
): boolean {
  return isBlockerClearance(from, to) || isVerifiedCloseout(from, to);
}

/**
 * Derive blocker flag from the transition itself.
 * Other confirmed issue fields are preserved unchanged.
 */
function nextBlockerFlag(
  issue: StoredIssue,
  from: IssueLifecycleStatus,
  to: IssueLifecycleStatus,
): boolean {
  if (to === "BLOCKED") {
    return true;
  }
  if (isBlockerClearance(from, to)) {
    return false;
  }
  return issue.blocker;
}

function priorClosureForHistory(
  from: IssueLifecycleStatus,
  to: IssueLifecycleStatus,
): IssueLifecycleStatus | null {
  if (!isReopenTransition(to)) {
    return null;
  }
  if (from === "VERIFIED_CLOSED" || from === "PENDING_VERIFICATION") {
    return from;
  }
  return null;
}

/**
 * Apply a human-initiated lifecycle transition in memory.
 * Returns a new issue object; does not mutate the input and does not persist.
 */
export function applyLifecycleTransition(
  request: LifecycleTransitionRequest,
): LifecycleResult {
  const { issue, toStatus, actor, initiatedBy, nowIso } = request;

  if (!isLifecycleStatus(issue.status) || !isLifecycleStatus(toStatus)) {
    return {
      ok: false,
      code: "INVALID_STATUS",
      error: "Issue status or target status is not an approved lifecycle state.",
    };
  }

  if (typeof nowIso !== "string" || nowIso.trim().length === 0) {
    return {
      ok: false,
      code: "INVALID_TIMESTAMP",
      error: "nowIso must be a nonempty timestamp string for deterministic evaluation.",
    };
  }

  if (initiatedBy !== "human") {
    if (initiatedBy === "ai") {
      return {
        ok: false,
        code: "AI_INITIATION_FORBIDDEN",
        error:
          "AI-generated output cannot authorize or trigger lifecycle transitions.",
      };
    }
    return {
      ok: false,
      code: "MISSING_HUMAN_INITIATION",
      error: "Transition requires explicit human initiation (initiatedBy: \"human\").",
    };
  }

  if (!actor || typeof actor.label !== "string" || actor.label.trim().length === 0) {
    return {
      ok: false,
      code: "INVALID_ACTOR",
      error: "A nonempty demo actor identity/label is required.",
    };
  }

  if (!isDemoRole(actor.role)) {
    return {
      ok: false,
      code: "INVALID_ROLE",
      error: "Actor role must be one of: Worker, Foreman, Verifier (demo labels only).",
    };
  }

  if (issue.status === toStatus) {
    return {
      ok: false,
      code: "SAME_STATE",
      error: `Same-state transition rejected: already ${issue.status}.`,
    };
  }

  const allowedNext = LIFECYCLE_TRANSITION_TABLE[issue.status];
  if (!allowedNext.includes(toStatus)) {
    return {
      ok: false,
      code: "TRANSITION_NOT_ALLOWED",
      error: `Transition ${issue.status} -> ${toStatus} is not approved.`,
    };
  }

  const permittedRoles = TRANSITION_DEMO_ROLES[edgeKey(issue.status, toStatus)];
  if (!permittedRoles || !permittedRoles.includes(actor.role)) {
    return {
      ok: false,
      code: "ROLE_NOT_PERMITTED",
      error: `Demo role ${actor.role} cannot perform ${issue.status} -> ${toStatus}. Not production authorization.`,
    };
  }

  if (isReopenTransition(toStatus)) {
    const reason = request.reason?.trim() ?? "";
    if (!reason) {
      return {
        ok: false,
        code: "MISSING_REASON",
        error: "Reopening an issue requires a nonempty reason.",
      };
    }
  }

  if (requiresExplicitConfirmation(issue.status, toStatus)) {
    if (request.explicitConfirmation !== true) {
      return {
        ok: false,
        code: "MISSING_CONFIRMATION",
        error:
          "Blocker clearance and verified closeout require explicit human confirmation.",
      };
    }
    const notes = request.notes?.trim() ?? "";
    if (!notes) {
      return {
        ok: false,
        code: "MISSING_NOTES",
        error:
          "Blocker clearance and verified closeout require supporting human notes.",
      };
    }
  }

  const reason = request.reason?.trim() ? request.reason.trim() : null;
  const notes = request.notes?.trim() ? request.notes.trim() : null;

  const nextIssue: StoredIssue = {
    ...issue,
    status: toStatus,
    blocker: nextBlockerFlag(issue, issue.status, toStatus),
    updatedAt: nowIso.trim(),
  };

  const audit: LifecycleAuditEvent = {
    type: "status_transition",
    issueId: issue.id,
    previousStatus: issue.status,
    nextStatus: toStatus,
    at: nowIso.trim(),
    actorLabel: actor.label.trim(),
    actorRole: actor.role,
    reason,
    notes,
    humanConfirmed: true,
    initiation: "human",
    priorClosureStatus: priorClosureForHistory(issue.status, toStatus),
  };

  return { ok: true, issue: nextIssue, audit };
}

export function isTransitionAllowed(
  from: IssueLifecycleStatus,
  to: IssueLifecycleStatus,
): boolean {
  if (from === to) {
    return false;
  }
  return LIFECYCLE_TRANSITION_TABLE[from].includes(to);
}

/**
 * Allowed next statuses for a demo role, derived from the single transition table.
 * Demo roles are competition labels only — not production authorization.
 */
export function listAllowedTransitionsForDemoRole(
  from: IssueLifecycleStatus,
  role: DemoActorRole,
): IssueLifecycleStatus[] {
  if (!isLifecycleStatus(from) || !isDemoRole(role)) {
    return [];
  }
  return LIFECYCLE_TRANSITION_TABLE[from].filter((to) => {
    const permitted = TRANSITION_DEMO_ROLES[edgeKey(from, to)];
    return Boolean(permitted?.includes(role));
  });
}
