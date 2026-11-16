import {
  DEFAULT_BOARD_FILTERS,
  ISSUE_STATUSES,
  UNRESOLVED_STATUSES,
  collectResponsibleOptions,
  displayResponsiblePerson,
  filterStoredIssues,
  formatIssueHiddenByFilterMessage,
  type BoardFilters,
  type IssueLifecycleStatus,
  type StoredIssue,
} from "./domain/board";
import {
  formatAuditEventLines,
  formatIssueDetailLines,
  type StoredAuditEvent,
} from "./domain/detail";
import {
  DEMO_ACTOR_ROLES,
  listAllowedTransitionsForDemoRole,
  type DemoActorRole,
} from "./domain/lifecycle";
import {
  formatPersistenceError,
  getPersistenceStatus,
  listIssueAuditEvents,
  listStoredIssues,
  loadStoredIssueById,
  persistLifecycleTransition,
} from "./issue-persistence";
import { showWorkspace } from "./shell";

const ISSUES_CHANGED_EVENT = "fieldproof:issues-changed";
/** Sync Capture "Last saved issue" panel after lifecycle writes (no circular import). */
export const SAVED_ISSUE_SYNC_EVENT = "fieldproof:saved-issue-sync";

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
  transitionPanel: HTMLElement;
  currentStatusEl: HTMLElement;
  actorLabelInput: HTMLInputElement;
  actorRoleSelect: HTMLSelectElement;
  nextStatusSelect: HTMLSelectElement;
  reasonInput: HTMLInputElement;
  notesInput: HTMLTextAreaElement;
  confirmRow: HTMLElement;
  confirmInput: HTMLInputElement;
  applyBtn: HTMLButtonElement;
  transitionStatusEl: HTMLElement;
};

let els: Gate42Elements | null = null;
let allIssues: StoredIssue[] = [];
let filters: BoardFilters = { ...DEFAULT_BOARD_FILTERS };
let selectedId: string | null = null;
let selectedIssue: StoredIssue | null = null;
let busy = false;
let transitionBusy = false;
let detailLoadToken = 0;

function $(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) {
    throw new Error(`Missing GATE 4.2/4.4b element #${id}`);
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

function setTransitionStatus(
  message: string,
  kind: "info" | "error" | "ok" = "info",
): void {
  if (!els) {
    return;
  }
  els.transitionStatusEl.textContent = message;
  els.transitionStatusEl.dataset.kind = kind;
}

function selectedDemoRole(): DemoActorRole {
  const value = els?.actorRoleSelect.value ?? "Worker";
  return (DEMO_ACTOR_ROLES as readonly string[]).includes(value)
    ? (value as DemoActorRole)
    : "Worker";
}

function transitionRequiresConfirmation(
  from: IssueLifecycleStatus,
  to: IssueLifecycleStatus,
): boolean {
  return (
    (from === "BLOCKED" && to === "READY_TO_RESUME") ||
    (from === "PENDING_VERIFICATION" && to === "VERIFIED_CLOSED")
  );
}

function syncTransitionForm(issue: StoredIssue | null): void {
  if (!els) {
    return;
  }

  if (!issue) {
    els.currentStatusEl.textContent = "—";
    els.nextStatusSelect.replaceChildren();
    els.confirmRow.hidden = true;
    els.confirmInput.checked = false;
    els.applyBtn.disabled = true;
    return;
  }

  els.currentStatusEl.textContent = issue.status;
  const role = selectedDemoRole();
  const allowed = listAllowedTransitionsForDemoRole(issue.status, role);
  const previousNext = els.nextStatusSelect.value;
  els.nextStatusSelect.replaceChildren();

  if (allowed.length === 0) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = `No transitions for demo role ${role}`;
    els.nextStatusSelect.append(option);
    els.confirmRow.hidden = true;
    els.confirmInput.checked = false;
    els.applyBtn.disabled = true;
    return;
  }

  for (const status of allowed) {
    const option = document.createElement("option");
    option.value = status;
    option.textContent = status;
    els.nextStatusSelect.append(option);
  }
  els.nextStatusSelect.value = allowed.includes(
    previousNext as IssueLifecycleStatus,
  )
    ? previousNext
    : allowed[0];

  const next = els.nextStatusSelect.value as IssueLifecycleStatus;
  const needsConfirm = transitionRequiresConfirmation(issue.status, next);
  els.confirmRow.hidden = !needsConfirm;
  if (!needsConfirm) {
    els.confirmInput.checked = false;
  }
  els.applyBtn.disabled = transitionBusy;
}

