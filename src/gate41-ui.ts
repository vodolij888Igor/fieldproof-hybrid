import { getFirebaseServices } from "./firebase";
import { analyzeIssueWithHybridAi } from "./gate41-analyze";
import { getFixturePreviewDataUrl } from "./fixtures";
import {
  buildConfirmedOpenIssue,
  type AiIssueProposalView,
  type CaptureImageRef,
  type FixtureId,
} from "./domain/issue";
import {
  SCENARIO_DEFINITIONS,
  buildScenarioSample,
  fixtureIdForScenario,
  getScenarioById,
  hasUnsavedScenarioEdits,
  isScenarioId,
  tryScenarioIdFromFixtureId,
  type FixtureMime,
  type ScenarioId,
} from "./domain/scenarios";
import {
  validateUserImageBytes,
  validatedUserImageToDataUrl,
  type ValidatedUserImage,
} from "./domain/user-image";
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
import {
  TEST_PROPOSAL_INFERENCE_SOURCE,
  isE2ETestProposalEnabled,
  redactUidFingerprint,
} from "./e2e-test-proposal";

type Gate41Elements = {
  root: HTMLElement;
  scenarioSelect: HTMLSelectElement;
  mimeSelect: HTMLSelectElement;
  fixtureHidden: HTMLInputElement;
  attachmentHint: HTMLElement;
  userImageInput: HTMLInputElement;
  userPreviewWrap: HTMLElement;
  userPreviewImg: HTMLImageElement;
  userImageMeta: HTMLElement;
  removeImageBtn: HTMLButtonElement;
  previewImg: HTMLImageElement;
  scenarioSummary: HTMLElement;
  loadSampleBtn: HTMLButtonElement;
  clearDemoBtn: HTMLButtonElement;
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
  e2eTestProposalBtn: HTMLButtonElement;
  proposalHeading: HTMLElement;
  proposalBadge: HTMLElement;
};

type ActiveImage =
  | { kind: "none" }
  | { kind: "synthetic_fixture"; fixtureId: FixtureId }
  | {
      kind: "user_upload";
      image: ValidatedUserImage;
      previewDataUrl: string;
    };

let els: Gate41Elements | null = null;
let activeProposal: AiIssueProposalView | null = null;
let busy = false;
let manualReloadCount = 0;
/** Demo whose sample currently matches note/location after an explicit Load Example. */
let loadedSampleScenarioId: ScenarioId | null = null;
/** Single authoritative active image for Analyze (user upload XOR demo fixture). */
let activeImage: ActiveImage = { kind: "none" };
/** Monotonic token so overlapping demo preview refreshes cannot apply stale images. */
let previewGeneration = 0;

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

function browsedScenarioId(): ScenarioId {
  if (!els) {
    return "missing-pipe-coupling";
  }
  const value = els.scenarioSelect.value;
  return isScenarioId(value) ? value : "missing-pipe-coupling";
}

function browsedMime(): FixtureMime {
  if (!els) {
    return "image/jpeg";
  }
  return els.mimeSelect.value === "image/png" ? "image/png" : "image/jpeg";
}

function captureImageRefFromActive(): CaptureImageRef | null {
  if (activeImage.kind === "synthetic_fixture") {
    return { kind: "synthetic_fixture", fixtureId: activeImage.fixtureId };
  }
  if (activeImage.kind === "user_upload") {
    return {
      kind: "user_upload",
      mimeType: activeImage.image.mimeType,
      fileName: activeImage.image.fileName,
      byteLength: activeImage.image.byteLength,
    };
  }
  return null;
}

