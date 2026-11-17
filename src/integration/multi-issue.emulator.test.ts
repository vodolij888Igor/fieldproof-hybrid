/**
 * GATE 4.7b — live Firestore Emulator multi-issue reliability tests.
 * Requires the isolated test emulator on 127.0.0.1:8081 (never :8080).
 */

import { describe, expect, it, beforeAll, afterAll, beforeEach } from "vitest";
import {
  DEFAULT_BOARD_FILTERS,
  filterStoredIssues,
  normalizeStoredIssue,
} from "../domain/board";
import {
  connectIsolatedTestFirestore,
  countAuditDocs,
  disposeIsolatedTestFirestore,
  listAuditsFromEmulator,
  listIssuesFromEmulator,
  loadIssueFromEmulator,
  persistLifecycleOn,
  persistMetadataOn,
  seedThreeIssueFixtures,
  wipeIsolatedIssuesCollection,
  type IsolatedEmulatorHandle,
} from "../test-support/isolated-firestore";
import {
  FIXTURE_IDS,
  FOUNDER_EMULATOR_PORT,
  THREE_ISSUE_FIXTURES,
} from "../test-support/three-issue-fixtures";

describe("GATE 4.7b isolated Firestore multi-issue suite", () => {
  let handle: IsolatedEmulatorHandle;

  beforeAll(async () => {
    handle = await connectIsolatedTestFirestore("gate47b-multi-issue");
    expect(handle.port).not.toBe(FOUNDER_EMULATOR_PORT);
    expect(handle.port).toBe(8081);
  });

  afterAll(async () => {
    if (handle) {
      await wipeIsolatedIssuesCollection(handle.db);
      await disposeIsolatedTestFirestore(handle);
    }
  });

  beforeEach(async () => {
    await wipeIsolatedIssuesCollection(handle.db);
    await seedThreeIssueFixtures(handle.db);
  });

  it("reads all three seeded issues independently with unique IDs and fields", async () => {
    const issues = await listIssuesFromEmulator(handle.db);
    expect(issues).toHaveLength(3);
    const byId = new Map(issues.map((i) => [i.id, i]));
    expect(byId.size).toBe(3);

    const missing = byId.get(FIXTURE_IDS.missingPipe)!;
    expect(missing.title).toBe("Missing Pipe Coupling");
    expect(missing.status).toBe("BLOCKED");
    expect(missing.responsiblePerson).toBe("Demo Foreman A");
    expect(missing.blocker).toBe(true);

    const area = byId.get(FIXTURE_IDS.areaInaccessible)!;
    expect(area.title).toBe("Area Inaccessible");
    expect(area.status).toBe("OPEN");
    expect(area.responsiblePerson).toBeNull();

    const damaged = byId.get(FIXTURE_IDS.damagedFitting)!;
    expect(damaged.title).toBe("Damaged Fitting");
    expect(damaged.status).toBe("PENDING_VERIFICATION");
    expect(damaged.responsiblePerson).toBe("Demo Verifier B");

    // Seeded inferenceSource is synthetic — never claimed as live Hybrid AI.
    for (const issue of issues) {
      expect(issue.inferenceSource).toBe("synthetic_test_seed");
    }
  });

  it("board lists each issue exactly once and filters by status/blocker/owner", async () => {
    const issues = await listIssuesFromEmulator(handle.db);
    const unresolved = filterStoredIssues(issues, DEFAULT_BOARD_FILTERS);
    expect(unresolved).toHaveLength(3);
    expect(new Set(unresolved.map((i) => i.id)).size).toBe(3);

    expect(
      filterStoredIssues(issues, {
        ...DEFAULT_BOARD_FILTERS,
        status: "BLOCKED",
      }).map((i) => i.id),
    ).toEqual([FIXTURE_IDS.missingPipe]);

    expect(
      filterStoredIssues(issues, {
        ...DEFAULT_BOARD_FILTERS,
        status: "OPEN",
      }).map((i) => i.id),
    ).toEqual([FIXTURE_IDS.areaInaccessible]);

    expect(
      filterStoredIssues(issues, {
        ...DEFAULT_BOARD_FILTERS,
        status: "PENDING_VERIFICATION",
      }).map((i) => i.id),
    ).toEqual([FIXTURE_IDS.damagedFitting]);

    expect(
      filterStoredIssues(issues, {
        ...DEFAULT_BOARD_FILTERS,
        blocker: "YES",
      }).map((i) => i.id).sort(),
    ).toEqual(
      [FIXTURE_IDS.missingPipe, FIXTURE_IDS.areaInaccessible].sort(),
    );

    expect(
      filterStoredIssues(issues, {
        ...DEFAULT_BOARD_FILTERS,
        blocker: "NO",
      }).map((i) => i.id),
    ).toEqual([FIXTURE_IDS.damagedFitting]);

    expect(
      filterStoredIssues(issues, {
        ...DEFAULT_BOARD_FILTERS,
        responsible: "UNASSIGNED",
      }).map((i) => i.id),
    ).toEqual([FIXTURE_IDS.areaInaccessible]);

    expect(
      filterStoredIssues(issues, {
        ...DEFAULT_BOARD_FILTERS,
        responsible: "Demo Foreman A",
      }).map((i) => i.id),
    ).toEqual([FIXTURE_IDS.missingPipe]);

    expect(
      filterStoredIssues(issues, {
        ...DEFAULT_BOARD_FILTERS,
        responsible: "Demo Verifier B",
      }).map((i) => i.id),
    ).toEqual([FIXTURE_IDS.damagedFitting]);
  });

  it("loads detail and keeps audit histories isolated per issue", async () => {
    for (const fixture of THREE_ISSUE_FIXTURES) {
      const issue = await loadIssueFromEmulator(handle.db, fixture.id);
      expect(issue?.id).toBe(fixture.id);
      expect(issue?.title).toBe(fixture.title);
      const audits = await listAuditsFromEmulator(handle.db, fixture.id);
      expect(audits.length).toBeGreaterThanOrEqual(1);
      for (const event of audits) {
        // Seed audit has no issueId field; transition audits do — never cross-link.
        if (event.extraFields.issueId) {
          expect(event.extraFields.issueId).toBe(fixture.id);
        }
      }
      // Foreign fixture id must not appear in this issue's audit payload.
      const foreign = THREE_ISSUE_FIXTURES.find((f) => f.id !== fixture.id)!;
      const blob = JSON.stringify(audits);
      expect(blob).not.toContain(foreign.id);
    }
  });

  it("ownership and readiness updates affect only the intended issue", async () => {
    const beforeOthers = await Promise.all(
      [FIXTURE_IDS.missingPipe, FIXTURE_IDS.damagedFitting].map((id) =>
        loadIssueFromEmulator(handle.db, id),
      ),
    );

    const target = await loadIssueFromEmulator(
      handle.db,
      FIXTURE_IDS.areaInaccessible,
    );
    expect(target).not.toBeNull();

    const result = await persistMetadataOn(handle.db, {
      issueId: FIXTURE_IDS.areaInaccessible,
      expectedResponsiblePerson: null,
      expectedReadinessCondition: null,
      responsiblePersonInput: "Demo Worker C",
      readinessConditionInput: "Barrier removed; walkdown pending",
      actor: { label: "Demo Foreman A", role: "Foreman" },
      nowIso: "2026-11-16T19:00:00.000Z",
      clientRequestId: "meta-area-1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.issue.responsiblePerson).toBe("Demo Worker C");
    expect(result.issue.readinessCondition).toBe(
      "Barrier removed; walkdown pending",
    );
    expect(result.issue.status).toBe("OPEN");

    const afterTarget = await loadIssueFromEmulator(
      handle.db,
      FIXTURE_IDS.areaInaccessible,
    );
    expect(afterTarget?.responsiblePerson).toBe("Demo Worker C");

    const afterOthers = await Promise.all(
      [FIXTURE_IDS.missingPipe, FIXTURE_IDS.damagedFitting].map((id) =>
        loadIssueFromEmulator(handle.db, id),
      ),
    );
    expect(afterOthers[0]).toEqual(beforeOthers[0]);
    expect(afterOthers[1]).toEqual(beforeOthers[1]);

    const areaAudits = await listAuditsFromEmulator(
      handle.db,
      FIXTURE_IDS.areaInaccessible,
    );
    expect(
      areaAudits.some((e) => e.type === "issue_metadata_updated"),
    ).toBe(true);
    const foreignAudits = await listAuditsFromEmulator(
      handle.db,
      FIXTURE_IDS.missingPipe,
    );
    expect(
      foreignAudits.some((e) => e.type === "issue_metadata_updated"),
    ).toBe(false);
  });

  it("lifecycle transition updates only the target issue and its audit", async () => {
    const beforeCounts = {
      missing: await countAuditDocs(handle.db, FIXTURE_IDS.missingPipe),
      area: await countAuditDocs(handle.db, FIXTURE_IDS.areaInaccessible),
      damaged: await countAuditDocs(handle.db, FIXTURE_IDS.damagedFitting),
    };

    const result = await persistLifecycleOn(handle.db, {
      issueId: FIXTURE_IDS.missingPipe,
      expectedStatus: "BLOCKED",
      toStatus: "READY_TO_RESUME",
      actor: { label: "Demo Foreman A", role: "Foreman" },
      notes: "Coupling installed; path clear",
      explicitConfirmation: true,
      nowIso: "2026-11-16T19:10:00.000Z",
      clientRequestId: "status-missing-clear-1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.issue.status).toBe("READY_TO_RESUME");
    expect(result.issue.blocker).toBe(false);

    const missing = await loadIssueFromEmulator(
      handle.db,
      FIXTURE_IDS.missingPipe,
    );
    expect(missing?.status).toBe("READY_TO_RESUME");

    const area = await loadIssueFromEmulator(
      handle.db,
      FIXTURE_IDS.areaInaccessible,
    );
    const damaged = await loadIssueFromEmulator(
      handle.db,
      FIXTURE_IDS.damagedFitting,
    );
    expect(area?.status).toBe("OPEN");
    expect(damaged?.status).toBe("PENDING_VERIFICATION");

    expect(await countAuditDocs(handle.db, FIXTURE_IDS.missingPipe)).toBe(
      beforeCounts.missing + 1,
    );
    expect(await countAuditDocs(handle.db, FIXTURE_IDS.areaInaccessible)).toBe(
      beforeCounts.area,
    );
    expect(await countAuditDocs(handle.db, FIXTURE_IDS.damagedFitting)).toBe(
      beforeCounts.damaged,
    );
  });

  it("handles repeated clientRequestId idempotently", async () => {
    const first = await persistLifecycleOn(handle.db, {
      issueId: FIXTURE_IDS.areaInaccessible,
      expectedStatus: "OPEN",
      toStatus: "BLOCKED",
      actor: { label: "Demo Worker", role: "Worker" },
      nowIso: "2026-11-16T19:20:00.000Z",
      clientRequestId: "status-area-dup-1",
    });
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    expect(first.alreadyApplied).toBe(false);

    const second = await persistLifecycleOn(handle.db, {
      issueId: FIXTURE_IDS.areaInaccessible,
      expectedStatus: "OPEN",
      toStatus: "BLOCKED",
      actor: { label: "Demo Worker", role: "Worker" },
      nowIso: "2026-11-16T19:20:00.000Z",
      clientRequestId: "status-area-dup-1",
    });
    expect(second.ok).toBe(true);
    if (!second.ok) {
      return;
    }
    expect(second.alreadyApplied).toBe(true);

    const audits = await listAuditsFromEmulator(
      handle.db,
      FIXTURE_IDS.areaInaccessible,
    );
    const transitions = audits.filter((e) => e.type === "status_transition");
    expect(transitions).toHaveLength(1);
  });

  it("rejects invalid transitions without mutating siblings", async () => {
    const before = await loadIssueFromEmulator(
      handle.db,
      FIXTURE_IDS.damagedFitting,
    );
    const rejected = await persistLifecycleOn(handle.db, {
      issueId: FIXTURE_IDS.damagedFitting,
      expectedStatus: "PENDING_VERIFICATION",
      toStatus: "OPEN",
      actor: { label: "Demo Verifier B", role: "Verifier" },
      nowIso: "2026-11-16T19:30:00.000Z",
      clientRequestId: "status-invalid-1",
    });
    expect(rejected.ok).toBe(false);
    const after = await loadIssueFromEmulator(
      handle.db,
      FIXTURE_IDS.damagedFitting,
    );
    expect(after).toEqual(before);
    expect(await countAuditDocs(handle.db, FIXTURE_IDS.damagedFitting)).toBe(1);
  });

  it("preserves prior audit events across close and reopen", async () => {
    const close = await persistLifecycleOn(handle.db, {
      issueId: FIXTURE_IDS.damagedFitting,
      expectedStatus: "PENDING_VERIFICATION",
      toStatus: "VERIFIED_CLOSED",
      actor: { label: "Demo Verifier B", role: "Verifier" },
      notes: "Verified closed for synthetic test",
      explicitConfirmation: true,
      nowIso: "2026-11-16T19:40:00.000Z",
      clientRequestId: "status-damaged-close-1",
    });
    expect(close.ok).toBe(true);

    const reopen = await persistLifecycleOn(handle.db, {
      issueId: FIXTURE_IDS.damagedFitting,
      expectedStatus: "VERIFIED_CLOSED",
      toStatus: "REOPENED",
      actor: { label: "Demo Foreman A", role: "Foreman" },
      reason: "Synthetic reopen after close",
      nowIso: "2026-11-16T19:41:00.000Z",
      clientRequestId: "status-damaged-reopen-1",
    });
    expect(reopen.ok).toBe(true);
    if (!reopen.ok) {
      return;
    }
    expect(reopen.issue.status).toBe("REOPENED");

    const audits = await listAuditsFromEmulator(
      handle.db,
      FIXTURE_IDS.damagedFitting,
    );
    const types = audits.map((e) => e.type);
    expect(types).toContain("issue_created");
    expect(types).toContain("status_transition");
    expect(audits.length).toBeGreaterThanOrEqual(3);
    const reopenEvent = audits.find(
      (e) =>
        e.type === "status_transition" &&
        e.extraFields.nextStatus === "REOPENED",
    );
    expect(reopenEvent?.extraFields.priorClosureStatus).toBe("VERIFIED_CLOSED");
  });

  it("read-only list/detail/audit operations do not create new audit records", async () => {
    const before = {
      a: await countAuditDocs(handle.db, FIXTURE_IDS.missingPipe),
      b: await countAuditDocs(handle.db, FIXTURE_IDS.areaInaccessible),
      c: await countAuditDocs(handle.db, FIXTURE_IDS.damagedFitting),
    };
    await listIssuesFromEmulator(handle.db);
    await loadIssueFromEmulator(handle.db, FIXTURE_IDS.missingPipe);
    await listAuditsFromEmulator(handle.db, FIXTURE_IDS.missingPipe);
    expect(await countAuditDocs(handle.db, FIXTURE_IDS.missingPipe)).toBe(
      before.a,
    );
    expect(await countAuditDocs(handle.db, FIXTURE_IDS.areaInaccessible)).toBe(
      before.b,
    );
    expect(await countAuditDocs(handle.db, FIXTURE_IDS.damagedFitting)).toBe(
      before.c,
    );
  });

  it("refresh preserves all three records without duplicates", async () => {
    const first = await listIssuesFromEmulator(handle.db);
    const second = await listIssuesFromEmulator(handle.db);
    expect(first.map((i) => i.id).sort()).toEqual(
      second.map((i) => i.id).sort(),
    );
    expect(second).toHaveLength(3);
    expect(new Set(second.map((i) => i.id)).size).toBe(3);
  });

  it("handles missing legacy optional fields safely", async () => {
    const { doc, setDoc } = await import("firebase/firestore");
    const legacyId = "gate47b-legacy-optional-fields";
    await setDoc(doc(handle.db, "issues", legacyId), {
      originalNote: "legacy note",
      locationLabel: "Bay Legacy",
      title: "Legacy optional fields",
      description: "Missing optional owner/readiness/image keys",
      category: "general",
      blocker: false,
      suggestedNextAction: "Inspect",
      status: "OPEN",
      createdAt: "2026-11-16T12:00:00.000Z",
      updatedAt: "2026-11-16T12:00:00.000Z",
      inferenceSource: "synthetic_test_seed",
      humanConfirmed: true,
    });
    const loaded = await loadIssueFromEmulator(handle.db, legacyId);
    expect(loaded?.responsiblePerson).toBeNull();
    expect(loaded?.readinessCondition).toBeNull();
    expect(loaded?.imageProvenance).toBeNull();
    // Direct normalize path also safe
    expect(
      normalizeStoredIssue(
        {
          originalNote: "x",
          locationLabel: "y",
          title: "t",
          description: "d",
          category: "c",
          blocker: false,
          suggestedNextAction: "a",
          status: "OPEN",
          createdAt: "2026-11-16T12:00:00.000Z",
          updatedAt: "2026-11-16T12:00:00.000Z",
          inferenceSource: "synthetic_test_seed",
          humanConfirmed: true,
        },
        "normalize-only",
      )?.responsiblePerson,
    ).toBeNull();
  });

  it("never performs AI-driven state transitions in this suite", async () => {
    // Guard: only human-initiated persist helpers are used; AI initiation rejected by domain.
    const { applyLifecycleTransition } = await import("../domain/lifecycle");
    const issue = await loadIssueFromEmulator(
      handle.db,
      FIXTURE_IDS.areaInaccessible,
    );
    expect(issue).not.toBeNull();
    const aiAttempt = applyLifecycleTransition({
      issue: issue!,
      toStatus: "BLOCKED",
      actor: { label: "Bot", role: "Worker" },
      initiatedBy: "ai",
      nowIso: "2026-11-16T19:50:00.000Z",
    });
    expect(aiAttempt.ok).toBe(false);
    const still = await loadIssueFromEmulator(
      handle.db,
      FIXTURE_IDS.areaInaccessible,
    );
    expect(still?.status).toBe("OPEN");
  });
});
