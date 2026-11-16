import { getFirebaseServices } from "./firebase";
import { analyzeIssueWithHybridAi } from "./gate41-analyze";
import {
  buildConfirmedOpenIssue,
  type AiIssueProposalView,
  type FixtureId,
} from "./domain/issue";
import {
  formatPersistenceError,
  getPersistenceStatus,
  loadStoredIssueById,
  readLastIssueId,
  saveConfirmedOpenIssue,
} from "./issue-persistence";
import {
  SAVED_ISSUE_SYNC_EVENT,
  notifyIssuesChanged,
} from "./gate42-ui";
import type { StoredIssue } from "./domain/board";

type Gate41Elements = {
  root: HTMLElement;
  fixtureSelect: HTMLSelectElement;
  noteInput: HTMLTextAreaElement;
  locationInput: HTMLInputElement;
  analyzeBtn: HTMLButtonElement;
  statusEl: HTMLElement;
  proposalPanel: HTMLElement;
  inferenceSourceEl: HTMLElement;
  aiLocationEl: HTMLElement;
  titleInput: HTMLInputElement;
  descriptionInput: HTMLTextAreaElement;
  categoryInput: HTMLInputElement;
  blockerInput: HTMLInputElement;
  nextActionInput: HTMLTextAreaElement;
  confirmBtn: HTMLButtonElement;
  rejectBtn: HTMLButtonElement;
  savedPanel: HTMLElement;
  savedPre: HTMLPreElement;
  reloadBtn: HTMLButtonElement;
  reloadStatusEl: HTMLElement;
  persistenceEl: HTMLElement;
};

let els: Gate41Elements | null = null;
let activeProposal: AiIssueProposalView | null = null;
let busy = false;
let manualReloadCount = 0;

function $(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) {
    throw new Error(`Missing GATE 4.1 element #${id}`);
  }
  return node;
}

function setStatus(message: string, kind: "info" | "error" | "ok" = "info"): void {
  if (!els) {
    return;
  }
  els.statusEl.textContent = message;
  els.statusEl.dataset.kind = kind;
}

function setReloadStatus(
  message: string,
  kind: "info" | "error" | "ok" = "info",
): void {
  if (!els) {
    return;
  }
  // Force a DOM text change so repeated successful reloads remain perceptible
  // to users and to aria-live regions even when the issue payload is unchanged.
  els.reloadStatusEl.textContent = "";
  els.reloadStatusEl.dataset.kind = kind;
  els.reloadStatusEl.textContent = message;
}

function clearReloadStatus(): void {
  if (!els) {
    return;
  }
  els.reloadStatusEl.textContent = "";
  els.reloadStatusEl.dataset.kind = "info";
}

function setBusy(next: boolean): void {
  busy = next;
  if (!els) {
    return;
  }
  els.analyzeBtn.disabled = next;
  els.confirmBtn.disabled = next || !activeProposal;
  els.rejectBtn.disabled = next || !activeProposal;
  els.reloadBtn.disabled = next;
  els.fixtureSelect.disabled = next;
  els.noteInput.disabled = next;
  els.locationInput.disabled = next;
}

function renderPersistenceBanner(): void {
  if (!els) {
    return;
  }
  const status = getPersistenceStatus();
  els.persistenceEl.textContent = status.message;
  els.persistenceEl.dataset.kind = status.ready ? "ok" : "error";
}

function clearProposalUi(): void {
  activeProposal = null;
  if (!els) {
    return;
  }
  els.proposalPanel.hidden = true;
  els.confirmBtn.disabled = true;
  els.rejectBtn.disabled = true;
  els.inferenceSourceEl.textContent = "—";
  els.aiLocationEl.textContent = "—";
  els.titleInput.value = "";
  els.descriptionInput.value = "";
  els.categoryInput.value = "";
  els.blockerInput.checked = false;
  els.nextActionInput.value = "";
}

function showProposal(view: AiIssueProposalView): void {
  activeProposal = view;
  if (!els) {
    return;
  }
  els.proposalPanel.hidden = false;
  els.confirmBtn.disabled = false;
  els.rejectBtn.disabled = false;
  els.inferenceSourceEl.textContent = view.inferenceSource;
  els.aiLocationEl.textContent = view.aiSuggestedLocation;
  els.titleInput.value = view.proposal.title;
  els.descriptionInput.value = view.proposal.description;
  els.categoryInput.value = view.proposal.category;
  els.blockerInput.checked = view.proposal.blocker;
  els.nextActionInput.value = view.proposal.suggestedNextAction;
  setStatus(
    `AI proposal ready (${view.elapsedMs} ms). All AI fields are unverified. Worker location remains authoritative.`,
    "ok",
  );
}