function syncDetailPlaceholder(): void {
  const placeholder = document.getElementById("board-detail-placeholder");
  if (!placeholder || !els) {
    return;
  }
  placeholder.hidden = !els.detailEl.hidden;
}

function clearDetailPanel(): void {
  if (!els) {
    return;
  }
  els.detailEl.hidden = true;
  els.detailPre.textContent = "";
  els.auditPre.textContent = "";
  selectedIssue = null;
  syncTransitionForm(null);
  setDetailStatus("", "info");
  setTransitionStatus("", "info");
  syncDetailPlaceholder();
}

function renderAuditHistory(
  events: StoredAuditEvent[],
  skippedInvalid: number,
): void {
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
  syncDetailPlaceholder();
  els.detailPre.textContent = "Loading issue detail from Firestore…";
  els.auditPre.textContent = "Loading audit history…";
  selectedIssue = null;
  syncTransitionForm(null);
  setDetailStatus("Reading issue + audit (getDoc / getDocs).", "info");
  // Keep the judge on the Issue Board workspace when opening a record.
  showWorkspace("board");

  try {
    const issue = await loadStoredIssueById(issueId);
    if (token !== detailLoadToken) {
      return;
    }
    if (!issue) {
      els.detailPre.textContent =
        "Issue document not found. It may have been cleared from the emulator.";
      els.auditPre.textContent = "";
      selectedIssue = null;
      syncTransitionForm(null);
      setDetailStatus("Issue missing in Firestore.", "error");
      setBoardStatus(`Issue ${issueId} not found.`, "error");
      return;
    }

    selectedIssue = issue;
    els.detailPre.textContent = formatIssueDetailLines(issue).join("\n");
    syncTransitionForm(issue);

    try {
      const { events, skippedInvalid } = await listIssueAuditEvents(issueId);
      if (token !== detailLoadToken) {
        return;
      }
      renderAuditHistory(events, skippedInvalid);
      if (!warnIfSelectedHiddenByFilter()) {
        setDetailStatus(
          `Detail loaded for ${issue.id} · status ${issue.status} · ${events.length} audit event(s)`,
          "ok",
        );
        setBoardStatus(`Selected issue ${issue.id}.`, "ok");
      }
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
    selectedIssue = null;
    syncTransitionForm(null);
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
    const hiddenSelected =
      selectedId != null
        ? (allIssues.find((issue) => issue.id === selectedId) ?? null)
        : null;
    if (hiddenSelected) {
      els.emptyEl.textContent = formatIssueHiddenByFilterMessage(
        hiddenSelected,
        filters,
      );
    } else {
      els.emptyEl.textContent =
        allIssues.length === 0
          ? "No issues in Firestore yet. Confirm and Save one in GATE 4.1 first."
          : "No issues match the current filters.";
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
    const statusPill = document.createElement("span");
    statusPill.className = "issue-status-pill";
    statusPill.textContent = issue.status;
    const metaStatus = document.createElement("span");
    metaStatus.className = "issue-card-meta";
    metaStatus.textContent = `Blocker: ${issue.blocker ? "yes" : "no"}`;
    const metaLocation = document.createElement("span");
    metaLocation.className = "issue-card-meta";
    metaLocation.textContent = `Location: ${issue.locationLabel} · Owner: ${displayResponsiblePerson(issue)}`;
    const metaNext = document.createElement("span");
    metaNext.className = "issue-card-meta";
    metaNext.textContent = `Next: ${issue.suggestedNextAction} · Created: ${issue.createdAt}`;
    button.append(titleEl, statusPill, metaStatus, metaLocation, metaNext);
    button.addEventListener("click", () => {
      selectedId = issue.id;
      renderBoardList(filterStoredIssues(allIssues, filters));
      void loadAndRenderDetail(issue.id);
    });
    els.listEl.append(button);
  }
}

function warnIfSelectedHiddenByFilter(): string | null {
  if (!selectedId) {
    return null;
  }
  const filtered = filterStoredIssues(allIssues, filters);
  const selected = filtered.find((issue) => issue.id === selectedId) ?? null;
  const stillExists =
    allIssues.find((issue) => issue.id === selectedId) ?? null;
  if (!selected && stillExists) {
    const message = formatIssueHiddenByFilterMessage(stillExists, filters);
    setDetailStatus(message, "info");
    setBoardStatus(message, "info");
    return message;
  }
  if (!selected && !stillExists) {
    selectedId = null;
    clearDetailPanel();
  }
  return null;
}

function applyFiltersAndRender(note?: string): void {
  filters = currentFiltersFromUi();
  const filtered = filterStoredIssues(allIssues, filters);
  renderBoardList(filtered);

  const hiddenByFilterMessage = warnIfSelectedHiddenByFilter();
  if (!hiddenByFilterMessage && note) {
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

    if (selectedId) {
      void loadAndRenderDetail(selectedId);
    }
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

function newClientRequestId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `status-${crypto.randomUUID()}`;
  }
  return `status-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function applyHumanTransition(): Promise<void> {
  if (!els || !selectedIssue || transitionBusy) {
    return;
  }

  const issueSnapshot = selectedIssue;
  const toStatus = els.nextStatusSelect.value as IssueLifecycleStatus;
  if (!toStatus) {
    setTransitionStatus("Select an allowed next status for this demo role.", "error");
    return;
  }

  const persistence = getPersistenceStatus();
  if (!persistence.ready || !persistence.usingEmulator) {
    setTransitionStatus(
      persistence.message ||
        "GATE 4.4b refused write: Firestore emulator is required.",
      "error",
    );
    return;
  }

  transitionBusy = true;
  els.applyBtn.disabled = true;
  setTransitionStatus("Applying human transition (emulator transaction)…", "info");

  const clientRequestId = newClientRequestId();
  const result = await persistLifecycleTransition({
    issueId: issueSnapshot.id,
    expectedStatus: issueSnapshot.status,
    toStatus,
    actor: {
      label: els.actorLabelInput.value,
      role: selectedDemoRole(),
    },
    reason: els.reasonInput.value,
    notes: els.notesInput.value,
    explicitConfirmation: els.confirmInput.checked ? true : undefined,
    nowIso: new Date().toISOString(),
    clientRequestId,
  });

  transitionBusy = false;

  if (!result.ok) {
    syncTransitionForm(selectedIssue);
    setTransitionStatus(`${result.code}: ${result.error}`, "error");
    setDetailStatus("Transition rejected — persisted issue unchanged.", "error");
    return;
  }

  els.confirmInput.checked = false;
  els.reasonInput.value = "";
  els.notesInput.value = "";
  setTransitionStatus(
    result.alreadyApplied
      ? `Already applied ${result.audit.previousStatus} → ${result.audit.nextStatus} (idempotent).`
      : `Persisted ${result.audit.previousStatus} → ${result.audit.nextStatus}.`,
    "ok",
  );
  setDetailStatus(
    `Status now ${result.issue.status} (from emulator). Refreshing board + audit…`,
    "ok",
  );

  selectedId = result.issue.id;
  await refreshIssueBoard("event");
  notifySavedIssueSync();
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
    transitionPanel: $("gate44-transition"),
    currentStatusEl: $("gate44-current-status"),
    actorLabelInput: $("gate44-actor-label") as HTMLInputElement,
    actorRoleSelect: $("gate44-actor-role") as HTMLSelectElement,
    nextStatusSelect: $("gate44-next-status") as HTMLSelectElement,
    reasonInput: $("gate44-reason") as HTMLInputElement,
    notesInput: $("gate44-notes") as HTMLTextAreaElement,
    confirmRow: $("gate44-confirm-row"),
    confirmInput: $("gate44-confirm") as HTMLInputElement,
    applyBtn: $("gate44-apply") as HTMLButtonElement,
    transitionStatusEl: $("gate44-status"),
  };

  populateStatusFilter();
  els.blockerFilter.value = DEFAULT_BOARD_FILTERS.blocker;
  populateResponsibleFilterOptions([]);
  syncTransitionForm(null);
  syncDetailPlaceholder();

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
  els.actorRoleSelect.addEventListener("change", () => {
    syncTransitionForm(selectedIssue);
  });
  els.nextStatusSelect.addEventListener("change", () => {
    if (!els || !selectedIssue) {
      return;
    }
    const next = els.nextStatusSelect.value as IssueLifecycleStatus;
    const needsConfirm = transitionRequiresConfirmation(
      selectedIssue.status,
      next,
    );
    els.confirmRow.hidden = !needsConfirm;
    if (!needsConfirm) {
      els.confirmInput.checked = false;
    }
  });
  els.applyBtn.addEventListener("click", () => {
    void applyHumanTransition();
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

/** Ask GATE 4.1 saved-issue panel to re-read persisted status (read-only getDoc). */
export function notifySavedIssueSync(): void {
  window.dispatchEvent(new CustomEvent(SAVED_ISSUE_SYNC_EVENT));
}
