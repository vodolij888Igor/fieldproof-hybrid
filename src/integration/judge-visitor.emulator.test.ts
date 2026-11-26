/**
 * GATE 4.8c — real Firebase Auth + Firestore Client SDK against isolated
 * judge emulators (Auth :9098, Firestore :8083, demo-fieldproof-judge-integration).
 * Loads firestore.judge.rules. Never founder :8080 / production.
 */

import { initializeApp, deleteApp, type FirebaseApp } from "firebase/app";
import {
  connectAuthEmulator,
  getAuth,
  signInAnonymously,
  type Auth,
} from "firebase/auth";
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  setDoc,
  updateDoc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ensurePersistenceReady,
  initializeIssuePersistence,
  listIssueAuditEvents,
  listStoredIssues,
  loadStoredIssueById,
  persistIssueMetadataUpdate,
  persistLifecycleTransition,
  resetIssuePersistenceForTests,
  saveConfirmedOpenIssue,
} from "../issue-persistence";
import {
  demoJudgeFirebaseConfig,
  FOUNDER_FIRESTORE_PORT,
  JUDGE_AUTH_PORT_DEFAULT,
  JUDGE_DEMO_PROJECT_ID,
  JUDGE_FIRESTORE_PORT_DEFAULT,
} from "../persistence-mode";
import { resetVisitorAuthForTests } from "../visitor-auth";
import type { ConfirmedOpenIssue, IssueCreatedAuditEvent } from "../domain/issue";

const HOST = "127.0.0.1";
const FS_PORT = JUDGE_FIRESTORE_PORT_DEFAULT;
const AUTH_PORT = JUDGE_AUTH_PORT_DEFAULT;
const PROJECT = JUDGE_DEMO_PROJECT_ID;

interface VisitorClient {
  name: string;
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  uid: string;
}

function baseIssue(issueId: string, overrides: Partial<ConfirmedOpenIssue> = {}): ConfirmedOpenIssue {
  return {
    id: issueId,
    originalNote: "Judge integration synthetic note",
    locationLabel: "Bay Judge-1",
    title: "Visitor-scoped confirmed issue",
    description: "GATE 4.8c Client SDK fixture",
    category: "general",
    blocker: false,
    suggestedNextAction: "Assign owner",
    status: "OPEN",
    createdAt: "2026-11-16T22:00:00.000Z",
    updatedAt: "2026-11-16T22:00:00.000Z",
    inferenceSource: "on_device",
    humanConfirmed: true,
    imageProvenance: "synthetic_fixture",
    syntheticFixtureId: "synthetic-jpeg-missing-coupling",
    userImageFileName: null,
    userImageMimeType: null,
    photoEvidenceStatus: "absent",
    photoStoragePath: null,
    photoContentType: null,
    photoByteLength: null,
    photoUploadedAt: null,
    photoBoundIssueId: null,
    aiSuggestedLocation: "AI suggestion only",
    clientSubmissionId: issueId,
    ...overrides,
  };
}

function createdAudit(issueId: string): IssueCreatedAuditEvent {
  return {
    type: "issue_created",
    at: "2026-11-16T22:00:00.000Z",
    inferenceSource: "on_device",
    humanConfirmed: true,
    clientSubmissionId: issueId,
  };
}

async function clearEmulators(): Promise<void> {
  await fetch(
    `http://${HOST}:${FS_PORT}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`,
    { method: "DELETE" },
  );
  await fetch(`http://${HOST}:${AUTH_PORT}/emulator/v1/projects/${PROJECT}/accounts`, {
    method: "DELETE",
  });
}