function syncAttachmentHint(): void {
  if (!els) {
    return;
  }
  if (activeImage.kind === "none") {
    els.fixtureHidden.value = "";
    els.attachmentHint.textContent =
      "No active image. Select a JPEG/PNG above, or optionally load a demo example below.";
    els.userPreviewWrap.hidden = true;
    els.userPreviewImg.removeAttribute("src");
    els.userImageMeta.textContent = "";
    return;
  }
  if (activeImage.kind === "user_upload") {
    els.fixtureHidden.value = "";
    els.attachmentHint.textContent = `Active image: worker-supplied ${activeImage.image.mimeType} “${activeImage.image.fileName}” (${activeImage.image.byteLength} bytes, ${activeImage.image.width}×${activeImage.image.height}). Not a synthetic fixture.`;
    els.userPreviewWrap.hidden = false;
    els.userPreviewImg.src = activeImage.previewDataUrl;
    els.userPreviewImg.alt = `Selected field image: ${activeImage.image.fileName}`;
    els.userImageMeta.textContent = `${activeImage.image.fileName} · ${activeImage.image.mimeType} · ${activeImage.image.width}×${activeImage.image.height} · ${activeImage.image.byteLength} bytes`;
    return;
  }
  els.fixtureHidden.value = activeImage.fixtureId;
  const scenarioId = tryScenarioIdFromFixtureId(activeImage.fixtureId);
  const name = scenarioId ? getScenarioById(scenarioId).name : activeImage.fixtureId;
  els.attachmentHint.textContent = `Active image: synthetic demo “${name}” (${activeImage.fixtureId}). Remove via Clear demo attachment, or replace by selecting a worker JPEG/PNG.`;
  els.userPreviewWrap.hidden = true;
  els.userPreviewImg.removeAttribute("src");
  els.userImageMeta.textContent = "";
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
  els.scenarioSelect.disabled = next;
  els.mimeSelect.disabled = next;
  els.loadSampleBtn.disabled = next;
  els.clearDemoBtn.disabled = next;
  els.userImageInput.disabled = next;
  els.removeImageBtn.disabled = next;
  els.noteInput.disabled = next;
  els.locationInput.disabled = next;
}

function renderPersistenceBanner(): void {
  if (!els) {
    return;
  }
  const status = getPersistenceStatus();
  els.persistenceEl.replaceChildren();
  if (status.ready) {
    els.persistenceEl.className = "banner banner-compact";
    els.persistenceEl.dataset.kind = "ok";
    const details = document.createElement("details");
    details.className = "tech-details";
    const summary = document.createElement("summary");
    summary.textContent = "Development persistence connected";
    const body = document.createElement("p");
    body.textContent = status.message;
    details.append(summary, body);
    els.persistenceEl.append(details);
    return;
  }
  els.persistenceEl.className = "banner";
  els.persistenceEl.dataset.kind = "error";
  els.persistenceEl.textContent = status.message;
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
  delete els.inferenceSourceEl.dataset.source;
  els.aiLocationEl.textContent = "—";
  if (els.proposalBadge) {
    els.proposalBadge.dataset.kind = "ai";
    els.proposalBadge.textContent =
      "AI PROPOSAL — unverified · human review required";
  }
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
  const sourceKey = view.inferenceSource.trim().toLowerCase();
  if (sourceKey === "on_device" || sourceKey === "in_cloud") {
    els.inferenceSourceEl.dataset.source = sourceKey;
  } else if (view.inferenceSource === TEST_PROPOSAL_INFERENCE_SOURCE) {
    els.inferenceSourceEl.dataset.source = "test";
  } else {
    els.inferenceSourceEl.dataset.source = "other";
  }
  els.aiLocationEl.textContent = view.aiSuggestedLocation;
  els.titleInput.value = view.proposal.title;
  els.descriptionInput.value = view.proposal.description;
  els.categoryInput.value = view.proposal.category;
  els.blockerInput.checked = view.proposal.blocker;
  els.nextActionInput.value = view.proposal.suggestedNextAction;
  const isTestProposal = view.inferenceSource === TEST_PROPOSAL_INFERENCE_SOURCE;
  els.proposalHeading.textContent = isTestProposal
    ? "Human review — TEST PROPOSAL — NOT AI INFERENCE"
    : "Human review — AI proposal (unverified)";
  els.proposalBadge.dataset.kind = isTestProposal ? "test" : "ai";
  els.proposalBadge.textContent = isTestProposal
    ? "TEST PROPOSAL — NOT AI INFERENCE · human review required"
    : "AI PROPOSAL — unverified · human review required";
  setStatus(
    isTestProposal
      ? "TEST PROPOSAL ready (not AI inference). Human Confirm still required. Worker location remains authoritative."
      : `AI proposal ready (${view.elapsedMs} ms). All AI fields are unverified. Worker location remains authoritative.`,
    "ok",
  );
}

