import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  runTransaction,
  writeBatch,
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
import {
  resolvePersistenceMode,
  resolvePersistenceRuntime,
  resolveVisitorEmulatorEndpoints,
  type PersistenceMode,
} from "./persistence-mode";
import { assertProductionProjectId } from "./production-config";
import {
  ensureAnonymousVisitor,
  getJudgeFirebaseApp,
  getVisitorAuthBackend,
  getVisitorAuthStatus,
  initializeVisitorAuth,
  initializeVisitorAuthForProduction,
} from "./visitor-auth";
import { redactSensitive } from "./redact";
import {
  initializePhotoStorage,
  uploadPhotoEvidenceObject,
} from "./photo-storage";
import type { PhotoEvidenceMime, PhotoEvidenceStatus } from "./domain/photo-evidence";
import {
  applyPhotoEvidenceToIssue,
  buildPhotoEvidenceAudit,
  shouldAttemptPhotoUpload,
} from "./domain/photo-evidence-persist";

const LEGACY_ISSUES_COLLECTION = "issues";
const AUDIT_SUBCOLLECTION = "audit";
const LAST_ISSUE_KEY = "fieldproof.gate41.lastIssueId";

export interface FirestorePersistenceStatus {
  ready: boolean;
  usingEmulator: boolean;
  host: string | null;
  port: number | null;
  message: string;
  mode: PersistenceMode;
  authUid: string | null;
}

let db: Firestore | null = null;
let emulatorConnected = false;
/**
 * True when production visitor Auth/Firestore is configured (GATE 5.5E-A).
 * Reads/writes are allowed only for the authenticated Anonymous UID under
 * visitors/{uid}/...; deployed Security Rules remain the server-side authority.
 */
let productionVisitor = false;
let mode: PersistenceMode = "legacy";
let status: FirestorePersistenceStatus = {
  ready: false,
  usingEmulator: false,
  host: null,
  port: null,
  message: "Firestore not initialized.",
  mode: "legacy",
  authUid: null,
};

function readOptionalEnv(key: string): string {
  const value = import.meta.env[key];
  return typeof value === "string" ? value.trim() : "";
}

function issueDocRef(firestore: Firestore, uid: string | null, issueId: string) {
  if (mode === "visitor") {
    if (!uid) {
      throw new Error("GATE 4.8c: authenticated visitor UID required.");
    }
    return doc(firestore, "visitors", uid, "issues", issueId);
  }
  return doc(firestore, LEGACY_ISSUES_COLLECTION, issueId);
}

function issuesCollectionRef(firestore: Firestore, uid: string | null) {
  if (mode === "visitor") {
    if (!uid) {
      throw new Error("GATE 4.8c: authenticated visitor UID required.");
    }
    return collection(firestore, "visitors", uid, "issues");
  }
  return collection(firestore, LEGACY_ISSUES_COLLECTION);
}

function auditDocRef(
  firestore: Firestore,
  uid: string | null,
  issueId: string,
  eventId: string,
) {
  if (mode === "visitor") {
    if (!uid) {
      throw new Error("GATE 4.8c: authenticated visitor UID required.");
    }
    return doc(firestore, "visitors", uid, "issues", issueId, AUDIT_SUBCOLLECTION, eventId);
  }
  return doc(
    firestore,
    LEGACY_ISSUES_COLLECTION,
    issueId,
    AUDIT_SUBCOLLECTION,
    eventId,
  );
}

function auditCollectionRef(
  firestore: Firestore,
  uid: string | null,
  issueId: string,
) {
  if (mode === "visitor") {
    if (!uid) {
      throw new Error("GATE 4.8c: authenticated visitor UID required.");
    }
    return collection(
      firestore,
      "visitors",
      uid,
      "issues",
      issueId,
      AUDIT_SUBCOLLECTION,
    );
  }
  return collection(
    firestore,
    LEGACY_ISSUES_COLLECTION,
    issueId,
    AUDIT_SUBCOLLECTION,
  );
}