async function createVisitor(name: string): Promise<VisitorClient> {
  const app = initializeApp(demoJudgeFirebaseConfig(PROJECT), name);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${HOST}:${AUTH_PORT}`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, FS_PORT);
  const cred = await signInAnonymously(auth);
  return { name, app, auth, db, uid: cred.user.uid };
}

describe("GATE 4.8c judge visitor Client SDK integration", () => {
  let visitorA: VisitorClient;
  let visitorB: VisitorClient;
  const appsToDelete: FirebaseApp[] = [];

  beforeAll(async () => {
    expect(FS_PORT).not.toBe(FOUNDER_FIRESTORE_PORT);
    visitorA = await createVisitor("judge-visitor-a");
    visitorB = await createVisitor("judge-visitor-b");
    appsToDelete.push(visitorA.app, visitorB.app);
    expect(visitorA.uid).not.toBe(visitorB.uid);
  });

  afterAll(async () => {
    resetIssuePersistenceForTests();
    await resetVisitorAuthForTests();
    for (const app of appsToDelete) {
      try {
        await deleteApp(app);
      } catch {
        // ignore
      }
    }
  });

  beforeEach(async () => {
    resetIssuePersistenceForTests();
    await resetVisitorAuthForTests();
    await clearEmulators();
    // Re-auth after Auth emulator wipe.
    visitorA = await createVisitor(`judge-visitor-a-${Date.now()}`);
    visitorB = await createVisitor(`judge-visitor-b-${Date.now()}`);
    appsToDelete.push(visitorA.app, visitorB.app);
  });

  async function bindProductAdapter(): Promise<string> {
    resetIssuePersistenceForTests();
    await resetVisitorAuthForTests();
    initializeIssuePersistence(visitorA.app);
    const ready = await ensurePersistenceReady();
    expect(ready.ready).toBe(true);
    expect(ready.authUid).toBeTruthy();
    return ready.authUid!;
  }

  it("signs in two anonymous visitors with distinct UIDs", () => {
    expect(visitorA.uid.length).toBeGreaterThan(0);
    expect(visitorB.uid.length).toBeGreaterThan(0);
    expect(visitorA.uid).not.toBe(visitorB.uid);
    expect(visitorA.app.options.projectId).toBe(PROJECT);
    expect(visitorB.app.options.projectId).toBe(PROJECT);
  });

  it("creates human-confirmed issues with atomic audit for A and B", async () => {
    const issueA = "issue-a-1";
    const issueB = "issue-b-1";
    const batchA = writeBatch(visitorA.db);
    batchA.set(doc(visitorA.db, "visitors", visitorA.uid, "issues", issueA), {
      ...baseIssue(issueA),
      lastAuditEventId: issueA,
    });
    batchA.set(
      doc(visitorA.db, "visitors", visitorA.uid, "issues", issueA, "audit", issueA),
      createdAudit(issueA),
    );
    await batchA.commit();

    const batchB = writeBatch(visitorB.db);
    batchB.set(doc(visitorB.db, "visitors", visitorB.uid, "issues", issueB), {
      ...baseIssue(issueB),
      lastAuditEventId: issueB,
    });
    batchB.set(
      doc(visitorB.db, "visitors", visitorB.uid, "issues", issueB, "audit", issueB),
      createdAudit(issueB),
    );
    await batchB.commit();

    const aOwn = await getDocs(collection(visitorA.db, "visitors", visitorA.uid, "issues"));
    const bOwn = await getDocs(collection(visitorB.db, "visitors", visitorB.uid, "issues"));
    expect(aOwn.size).toBe(1);
    expect(bOwn.size).toBe(1);
    expect(aOwn.docs[0].id).toBe(issueA);
    expect(bOwn.docs[0].id).toBe(issueB);
  });

  it("denies cross-visitor reads and writes", async () => {
    const issueA = "issue-a-cross";
    await writeBatch(visitorA.db)
      .set(doc(visitorA.db, "visitors", visitorA.uid, "issues", issueA), {
        ...baseIssue(issueA),
        lastAuditEventId: issueA,
      })
      .set(
        doc(visitorA.db, "visitors", visitorA.uid, "issues", issueA, "audit", issueA),
        createdAudit(issueA),
      )
      .commit();

    await expect(
      getDoc(doc(visitorB.db, "visitors", visitorA.uid, "issues", issueA)),
    ).rejects.toMatchObject({ code: "permission-denied" });

    await expect(
      getDocs(collection(visitorB.db, "visitors", visitorA.uid, "issues")),
    ).rejects.toMatchObject({ code: "permission-denied" });

    await expect(
      setDoc(doc(visitorB.db, "visitors", visitorA.uid, "issues", "hijack"), {
        ...baseIssue("hijack"),
        lastAuditEventId: "hijack",
      }),
    ).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("denies unauthenticated access", async () => {
    const app = initializeApp(demoJudgeFirebaseConfig(PROJECT), "judge-unauth");
    appsToDelete.push(app);
    const db = getFirestore(app);
    connectFirestoreEmulator(db, HOST, FS_PORT);
    await expect(getDocs(collection(db, "visitors", "anyone", "issues"))).rejects.toMatchObject({
      code: "permission-denied",
    });
    await expect(
      setDoc(doc(db, "visitors", "anyone", "issues", "x"), baseIssue("x")),
    ).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("allows metadata and legal lifecycle updates with matching audit; rejects invalid", async () => {
    const issueId = "issue-a-lifecycle";
    await writeBatch(visitorA.db)
      .set(doc(visitorA.db, "visitors", visitorA.uid, "issues", issueId), {
        ...baseIssue(issueId),
        lastAuditEventId: issueId,
      })
      .set(
        doc(visitorA.db, "visitors", visitorA.uid, "issues", issueId, "audit", issueId),
        createdAudit(issueId),
      )
      .commit();

    const metaId = "meta-1";
    await writeBatch(visitorA.db)
      .update(doc(visitorA.db, "visitors", visitorA.uid, "issues", issueId), {
        responsiblePerson: "Demo Foreman A",
        readinessCondition: "Parts staged",
        updatedAt: "2026-11-16T22:10:00.000Z",
        lastAuditEventId: metaId,
      })
      .set(doc(visitorA.db, "visitors", visitorA.uid, "issues", issueId, "audit", metaId), {
        type: "issue_metadata_updated",
        issueId,
        at: "2026-11-16T22:10:00.000Z",
        actorLabel: "Demo Foreman A",
        actorRole: "Foreman",
        humanConfirmed: true,
        initiation: "human",
        changedFields: ["responsiblePerson", "readinessCondition"],
        previousResponsiblePerson: null,
        nextResponsiblePerson: "Demo Foreman A",
        previousReadinessCondition: null,
        nextReadinessCondition: "Parts staged",
        clientRequestId: metaId,
      })
      .commit();

    const okStatus = "status-ok-1";
    await writeBatch(visitorA.db)
      .update(doc(visitorA.db, "visitors", visitorA.uid, "issues", issueId), {
        status: "BLOCKED",
        blocker: true,
        updatedAt: "2026-11-16T22:20:00.000Z",
        lastAuditEventId: okStatus,
      })
      .set(doc(visitorA.db, "visitors", visitorA.uid, "issues", issueId, "audit", okStatus), {
        type: "status_transition",
        issueId,
        previousStatus: "OPEN",
        nextStatus: "BLOCKED",
        at: "2026-11-16T22:20:00.000Z",
        actorLabel: "Demo Worker",
        actorRole: "Worker",
        reason: null,
        notes: null,
        humanConfirmed: true,
        initiation: "human",
        priorClosureStatus: null,
        clientRequestId: okStatus,
      })
      .commit();

    const bad = writeBatch(visitorA.db);
    bad.update(doc(visitorA.db, "visitors", visitorA.uid, "issues", issueId), {
      status: "VERIFIED_CLOSED",
      updatedAt: "2026-11-16T22:30:00.000Z",
      lastAuditEventId: "bad-jump",
    });
    bad.set(doc(visitorA.db, "visitors", visitorA.uid, "issues", issueId, "audit", "bad-jump"), {
      type: "status_transition",
      issueId,
      previousStatus: "BLOCKED",
      nextStatus: "VERIFIED_CLOSED",
      at: "2026-11-16T22:30:00.000Z",
      actorLabel: "Demo Verifier",
      actorRole: "Verifier",
      reason: null,
      notes: "illegal",
      humanConfirmed: true,
      initiation: "human",
      priorClosureStatus: null,
      clientRequestId: "bad-jump",
    });
    await expect(bad.commit()).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("rejects update without matching audit and forbids flat issues/ paths", async () => {
    const issueId = "issue-a-no-audit";
    await writeBatch(visitorA.db)
      .set(doc(visitorA.db, "visitors", visitorA.uid, "issues", issueId), {
        ...baseIssue(issueId),
        lastAuditEventId: issueId,
      })
      .set(
        doc(visitorA.db, "visitors", visitorA.uid, "issues", issueId, "audit", issueId),
        createdAudit(issueId),
      )
      .commit();

    await expect(
      updateDoc(doc(visitorA.db, "visitors", visitorA.uid, "issues", issueId), {
        responsiblePerson: "No Audit",
        updatedAt: "2026-11-16T22:40:00.000Z",
        lastAuditEventId: "missing-audit",
      }),
    ).rejects.toMatchObject({ code: "permission-denied" });

    await expect(
      setDoc(doc(visitorA.db, "issues", issueId), baseIssue(issueId)),
    ).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("rejects malformed field mutation and leaves no partial create", async () => {
    const issueId = "issue-partial";
    const batch = writeBatch(visitorA.db);
    batch.set(doc(visitorA.db, "visitors", visitorA.uid, "issues", issueId), {
      ...baseIssue(issueId),
      title: "T".repeat(501),
      lastAuditEventId: issueId,
    });
    batch.set(
      doc(visitorA.db, "visitors", visitorA.uid, "issues", issueId, "audit", issueId),
      createdAudit(issueId),
    );
    await expect(batch.commit()).rejects.toMatchObject({ code: "permission-denied" });

    const snap = await getDoc(
      doc(visitorA.db, "visitors", visitorA.uid, "issues", issueId),
    );
    expect(snap.exists()).toBe(false);
  });

  it("product adapter: create, list isolation, metadata, lifecycle, idempotency, reopen, reload reads", async () => {
    const productUid = await bindProductAdapter();
    const issueId = "product-issue-1";
    const saved = await saveConfirmedOpenIssue(baseIssue(issueId), createdAudit(issueId));
    expect(saved.id).toBe(issueId);

    const listed = await listStoredIssues();
    expect(listed.issues.map((i) => i.id)).toEqual([issueId]);

    // Visitor B cannot read product visitor issues.
    await expect(
      getDocs(collection(visitorB.db, "visitors", productUid, "issues")),
    ).rejects.toMatchObject({ code: "permission-denied" });

    const auditsBefore = await listIssueAuditEvents(issueId);
    expect(auditsBefore.events).toHaveLength(1);

    // Read-only list/detail must not add audits.
    await loadStoredIssueById(issueId);
    await listStoredIssues();
    const auditsAfterRead = await listIssueAuditEvents(issueId);
    expect(auditsAfterRead.events).toHaveLength(1);

    const metaReq = "product-meta-1";
    const meta = await persistIssueMetadataUpdate({
      issueId,
      expectedResponsiblePerson: null,
      expectedReadinessCondition: null,
      responsiblePersonInput: "Demo Foreman A",
      readinessConditionInput: "Ready parts",
      actor: { label: "Demo Foreman A", role: "Foreman" },
      nowIso: "2026-11-16T23:00:00.000Z",
      clientRequestId: metaReq,
    });
    expect(meta.ok).toBe(true);
    if (meta.ok) {
      expect(meta.alreadyApplied).toBe(false);
      expect(meta.issue.status).toBe("OPEN"); // no auto READY_TO_RESUME
    }

    const metaAgain = await persistIssueMetadataUpdate({
      issueId,
      expectedResponsiblePerson: null,
      expectedReadinessCondition: null,
      responsiblePersonInput: "Demo Foreman A",
      readinessConditionInput: "Ready parts",
      actor: { label: "Demo Foreman A", role: "Foreman" },
      nowIso: "2026-11-16T23:00:00.000Z",
      clientRequestId: metaReq,
    });
    expect(metaAgain.ok).toBe(true);
    if (metaAgain.ok) {
      expect(metaAgain.alreadyApplied).toBe(true);
    }
    const afterMetaAudits = await listIssueAuditEvents(issueId);
    expect(afterMetaAudits.events.filter((e) => e.id === metaReq)).toHaveLength(1);

    const block = await persistLifecycleTransition({
      issueId,
      expectedStatus: "OPEN",
      toStatus: "BLOCKED",
      actor: { label: "Demo Worker", role: "Worker" },
      nowIso: "2026-11-16T23:10:00.000Z",
      clientRequestId: "product-block-1",
    });
    expect(block.ok).toBe(true);

    const illegal = await persistLifecycleTransition({
      issueId,
      expectedStatus: "BLOCKED",
      toStatus: "VERIFIED_CLOSED",
      actor: { label: "Demo Verifier", role: "Verifier" },
      nowIso: "2026-11-16T23:11:00.000Z",
      clientRequestId: "product-illegal-1",
    });
    expect(illegal.ok).toBe(false);

    // Drive to closed then reopen, preserving history.
    for (const step of [
      {
        from: "BLOCKED" as const,
        to: "READY_TO_RESUME" as const,
        id: "s1",
        actor: { label: "Demo Foreman", role: "Foreman" as const },
        explicitConfirmation: true,
        notes: "Blocker cleared on site",
      },
      {
        from: "READY_TO_RESUME" as const,
        to: "WORK_REPORTED_DONE" as const,
        id: "s2",
        actor: { label: "Demo Worker", role: "Worker" as const },
        explicitConfirmation: undefined as boolean | undefined,
        notes: undefined as string | undefined,
      },
      {
        from: "WORK_REPORTED_DONE" as const,
        to: "PENDING_VERIFICATION" as const,
        id: "s3",
        actor: { label: "Demo Worker", role: "Worker" as const },
        explicitConfirmation: undefined as boolean | undefined,
        notes: undefined as string | undefined,
      },
      {
        from: "PENDING_VERIFICATION" as const,
        to: "VERIFIED_CLOSED" as const,
        id: "s4",
        actor: { label: "Demo Verifier", role: "Verifier" as const },
        explicitConfirmation: true,
        notes: "Verified complete",
      },
    ]) {
      const result = await persistLifecycleTransition({
        issueId,
        expectedStatus: step.from,
        toStatus: step.to,
        actor: step.actor,
        nowIso: `2026-11-16T23:2${step.id.slice(1)}:00.000Z`,
        clientRequestId: `product-${step.id}`,
        explicitConfirmation: step.explicitConfirmation,
        notes: step.notes,
      });
      expect(result.ok).toBe(true);
    }

    const reopen = await persistLifecycleTransition({
      issueId,
      expectedStatus: "VERIFIED_CLOSED",
      toStatus: "REOPENED",
      actor: { label: "Demo Verifier", role: "Verifier" },
      nowIso: "2026-11-16T23:30:00.000Z",
      clientRequestId: "product-reopen-1",
      reason: "New defect found after closeout",
      explicitConfirmation: true,
    });
    expect(reopen.ok).toBe(true);

    const history = await listIssueAuditEvents(issueId);
    const types = history.events.map((e) => e.type);
    expect(types).toContain("issue_created");
    expect(types).toContain("status_transition");
    expect(types).toContain("issue_metadata_updated");
    expect(history.events.some((e) => e.id === "product-reopen-1")).toBe(true);
    expect(history.events.some((e) => e.id === "product-s4")).toBe(true);

    // Session still authenticated; reload-style re-read keeps records.
    const reloaded = await listStoredIssues();
    expect(reloaded.issues[0]?.status).toBe("REOPENED");
    expect(reloaded.issues[0]?.id).toBe(issueId);
  });
});
