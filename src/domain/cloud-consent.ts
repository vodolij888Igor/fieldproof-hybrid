/**
 * GATE 6.2 — Hybrid AI cloud-processing disclosure and consent (pure helpers).
 *
 * Firebase AI Logic hybrid inference in PREFER_ON_DEVICE mode uses the
 * on-device model when the browser provides one, and otherwise sends the
 * request to the cloud model automatically. ONLY_IN_CLOUD always uses cloud.
 * Both modes therefore require an explicit, informed user decision BEFORE the
 * first request. ONLY_ON_DEVICE never leaves the device.
 *
 * This module never fakes local inference and never rewrites inferenceSource:
 * the SDK's reported source is still shown on every proposal.
 */

export type CloudCapableMode =
  | "prefer_on_device"
  | "only_in_cloud"
  | "only_on_device"
  | "prefer_in_cloud";

/** True when a request in this mode may be processed by cloud AI. */
export function modeMayUseCloud(mode: CloudCapableMode): boolean {
  return mode !== "only_on_device";
}

export const HYBRID_ANALYZE_DISCLOSURE_TEXT =
  "Before your first Analyze\n\n" +
  "UnfiniTRA AI uses Firebase AI Logic hybrid inference. It tries the AI model built into this " +
  "browser first. If no on-device model is available, the selected photo, your note and the " +
  "location text are sent to Google's cloud AI (Gemini via Firebase AI Logic) for this request, " +
  "automatically. Usage charges may apply under the Firebase / Google AI plan.\n\n" +
  "The AI only drafts a proposal. It never certifies that work is complete or safe, and nothing " +
  "is saved until a person reviews and confirms it. Each proposal shows whether it ran on-device " +
  "or in the cloud.\n\n" +
  "Choose OK to allow cloud processing when needed for Analyze in this browser session, " +
  "or Cancel to stop. Nothing is sent if you cancel.";

export const HYBRID_ANALYZE_DECLINED_MESSAGE =
  "Analyze cancelled. Nothing was sent to AI. Your photo and description are still available.";

export const CLOUD_CONSENT_REQUIRED_DETAIL =
  "Cloud-capable Analyze refused: explicit cloud-processing consent was not given.";

let sessionHybridCloudConsent = false;

/** Session-only (in-memory) consent for cloud fallback during PREFER_ON_DEVICE Analyze. */
export function hasHybridCloudConsent(): boolean {
  return sessionHybridCloudConsent;
}

/**
 * Ask once per page session before the first cloud-capable Analyze.
 * Returns true only when the user explicitly accepted the disclosure.
 */
export function ensureHybridCloudConsent(confirmFn: (message: string) => boolean): boolean {
  if (sessionHybridCloudConsent) {
    return true;
  }
  const accepted = confirmFn(HYBRID_ANALYZE_DISCLOSURE_TEXT) === true;
  sessionHybridCloudConsent = accepted;
  return accepted;
}

/** Test-only reset. */
export function resetHybridCloudConsentForTests(): void {
  sessionHybridCloudConsent = false;
}

/** Diagnostics buttons that may invoke paid cloud inference. */
export const CLOUD_DIAGNOSTIC_CONFIRM_TEXT = (label: string): string =>
  `Run diagnostic "${label}"?\n\n` +
  "This diagnostic can call Google's cloud AI (Gemini via Firebase AI Logic) with a synthetic " +
  "prompt/image. Each run is a real, billable cloud request under the Firebase / Google AI plan. " +
  "It does not create or change any issue.\n\n" +
  "Continue only if you authorize one cloud diagnostic request now.";

/**
 * Per-click confirmation for a cloud-capable diagnostic. On-device-only
 * diagnostics never prompt. Never remembered — every cloud diagnostic asks.
 */
export function confirmDiagnosticRun(
  label: string,
  mode: CloudCapableMode,
  confirmFn: (message: string) => boolean,
): boolean {
  if (!modeMayUseCloud(mode)) {
    return true;
  }
  return confirmFn(CLOUD_DIAGNOSTIC_CONFIRM_TEXT(label)) === true;
}
