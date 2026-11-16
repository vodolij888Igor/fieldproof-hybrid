import { describe, expect, it } from "vitest";
import {
  DEFAULT_BOARD_FILTERS,
  collectResponsibleOptions,
  displayResponsiblePerson,
  filterStoredIssues,
  normalizeStoredIssue,
  type StoredIssue,
} from "./board";

function sample(overrides: Partial<StoredIssue> = {}): StoredIssue {
  return {
    id: "issue-1",
    originalNote: "Missing coupling",
    locationLabel: "Mechanical room A",
    title: "Missing pipe coupling",
    description: "Gap between pipe ends",
    category: "plumbing",
    blocker: true,
    suggestedNextAction: "Install coupling",
    status: "OPEN",
    createdAt: "2026-11-15T12:00:00.000Z",
    updatedAt: "2026-11-15T12:00:00.000Z",
    inferenceSource: "on_device",
    humanConfirmed: true,
    syntheticFixtureId: "synthetic-jpeg-missing-coupling",
    aiSuggestedLocation: null,
    clientSubmissionId: "issue-1",
    responsiblePerson: null,
    readinessCondition: null,
    ...overrides,
  };
}

describe("normalizeStoredIssue", () => {
  it("normalizes a valid GATE 4.1 document without inventing owner", () => {
    const issue = normalizeStoredIssue(
      {
        title: "Missing pipe coupling",
        description: "Gap",
        category: "plumbing",
        originalNote: "note",
        locationLabel: "Bay 1",
        blocker: true,
        suggestedNextAction: "Install",
        status: "OPEN",
        createdAt: "2026-11-15T12:00:00.000Z",
        updatedAt: "2026-11-15T12:00:00.000Z",
        inferenceSource: "on_device",
        humanConfirmed: true,
      },
      "abc",
    );
    expect(issue).not.toBeNull();
    expect(issue?.responsiblePerson).toBeNull();
    expect(displayResponsiblePerson(issue!)).toBe("Unassigned");
  });

  it("preserves unknown location and rejects unknown status", () => {
    const unknownLocation = normalizeStoredIssue(
      {
        ...sample(),
        locationLabel: "",
      },
      "x",
    );
    // empty string → fallback unknown via normalize
    expect(unknownLocation?.locationLabel).toBe("unknown");

    expect(
      normalizeStoredIssue(
        {
          ...sample(),
          status: "DONE",
        },
        "y",
      ),
    ).toBeNull();
  });

  it("keeps explicit responsiblePerson when present", () => {
    const issue = normalizeStoredIssue(
      {
        ...sample(),
        responsiblePerson: "  Alex Rivera  ",
      },
      "z",
    );
    expect(issue?.responsiblePerson).toBe("Alex Rivera");
    expect(displayResponsiblePerson(issue!)).toBe("Alex Rivera");
  });
});

describe("filterStoredIssues", () => {
  const issues = [
    sample({ id: "1", status: "OPEN", blocker: true, responsiblePerson: null }),
    sample({
      id: "2",
      status: "BLOCKED",
      blocker: true,
      responsiblePerson: "Sam",
      createdAt: "2026-11-14T12:00:00.000Z",
    }),
    sample({
      id: "3",
      status: "VERIFIED_CLOSED",
      blocker: false,
      responsiblePerson: "Sam",
      createdAt: "2026-11-13T12:00:00.000Z",
    }),
    sample({
      id: "4",
      status: "READY_TO_RESUME",
      blocker: false,
      responsiblePerson: null,
      createdAt: "2026-11-12T12:00:00.000Z",
    }),
  ];

  it("defaults to unresolved statuses only", () => {
    const filtered = filterStoredIssues(issues, DEFAULT_BOARD_FILTERS);
    expect(filtered.map((i) => i.id).sort()).toEqual(["1", "2", "4"]);
  });

  it("can explicitly include VERIFIED_CLOSED", () => {
    const filtered = filterStoredIssues(issues, {
      ...DEFAULT_BOARD_FILTERS,
      status: "VERIFIED_CLOSED",
    });
    expect(filtered.map((i) => i.id)).toEqual(["3"]);
  });

  it("filters blocker and unassigned owner without inventing owners", () => {
    const filtered = filterStoredIssues(issues, {
      status: "ALL_UNRESOLVED",
      blocker: "NO",
      responsible: "UNASSIGNED",
    });
    expect(filtered.map((i) => i.id)).toEqual(["4"]);
  });

  it("filters by concrete responsible person", () => {
    const filtered = filterStoredIssues(issues, {
      status: "ALL",
      blocker: "ALL",
      responsible: "Sam",
    });
    expect(filtered.map((i) => i.id).sort()).toEqual(["2", "3"]);
  });

  it("collects responsible options without Unassigned inventing a person", () => {
    expect(collectResponsibleOptions(issues)).toEqual(["Sam"]);
  });
});
