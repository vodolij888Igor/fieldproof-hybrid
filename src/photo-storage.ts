/**
 * GATE 5.4C / 5.5E-A — Firebase Storage client for visitor photo evidence.
 *
 * DEV: isolated Storage emulator on the demo- judge app only.
 * PROD: getStorage() on the verified fieldproof-hybrid primary app, never an
 *   emulator, only after production Anonymous Auth. Object access is authorized
 *   server-side by deployed Storage Security Rules (deny-all rejects everything);
 *   failures are reported honestly and never replaced by synthetic photos.
 */

import {
  connectStorageEmulator,
  getDownloadURL,
  getStorage,
  ref,
  uploadBytes,
  type FirebaseStorage,
} from "firebase/storage";
import type { FirebaseApp } from "firebase/app";
import {
  assertPhotoPathBoundToIssue,
  buildVisitorPhotoStoragePath,
  validatePhotoBytesForStorage,
  type PhotoEvidenceMime,
  type PhotoEvidenceStatus,
} from "./domain/photo-evidence";
import { detectImageMimeFromSignature } from "./domain/user-image";
import {
  getJudgeFirebaseApp,
  getVisitorAuthBackend,
  getVisitorAuthStatus,
} from "./visitor-auth";
import { isViteProductionBuild } from "./persistence-mode";
import { assertProductionProjectId } from "./production-config";
import { redactSensitive } from "./redact";

const DEFAULT_STORAGE_EMULATOR_PORT = 9199;

let storage: FirebaseStorage | null = null;
let storageEmulatorConnected = false;
/** "emulator" = isolated DEV judge Storage; "production" = real bucket, no emulator. */
let storageBackend: "emulator" | "production" | null = null;
let productionStorageError: string | null = null;

function isStorageReady(): boolean {
  if (!storage) {
    return false;
  }
  if (storageBackend === "production") {
    return !storageEmulatorConnected;
  }
  return storageBackend === "emulator" && storageEmulatorConnected;
}

function readOptionalEnv(key: string): string {
  const value = import.meta.env[key];
  return typeof value === "string" ? value.trim() : "";
}

export function getPhotoStorageStatus(): {
  ready: boolean;
  usingEmulator: boolean;
  message: string;
} {
  if (productionStorageError) {
    return { ready: false, usingEmulator: false, message: productionStorageError };
  }
  if (storage && storageBackend === "production") {
    return {
      ready: isStorageReady(),
      usingEmulator: false,
      message:
        "Production Storage configured (visitor-scoped paths; access enforced by deployed Storage Security Rules).",
    };
  }
  if (!storage) {
    return {
      ready: false,
      usingEmulator: false,
      message: "Firebase Storage is not initialized for photo evidence.",
    };
  }
  return {
    ready: storageEmulatorConnected,
    usingEmulator: storageEmulatorConnected,
    message: storageEmulatorConnected
      ? "Visitor Storage emulator connected."
      : "Storage instance present without emulator (writes not authorized).",
  };
}

function failProductionStorage(error: string): { ok: false; error: string } {
  storage = null;
  storageBackend = null;
  storageEmulatorConnected = false;
  productionStorageError = error;
  return { ok: false, error };
}

/**
 * GATE 5.5E-A — production Storage on the verified primary Firebase app.
 * Never calls connectStorageEmulator. Fails closed on any emulator hint.
 */
