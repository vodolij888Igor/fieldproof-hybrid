/**
 * Home workspace — recent issues + approved launchpad behavior.
 * Read-only; uses existing listStoredIssues path. No production seeding.
 * GATE 5.2: Recent Field Issues shows real persisted records only (same source as Board).
 */
import {
  displayResponsiblePerson,
  type StoredIssue,
} from "./domain/board";
import type { FixtureId } from "./domain/issue";
import {
  isKnownFixtureId,
  tryScenarioIdFromFixtureId,
} from "./domain/scenarios";
import { getFixturePreviewDataUrl } from "./fixtures";
import {
  getPersistenceStatus,
  listStoredIssues,
} from "./issue-persistence";
import {
  FIRESTORE_UNAVAILABLE_USER_MESSAGE,
  classifyFirestoreListLoad,
} from "./domain/firestore-load-honesty";
import { openIssueOnBoard } from "./gate42-ui";
import { showWorkspace } from "./shell";
import { loadUserPhotoEvidenceUrl } from "./photo-evidence-ui";

const ISSUES_CHANGED_EVENT = "fieldproof:issues-changed";

/** Max recent cards on Home — covers the three competition sample scenarios. */
export const HOME_RECENT_LIVE_LIMIT = 3;

/** Approved Home decorative thumbs for known synthetic fixtures (not worker uploads). */
const APPROVED_RECENT_THUMBS: Record<string, string> = {
  "area-inaccessible": "/approved-home/recent-scaffold-photo.png",
  "missing-pipe-coupling": "/approved-home/recent-pipe-photo.png",
};

/**
 * Decide Home Recent content from real persisted issues only.
 * - Zero issues → empty (never decorative fake cards).
 * - One or more → live records (max HOME_RECENT_LIVE_LIMIT). Never pad.
 */
export function resolveHomeRecentPresentation(issues: readonly StoredIssue[]): {
  mode: "empty" | "live";
  liveIssues: StoredIssue[];
} {
  if (issues.length === 0) {
    return { mode: "empty", liveIssues: [] };
  }
  return {
    mode: "live",
    liveIssues: issues.slice(0, HOME_RECENT_LIVE_LIMIT),
  };
}

function $(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) {
    throw new Error(`Missing Home element #${id}`);
  }
  return node;
}