function renderSavedIssue(
  issue: Pick<
    StoredIssue,
    | "id"
    | "status"
    | "humanConfirmed"
    | "inferenceSource"
    | "locationLabel"
    | "aiSuggestedLocation"
    | "title"
    | "description"
    | "category"
    | "blocker"
    | "suggestedNextAction"
    | "originalNote"
    | "syntheticFixtureId"
    | "createdAt"
    | "updatedAt"
  >,
): void {
  if (!els) {
    return;
  }
  els.savedPanel.hidden = false;
  els.savedPre.textContent = [
    `id: ${issue.id}`,
    `status: ${issue.status}`,
    `humanConfirmed: ${issue.humanConfirmed}`,
    `inferenceSource: ${issue.inferenceSource}`,
    `locationLabel (worker authoritative): ${issue.locationLabel}`,
    `aiSuggestedLocation (not authoritative): ${issue.aiSuggestedLocation}`,
    `title: ${issue.title}`,
    `description: ${issue.description}`,
    `category: ${issue.category}`,
    `blocker: ${issue.blocker}`,
    `suggestedNextAction: ${issue.suggestedNextAction}`,
    `originalNote: ${issue.originalNote}`,
    `syntheticFixtureId: ${issue.syntheticFixtureId}`,
    `createdAt: ${issue.createdAt}`,
    `updatedAt: ${issue.updatedAt}`,
  ].join("\n");
}

async function onAnalyze(): Promise<void> {
  if (!els || busy) {
    return;
  }
  clearProposalUi();
  clearReloadStatus();
  setBusy(true);
  setStatus("Running Firebase Hybrid inference (PREFER_ON_DEVICE)…");

  try {
    const result = await analyzeIssueWithHybridAi({
      fixtureId: els.fixtureSelect.value as FixtureId,
      workerNote: els.noteInput.value,
      locationLabel: els.locationInput.value,
    });
    if (!result.ok) {
      setStatus(result.error, "error");
      return;
    }
    showProposal(result.view);
  } finally {
    setBusy(false);
  }
}

async function onConfirm(): Promise<void> {
  if (!els || !activeProposal || busy) {
    return;
  }
  clearReloadStatus();
  setBusy(true);
  setStatus("Validating human confirmation…");

  try {
    const built = buildConfirmedOpenIssue({
      proposalSessionId: activeProposal.proposalSessionId,
      worker: activeProposal.worker,
      inferenceSource: activeProposal.inferenceSource,
      aiSuggestedLocation: activeProposal.aiSuggestedLocation,
      edited: {
        title: els.titleInput.value,
        description: els.descriptionInput.value,
        category: els.categoryInput.value,
        blocker: els.blockerInput.checked,
        suggestedNextAction: els.nextActionInput.value,
      },
    });
    if (!built.ok) {
      setStatus(built.error, "error");
      return;
    }

    const saved = await saveConfirmedOpenIssue(built.issue, built.audit);
    renderSavedIssue(saved);
    setStatus(
      `Issue saved as OPEN (id=${saved.id}). Open Issue Board to track it. Reject never writes; repeat Confirm is idempotent for this proposal.`,
      "ok",
    );
    notifyIssuesChanged();
    // Clear proposal so accidental re-confirm of a new edit path requires re-analyze.
    // Keep saved panel. Idempotency still holds if same session id is confirmed again before clear.
    clearProposalUi();
  } catch (err) {
    setStatus(formatPersistenceError(err), "error");
  } finally {
    setBusy(false);
  }
}

function onReject(): void {
  if (!activeProposal) {
    return;
  }
  clearProposalUi();
  clearReloadStatus();
  setStatus(
    "Proposal rejected. No Firestore record was created.",
    "info",
  );
}

