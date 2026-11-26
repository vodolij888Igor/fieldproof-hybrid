import { describe, expect, it } from "vitest";
import {
  MAX_PHOTO_EVIDENCE_BYTES,
  assertPhotoPathBoundToIssue,
  buildVisitorPhotoStoragePath,
  initialPhotoEvidenceForCreate,
  parseVisitorPhotoStoragePath,
  photoThumbPlaceholderLabel,
  validatePhotoBytesForStorage,
} from "./photo-evidence";
import {
  evaluateOversizedPhoto,
  shouldAttemptPhotoUpload,
} from "./photo-evidence-persist";
import { buildConfirmedOpenIssue } from "./issue";
import { normalizeStoredIssue } from "./board";

describe("GATE 5.4C photo evidence domain", () => {
  it("builds and parses visitor-bound Storage paths", () => {
    const path = buildVisitorPhotoStoragePath({
      uid: "uid-a",
      issueId: "issue-1",
      contentType: "image/jpeg",
    });
    expect(path).toBe("visitors/uid-a/issues/issue-1/evidence/original.jpg");
    expect(parseVisitorPhotoStoragePath(path)).toEqual({
      uid: "uid-a",
      issueId: "issue-1",
      fileName: "original.jpg",
    });
    expect(assertPhotoPathBoundToIssue(path, "issue-1", "uid-a").ok).toBe(true);
    expect(assertPhotoPathBoundToIssue(path, "issue-2", "uid-a").ok).toBe(false);
    expect(assertPhotoPathBoundToIssue(path, "issue-1", "uid-b").ok).toBe(false);
  });

  it("enforces 5 MiB Storage limit and MIME allow-list", () => {
    expect(MAX_PHOTO_EVIDENCE_BYTES).toBe(5 * 1024 * 1024);
    expect(
      validatePhotoBytesForStorage({
        contentType: "image/gif",
        byteLength: 100,
      }).ok,
    ).toBe(false);
    expect(
      validatePhotoBytesForStorage({
        contentType: "image/png",
        byteLength: MAX_PHOTO_EVIDENCE_BYTES + 1,
      }).ok,
    ).toBe(false);
    expect(evaluateOversizedPhoto(MAX_PHOTO_EVIDENCE_BYTES + 1)).toMatch(/5 MiB/i);
  });

  it("does not attempt Storage upload in legacy mode", () => {
    const decision = shouldAttemptPhotoUpload({
      persistenceMode: "legacy",
      imageProvenance: "user_upload",
      photoEvidenceStatus: "legacy_unavailable",
      hasSessionBytes: true,
    });
    expect(decision.attempt).toBe(false);
    expect(decision.reason.toLowerCase()).toMatch(/legacy|auth uid/);
  });

  it("attempts upload only for visitor user_upload pending with session bytes", () => {
    expect(
      shouldAttemptPhotoUpload({
        persistenceMode: "visitor",
        imageProvenance: "user_upload",
        photoEvidenceStatus: "pending",
        hasSessionBytes: true,
      }).attempt,
    ).toBe(true);
    expect(
      shouldAttemptPhotoUpload({
        persistenceMode: "visitor",
        imageProvenance: "synthetic_fixture",
        photoEvidenceStatus: "absent",
        hasSessionBytes: false,
      }).attempt,
    ).toBe(false);
    expect(
      shouldAttemptPhotoUpload({
        persistenceMode: "visitor",
        imageProvenance: "user_upload",
        photoEvidenceStatus: "ready",
        hasSessionBytes: true,
      }).attempt,
    ).toBe(false);
  });

  it("marks create drafts honestly for legacy vs visitor", () => {
    expect(
      initialPhotoEvidenceForCreate({
        imageProvenance: "user_upload",
        persistenceMode: "legacy",
      }).photoEvidenceStatus,
    ).toBe("legacy_unavailable");
    expect(
      initialPhotoEvidenceForCreate({
        imageProvenance: "user_upload",
        persistenceMode: "visitor",
      }).photoEvidenceStatus,
    ).toBe("pending");
    expect(
      initialPhotoEvidenceForCreate({
        imageProvenance: "synthetic_fixture",
        persistenceMode: "visitor",
      }).photoEvidenceStatus,
    ).toBe("absent");
  });

  it("keeps historical metadata-only docs honest after normalize", () => {
    const normalized = normalizeStoredIssue(
      {
        title: "t",
        description: "d",
        category: "c",
        suggestedNextAction: "a",
        originalNote: "note",
        inferenceSource: "on_device",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        locationLabel: "loc",
        blocker: true,
        humanConfirmed: true,
        status: "OPEN",
        imageProvenance: "user_upload",
        userImageFileName: "old.png",
        userImageMimeType: "image/png",
        syntheticFixtureId: null,
      },
      "hist-1",
    );
    expect(normalized?.photoEvidenceStatus).toBeNull();
    expect(photoThumbPlaceholderLabel(null, "user_upload")).toBe("Photo not stored");
  });

  it("buildConfirmedOpenIssue sets pending in visitor mode without inventing Storage path", () => {
    const built = buildConfirmedOpenIssue({
      proposalSessionId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      persistenceMode: "visitor",
      worker: {
        workerNote: "Missing coupling with drip",
        locationLabel: "Level 2",
        image: {
          kind: "user_upload",
          mimeType: "image/jpeg",
          fileName: "x.jpg",
          byteLength: 1200,
        },
      },
      inferenceSource: "on_device",
      aiSuggestedLocation: "ignored",
      edited: {
        title: "Missing coupling",
        description: "Gap between pipes",
        category: "mechanical",
        blocker: true,
        suggestedNextAction: "Install coupling",
      },
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.issue.photoEvidenceStatus).toBe("pending");
    expect(built.issue.photoStoragePath).toBeNull();
  });
});
