import type { IssueProposal } from "../issue-schema";

export type FixtureId = "synthetic-jpeg-missing-coupling" | "synthetic-png-missing-coupling";

export type IssueStatus = "OPEN";

export interface WorkerCaptureInput {
  fixtureId: FixtureId;
  workerNote: string;
  /** Authoritative worker location. Use "unknown" when not known. */
  locationLabel: string;
}

export interface AiIssueProposalView {
  proposalSessionId: string;
  inferenceSource: string;
  proposal: IssueProposal;
  /** AI-suggested location — never authoritative. */
  aiSuggestedLocation: string;
  rawResponseText: string;
  elapsedMs: number;
  worker: WorkerCaptureInput;
}

export interface ConfirmedOpenIssue {
  id: string;
  originalNote: string;
  locationLabel: string;
  title: string;
  description: string;
  category: string;
  blocker: boolean;
  suggestedNextAction: string;
  status: IssueStatus;
  createdAt: string;
  updatedAt: string;
  inferenceSource: string;
  humanConfirmed: true;
  syntheticFixtureId: FixtureId;
  aiSuggestedLocation: string;
  clientSubmissionId: string;
}

export interface IssueCreatedAuditEvent {
  type: "issue_created";
  at: string;
  inferenceSource: string;
  humanConfirmed: true;
  clientSubmissionId: string;
}

const UNKNOWN_LOCATION = "unknown";

const FORBIDDEN_CLAIM =
  /\b(work\s+(was|has\s+been)\s+completed|material\s+(was|has\s+been)\s+received|safety\s+(was|has\s+been)\s+verified)\b/i;

export function normalizeWorkerLocation(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return UNKNOWN_LOCATION;
  }
  return trimmed;
}

export function validateWorkerCapture(
  input: WorkerCaptureInput,
): { ok: true; value: WorkerCaptureInput } | { ok: false; error: string } {
  const note = input.workerNote.trim();
  if (note.length < 3) {
    return { ok: false, error: "Worker note must be at least 3 characters." };
  }
  if (note.length > 2000) {
    return { ok: false, error: "Worker note must be at most 2000 characters." };
  }
  if (
    input.fixtureId !== "synthetic-jpeg-missing-coupling" &&
    input.fixtureId !== "synthetic-png-missing-coupling"
  ) {
    return { ok: false, error: "Select a synthetic JPEG or PNG fixture." };
  }
  return {
    ok: true,
    value: {
      fixtureId: input.fixtureId,
      workerNote: note,
      locationLabel: normalizeWorkerLocation(input.locationLabel),
    },
  };
}

export function findForbiddenCompletionClaims(...texts: string[]): string | null {
  for (const text of texts) {
    if (FORBIDDEN_CLAIM.test(text)) {
      return "AI proposal asserts completion, material receipt, or safety verification. Reject and revise.";
    }
  }
  return null;
}

export interface EditableProposalFields {
  title: string;
  description: string;
  category: string;
  blocker: boolean;
  suggestedNextAction: string;
}

export function validateEditableProposal(
  fields: EditableProposalFields,
): { ok: true } | { ok: false; error: string } {
  if (!fields.title.trim()) {
    return { ok: false, error: "Title is required before confirm." };
  }
  if (!fields.description.trim()) {
    return { ok: false, error: "Description is required before confirm." };
  }
  if (!fields.category.trim()) {
    return { ok: false, error: "Category is required before confirm." };
  }
  if (!fields.suggestedNextAction.trim()) {
    return { ok: false, error: "Suggested next action is required before confirm." };
  }
  const forbidden = findForbiddenCompletionClaims(
    fields.title,
    fields.description,
    fields.category,
    fields.suggestedNextAction,
  );
  if (forbidden) {
    return { ok: false, error: forbidden };
  }
  return { ok: true };
}

/**
 * Build the confirmed OPEN issue draft.
 * Worker location is always authoritative; AI location is stored only as suggestion metadata.
 */
export function buildConfirmedOpenIssue(params: {
  proposalSessionId: string;
  worker: WorkerCaptureInput;
  inferenceSource: string;
  edited: EditableProposalFields;
  aiSuggestedLocation: string;
  nowIso?: string;
}):
  | { ok: true; issue: ConfirmedOpenIssue; audit: IssueCreatedAuditEvent }
  | { ok: false; error: string } {
  const workerCheck = validateWorkerCapture(params.worker);
  if (!workerCheck.ok) {
    return workerCheck;
  }
  const editCheck = validateEditableProposal(params.edited);
  if (!editCheck.ok) {
    return editCheck;
  }
  if (!params.inferenceSource.trim()) {
    return { ok: false, error: "Missing actual inferenceSource from SDK response." };
  }
  if (!params.proposalSessionId.trim()) {
    return { ok: false, error: "Missing proposal session id." };
  }

  const now = params.nowIso ?? new Date().toISOString();
  const locationLabel = workerCheck.value.locationLabel;

  const issue: ConfirmedOpenIssue = {
    id: params.proposalSessionId,
    originalNote: workerCheck.value.workerNote,
    locationLabel,
    title: params.edited.title.trim(),
    description: params.edited.description.trim(),
    category: params.edited.category.trim(),
    blocker: params.edited.blocker,
    suggestedNextAction: params.edited.suggestedNextAction.trim(),
    status: "OPEN",
    createdAt: now,
    updatedAt: now,
    inferenceSource: params.inferenceSource,
    humanConfirmed: true,
    syntheticFixtureId: workerCheck.value.fixtureId,
    aiSuggestedLocation: params.aiSuggestedLocation,
    clientSubmissionId: params.proposalSessionId,
  };

  const audit: IssueCreatedAuditEvent = {
    type: "issue_created",
    at: now,
    inferenceSource: params.inferenceSource,
    humanConfirmed: true,
    clientSubmissionId: params.proposalSessionId,
  };

  return { ok: true, issue, audit };
}

export function fixtureIdFromMime(
  mime: "image/jpeg" | "image/png",
): FixtureId {
  return mime === "image/jpeg"
    ? "synthetic-jpeg-missing-coupling"
    : "synthetic-png-missing-coupling";
}

export function mimeFromFixtureId(
  fixtureId: FixtureId,
): "image/jpeg" | "image/png" {
  return fixtureId === "synthetic-jpeg-missing-coupling"
    ? "image/jpeg"
    : "image/png";
}
