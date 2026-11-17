/**
 * GATE 4.7b — isolated Firestore Emulator client for integration tests.
 * Fail closed unless the configured host/port is the dedicated test emulator.
 */

import { initializeApp, deleteApp, type FirebaseApp } from "firebase/app";
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  runTransaction,
  setDoc,
  type Firestore,
} from "firebase/firestore";
import {
  normalizeStoredIssue,
  type IssueLifecycleStatus,
  type StoredIssue,
} from "../domain/board";
import {
  normalizeAuditEvent,
  sortAuditEventsNewestFirst,
  type StoredAuditEvent,
} from "../domain/detail";
import {
  evaluateLifecyclePersistence,
  type PersistLifecycleRequest,
} from "../domain/lifecycle-persist";
import type { LifecycleAuditEvent } from "../domain/lifecycle";
import {
  evaluateMetadataPersistence,
  type PersistMetadataRequest,
} from "../domain/issue-metadata-persist";
import type { IssueMetadataAuditEvent } from "../domain/issue-metadata";
import {
  FOUNDER_EMULATOR_PORT,
  TEST_EMULATOR_HOST,
  TEST_EMULATOR_PORT,
  TEST_PROJECT_ID,
  THREE_ISSUE_FIXTURES,
  seedAuditForIssue,
} from "./three-issue-fixtures";

const ISSUES = "issues";
const AUDIT = "audit";

export interface IsolatedEmulatorHandle {
  app: FirebaseApp;
  db: Firestore;
  host: string;
  port: number;
  projectId: string;
}

function readPort(): number {
  const raw = process.env.FIELDPROOF_TEST_EMULATOR_PORT?.trim();
  if (!raw) {
    return TEST_EMULATOR_PORT;
  }
  const port = Number(raw);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`Invalid FIELDPROOF_TEST_EMULATOR_PORT: ${raw}`);
  }
  return port;
}

function readHost(): string {
  return process.env.FIELDPROOF_TEST_EMULATOR_HOST?.trim() || TEST_EMULATOR_HOST;
}

/** Refuse any connection that would target the founder/dev emulator. */
export function assertTestEmulatorIsolation(host: string, port: number): void {
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error(
      `GATE 4.7b refused: test emulator host must be localhost, got ${host}`,
    );
  }
  if (port === FOUNDER_EMULATOR_PORT) {
    throw new Error(
      `GATE 4.7b refused: refusing writes to founder/dev emulator port ${FOUNDER_EMULATOR_PORT}. Use ${TEST_EMULATOR_PORT}.`,
    );
  }
  if (port !== TEST_EMULATOR_PORT && !process.env.FIELDPROOF_TEST_EMULATOR_PORT) {
    throw new Error(
      `GATE 4.7b refused: unexpected test port ${port}. Expected ${TEST_EMULATOR_PORT}.`,
    );
  }
}

export async function assertTestEmulatorReachable(
  host: string,
  port: number,
  projectId: string,
): Promise<void> {
  assertTestEmulatorIsolation(host, port);
  const url = `http://${host}:${port}/v1/projects/${projectId}/databases/(default)/documents`;
  let response: Response;
  try {
    response = await fetch(url);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(
      `GATE 4.7b refused: test emulator not reachable at ${host}:${port}. ${message}`,
    );
  }
  // Emulator root list may 404; connection success is enough. 5xx is fatal.
  if (response.status >= 500) {
    throw new Error(
      `GATE 4.7b refused: test emulator unhealthy (${response.status}) at ${host}:${port}`,
    );
  }
}

export async function connectIsolatedTestFirestore(
  appName = `gate47b-${Date.now()}`,
): Promise<IsolatedEmulatorHandle> {
  const host = readHost();
  const port = readPort();
  const projectId =
    process.env.FIELDPROOF_TEST_PROJECT_ID?.trim() || TEST_PROJECT_ID;

  assertTestEmulatorIsolation(host, port);
  await assertTestEmulatorReachable(host, port, projectId);

  const app = initializeApp({ projectId }, appName);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, host, port);

  return { app, db, host, port, projectId };
}