function initializeLegacyPersistence(app: FirebaseApp): FirestorePersistenceStatus {
  mode = "legacy";
  const useEmulatorFlag = readOptionalEnv("VITE_USE_FIRESTORE_EMULATOR");
  const useEmulator =
    useEmulatorFlag === ""
      ? true
      : useEmulatorFlag === "true" || useEmulatorFlag === "1";

  if (!useEmulator) {
    status = {
      ready: false,
      usingEmulator: false,
      host: null,
      port: null,
      message:
        "Production Firestore writes are disabled for GATE 4.1. Set VITE_USE_FIRESTORE_EMULATOR=true and run the local emulator.",
      mode,
      authUid: null,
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
      mode,
      authUid: null,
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
        mode,
        authUid: null,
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
    message: `Connected to Firestore emulator at ${host}:${port} (legacy flat issues/). Development-only; do not deploy rules.`,
    mode,
    authUid: null,
  };
  return status;
}

function initializeProductionVisitorPersistence(
  app: FirebaseApp,
): FirestorePersistenceStatus {
  mode = "visitor";
  productionVisitor = true;
  emulatorConnected = false;

  try {
    const projectId = String(app.options.projectId || "").trim();
    assertProductionProjectId(projectId);
    initializeVisitorAuthForProduction(app);
    db = getFirestore(app);
    status = {
      ready: false,
      usingEmulator: false,
      host: null,
      port: null,
      message:
        "Production visitor Firestore configured (visitors/{uid}/issues). Waiting for Anonymous Auth. Access is enforced by deployed Firestore Security Rules.",
      mode,
      authUid: null,
    };
    return status;
  } catch (err) {
    db = null;
    status = {
      ready: false,
      usingEmulator: false,
      host: null,
      port: null,
      message: err instanceof Error ? err.message : String(err),
      mode,
      authUid: null,
    };
    return status;
  }
}

function initializeVisitorEmulatorPersistence(): FirestorePersistenceStatus {
  mode = "visitor";
  productionVisitor = false;

  if (!isLocalhost()) {
    status = {
      ready: false,
      usingEmulator: false,
      host: null,
      port: null,
      message:
        "Visitor-scoped emulator persistence is allowed only on localhost with isolated Auth+Firestore emulators.",
      mode,
      authUid: null,
    };
    return status;
  }

  let endpoints;
  try {
    endpoints = initializeVisitorAuth();
  } catch (err) {
    status = {
      ready: false,
      usingEmulator: false,
      host: null,
      port: null,
      message: err instanceof Error ? err.message : String(err),
      mode,
      authUid: null,
    };
    return status;
  }

  // Prefer endpoints already validated for visitor mode (never founder :8080).
  const resolved = resolveVisitorEmulatorEndpoints({
    VITE_FIRESTORE_EMULATOR_HOST: endpoints.firestoreHost,
    VITE_FIRESTORE_EMULATOR_PORT: String(endpoints.firestorePort),
    VITE_AUTH_EMULATOR_HOST: endpoints.authHost,
    VITE_AUTH_EMULATOR_PORT: String(endpoints.authPort),
    VITE_JUDGE_PROJECT_ID: endpoints.projectId,
  });

  const judgeApp = getJudgeFirebaseApp();
  if (!judgeApp) {
    status = {
      ready: false,
      usingEmulator: false,
      host: resolved.firestoreHost,
      port: resolved.firestorePort,
      message: "GATE 4.8c: judge Firebase app missing after Auth init.",
      mode,
      authUid: null,
    };
    return status;
  }
  const firestore = getFirestore(judgeApp);

  try {
    connectFirestoreEmulator(
      firestore,
      resolved.firestoreHost,
      resolved.firestorePort,
    );
    emulatorConnected = true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!/already been (called|started)|has already been/i.test(message)) {
      status = {
        ready: false,
        usingEmulator: false,
        host: resolved.firestoreHost,
        port: resolved.firestorePort,
        message: redactSensitive(
          `Failed to connect visitor Firestore emulator at ${resolved.firestoreHost}:${resolved.firestorePort}. ${message}`,
        ),
        mode,
        authUid: null,
      };
      return status;
    }
    emulatorConnected = true;
  }

  db = firestore;
  status = {
    ready: false, // Auth readiness required before reads/writes
    usingEmulator: true,
    host: resolved.firestoreHost,
    port: resolved.firestorePort,
    message: `Visitor Firestore emulator at ${resolved.firestoreHost}:${resolved.firestorePort}; waiting for Anonymous Auth…`,
    mode,
    authUid: null,
  };
  return status;
}

