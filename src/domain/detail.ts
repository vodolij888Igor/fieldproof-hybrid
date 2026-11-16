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

/** Format issue fields for the read-only detail panel. */
export function formatIssueDetailLines(issue: StoredIssue): string[] {
  return [
    `Issue ID: ${issue.id}`,
    `Title: ${issue.title}`,
    `Description: ${issue.description}`,
    `Original worker note: ${issue.originalNote}`,
    `Authoritative worker location: ${displayOptionalText(issue.locationLabel, "Unknown")}`,
    `Status: ${issue.status}`,
    `Blocker: ${displayBooleanFlag(issue.blocker)}`,
    `Responsible person: ${displayResponsiblePerson(issue)}`,
    `Suggested next action: ${issue.suggestedNextAction}`,
    `Readiness condition: ${displayOptionalText(issue.readinessCondition)}`,
    `inferenceSource (recorded): ${displayOptionalText(issue.inferenceSource, "Unknown")}`,
    `Human confirmed: ${displayBooleanFlag(issue.humanConfirmed)}`,
    `Category: ${displayOptionalText(issue.category)}`,
    `Image provenance: ${displayOptionalText(issue.imageProvenance)}`,
    `Synthetic fixture: ${displayOptionalText(issue.syntheticFixtureId)}`,
    `User image file (metadata only): ${displayOptionalText(issue.userImageFileName)}`,
    `User image MIME (metadata only): ${displayOptionalText(issue.userImageMimeType)}`,
    `AI suggested location (not authoritative): ${displayOptionalText(issue.aiSuggestedLocation)}`,
    `Created at: ${displayOptionalText(issue.createdAt, "Unknown")}`,
    `Updated at: ${displayOptionalText(issue.updatedAt, "Unknown")}`,
  ];
}

export function formatAuditEventLines(event: StoredAuditEvent): string[] {
  const lines = [
    `eventId: ${event.id}`,
    `type: ${displayOptionalText(event.type, "Unknown")}`,
    `at: ${displayOptionalText(event.at, "Unknown")}`,
    `inferenceSource: ${displayOptionalText(event.inferenceSource, "Unknown")}`,
    `humanConfirmed: ${displayBooleanFlag(event.humanConfirmed)}`,
    `clientSubmissionId: ${displayOptionalText(event.clientSubmissionId)}`,
  ];
  const extraKeys = Object.keys(event.extraFields).sort();
  for (const key of extraKeys) {
    lines.push(`${key}: ${event.extraFields[key]}`);
  }
  return lines;
}
