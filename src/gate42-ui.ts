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
  formatAuditEventLines,
  formatIssueDetailLines,
  type StoredAuditEvent,
} from "./domain/detail";
import {
  formatPersistenceError,
  getPersistenceStatus,
  listIssueAuditEvents,
  listStoredIssues,
  loadStoredIssueById,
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
  detailStatusEl: HTMLElement;
  detailPre: HTMLPreElement;
  auditPre: HTMLPreElement;
};

let els: Gate42Elements | null = null;
let allIssues: StoredIssue[] = [];
let filters: BoardFilters = { ...DEFAULT_BOARD_FILTERS };
let selectedId: string | null = null;
let busy = false;
let detailLoadToken = 0;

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

function setDetailStatus(
  message: string,
  kind: "info" | "error" | "ok" = "info",
): void {
  if (!els) {
    return;
  }
  els.detailStatusEl.textContent = message;
  els.detailStatusEl.dataset.kind = kind;
}

function clearDetailPanel(): void {
  if (!els) {
    return;
  }
  els.detailEl.hidden = true;
  els.detailPre.textContent = "";
  els.auditPre.textContent = "";
  setDetailStatus("", "info");
}

function renderAuditHistory(events: StoredAuditEvent[], skippedInvalid: number): void {
  if (!els) {
    return;
  }
  if (events.length === 0) {
    els.auditPre.textContent =
      skippedInvalid > 0
        ? `No valid audit events. ${skippedInvalid} invalid document(s) skipped.`
        : "No audit history recorded for this issue.";
    return;
  }

  const blocks = events.map((event, index) => {
    const header = `--- Audit event ${index + 1} ---`;
    return [header, ...formatAuditEventLines(event)].join("\n");
  });
  if (skippedInvalid > 0) {
    blocks.push(`(${skippedInvalid} invalid audit document(s) skipped)`);
  }
  els.auditPre.textContent = blocks.join("\n\n");
}

async function loadAndRenderDetail(issueId: string): Promise<void> {
  if (!els) {
    return;
  }
  const token = ++detailLoadToken;
  els.detailEl.hidden = false;
  els.detailPre.textContent = "Loading issue detail from Firestore…";
  els.auditPre.textContent = "Loading audit history…";
  setDetailStatus("Reading issue + audit (getDoc / getDocs) — read-only.", "info");

  try {
    const issue = await loadStoredIssueById(issueId);
    if (token !== detailLoadToken) {
      return;
    }
    if (!issue) {
      els.detailPre.textContent =
        "Issue document not found. It may have been cleared from the emulator.";
      els.auditPre.textContent = "";
      setDetailStatus("Issue missing in Firestore.", "error");
      setBoardStatus(`Issue ${issueId} not found.`, "error");
      return;
    }

    els.detailPre.textContent = formatIssueDetailLines(issue).join("\n");

    try {
      const { events, skippedInvalid } = await listIssueAuditEvents(issueId);
      if (token !== detailLoadToken) {
        return;
      }
      renderAuditHistory(events, skippedInvalid);
      setDetailStatus(
        `Detail loaded for ${issue.id} · ${events.length} audit event(s) · read-only`,
        "ok",
      );
      setBoardStatus(`Selected issue ${issue.id} (read-only detail + audit).`, "ok");
    } catch (auditErr) {
      if (token !== detailLoadToken) {
        return;
      }
      els.auditPre.textContent = formatPersistenceError(auditErr);
      setDetailStatus(
        "Issue fields loaded, but audit history read failed.",
        "error",
      );
      setBoardStatus(`Selected issue ${issue.id}; audit read failed.`, "error");
    }
  } catch (err) {
    if (token !== detailLoadToken) {
      return;
    }
    els.detailPre.textContent = formatPersistenceError(err);
    els.auditPre.textContent = "";
    setDetailStatus("Failed to load issue detail.", "error");
    setBoardStatus(formatPersistenceError(err), "error");
  }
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
      clearDetailPanel();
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
      void loadAndRenderDetail(issue.id);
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
      selectedId = null;
      clearDetailPanel();
    } else if (!els?.detailEl.hidden) {
      // Keep existing detail visible while filters change; do not re-fetch unless selected.
      // Selection click performs the authoritative getDoc + audit read.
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
    selectedId = null;
    renderBoardList([]);
    clearDetailPanel();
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
    detailStatusEl: $("gate42-detail-status"),
    detailPre: $("gate42-detail-pre") as HTMLPreElement,
    auditPre: $("gate42-audit-pre") as HTMLPreElement,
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
