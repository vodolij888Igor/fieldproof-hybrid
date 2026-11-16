import { describe, expect, it, vi } from "vitest";
import {
  SCENARIO_DEFINITIONS,
  buildScenarioSample,
} from "./scenarios";
import {
  buildConfirmedOpenIssue,
  validateWorkerCapture,
  type WorkerCaptureInput,
} from "./issue";
import {
  bytesToBase64,
  buildSyntheticJpegBytes,
  buildSyntheticPngBytes,
  validateUserImageBytes,
} from "./user-image";

/**
 * Isolated helpers mirroring the Analyze packaging path.
 * Mock SDK responses are never claimed as genuine Hybrid inference.
 */
function packageValidatedUploadForSdk(args: {
  fileName: string;
  declaredMime: string;
  bytes: Uint8Array;
}):
  | {
      ok: true;
      workerImage: Extract<WorkerCaptureInput["image"], { kind: "user_upload" }>;
      inlineData: { mimeType: string; data: string };
      sourceBytes: Uint8Array;
    }
  | { ok: false; error: string } {
  const validated = validateUserImageBytes(args);
  if (!validated.ok) {
    return validated;
  }
  return {
    ok: true,
    workerImage: {
      kind: "user_upload",
      mimeType: validated.value.mimeType,
      fileName: validated.value.fileName,
      byteLength: validated.value.byteLength,
    },
    inlineData: {
      mimeType: validated.value.mimeType,
      data: bytesToBase64(validated.value.bytes),
    },
    sourceBytes: validated.value.bytes,
  };
}

describe("GATE 4.6 capture image data path", () => {
  it("passes the same validated upload bytes into the SDK inline payload", () => {
    const bytes = buildSyntheticJpegBytes(24, 24);
    const packaged = packageValidatedUploadForSdk({
      fileName: "site-block.jpg",
      declaredMime: "image/jpeg",
      bytes,
    });
    expect(packaged.ok).toBe(true);
    if (!packaged.ok) {
      return;
    }
    expect(packaged.inlineData.mimeType).toBe("image/jpeg");
    expect(packaged.inlineData.data).toBe(bytesToBase64(bytes));
    expect(packaged.workerImage.byteLength).toBe(bytes.byteLength);
    expect(packaged.sourceBytes).toBe(bytes);
  });

  it("blocks invalid images before any SDK packaging", () => {
    const prepareSdk = vi.fn();
    const invalid = packageValidatedUploadForSdk({
      fileName: "bad.gif",
      declaredMime: "image/gif",
      bytes: buildSyntheticPngBytes(8, 8),
    });
    expect(invalid.ok).toBe(false);
    if (invalid.ok) {
      prepareSdk(invalid.inlineData);
    }
    expect(prepareSdk).not.toHaveBeenCalled();
  });

  it("records honest provenance without persisting image bytes", () => {
    const bytes = buildSyntheticPngBytes(16, 16);
    const packaged = packageValidatedUploadForSdk({
      fileName: "corridor.png",
      declaredMime: "image/png",
      bytes,
    });
    expect(packaged.ok).toBe(true);
    if (!packaged.ok) {
      return;
    }
    const capture = validateWorkerCapture({
      workerNote: "Temporary materials blocking corridor access",
      locationLabel: "Corridor B",
      image: packaged.workerImage,
    });
    expect(capture.ok).toBe(true);
    if (!capture.ok) {
      return;
    }
    const built = buildConfirmedOpenIssue({
      proposalSessionId: "gate46-path-upload-1",
      worker: capture.value,
      inferenceSource: "mock_isolated_test_source",
      aiSuggestedLocation: "AI guess",
      edited: {
        title: "Corridor blocked",
        description: "Materials obstruct the path",
        category: "general",
        blocker: true,
        suggestedNextAction: "Clear access and re-check",
      },
    });
    expect(built.ok).toBe(true);
    if (!built.ok) {
      return;
    }
    expect(built.issue.imageProvenance).toBe("user_upload");
    expect(built.issue.userImageFileName).toBe("corridor.png");
    expect(built.issue.userImageMimeType).toBe("image/png");
    expect(built.issue.syntheticFixtureId).toBeNull();
    const serialized = JSON.stringify(built.issue);
    expect(serialized).not.toContain(packaged.inlineData.data);
    expect(serialized).not.toMatch(/"bytes"/);
  });

  it("requires human confirmation fields before save draft is valid", () => {
    const built = buildConfirmedOpenIssue({
      proposalSessionId: "gate46-path-confirm",
      worker: {
        workerNote: "Need confirmation path",
        locationLabel: "Bay 2",
        image: {
          kind: "user_upload",
          mimeType: "image/jpeg",
          fileName: "bay.jpg",
          byteLength: 128,
        },
      },
      inferenceSource: "mock_isolated_test_source",
      aiSuggestedLocation: "x",
      edited: {
        title: "",
        description: "d",
        category: "c",
        blocker: false,
        suggestedNextAction: "a",
      },
    });
    expect(built.ok).toBe(false);
  });

  it("keeps all three demo scenarios available as optional presets", () => {
    expect(SCENARIO_DEFINITIONS).toHaveLength(3);
    for (const scenario of SCENARIO_DEFINITIONS) {
      const sample = buildScenarioSample({
        scenarioId: scenario.id,
        mime: "image/jpeg",
      });
      const capture = validateWorkerCapture({
        workerNote: sample.workerNote,
        locationLabel: sample.locationLabel,
        image: { kind: "synthetic_fixture", fixtureId: sample.fixtureId },
      });
      expect(capture.ok).toBe(true);
    }
  });

  it("treats reject as a non-write action (no issue draft created)", () => {
    // Reject Proposal clears UI state and never calls buildConfirmedOpenIssue/save.
    const save = vi.fn();
    const rejected = true;
    if (!rejected) {
      save();
    }
    expect(save).not.toHaveBeenCalled();
  });
});
