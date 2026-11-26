/**
 * GATE 4.7b — deterministic synthetic issue fixtures for isolated emulator tests.
 * These are seeded test documents, NOT AI inference evidence.
 */

import type { StoredIssue } from "../domain/board";

export const TEST_PROJECT_ID = "fieldproof-hybrid-test";
export const TEST_EMULATOR_HOST = "127.0.0.1";
export const TEST_EMULATOR_PORT = 8081;
/** Founder/dev emulator — integration writes must never target this port. */
export const FOUNDER_EMULATOR_PORT = 8080;

export const FIXTURE_IDS = {
  missingPipe: "gate47b-missing-pipe-coupling",
  areaInaccessible: "gate47b-area-inaccessible",
  damagedFitting: "gate47b-damaged-fitting",
} as const;

const CREATED = "2026-11-16T18:00:00.000Z";

function base(
  partial: Pick<
    StoredIssue,
    | "id"
    | "title"
    | "description"
    | "originalNote"
    | "locationLabel"
    | "status"
    | "blocker"
    | "responsiblePerson"
    | "suggestedNextAction"
    | "syntheticFixtureId"
  > &
    Partial<StoredIssue>,
): StoredIssue {
  return {
    category: "general",
    createdAt: CREATED,
    updatedAt: CREATED,
    inferenceSource: "synthetic_test_seed",
    humanConfirmed: true,
    imageProvenance: "synthetic_fixture",
    userImageFileName: null,
    userImageMimeType: null,
    photoEvidenceStatus: "absent",
    photoStoragePath: null,
    photoContentType: null,
    photoByteLength: null,
    photoUploadedAt: null,
    photoBoundIssueId: null,
    aiSuggestedLocation: null,
    clientSubmissionId: partial.id,
    readinessCondition: null,
    ...partial,
  };
}

/** Exactly three representative competition scenarios as synthetic seeds. */
export const THREE_ISSUE_FIXTURES: readonly StoredIssue[] = [
  base({
    id: FIXTURE_IDS.missingPipe,
    title: "Missing Pipe Coupling",
    description:
      "Synthetic test: two pipe ends lack a coupling (demo diagram only).",
    originalNote: "Coupling missing between segments — synthetic fixture seed.",
    locationLabel: "Mechanical room A",
    status: "BLOCKED",
    blocker: true,
    responsiblePerson: "Demo Foreman A",
    suggestedNextAction: "Install correct coupling and re-check fit",
    syntheticFixtureId: "synthetic-jpeg-missing-coupling",
    readinessCondition: "Awaiting coupling delivery",
  }),
  base({
    id: FIXTURE_IDS.areaInaccessible,
    title: "Area Inaccessible",
    description:
      "Synthetic test: scaffold/barrier blocks access (demo diagram only).",
    originalNote: "Cannot enter zone — synthetic fixture seed.",
    locationLabel: "Corridor B",
    status: "OPEN",
    blocker: true,
    responsiblePerson: null,
    suggestedNextAction: "Clear access path and reassess",
    syntheticFixtureId: "synthetic-jpeg-area-inaccessible",
  }),
  base({
    id: FIXTURE_IDS.damagedFitting,
    title: "Damaged Fitting",
    description:
      "Synthetic test: cracked fitting on a pipe run (demo diagram only).",
    originalNote: "Fitting appears damaged — synthetic fixture seed.",
    locationLabel: "Pipe run Level 2",
    status: "PENDING_VERIFICATION",
    blocker: false,
    responsiblePerson: "Demo Verifier B",
    suggestedNextAction: "Verifier inspect and close or reopen",
    syntheticFixtureId: "synthetic-jpeg-damaged-fitting",
    readinessCondition: "Repair reported complete — pending verification",
  }),
];

export function seedAuditForIssue(issue: StoredIssue): Record<string, unknown> {
  return {
    type: "issue_created",
    at: issue.createdAt,
    inferenceSource: issue.inferenceSource,
    humanConfirmed: true,
    clientSubmissionId: issue.clientSubmissionId,
    note: "Synthetic GATE 4.7b seed — not an AI inference result.",
  };
}
