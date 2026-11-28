/**
 * GATE 4.8b / 6.2 — adversarial Firestore rules tests.
 * GATE 6.2: loads the DEPLOYABLE firestore.rules (firebase.json target).
 * Requires isolated emulator on 127.0.0.1:8082 (never founder :8080).
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const PROJECT_ID = "fieldproof-hybrid-rules";
const HOST = "127.0.0.1";
const PORT = 8082;
const FOUNDER_PORT = 8080;
const RULES_PATH = resolve(process.cwd(), "firestore.rules");

const VISITOR_A = "visitor-a-uid";
const VISITOR_B = "visitor-b-uid";
const ISSUE_A = "issue-a-confirm-1";

function issuePath(uid: string, issueId: string) {
  return `visitors/${uid}/issues/${issueId}`;
}

function auditPath(uid: string, issueId: string, eventId: string) {
  return `${issuePath(uid, issueId)}/audit/${eventId}`;
}

function baseIssue(issueId: string, overrides: Record<string, unknown> = {}) {
  return {
    id: issueId,
    originalNote: "Synthetic judge rules note",
    locationLabel: "Bay Rules-1",
    title: "Synthetic confirmed issue",
    description: "Visitor-scoped rules acceptance fixture",
    category: "general",
    blocker: false,
    suggestedNextAction: "Review and assign",
    status: "OPEN",
    createdAt: "2026-11-16T20:00:00.000Z",
    updatedAt: "2026-11-16T20:00:00.000Z",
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
    responsiblePerson: null,
    readinessCondition: null,
    ...overrides,
  };
}

function createdAudit(issueId: string) {
  return {
    type: "issue_created",
    at: "2026-11-16T20:00:00.000Z",
    inferenceSource: "on_device",
    humanConfirmed: true,
    clientSubmissionId: issueId,
  };
}

describe("GATE 4.8b / 6.2 deployable firestore.rules", () => {
  let testEnv: RulesTestEnvironment;

  beforeAll(async () => {
    expect(PORT).not.toBe(FOUNDER_PORT);
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        host: HOST,
        port: PORT,
        rules: readFileSync(RULES_PATH, "utf8"),
      },
    });
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
  });

  async function seedOwnedIssue(
    uid: string,
    issueId: string,
    issueOverrides: Record<string, unknown> = {},
  ) {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, issuePath(uid, issueId)), baseIssue(issueId, issueOverrides));
      await setDoc(doc(db, auditPath(uid, issueId, issueId)), createdAudit(issueId));
    });
  }

  it("denies unauthenticated access", async () => {
    await seedOwnedIssue(VISITOR_A, ISSUE_A);
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, issuePath(VISITOR_A, ISSUE_A))));
    await assertFails(
      setDoc(doc(db, issuePath(VISITOR_A, "x")), baseIssue("x")),
    );
  });

  it("allows Visitor A to read own issues", async () => {
    await seedOwnedIssue(VISITOR_A, ISSUE_A);
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    await assertSucceeds(getDoc(doc(db, issuePath(VISITOR_A, ISSUE_A))));
  });

  it("denies Visitor A reading Visitor B issues", async () => {
    await seedOwnedIssue(VISITOR_B, ISSUE_A);
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    await assertFails(getDoc(doc(db, issuePath(VISITOR_B, ISSUE_A))));
  });

  it("denies cross-visitor list queries", async () => {
    await seedOwnedIssue(VISITOR_B, ISSUE_A);
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    await assertFails(getDocs(collection(db, `visitors/${VISITOR_B}/issues`)));
  });

  it("allows valid confirmed-issue create with matching audit in one batch", async () => {
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    const issueId = "create-ok-1";
    const batch = writeBatch(db);
    batch.set(doc(db, issuePath(VISITOR_A, issueId)), baseIssue(issueId));
    batch.set(doc(db, auditPath(VISITOR_A, issueId, issueId)), createdAudit(issueId));
    await assertSucceeds(batch.commit());
  });

  it("rejects unconfirmed or invalid creation", async () => {
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    const issueId = "create-bad-1";
    const batch = writeBatch(db);
    batch.set(
      doc(db, issuePath(VISITOR_A, issueId)),
      baseIssue(issueId, { humanConfirmed: false }),
    );
    batch.set(doc(db, auditPath(VISITOR_A, issueId, issueId)), createdAudit(issueId));
    await assertFails(batch.commit());
  });

  it("rejects create without matching audit (atomicity)", async () => {
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    const issueId = "create-orphan-issue";
    await assertFails(
      setDoc(doc(db, issuePath(VISITOR_A, issueId)), baseIssue(issueId)),
    );
  });

  it("rejects oversized and malformed values", async () => {
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    const issueId = "create-oversized";
    const batch = writeBatch(db);
    batch.set(
      doc(db, issuePath(VISITOR_A, issueId)),
      baseIssue(issueId, { title: "T".repeat(501) }),
    );
    batch.set(doc(db, auditPath(VISITOR_A, issueId, issueId)), createdAudit(issueId));
    await assertFails(batch.commit());
  });

  it("denies unauthorized field mutations and preserves immutable evidence", async () => {
    await seedOwnedIssue(VISITOR_A, ISSUE_A);
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    await assertFails(
      updateDoc(doc(db, issuePath(VISITOR_A, ISSUE_A)), {
        title: "Hijacked title",
        updatedAt: "2026-11-16T21:00:00.000Z",
        lastAuditEventId: "meta-1",
      }),
    );
    await assertFails(
      updateDoc(doc(db, issuePath(VISITOR_A, ISSUE_A)), {
        inferenceSource: "forged_cloud",
        updatedAt: "2026-11-16T21:00:00.000Z",
        lastAuditEventId: "meta-1",
      }),
    );
  });

  it("allows valid metadata update with matching audit", async () => {
    await seedOwnedIssue(VISITOR_A, ISSUE_A);
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    const eventId = "meta-req-1";
    const batch = writeBatch(db);
    batch.update(doc(db, issuePath(VISITOR_A, ISSUE_A)), {
      responsiblePerson: "Demo Foreman A",
      readinessCondition: "Parts on site",
      updatedAt: "2026-11-16T21:10:00.000Z",
      lastAuditEventId: eventId,
    });
    batch.set(doc(db, auditPath(VISITOR_A, ISSUE_A, eventId)), {
      type: "issue_metadata_updated",
      issueId: ISSUE_A,
      at: "2026-11-16T21:10:00.000Z",
      actorLabel: "Demo Foreman A",
      actorRole: "Foreman",
      humanConfirmed: true,
      initiation: "human",
      changedFields: ["responsiblePerson", "readinessCondition"],
      previousResponsiblePerson: null,
      nextResponsiblePerson: "Demo Foreman A",
      previousReadinessCondition: null,
      nextReadinessCondition: "Parts on site",
      clientRequestId: eventId,
    });
    await assertSucceeds(batch.commit());
  });

  it("rejects invalid lifecycle transition", async () => {
    await seedOwnedIssue(VISITOR_A, ISSUE_A, { status: "OPEN", blocker: false });
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    const eventId = "status-bad-1";
    const batch = writeBatch(db);
    batch.update(doc(db, issuePath(VISITOR_A, ISSUE_A)), {
      status: "VERIFIED_CLOSED",
      updatedAt: "2026-11-16T21:20:00.000Z",
      lastAuditEventId: eventId,
    });
    batch.set(doc(db, auditPath(VISITOR_A, ISSUE_A, eventId)), {
      type: "status_transition",
      issueId: ISSUE_A,
      previousStatus: "OPEN",
      nextStatus: "VERIFIED_CLOSED",
      at: "2026-11-16T21:20:00.000Z",
      actorLabel: "Demo Verifier",
      actorRole: "Verifier",
      reason: null,
      notes: "illegal jump",
      humanConfirmed: true,
      initiation: "human",
      priorClosureStatus: null,
      clientRequestId: eventId,
    });
    await assertFails(batch.commit());
  });

  it("allows a permitted lifecycle update with matching audit", async () => {
    await seedOwnedIssue(VISITOR_A, ISSUE_A, { status: "OPEN", blocker: false });
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    const eventId = "status-ok-1";
    const batch = writeBatch(db);
    batch.update(doc(db, issuePath(VISITOR_A, ISSUE_A)), {
      status: "BLOCKED",
      blocker: true,
      updatedAt: "2026-11-16T21:30:00.000Z",
      lastAuditEventId: eventId,
    });
    batch.set(doc(db, auditPath(VISITOR_A, ISSUE_A, eventId)), {
      type: "status_transition",
      issueId: ISSUE_A,
      previousStatus: "OPEN",
      nextStatus: "BLOCKED",
      at: "2026-11-16T21:30:00.000Z",
      actorLabel: "Demo Worker",
      actorRole: "Worker",
      reason: null,
      notes: null,
      humanConfirmed: true,
      initiation: "human",
      priorClosureStatus: null,
      clientRequestId: eventId,
    });
    await assertSucceeds(batch.commit());
  });

  it("enforces audit append-only (no update/delete)", async () => {
    await seedOwnedIssue(VISITOR_A, ISSUE_A);
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    await assertFails(
      updateDoc(doc(db, auditPath(VISITOR_A, ISSUE_A, ISSUE_A)), {
        type: "forged",
      }),
    );
    await assertFails(deleteDoc(doc(db, auditPath(VISITOR_A, ISSUE_A, ISSUE_A))));
  });

  it("rejects orphan/forged audit without matching issue mutation", async () => {
    await seedOwnedIssue(VISITOR_A, ISSUE_A);
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    await assertFails(
      setDoc(doc(db, auditPath(VISITOR_A, ISSUE_A, "orphan-meta-1")), {
        type: "issue_metadata_updated",
        issueId: ISSUE_A,
        at: "2026-11-16T21:40:00.000Z",
        actorLabel: "Forged",
        actorRole: "Foreman",
        humanConfirmed: true,
        initiation: "human",
        changedFields: ["responsiblePerson"],
        previousResponsiblePerson: null,
        nextResponsiblePerson: "Forged",
        previousReadinessCondition: null,
        nextReadinessCondition: null,
        clientRequestId: "orphan-meta-1",
      }),
    );
  });

  it("rejects issue update without matching audit in the same batch", async () => {
    await seedOwnedIssue(VISITOR_A, ISSUE_A);
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    await assertFails(
      updateDoc(doc(db, issuePath(VISITOR_A, ISSUE_A)), {
        responsiblePerson: "No Audit",
        updatedAt: "2026-11-16T21:50:00.000Z",
        lastAuditEventId: "missing-audit",
      }),
    );
  });

  it("denies delete attempts", async () => {
    await seedOwnedIssue(VISITOR_A, ISSUE_A);
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    await assertFails(deleteDoc(doc(db, issuePath(VISITOR_A, ISSUE_A))));
  });

  it("denies legacy flat /issues path", async () => {
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    await assertFails(setDoc(doc(db, "issues", ISSUE_A), baseIssue(ISSUE_A)));
    await assertFails(getDoc(doc(db, "issues", ISSUE_A)));
  });

  it("denies Visitor A writing into Visitor B path", async () => {
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    const issueId = "cross-write-1";
    const batch = writeBatch(db);
    batch.set(doc(db, issuePath(VISITOR_B, issueId)), baseIssue(issueId));
    batch.set(doc(db, auditPath(VISITOR_B, issueId, issueId)), createdAudit(issueId));
    await assertFails(batch.commit());
  });

  it("GATE 5.4C allows photo evidence update with matching audit", async () => {
    const issueId = "photo-ready-1";
    await seedOwnedIssue(VISITOR_A, issueId, {
      imageProvenance: "user_upload",
      syntheticFixtureId: null,
      userImageFileName: "worker.jpg",
      userImageMimeType: "image/jpeg",
      photoEvidenceStatus: "pending",
    });
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    const eventId = "photo-req-1";
    const path = `visitors/${VISITOR_A}/issues/${issueId}/evidence/original.jpg`;
    const batch = writeBatch(db);
    batch.update(doc(db, issuePath(VISITOR_A, issueId)), {
      photoEvidenceStatus: "ready",
      photoStoragePath: path,
      photoContentType: "image/jpeg",
      photoByteLength: 128,
      photoUploadedAt: "2026-11-16T22:00:00.000Z",
      photoBoundIssueId: issueId,
      updatedAt: "2026-11-16T22:00:00.000Z",
      lastAuditEventId: eventId,
    });
    batch.set(doc(db, auditPath(VISITOR_A, issueId, eventId)), {
      type: "photo_evidence_updated",
      issueId,
      at: "2026-11-16T22:00:00.000Z",
      previousStatus: "pending",
      nextStatus: "ready",
      storagePath: path,
      contentType: "image/jpeg",
      byteLength: 128,
      humanConfirmed: true,
      initiation: "human",
      clientRequestId: eventId,
    });
    await assertSucceeds(batch.commit());
  });

  it("GATE 5.4C rejects photo ready without bound issue id", async () => {
    const issueId = "photo-unbound-1";
    await seedOwnedIssue(VISITOR_A, issueId, {
      imageProvenance: "user_upload",
      syntheticFixtureId: null,
      userImageFileName: "worker.jpg",
      userImageMimeType: "image/jpeg",
      photoEvidenceStatus: "pending",
    });
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    const eventId = "photo-bad-1";
    const batch = writeBatch(db);
    batch.update(doc(db, issuePath(VISITOR_A, issueId)), {
      photoEvidenceStatus: "ready",
      photoStoragePath: `visitors/${VISITOR_A}/issues/${issueId}/evidence/original.jpg`,
      photoContentType: "image/jpeg",
      photoByteLength: 128,
      photoUploadedAt: "2026-11-16T22:00:00.000Z",
      photoBoundIssueId: "other-issue",
      updatedAt: "2026-11-16T22:00:00.000Z",
      lastAuditEventId: eventId,
    });
    batch.set(doc(db, auditPath(VISITOR_A, issueId, eventId)), {
      type: "photo_evidence_updated",
      issueId,
      at: "2026-11-16T22:00:00.000Z",
      previousStatus: "pending",
      nextStatus: "ready",
      storagePath: `visitors/${VISITOR_A}/issues/${issueId}/evidence/original.jpg`,
      contentType: "image/jpeg",
      byteLength: 128,
      humanConfirmed: true,
      initiation: "human",
      clientRequestId: eventId,
    });
    await assertFails(batch.commit());
  });
  // ---------------------------------------------------------------------
  // GATE 6.2 regression tests (production hardening)
  // ---------------------------------------------------------------------

  function statusAudit(
    issueId: string,
    eventId: string,
    previousStatus: string,
    nextStatus: string,
    at = "2026-11-16T21:30:00.000Z",
  ) {
    return {
      type: "status_transition",
      issueId,
      previousStatus,
      nextStatus,
      at,
      actorLabel: "Demo Verifier",
      actorRole: "Verifier",
      reason: null,
      notes: null,
      humanConfirmed: true,
      initiation: "human",
      priorClosureStatus: null,
      clientRequestId: eventId,
    };
  }

  function photoAudit(
    issueId: string,
    eventId: string,
    previousStatus: string,
    nextStatus: string,
    extra: Record<string, unknown> = {},
  ) {
    return {
      type: "photo_evidence_updated",
      issueId,
      at: "2026-11-16T22:00:00.000Z",
      previousStatus,
      nextStatus,
      storagePath: null,
      contentType: null,
      byteLength: null,
      humanConfirmed: true,
      initiation: "human",
      clientRequestId: eventId,
      ...extra,
    };
  }

  const userUpload = {
    imageProvenance: "user_upload",
    syntheticFixtureId: null,
    userImageFileName: "worker.jpg",
    userImageMimeType: "image/jpeg",
  };

  it("GATE 6.2 rejects lifecycle change that replays an existing (old) audit record", async () => {
    // Issue went PENDING_VERIFICATION -> REOPENED earlier (audit old-reopen exists),
    // and is now back in PENDING_VERIFICATION with a newer lastAuditEventId.
    const issueId = "replay-life-1";
    await seedOwnedIssue(VISITOR_A, issueId, {
      status: "PENDING_VERIFICATION",
      lastAuditEventId: "newer-event",
    });
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(
        doc(context.firestore(), auditPath(VISITOR_A, issueId, "old-reopen")),
        statusAudit(issueId, "old-reopen", "PENDING_VERIFICATION", "REOPENED"),
      );
    });
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    // Unaudited transition attempt: points at the old audit, writes no new audit.
    await assertFails(
      updateDoc(doc(db, issuePath(VISITOR_A, issueId)), {
        status: "REOPENED",
        updatedAt: "2026-11-17T09:00:00.000Z",
        lastAuditEventId: "old-reopen",
      }),
    );
  });

  it("GATE 6.2 rejects metadata change that replays an existing audit record", async () => {
    const issueId = "replay-meta-1";
    await seedOwnedIssue(VISITOR_A, issueId, { lastAuditEventId: "newer-event" });
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), auditPath(VISITOR_A, issueId, "old-meta")), {
        type: "issue_metadata_updated",
        issueId,
        at: "2026-11-16T21:10:00.000Z",
        actorLabel: "Demo Foreman A",
        actorRole: "Foreman",
        humanConfirmed: true,
        initiation: "human",
        changedFields: ["responsiblePerson"],
        previousResponsiblePerson: null,
        nextResponsiblePerson: "Replayed Person",
        previousReadinessCondition: null,
        nextReadinessCondition: null,
        clientRequestId: "old-meta",
      });
    });
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    await assertFails(
      updateDoc(doc(db, issuePath(VISITOR_A, issueId)), {
        responsiblePerson: "Replayed Person",
        updatedAt: "2026-11-17T09:00:00.000Z",
        lastAuditEventId: "old-meta",
      }),
    );
  });

  it("GATE 6.2 still allows the full seven-state lifecycle with fresh audits", async () => {
    const issueId = "lifecycle-chain-1";
    await seedOwnedIssue(VISITOR_A, issueId);
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    const chain: Array<[string, string, boolean]> = [
      ["OPEN", "BLOCKED", true],
      ["BLOCKED", "READY_TO_RESUME", false],
      ["READY_TO_RESUME", "WORK_REPORTED_DONE", false],
      ["WORK_REPORTED_DONE", "PENDING_VERIFICATION", false],
      ["PENDING_VERIFICATION", "REOPENED", false],
      ["REOPENED", "READY_TO_RESUME", false],
      ["READY_TO_RESUME", "WORK_REPORTED_DONE", false],
      ["WORK_REPORTED_DONE", "PENDING_VERIFICATION", false],
      ["PENDING_VERIFICATION", "VERIFIED_CLOSED", false],
    ];
    let minute = 10;
    for (const [from, to, blocker] of chain) {
      const eventId = `chain-${from}-${to}-${minute}`;
      const at = `2026-11-17T10:${String(minute).padStart(2, "0")}:00.000Z`;
      minute += 1;
      const batch = writeBatch(db);
      batch.update(doc(db, issuePath(VISITOR_A, issueId)), {
        status: to,
        blocker,
        updatedAt: at,
        lastAuditEventId: eventId,
      });
      batch.set(
        doc(db, auditPath(VISITOR_A, issueId, eventId)),
        statusAudit(issueId, eventId, from, to, at),
      );
      await assertSucceeds(batch.commit());
    }
  });

  it("GATE 6.2 rejects audit records with forged type or missing fields", async () => {
    await seedOwnedIssue(VISITOR_A, ISSUE_A);
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    const eventId = "forged-type-1";
    const batch = writeBatch(db);
    batch.update(doc(db, issuePath(VISITOR_A, ISSUE_A)), {
      status: "BLOCKED",
      blocker: true,
      updatedAt: "2026-11-16T21:30:00.000Z",
      lastAuditEventId: eventId,
    });
    const forged: Record<string, unknown> = statusAudit(ISSUE_A, eventId, "OPEN", "BLOCKED");
    delete forged.actorRole;
    forged.initiation = "ai";
    batch.set(doc(db, auditPath(VISITOR_A, ISSUE_A, eventId)), forged);
    await assertFails(batch.commit());
  });

  it("GATE 6.2 allows photo retry path pending -> upload_failed -> ready (canonical path)", async () => {
    const issueId = "photo-retry-1";
    await seedOwnedIssue(VISITOR_A, issueId, { ...userUpload, photoEvidenceStatus: "pending" });
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();

    const failBatch = writeBatch(db);
    failBatch.update(doc(db, issuePath(VISITOR_A, issueId)), {
      photoEvidenceStatus: "upload_failed",
      updatedAt: "2026-11-16T22:00:00.000Z",
      lastAuditEventId: "photo-fail-1",
    });
    failBatch.set(
      doc(db, auditPath(VISITOR_A, issueId, "photo-fail-1")),
      photoAudit(issueId, "photo-fail-1", "pending", "upload_failed"),
    );
    await assertSucceeds(failBatch.commit());

    const path = `visitors/${VISITOR_A}/issues/${issueId}/evidence/original.jpg`;
    const readyBatch = writeBatch(db);
    readyBatch.update(doc(db, issuePath(VISITOR_A, issueId)), {
      photoEvidenceStatus: "ready",
      photoStoragePath: path,
      photoContentType: "image/jpeg",
      photoByteLength: 128,
      photoUploadedAt: "2026-11-16T22:05:00.000Z",
      photoBoundIssueId: issueId,
      updatedAt: "2026-11-16T22:05:00.000Z",
      lastAuditEventId: "photo-ready-2",
    });
    readyBatch.set(
      doc(db, auditPath(VISITOR_A, issueId, "photo-ready-2")),
      photoAudit(issueId, "photo-ready-2", "upload_failed", "ready", {
        storagePath: path,
        contentType: "image/jpeg",
        byteLength: 128,
      }),
    );
    await assertSucceeds(readyBatch.commit());
  });

  it("GATE 6.2 rejects photo reference to another visitor's or non-canonical object", async () => {
    const issueId = "photo-path-1";
    await seedOwnedIssue(VISITOR_A, issueId, { ...userUpload, photoEvidenceStatus: "pending" });
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    const badPaths = [
      `visitors/${VISITOR_B}/issues/${issueId}/evidence/original.jpg`,
      `visitors/${VISITOR_A}/issues/other-issue/evidence/original.jpg`,
      `visitors/${VISITOR_A}/issues/${issueId}/evidence/original.png`,
      "public/leak.jpg",
    ];
    let n = 0;
    for (const path of badPaths) {
      const eventId = `photo-badpath-${n++}`;
      const batch = writeBatch(db);
      batch.update(doc(db, issuePath(VISITOR_A, issueId)), {
        photoEvidenceStatus: "ready",
        photoStoragePath: path,
        photoContentType: "image/jpeg",
        photoByteLength: 128,
        photoUploadedAt: "2026-11-16T22:00:00.000Z",
        photoBoundIssueId: issueId,
        updatedAt: `2026-11-16T22:0${n}:00.000Z`,
        lastAuditEventId: eventId,
      });
      batch.set(
        doc(db, auditPath(VISITOR_A, issueId, eventId)),
        photoAudit(issueId, eventId, "pending", "ready", {
          storagePath: path,
          contentType: "image/jpeg",
          byteLength: 128,
        }),
      );
      await assertFails(batch.commit());
    }
  });

  it("GATE 6.2 makes a ready photo reference immutable (no clear / replace)", async () => {
    const issueId = "photo-immutable-1";
    const path = `visitors/${VISITOR_A}/issues/${issueId}/evidence/original.jpg`;
    await seedOwnedIssue(VISITOR_A, issueId, {
      ...userUpload,
      photoEvidenceStatus: "ready",
      photoStoragePath: path,
      photoContentType: "image/jpeg",
      photoByteLength: 128,
      photoUploadedAt: "2026-11-16T22:00:00.000Z",
      photoBoundIssueId: issueId,
    });
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    const batch = writeBatch(db);
    batch.update(doc(db, issuePath(VISITOR_A, issueId)), {
      photoEvidenceStatus: "upload_failed",
      photoStoragePath: null,
      photoContentType: null,
      photoByteLength: null,
      photoUploadedAt: null,
      photoBoundIssueId: null,
      updatedAt: "2026-11-16T23:00:00.000Z",
      lastAuditEventId: "photo-clear-1",
    });
    batch.set(
      doc(db, auditPath(VISITOR_A, issueId, "photo-clear-1")),
      photoAudit(issueId, "photo-clear-1", "ready", "upload_failed"),
    );
    await assertFails(batch.commit());
  });

  it("GATE 6.2 rejects non-ready photo states that carry reference fields", async () => {
    const issueId = "photo-nonready-ref-1";
    await seedOwnedIssue(VISITOR_A, issueId, { ...userUpload, photoEvidenceStatus: "pending" });
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    const batch = writeBatch(db);
    batch.update(doc(db, issuePath(VISITOR_A, issueId)), {
      photoEvidenceStatus: "upload_failed",
      photoStoragePath: `visitors/${VISITOR_B}/issues/x/evidence/original.jpg`,
      updatedAt: "2026-11-16T23:00:00.000Z",
      lastAuditEventId: "photo-nr-1",
    });
    batch.set(
      doc(db, auditPath(VISITOR_A, issueId, "photo-nr-1")),
      photoAudit(issueId, "photo-nr-1", "pending", "upload_failed"),
    );
    await assertFails(batch.commit());
  });

  it("GATE 6.2 denies visitor root docs and unknown subcollections", async () => {
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    await assertFails(setDoc(doc(db, `visitors/${VISITOR_A}`), { x: 1 }));
    await assertFails(getDoc(doc(db, `visitors/${VISITOR_A}`)));
    await assertFails(
      setDoc(doc(db, `visitors/${VISITOR_A}/issues/${ISSUE_A}/notes/n1`), { x: 1 }),
    );
    await assertFails(setDoc(doc(db, "admin/config"), { open: true }));
  });

  it("GATE 6.2 denies writes to audit records of another visitor", async () => {
    await seedOwnedIssue(VISITOR_B, ISSUE_A);
    const db = testEnv.authenticatedContext(VISITOR_A).firestore();
    await assertFails(getDocs(collection(db, `${issuePath(VISITOR_B, ISSUE_A)}/audit`)));
    await assertFails(
      setDoc(doc(db, auditPath(VISITOR_B, ISSUE_A, "x1")), statusAudit(ISSUE_A, "x1", "OPEN", "BLOCKED")),
    );
  });
});