function initializeProductionPhotoStorage(options?: {
  app?: FirebaseApp;
  host?: string;
  port?: number;
}): { ok: true } | { ok: false; error: string } {
  if (storage && storageBackend === "production" && !storageEmulatorConnected) {
    return { ok: true };
  }
  if (options?.host || options?.port) {
    return failProductionStorage(
      "GATE 5.5E refused production Storage: emulator host/port overrides are forbidden in production.",
    );
  }
  if (
    readOptionalEnv("VITE_STORAGE_EMULATOR_HOST") ||
    readOptionalEnv("VITE_STORAGE_EMULATOR_PORT")
  ) {
    return failProductionStorage(
      "GATE 5.5E refused production Storage: VITE_STORAGE_EMULATOR_HOST/PORT must be empty in production builds.",
    );
  }
  if (getVisitorAuthBackend() !== "production") {
    return failProductionStorage(
      "GATE 5.5E refused production Storage: production Anonymous Auth is not configured.",
    );
  }
  const primaryApp = getJudgeFirebaseApp();
  const app = options?.app ?? primaryApp;
  if (!app || (primaryApp && app !== primaryApp)) {
    return failProductionStorage(
      "GATE 5.5E refused production Storage: only the verified primary Firebase app may be used.",
    );
  }
  try {
    assertProductionProjectId(String(app.options?.projectId ?? ""));
  } catch (err) {
    return failProductionStorage(err instanceof Error ? err.message : String(err));
  }
  if (!String(app.options?.storageBucket ?? "").trim()) {
    return failProductionStorage(
      "GATE 5.5E refused production Storage: storageBucket is missing from the Firebase config.",
    );
  }
  try {
    storage = getStorage(app);
    storageBackend = "production";
    storageEmulatorConnected = false;
    productionStorageError = null;
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return failProductionStorage(redactSensitive(message));
  }
}

/**
 * Initialize Storage for visitor photo evidence.
 * PROD: production branch only (no emulator). DEV: isolated Storage emulator.
 * Legacy mode (no Auth UID) never gains Storage capability.
 */
export function initializePhotoStorage(options?: {
  app?: FirebaseApp;
  host?: string;
  port?: number;
  /** Caller must pass visitor mode; legacy has no Auth UID for secure paths. */
  requireVisitorAuth?: boolean;
}): { ok: true } | { ok: false; error: string } {
  if (options?.requireVisitorAuth !== false) {
    const auth = getVisitorAuthStatus();
    if (!auth.uid && !getJudgeFirebaseApp()) {
      return {
        ok: false,
        error:
          "Secure photo Storage requires visitor Anonymous Auth mode (legacy has no Auth UID).",
      };
    }
  }

  if (isViteProductionBuild()) {
    return initializeProductionPhotoStorage(options);
  }

  if (getVisitorAuthBackend() === "production") {
    return {
      ok: false,
      error:
        "GATE 5.5E refused Storage emulator init: production visitor Auth is configured.",
    };
  }

  const app = options?.app ?? getJudgeFirebaseApp();
  if (!app) {
    return { ok: false, error: "Judge Firebase app required for Storage emulator." };
  }

  const host =
    options?.host ||
    readOptionalEnv("VITE_STORAGE_EMULATOR_HOST") ||
    "127.0.0.1";
  const port = Number(
    options?.port ||
      readOptionalEnv("VITE_STORAGE_EMULATOR_PORT") ||
      String(DEFAULT_STORAGE_EMULATOR_PORT),
  );

  try {
    storage = getStorage(app);
    storageBackend = "emulator";
    try {
      connectStorageEmulator(storage, host, port);
      storageEmulatorConnected = true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!/already been|has already been/i.test(message)) {
        storage = null;
        storageBackend = null;
        return {
          ok: false,
          error: redactSensitive(
            `Failed to connect Storage emulator at ${host}:${port}. ${message}`,
          ),
        };
      }
      storageEmulatorConnected = true;
    }
    return { ok: true };
  } catch (err) {
    storage = null;
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: redactSensitive(message) };
  }
}

export interface UploadPhotoEvidenceResult {
  ok: boolean;
  status: PhotoEvidenceStatus;
  storagePath: string | null;
  contentType: PhotoEvidenceMime | null;
  byteLength: number | null;
  uploadedAt: string | null;
  boundIssueId: string | null;
  error: string | null;
}

/**
 * Upload exact user JPEG/PNG bytes to the issue-bound Storage path.
 * Does not write Firestore. Caller must update the issue reference.
 */