/**
 * GATE 4.1 / 4.8c / 5.1 persistence bootstrap.
 * DEV default: legacy flat issues/ on the founder/dev emulator.
 * DEV visitor: isolated judge emulators.
 * PROD: visitor-scoped real Auth/Firestore only (no emulator, no legacy flat
 *   issues/, no demo- project). Requests are authorized by deployed Security Rules.
 */
export function initializeIssuePersistence(app: FirebaseApp): FirestorePersistenceStatus {
  if (db) {
    return status;
  }

  let runtime;
  try {
    runtime = resolvePersistenceRuntime();
  } catch (err) {
    mode = resolvePersistenceMode();
    status = {
      ready: false,
      usingEmulator: false,
      host: null,
      port: null,
      message: err instanceof Error ? err.message : String(err),
      mode,
      authUid: null,
    };
    return status;
  }

  mode = runtime.mode;
  if (runtime.kind === "production-visitor") {
    return initializeProductionVisitorPersistence(app);
  }
  if (runtime.kind === "visitor-emulator") {
    return initializeVisitorEmulatorPersistence();
  }
  return initializeLegacyPersistence(app);
}

/**
 * Completes Anonymous Auth for visitor mode. Legacy mode is a no-op once initialized.
 */
export async function ensurePersistenceReady(): Promise<FirestorePersistenceStatus> {
  if (mode !== "visitor") {
    return status;
  }
  if (productionVisitor) {
    if (!db) {
      throw new Error(
        status.message ||
          "GATE 5.1 refused persistence: production visitor Firestore is not ready.",
      );
    }
    const uid = await ensureAnonymousVisitor();
    assertProductionVisitorAccess();
    // Best-effort production Storage for photo evidence (never an emulator).
    const storageInit = initializePhotoStorage();
    const storageNote = storageInit.ok
      ? " Production Storage configured for visitor photo evidence."
      : ` Storage photo evidence unavailable: ${storageInit.error}`;
    status = {
      ...status,
      ready: true,
      usingEmulator: false,
      authUid: uid,
      message: `Production visitor Auth ready. Paths visitors/{uid}/issues. Access is enforced by deployed Firestore Security Rules (a deny-all deployment rejects every request).${storageNote}`,
    };
    return status;
  }
  if (!db || !emulatorConnected) {
    throw new Error(
      status.message ||
        "GATE 4.8c refused persistence: visitor Firestore emulator is not ready.",
    );
  }
  const uid = await ensureAnonymousVisitor();
  // Best-effort Storage emulator for GATE 5.4C photo evidence (visitor only).
  const storageInit = initializePhotoStorage();
  const storageNote = storageInit.ok
    ? " Storage emulator ready for visitor photo evidence."
    : ` Storage photo evidence unavailable: ${storageInit.error}`;

  status = {
    ...status,
    ready: true,
    authUid: uid,
    message: `Visitor mode ready: Anonymous uid=${uid}; Firestore ${status.host}:${status.port}; paths visitors/{uid}/issues. Judge emulator rules; not production.${storageNote}`,
  };
  return status;
}

export function getPersistenceStatus(): FirestorePersistenceStatus {
  if (mode === "visitor") {
    const authStatus = getVisitorAuthStatus();
    if (productionVisitor) {
      return {
        ...status,
        ready: Boolean(db) && authStatus.ready,
        usingEmulator: false,
        authUid: authStatus.uid,
        message: authStatus.ready ? status.message : authStatus.message,
      };
    }
    return {
      ...status,
      ready: status.usingEmulator && authStatus.ready && Boolean(db),
      authUid: authStatus.uid,
      message: authStatus.ready ? status.message : authStatus.message,
    };
  }
  return status;
}

