import type { InlineDataPart } from "firebase/ai";
import { InferenceMode, getFirebaseServices } from "./firebase";
import { getFixtureInlinePart } from "./fixtures";
import { validateIssueJson } from "./issue-schema";
import { redactSensitive } from "./redact";
import { buildAnalyzePrompt } from "./domain/analyze-prompt";
import {
  classifyAnalyzeError,
  classifyCloudConsentRequired,
  classifyInvalidProposalFailure,
  mayAutoInvokeCloudAfterFailure,
  type AnalyzeErrorClassification,
  type AnalyzeErrorKind,
} from "./domain/analyze-error";
import {
  findForbiddenCompletionClaims,
  validateWorkerCapture,
  type AiIssueProposalView,
  type WorkerCaptureInput,
} from "./domain/issue";
import { bytesToBase64 } from "./domain/user-image";
import { CLOUD_CONSENT_REQUIRED_DETAIL, modeMayUseCloud } from "./domain/cloud-consent";

export { buildAnalyzePrompt } from "./domain/analyze-prompt";
export {
  classifyAnalyzeError,
  mayAutoInvokeCloudAfterFailure,
  AUTO_CLOUD_AFTER_ON_DEVICE_FAILURE,
  cloudRecoveryConsentText,
  captureSessionAfterAnalyzeFailure,
} from "./domain/analyze-error";

/** Session-only user image bytes for Analyze — never persisted. */
export interface AnalyzeImagePayload {
  /** Required when worker.image.kind === "user_upload". */
  userImageBytes?: Uint8Array;
}

/**
 * Hybrid Analyze mode selection.
 * - prefer_on_device: product default (SDK may cloud-fallback only when on-device unavailable).
 * - only_in_cloud: explicit founder/user-triggered cloud recovery (never auto after kErrorUnknown).
 */
export type AnalyzeModeChoice = "prefer_on_device" | "only_in_cloud";

export interface AnalyzeSuccess {
  ok: true;
  view: AiIssueProposalView;
}

export interface AnalyzeFailure {
  ok: false;
  error: string;
  elapsedMs: number;
  classification: AnalyzeErrorClassification;
  /** Echo of requested mode — never invents inferenceSource. */
  requestedMode: AnalyzeModeChoice;
}

export type AnalyzeResult = AnalyzeSuccess | AnalyzeFailure;

/** Exported for unit tests — production Analyze uses this same resolver. */
export async function resolveInlineImagePart(
  worker: WorkerCaptureInput,
  payload: AnalyzeImagePayload,
): Promise<InlineDataPart> {
  if (worker.image.kind === "synthetic_fixture") {
    return getFixtureInlinePart(worker.image.fixtureId);
  }
  const bytes = payload.userImageBytes;
  if (!bytes || bytes.byteLength === 0) {
    throw new Error("User upload selected but image bytes are missing from the session.");
  }
  if (bytes.byteLength !== worker.image.byteLength) {
    throw new Error("User upload byte length does not match the active capture session.");
  }
  return {
    inlineData: {
      mimeType: worker.image.mimeType,
      data: bytesToBase64(bytes),
    },
  };
}

function toInferenceMode(choice: AnalyzeModeChoice): InferenceMode {
  return choice === "only_in_cloud"
    ? InferenceMode.ONLY_IN_CLOUD
    : InferenceMode.PREFER_ON_DEVICE;
}

function failureFromClassification(
  classification: AnalyzeErrorClassification,
  elapsedMs: number,
  requestedMode: AnalyzeModeChoice,
): AnalyzeFailure {
  return {
    ok: false,
    error: classification.userMessage,
    elapsedMs,
    classification,
    requestedMode,
  };
}

/**
 * Run Hybrid Analyze. Cloud recovery must pass mode: "only_in_cloud" after explicit user consent.
 * This function never auto-switches to cloud after an on-device runtime error.
 *
 * GATE 6.2: both supported modes can be processed in the cloud (PREFER_ON_DEVICE
 * falls back to cloud automatically when no on-device model is available), so
 * callers must pass cloudConsent: true after the user accepted the disclosure.
 * Without it, nothing is sent and no model is created.
 */
