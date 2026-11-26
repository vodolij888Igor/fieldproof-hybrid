/**
 * GATE 5.4C-R2 — honest Firestore list-load / connection labeling helpers.
 * Pure functions only (unit-testable). No SDK calls.
 */

import type { StoredIssue } from "./board";

/** Nontechnical user-facing copy when a Firestore read fails. */
export const FIRESTORE_UNAVAILABLE_USER_MESSAGE =
  "Local database unavailable. Check the Firestore emulator connection.";

export type FirestoreListLoadOutcome =
  | { kind: "ok_with_records"; issues: StoredIssue[] }
  | { kind: "ok_empty"; issues: [] }
  | { kind: "unavailable"; message: string };

/**
 * Classify a list attempt. Callers pass the resolved issues array on success,
 * or signal failure without inventing an empty collection.
 */
export function classifyFirestoreListLoad(
  result:
    | { ok: true; issues: readonly StoredIssue[] }
    | { ok: false; error?: unknown },
): FirestoreListLoadOutcome {
  if (!result.ok) {
    return {
      kind: "unavailable",
      message: FIRESTORE_UNAVAILABLE_USER_MESSAGE,
    };
  }
  if (result.issues.length === 0) {
    return { kind: "ok_empty", issues: [] };
  }
  return {
    kind: "ok_with_records",
    issues: [...result.issues],
  };
}

/**
 * Topbar/config label: configured project identity only — not a live connection claim.
 */
export function formatConfiguredProjectLabel(projectId: string): string {
  const id = projectId.trim() || "unknown-project";
  return `Configured · ${id}`;
}

/**
 * Sidebar copy when persistence init targeted the legacy emulator.
 * Does not assert a live health check succeeded after init.
 */
export function formatLegacyEmulatorSidebarCopy(): {
  title: string;
  meta: string;
  titleAttribute: string;
} {
  return {
    title: "Emulator configured",
    meta: "Legacy target :8080 · not a live health check",
    titleAttribute:
      "Firestore emulator was selected for this session (flat issues/ on :8080). This label does not prove the emulator process is reachable right now.",
  };
}

/** Reject false connection-success wording in UI strings. */
export function assertsNoFalseConnectionSuccess(label: string): boolean {
  return !/^connected\b/i.test(label.trim());
}
