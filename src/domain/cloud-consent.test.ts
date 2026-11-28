import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLOUD_DIAGNOSTIC_CONFIRM_TEXT,
  HYBRID_ANALYZE_DISCLOSURE_TEXT,
  confirmDiagnosticRun,
  ensureHybridCloudConsent,
  hasHybridCloudConsent,
  modeMayUseCloud,
  resetHybridCloudConsentForTests,
} from "./cloud-consent";

describe("GATE 6.2 hybrid cloud consent", () => {
  beforeEach(() => resetHybridCloudConsentForTests());

  it("treats PREFER_ON_DEVICE and ONLY_IN_CLOUD as cloud-capable", () => {
    expect(modeMayUseCloud("prefer_on_device")).toBe(true);
    expect(modeMayUseCloud("only_in_cloud")).toBe(true);
    expect(modeMayUseCloud("prefer_in_cloud")).toBe(true);
    expect(modeMayUseCloud("only_on_device")).toBe(false);
  });

  it("disclosure names photo, note, cloud, charges and human review", () => {
    expect(HYBRID_ANALYZE_DISCLOSURE_TEXT).toMatch(/photo/);
    expect(HYBRID_ANALYZE_DISCLOSURE_TEXT).toMatch(/note/);
    expect(HYBRID_ANALYZE_DISCLOSURE_TEXT).toMatch(/cloud AI/);
    expect(HYBRID_ANALYZE_DISCLOSURE_TEXT).toMatch(/charges may apply/i);
    expect(HYBRID_ANALYZE_DISCLOSURE_TEXT).toMatch(/never certifies/);
    expect(HYBRID_ANALYZE_DISCLOSURE_TEXT).toMatch(/reviews and confirms/);
  });

  it("asks once before the first Analyze and remembers only acceptance", () => {
    const decline = vi.fn(() => false);
    expect(ensureHybridCloudConsent(decline)).toBe(false);
    expect(hasHybridCloudConsent()).toBe(false);
    expect(decline).toHaveBeenCalledWith(HYBRID_ANALYZE_DISCLOSURE_TEXT);

    const accept = vi.fn(() => true);
    expect(ensureHybridCloudConsent(accept)).toBe(true);
    expect(ensureHybridCloudConsent(accept)).toBe(true);
    expect(accept).toHaveBeenCalledTimes(1);
  });

  it("cloud diagnostics confirm on every click; on-device diagnostics never prompt", () => {
    const confirm = vi.fn(() => true);
    expect(confirmDiagnosticRun("C. ONLY_IN_CLOUD", "only_in_cloud", confirm)).toBe(true);
    expect(confirmDiagnosticRun("C. ONLY_IN_CLOUD", "only_in_cloud", confirm)).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(confirm).toHaveBeenCalledWith(CLOUD_DIAGNOSTIC_CONFIRM_TEXT("C. ONLY_IN_CLOUD"));

    const never = vi.fn(() => false);
    expect(confirmDiagnosticRun("B. ONLY_ON_DEVICE", "only_on_device", never)).toBe(true);
    expect(never).not.toHaveBeenCalled();
    expect(confirmDiagnosticRun("K. Combined", "only_in_cloud", () => false)).toBe(false);
    expect(confirmDiagnosticRun("D. PREFER_ON_DEVICE", "prefer_on_device", () => false)).toBe(false);
  });

  it("main.ts gates C, D, G, I, K through the confirmation with their real modes", () => {
    const main = readFileSync(resolve(import.meta.dirname, "..", "main.ts"), "utf8");
    expect(main).toMatch(/confirmDiagnosticRun\(label, diagnosticModeKey\(mode\)/);
    for (const label of [
      '"C. ONLY_IN_CLOUD", InferenceMode.ONLY_IN_CLOUD',
      '"D. PREFER_ON_DEVICE", InferenceMode.PREFER_ON_DEVICE',
      '"G. JPEG ONLY_IN_CLOUD", InferenceMode.ONLY_IN_CLOUD',
      '"I. Structured JSON ONLY_IN_CLOUD", InferenceMode.ONLY_IN_CLOUD',
      '"K. Combined JPEG + JSON ONLY_IN_CLOUD", InferenceMode.ONLY_IN_CLOUD',
    ]) {
      expect(main, label).toContain(label);
    }
  });
});

describe("GATE 6.2 analyzeIssueWithHybridAi consent enforcement (mocked SDK)", () => {
  afterEach(() => {
    vi.doUnmock("../firebase");
    vi.resetModules();
  });

  it("refuses cloud-capable modes without consent and creates no model", async () => {
    const createModel = vi.fn();
    vi.resetModules();
    vi.doMock("../firebase", () => ({
      InferenceMode: {
        PREFER_ON_DEVICE: "prefer_on_device",
        ONLY_IN_CLOUD: "only_in_cloud",
        ONLY_ON_DEVICE: "only_on_device",
        PREFER_IN_CLOUD: "prefer_in_cloud",
      },
      getFirebaseServices: () => ({ createModel }),
    }));
    const { analyzeIssueWithHybridAi } = await import("../gate41-analyze");
    const input = {
      workerNote: "Pipe ends do not meet",
      locationLabel: "Building A / Level 2",
      image: {
        kind: "user_upload" as const,
        mimeType: "image/png" as const,
        fileName: "x.png",
        byteLength: 8,
      },
    };
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const mode of ["prefer_on_device", "only_in_cloud"] as const) {
      const result = await analyzeIssueWithHybridAi(input, { userImageBytes: bytes }, { mode });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.classification.kind).toBe("cloud_consent_required");
      expect(result.classification.offerCloudRecovery).toBe(false);
      const declined = await analyzeIssueWithHybridAi(
        input,
        { userImageBytes: bytes },
        { mode, cloudConsent: false },
      );
      expect(declined.ok).toBe(false);
    }
    expect(createModel).not.toHaveBeenCalled();
  });

  it("Capture UI requests consent before Analyze and passes it explicitly", () => {
    const ui = readFileSync(resolve(import.meta.dirname, "..", "gate41-ui.ts"), "utf8");
    expect(ui).toMatch(/ensureHybridCloudConsent\(\(message\) => window\.confirm\(message\)\)/);
    expect(ui).toMatch(/\{ mode, cloudConsent \}/);
    expect(ui).toMatch(/onAnalyze\("only_in_cloud", \{ cloudConsentConfirmedForRequest: true \}\)/);
    const html = readFileSync(resolve(import.meta.dirname, "..", "..", "index.html"), "utf8");
    expect(html).toMatch(/id="gate41-cloud-disclosure"/);
  });
});
