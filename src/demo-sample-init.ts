/**
 * GATE 5.2 — idempotent synthetic demo sample initialization.
 *
 * Emulator-only. Creates the three approved competition scenarios as real
 * persisted issue documents via the existing persistence adapter + lifecycle
 * protocol. Never fabricates on_device / in_cloud inferenceSource.
 * Never runs against production Firestore.
 */

import type { IssueLifecycleStatus } from "./domain/board";
import { buildConfirmedOpenIssue, type FixtureId } from "./domain/issue";
import type { PersistLifecycleRequest } from "./domain/lifecycle-persist";
import type { PersistMetadataRequest } from "./domain/issue-metadata-persist";
import {
  SCENARIO_DEFINITIONS,
  type ScenarioId,
} from "./domain/scenarios";
import {
  getPersistenceStatus,
  listIssueAuditEvents,
  listStoredIssues,
  loadStoredIssueById,
  persistIssueMetadataUpdate,
  persistLifecycleTransition,
  saveConfirmedOpenIssue,
} from "./issue-persistence";

const ISSUES_CHANGED_EVENT = "fieldproof:issues-changed";

/** Truthful marker — must never look like Hybrid SDK on_device / in_cloud. */
export const DEMO_SAMPLE_INFERENCE_SOURCE =
  "SYNTHETIC DEMO SAMPLE — NOT AI INFERENCE";

export const DEMO_SAMPLE_IDS = {
  missingPipe: "demo-sample-missing-pipe-coupling",
  areaInaccessible: "demo-sample-area-inaccessible",
  damagedFitting: "demo-sample-damaged-fitting",
} as const;

export type DemoSampleId =
  (typeof DEMO_SAMPLE_IDS)[keyof typeof DEMO_SAMPLE_IDS];

const DEMO_ACTOR = {
  label: "Demo Sample Init",
  role: "Foreman" as const,
};

const WORKER_ACTOR = {
  label: "Demo Sample Worker",
  role: "Worker" as const,
};

export interface DemoSampleSpec {
  id: DemoSampleId;
  scenarioId: ScenarioId;
  fixtureId: FixtureId;
  title: string;
  description: string;
  workerNote: string;
  locationLabel: string;
  suggestedNextAction: string;
  /** Blocker flag on the initial OPEN create. */
  createBlocker: boolean;
  /** Legal human transitions applied after create (idempotent request ids). */
  transitions: ReadonlyArray<{
    clientRequestId: string;
    expectedStatus: IssueLifecycleStatus;
    toStatus: IssueLifecycleStatus;
    actor: typeof DEMO_ACTOR | typeof WORKER_ACTOR;
    notes?: string;
    reason?: string;
    explicitConfirmation?: boolean;
  }>;
  metadata?: {
    clientRequestId: string;
    responsiblePerson: string;
    readinessCondition: string;
  };
}

function scenario(id: ScenarioId) {
  const def = SCENARIO_DEFINITIONS.find((s) => s.id === id);
  if (!def) {
    throw new Error(`Missing scenario definition: ${id}`);
  }
  return def;
}