export async function disposeIsolatedTestFirestore(
  handle: IsolatedEmulatorHandle,
): Promise<void> {
  await deleteApp(handle.app);
}

export async function wipeIsolatedIssuesCollection(
  db: Firestore,
): Promise<void> {
  // Only called against the isolated test handle — never founder DB.
  const snap = await getDocs(collection(db, ISSUES));
  for (const issueDoc of snap.docs) {
    const audits = await getDocs(collection(issueDoc.ref, AUDIT));
    for (const auditDoc of audits.docs) {
      await deleteDoc(auditDoc.ref);
    }
    await deleteDoc(issueDoc.ref);
  }
}

export async function seedThreeIssueFixtures(db: Firestore): Promise<void> {
  for (const issue of THREE_ISSUE_FIXTURES) {
    const issueRef = doc(db, ISSUES, issue.id);
    await setDoc(issueRef, { ...issue });
    await setDoc(doc(issueRef, AUDIT, "seed-created"), seedAuditForIssue(issue));
  }
}

export async function listIssuesFromEmulator(
  db: Firestore,
): Promise<StoredIssue[]> {
  const snap = await getDocs(collection(db, ISSUES));
  const issues: StoredIssue[] = [];
  for (const document of snap.docs) {
    const normalized = normalizeStoredIssue(document.data(), document.id);
    if (normalized) {
      issues.push(normalized);
    }
  }
  return issues;
}

export async function loadIssueFromEmulator(
  db: Firestore,
  id: string,
): Promise<StoredIssue | null> {
  const snap = await getDoc(doc(db, ISSUES, id));
  if (!snap.exists()) {
    return null;
  }
  return normalizeStoredIssue(snap.data(), snap.id);
}

export async function listAuditsFromEmulator(
  db: Firestore,
  issueId: string,
): Promise<StoredAuditEvent[]> {
  const snap = await getDocs(collection(db, ISSUES, issueId, AUDIT));
  const events: StoredAuditEvent[] = [];
  for (const document of snap.docs) {
    const normalized = normalizeAuditEvent(document.data(), document.id);
    if (normalized) {
      events.push(normalized);
    }
  }
  return sortAuditEventsNewestFirst(events);
}

function readOptionalStatus(value: unknown): IssueLifecycleStatus | null {
  return typeof value === "string" ? (value as IssueLifecycleStatus) : null;
}

/**
 * Mirrors production persistLifecycleTransition against an injected Firestore.
 * Domain evaluation is identical; only the transport is the isolated test DB.
 */
export async function persistLifecycleOn(
  db: Firestore,
  request: PersistLifecycleRequest,
): Promise<
  | {
      ok: true;
      issue: StoredIssue;
      audit: LifecycleAuditEvent;
      auditEventId: string;
      alreadyApplied: boolean;
    }
  | { ok: false; code: string; error: string }
