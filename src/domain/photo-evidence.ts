/**
 * GATE 5.4C — durable user photo evidence (Firebase Storage references).
 * Bytes never go into Firestore. Synthetic demos never substitute for user uploads.
 */

export const MAX_PHOTO_EVIDENCE_BYTES = 5 * 1024 * 1024; // 5 MiB

export const PHOTO_EVIDENCE_STATUSES = [
  "absent",
  "pending",
  "ready",
  "upload_failed",
  "ref_write_failed",
  "legacy_unavailable",
] as const;

export type PhotoEvidenceStatus = (typeof PHOTO_EVIDENCE_STATUSES)[number];

export type PhotoEvidenceMime = "image/jpeg" | "image/png";

export interface PhotoEvidenceFields {
  photoEvidenceStatus: PhotoEvidenceStatus;
  /** Storage object path; null unless status is ready (or retrying after partial failure). */
  photoStoragePath: string | null;
  photoContentType: PhotoEvidenceMime | null;
  photoByteLength: number | null;
  photoUploadedAt: string | null;
  /** Must equal issue id when a path is present — binds evidence to one issue. */
  photoBoundIssueId: string | null;
}

export function isPhotoEvidenceStatus(
  value: unknown,
): value is PhotoEvidenceStatus {
  return (
    typeof value === "string" &&
    (PHOTO_EVIDENCE_STATUSES as readonly string[]).includes(value)
  );
}

export function extensionForPhotoMime(mime: PhotoEvidenceMime): "jpg" | "png" {
  return mime === "image/png" ? "png" : "jpg";
}

/**
 * Canonical Storage object path for visitor-scoped evidence.
 * visitors/{uid}/issues/{issueId}/evidence/original.jpg|png
 */
export function buildVisitorPhotoStoragePath(args: {
  uid: string;
  issueId: string;
  contentType: PhotoEvidenceMime;
}): string {
  const uid = args.uid.trim();
  const issueId = args.issueId.trim();
  if (!uid || !issueId) {
    throw new Error("Photo Storage path requires visitor UID and issue id.");
  }
  const ext = extensionForPhotoMime(args.contentType);
  return `visitors/${uid}/issues/${issueId}/evidence/original.${ext}`;
}

export function parseVisitorPhotoStoragePath(path: string): {
  uid: string;
  issueId: string;
  fileName: string;
} | null {
  const trimmed = path.trim();
  const match = /^visitors\/([^/]+)\/issues\/([^/]+)\/evidence\/(original\.(?:jpg|png))$/.exec(
    trimmed,
  );
  if (!match) {
    return null;
  }
  return { uid: match[1]!, issueId: match[2]!, fileName: match[3]! };
}

export function assertPhotoPathBoundToIssue(
  path: string,
  issueId: string,
  uid: string,
): { ok: true } | { ok: false; error: string } {
  const parsed = parseVisitorPhotoStoragePath(path);
  if (!parsed) {
    return { ok: false, error: "Photo Storage path is not a visitor evidence object." };
  }
  if (parsed.uid !== uid.trim()) {
    return { ok: false, error: "Photo Storage path UID does not match visitor." };
  }
  if (parsed.issueId !== issueId.trim()) {
    return {
      ok: false,
      error: "Photo Storage path issue id does not match this issue (cross-issue bind refused).",
    };
  }
  return { ok: true };
}

export function validatePhotoBytesForStorage(args: {
  contentType: string;
  byteLength: number;
}):
  | { ok: true; contentType: PhotoEvidenceMime }
  | { ok: false; error: string } {
  const mime = args.contentType.trim().toLowerCase();
  if (mime !== "image/jpeg" && mime !== "image/png") {
    return {
      ok: false,
      error: "Only JPEG and PNG may be persisted as photo evidence.",
    };
  }
  if (!Number.isFinite(args.byteLength) || args.byteLength <= 0) {
    return { ok: false, error: "Photo evidence file is empty." };
  }
  if (args.byteLength > MAX_PHOTO_EVIDENCE_BYTES) {
    return {
      ok: false,
      error: `Photo exceeds the ${MAX_PHOTO_EVIDENCE_BYTES / (1024 * 1024)} MiB Storage limit.`,
    };
  }
  return { ok: true, contentType: mime };
}

export function initialPhotoEvidenceForCreate(args: {
  imageProvenance: "synthetic_fixture" | "user_upload";
  persistenceMode: "legacy" | "visitor";
}): PhotoEvidenceFields {
  if (args.imageProvenance === "synthetic_fixture") {
    return {
      photoEvidenceStatus: "absent",
      photoStoragePath: null,
      photoContentType: null,
      photoByteLength: null,
      photoUploadedAt: null,
      photoBoundIssueId: null,
    };
  }
  if (args.persistenceMode === "legacy") {
    return {
      photoEvidenceStatus: "legacy_unavailable",
      photoStoragePath: null,
      photoContentType: null,
      photoByteLength: null,
      photoUploadedAt: null,
      photoBoundIssueId: null,
    };
  }
  return {
    photoEvidenceStatus: "pending",
    photoStoragePath: null,
    photoContentType: null,
    photoByteLength: null,
    photoUploadedAt: null,
    photoBoundIssueId: null,
  };
}

export function photoEvidenceUserMessage(status: PhotoEvidenceStatus | null): string {
  switch (status) {
    case "ready":
      return "Worker photo stored in Firebase Storage for this issue.";
    case "pending":
      return "Photo upload pending — not yet confirmed as stored evidence.";
    case "upload_failed":
      return "Issue saved, but photo upload failed. Evidence is not stored. Retry upload when ready.";
    case "ref_write_failed":
      return "Photo may exist in Storage, but the Firestore reference was not saved. Retry reference update.";
    case "legacy_unavailable":
      return "Photo not stored — legacy emulator mode has no Auth UID for secure Storage paths.";
    case "absent":
      return "No worker photo evidence (synthetic or none).";
    default:
      return "Photo not stored";
  }
}

/** Board/Home placeholder when durable bytes are unavailable. */
export function photoThumbPlaceholderLabel(
  status: PhotoEvidenceStatus | null,
  imageProvenance: "synthetic_fixture" | "user_upload" | null,
): string {
  if (imageProvenance === "user_upload") {
    if (status === "ready") {
      return "Loading photo…";
    }
    if (status === "upload_failed" || status === "ref_write_failed") {
      return "Photo upload incomplete";
    }
    if (status === "legacy_unavailable" || status === "pending" || !status) {
      return "Photo not stored";
    }
  }
  return "No preview";
}
