import type { GenerativeModel, InlineDataPart, Part } from "firebase/ai";
import {
  InferenceMode,
  getFirebaseServices,
  type CreateModelOptions,
} from "./firebase";
import { getSyntheticJpegPart, getSyntheticPngPart } from "./fixtures";
import {
  validateIssueJson,
  type IssueJsonValidation,
} from "./issue-schema";

export const SYNTHETIC_PROMPT =
  "Explain in one short sentence why a missing pipe coupling prevents installation from being completed.";

export const IMAGE_PROMPT =
  "This is a synthetic technical diagram of two pipe segments with a missing coupling. In one short sentence, identify the installation blocker shown. Treat the answer as an unverified proposal.";

export const STRUCTURED_TEXT_PROMPT =
  "Propose a construction installation issue as JSON for a missing pipe coupling between two pipe segments. Fill title, description, category, location, blocker, suggestedNextAction, and requiresHumanReview. Treat every field as an unverified proposal.";

export const STRUCTURED_IMAGE_PROMPT =
  "Inspect this synthetic diagram of two pipe segments with a missing coupling. Return a structured issue proposal as JSON with title, description, category, location, blocker, suggestedNextAction, and requiresHumanReview. Treat every field as an unverified proposal.";

export interface InferenceTestResult {
  ok: boolean;
  requestedMode: string;
  inferenceSource: string | null;
  responseText: string | null;
  elapsedMs: number;
  error: string | null;
  gate?: string;
  imageMimeType?: string | null;
  structured?: boolean;
  jsonValidation?: IssueJsonValidation | null;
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

function failureResult(
  mode: InferenceMode,
  started: number,
  err: unknown,
  extras: Partial<InferenceTestResult> = {},
): InferenceTestResult {
  return {
    ok: false,
    requestedMode: modeLabel(mode),
    inferenceSource: null,
    responseText: null,
    elapsedMs: Math.round(performance.now() - started),
    error: errorMessage(err),
    jsonValidation: null,
    ...extras,
  };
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

/** GATE 1 — text-only hybrid inference (unchanged behavior). */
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
      gate: "GATE1",
      structured: false,
      jsonValidation: null,
    };
  } catch (err) {
    return failureResult(mode, started, err, {
      gate: "GATE1",
      structured: false,
    });
  }
}

async function runGenerateContentTest(params: {
  mode: InferenceMode;
  modelOptions: CreateModelOptions;
  parts: Array<string | Part>;
  gate: string;
  imageMimeType?: string | null;
  structured: boolean;
}): Promise<InferenceTestResult> {
  const started = performance.now();
  const extras: Partial<InferenceTestResult> = {
    gate: params.gate,
    imageMimeType: params.imageMimeType ?? null,
    structured: params.structured,
  };

  try {
    const { createModel } = getFirebaseServices();
    const model = createModel(params.mode, params.modelOptions);
    const result = await model.generateContent(params.parts);
    const response = result.response;
    const inferenceSource =
      response.inferenceSource != null
        ? String(response.inferenceSource)
        : null;
    const responseText = response.text();
    const jsonValidation = params.structured
      ? validateIssueJson(responseText)
      : null;

    // Structured tests require parse + required-field validity for ok=true.
    const ok = params.structured
      ? jsonValidation?.parsed === true && jsonValidation.schemaValid
      : true;

    return {
      ok,
      requestedMode: modeLabel(params.mode),
      inferenceSource,
      responseText,
      elapsedMs: Math.round(performance.now() - started),
      error: ok
        ? null
        : redactSensitive(
            `Structured output invalid. missing=[${jsonValidation?.missingFields.join(", ") ?? ""}] types=[${jsonValidation?.typeErrors.join(", ") ?? ""}]`,
          ),
      jsonValidation,
      ...extras,
    };
  } catch (err) {
    return failureResult(params.mode, started, err, extras);
  }
}

/** GATE 2 — JPEG/PNG multimodal via Firebase Hybrid SDK. */
export async function runImageInferenceTest(
  mode: InferenceMode,
  mime: "image/jpeg" | "image/png",
): Promise<InferenceTestResult> {
  const started = performance.now();
  try {
    const imagePart: InlineDataPart =
      mime === "image/jpeg"
        ? await getSyntheticJpegPart()
        : await getSyntheticPngPart();

    return runGenerateContentTest({
      mode,
      modelOptions: { multimodalImage: true },
      parts: [IMAGE_PROMPT, imagePart],
      gate: "GATE2-image",
      imageMimeType: mime,
      structured: false,
    });
  } catch (err) {
    return failureResult(mode, started, err, {
      gate: "GATE2-image",
      imageMimeType: mime,
      structured: false,
    });
  }
}

/** GATE 2 — structured issue JSON (text-only). */
export async function runStructuredJsonTest(
  mode: InferenceMode,
): Promise<InferenceTestResult> {
  return runGenerateContentTest({
    mode,
    modelOptions: { structuredIssueJson: true },
    parts: [STRUCTURED_TEXT_PROMPT],
    gate: "GATE2-structured",
    structured: true,
  });
}

/** GATE 2 — combined JPEG + structured JSON (feasibility probe). */
export async function runCombinedJpegStructuredTest(
  mode: InferenceMode,
): Promise<InferenceTestResult> {
  const started = performance.now();
  try {
    const imagePart = await getSyntheticJpegPart();
    return runGenerateContentTest({
      mode,
      modelOptions: {
        multimodalImage: true,
        structuredIssueJson: true,
      },
      parts: [STRUCTURED_IMAGE_PROMPT, imagePart],
      gate: "GATE2-combined",
      imageMimeType: "image/jpeg",
      structured: true,
    });
  } catch (err) {
    return failureResult(mode, started, err, {
      gate: "GATE2-combined",
      imageMimeType: "image/jpeg",
      structured: true,
    });
  }
}
