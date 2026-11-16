import type { WorkerCaptureInput } from "./issue";
import {
  getScenarioById,
  isGenericFixtureId,
  tryScenarioIdFromFixtureId,
} from "./scenarios";

/**
 * Trade-agnostic analyze prompt. Demo image hints are optional context only
 * and must never encode pipe-/trade-specific product rules.
 */
export function buildAnalyzePrompt(worker: WorkerCaptureInput): string {
  const lines = [
    "You are assisting FieldProof Hybrid, a trade-agnostic field work and exception control tool for construction and related field work.",
    "Support any relevant trade or general construction observation (for example electrical, HVAC, drywall, painting, roofing, plumbing, or general site work).",
    "Return ONLY a structured issue proposal JSON matching the schema.",
    "Treat every field as an unverified proposal requiring human review.",
    "Category and description are free-text — do not force a single trade taxonomy.",
    "Do NOT claim that work was completed, material was received, or safety was verified.",
    "Do NOT assert material delivery, physical inspection completion, completed installation, safety compliance, or verified closeout.",
    "The location field is an AI suggestion only; the worker location below is authoritative and will override it.",
    `Worker note: ${worker.workerNote}`,
    `Worker location (authoritative): ${worker.locationLabel}`,
  ];

  if (worker.image.kind === "user_upload") {
    lines.push(
      `Attached image is a worker-supplied ${worker.image.mimeType} file named "${worker.image.fileName}" (${worker.image.byteLength} bytes). It is not a synthetic demo fixture. Treat visual interpretation as an unverified proposal.`,
    );
  } else if (isGenericFixtureId(worker.image.fixtureId)) {
    lines.push(
      "Attached image is a generic synthetic field-observation placeholder (SYNTHETIC DEMO DATA), not a real jobsite photo. Rely primarily on the worker note.",
    );
  } else {
    const scenarioId = tryScenarioIdFromFixtureId(worker.image.fixtureId);
    if (scenarioId) {
      lines.push(getScenarioById(scenarioId).imageContextHint);
    }
  }

  return lines.join("\n");
}
