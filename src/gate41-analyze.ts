import { InferenceMode, getFirebaseServices } from "./firebase";
import { getSyntheticJpegPart, getSyntheticPngPart } from "./fixtures";
import { validateIssueJson } from "./issue-schema";
import { redactSensitive } from "./redact";
import {
  findForbiddenCompletionClaims,
  mimeFromFixtureId,
  validateWorkerCapture,
  type AiIssueProposalView,
  type WorkerCaptureInput,
} from "./domain/issue";

function buildAnalyzePrompt(worker: WorkerCaptureInput): string {
  return [
    "You are assisting a construction field issue capture tool.",
    "Return ONLY a structured issue proposal JSON matching the schema.",
    "Treat every field as an unverified proposal requiring human review.",
    "Do NOT claim that work was completed, material was received, or safety was verified.",
    "The location field is an AI suggestion only; the worker location below is authoritative and will override it.",
    `Worker note: ${worker.workerNote}`,
    `Worker location (authoritative): ${worker.locationLabel}`,
    "Synthetic fixture: two pipe segments with a missing coupling (not a real jobsite photo).",
  ].join("\n");
}

export async function analyzeIssueWithHybridAi(
  input: WorkerCaptureInput,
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
    const mime = mimeFromFixtureId(capture.value.fixtureId);
    const imagePart =
      mime === "image/jpeg"
        ? await getSyntheticJpegPart()
        : await getSyntheticPngPart();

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
