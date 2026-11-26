/**
 * GATE 4.3 — read-only detail display helpers.
 * Never invents missing business values.
 */

import type { StoredIssue } from "./board";
import { displayResponsiblePerson } from "./board";

export interface StoredAuditEvent {
  id: string;
  type: string | null;
  at: string | null;
  inferenceSource: string | null;
  humanConfirmed: boolean | null;
  clientSubmissionId: string | null;
  /** Other stored keys preserved as stringified values for transparency. */
  extraFields: Record<string, string>;
}

export function displayOptionalText(
  value: string | null | undefined,
  emptyLabel: "Not specified" | "Unknown" = "Not specified",
): string {
  if (value == null) {
    return emptyLabel;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : emptyLabel;
}

export function displayBooleanFlag(
  value: boolean | null | undefined,
  emptyLabel = "Not specified",
): string {
  if (value === true) {
    return "Yes";
  }
  if (value === false) {
    return "No";
  }
  return emptyLabel;
}

/** Human-friendly timestamp for detail/audit UI. Preserves raw ISO when unparseable. */
export function displayTimestamp(
  value: string | null | undefined,
  emptyLabel: "Not specified" | "Unknown" = "Unknown",
): string {
  const raw = displayOptionalText(value, emptyLabel);
  if (raw === emptyLabel) {
    return raw;
  }
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) {
    return raw;
  }
  // Contest UI uses explicit English locale for consistent founder/judge review.
  return new Date(parsed).toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/** Readable audit event type for timeline headings. */
export function displayAuditEventType(type: string | null | undefined): string {
  const raw = displayOptionalText(type, "Unknown");
  if (raw === "Unknown") {
    return raw;
  }
  const labels: Record<string, string> = {
    issue_created: "Issue created",
    issue_metadata_updated: "Ownership / readiness updated",
    status_transition: "Status transition",
    photo_evidence_updated: "Photo evidence updated",
  };
  return labels[raw] ?? raw.replaceAll("_", " ");
}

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

function readOptionalBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

const KNOWN_AUDIT_KEYS = new Set([
  "type",
  "at",
  "inferenceSource",
  "humanConfirmed",
  "clientSubmissionId",
]);

/**
 * Normalize a Firestore audit document. Unknown/missing known fields stay null.
 * Extra stored keys are exposed without invention.
 */
export function normalizeAuditEvent(
  raw: unknown,
  id: string,
): StoredAuditEvent | null {
  if (!id.trim() || !isRecord(raw)) {
    return null;
  }

  const extraFields: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (KNOWN_AUDIT_KEYS.has(key)) {
      continue;
    }
    if (value === null || value === undefined) {
      extraFields[key] = "Not specified";
      continue;
    }
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      extraFields[key] = String(value);
      continue;
    }
    try {
      extraFields[key] = JSON.stringify(value);
    } catch {
      extraFields[key] = "Unknown";
    }
  }

  return {
    id,
    type: readOptionalString(raw.type),
    at: readOptionalString(raw.at),
    inferenceSource: readOptionalString(raw.inferenceSource),
    humanConfirmed: readOptionalBoolean(raw.humanConfirmed),
    clientSubmissionId: readOptionalString(raw.clientSubmissionId),
    extraFields,
  };
}

export function sortAuditEventsNewestFirst(
  events: StoredAuditEvent[],
): StoredAuditEvent[] {
  return [...events].sort((a, b) => {
    const aAt = a.at ?? "";
    const bAt = b.at ?? "";
    return bAt.localeCompare(aAt);
  });
}

export type DetailField = { label: string; value: string };

