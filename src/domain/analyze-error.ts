/**
 * GATE 5.4B-R3 — sanitized Hybrid Analyze error classification.
 * Pure helpers. Never logs secrets. Never invents inferenceSource.
 */

import { redactSensitive } from "../redact";

export type AnalyzeErrorKind =
  | "on_device_runtime"
  | "app_check"
  | "quota"
  | "network"
  | "invalid_proposal"
  | "cloud_consent_required"
  | "other";

export interface AnalyzeErrorClassification {
  kind: AnalyzeErrorKind;
  /** Sanitized technical detail suitable for UI/tests (never tokens). */
  detail: string;
  /** Worker-facing English message. */
  userMessage: string;
  /** Manual Retry Analyze (same PREFER_ON_DEVICE path). */
  offerRetry: boolean;
  /**
   * Offer explicit Try Cloud AI (ONLY_IN_CLOUD) — never auto-invoked.
   * True only for classified on-device runtime failures.
   */
  offerCloudRecovery: boolean;
}

/** Product policy: never auto-invoke cloud after an on-device failure. */
export const AUTO_CLOUD_AFTER_ON_DEVICE_FAILURE = false;

export const ON_DEVICE_RUNTIME_USER_MESSAGE =
  "On-device AI could not complete this request. Your photo and description are still available.";

export const CLOUD_RECOVERY_CONSENT_TEXT =
  "Try Cloud AI?\n\n" +
  "Your photo and description will be sent to Google's cloud AI for this Analyze request. " +
  "Usage charges may apply under your Firebase / Google AI plan.\n\n" +
  "Continue only if you authorize one cloud Analyze now.";

function readErrorText(err: unknown): string {
  if (err instanceof Error) {
    const maybeCode = (err as unknown as { code?: unknown }).code;
    const code = typeof maybeCode === "string" ? maybeCode : "";
    const name = err.name || "";
    return `${name} ${code} ${err.message || ""}`.trim();
  }
  if (typeof err === "string") {
    return err;
  }
  try {
    return String(err);
  } catch {
    return "Unknown error";
  }
}

function includesAny(haystack: string, needles: readonly string[]): boolean {
  const lower = haystack.toLowerCase();
  return needles.some((n) => lower.includes(n.toLowerCase()));
}

/**
 * Classify an Analyze failure from SDK/browser exceptions or prior sanitized messages.
 * Conservative: only mark on_device_runtime when Chrome/on-device markers are present.
 */
export function classifyAnalyzeError(err: unknown): AnalyzeErrorClassification {
  const raw = readErrorText(err);
  const detail = redactSensitive(raw).slice(0, 400);

  if (
    includesAny(detail, [
      "app check",
      "appcheck",
      "app-check",
      "firebase app check token",
      "appcheck/fetch-status-error",
      "attest",
    ])
  ) {
    return {
      kind: "app_check",
      detail,
      userMessage:
        "Firebase App Check rejected this AI request. Register a localhost debug token for development, or use a build with valid App Check attestation. Security was not bypassed.",
      offerRetry: true,
      offerCloudRecovery: false,
    };
  }

  if (
    includesAny(detail, [
      "resource-exhausted",
      "resource_exhausted",
      "quota",
      "rate limit",
      "rate-limit",
      "too many requests",
      "429",
    ])
  ) {
    return {
      kind: "quota",
      detail,
      userMessage:
        "Cloud AI rate limit or quota was reached. Wait and try again later, or check Firebase AI Logic quotas. Your photo and description are still available.",
      offerRetry: true,
      offerCloudRecovery: false,
    };
  }

  if (
    includesAny(detail, [
      "failed to fetch",
      "networkerror",
      "network request failed",
      "err_network",
      "err_internet",
      "offline",
      "net::err_",
      "load failed",
    ])
  ) {
    return {
      kind: "network",
      detail,
      userMessage:
        "A network error interrupted Analyze. Check your connection, then retry. Your photo and description are still available.",
      offerRetry: true,
      offerCloudRecovery: false,
    };
  }

  // Chrome Prompt API / on-device execute failures (GATE 5.4B-R2).
  // Require explicit markers — do not treat generic "unknown" alone as Chrome.
  if (
    includesAny(detail, [
      "kerrorunknown",
      "k_error_unknown",
      "on-device model",
      "on_device",
      "languagemodel",
      "prompt api",
    ]) ||
    (includesAny(detail, ["unknownerror"]) &&
      includesAny(detail, ["kerror", "on-device", "on_device", "chrome ai"]))
  ) {
    return {
      kind: "on_device_runtime",
      detail,
      userMessage: ON_DEVICE_RUNTIME_USER_MESSAGE,
      offerRetry: true,
      offerCloudRecovery: true,
    };
  }

  return {
    kind: "other",
    detail: detail || "Unknown Analyze error",
    userMessage:
      "Analyze could not complete. Your photo and description are still available. You can retry when ready.",
    offerRetry: true,
    offerCloudRecovery: false,
  };
}

/** GATE 6.2 — cloud-capable Analyze attempted without explicit consent. Nothing was sent. */
export function classifyCloudConsentRequired(detail: string): AnalyzeErrorClassification {
  return {
    kind: "cloud_consent_required",
    detail: redactSensitive(detail).slice(0, 400),
    userMessage:
      "Analyze cancelled. Nothing was sent to AI. Your photo and description are still available.",
    offerRetry: true,
    offerCloudRecovery: false,
  };
}

export function classifyInvalidProposalFailure(message: string): AnalyzeErrorClassification {
  const detail = redactSensitive(message).slice(0, 400);
  return {
    kind: "invalid_proposal",
    detail,
    userMessage:
      "AI returned an incomplete or invalid proposal. Nothing was saved. Your photo and description are still available.",
    offerRetry: true,
    offerCloudRecovery: false,
  };
}

/** Explicit consent text shown before ONLY_IN_CLOUD recovery. */
export function cloudRecoveryConsentText(): string {
  return CLOUD_RECOVERY_CONSENT_TEXT;
}

/**
 * Policy check used by UI and tests: cloud recovery never auto-fires.
 */
export function mayAutoInvokeCloudAfterFailure(
  _classification: AnalyzeErrorClassification,
): boolean {
  return AUTO_CLOUD_AFTER_ON_DEVICE_FAILURE;
}

/**
 * Capture fields that must survive a failed Analyze (proposal may clear).
 */
export interface CaptureSessionSnapshot {
  note: string;
  location: string;
  hasImage: boolean;
  imageFileName: string | null;
}

export function captureSessionAfterAnalyzeFailure(
  before: CaptureSessionSnapshot,
): CaptureSessionSnapshot {
  // Failure must not wipe worker inputs or the selected image.
  return {
    note: before.note,
    location: before.location,
    hasImage: before.hasImage,
    imageFileName: before.imageFileName,
  };
}

/** Busy guard — concurrent / double-click Analyze must be rejected. */
export function canStartAnalyzeRequest(busy: boolean): boolean {
  return busy !== true;
}

/**
 * Cloud recovery is allowed only when the classified failure offers it
 * AND the user explicitly consented in the UI confirm dialog.
 */
export function authorizeCloudRecovery(args: {
  offerCloudRecovery: boolean;
  userConsented: boolean;
}): boolean {
  return args.offerCloudRecovery === true && args.userConsented === true;
}

/** Manual hybrid retry is never implied by failure alone — UI click required. */
export function authorizeManualHybridRetry(args: {
  offerRetry: boolean;
  userClickedRetry: boolean;
}): boolean {
  return args.offerRetry === true && args.userClickedRetry === true;
}
