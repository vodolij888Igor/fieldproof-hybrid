import { describe, expect, it } from "vitest";
import type { StoredIssue } from "./board";
import { matchIssuesBySearch } from "./issue-search";

function issue(partial: Partial<StoredIssue> & Pick<StoredIssue, "id" | "title" | "locationLabel">): StoredIssue {
  return {
    originalNote: "",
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

describe("matchIssuesBySearch", () => {
  const issues = [
    issue({
      id: "a",
      title: "Missing pipe coupling",
      locationLabel: "Mechanical Room A",
      description: "Coupling kit required before hydro test",
      originalNote: "Flange gap looks uneven",
    }),
    issue({
      id: "b",
      title: "Area inaccessible",
      locationLabel: "Service Corridor B",
      description: "Scaffold blocks the route",
      originalNote: "Need crew clearance",
    }),
  ];

  it("returns empty for blank query", () => {
    expect(matchIssuesBySearch(issues, "   ")).toEqual([]);
  });

  it("matches title substring", () => {
    expect(matchIssuesBySearch(issues, "pipe").map((i) => i.id)).toEqual(["a"]);
  });

  it("matches worker location substring", () => {
    expect(matchIssuesBySearch(issues, "corridor").map((i) => i.id)).toEqual(["b"]);
  });

  it("matches description and original note", () => {
    expect(matchIssuesBySearch(issues, "hydro").map((i) => i.id)).toEqual(["a"]);
    expect(matchIssuesBySearch(issues, "CLEARANCE").map((i) => i.id)).toEqual(["b"]);
  });

  it("is case-insensitive and trims", () => {
    expect(matchIssuesBySearch(issues, "  MECHANICAL  ").map((i) => i.id)).toEqual([
      "a",
    ]);
  });
});
