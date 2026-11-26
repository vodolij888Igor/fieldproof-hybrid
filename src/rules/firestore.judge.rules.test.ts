/**
 * GATE 4.8b — adversarial Firestore rules tests for firestore.judge.rules.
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
const RULES_PATH = resolve(process.cwd(), "firestore.judge.rules");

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

describe("GATE 4.8b firestore.judge.rules", () => {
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
});
