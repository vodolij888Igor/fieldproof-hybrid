/**
 * GATE 5.4C — Firebase Storage client for visitor photo evidence (emulator-first).
 * Production Storage remains deny-all; this module refuses production writes.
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
import { getJudgeFirebaseApp, getVisitorAuthStatus } from "./visitor-auth";
import { redactSensitive } from "./redact";

const DEFAULT_STORAGE_EMULATOR_PORT = 9199;

let storage: FirebaseStorage | null = null;
let storageEmulatorConnected = false;
let productionStorageBlocked = false;

function readOptionalEnv(key: string): string {
  const value = import.meta.env[key];
  return typeof value === "string" ? value.trim() : "";
}

export function getPhotoStorageStatus(): {
  ready: boolean;
  usingEmulator: boolean;
  message: string;
} {
  if (productionStorageBlocked) {
    return {
      ready: false,
      usingEmulator: false,
      message:
        "Production Storage writes are refused while storage.rules remain deny-all.",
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

/**
 * Initialize Storage for visitor emulator mode only.
 * Legacy mode and production builds must not gain write capability here.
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

  if (import.meta.env.PROD && !import.meta.env.DEV) {
    productionStorageBlocked = true;
    storage = null;
    return {
      ok: false,
      error:
        "GATE 5.4C refused production Storage init: deployable storage.rules are deny-all.",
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
    try {
      connectStorageEmulator(storage, host, port);
      storageEmulatorConnected = true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!/already been|has already been/i.test(message)) {
        storage = null;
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

  if (!storage || !storageEmulatorConnected) {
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
  if (!storage) {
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
  if (!storage || !storageEmulatorConnected) {
    const init = initializePhotoStorage();
    if (!init.ok) {
      return { ok: false, error: init.error };
    }
  }
  if (!storage) {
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
