import {
  addDoc,
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  runTransaction,
  setDoc,
  type Firestore,
} from "firebase/firestore";
import type { FirebaseApp } from "firebase/app";
import { isLocalhost } from "./config";
import type {
  ConfirmedOpenIssue,
  IssueCreatedAuditEvent,
} from "./domain/issue";
import {
  normalizeStoredIssue,
  sortIssuesByCreatedAtDesc,
  type IssueLifecycleStatus,
  type StoredIssue,
} from "./domain/board";
import {
  normalizeAuditEvent,
  sortAuditEventsNewestFirst,
  type StoredAuditEvent,
} from "./domain/detail";
import {
  evaluateLifecyclePersistence,
  type PersistLifecycleEvaluation,
  type PersistLifecycleRequest,
} from "./domain/lifecycle-persist";
import type { LifecycleAuditEvent } from "./domain/lifecycle";
import {
  evaluateMetadataPersistence,
  type PersistMetadataEvaluation,
  type PersistMetadataRequest,
} from "./domain/issue-metadata-persist";
import type { IssueMetadataAuditEvent } from "./domain/issue-metadata";
import { redactSensitive } from "./redact";

const ISSUES_COLLECTION = "issues";
const AUDIT_SUBCOLLECTION = "audit";
const LAST_ISSUE_KEY = "fieldproof.gate41.lastIssueId";

export interface FirestorePersistenceStatus {
  ready: boolean;
  usingEmulator: boolean;
  host: string | null;
  port: number | null;
  message: string;
}

let db: Firestore | null = null;
let emulatorConnected = false;
let status: FirestorePersistenceStatus = {
  ready: false,
  usingEmulator: false,
  host: null,
  port: null,
  message: "Firestore not initialized.",
};

function readOptionalEnv(key: string): string {
  const value = import.meta.env[key];
  return typeof value === "string" ? value.trim() : "";
}

/**
 * GATE 4.1 persistence is emulator-only by design.
 * Never writes to production Firestore from this spike.
 */
export function initializeIssuePersistence(app: FirebaseApp): FirestorePersistenceStatus {
  if (db) {
    return status;
  }

  const useEmulatorFlag = readOptionalEnv("VITE_USE_FIRESTORE_EMULATOR");
  const useEmulator =
    useEmulatorFlag === ""
      ? true // default ON for this spike
      : useEmulatorFlag === "true" || useEmulatorFlag === "1";

  if (!useEmulator) {
    status = {
      ready: false,
      usingEmulator: false,
      host: null,
      port: null,
      message:
        "Production Firestore writes are disabled for GATE 4.1. Set VITE_USE_FIRESTORE_EMULATOR=true and run the local emulator.",
    };
    return status;
  }

  if (!isLocalhost()) {
    status = {
      ready: false,
      usingEmulator: false,
      host: null,
      port: null,
      message:
        "Firestore emulator connection is allowed only on localhost for GATE 4.1.",
    };
    return status;
  }

  const host = readOptionalEnv("VITE_FIRESTORE_EMULATOR_HOST") || "127.0.0.1";
  const port = Number(readOptionalEnv("VITE_FIRESTORE_EMULATOR_PORT") || "8080");

  const firestore = getFirestore(app);
  try {
    connectFirestoreEmulator(firestore, host, port);
    emulatorConnected = true;
  } catch (err) {
    // connectFirestoreEmulator throws if called twice (HMR); treat as connected.
    const message = err instanceof Error ? err.message : String(err);
    if (!/already been (called|started)|has already been/i.test(message)) {
      status = {
        ready: false,
        usingEmulator: false,
        host,
        port,
        message: redactSensitive(
          `Failed to connect Firestore emulator at ${host}:${port}. ${message}`,
        ),
      };
      return status;
    }
    emulatorConnected = true;
  }

  db = firestore;
  status = {
    ready: true,
    usingEmulator: true,
    host,
    port,
    message: `Connected to Firestore emulator at ${host}:${port}. Development-only; do not deploy rules.`,
  };
  return status;
}