async function onReloadSaved(
  source: "manual" | "startup" | "sync" = "manual",
): Promise<void> {
  if (!els) {
    return;
  }
  if (busy) {
    if (source === "manual") {
      setReloadStatus("Reload already in progress…", "info");
    }
    return;
  }
  setBusy(true);
  const loadingMessage =
    source === "startup"
      ? "Restoring saved issue from Firestore on page load..."
      : source === "sync"
        ? "Syncing saved-issue panel with persisted status…"
        : "Loading issue from Firestore...";
  if (source !== "sync") {
    setStatus(
      source === "startup"
        ? "Restoring last saved issue after page load…"
        : "Loading saved issue from Firestore emulator…",
    );
  }
  setReloadStatus(loadingMessage, "info");
  try {
    const id = readLastIssueId();
    if (!id) {
      const message =
        "No saved issue id in this browser. Confirm and Save an issue first.";
      setStatus(message, "error");
      setReloadStatus(message, "error");
      return;
    }
    // Fresh emulator getDoc via loadStoredIssueById (manual, startup, post-transition sync).
    const issue = await loadStoredIssueById(id);
    if (!issue) {
      const message = `No issue found for id=${id}. Emulator data may have been cleared.`;
      setStatus(message, "error");
      setReloadStatus(message, "error");
      return;
    }
    renderSavedIssue(issue);
    const reloadedAt = new Date().toISOString();
    if (source === "startup") {
      setStatus(
        `Restored issue ${issue.id} (status ${issue.status}) automatically after page load.`,
        "ok",
      );
      setReloadStatus(
        `Automatic restore at ${reloadedAt} — status ${issue.status}.`,
        "ok",
      );
    } else if (source === "sync") {
      setReloadStatus(
        `Synced saved-issue panel at ${reloadedAt} — persisted status ${issue.status}.`,
        "ok",
      );
    } else {
      manualReloadCount += 1;
      setStatus(
        `Manual reload #${manualReloadCount} loaded issue ${issue.id} (status ${issue.status}).`,
        "ok",
      );
      setReloadStatus(
        `Manual reload #${manualReloadCount} OK at ${reloadedAt} — status ${issue.status}`,
        "ok",
      );
    }
  } catch (err) {
    const message = formatPersistenceError(err);
    setStatus(message, "error");
    setReloadStatus(message, "error");
  } finally {
    setBusy(false);
  }
}

export function initializeGate41Ui(): void {
  els = {
    root: $("gate41"),
    fixtureSelect: $("gate41-fixture") as HTMLSelectElement,
    noteInput: $("gate41-note") as HTMLTextAreaElement,
    locationInput: $("gate41-location") as HTMLInputElement,
    analyzeBtn: $("gate41-analyze") as HTMLButtonElement,
    statusEl: $("gate41-status"),
    proposalPanel: $("gate41-proposal"),
    inferenceSourceEl: $("gate41-inference-source"),
    aiLocationEl: $("gate41-ai-location"),
    titleInput: $("gate41-title") as HTMLInputElement,
    descriptionInput: $("gate41-description") as HTMLTextAreaElement,
    categoryInput: $("gate41-category") as HTMLInputElement,
    blockerInput: $("gate41-blocker") as HTMLInputElement,
    nextActionInput: $("gate41-next-action") as HTMLTextAreaElement,
    confirmBtn: $("gate41-confirm") as HTMLButtonElement,
    rejectBtn: $("gate41-reject") as HTMLButtonElement,
    savedPanel: $("gate41-saved"),
    savedPre: $("gate41-saved-pre") as HTMLPreElement,
    reloadBtn: $("gate41-reload") as HTMLButtonElement,
    reloadStatusEl: $("gate41-reload-status"),
    persistenceEl: $("gate41-persistence"),
  };

  // Ensure Firebase services (and emulator connection attempt) are initialized.
  getFirebaseServices();
  renderPersistenceBanner();

  els.analyzeBtn.addEventListener("click", () => {
    void onAnalyze();
  });
  els.confirmBtn.addEventListener("click", () => {
    void onConfirm();
  });
  els.rejectBtn.addEventListener("click", () => {
    onReject();
  });
  els.reloadBtn.addEventListener("click", () => {
    void onReloadSaved("manual");
  });
  window.addEventListener(SAVED_ISSUE_SYNC_EVENT, () => {
    void onReloadSaved("sync");
  });

  setBusy(false);

  // Auto-restore last issue after refresh when emulator is ready.
  // This is distinct from a manual Reload click.
  const status = getPersistenceStatus();
  if (status.ready && readLastIssueId()) {
    void onReloadSaved("startup");
  } else {
    setStatus(
      "Enter a worker note + location, choose a synthetic fixture, then Analyze with AI. Confirm writes only after human review.",
      "info",
    );
  }
}
