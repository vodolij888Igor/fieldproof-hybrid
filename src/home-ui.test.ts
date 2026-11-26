/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from "vitest";
import type { StoredIssue } from "./domain/board";
import {
  HOME_RECENT_LIVE_LIMIT,
  resolveHomeRecentPresentation,
} from "./home-ui";

function issue(
  partial: Partial<StoredIssue> & Pick<StoredIssue, "id" | "title">,
): StoredIssue {
  return {
    originalNote: "",
    locationLabel: "Bay",
    description: "",
    category: "other",
    blocker: false,
    suggestedNextAction: "",
    status: "OPEN",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    inferenceSource: "test",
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
    clientSubmissionId: null,
    responsiblePerson: null,
    readinessCondition: null,
    ...partial,
  };
}

describe("Home recent presentation", () => {
  it("uses empty mode when there are zero persisted issues", () => {
    expect(resolveHomeRecentPresentation([])).toEqual({
      mode: "empty",
      liveIssues: [],
    });
  });

  it("shows only the real issue when one persisted record exists", () => {
    const one = issue({ id: "a", title: "Only real" });
    const result = resolveHomeRecentPresentation([one]);
    expect(result.mode).toBe("live");
    expect(result.liveIssues).toEqual([one]);
  });

  it("shows up to three real issues without padding examples", () => {
    const a = issue({ id: "a", title: "A" });
    const b = issue({ id: "b", title: "B" });
    const c = issue({ id: "c", title: "C" });
    const d = issue({ id: "d", title: "D" });
    const result = resolveHomeRecentPresentation([a, b, c, d]);
    expect(result.mode).toBe("live");
    expect(HOME_RECENT_LIVE_LIMIT).toBe(3);
    expect(result.liveIssues.map((i) => i.id)).toEqual(["a", "b", "c"]);
  });
});
