import type { GenerativeModel } from "firebase/ai";
import { InferenceMode, getFirebaseServices } from "./firebase";

export const SYNTHETIC_PROMPT =
  "Explain in one short sentence why a missing pipe coupling prevents installation from being completed.";

export interface InferenceTestResult {
  ok: boolean;
  requestedMode: string;
  inferenceSource: string | null;
  responseText: string | null;
  elapsedMs: number;
  error: string | null;
}

export interface DeviceModelInitResult {
  ok: boolean;
  elapsedMs: number;
  finalProgressPercent: number | null;
  error: string | null;
}

/** Redact secrets / tokens that may appear in SDK or network error strings. */
export function redactSensitive(message: string): string {
  return message
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, "Bearer [REDACTED]")
    .replace(
      /AppCheck debug token:\s*"[^"]+"/gi,
      'AppCheck debug token: "[REDACTED]"',
    )
    .replace(
      /AIza[0-9A-Za-z\-_]{20,}/g,
      "[REDACTED_API_KEY]",
    )
    .replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      "[REDACTED_UUID]",
    );
}

function modeLabel(mode: InferenceMode): string {
  switch (mode) {
    case InferenceMode.ONLY_ON_DEVICE:
      return "ONLY_ON_DEVICE";
    case InferenceMode.ONLY_IN_CLOUD:
      return "ONLY_IN_CLOUD";
    case InferenceMode.PREFER_ON_DEVICE:
      return "PREFER_ON_DEVICE";
    case InferenceMode.PREFER_IN_CLOUD:
      return "PREFER_IN_CLOUD";
    default:
      return String(mode);
  }
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) {
    return redactSensitive(err.message || err.name || "Unknown error");
  }
  return redactSensitive(String(err));
}

/**
 * Must be invoked from a real user gesture (button click) before on-device
 * generateContent calls, per Firebase Hybrid Inference + Chrome Prompt API rules.
 */
export async function initializeDeviceModelWithProgress(
  onProgress: (percent: number) => void,
): Promise<DeviceModelInitResult> {
  const started = performance.now();
  let finalProgressPercent: number | null = null;

  try {
    const { createModel } = getFirebaseServices();
    // Mode is required to construct a GenerativeModel; initializeDeviceModel
    // prepares the on-device model for subsequent hybrid / on-device requests.
    const model = createModel(InferenceMode.PREFER_ON_DEVICE);

    await model.initializeDeviceModel((fraction) => {
      const percent = Math.round(fraction * 10000) / 100;
      finalProgressPercent = percent;
      onProgress(percent);
    });

    return {
      ok: true,
      elapsedMs: Math.round(performance.now() - started),
      finalProgressPercent,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      elapsedMs: Math.round(performance.now() - started),
      finalProgressPercent,
      error: errorMessage(err),
    };
  }
}

export async function runInferenceTest(
  mode: InferenceMode,
): Promise<InferenceTestResult> {
  const requestedMode = modeLabel(mode);
  const started = performance.now();

  try {
    const { createModel } = getFirebaseServices();
    const model: GenerativeModel = createModel(mode);
    const result = await model.generateContent(SYNTHETIC_PROMPT);
    const response = result.response;
    const inferenceSource =
      response.inferenceSource != null
        ? String(response.inferenceSource)
        : null;
    const responseText = response.text();

    return {
      ok: true,
      requestedMode,
      inferenceSource,
      responseText,
      elapsedMs: Math.round(performance.now() - started),
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      requestedMode,
      inferenceSource: null,
      responseText: null,
      elapsedMs: Math.round(performance.now() - started),
      error: errorMessage(err),
    };
  }
}
