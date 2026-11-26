/**
 * GATE 4.2 board helpers — read-side normalization and client-side filters.
 * Does not invent missing field values or perform status transitions.
 */

export const ISSUE_STATUSES = [
  "OPEN",
  "BLOCKED",
  "READY_TO_RESUME",
  "WORK_REPORTED_DONE",
  "PENDING_VERIFICATION",
  "REOPENED",
  "VERIFIED_CLOSED",
] as const;

export type IssueLifecycleStatus = (typeof ISSUE_STATUSES)[number];

/** Default board view: all unresolved statuses (excludes VERIFIED_CLOSED). */
export const UNRESOLVED_STATUSES: readonly IssueLifecycleStatus[] = [
  "OPEN",
  "BLOCKED",
  "READY_TO_RESUME",
  "WORK_REPORTED_DONE",
  "PENDING_VERIFICATION",
  "REOPENED",
] as const;

export interface StoredIssue {
  id: string;
  originalNote: string;
  locationLabel: string;
  title: string;
  description: string;
  category: string;
  blocker: boolean;
  suggestedNextAction: string;
  status: IssueLifecycleStatus;
  createdAt: string;
  updatedAt: string;
  inferenceSource: string;
  humanConfirmed: boolean;
  /** Honest provenance; missing on legacy docs defaults via normalizeStoredIssue. */
  imageProvenance: "synthetic_fixture" | "user_upload" | null;
  syntheticFixtureId: string | null;
  userImageFileName: string | null;
  userImageMimeType: string | null;
  /**
   * GATE 5.4C durable Storage evidence. Missing on historical docs → treat as not stored.
   * Never invent a ready photo when absent.
   */
  photoEvidenceStatus:
    | "absent"
    | "pending"
    | "ready"
    | "upload_failed"
    | "ref_write_failed"
    | "legacy_unavailable"
    | null;
  photoStoragePath: string | null;
  photoContentType: string | null;
  photoByteLength: number | null;
  photoUploadedAt: string | null;
  photoBoundIssueId: string | null;
  aiSuggestedLocation: string | null;
  clientSubmissionId: string | null;
  /**
   * Optional owner field. Missing / empty / null means unassigned.
   * Never invent a person name when absent.
   */
  responsiblePerson: string | null;
  /**
   * Optional readiness condition. Missing means Not specified in detail view.
   * Never invent a condition text when absent.
   */
  readinessCondition: string | null;
}

export type StatusFilter =
  | "ALL_UNRESOLVED"
  | "ALL"
  | IssueLifecycleStatus;

export type BlockerFilter = "ALL" | "YES" | "NO";

export type ResponsibleFilter = "ALL" | "UNASSIGNED" | string;

export interface BoardFilters {
  status: StatusFilter;
  blocker: BlockerFilter;
  responsible: ResponsibleFilter;
}

export const DEFAULT_BOARD_FILTERS: BoardFilters = {
  status: "ALL_UNRESOLVED",
  blocker: "ALL",
  responsible: "ALL",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function readOptionalString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readRequiredString(value: unknown, fallback?: string): string | null {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim();
  }
  if (fallback !== undefined) {
    return fallback;
  }
  return null;
}

export function isIssueLifecycleStatus(
  value: unknown,
): value is IssueLifecycleStatus {
  return (
    typeof value === "string" &&
    (ISSUE_STATUSES as readonly string[]).includes(value)
  );
}

export function isUnresolvedStatus(status: IssueLifecycleStatus): boolean {
  return (UNRESOLVED_STATUSES as readonly string[]).includes(status);
}

/**
 * Normalize a Firestore document into a StoredIssue.
 * Returns null if required fields are missing or status is unknown.
 * Does not invent title, owner, location, or other business values.
 */
export function normalizeStoredIssue(
  raw: unknown,
  id: string,
): StoredIssue | null {
  if (!id.trim() || !isRecord(raw)) {
    return null;
  }
  if (!isIssueLifecycleStatus(raw.status)) {
    return null;
  }

  const title = readRequiredString(raw.title);
  const description = readRequiredString(raw.description);
  const category = readRequiredString(raw.category);
  const suggestedNextAction = readRequiredString(raw.suggestedNextAction);
  const originalNote = readRequiredString(raw.originalNote);
  const inferenceSource = readRequiredString(raw.inferenceSource);
  const createdAt = readRequiredString(raw.createdAt);
  const updatedAt = readRequiredString(raw.updatedAt);
  // Location may be explicitly "unknown"; blank/missing → preserve as "unknown".
  const locationLabel =
    readRequiredString(raw.locationLabel, "unknown") ?? "unknown";

  if (
    !title ||
    !description ||
    !category ||
    !suggestedNextAction ||
    !originalNote ||
    !inferenceSource ||
    !createdAt ||
    !updatedAt
  ) {
    return null;
  }

  if (typeof raw.blocker !== "boolean") {
    return null;
  }

  const humanConfirmed =
    typeof raw.humanConfirmed === "boolean" ? raw.humanConfirmed : false;

  return {
    id,
    title,
    description,
    category,
    originalNote,
    locationLabel,
    blocker: raw.blocker,
    suggestedNextAction,
    status: raw.status,
    createdAt,
    updatedAt,
    inferenceSource,
    humanConfirmed,
    syntheticFixtureId: readOptionalString(raw.syntheticFixtureId),
    imageProvenance: readImageProvenance(raw),
    userImageFileName: readOptionalString(raw.userImageFileName),
    userImageMimeType: readOptionalString(raw.userImageMimeType),
    ...readPhotoEvidenceFields(raw),
    aiSuggestedLocation: readOptionalString(raw.aiSuggestedLocation),
    clientSubmissionId: readOptionalString(raw.clientSubmissionId),
    responsiblePerson: readOptionalString(raw.responsiblePerson),
    readinessCondition: readOptionalString(raw.readinessCondition),
  };
}