function truncate(text: string, max: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) {
    return trimmed;
  }
  return `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

function buildMetaRow(label: string, value: string): HTMLElement {
  const row = document.createElement("div");
  row.className = "home-recent-meta-row";
  const lab = document.createElement("span");
  lab.className = "home-recent-meta-label";
  lab.textContent = label;
  const val = document.createElement("span");
  val.className = "home-recent-meta-value";
  val.textContent = value;
  row.append(lab, val);
  return row;
}

function appendThumb(
  thumb: HTMLElement,
  src: string,
  example: boolean,
): void {
  const img = document.createElement("img");
  img.src = src;
  img.alt = "";
  img.loading = "lazy";
  thumb.replaceChildren(img);
  if (example) {
    const badge = document.createElement("span");
    badge.className = "home-recent-example-badge";
    badge.textContent = "Example";
    thumb.append(badge);
  }
}

async function fillThumb(
  thumb: HTMLElement,
  issue: StoredIssue,
): Promise<void> {
  if (issue.syntheticFixtureId && isKnownFixtureId(issue.syntheticFixtureId)) {
    const scenarioId = tryScenarioIdFromFixtureId(
      issue.syntheticFixtureId as FixtureId,
    );
    const approvedSrc =
      scenarioId != null ? APPROVED_RECENT_THUMBS[scenarioId] : undefined;
    if (approvedSrc) {
      appendThumb(thumb, approvedSrc, true);
      return;
    }
    try {
      const dataUrl = await getFixturePreviewDataUrl(
        issue.syntheticFixtureId as FixtureId,
      );
      appendThumb(thumb, dataUrl, true);
      return;
    } catch {
      // Fall through to placeholder.
    }
  }

  if (issue.imageProvenance === "user_upload") {
    const result = await loadUserPhotoEvidenceUrl(issue);
    if (result.ok) {
      appendThumb(thumb, result.url, false);
      return;
    }
    const placeholder = document.createElement("div");
    placeholder.className = "home-recent-thumb-placeholder";
    placeholder.textContent = result.placeholder;
    thumb.replaceChildren(placeholder);
    return;
  }

  const placeholder = document.createElement("div");
  placeholder.className = "home-recent-thumb-placeholder";
  placeholder.textContent = "No preview";
  thumb.replaceChildren(placeholder);
}

function renderIssueCard(issue: StoredIssue): HTMLButtonElement {
  const card = document.createElement("button");
  card.type = "button";
  card.className = "home-recent-card";
  card.setAttribute(
    "aria-label",
    `Open ${issue.title} on Issue Board, status ${issue.status}`,
  );

  const thumb = document.createElement("div");
  thumb.className = "home-recent-thumb";
  thumb.setAttribute("aria-hidden", "true");
  void fillThumb(thumb, issue);

  const body = document.createElement("div");
  body.className = "home-recent-body";

  const top = document.createElement("div");
  top.className = "home-recent-top";
  const title = document.createElement("strong");
  title.className = "home-recent-title";
  title.textContent = issue.title;
  const status = document.createElement("span");
  status.className = "issue-status-pill home-recent-status";
  status.dataset.status = issue.status;
  status.textContent = issue.status;
  top.append(title, status);

  const meta = document.createElement("div");
  meta.className = "home-recent-meta";
  meta.append(
    buildMetaRow("Location", issue.locationLabel || "Not specified"),
    buildMetaRow("Assigned", displayResponsiblePerson(issue)),
    buildMetaRow(
      "Next action",
      truncate(issue.suggestedNextAction?.trim() || "Not specified", 72),
    ),
  );

  body.append(top, meta);
  card.append(thumb, body);

  card.addEventListener("click", () => {
    openIssueOnBoard(issue.id);
  });

  return card;
}

function renderHomeRecentMessage(
  message: string,
  kind: "loading" | "empty" | "error",
): void {
  const list = $("home-recent-list");
  list.hidden = false;
  const note = document.createElement("p");
  note.className = `home-recent-message home-recent-message--${kind}`;
  note.textContent = message;

  if (kind === "empty") {
    const wrap = document.createElement("div");
    wrap.className = "home-recent-empty";
    const cta = document.createElement("button");
    cta.type = "button";
    cta.className = "secondary home-recent-empty-cta";
    cta.textContent = "Capture an issue";
    cta.addEventListener("click", () => {
      showWorkspace("capture");
    });
    wrap.append(note, cta);
    list.replaceChildren(wrap);
    return;
  }

  list.replaceChildren(note);
}

function renderLiveRecent(issues: StoredIssue[]): void {
  const list = $("home-recent-list");
  list.hidden = false;
  list.replaceChildren(...issues.map((issue) => renderIssueCard(issue)));
}

export async function refreshHomeRecentIssues(): Promise<void> {
  const persistence = getPersistenceStatus();
  if (!persistence.ready) {
    renderHomeRecentMessage(
      "Issue list unavailable until Firestore is ready.",
      "error",
    );
    return;
  }

  renderHomeRecentMessage("Loading recent field issues…", "loading");

  try {
    const { issues } = await listStoredIssues();
    const outcome = classifyFirestoreListLoad({ ok: true, issues });
    if (outcome.kind === "ok_empty") {
      renderHomeRecentMessage(
        "No field issues yet. Capture a problem with a photo to get started.",
        "empty",
      );
      return;
    }
    if (outcome.kind === "ok_with_records") {
      const presentation = resolveHomeRecentPresentation(outcome.issues);
      renderLiveRecent(presentation.liveIssues);
    }
  } catch {
    const outcome = classifyFirestoreListLoad({ ok: false });
    renderHomeRecentMessage(
      outcome.kind === "unavailable"
        ? outcome.message
        : FIRESTORE_UNAVAILABLE_USER_MESSAGE,
      "error",
    );
  }
}

export function initializeHomeUi(): void {
  void refreshHomeRecentIssues();

  window.addEventListener(ISSUES_CHANGED_EVENT, () => {
    void refreshHomeRecentIssues();
  });

  document
    .querySelectorAll<HTMLButtonElement>("button.nav-tab[data-workspace]")
    .forEach((tab) => {
      tab.addEventListener("click", () => {
        if (tab.dataset.workspace === "home") {
          void refreshHomeRecentIssues();
        }
      });
    });

  document.querySelectorAll<HTMLElement>("[data-workspace-jump='home']").forEach((el) => {
    el.addEventListener("click", () => {
      showWorkspace("home");
      void refreshHomeRecentIssues();
    });
  });
}
