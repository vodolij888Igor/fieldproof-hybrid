import {
  DEFAULT_BOARD_FILTERS,
  ISSUE_STATUSES,
  UNRESOLVED_STATUSES,
  collectResponsibleOptions,
  displayResponsiblePerson,
  filterStoredIssues,
  type BoardFilters,
  type StoredIssue,
} from "./domain/board";
import {
  formatPersistenceError,
  getPersistenceStatus,
  listStoredIssues,
} from "./issue-persistence";

const ISSUES_CHANGED_EVENT = "fieldproof:issues-changed";

type Gate42Elements = {
  statusEl: HTMLElement;
  refreshBtn: HTMLButtonElement;
  statusFilter: HTMLSelectElement;
  blockerFilter: HTMLSelectElement;
  responsibleFilter: HTMLSelectElement;
  listEl: HTMLElement;
  emptyEl: HTMLElement;
  detailEl: HTMLElement;
  detailPre: HTMLPreElement;
};

let els: Gate42Elements | null = null;
let allIssues: StoredIssue[] = [];
let filters: BoardFilters = { ...DEFAULT_BOARD_FILTERS };
let selectedId: string | null = null;
let busy = false;

function $(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) {
    throw new Error(`Missing GATE 4.2 element #${id}`);
  }
  return node;
}

function setBoardStatus(
  message: string,
  kind: "info" | "error" | "ok" = "info",
): void {
  if (!els) {
    return;
  }
  els.statusEl.textContent = message;
  els.statusEl.dataset.kind = kind;
}

function currentFiltersFromUi(): BoardFilters {
  if (!els) {
    return { ...DEFAULT_BOARD_FILTERS };
  }
  return {
    status: els.statusFilter.value as BoardFilters["status"],
    blocker: els.blockerFilter.value as BoardFilters["blocker"],
    responsible: els.responsibleFilter.value as BoardFilters["responsible"],
  };
}

function populateResponsibleFilterOptions(issues: StoredIssue[]): void {
  if (!els) {
    return;
  }
  const previous = els.responsibleFilter.value;
  const names = collectResponsibleOptions(issues);
  els.responsibleFilter.replaceChildren();

  const addOption = (value: string, label: string) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    els!.responsibleFilter.append(option);
  };

  addOption("ALL", "All responsible");
  addOption("UNASSIGNED", "Unassigned");
  for (const name of names) {
    addOption(name, name);
  }

  const allowed = new Set(["ALL", "UNASSIGNED", ...names]);
  els.responsibleFilter.value = allowed.has(previous) ? previous : "ALL";
}

function renderDetail(issue: StoredIssue | null): void {
  if (!els) {
    return;
  }
  if (!issue) {
    els.detailEl.hidden = true;
    els.detailPre.textContent = "";
    return;
  }
  els.detailEl.hidden = false;
  els.detailPre.textContent = [
    `id: ${issue.id}`,
    `title: ${issue.title}`,
    `status: ${issue.status}`,
    `blocker: ${issue.blocker}`,
    `locationLabel (worker authoritative): ${issue.locationLabel}`,
    `responsiblePerson: ${displayResponsiblePerson(issue)}`,
    `suggestedNextAction: ${issue.suggestedNextAction}`,
    `category: ${issue.category}`,
    `originalNote: ${issue.originalNote}`,
    `description: ${issue.description}`,
    `inferenceSource: ${issue.inferenceSource}`,
    `humanConfirmed: ${issue.humanConfirmed}`,
    `syntheticFixtureId: ${issue.syntheticFixtureId ?? "(none)"}`,
    `aiSuggestedLocation: ${issue.aiSuggestedLocation ?? "(none)"}`,
    `createdAt: ${issue.createdAt}`,
    `updatedAt: ${issue.updatedAt}`,
  ].join("\n");
}

function renderBoardList(filtered: StoredIssue[]): void {
  if (!els) {
    return;
  }
  els.listEl.replaceChildren();

  if (filtered.length === 0) {
    els.emptyEl.hidden = false;
    els.emptyEl.textContent =
      allIssues.length === 0
        ? "No issues in Firestore yet. Confirm and Save one in GATE 4.1 first."
        : "No issues match the current filters.";
    if (selectedId) {
      selectedId = null;
      renderDetail(null);
    }
    return;
  }

  els.emptyEl.hidden = true;

  for (const issue of filtered) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "issue-card";
    if (issue.id === selectedId) {
      button.classList.add("selected");
    }
    button.setAttribute("data-issue-id", issue.id);
    const titleEl = document.createElement("span");
    titleEl.className = "issue-card-title";
    titleEl.textContent = issue.title;
    const metaStatus = document.createElement("span");
    metaStatus.className = "issue-card-meta";
    metaStatus.textContent = `Status: ${issue.status} · Blocker: ${issue.blocker ? "yes" : "no"}`;
    const metaLocation = document.createElement("span");
    metaLocation.className = "issue-card-meta";
    metaLocation.textContent = `Location: ${issue.locationLabel} · Owner: ${displayResponsiblePerson(issue)}`;
    const metaNext = document.createElement("span");
    metaNext.className = "issue-card-meta";
    metaNext.textContent = `Next: ${issue.suggestedNextAction} · Created: ${issue.createdAt}`;
    button.append(titleEl, metaStatus, metaLocation, metaNext);
    button.addEventListener("click", () => {
      selectedId = issue.id;
      renderBoardList(filterStoredIssues(allIssues, filters));
      renderDetail(issue);
      setBoardStatus(`Selected issue ${issue.id} (read-only).`, "ok");
    });
    els.listEl.append(button);
  }
}