/** Deterministic sample payloads for the three locked competition scenarios. */
export const DEMO_SAMPLE_SPECS: readonly DemoSampleSpec[] = [
  (() => {
    const def = scenario("missing-pipe-coupling");
    return {
      id: DEMO_SAMPLE_IDS.missingPipe,
      scenarioId: def.id,
      fixtureId: def.jpegFixtureId,
      title: def.name,
      description:
        "Synthetic sample: two pipe ends lack a coupling (demo illustration only). Not a real field report.",
      workerNote: def.sampleWorkerNote,
      locationLabel: def.sampleLocation,
      suggestedNextAction: "Install correct coupling and re-check fit",
      createBlocker: true,
      transitions: [
        {
          clientRequestId: `${DEMO_SAMPLE_IDS.missingPipe}__open-to-blocked`,
          expectedStatus: "OPEN",
          toStatus: "BLOCKED",
          actor: DEMO_ACTOR,
          notes: "Coupling unavailable on site — marked blocked for demo.",
        },
      ],
      metadata: {
        clientRequestId: `${DEMO_SAMPLE_IDS.missingPipe}__meta-owner`,
        responsiblePerson: "Demo Foreman A",
        readinessCondition: "Awaiting coupling delivery",
      },
    } satisfies DemoSampleSpec;
  })(),
  (() => {
    const def = scenario("area-inaccessible");
    return {
      id: DEMO_SAMPLE_IDS.areaInaccessible,
      scenarioId: def.id,
      fixtureId: def.jpegFixtureId,
      title: def.name,
      description:
        "Synthetic sample: scaffold/barrier blocks access (demo illustration only). Not a real field report.",
      workerNote: def.sampleWorkerNote,
      locationLabel: def.sampleLocation,
      suggestedNextAction: "Clear access path and reassess",
      createBlocker: true,
      transitions: [],
      metadata: undefined,
    } satisfies DemoSampleSpec;
  })(),
  (() => {
    const def = scenario("damaged-fitting");
    return {
      id: DEMO_SAMPLE_IDS.damagedFitting,
      scenarioId: def.id,
      fixtureId: def.jpegFixtureId,
      title: def.name,
      description:
        "Synthetic sample: cracked fitting on a pipe run (demo illustration only). Not a real field report.",
      workerNote: def.sampleWorkerNote,
      locationLabel: def.sampleLocation,
      suggestedNextAction: "Verifier inspect and close or reopen",
      createBlocker: false,
      transitions: [
        {
          clientRequestId: `${DEMO_SAMPLE_IDS.damagedFitting}__open-to-blocked`,
          expectedStatus: "OPEN",
          toStatus: "BLOCKED",
          actor: WORKER_ACTOR,
          notes: "Fitting unsafe until repair path confirmed.",
        },
        {
          clientRequestId: `${DEMO_SAMPLE_IDS.damagedFitting}__blocked-to-ready`,
          expectedStatus: "BLOCKED",
          toStatus: "READY_TO_RESUME",
          actor: DEMO_ACTOR,
          notes: "Replacement fitting staged; path cleared for resume.",
          explicitConfirmation: true,
        },
        {
          clientRequestId: `${DEMO_SAMPLE_IDS.damagedFitting}__ready-to-done`,
          expectedStatus: "READY_TO_RESUME",
          toStatus: "WORK_REPORTED_DONE",
          actor: WORKER_ACTOR,
          notes: "Worker reported fitting replacement complete.",
        },
        {
          clientRequestId: `${DEMO_SAMPLE_IDS.damagedFitting}__done-to-pending`,
          expectedStatus: "WORK_REPORTED_DONE",
          toStatus: "PENDING_VERIFICATION",
          actor: DEMO_ACTOR,
          notes: "Submitted for verifier inspection.",
        },
      ],
      metadata: {
        clientRequestId: `${DEMO_SAMPLE_IDS.damagedFitting}__meta-owner`,
        responsiblePerson: "Demo Verifier B",
        readinessCondition: "Repair reported complete — pending verification",
      },
    } satisfies DemoSampleSpec;
  })(),
];

export type DemoSampleInitResult =
  | {
      ok: true;
      skipped: false;
      createdOrEnsured: DemoSampleId[];
      statuses: Record<DemoSampleId, IssueLifecycleStatus>;
      auditCounts: Record<DemoSampleId, number>;
    }
  | {
      ok: true;
      skipped: true;
      reason: string;
    }
  | {
      ok: false;
      error: string;
    };

function isEmulatorDemoContext(): { ok: true } | { ok: false; reason: string } {
  if (!import.meta.env.DEV) {
    return { ok: false, reason: "Demo sample init is DEV-only." };
  }
  // Visitor browser E2E manages its own fixtures; do not pre-seed samples there.
  const e2eHarness =
    typeof import.meta.env.VITE_E2E_TEST_PROPOSAL === "string" &&
    import.meta.env.VITE_E2E_TEST_PROPOSAL.trim() === "true";
  if (e2eHarness) {
    return {
      ok: false,
      reason: "Skipped while VITE_E2E_TEST_PROPOSAL harness is active.",
    };
  }
  const status = getPersistenceStatus();
  if (!status.ready) {
    return { ok: false, reason: `Persistence not ready: ${status.message}` };
  }
  if (!status.usingEmulator) {
    return {
      ok: false,
      reason: "Demo sample init requires Firestore emulator (refused production).",
    };
  }
  return { ok: true };
}

