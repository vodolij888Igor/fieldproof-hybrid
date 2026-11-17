import { describe, expect, it } from "vitest";
import {
  TEST_PROPOSAL_INFERENCE_SOURCE,
  redactUidFingerprint,
} from "./e2e-test-proposal";

describe("GATE 4.8d test-only proposal helpers", () => {
  it("uses a non-SDK inferenceSource marker", () => {
    expect(TEST_PROPOSAL_INFERENCE_SOURCE).toContain("NOT AI INFERENCE");
    expect(TEST_PROPOSAL_INFERENCE_SOURCE.toLowerCase()).not.toContain("on_device");
    expect(TEST_PROPOSAL_INFERENCE_SOURCE.toLowerCase()).not.toContain("in_cloud");
  });

  it("redacts UID fingerprints", () => {
    expect(redactUidFingerprint("abcdefghijklmnop")).toBe("uid:abcd…mnop");
    expect(redactUidFingerprint("short")).toBe("uid:***");
  });
});