export async function analyzeIssueWithHybridAi(
  input: WorkerCaptureInput,
  payload: AnalyzeImagePayload = {},
  options: { mode?: AnalyzeModeChoice; cloudConsent?: boolean } = {},
): Promise<AnalyzeResult> {
  const requestedMode: AnalyzeModeChoice = options.mode ?? "prefer_on_device";
  if (modeMayUseCloud(requestedMode) && options.cloudConsent !== true) {
    return failureFromClassification(
      classifyCloudConsentRequired(CLOUD_CONSENT_REQUIRED_DETAIL),
      0,
      requestedMode,
    );
  }
  const started = performance.now();
  const capture = validateWorkerCapture(input);
  if (!capture.ok) {
    const classification = classifyInvalidProposalFailure(capture.error);
    return failureFromClassification(classification, 0, requestedMode);
  }

  try {
    const { createModel } = getFirebaseServices();
    const imagePart = await resolveInlineImagePart(capture.value, payload);
    const inferenceMode = toInferenceMode(requestedMode);

    const model = createModel(inferenceMode, {
      multimodalImage: true,
      structuredIssueJson: true,
    });

    // Best-effort device init only for hybrid/on-device modes (user-gesture Analyze).
    if (requestedMode === "prefer_on_device") {
      try {
        await model.initializeDeviceModel(() => {
          /* progress intentionally unused in product slice */
        });
      } catch {
        // PREFER_ON_DEVICE may still fall back to cloud if on-device init fails / unavailable.
        // This is SDK availability fallback — not a post-kErrorUnknown automatic retry.
      }
    }

    const result = await model.generateContent([
      buildAnalyzePrompt(capture.value),
      imagePart,
    ]);
    const response = result.response;
    const inferenceSource =
      response.inferenceSource != null
        ? String(response.inferenceSource)
        : "";
    const rawResponseText = response.text();
    const validation = validateIssueJson(rawResponseText);
    const elapsedMs = Math.round(performance.now() - started);

    if (!validation.parsed || !validation.schemaValid || !validation.value) {
      return failureFromClassification(
        classifyInvalidProposalFailure(
          `Structured AI proposal invalid. missing=[${validation.missingFields.join(", ")}] types=[${validation.typeErrors.join(", ")}]`,
        ),
        elapsedMs,
        requestedMode,
      );
    }

    if (!inferenceSource) {
      return failureFromClassification(
        classifyInvalidProposalFailure(
          "SDK returned no inferenceSource. Treat as incomplete evidence; not saved.",
        ),
        elapsedMs,
        requestedMode,
      );
    }

    // Explicit cloud recovery must actually report in_cloud (reject inconsistent source).
    if (
      requestedMode === "only_in_cloud" &&
      inferenceSource.trim().toLowerCase() !== "in_cloud"
    ) {
      return failureFromClassification(
        classifyInvalidProposalFailure(
          `Cloud Analyze expected inferenceSource=in_cloud but SDK returned "${redactSensitive(inferenceSource)}". Not saved.`,
        ),
        elapsedMs,
        requestedMode,
      );
    }

    const forbidden = findForbiddenCompletionClaims(
      validation.value.title,
      validation.value.description,
      validation.value.category,
      validation.value.suggestedNextAction,
      validation.value.location,
    );
    if (forbidden) {
      return failureFromClassification(
        classifyInvalidProposalFailure(forbidden),
        elapsedMs,
        requestedMode,
      );
    }

    const view: AiIssueProposalView = {
      proposalSessionId: crypto.randomUUID(),
      inferenceSource,
      proposal: validation.value,
      aiSuggestedLocation: validation.value.location,
      rawResponseText,
      elapsedMs,
      worker: capture.value,
    };

    return { ok: true, view };
  } catch (err) {
    const classification = classifyAnalyzeError(err);
    // Hard policy assertion for callers/tests.
    if (mayAutoInvokeCloudAfterFailure(classification)) {
      throw new Error("Illegal auto cloud recovery policy violation.");
    }
    return failureFromClassification(
      classification,
      Math.round(performance.now() - started),
      requestedMode,
    );
  }
}

/** Test helper — exposed kinds for assertions without importing internals twice. */
export type { AnalyzeErrorKind };