/**
 * DEV/E2E only: inject a synthetic proposal at the human-review boundary.
 * Does not call Hybrid SDK and does not auto-save.
 */
function injectE2ETestProposal(): { ok: true } | { ok: false; error: string } {
  if (!isE2ETestProposalEnabled()) {
    return {
      ok: false,
      error: "E2E test proposal injection is disabled outside visitor DEV E2E mode.",
    };
  }
  if (!els) {
    return { ok: false, error: "Capture UI is not initialized." };
  }
  if (activeImage.kind === "none") {
    return {
      ok: false,
      error: "Load a synthetic demo fixture before injecting the test proposal.",
    };
  }
  const workerImage: CaptureImageRef =
    activeImage.kind === "synthetic_fixture"
      ? { kind: "synthetic_fixture", fixtureId: activeImage.fixtureId }
      : {
          kind: "user_upload",
          mimeType: activeImage.image.mimeType,
          fileName: activeImage.image.fileName,
          byteLength: activeImage.image.byteLength,
        };
  const note = els.noteInput.value.trim() || "E2E synthetic worker note";
  const location = els.locationInput.value.trim() || "Bay E2E-1";
  els.noteInput.value = note;
  els.locationInput.value = location;

  const view: AiIssueProposalView = {
    proposalSessionId: `e2e-${crypto.randomUUID()}`,
    inferenceSource: TEST_PROPOSAL_INFERENCE_SOURCE,
    proposal: {
      title: "E2E synthetic confirmed issue",
      description: "TEST PROPOSAL — NOT AI INFERENCE. Synthetic review fixture only.",
      category: "general",
      location: "AI suggestion ignored on confirm",
      blocker: false,
      suggestedNextAction: "Assign owner and track lifecycle",
      requiresHumanReview: true,
    },
    aiSuggestedLocation: "AI suggestion ignored on confirm",
    rawResponseText: "TEST PROPOSAL — NOT AI INFERENCE",
    elapsedMs: 0,
    worker: {
      workerNote: note,
      locationLabel: location,
      image: workerImage,
    },
  };
  showProposal(view);
  return { ok: true };
}

function installE2EHooks(): void {
  if (!isE2ETestProposalEnabled() || !els) {
    return;
  }
  els.e2eTestProposalBtn.hidden = false;
  els.e2eTestProposalBtn.addEventListener("click", () => {
    const result = injectE2ETestProposal();
    if (!result.ok) {
      setStatus(result.error, "error");
    }
  });

  const api = {
    injectTestProposal: injectE2ETestProposal,
    getFingerprint() {
      const status = getPersistenceStatus();
      return {
        mode: status.mode,
        ready: status.ready,
        usingEmulator: status.usingEmulator,
        host: status.host,
        port: status.port,
        authUidFingerprint: status.authUid
          ? redactUidFingerprint(status.authUid)
          : null,
        lastIssueId: readLastIssueId(),
        testProposalEnabled: true,
        inferenceSourceMarker: TEST_PROPOSAL_INFERENCE_SOURCE,
      };
    },
  };
  (window as unknown as { __FP_E2E__?: typeof api }).__FP_E2E__ = api;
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
    | "imageProvenance"
    | "syntheticFixtureId"
    | "userImageFileName"
    | "userImageMimeType"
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
    `imageProvenance: ${issue.imageProvenance ?? "—"}`,
    `syntheticFixtureId: ${issue.syntheticFixtureId ?? "—"}`,
    `userImageFileName: ${issue.userImageFileName ?? "—"}`,
    `userImageMimeType: ${issue.userImageMimeType ?? "—"}`,
    `createdAt: ${issue.createdAt}`,
    `updatedAt: ${issue.updatedAt}`,
  ].join("\n");
}

/**
 * Refresh the demo-section preview only. Does not change activeImage,
 * note, or location unless Load Example was used.
 */
