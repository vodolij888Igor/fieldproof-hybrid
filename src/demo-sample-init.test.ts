import { describe, expect, it } from "vitest";
import {
  DEMO_SAMPLE_IDS,
  DEMO_SAMPLE_INFERENCE_SOURCE,
  DEMO_SAMPLE_SPECS,
  isDemoSampleIssueId,
} from "./demo-sample-init";

describe("demo sample init contract", () => {
  it("covers exactly the three locked competition scenarios", () => {
    expect(DEMO_SAMPLE_SPECS).toHaveLength(3);
    expect(DEMO_SAMPLE_SPECS.map((s) => s.scenarioId).sort()).toEqual([
      "area-inaccessible",
      "damaged-fitting",
      "missing-pipe-coupling",
    ]);
  });

  it("uses stable deterministic document ids", () => {
    expect(new Set(DEMO_SAMPLE_SPECS.map((s) => s.id)).size).toBe(3);
    for (const spec of DEMO_SAMPLE_SPECS) {
      expect(spec.id.startsWith("demo-sample-")).toBe(true);
      expect(isDemoSampleIssueId(spec.id)).toBe(true);
    }
    expect(isDemoSampleIssueId("user-created-issue")).toBe(false);
  });

  it("never fabricates Hybrid SDK inference sources", () => {
    const marker = DEMO_SAMPLE_INFERENCE_SOURCE.toLowerCase();
    expect(marker).toContain("synthetic");
    expect(marker).toContain("not ai inference");
    expect(marker).not.toContain("on_device");
    expect(marker).not.toContain("in_cloud");
  });

  it("uses idempotent transition request ids per sample", () => {
    for (const spec of DEMO_SAMPLE_SPECS) {
      const ids = spec.transitions.map((t) => t.clientRequestId);
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) {
        expect(id.startsWith(spec.id)).toBe(true);
      }
    }
    expect(DEMO_SAMPLE_IDS.missingPipe).toBe("demo-sample-missing-pipe-coupling");
  });
});
