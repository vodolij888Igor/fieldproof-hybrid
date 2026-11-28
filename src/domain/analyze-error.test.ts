import { describe, expect, it, vi } from "vitest";
import {
  AUTO_CLOUD_AFTER_ON_DEVICE_FAILURE,
  ON_DEVICE_RUNTIME_USER_MESSAGE,
  authorizeCloudRecovery,
  authorizeManualHybridRetry,
  canStartAnalyzeRequest,
  captureSessionAfterAnalyzeFailure,
  classifyAnalyzeError,
  classifyInvalidProposalFailure,
  cloudRecoveryConsentText,
  mayAutoInvokeCloudAfterFailure,
} from "./analyze-error";
import { buildConfirmedOpenIssue } from "./issue";

describe("GATE 5.4B-R3 analyze error classification", () => {
  it("classifies kErrorUnknown as on_device_runtime with cloud offer (manual only)", () => {
    const c = classifyAnalyzeError(
      new Error("An unknown error occurred: kErrorUnknown"),
    );
    expect(c.kind).toBe("on_device_runtime");
    expect(c.userMessage).toBe(ON_DEVICE_RUNTIME_USER_MESSAGE);
    expect(c.offerRetry).toBe(true);
    expect(c.offerCloudRecovery).toBe(true);
    expect(mayAutoInvokeCloudAfterFailure(c)).toBe(false);
    expect(AUTO_CLOUD_AFTER_ON_DEVICE_FAILURE).toBe(false);
  });

  it("does not misclassify a generic unknown string as Chrome on-device failure", () => {
    const c = classifyAnalyzeError(new Error("Unknown server fault"));
    expect(c.kind).toBe("other");
    expect(c.offerCloudRecovery).toBe(false);
  });

  it("surfaces App Check rejections as actionable app_check (never hidden)", () => {
    const c = classifyAnalyzeError(
      new Error(
        "Error fetching … generateContent: [401] Firebase App Check token is invalid. (AI/fetch-error)",
      ),
    );
    expect(c.kind).toBe("app_check");
    expect(c.userMessage.toLowerCase()).toContain("app check");
    expect(c.userMessage.toLowerCase()).toMatch(/not bypassed|register/);
    expect(c.offerCloudRecovery).toBe(false);
  });

  it("classifies quota / rate-limit distinctly from on-device runtime", () => {
    const c = classifyAnalyzeError(
      new Error("RESOURCE_EXHAUSTED: Quota exceeded for generateContent"),
    );
    expect(c.kind).toBe("quota");
    expect(c.offerCloudRecovery).toBe(false);
  });

  it("classifies network failures distinctly", () => {
    const c = classifyAnalyzeError(new TypeError("Failed to fetch"));
    expect(c.kind).toBe("network");
    expect(c.offerCloudRecovery).toBe(false);
  });

  it("never auto-invokes cloud after on-device failure", () => {
    const c = classifyAnalyzeError(
      Object.assign(new Error("kErrorUnknown"), { name: "UnknownError" }),
    );
    expect(c.offerCloudRecovery).toBe(true);
    expect(mayAutoInvokeCloudAfterFailure(c)).toBe(false);
    expect(
      authorizeCloudRecovery({
        offerCloudRecovery: c.offerCloudRecovery,
        userConsented: false,
      }),
    ).toBe(false);
  });

  it("requires explicit user consent before cloud recovery", () => {
    expect(
      authorizeCloudRecovery({
        offerCloudRecovery: true,
        userConsented: true,
      }),
    ).toBe(true);
    expect(
      authorizeCloudRecovery({
        offerCloudRecovery: true,
        userConsented: false,
      }),
    ).toBe(false);
    expect(
      authorizeCloudRecovery({
        offerCloudRecovery: false,
        userConsented: true,
      }),
    ).toBe(false);
    expect(cloudRecoveryConsentText().toLowerCase()).toContain("cloud");
    expect(cloudRecoveryConsentText().toLowerCase()).toMatch(/charge|usage/);
  });

  it("requires a manual Retry click (failure alone is not a retry)", () => {
    const c = classifyAnalyzeError(new Error("kErrorUnknown"));
    expect(
      authorizeManualHybridRetry({
        offerRetry: c.offerRetry,
        userClickedRetry: false,
      }),
    ).toBe(false);
    expect(
      authorizeManualHybridRetry({
        offerRetry: c.offerRetry,
        userClickedRetry: true,
      }),
    ).toBe(true);
  });

  it("preserves selected photo, note, and location after Analyze failure", () => {
    const before = {
      note: "Pipe gap with drip",
      location: "Building A / Level 2 / Riser Room B",
      hasImage: true,
      imageFileName: "gate54b.png",
    };
    expect(captureSessionAfterAnalyzeFailure(before)).toEqual(before);
  });

  it("blocks duplicate Analyze while busy (double-click guard)", () => {
    expect(canStartAnalyzeRequest(false)).toBe(true);
    expect(canStartAnalyzeRequest(true)).toBe(false);
  });

  it("keeps human confirmation mandatory — recovery does not invent a saved issue", () => {
    const built = buildConfirmedOpenIssue({
      proposalSessionId: " ",
      worker: {
        workerNote: "note",
        locationLabel: "loc",
        image: {
          kind: "user_upload",
          mimeType: "image/png",
          fileName: "x.png",
          byteLength: 12,
        },
      },
      inferenceSource: "on_device",
      aiSuggestedLocation: "ignored",
      edited: {
        title: "t",
        description: "d",
        category: "c",
        blocker: true,
        suggestedNextAction: "a",
      },
    });
    expect(built.ok).toBe(false);
  });

  it("does not invent inferenceSource on invalid proposal classification", () => {
    const c = classifyInvalidProposalFailure(
      "SDK returned no inferenceSource. Treat as incomplete evidence; not saved.",
    );
    expect(c.kind).toBe("invalid_proposal");
    expect(JSON.stringify(c).toLowerCase()).not.toContain('"on_device"');
    expect(JSON.stringify(c).toLowerCase()).not.toContain('"in_cloud"');
  });

  it("redacts token-like UUIDs from classification detail", () => {
    const c = classifyAnalyzeError(
      new Error(
        'App Check debug token: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" rejected',
      ),
    );
    expect(c.kind).toBe("app_check");
    expect(c.detail).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    );
  });
});