export function getPersistenceMode(): PersistenceMode {
  return mode;
}

export function isProductionVisitorPersistence(): boolean {
  return productionVisitor;
}

/**
 * GATE 5.5E-A — production visitor access guard (fail closed).
 * Requires: visitor mode, a production (non-emulator) Firestore on the
 * fieldproof-hybrid project, production Anonymous Auth backend, and a ready UID.
 * Server-side authorization is still the deployed Security Rules.
 */
export function assertProductionVisitorAccess(): void {
  if (!productionVisitor) {
    throw new Error(
      "GATE 5.5E refused production persistence: production visitor mode is not configured.",
    );
  }
  if (mode !== "visitor") {
    throw new Error(
      "GATE 5.5E refused production persistence: legacy flat issues/ is forbidden in production.",
    );
  }
  if (!db) {
    throw new Error(
      status.message ||
        "GATE 5.5E refused production persistence: Firestore is not initialized.",
    );
  }
  if (emulatorConnected || status.usingEmulator || status.host || status.port) {
    throw new Error(
      "GATE 5.5E refused production persistence: emulator connections are forbidden in production.",
    );
  }
  assertProductionProjectId(String(db.app?.options?.projectId ?? ""));
  if (getVisitorAuthBackend() !== "production") {
    throw new Error(
      "GATE 5.5E refused production persistence: production Anonymous Auth is not configured.",
    );
  }
  const authStatus = getVisitorAuthStatus();
  if (!authStatus.ready || !authStatus.uid) {
    throw new Error(
      `GATE 5.5E refused production persistence: ${authStatus.message} Anonymous Auth is required.`,
    );
  }
}

/**
 * Fail closed access guard for every Firestore read/write.
 * PROD: production visitor guard (authenticated UID, no emulator, no legacy).
 * DEV: emulator-only (legacy founder emulator or isolated visitor emulators).
 */
export function assertPersistenceAccessAllowed(): void {
  if (productionVisitor) {
    assertProductionVisitorAccess();
    return;
  }
  assertEmulatorWritesAllowed();
}

/**
 * DEV emulator guard. Never satisfied by a production configuration:
 * production uses assertProductionVisitorAccess via assertPersistenceAccessAllowed.
 */
export function assertEmulatorWritesAllowed(): void {
  if (productionVisitor) {
    throw new Error(
      "GATE 5.5E refused emulator write path: production visitor persistence must use the production access guard.",
    );
  }
  if (
    !db ||
    !emulatorConnected ||
    !status.usingEmulator ||
    !status.host ||
    !status.port
  ) {
    const detail = status.message || "Firestore emulator configuration is absent or uncertain.";
    throw new Error(
      `GATE 4.8c refused write: ${detail} Emulator-only; production writes are disabled.`,
    );
  }
  if (mode === "visitor") {
    const authStatus = getVisitorAuthStatus();
    if (!authStatus.ready || !authStatus.uid) {
      throw new Error(
        `GATE 4.8c refused write: ${authStatus.message} Anonymous Auth is required; legacy flat writes are disabled in visitor mode.`,
      );
    }
  }
}

