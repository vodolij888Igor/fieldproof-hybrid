import { describe, expect, it } from "vitest";
import {
  displayBooleanFlag,
  displayOptionalText,
  formatAuditEventLines,
  formatIssueDetailLines,
  normalizeAuditEvent,
} from "./detail";
import type { StoredIssue } from "./board";

const baseIssue: StoredIssue = {
  id: "issue-1",
  originalNote: "Missing coupling",
  locationLabel: "unknown",
  title: "Missing pipe coupling",
  description: "Gap between pipes",
  category: "plumbing",
  blocker: true,
  suggestedNextAction: "Install coupling",
  status: "OPEN",
  createdAt: "2026-11-15T12:00:00.000Z",
  updatedAt: "2026-11-15T12:00:00.000Z",
  inferenceSource: "on_device",
  humanConfirmed: true,
  imageProvenance: null,
  syntheticFixtureId: null,
  userImageFileName: null,
  userImageMimeType: null,
    photoEvidenceStatus: "absent",
    photoStoragePath: null,
    photoContentType: null,
    photoByteLength: null,
    photoUploadedAt: null,
    photoBoundIssueId: null,
  aiSuggestedLocation: null,
  clientSubmissionId: "issue-1",
  responsiblePerson: null,
  readinessCondition: null,
};

describe("display helpers", () => {
  it("never invents missing optional text", () => {
    expect(displayOptionalText(null)).toBe("Not specified");
    expect(displayOptionalText("")).toBe("Not specified");
    expect(displayOptionalText(null, "Unknown")).toBe("Unknown");
    expect(displayOptionalText("Bay 1")).toBe("Bay 1");
  });

  it("formats boolean flags without inventing values", () => {
    expect(displayBooleanFlag(true)).toBe("Yes");
    expect(displayBooleanFlag(false)).toBe("No");
    expect(displayBooleanFlag(null)).toBe("Not specified");
  });
});

describe("normalizeAuditEvent", () => {
  it("normalizes issue_created audit without inventing fields", () => {
    const event = normalizeAuditEvent(
      {
        type: "issue_created",
        at: "2026-11-15T12:00:00.000Z",
        inferenceSource: "on_device",
        humanConfirmed: true,
        clientSubmissionId: "issue-1",
      },
      "evt-1",
    );
    expect(event).not.toBeNull();
    expect(event?.type).toBe("issue_created");
    expect(event?.humanConfirmed).toBe(true);
    expect(Object.keys(event!.extraFields)).toHaveLength(0);
  });

  it("keeps unknown/missing audit fields explicit", () => {
    const event = normalizeAuditEvent({ note: "extra" }, "evt-2");
    expect(event?.type).toBeNull();
    expect(event?.at).toBeNull();
    expect(event?.humanConfirmed).toBeNull();
    expect(event?.extraFields.note).toBe("extra");
    const lines = formatAuditEventLines(event!);
    expect(lines.some((line) => line.includes("type: Unknown"))).toBe(true);
    expect(lines.some((line) => line.includes("humanConfirmed: Not specified"))).toBe(
      true,
    );
  });
});

describe("formatIssueDetailLines", () => {
  it("shows Unassigned owner and Not specified readiness when absent", () => {
    const lines = formatIssueDetailLines(baseIssue);
    expect(lines.some((line) => line.includes("Responsible person: Unassigned"))).toBe(
      true,
    );
    expect(
      lines.some((line) => line.includes("Readiness condition: Not specified")),
    ).toBe(true);
    expect(
      lines.some((line) =>
        line.includes("Authoritative worker location: unknown"),
      ),
    ).toBe(true);
  });
});
