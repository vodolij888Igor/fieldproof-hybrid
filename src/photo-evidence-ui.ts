/**
 * GATE 5.4C — UI helpers to resolve durable photo URLs without demo substitution.
 */
import type { StoredIssue } from "./domain/board";
import {
  photoEvidenceUserMessage,
  photoThumbPlaceholderLabel,
} from "./domain/photo-evidence";
import { resolvePhotoEvidenceDownloadUrl } from "./photo-storage";

export async function loadUserPhotoEvidenceUrl(
  issue: StoredIssue,
): Promise<
  | { ok: true; url: string }
  | { ok: false; placeholder: string; caption: string }
> {
  if (issue.imageProvenance !== "user_upload") {
    return {
      ok: false,
      placeholder: "No preview",
      caption: "No worker photo evidence for this issue.",
    };
  }

  if (
    issue.photoEvidenceStatus === "ready" &&
    issue.photoStoragePath &&
    issue.photoBoundIssueId === issue.id
  ) {
    const resolved = await resolvePhotoEvidenceDownloadUrl({
      issueId: issue.id,
      storagePath: issue.photoStoragePath,
    });
    if (resolved.ok) {
      return { ok: true, url: resolved.url };
    }
    return {
      ok: false,
      placeholder: "Photo unavailable",
      caption: `Stored photo could not be loaded. ${resolved.error} No demo image is substituted.`,
    };
  }

  if (
    issue.photoEvidenceStatus === "ready" &&
    issue.photoBoundIssueId &&
    issue.photoBoundIssueId !== issue.id
  ) {
    return {
      ok: false,
      placeholder: "Photo bind error",
      caption:
        "Photo reference is bound to a different issue id. Cross-issue display refused. No demo image is substituted.",
    };
  }

  const status = issue.photoEvidenceStatus;
  return {
    ok: false,
    placeholder: photoThumbPlaceholderLabel(status, issue.imageProvenance),
    caption: `${photoEvidenceUserMessage(status)}. No demo image is substituted.`,
  };
}
