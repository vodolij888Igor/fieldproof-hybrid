import { describe, expect, it, vi } from "vitest";
import {
  resolveInlineImagePart,
  type AnalyzeImagePayload,
} from "../gate41-analyze";
import type { WorkerCaptureInput } from "./issue";
import {
  buildSyntheticJpegBytes,
  bytesToBase64,
} from "./user-image";

vi.mock("../fixtures", () => ({
  getFixtureInlinePart: vi.fn(async () => {
    throw new Error("getFixtureInlinePart must not run for user uploads");
  }),
}));

describe("resolveInlineImagePart user-upload path", () => {
  it("packages validated user bytes for Hybrid InlineDataPart without fixture substitution", async () => {
    const bytes = buildSyntheticJpegBytes(20, 20);
    const worker: WorkerCaptureInput = {
      workerNote: "Observed cracked fitting near valve",
      locationLabel: "Mechanical room A",
      image: {
        kind: "user_upload",
        mimeType: "image/jpeg",
        fileName: "fitting-check.jpg",
        byteLength: bytes.byteLength,
      },
    };
    const payload: AnalyzeImagePayload = { userImageBytes: bytes };
    const part = await resolveInlineImagePart(worker, payload);
    expect(part.inlineData.mimeType).toBe("image/jpeg");
    expect(part.inlineData.data).toBe(bytesToBase64(bytes));
  });

  it("rejects missing session bytes instead of falling back to a demo fixture", async () => {
    const worker: WorkerCaptureInput = {
      workerNote: "note",
      locationLabel: "loc",
      image: {
        kind: "user_upload",
        mimeType: "image/png",
        fileName: "x.png",
        byteLength: 120,
      },
    };
    await expect(resolveInlineImagePart(worker, {})).rejects.toThrow(
      /bytes are missing/i,
    );
  });

  it("rejects byte-length mismatch instead of substituting fixture bytes", async () => {
    const bytes = buildSyntheticJpegBytes(12, 12);
    const worker: WorkerCaptureInput = {
      workerNote: "note",
      locationLabel: "loc",
      image: {
        kind: "user_upload",
        mimeType: "image/jpeg",
        fileName: "y.jpg",
        byteLength: bytes.byteLength + 10,
      },
    };
    await expect(
      resolveInlineImagePart(worker, { userImageBytes: bytes }),
    ).rejects.toThrow(/byte length does not match/i);
  });
});