> {
  const issueRef = doc(db, ISSUES, request.issueId);
  const auditRef = doc(
    db,
    ISSUES,
    request.issueId,
    AUDIT,
    request.clientRequestId.trim(),
  );

  return runTransaction(db, async (transaction) => {
    const issueSnap = await transaction.get(issueRef);
    const auditSnap = await transaction.get(auditRef);
    const persistedIssue = issueSnap.exists()
      ? normalizeStoredIssue(issueSnap.data(), issueSnap.id)
      : null;
    const existingAudit = auditSnap.exists()
      ? {
          exists: true as const,
          previousStatus: readOptionalStatus(auditSnap.data()?.previousStatus),
          nextStatus: readOptionalStatus(auditSnap.data()?.nextStatus),
          issueId:
            typeof auditSnap.data()?.issueId === "string"
              ? (auditSnap.data()?.issueId as string)
              : issueSnap.id,
        }
      : { exists: false as const };

    const evaluation = evaluateLifecyclePersistence({
      persistedIssue,
      existingAudit,
      request,
    });
    if (!evaluation.ok) {
      return evaluation;
    }
    if (!evaluation.needsWrite) {
      return {
        ok: true as const,
        issue: evaluation.issue,
        audit: evaluation.audit,
        auditEventId: evaluation.auditEventId,
        alreadyApplied: true,
      };
    }
    transaction.update(issueRef, {
      status: evaluation.issue.status,
      blocker: evaluation.issue.blocker,
      updatedAt: evaluation.issue.updatedAt,
    });
    transaction.set(auditRef, {
      ...evaluation.audit,
      clientRequestId: evaluation.auditEventId,
    });
    return {
      ok: true as const,
      issue: evaluation.issue,
      audit: evaluation.audit,
      auditEventId: evaluation.auditEventId,
      alreadyApplied: false,
    };
  });
}

export async function persistMetadataOn(
  db: Firestore,
  request: PersistMetadataRequest,
): Promise<
  | {
      ok: true;
      issue: StoredIssue;
      audit: IssueMetadataAuditEvent;
      auditEventId: string;
      alreadyApplied: boolean;
    }
  | { ok: false; code: string; error: string }
> {
  const issueRef = doc(db, ISSUES, request.issueId);
  const auditRef = doc(
    db,
    ISSUES,
    request.issueId,
    AUDIT,
    request.clientRequestId.trim(),
  );

  return runTransaction(db, async (transaction) => {
    const issueSnap = await transaction.get(issueRef);
    const auditSnap = await transaction.get(auditRef);
    const persistedIssue = issueSnap.exists()
      ? normalizeStoredIssue(issueSnap.data(), issueSnap.id)
      : null;
    const auditData = auditSnap.exists() ? auditSnap.data() : null;
    const existingAudit = auditSnap.exists()
      ? {
          exists: true as const,
          issueId:
            typeof auditData?.issueId === "string"
              ? (auditData.issueId as string)
              : issueSnap.id,
          type:
            typeof auditData?.type === "string"
              ? (auditData.type as string)
              : null,
          nextResponsiblePerson:
            typeof auditData?.nextResponsiblePerson === "string"
              ? (auditData.nextResponsiblePerson as string)
              : auditData?.nextResponsiblePerson === null
                ? null
                : undefined,
          nextReadinessCondition:
            typeof auditData?.nextReadinessCondition === "string"
              ? (auditData.nextReadinessCondition as string)
              : auditData?.nextReadinessCondition === null
                ? null
                : undefined,
        }
      : { exists: false as const };

    const evaluation = evaluateMetadataPersistence({
      persistedIssue,
      existingAudit,
      request,
    });
    if (!evaluation.ok) {
      return evaluation;
    }
    if (!evaluation.needsWrite) {
      return {
        ok: true as const,
        issue: evaluation.issue,
        audit: evaluation.audit,
        auditEventId: evaluation.auditEventId,
        alreadyApplied: true,
      };
    }
    transaction.update(issueRef, {
      responsiblePerson: evaluation.issue.responsiblePerson,
      readinessCondition: evaluation.issue.readinessCondition,
      updatedAt: evaluation.issue.updatedAt,
    });
    transaction.set(auditRef, {
      ...evaluation.audit,
      clientRequestId: evaluation.auditEventId,
    });
    return {
      ok: true as const,
      issue: evaluation.issue,
      audit: evaluation.audit,
      auditEventId: evaluation.auditEventId,
      alreadyApplied: false,
    };
  });
}

export async function countAuditDocs(
  db: Firestore,
  issueId: string,
): Promise<number> {
  const snap = await getDocs(collection(db, ISSUES, issueId, AUDIT));
  return snap.size;
}