function applyFiltersAndRender(note?: string): void {
  filters = currentFiltersFromUi();
  const filtered = filterStoredIssues(allIssues, filters);
  renderBoardList(filtered);

  if (selectedId) {
    const selected = filtered.find((issue) => issue.id === selectedId) ?? null;
    if (!selected) {
      // Keep selection if filtered out? Clear detail when not in view.
      selectedId = null;
      renderDetail(null);
    } else {
      renderDetail(selected);
    }
  }

  if (note) {
    setBoardStatus(note, "ok");
  }
}

export async function refreshIssueBoard(
  reason: "manual" | "startup" | "event" = "manual",
): Promise<void> {
  if (!els || busy) {
    return;
  }

  const persistence = getPersistenceStatus();
  if (!persistence.ready) {
    setBoardStatus(persistence.message, "error");
    els.emptyEl.hidden = false;
    els.emptyEl.textContent =
      "Firestore emulator is not ready. Start it, then refresh the board.";
    return;
  }

  busy = true;
  els.refreshBtn.disabled = true;
  setBoardStatus(
    reason === "manual"
      ? "Refreshing board from Firestore (getDocs)…"
      : "Loading issues from Firestore…",
    "info",
  );

  try {
    const { issues, skippedInvalid } = await listStoredIssues();
    allIssues = issues;
    populateResponsibleFilterOptions(issues);
    applyFiltersAndRender();

    const parts = [
      reason === "manual" ? "Manual refresh OK" : "Board loaded",
      `${issues.length} issue(s)`,
      `showing ${filterStoredIssues(issues, currentFiltersFromUi()).length} after filters`,
    ];
    if (skippedInvalid > 0) {
      parts.push(`${skippedInvalid} invalid doc(s) skipped`);
    }
    parts.push(`at ${new Date().toISOString()}`);
    setBoardStatus(parts.join(" · "), "ok");
  } catch (err) {
    allIssues = [];
    renderBoardList([]);
    renderDetail(null);
    setBoardStatus(formatPersistenceError(err), "error");
  } finally {
    busy = false;
    if (els) {
      els.refreshBtn.disabled = false;
    }
  }
}

function populateStatusFilter(): void {
  if (!els) {
    return;
  }
  els.statusFilter.replaceChildren();
  const add = (value: string, label: string) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    els!.statusFilter.append(option);
  };
  add("ALL_UNRESOLVED", `Unresolved (${UNRESOLVED_STATUSES.join(", ")})`);
  add("ALL", "All statuses (includes VERIFIED_CLOSED)");
  for (const status of ISSUE_STATUSES) {
    add(status, status);
  }
  els.statusFilter.value = DEFAULT_BOARD_FILTERS.status;
}

export function initializeGate42Ui(): void {
  els = {
    statusEl: $("gate42-status"),
    refreshBtn: $("gate42-refresh") as HTMLButtonElement,
    statusFilter: $("gate42-filter-status") as HTMLSelectElement,
    blockerFilter: $("gate42-filter-blocker") as HTMLSelectElement,
    responsibleFilter: $("gate42-filter-responsible") as HTMLSelectElement,
    listEl: $("gate42-list"),
    emptyEl: $("gate42-empty"),
    detailEl: $("gate42-detail"),
    detailPre: $("gate42-detail-pre") as HTMLPreElement,
  };

  populateStatusFilter();
  els.blockerFilter.value = DEFAULT_BOARD_FILTERS.blocker;
  populateResponsibleFilterOptions([]);

  els.refreshBtn.addEventListener("click", () => {
    void refreshIssueBoard("manual");
  });
  els.statusFilter.addEventListener("change", () => {
    applyFiltersAndRender("Filters updated (client-side).");
  });
  els.blockerFilter.addEventListener("change", () => {
    applyFiltersAndRender("Filters updated (client-side).");
  });
  els.responsibleFilter.addEventListener("change", () => {
    applyFiltersAndRender("Filters updated (client-side).");
  });

  window.addEventListener(ISSUES_CHANGED_EVENT, () => {
    void refreshIssueBoard("event");
  });

  void refreshIssueBoard("startup");
}

/** Notify the board that issues may have changed (read refresh only). */
export function notifyIssuesChanged(): void {
  window.dispatchEvent(new CustomEvent(ISSUES_CHANGED_EVENT));
}