export async function uploadPhotoEvidenceObject(args: {
  issueId: string;
  contentType: string;
  bytes: Uint8Array;
  fileName?: string;
}): Promise<UploadPhotoEvidenceResult> {
  const auth = getVisitorAuthStatus();
  if (!auth.ready || !auth.uid) {
    return {
      ok: false,
      status: "upload_failed",
      storagePath: null,
      contentType: null,
      byteLength: null,
      uploadedAt: null,
      boundIssueId: null,
      error: "Anonymous visitor Auth UID required for photo Storage upload.",
    };
  }

  const validated = validatePhotoBytesForStorage({
    contentType: args.contentType,
    byteLength: args.bytes.byteLength,
  });
  if (!validated.ok) {
    return {
      ok: false,
      status: "upload_failed",
      storagePath: null,
      contentType: null,
      byteLength: null,
      uploadedAt: null,
      boundIssueId: null,
      error: validated.error,
    };
  }

  const signatureMime = detectImageMimeFromSignature(args.bytes);
  if (signatureMime !== validated.contentType) {
    return {
      ok: false,
      status: "upload_failed",
      storagePath: null,
      contentType: null,
      byteLength: null,
      uploadedAt: null,
      boundIssueId: null,
      error: signatureMime
        ? "Photo bytes do not match the declared JPEG/PNG type; not uploaded."
        : "Photo bytes are not a readable JPEG or PNG signature; not uploaded.",
    };
  }

  if (!isStorageReady()) {
    const init = initializePhotoStorage();
    if (!init.ok) {
      return {
        ok: false,
        status: "upload_failed",
        storagePath: null,
        contentType: null,
        byteLength: null,
        uploadedAt: null,
        boundIssueId: null,
        error: init.error,
      };
    }
  }
  if (!storage || !isStorageReady()) {
    return {
      ok: false,
      status: "upload_failed",
      storagePath: null,
      contentType: null,
      byteLength: null,
      uploadedAt: null,
      boundIssueId: null,
      error: "Storage is not ready.",
    };
  }

  const path = buildVisitorPhotoStoragePath({
    uid: auth.uid,
    issueId: args.issueId,
    contentType: validated.contentType,
  });
  const bind = assertPhotoPathBoundToIssue(path, args.issueId, auth.uid);
  if (!bind.ok) {
    return {
      ok: false,
      status: "upload_failed",
      storagePath: null,
      contentType: null,
      byteLength: null,
      uploadedAt: null,
      boundIssueId: null,
      error: bind.error,
    };
  }

  try {
    const objectRef = ref(storage, path);
    const body = args.bytes.buffer.slice(
      args.bytes.byteOffset,
      args.bytes.byteOffset + args.bytes.byteLength,
    ) as ArrayBuffer;
    await uploadBytes(objectRef, body, {
      contentType: validated.contentType,
      customMetadata: {
        issueId: args.issueId,
        originalFileName: (args.fileName || "").slice(0, 180),
        boundIssueId: args.issueId,
      },
    });
    return {
      ok: true,
      status: "ready",
      storagePath: path,
      contentType: validated.contentType,
      byteLength: args.bytes.byteLength,
      uploadedAt: new Date().toISOString(),
      boundIssueId: args.issueId,
      error: null,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      status: "upload_failed",
      storagePath: null,
      contentType: null,
      byteLength: null,
      uploadedAt: null,
      boundIssueId: null,
      error: redactSensitive(message),
    };
  }
}

/**
 * Resolve a short-lived download URL for an issue-bound Storage object.
 * Refuses cross-issue paths.
 */
export async function resolvePhotoEvidenceDownloadUrl(args: {
  issueId: string;
  storagePath: string;
}): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const auth = getVisitorAuthStatus();
  if (!auth.ready || !auth.uid) {
    return { ok: false, error: "Visitor Auth required to read photo evidence." };
  }
  const bind = assertPhotoPathBoundToIssue(
    args.storagePath,
    args.issueId,
    auth.uid,
  );
  if (!bind.ok) {
    return { ok: false, error: bind.error };
  }
  if (!isStorageReady()) {
    const init = initializePhotoStorage();
    if (!init.ok) {
      return { ok: false, error: init.error };
    }
  }
  if (!storage || !isStorageReady()) {
    return { ok: false, error: "Storage is not ready." };
  }
  try {
    const url = await getDownloadURL(ref(storage, args.storagePath));
    return { ok: true, url };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: redactSensitive(message) };
  }
}

/** Test-only: reset module singletons between suites. */
export function resetPhotoStorageForTests(): void {
  storage = null;
  storageEmulatorConnected = false;
  storageBackend = null;
  productionStorageError = null;
}