export function getPersistenceStatus(): FirestorePersistenceStatus {
  return status;
}

/**
 * Fail closed: GATE 4.4b writes are emulator-only.
 * Demo roles are not production authorization.
 */
export function assertEmulatorWritesAllowed(): void {
  if (
    !db ||
    !emulatorConnected ||
    !status.ready ||
    !status.usingEmulator ||
    !status.host ||
    !status.port
  ) {
    const detail = status.message || "Firestore emulator configuration is absent or uncertain.";
    throw new Error(
      `GATE 4.4b refused write: ${detail} Emulator-only; production writes are disabled.`,
    );
  }
}

function requireEmulatorDb(): Firestore {
  assertEmulatorWritesAllowed();
  if (!db) {
    throw new Error(
      "Firestore emulator is not ready. Start it with: npx firebase-tools emulators:start --only firestore",
    );
  }
  return db;
}

export type PersistLifecycleTransitionResult =
  | {
      ok: true;
      issue: StoredIssue;
      audit: LifecycleAuditEvent;
      auditEventId: string;
      alreadyApplied: boolean;
    }
  | Extract<PersistLifecycleEvaluation, { ok: false }>;

function readOptionalStatus(value: unknown): IssueLifecycleStatus | null {
  return typeof value === "string" ? (value as IssueLifecycleStatus) : null;
}

/**
 * GATE 4.4b — atomically persist a human lifecycle transition + audit event.
 * All reads occur before writes inside runTransaction.
 * Re-evaluates against the persisted issue via applyLifecycleTransition.
 */
