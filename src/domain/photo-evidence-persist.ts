/**
 * GATE 5.4C — orchestrate Storage upload + Firestore photo reference updates.
 * Pure evaluation helpers + thin async glue used by Capture Confirm.
 */

import type { ConfirmedOpenIssue } from "./issue";
import {
  MAX_PHOTO_EVIDENCE_BYTES,
  type PhotoEvidenceMime,
  type PhotoEvidenceStatus,
} from "./photo-evidence";

export interface PhotoEvidenceAuditEvent {
  type: "photo_evidence_updated";
  issueId: string;
  at: string;
  previousStatus: PhotoEvidenceStatus;
  nextStatus: PhotoEvidenceStatus;
  storagePath: string | null;
  contentType: PhotoEvidenceMime | null;
  byteLength: number | null;
  humanConfirmed: true;
  initiation: "human";
  clientRequestId: string;
}

export function buildPhotoEvidenceAudit(args: {
  issueId: string;
  previousStatus: PhotoEvidenceStatus;
  nextStatus: PhotoEvidenceStatus;
  storagePath: string | null;
  contentType: PhotoEvidenceMime | null;
  byteLength: number | null;
  nowIso?: string;
  clientRequestId?: string;
}): PhotoEvidenceAuditEvent {
  const at = args.nowIso ?? new Date().toISOString();
  const clientRequestId =
    args.clientRequestId ??
    `photo-${args.issueId}-${args.nextStatus}-${at.replace(/[:.]/g, "")}`;
  return {
    type: "photo_evidence_updated",
    issueId: args.issueId,
    at,
    previousStatus: args.previousStatus,
    nextStatus: args.nextStatus,
    storagePath: args.storagePath,
    contentType: args.contentType,
    byteLength: args.byteLength,
    humanConfirmed: true,
    initiation: "human",
    clientRequestId,
  };
}

export function applyPhotoEvidenceToIssue(
  issue: ConfirmedOpenIssue,
  patch: {
    status: PhotoEvidenceStatus;
    storagePath: string | null;
    contentType: PhotoEvidenceMime | null;
    byteLength: number | null;
    uploadedAt: string | null;
    boundIssueId: string | null;
    updatedAt: string;
  },
): ConfirmedOpenIssue {
  return {
    ...issue,
    photoEvidenceStatus: patch.status,
    photoStoragePath: patch.storagePath,
    photoContentType: patch.contentType,
    photoByteLength: patch.byteLength,
    photoUploadedAt: patch.uploadedAt,
    photoBoundIssueId: patch.boundIssueId,
    updatedAt: patch.updatedAt,
  };
}

export function shouldAttemptPhotoUpload(args: {
  persistenceMode: "legacy" | "visitor";
  imageProvenance: "synthetic_fixture" | "user_upload";
  photoEvidenceStatus: PhotoEvidenceStatus;
  hasSessionBytes: boolean;
}): { attempt: boolean; reason: string } {
  if (args.imageProvenance !== "user_upload") {
    return { attempt: false, reason: "Synthetic / non-upload issues have no worker photo to store." };
  }
  if (args.persistenceMode !== "visitor") {
    return {
      attempt: false,
      reason:
        "Legacy emulator mode has no Auth UID — secure visitor Storage paths are unavailable.",
    };
  }
  if (!args.hasSessionBytes) {
    return {
      attempt: false,
      reason: "Session photo bytes are missing; cannot upload evidence.",
    };
  }
  if (args.photoEvidenceStatus === "ready") {
    return { attempt: false, reason: "Photo evidence already ready for this issue." };
  }
  return { attempt: true, reason: "Upload worker photo to visitor Storage." };
}

export function evaluateOversizedPhoto(byteLength: number): string | null {
  if (byteLength > MAX_PHOTO_EVIDENCE_BYTES) {
    return `Photo exceeds the ${MAX_PHOTO_EVIDENCE_BYTES / (1024 * 1024)} MiB Storage limit.`;
  }
  return null;
}
