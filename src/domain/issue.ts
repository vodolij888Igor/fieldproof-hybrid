import type { IssueProposal } from "../issue-schema";
import {
  isKnownFixtureId,
  mimeFromFixtureId as mimeFromScenarioFixtureId,
} from "./scenarios";
import type { UserImageMime } from "./user-image";

export type FixtureId =
  | "synthetic-jpeg-generic-field"
  | "synthetic-png-generic-field"
  | "synthetic-jpeg-missing-coupling"
  | "synthetic-png-missing-coupling"
  | "synthetic-jpeg-area-inaccessible"
  | "synthetic-png-area-inaccessible"
  | "synthetic-jpeg-damaged-fitting"
  | "synthetic-png-damaged-fitting";

export type IssueStatus = "OPEN";

export type ImageProvenance = "synthetic_fixture" | "user_upload";

/**
 * Authoritative capture image reference.
 * Bytes for user uploads live only in the analyze session — never in Firestore.
 */
export type CaptureImageRef =
  | { kind: "synthetic_fixture"; fixtureId: FixtureId }
  | {
      kind: "user_upload";
      mimeType: UserImageMime;
      fileName: string;
      byteLength: number;
    };

export interface WorkerCaptureInput {
  workerNote: string;
  /** Authoritative worker location. Use "unknown" when not known. */
  locationLabel: string;
  image: CaptureImageRef;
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
  /**
   * Honest image provenance.
   * GATE 5.4C: visitor mode may persist bytes in Storage; Firestore keeps references only.
   * syntheticFixtureId is set only for synthetic fixtures; null for user uploads.
   */
  imageProvenance: ImageProvenance;
  syntheticFixtureId: FixtureId | null;
  userImageFileName: string | null;
  userImageMimeType: UserImageMime | null;
  photoEvidenceStatus:
    | "absent"
    | "pending"
    | "ready"
    | "upload_failed"
    | "ref_write_failed"
    | "legacy_unavailable";
  photoStoragePath: string | null;
  photoContentType: UserImageMime | null;
  photoByteLength: number | null;
  photoUploadedAt: string | null;
  photoBoundIssueId: string | null;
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

export function validateCaptureImageRef(
  image: CaptureImageRef,
): { ok: true; value: CaptureImageRef } | { ok: false; error: string } {
  if (image.kind === "synthetic_fixture") {
    if (!isKnownFixtureId(image.fixtureId)) {
      return {
        ok: false,
        error: "Select an approved synthetic demo fixture (JPEG or PNG).",
      };
    }
    return { ok: true, value: image };
  }
  if (image.kind === "user_upload") {
    if (image.mimeType !== "image/jpeg" && image.mimeType !== "image/png") {
      return { ok: false, error: "Only JPEG and PNG uploads are supported." };
    }
    if (!image.fileName.trim()) {
      return { ok: false, error: "Uploaded image is missing a file name." };
    }
    if (image.byteLength <= 0) {
      return { ok: false, error: "Uploaded image has no data." };
    }
    return {
      ok: true,
      value: {
        kind: "user_upload",
        mimeType: image.mimeType,
        fileName: image.fileName.trim(),
        byteLength: image.byteLength,
      },
    };
  }
  return { ok: false, error: "Capture image source is missing." };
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
  const imageCheck = validateCaptureImageRef(input.image);
  if (!imageCheck.ok) {
    return imageCheck;
  }
  return {
    ok: true,
    value: {
      workerNote: note,
      locationLabel: normalizeWorkerLocation(input.locationLabel),
      image: imageCheck.value,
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
 * GATE 5.4C: Firestore stores photo references only; bytes go to Storage in visitor mode.
 */
export function buildConfirmedOpenIssue(params: {
  proposalSessionId: string;
  worker: WorkerCaptureInput;
  inferenceSource: string;
  edited: EditableProposalFields;
  aiSuggestedLocation: string;
  nowIso?: string;
  /** Defaults to legacy (no secure Storage path without Auth UID). */
  persistenceMode?: "legacy" | "visitor";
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
  const image = workerCheck.value.image;
  const imageProvenance =
    image.kind === "user_upload" ? "user_upload" : "synthetic_fixture";
  const persistenceMode = params.persistenceMode ?? "legacy";
  const photo =
    imageProvenance === "synthetic_fixture"
      ? {
          photoEvidenceStatus: "absent" as const,
          photoStoragePath: null,
          photoContentType: null,
          photoByteLength: null,
          photoUploadedAt: null,
          photoBoundIssueId: null,
        }
      : persistenceMode === "visitor"
        ? {
            photoEvidenceStatus: "pending" as const,
            photoStoragePath: null,
            photoContentType: null,
            photoByteLength: null,
            photoUploadedAt: null,
            photoBoundIssueId: null,
          }
        : {
            photoEvidenceStatus: "legacy_unavailable" as const,
            photoStoragePath: null,
            photoContentType: null,
            photoByteLength: null,
            photoUploadedAt: null,
            photoBoundIssueId: null,
          };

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
    imageProvenance,
    syntheticFixtureId:
      image.kind === "synthetic_fixture" ? image.fixtureId : null,
    userImageFileName: image.kind === "user_upload" ? image.fileName : null,
    userImageMimeType: image.kind === "user_upload" ? image.mimeType : null,
    ...photo,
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

/** @deprecated Prefer fixtureIdForScenario — kept for GATE 2 diagnostic helpers. */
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
  return mimeFromScenarioFixtureId(fixtureId);
}