export async function persistLifecycleTransition(
  request: PersistLifecycleRequest,
): Promise<PersistLifecycleTransitionResult> {
  let firestore: Firestore;
  try {
    firestore = requireEmulatorDb();
  } catch (err) {
    return {
      ok: false,
      code: "EMULATOR_REQUIRED",
      error:
        err instanceof Error
          ? err.message
          : "GATE 4.4b refused write: Firestore emulator is required.",
    };
  }

  const issueRef = doc(firestore, ISSUES_COLLECTION, request.issueId);
  const auditRef = doc(
    firestore,
    ISSUES_COLLECTION,
    request.issueId,
    AUDIT_SUBCOLLECTION,
    request.clientRequestId.trim(),
  );

  try {
    return await runTransaction(firestore, async (transaction) => {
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

      // Writes only after all reads. Update approved lifecycle fields only.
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
  } catch (err) {
    return {
      ok: false,
      code: "PERSISTENCE_FAILED",
      error: formatPersistenceError(err),
    };
  }
}

export type PersistIssueMetadataResult =
  | {
      ok: true;
      issue: StoredIssue;
      audit: IssueMetadataAuditEvent;
      auditEventId: string;
      alreadyApplied: boolean;
    }
  | Extract<PersistMetadataEvaluation, { ok: false }>;

/**
 * GATE 4.7a — atomically persist human responsible/readiness edits + audit.
 * Does not change status, blocker, title, note, location, or AI provenance.
 * Setting readiness text never transitions to READY_TO_RESUME.
 */
export async function persistIssueMetadataUpdate(
  request: PersistMetadataRequest,
): Promise<PersistIssueMetadataResult> {
  let firestore: Firestore;
  try {
    firestore = requireEmulatorDb();
  } catch (err) {
    return {
      ok: false,
      code: "EMULATOR_REQUIRED",
      error:
        err instanceof Error
          ? err.message
          : "GATE 4.7a refused write: Firestore emulator is required.",
    };
  }

  const issueRef = doc(firestore, ISSUES_COLLECTION, request.issueId);
  const auditRef = doc(
    firestore,
    ISSUES_COLLECTION,
    request.issueId,
    AUDIT_SUBCOLLECTION,
    request.clientRequestId.trim(),
  );

  try {
    return await runTransaction(firestore, async (transaction) => {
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

      // Writes only after all reads. Update approved metadata fields only.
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
  } catch (err) {
    return {
      ok: false,
      code: "PERSISTENCE_FAILED",
      error: formatPersistenceError(err),
    };
  }
}

export async function saveConfirmedOpenIssue(
  issue: ConfirmedOpenIssue,
  audit: IssueCreatedAuditEvent,
): Promise<ConfirmedOpenIssue> {
  const firestore = requireEmulatorDb();
  const issueRef = doc(firestore, ISSUES_COLLECTION, issue.id);

  const existing = await getDoc(issueRef);
  if (existing.exists()) {
    // Idempotent confirm: do not create a second record for the same proposal session.
    const data = existing.data() as ConfirmedOpenIssue;
    rememberLastIssueId(data.id);
    return data;
  }

  await setDoc(issueRef, issue);
  await addDoc(collection(issueRef, AUDIT_SUBCOLLECTION), audit);
  rememberLastIssueId(issue.id);
  return issue;
}

export async function loadOpenIssueById(
  id: string,
): Promise<ConfirmedOpenIssue | null> {
  const firestore = requireEmulatorDb();
  const snap = await getDoc(doc(firestore, ISSUES_COLLECTION, id));
  if (!snap.exists()) {
    return null;
  }
  return snap.data() as ConfirmedOpenIssue;
}

/**
 * GATE 4.2 — read-only list of issues from the Firestore emulator.
 * Performs getDocs only; never writes.
 */
export async function listStoredIssues(): Promise<{
  issues: StoredIssue[];
  skippedInvalid: number;
}> {
  const firestore = requireEmulatorDb();
  const snap = await getDocs(collection(firestore, ISSUES_COLLECTION));
  const issues: StoredIssue[] = [];
  let skippedInvalid = 0;

  for (const document of snap.docs) {
    const normalized = normalizeStoredIssue(document.data(), document.id);
    if (!normalized) {
      skippedInvalid += 1;
      continue;
    }
    issues.push(normalized);
  }

  return {
    issues: sortIssuesByCreatedAtDesc(issues),
    skippedInvalid,
  };
}

/** GATE 4.2/4.3 — read-only get of a normalized stored issue. */
export async function loadStoredIssueById(
  id: string,
): Promise<StoredIssue | null> {
  const firestore = requireEmulatorDb();
  const snap = await getDoc(doc(firestore, ISSUES_COLLECTION, id));
  if (!snap.exists()) {
    return null;
  }
  return normalizeStoredIssue(snap.data(), snap.id);
}

/**
 * GATE 4.3 — read-only audit history for an issue.
 * Uses getDocs on issues/{id}/audit only; never writes.
 */
export async function listIssueAuditEvents(issueId: string): Promise<{
  events: StoredAuditEvent[];
  skippedInvalid: number;
}> {
  const firestore = requireEmulatorDb();
  const snap = await getDocs(
    collection(firestore, ISSUES_COLLECTION, issueId, AUDIT_SUBCOLLECTION),
  );
  const events: StoredAuditEvent[] = [];
  let skippedInvalid = 0;

  for (const document of snap.docs) {
    const normalized = normalizeAuditEvent(document.data(), document.id);
    if (!normalized) {
      skippedInvalid += 1;
      continue;
    }
    events.push(normalized);
  }

  return {
    events: sortAuditEventsNewestFirst(events),
    skippedInvalid,
  };
}

export function rememberLastIssueId(id: string): void {
  try {
    localStorage.setItem(LAST_ISSUE_KEY, id);
  } catch {
    // Ignore storage quota / private mode failures.
  }
}

export function readLastIssueId(): string | null {
  try {
    return localStorage.getItem(LAST_ISSUE_KEY);
  } catch {
    return null;
  }
}

export function clearLastIssueId(): void {
  try {
    localStorage.removeItem(LAST_ISSUE_KEY);
  } catch {
    // ignore
  }
}

export function formatPersistenceError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  const redacted = redactSensitive(message);
  if (/ECONNREFUSED|Failed to fetch|unavailable|404/i.test(redacted)) {
    return `${redacted} — Start the local Firestore emulator (npx firebase-tools emulators:start --only firestore) and reload.`;
  }
  return redacted;
}