async function ensureOneSample(spec: DemoSampleSpec): Promise<void> {
  const nowIso = "2026-11-22T18:00:00.000Z";
  const built = buildConfirmedOpenIssue({
    proposalSessionId: spec.id,
    worker: {
      workerNote: spec.workerNote,
      locationLabel: spec.locationLabel,
      image: { kind: "synthetic_fixture", fixtureId: spec.fixtureId },
    },
    inferenceSource: DEMO_SAMPLE_INFERENCE_SOURCE,
    edited: {
      title: spec.title,
      description: spec.description,
      category: "general",
      blocker: spec.createBlocker,
      suggestedNextAction: spec.suggestedNextAction,
    },
    aiSuggestedLocation: "AI suggestion unused — synthetic demo sample",
    nowIso,
    persistenceMode: "legacy",
  });
  if (!built.ok) {
    throw new Error(`buildConfirmedOpenIssue failed for ${spec.id}: ${built.error}`);
  }

  await saveConfirmedOpenIssue(built.issue, built.audit);

  for (const step of spec.transitions) {
    const request: PersistLifecycleRequest = {
      issueId: spec.id,
      expectedStatus: step.expectedStatus,
      toStatus: step.toStatus,
      actor: step.actor,
      notes: step.notes,
      reason: step.reason,
      explicitConfirmation: step.explicitConfirmation,
      nowIso,
      clientRequestId: step.clientRequestId,
    };
    const result = await persistLifecycleTransition(request);
    if (!result.ok) {
      // Idempotent re-entry: if status already advanced past this step, continue.
      const current = await loadStoredIssueById(spec.id);
      if (current && current.status !== step.expectedStatus) {
        continue;
      }
      throw new Error(
        `Lifecycle ${step.expectedStatus}->${step.toStatus} failed for ${spec.id}: ${result.error}`,
      );
    }
  }

  if (spec.metadata) {
    const current = await loadStoredIssueById(spec.id);
    if (!current) {
      throw new Error(`Missing issue after create: ${spec.id}`);
    }
    const metaRequest: PersistMetadataRequest = {
      issueId: spec.id,
      expectedResponsiblePerson: current.responsiblePerson,
      expectedReadinessCondition: current.readinessCondition,
      responsiblePersonInput: spec.metadata.responsiblePerson,
      readinessConditionInput: spec.metadata.readinessCondition,
      actor: DEMO_ACTOR,
      nowIso,
      clientRequestId: spec.metadata.clientRequestId,
    };
    const metaResult = await persistIssueMetadataUpdate(metaRequest);
    if (!metaResult.ok) {
      // Already applied or already matching — treat as success when values match.
      const again = await loadStoredIssueById(spec.id);
      const matches =
        again?.responsiblePerson === spec.metadata.responsiblePerson &&
        again?.readinessCondition === spec.metadata.readinessCondition;
      if (!matches) {
        throw new Error(
          `Metadata update failed for ${spec.id}: ${metaResult.error}`,
        );
      }
    }
  }
}

/**
 * Ensure the three synthetic demo samples exist for the current emulator visitor
 * (or legacy flat issues/). Safe to call repeatedly — no duplicates.
 */
export async function ensureDemoSampleIssues(): Promise<DemoSampleInitResult> {
  const gate = isEmulatorDemoContext();
  if (!gate.ok) {
    return { ok: true, skipped: true, reason: gate.reason };
  }

  try {
    for (const spec of DEMO_SAMPLE_SPECS) {
      await ensureOneSample(spec);
    }

    const statuses = {} as Record<DemoSampleId, IssueLifecycleStatus>;
    const auditCounts = {} as Record<DemoSampleId, number>;
    for (const spec of DEMO_SAMPLE_SPECS) {
      const issue = await loadStoredIssueById(spec.id);
      if (!issue) {
        throw new Error(`Demo sample missing after ensure: ${spec.id}`);
      }
      statuses[spec.id] = issue.status;
      const audit = await listIssueAuditEvents(spec.id);
      auditCounts[spec.id] = audit.events.length;
    }

    // Confirm list path sees them (same source Home/Board use).
    const { issues } = await listStoredIssues();
    for (const spec of DEMO_SAMPLE_SPECS) {
      if (!issues.some((i) => i.id === spec.id)) {
        throw new Error(`listStoredIssues missing demo sample ${spec.id}`);
      }
    }

    window.dispatchEvent(new CustomEvent(ISSUES_CHANGED_EVENT));

    return {
      ok: true,
      skipped: false,
      createdOrEnsured: DEMO_SAMPLE_SPECS.map((s) => s.id),
      statuses,
      auditCounts,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function isDemoSampleIssueId(id: string): boolean {
  return (Object.values(DEMO_SAMPLE_IDS) as string[]).includes(id);
}
