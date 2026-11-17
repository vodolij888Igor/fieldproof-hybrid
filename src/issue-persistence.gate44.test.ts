import { describe, expect, it } from "vitest";
import {
  assertEmulatorWritesAllowed,
  getPersistenceStatus,
  persistIssueMetadataUpdate,
  persistLifecycleTransition,
} from "./issue-persistence";

describe("GATE 4.4b / 4.7a emulator write guard", () => {
  it("fails closed when emulator configuration is not ready", async () => {
    const status = getPersistenceStatus();
    expect(status.ready).toBe(false);
    expect(status.usingEmulator).toBe(false);

    expect(() => assertEmulatorWritesAllowed()).toThrow(/emulator|refused write/i);

    const result = await persistLifecycleTransition({
      issueId: "synthetic-issue",
      expectedStatus: "OPEN",
      toStatus: "BLOCKED",
      actor: { label: "Demo Worker", role: "Worker" },
      nowIso: "2026-11-15T21:00:00.000Z",
      clientRequestId: "req-guard-1",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("EMULATOR_REQUIRED");
      expect(result.error.length).toBeGreaterThan(0);
    }

    const metadata = await persistIssueMetadataUpdate({
      issueId: "synthetic-issue",
      expectedResponsiblePerson: null,
      expectedReadinessCondition: null,
      responsiblePersonInput: "Sam",
      readinessConditionInput: "",
      actor: { label: "Demo Foreman", role: "Foreman" },
      nowIso: "2026-11-15T21:00:00.000Z",
      clientRequestId: "meta-guard-1",
    });
    expect(metadata.ok).toBe(false);
    if (!metadata.ok) {
      expect(metadata.code).toBe("EMULATOR_REQUIRED");
    }
  });
});