function readPhotoEvidenceFields(raw: Record<string, unknown>): {
  photoEvidenceStatus: StoredIssue["photoEvidenceStatus"];
  photoStoragePath: string | null;
  photoContentType: string | null;
  photoByteLength: number | null;
  photoUploadedAt: string | null;
  photoBoundIssueId: string | null;
} {
  const statusRaw = raw.photoEvidenceStatus;
  const status =
    statusRaw === "absent" ||
    statusRaw === "pending" ||
    statusRaw === "ready" ||
    statusRaw === "upload_failed" ||
    statusRaw === "ref_write_failed" ||
    statusRaw === "legacy_unavailable"
      ? statusRaw
      : null;
  const byteRaw = raw.photoByteLength;
  const photoByteLength =
    typeof byteRaw === "number" && Number.isFinite(byteRaw) && byteRaw > 0
      ? Math.floor(byteRaw)
      : null;
  return {
    photoEvidenceStatus: status,
    photoStoragePath: readOptionalString(raw.photoStoragePath),
    photoContentType: readOptionalString(raw.photoContentType),
    photoByteLength,
    photoUploadedAt: readOptionalString(raw.photoUploadedAt),
    photoBoundIssueId: readOptionalString(raw.photoBoundIssueId),
  };
}

function readImageProvenance(
  raw: Record<string, unknown>,
): "synthetic_fixture" | "user_upload" | null {
  const value = raw.imageProvenance;
  if (value === "synthetic_fixture" || value === "user_upload") {
    return value;
  }
  // Legacy documents: fixture id present ⇒ synthetic; otherwise unknown.
  if (readOptionalString(raw.syntheticFixtureId)) {
    return "synthetic_fixture";
  }
  if (readOptionalString(raw.userImageFileName)) {
    return "user_upload";
  }
  return null;
}

/** Display helper — never invents an owner name. */
export function displayResponsiblePerson(issue: StoredIssue): string {
  return issue.responsiblePerson ?? "Unassigned";
}

/**
 * Explain that an issue still exists but is hidden by the active board filter.
 * Used when a transition or metadata edit moves the record out of the current view.
 */
export function formatIssueHiddenByFilterMessage(
  issue: StoredIssue,
  filters: BoardFilters,
): string {
  const hiddenByResponsible =
    filters.responsible === "UNASSIGNED"
      ? issue.responsiblePerson != null
      : filters.responsible !== "ALL" &&
        issue.responsiblePerson !== filters.responsible;

  if (hiddenByResponsible) {
    const owner = displayResponsiblePerson(issue);
    return `Issue ${issue.id} still exists with status ${issue.status} (Owner: ${owner}), but is hidden by the Responsible filter (${filters.responsible}). Switch Responsible to ALL, UNASSIGNED, or ${owner}.`;
  }

  const filterLabel = filters.status;
  const suggestions =
    issue.status === "VERIFIED_CLOSED"
      ? `Switch Status filter to VERIFIED_CLOSED or ALL.`
      : `Switch Status filter to ${issue.status}, ALL_UNRESOLVED, or ALL.`;
  return `Issue ${issue.id} still exists with status ${issue.status}, but is hidden by the current board filter (${filterLabel}). ${suggestions}`;
}

export function filterStoredIssues(
  issues: StoredIssue[],
  filters: BoardFilters,
): StoredIssue[] {
  return issues.filter((issue) => {
    if (filters.status === "ALL_UNRESOLVED") {
      if (!isUnresolvedStatus(issue.status)) {
        return false;
      }
    } else if (filters.status !== "ALL" && issue.status !== filters.status) {
      return false;
    }

    if (filters.blocker === "YES" && !issue.blocker) {
      return false;
    }
    if (filters.blocker === "NO" && issue.blocker) {
      return false;
    }

    if (filters.responsible === "UNASSIGNED") {
      if (issue.responsiblePerson != null) {
        return false;
      }
    } else if (
      filters.responsible !== "ALL" &&
      issue.responsiblePerson !== filters.responsible
    ) {
      return false;
    }

    return true;
  });
}

export function collectResponsibleOptions(issues: StoredIssue[]): string[] {
  const names = new Set<string>();
  for (const issue of issues) {
    if (issue.responsiblePerson) {
      names.add(issue.responsiblePerson);
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

export function sortIssuesByCreatedAtDesc(issues: StoredIssue[]): StoredIssue[] {
  return [...issues].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