async function refreshDemoPreview(): Promise<void> {
  if (!els) {
    return;
  }
  const generation = ++previewGeneration;
  const scenarioId = browsedScenarioId();
  const mime = browsedMime();
  const previewFixtureId = fixtureIdForScenario(scenarioId, mime);
  const scenario = getScenarioById(scenarioId);

  els.scenarioSummary.textContent = `${scenario.name} — ${scenario.summary} (SYNTHETIC DEMO DATA)`;

  try {
    const dataUrl = await getFixturePreviewDataUrl(previewFixtureId);
    if (!els || generation !== previewGeneration) {
      return;
    }
    els.previewImg.src = dataUrl;
    els.previewImg.alt = `Synthetic demo preview: ${scenario.name}`;
  } catch (err) {
    if (generation !== previewGeneration) {
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    setStatus(`Could not render demo preview: ${message}`, "error");
  }
}

async function onUserImageSelected(): Promise<void> {
  if (!els || busy) {
    return;
  }
  const file = els.userImageInput.files?.[0];
  // Clearing the input should not wipe an already-accepted active upload unless Remove is used.
  if (!file) {
    return;
  }

  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const validated = validateUserImageBytes({
      fileName: file.name,
      declaredMime: file.type || "",
      bytes,
    });
    if (!validated.ok) {
      els.userImageInput.value = "";
      setStatus(validated.error, "error");
      return;
    }

    // Selecting a worker image replaces any demo fixture attachment. Note/location preserved.
    loadedSampleScenarioId = null;
    activeImage = {
      kind: "user_upload",
      image: validated.value,
      previewDataUrl: validatedUserImageToDataUrl(validated.value),
    };
    syncAttachmentHint();
    setStatus(
      `Loaded worker image “${validated.value.fileName}”. Note and location were preserved. Analyze was not started.`,
      "ok",
    );
  } catch (err) {
    els.userImageInput.value = "";
    const message = err instanceof Error ? err.message : String(err);
    setStatus(`Could not read image file: ${message}`, "error");
  }
}

function onRemoveUserImage(): void {
  if (!els || busy) {
    return;
  }
  if (activeImage.kind !== "user_upload") {
    els.userImageInput.value = "";
    setStatus("No worker image to remove.", "info");
    return;
  }
  activeImage = { kind: "none" };
  els.userImageInput.value = "";
  syncAttachmentHint();
  setStatus(
    "Removed worker image. Note and location were preserved. Select another image or load a demo example before Analyze.",
    "ok",
  );
}

function onLoadExample(): void {
  if (!els || busy) {
    return;
  }
  const scenarioId = browsedScenarioId();
  const mime = browsedMime();
  const note = els.noteInput.value.trim();
  const location = els.locationInput.value.trim();
  const hasExistingText = note.length > 0 || location.length > 0;
  const dirtyVsLoaded =
    loadedSampleScenarioId != null &&
    hasUnsavedScenarioEdits({
      scenarioId: loadedSampleScenarioId,
      workerNote: els.noteInput.value,
      locationLabel: els.locationInput.value,
    });
  const replacingUserImage = activeImage.kind === "user_upload";

  if (
    replacingUserImage ||
    (hasExistingText && (dirtyVsLoaded || loadedSampleScenarioId !== scenarioId))
  ) {
    const proceed = window.confirm(
      replacingUserImage
        ? "Load this demo example? This replaces the active worker image and fills sample note/location."
        : "Load this demo example into the capture form? This replaces your current note and location.",
    );
    if (!proceed) {
      setStatus("Demo load cancelled. Your capture form was kept.", "info");
      return;
    }
  }

  const sample = buildScenarioSample({ scenarioId, mime });
  els.noteInput.value = sample.workerNote;
  els.locationInput.value = sample.locationLabel;
  els.userImageInput.value = "";
  activeImage = { kind: "synthetic_fixture", fixtureId: sample.fixtureId };
  loadedSampleScenarioId = scenarioId;
  syncAttachmentHint();
  void refreshDemoPreview().then(() => {
    const scenario = getScenarioById(scenarioId);
    setStatus(
      `Loaded demo example “${scenario.name}”. You may edit note and location before Analyze. This is optional demo data only.`,
      "ok",
    );
  });
}