async function requireReadyContext(): Promise<{
  firestore: Firestore;
  uid: string | null;
}> {
  if (mode === "visitor") {
    await ensurePersistenceReady();
  }
  assertPersistenceAccessAllowed();
  if (!db) {
    throw new Error(
      "Firestore is not ready. Start the configured local Auth/Firestore emulators, or complete production visitor Auth.",
    );
  }
  if (mode === "visitor") {
    const uid = await ensureAnonymousVisitor();
    if (!uid) {
      throw new Error("GATE 5.5E refused persistence: authenticated visitor UID required.");
    }
    return { firestore: db, uid };
  }
  if (productionVisitor) {
    throw new Error(
      "GATE 5.5E refused persistence: legacy flat issues/ is forbidden in production.",
    );
  }
  return { firestore: db, uid: null };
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
 * Atomically persist a human lifecycle transition + audit event.
 * Visitor mode: visitors/{uid}/issues + lastAuditEventId protocol.
 */
export async function persistLifecycleTransition(
  request: PersistLifecycleRequest,
): Promise<PersistLifecycleTransitionResult> {
  let firestore: Firestore;
  let uid: string | null;
  try {
    ({ firestore, uid } = await requireReadyContext());
  } catch (err) {
    return {
      ok: false,
      code: "EMULATOR_REQUIRED",
      error:
        err instanceof Error
          ? err.message
          : "GATE 4.8c refused write: Firestore emulator is required.",
    };
  }

  const issueRef = issueDocRef(firestore, uid, request.issueId);
  const auditRef = auditDocRef(
    firestore,
    uid,
    request.issueId,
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

      transaction.update(issueRef, {
        status: evaluation.issue.status,
        blocker: evaluation.issue.blocker,
        updatedAt: evaluation.issue.updatedAt,
        lastAuditEventId: evaluation.auditEventId,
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
 * Atomically persist human responsible/readiness edits + audit.
 * Visitor mode speaks judge lastAuditEventId protocol.
 */
export async function persistIssueMetadataUpdate(
  request: PersistMetadataRequest,
): Promise<PersistIssueMetadataResult> {
  let firestore: Firestore;
  let uid: string | null;
  try {
    ({ firestore, uid } = await requireReadyContext());
  } catch (err) {
    return {
      ok: false,
      code: "EMULATOR_REQUIRED",
      error:
        err instanceof Error
          ? err.message
          : "GATE 4.8c refused write: Firestore emulator is required.",
    };
  }

  const issueRef = issueDocRef(firestore, uid, request.issueId);
  const auditRef = auditDocRef(
    firestore,
    uid,
    request.issueId,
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

      transaction.update(issueRef, {
        responsiblePerson: evaluation.issue.responsiblePerson,
        readinessCondition: evaluation.issue.readinessCondition,
        updatedAt: evaluation.issue.updatedAt,
        lastAuditEventId: evaluation.auditEventId,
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

/**
 * Persist a human-confirmed OPEN issue + issue_created audit.
 * Visitor mode: atomic batch, audit id == clientSubmissionId (== issueId).
 * Legacy: deterministic audit id for create (same protocol shape; open rules).
 */
export async function saveConfirmedOpenIssue(
  issue: ConfirmedOpenIssue,
  audit: IssueCreatedAuditEvent,
): Promise<ConfirmedOpenIssue> {
  const { firestore, uid } = await requireReadyContext();
  const issueRef = issueDocRef(firestore, uid, issue.id);
  const auditEventId = issue.clientSubmissionId;
  const auditRef = auditDocRef(firestore, uid, issue.id, auditEventId);

  if (issue.clientSubmissionId !== issue.id) {
    throw new Error(
      "GATE 4.8c refused create: clientSubmissionId must equal issue id for the judge audit protocol.",
    );
  }
  if (audit.clientSubmissionId !== issue.clientSubmissionId) {
    throw new Error(
      "GATE 4.8c refused create: audit.clientSubmissionId must match the issue.",
    );
  }
  if (!issue.humanConfirmed || issue.status !== "OPEN") {
    throw new Error(
      "GATE 4.8c refused create: only human-confirmed OPEN issues may be persisted.",
    );
  }

  const existing = await getDoc(issueRef);
  if (existing.exists()) {
    const data = existing.data() as ConfirmedOpenIssue;
    rememberLastIssueId(data.id);
    return data;
  }

  const payload = {
    ...issue,
    lastAuditEventId: auditEventId,
  };

  if (mode === "visitor") {
    const batch = writeBatch(firestore);
    batch.set(issueRef, payload);
    batch.set(auditRef, audit);
    await batch.commit();
  } else {
    // Legacy founder emulator: still atomic create+audit (no random addDoc).
    const batch = writeBatch(firestore);
    batch.set(issueRef, payload);
    batch.set(auditRef, audit);
    await batch.commit();
  }

  rememberLastIssueId(issue.id);
  return issue;
}

/**
 * GATE 5.4C — write photo evidence fields + matching audit after Storage upload attempt.
 * Never invents ready evidence. Refuses production writes via requireReadyContext.
 */
export async function persistPhotoEvidenceUpdate(args: {
  issueId: string;
  nextStatus: PhotoEvidenceStatus;
  storagePath: string | null;
  contentType: PhotoEvidenceMime | null;
  byteLength: number | null;
  uploadedAt: string | null;
  boundIssueId: string | null;
}): Promise<ConfirmedOpenIssue> {
  const { firestore, uid } = await requireReadyContext();
  if (mode !== "visitor" || !uid) {
    throw new Error(
      "GATE 5.4C refused photo reference write: visitor Auth UID required.",
    );
  }

  const issueRef = issueDocRef(firestore, uid, args.issueId);
  const existing = await getDoc(issueRef);
  if (!existing.exists()) {
    throw new Error("GATE 5.4C refused photo reference write: issue not found.");
  }
  const current = existing.data() as ConfirmedOpenIssue & {
    lastAuditEventId?: string | null;
  };
  const previousStatus = (current.photoEvidenceStatus ||
    "pending") as PhotoEvidenceStatus;
  if (previousStatus === args.nextStatus && args.nextStatus === "ready") {
    return current;
  }

  const nowIso = new Date().toISOString();
  const audit = buildPhotoEvidenceAudit({
    issueId: args.issueId,
    previousStatus,
    nextStatus: args.nextStatus,
    storagePath: args.storagePath,
    contentType: args.contentType,
    byteLength: args.byteLength,
    nowIso,
  });
  const nextIssue = applyPhotoEvidenceToIssue(current, {
    status: args.nextStatus,
    storagePath: args.storagePath,
    contentType: args.contentType,
    byteLength: args.byteLength,
    uploadedAt: args.uploadedAt,
    boundIssueId: args.boundIssueId,
    updatedAt: nowIso,
  });
  const auditRef = auditDocRef(firestore, uid, args.issueId, audit.clientRequestId);
  const batch = writeBatch(firestore);
  batch.set(issueRef, {
    ...nextIssue,
    lastAuditEventId: audit.clientRequestId,
  });
  batch.set(auditRef, audit);
  try {
    await batch.commit();
  } catch (err) {
    // Upload may have succeeded; mark as ref_write_failed for honest retry.
    throw err;
  }
  return nextIssue;
}

/**
 * After human Confirm: upload session bytes (visitor mode) and update Firestore reference.
 * Never triggers AI. Never substitutes demo images.
 */
export async function persistConfirmedIssuePhotoEvidence(args: {
  issue: ConfirmedOpenIssue;
  sessionBytes: Uint8Array | null;
}): Promise<{
  issue: ConfirmedOpenIssue;
  uploadAttempted: boolean;
  message: string;
}> {
  const decision = shouldAttemptPhotoUpload({
    persistenceMode: mode,
    imageProvenance: args.issue.imageProvenance,
    photoEvidenceStatus: args.issue.photoEvidenceStatus,
    hasSessionBytes: Boolean(args.sessionBytes && args.sessionBytes.byteLength > 0),
  });
  if (!decision.attempt) {
    return {
      issue: args.issue,
      uploadAttempted: false,
      message: decision.reason,
    };
  }

  const init = initializePhotoStorage();
  if (!init.ok) {
    try {
      const failed = await persistPhotoEvidenceUpdate({
        issueId: args.issue.id,
        nextStatus: "upload_failed",
        storagePath: null,
        contentType: null,
        byteLength: null,
        uploadedAt: null,
        boundIssueId: null,
      });
      return {
        issue: failed,
        uploadAttempted: true,
        message: init.error,
      };
    } catch {
      return {
        issue: { ...args.issue, photoEvidenceStatus: "upload_failed" },
        uploadAttempted: true,
        message: init.error,
      };
    }
  }

  const mime = args.issue.userImageMimeType || "image/jpeg";
  const uploaded = await uploadPhotoEvidenceObject({
    issueId: args.issue.id,
    contentType: mime,
    bytes: args.sessionBytes!,
    fileName: args.issue.userImageFileName || undefined,
  });

  if (!uploaded.ok) {
    try {
      const failed = await persistPhotoEvidenceUpdate({
        issueId: args.issue.id,
        nextStatus: "upload_failed",
        storagePath: null,
        contentType: null,
        byteLength: null,
        uploadedAt: null,
        boundIssueId: null,
      });
      return {
        issue: failed,
        uploadAttempted: true,
        message: uploaded.error || "Photo upload failed.",
      };
    } catch (err) {
      return {
        issue: { ...args.issue, photoEvidenceStatus: "upload_failed" },
        uploadAttempted: true,
        message: uploaded.error || formatPersistenceError(err),
      };
    }
  }

  try {
    const ready = await persistPhotoEvidenceUpdate({
      issueId: args.issue.id,
      nextStatus: "ready",
      storagePath: uploaded.storagePath,
      contentType: uploaded.contentType,
      byteLength: uploaded.byteLength,
      uploadedAt: uploaded.uploadedAt,
      boundIssueId: uploaded.boundIssueId,
    });
    return {
      issue: ready,
      uploadAttempted: true,
      message: "Worker photo stored in Firebase Storage and linked to this issue.",
    };
  } catch (err) {
    return {
      issue: {
        ...args.issue,
        photoEvidenceStatus: "ref_write_failed",
        photoStoragePath: uploaded.storagePath,
        photoContentType: uploaded.contentType,
        photoByteLength: uploaded.byteLength,
        photoUploadedAt: uploaded.uploadedAt,
        photoBoundIssueId: uploaded.boundIssueId,
      },
      uploadAttempted: true,
      message: `Photo uploaded but Firestore reference write failed: ${formatPersistenceError(err)}. Retry reference update.`,
    };
  }
}

export async function loadOpenIssueById(
  id: string,
): Promise<ConfirmedOpenIssue | null> {
  const { firestore, uid } = await requireReadyContext();
  const snap = await getDoc(issueDocRef(firestore, uid, id));
  if (!snap.exists()) {
    return null;
  }
  return snap.data() as ConfirmedOpenIssue;
}

/**
 * Read-only list of issues. Visitor mode lists ONLY the authenticated visitor.
 */
export async function listStoredIssues(): Promise<{
  issues: StoredIssue[];
  skippedInvalid: number;
}> {
  const { firestore, uid } = await requireReadyContext();
  const snap = await getDocs(issuesCollectionRef(firestore, uid));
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

export async function loadStoredIssueById(
  id: string,
): Promise<StoredIssue | null> {
  const { firestore, uid } = await requireReadyContext();
  const snap = await getDoc(issueDocRef(firestore, uid, id));
  if (!snap.exists()) {
    return null;
  }
  return normalizeStoredIssue(snap.data(), snap.id);
}

/**
 * Read-only audit history. Never writes.
 */
export async function listIssueAuditEvents(issueId: string): Promise<{
  events: StoredAuditEvent[];
  skippedInvalid: number;
}> {
  const { firestore, uid } = await requireReadyContext();
  const snap = await getDocs(auditCollectionRef(firestore, uid, issueId));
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
    if (productionVisitor) {
      return `${redacted} — Firebase is unreachable from this browser. Check the network connection and retry.`;
    }
    return `${redacted} — Start the configured local Firestore/Auth emulators and reload.`;
  }
  if (/permission|PERMISSION_DENIED|unauthorized/i.test(redacted)) {
    return `${redacted} — Rejected by Firebase Security Rules (visitor isolation / audit protocol / deny-all).`;
  }
  if (/GATE 5\.1 refused write|production writes are disabled/i.test(redacted)) {
    return `${redacted} — Production data plane is intentionally closed until the founder authorizes rules + write gate.`;
  }
  return redacted;
}

/** Test-only: reset module singletons between suites. */
export function resetIssuePersistenceForTests(): void {
  db = null;
  emulatorConnected = false;
  productionVisitor = false;
  mode = "legacy";
  status = {
    ready: false,
    usingEmulator: false,
    host: null,
    port: null,
    message: "Firestore not initialized.",
    mode: "legacy",
    authUid: null,
  };
}
