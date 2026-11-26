import type { StoredIssue } from "./board";

/**
 * Client-side match against visitor-accessible issues already loaded
 * via existing Firestore list reads. No new indexes.
 *
 * Fields: title, worker location, description, original worker note.
 */
export function matchIssuesBySearch(
  issues: readonly StoredIssue[],
  query: string,
): StoredIssue[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return [];
  }

  return issues.filter((issue) => {
    const haystacks = [
      issue.title,
      issue.locationLabel,
      issue.description,
      issue.originalNote,
    ];
    return haystacks.some((field) => field.toLowerCase().includes(needle));
  });
}