function onClearDemoAttachment(): void {
  if (!els || busy) {
    return;
  }
  if (activeImage.kind !== "synthetic_fixture") {
    setStatus("No demo attachment is active.", "info");
    return;
  }
  activeImage = { kind: "none" };
  loadedSampleScenarioId = null;
  syncAttachmentHint();
  setStatus(
    "Cleared demo attachment. Note and location were left unchanged. Select a worker JPEG/PNG or load another demo before Analyze.",
    "ok",
  );
}

function onDemoBrowseChange(): void {
  void refreshDemoPreview();
}

async function onAnalyze(): Promise<void> {
  if (!els || busy) {
    return;
  }
  const imageRef = captureImageRefFromActive();
  if (!imageRef) {
    setStatus(
      "Select a JPEG/PNG field image or explicitly load a demo example before Analyze.",
      "error",
    );
    return;
  }

  clearProposalUi();
  clearReloadStatus();
  setBusy(true);
  setStatus("Running Firebase Hybrid inference (PREFER_ON_DEVICE)…");

  try {
    syncAttachmentHint();
    const result = await analyzeIssueWithHybridAi(
      {
        image: imageRef,
        workerNote: els.noteInput.value,
        locationLabel: els.locationInput.value,
      },
      activeImage.kind === "user_upload"
        ? { userImageBytes: activeImage.image.bytes }
        : {},
    );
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
    scenarioSelect: $("gate41-scenario") as HTMLSelectElement,
    mimeSelect: $("gate41-mime") as HTMLSelectElement,
    fixtureHidden: $("gate41-fixture") as HTMLInputElement,
    attachmentHint: $("gate41-attachment-hint"),
    userImageInput: $("gate41-user-image") as HTMLInputElement,
    userPreviewWrap: $("gate41-user-preview-wrap"),
    userPreviewImg: $("gate41-user-preview") as HTMLImageElement,
    userImageMeta: $("gate41-user-image-meta"),
    removeImageBtn: $("gate41-remove-image") as HTMLButtonElement,
    previewImg: $("gate41-preview") as HTMLImageElement,
    scenarioSummary: $("gate41-scenario-summary"),
    loadSampleBtn: $("gate41-load-sample") as HTMLButtonElement,
    clearDemoBtn: $("gate41-clear-demo") as HTMLButtonElement,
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
    e2eTestProposalBtn: $("gate41-e2e-test-proposal") as HTMLButtonElement,
    proposalHeading: $("gate41-proposal-heading"),
    proposalBadge: $("gate41-proposal-badge"),
  };

  getFirebaseServices();
  renderPersistenceBanner();
  installE2EHooks();

  if (els.scenarioSelect.options.length !== SCENARIO_DEFINITIONS.length) {
    els.scenarioSelect.innerHTML = "";
    for (const scenario of SCENARIO_DEFINITIONS) {
      const option = document.createElement("option");
      option.value = scenario.id;
      option.textContent = scenario.name;
      els.scenarioSelect.appendChild(option);
    }
  }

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
  els.loadSampleBtn.addEventListener("click", () => {
    onLoadExample();
  });
  els.clearDemoBtn.addEventListener("click", () => {
    onClearDemoAttachment();
  });
  els.userImageInput.addEventListener("change", () => {
    void onUserImageSelected();
  });
  els.removeImageBtn.addEventListener("click", () => {
    onRemoveUserImage();
  });
  els.scenarioSelect.addEventListener("change", () => {
    onDemoBrowseChange();
  });
  els.mimeSelect.addEventListener("change", () => {
    onDemoBrowseChange();
  });
  window.addEventListener(SAVED_ISSUE_SYNC_EVENT, () => {
    void onReloadSaved("sync");
  });

  setBusy(false);

  // Primary capture starts with no image — user upload or explicit demo load required.
  activeImage = { kind: "none" };
  loadedSampleScenarioId = null;
  els.noteInput.value = "";
  els.locationInput.value = "";
  els.userImageInput.value = "";
  syncAttachmentHint();
  void refreshDemoPreview();

  const status = getPersistenceStatus();
  if (status.ready && readLastIssueId()) {
    void onReloadSaved("startup");
  } else {
    setStatus(
      "Describe any field issue, select a JPEG/PNG, then Analyze with AI. Optional demos are under “Try a Demo Example.” Confirm writes only after human review.",
      "info",
    );
  }
}