describe("GATE 5.4B-R3 analyzeIssueWithHybridAi cloud mode policy (mocked SDK)", () => {
  it("ONLY_IN_CLOUD path is selected only when mode option is only_in_cloud", async () => {
    const createModel = vi.fn(() => ({
      initializeDeviceModel: vi.fn(async () => undefined),
      generateContent: vi.fn(async () => {
        throw new Error("An unknown error occurred: kErrorUnknown");
      }),
    }));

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

    const { analyzeIssueWithHybridAi, mayAutoInvokeCloudAfterFailure } =
      await import("../gate41-analyze");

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

    // Prefer-on-device failure must not auto-call cloud (createModel once).
    const hybrid = await analyzeIssueWithHybridAi(
      input,
      { userImageBytes: bytes },
      { mode: "prefer_on_device", cloudConsent: true },
    );
    expect(hybrid.ok).toBe(false);
    if (hybrid.ok) return;
    expect(hybrid.classification.kind).toBe("on_device_runtime");
    expect(mayAutoInvokeCloudAfterFailure(hybrid.classification)).toBe(false);
    expect(createModel).toHaveBeenCalledTimes(1);
    expect(createModel.mock.calls[0]?.[0]).toBe("prefer_on_device");

    createModel.mockClear();
    const cloud = await analyzeIssueWithHybridAi(
      input,
      { userImageBytes: bytes },
      { mode: "only_in_cloud", cloudConsent: true },
    );
    expect(cloud.ok).toBe(false);
    expect(createModel).toHaveBeenCalledTimes(1);
    expect(createModel.mock.calls[0]?.[0]).toBe("only_in_cloud");

    vi.doUnmock("../firebase");
    vi.resetModules();
  });
});
