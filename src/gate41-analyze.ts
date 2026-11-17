import type { InlineDataPart } from "firebase/ai";
import { InferenceMode, getFirebaseServices } from "./firebase";
import { getFixtureInlinePart } from "./fixtures";
import { validateIssueJson } from "./issue-schema";
import { redactSensitive } from "./redact";
import { buildAnalyzePrompt } from "./domain/analyze-prompt";
import {
  findForbiddenCompletionClaims,
  validateWorkerCapture,
  type AiIssueProposalView,
  type WorkerCaptureInput,
} from "./domain/issue";
import { bytesToBase64 } from "./domain/user-image";

export { buildAnalyzePrompt } from "./domain/analyze-prompt";

/** Session-only user image bytes for Analyze — never persisted. */
export interface AnalyzeImagePayload {
  /** Required when worker.image.kind === "user_upload". */
  userImageBytes?: Uint8Array;
}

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

export async function analyzeIssueWithHybridAi(
  input: WorkerCaptureInput,
  payload: AnalyzeImagePayload = {},
): Promise<
  | { ok: true; view: AiIssueProposalView }
  | { ok: false; error: string; elapsedMs: number }
> {
  const started = performance.now();
  const capture = validateWorkerCapture(input);
  if (!capture.ok) {
    return { ok: false, error: capture.error, elapsedMs: 0 };
  }

  try {
    const { createModel } = getFirebaseServices();
    const imagePart = await resolveInlineImagePart(capture.value, payload);

    // Prefer on-device with documented cloud fallback.
    const model = createModel(InferenceMode.PREFER_ON_DEVICE, {
      multimodalImage: true,
      structuredIssueJson: true,
    });

    // Best-effort device init from the user gesture that triggered Analyze.
    try {
      await model.initializeDeviceModel(() => {
        /* progress intentionally unused in product slice */
      });
    } catch {
      // PREFER_ON_DEVICE may still fall back to cloud if on-device init fails.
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

    if (!validation.parsed || !validation.schemaValid || !validation.value) {
      return {
        ok: false,
        error: redactSensitive(
          `Structured AI proposal invalid. missing=[${validation.missingFields.join(", ")}] types=[${validation.typeErrors.join(", ")}]`,
        ),
        elapsedMs: Math.round(performance.now() - started),
      };
    }

    if (!inferenceSource) {
      return {
        ok: false,
        error:
          "SDK returned no inferenceSource. Treat as incomplete evidence; not saved.",
        elapsedMs: Math.round(performance.now() - started),
      };
    }

    const forbidden = findForbiddenCompletionClaims(
      validation.value.title,
      validation.value.description,
      validation.value.category,
      validation.value.suggestedNextAction,
      validation.value.location,
    );
    if (forbidden) {
      return {
        ok: false,
        error: forbidden,
        elapsedMs: Math.round(performance.now() - started),
      };
    }

    const view: AiIssueProposalView = {
      proposalSessionId: crypto.randomUUID(),
      inferenceSource,
      proposal: validation.value,
      aiSuggestedLocation: validation.value.location,
      rawResponseText,
      elapsedMs: Math.round(performance.now() - started),
      worker: capture.value,
    };

    return { ok: true, view };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: redactSensitive(message),
      elapsedMs: Math.round(performance.now() - started),
    };
  }
}
