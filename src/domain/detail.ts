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
    return "true";
  }
  if (value === false) {
    return "false";
  }
  return emptyLabel;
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
      label: "AI suggested location (not authoritative)",
      value: displayOptionalText(issue.aiSuggestedLocation),
    },
    {
      label: "Created at",
      value: displayOptionalText(issue.createdAt, "Unknown"),
    },
    {
      label: "Updated at",
      value: displayOptionalText(issue.updatedAt, "Unknown"),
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
    { label: "Type", value: displayOptionalText(event.type, "Unknown") },
    { label: "At", value: displayOptionalText(event.at, "Unknown") },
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
    fields.push({ label: key, value: event.extraFields[key] });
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