/** Structured issue fields for the read-only detail panel (preserve every value). */
export function issueDetailFields(issue: StoredIssue): DetailField[] {
  return [
    { label: "Issue ID", value: issue.id },
    { label: "Title", value: issue.title },
    { label: "Description", value: issue.description },
    { label: "Original worker note", value: issue.originalNote },
    {
      label: "Authoritative worker location",
      value: displayOptionalText(issue.locationLabel, "Unknown"),
    },
    { label: "Status", value: issue.status },
    { label: "Blocker", value: displayBooleanFlag(issue.blocker) },
    { label: "Responsible person", value: displayResponsiblePerson(issue) },
    { label: "Suggested next action", value: issue.suggestedNextAction },
    {
      label: "Readiness condition",
      value: displayOptionalText(issue.readinessCondition),
    },
    {
      label: "inferenceSource (recorded)",
      value: displayOptionalText(issue.inferenceSource, "Unknown"),
    },
    {
      label: "Human confirmed",
      value: displayBooleanFlag(issue.humanConfirmed),
    },
    { label: "Category", value: displayOptionalText(issue.category) },
    {
      label: "Image provenance",
      value: displayOptionalText(issue.imageProvenance),
    },
    {
      label: "Evidence availability",
      value:
        issue.imageProvenance === "synthetic_fixture"
          ? "Synthetic demo image (sample fixture preview — not original field evidence)"
          : issue.imageProvenance === "user_upload"
            ? issue.photoEvidenceStatus === "ready"
              ? "Worker photo stored in Firebase Storage (Firestore holds reference only)"
              : issue.photoEvidenceStatus == null
                ? "Photo not stored — historical metadata-only record"
                : `Worker photo status: ${issue.photoEvidenceStatus}`
            : "Not specified",
    },
    {
      label: "Synthetic fixture",
      value: displayOptionalText(issue.syntheticFixtureId),
    },
    {
      label: "User image file (metadata only)",
      value: displayOptionalText(issue.userImageFileName),
    },
    {
      label: "User image MIME (metadata only)",
      value: displayOptionalText(issue.userImageMimeType),
    },
    {
      label: "Photo evidence status",
      value: displayOptionalText(issue.photoEvidenceStatus),
    },
    {
      label: "Photo Storage path",
      value: displayOptionalText(issue.photoStoragePath),
    },
    {
      label: "Photo bound issue id",
      value: displayOptionalText(issue.photoBoundIssueId),
    },
    {
      label: "AI suggested location (not authoritative)",
      value: displayOptionalText(issue.aiSuggestedLocation),
    },
    {
      label: "Created at",
      value: displayTimestamp(issue.createdAt, "Unknown"),
    },
    {
      label: "Updated at",
      value: displayTimestamp(issue.updatedAt, "Unknown"),
    },
  ];
}

/** Format issue fields for the read-only detail panel. */
export function formatIssueDetailLines(issue: StoredIssue): string[] {
  return issueDetailFields(issue).map((field) => `${field.label}: ${field.value}`);
}

/** Structured audit fields — timestamps, actor labels, and extras preserved. */
export function auditEventFields(event: StoredAuditEvent): DetailField[] {
  const fields: DetailField[] = [
    { label: "Event ID", value: event.id },
    { label: "Type", value: displayAuditEventType(event.type) },
    { label: "At", value: displayTimestamp(event.at, "Unknown") },
    {
      label: "inferenceSource",
      value: displayOptionalText(event.inferenceSource, "Unknown"),
    },
    {
      label: "Human confirmed",
      value: displayBooleanFlag(event.humanConfirmed),
    },
    {
      label: "clientSubmissionId",
      value: displayOptionalText(event.clientSubmissionId),
    },
  ];
  const extraKeys = Object.keys(event.extraFields).sort();
  for (const key of extraKeys) {
    const value = event.extraFields[key];
    const isTimeLike =
      /at|time|date/i.test(key) || /^\d{4}-\d{2}-\d{2}T/.test(value);
    fields.push({
      label: key,
      value: isTimeLike ? displayTimestamp(value) : value,
    });
  }
  return fields;
}

export function formatAuditEventLines(event: StoredAuditEvent): string[] {
  return auditEventFields(event).map((field) => {
    // Keep legacy line keys used by unit tests / text dumps.
    if (field.label === "Event ID") return `eventId: ${field.value}`;
    if (field.label === "Type") return `type: ${field.value}`;
    if (field.label === "At") return `at: ${field.value}`;
    if (field.label === "Human confirmed") return `humanConfirmed: ${field.value}`;
    return `${field.label}: ${field.value}`;
  });
}
