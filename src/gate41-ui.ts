import { getFirebaseServices } from "./firebase";
import {
  analyzeIssueWithHybridAi,
  cloudRecoveryConsentText,
  type AnalyzeModeChoice,
} from "./gate41-analyze";
import type { AnalyzeErrorClassification } from "./domain/analyze-error";
import {
  HYBRID_ANALYZE_DECLINED_MESSAGE,
  ensureHybridCloudConsent,
} from "./domain/cloud-consent";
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
  getPersistenceMode,
  getPersistenceStatus,
  loadStoredIssueById,
  persistConfirmedIssuePhotoEvidence,
  persistPhotoEvidenceUpdate,
  readLastIssueId,
  saveConfirmedOpenIssue,
} from "./issue-persistence";
import { photoEvidenceUserMessage } from "./domain/photo-evidence";
import { initializePhotoStorage, uploadPhotoEvidenceObject } from "./photo-storage";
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
  cameraImageInput: HTMLInputElement;
  userPreviewWrap: HTMLElement;
  userPreviewImg: HTMLImageElement;
  userImageMeta: HTMLElement;
  removeImageBtn: HTMLButtonElement;
  replaceImageBtn: HTMLButtonElement;
  takePhotoBtn: HTMLButtonElement;
  takePhotoAgainBtn: HTMLButtonElement;
  uploadPhotoBtn: HTMLButtonElement;
  captureEmpty: HTMLElement;
  previewSyntheticBadge: HTMLElement;
  dropzone: HTMLElement;
  proposalWarning: HTMLElement;
  previewImg: HTMLImageElement;
  scenarioSummary: HTMLElement;
  loadSampleBtn: HTMLButtonElement;
  clearDemoBtn: HTMLButtonElement;
  noteInput: HTMLTextAreaElement;
  locationInput: HTMLInputElement;
  analyzeBtn: HTMLButtonElement;
  recoveryPanel: HTMLElement;
  recoveryDetail: HTMLElement;
  retryAnalyzeBtn: HTMLButtonElement;
  tryCloudBtn: HTMLButtonElement;
  cloudConsentHint: HTMLElement;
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
/** Last classified Analyze failure — drives manual Retry / Try Cloud recovery UI. */
let lastAnalyzeFailure: AnalyzeErrorClassification | null = null;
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

function syncDropzoneVisibility(previewVisible: boolean): void {
  if (!els) {
    return;
  }
  // Hide empty photo panel when a preview is already loaded.
  els.dropzone.hidden = previewVisible;
  els.captureEmpty.hidden = previewVisible;
}

function syncSyntheticPreviewBadge(show: boolean): void {
  if (!els) {
    return;
  }
  els.previewSyntheticBadge.hidden = !show;
}

function syncAttachmentHint(): void {
  if (!els) {
    return;
  }
  if (activeImage.kind === "none") {
    els.fixtureHidden.value = "";
    els.attachmentHint.textContent =
      "No photo yet. Take one now, upload a JPEG/PNG, or try an example below.";
    els.userPreviewWrap.hidden = true;
    els.userPreviewImg.removeAttribute("src");
    els.userImageMeta.textContent = "";
    syncSyntheticPreviewBadge(false);
    syncDropzoneVisibility(false);
    return;
  }
  if (activeImage.kind === "user_upload") {
    els.fixtureHidden.value = "";
    els.attachmentHint.textContent = `Photo ready: “${activeImage.image.fileName}”. Add your note and location, then Analyze.`;
    els.userPreviewWrap.hidden = false;
    els.userPreviewImg.src = activeImage.previewDataUrl;
    els.userPreviewImg.alt = `Selected field image: ${activeImage.image.fileName}`;
    els.userImageMeta.textContent = `${activeImage.image.fileName} · ${activeImage.image.mimeType}`;
    syncSyntheticPreviewBadge(false);
    syncDropzoneVisibility(true);
    return;
  }
  els.fixtureHidden.value = activeImage.fixtureId;
  const scenarioId = tryScenarioIdFromFixtureId(activeImage.fixtureId);
  const name = scenarioId ? getScenarioById(scenarioId).name : activeImage.fixtureId;
  const fixtureId = activeImage.fixtureId;
  els.attachmentHint.textContent = `Example photo loaded: “${name}”. You can edit the note, then Analyze — or replace with your own photo.`;
  // Load the active fixture preview directly so Capture never shows a stale prior scenario image.
  els.userPreviewWrap.hidden = false;
  syncSyntheticPreviewBadge(true);
  syncDropzoneVisibility(true);
  els.userImageMeta.textContent = `Example · ${name} · practice photo (not a worker upload)`;
  void getFixturePreviewDataUrl(fixtureId)
    .then((dataUrl) => {
      if (!els || activeImage.kind !== "synthetic_fixture" || activeImage.fixtureId !== fixtureId) {
        return;
      }
      els.userPreviewImg.src = dataUrl;
      els.userPreviewImg.alt = `Example photo preview: ${name}`;
      // Keep optional demo-section preview in sync with the active fixture bytes.
      els.previewImg.src = dataUrl;
      els.previewImg.alt = `Example photo preview: ${name}`;
    })
    .catch((err) => {
      if (!els || activeImage.kind !== "synthetic_fixture" || activeImage.fixtureId !== fixtureId) {
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      setStatus(`Could not show example photo: ${message}`, "error");
    });
}

function setBusy(next: boolean): void {
  busy = next;
  if (!els) {
    return;
  }
  els.analyzeBtn.disabled = next;
  els.retryAnalyzeBtn.disabled = next;
  els.tryCloudBtn.disabled = next;
  els.confirmBtn.disabled = next || !activeProposal;
  els.rejectBtn.disabled = next || !activeProposal;
  els.reloadBtn.disabled = next;
  els.scenarioSelect.disabled = next;
  els.mimeSelect.disabled = next;
  els.loadSampleBtn.disabled = next;
  els.clearDemoBtn.disabled = next;
  els.userImageInput.disabled = next;
  els.cameraImageInput.disabled = next;
  els.removeImageBtn.disabled = next;
  els.replaceImageBtn.disabled = next;
  els.takePhotoBtn.disabled = next;
  els.takePhotoAgainBtn.disabled = next;
  els.uploadPhotoBtn.disabled = next;
  els.noteInput.disabled = next;
  els.locationInput.disabled = next;
}

function hideRecoveryUi(): void {
  lastAnalyzeFailure = null;
  if (!els) {
    return;
  }
  els.recoveryPanel.hidden = true;
  els.tryCloudBtn.hidden = true;
  els.cloudConsentHint.hidden = true;
  els.recoveryDetail.textContent = "";
}

function showRecoveryUi(classification: AnalyzeErrorClassification): void {
  lastAnalyzeFailure = classification;
  if (!els) {
    return;
  }
  els.recoveryPanel.hidden = false;
  els.retryAnalyzeBtn.hidden = !classification.offerRetry;
  els.tryCloudBtn.hidden = !classification.offerCloudRecovery;
  els.cloudConsentHint.hidden = !classification.offerCloudRecovery;
  els.recoveryDetail.textContent =
    classification.kind === "app_check"
      ? "App Check blocked the request. Fix attestation, then retry — do not bypass security."
      : classification.offerCloudRecovery
        ? "You can retry on-device Analyze, or explicitly try Cloud AI after confirming consent."
        : "You can retry Analyze when ready. Nothing was saved.";
}

function renderPersistenceBanner(): void {
  if (!els) {
    return;
  }
  const status = getPersistenceStatus();
  els.persistenceEl.replaceChildren();
  if (status.ready) {
    // Keep readiness details available to assistive tech / DOM, but out of the main canvas.
    els.persistenceEl.className = "banner banner-compact";
    els.persistenceEl.dataset.kind = "ok";
    els.persistenceEl.hidden = true;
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
  els.persistenceEl.hidden = false;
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
  els.proposalPanel.dataset.testProposal = "false";
  els.proposalHeading.textContent = "Human review — AI proposal (unverified)";
  els.proposalWarning.textContent =
    "AI output is a proposal only. Fields remain editable. Worker location stays authoritative.";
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
  // Keep one prominent TEST label on the badge; avoid repeating the same warning copy.
  els.proposalBadge.dataset.kind = isTestProposal ? "test" : "ai";
  els.proposalBadge.textContent = isTestProposal
    ? "TEST PROPOSAL — NOT AI INFERENCE · human review required"
    : "AI PROPOSAL — unverified · human review required";
  els.proposalPanel.dataset.testProposal = isTestProposal ? "true" : "false";
  els.proposalHeading.textContent = isTestProposal
    ? "Human review — editable fields"
    : "Human review — AI proposal (unverified)";
  els.proposalWarning.textContent = isTestProposal
    ? "Synthetic TEST DATA only — not real AI inference. Edit fields, then Confirm or Reject. Worker location stays authoritative."
    : "AI output is a proposal only. Fields remain editable. Worker location stays authoritative.";
  setStatus(
    isTestProposal
      ? "TEST proposal ready for human review."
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
    | "photoEvidenceStatus"
    | "photoStoragePath"
    | "photoBoundIssueId"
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
    `photoEvidenceStatus: ${issue.photoEvidenceStatus ?? "—"}`,
    `photoStoragePath: ${issue.photoStoragePath ?? "—"}`,
    `photoBoundIssueId: ${issue.photoBoundIssueId ?? "—"}`,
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

async function onUserImageSelected(
  source: HTMLInputElement | null = null,
): Promise<void> {
  if (!els || busy) {
    return;
  }
  const input = source ?? els.userImageInput;
  const file = input.files?.[0];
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
      input.value = "";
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
    // Keep sibling inputs clear so a later Take/Upload does not reuse stale files.
    if (input !== els.userImageInput) {
      els.userImageInput.value = "";
    }
    if (input !== els.cameraImageInput) {
      els.cameraImageInput.value = "";
    }
    syncAttachmentHint();
    setStatus(
      `Photo ready: “${validated.value.fileName}”. Add your note if needed, then Analyze.`,
      "ok",
    );
  } catch (err) {
    input.value = "";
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
    els.cameraImageInput.value = "";
    setStatus("No photo to remove.", "info");
    return;
  }
  activeImage = { kind: "none" };
  els.userImageInput.value = "";
  els.cameraImageInput.value = "";
  syncAttachmentHint();
  setStatus(
    "Photo removed. Your note and location were kept. Take or upload another photo before Analyze.",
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
  els.cameraImageInput.value = "";
  activeImage = { kind: "synthetic_fixture", fixtureId: sample.fixtureId };
  loadedSampleScenarioId = scenarioId;
  syncAttachmentHint();
  const scenario = getScenarioById(scenarioId);
  setStatus(
    `Example ready: “${scenario.name}”. Edit the note if you want, then Analyze.`,
    "ok",
  );
  void refreshDemoPreview();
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
    "Example photo cleared. Note and location were kept. Take or upload a photo before Analyze.",
    "ok",
  );
}

function onDemoBrowseChange(): void {
  void refreshDemoPreview();
}

async function onAnalyze(
  mode: AnalyzeModeChoice = "prefer_on_device",
  options: { cloudConsentConfirmedForRequest?: boolean } = {},
): Promise<void> {
  if (!els || busy) {
    // Busy guard: ignore double-clicks / concurrent Analyze.
    return;
  }
  const imageRef = captureImageRefFromActive();
  if (!imageRef) {
    setStatus(
      "Select a JPEG/PNG field image or explicitly load a demo example before Analyze.",
      "error",
    );
    hideRecoveryUi();
    return;
  }

  // GATE 6.2: PREFER_ON_DEVICE may fall back to cloud automatically, so disclose
  // and require explicit consent before the first Analyze of this session.
  // ONLY_IN_CLOUD keeps its own per-request confirmation (onTryCloudAnalyze).
  const cloudConsent =
    mode === "only_in_cloud"
      ? options.cloudConsentConfirmedForRequest === true
      : ensureHybridCloudConsent((message) => window.confirm(message));
  if (!cloudConsent) {
    setStatus(HYBRID_ANALYZE_DECLINED_MESSAGE, "info");
    hideRecoveryUi();
    return;
  }

  // Preserve photo, note, and location — only clear the prior proposal UI.
  clearProposalUi();
  clearReloadStatus();
  hideRecoveryUi();
  setBusy(true);
  setStatus(
    mode === "only_in_cloud"
      ? "Running Firebase Hybrid inference (ONLY_IN_CLOUD) after your consent…"
      : "Running Firebase Hybrid inference (PREFER_ON_DEVICE)…",
  );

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
      { mode, cloudConsent },
    );
    if (!result.ok) {
      // Photo / note / location intentionally untouched.
      setStatus(result.error, "error");
      showRecoveryUi(result.classification);
      return;
    }
    hideRecoveryUi();
    showProposal(result.view);
  } finally {
    setBusy(false);
  }
}

function onRetryAnalyze(): void {
  if (!els || busy) {
    return;
  }
  if (!lastAnalyzeFailure?.offerRetry) {
    setStatus("Retry is not available for this error.", "info");
    return;
  }
  // Manual only — never auto-invoked after kErrorUnknown.
  void onAnalyze("prefer_on_device");
}

function onTryCloudAnalyze(): void {
  if (!els || busy) {
    return;
  }
  if (!lastAnalyzeFailure?.offerCloudRecovery) {
    setStatus(
      "Cloud recovery is only offered after an on-device AI runtime failure.",
      "info",
    );
    return;
  }
  const consented = window.confirm(cloudRecoveryConsentText());
  if (!consented) {
    setStatus(
      "Cloud Analyze cancelled. Your photo and description are still available.",
      "info",
    );
    return;
  }
  // Explicit user consent required — never automatic after kErrorUnknown.
  void onAnalyze("only_in_cloud", { cloudConsentConfirmedForRequest: true });
}

async function onConfirm(): Promise<void> {
  if (!els || !activeProposal || busy) {
    return;
  }
  clearReloadStatus();
  setBusy(true);
  setStatus("Validating human confirmation…");

  try {
    const sessionBytes =
      activeImage.kind === "user_upload" ? activeImage.image.bytes : null;
    const built = buildConfirmedOpenIssue({
      proposalSessionId: activeProposal.proposalSessionId,
      worker: activeProposal.worker,
      inferenceSource: activeProposal.inferenceSource,
      aiSuggestedLocation: activeProposal.aiSuggestedLocation,
      persistenceMode: getPersistenceMode(),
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

    // 1) Persist issue + create audit (idempotent). Does not trigger AI.
    const saved = await saveConfirmedOpenIssue(built.issue, built.audit);

    // 2) Visitor mode: upload exact session bytes to Storage, then link reference.
    const photo = await persistConfirmedIssuePhotoEvidence({
      issue: saved,
      sessionBytes,
    });
    renderSavedIssue(photo.issue);
    const photoNote = photoEvidenceUserMessage(photo.issue.photoEvidenceStatus);
    const kind =
      photo.issue.photoEvidenceStatus === "ready" ||
      photo.issue.photoEvidenceStatus === "absent" ||
      photo.issue.photoEvidenceStatus === "legacy_unavailable"
        ? "ok"
        : "error";
    setStatus(
      `Issue saved as OPEN (id=${photo.issue.id}). ${photoNote}${
        photo.uploadAttempted && photo.message !== photoNote
          ? ` — ${photo.message}`
          : photo.issue.photoEvidenceStatus === "legacy_unavailable"
            ? ` ${photo.message}`
            : ""
      } Open Issue Board to track it.`,
      kind,
    );
    syncPhotoRetryUi(photo.issue);
    notifyIssuesChanged();
    clearProposalUi();
  } catch (err) {
    setStatus(formatPersistenceError(err), "error");
  } finally {
    setBusy(false);
  }
}

function syncPhotoRetryUi(issue: {
  id: string;
  photoEvidenceStatus: string;
  photoStoragePath: string | null;
  photoContentType: string | null;
  photoByteLength: number | null;
  photoUploadedAt: string | null;
  photoBoundIssueId: string | null;
  userImageMimeType: string | null;
  userImageFileName: string | null;
}): void {
  if (!els) {
    return;
  }
  const retryBtn = document.getElementById(
    "gate41-retry-photo",
  ) as HTMLButtonElement | null;
  if (!retryBtn) {
    return;
  }
  const needsRetry =
    issue.photoEvidenceStatus === "upload_failed" ||
    issue.photoEvidenceStatus === "ref_write_failed";
  retryBtn.hidden = !needsRetry;
  retryBtn.dataset.issueId = issue.id;
  retryBtn.dataset.mode = issue.photoEvidenceStatus;
}

async function onRetryPhotoEvidence(): Promise<void> {
  if (!els || busy) {
    return;
  }
  const retryBtn = document.getElementById(
    "gate41-retry-photo",
  ) as HTMLButtonElement | null;
  const issueId = retryBtn?.dataset.issueId;
  if (!issueId) {
    return;
  }
  setBusy(true);
  setStatus("Retrying photo evidence persistence…");
  try {
    if (retryBtn.dataset.mode === "ref_write_failed") {
      // Object may already exist — rewrite Firestore reference only if session path known.
      const current = await loadStoredIssueById(issueId);
      if (
        current?.photoStoragePath &&
        current.photoContentType &&
        current.photoByteLength
      ) {
        const fixed = await persistPhotoEvidenceUpdate({
          issueId,
          nextStatus: "ready",
          storagePath: current.photoStoragePath,
          contentType: current.photoContentType as "image/jpeg" | "image/png",
          byteLength: current.photoByteLength,
          uploadedAt: current.photoUploadedAt || new Date().toISOString(),
          boundIssueId: issueId,
        });
        renderSavedIssue(fixed as never);
        syncPhotoRetryUi(fixed);
        setStatus(
          "Firestore photo reference restored. Evidence is linked to this issue.",
          "ok",
        );
        notifyIssuesChanged();
        return;
      }
    }

    if (activeImage.kind !== "user_upload") {
      setStatus(
        "Session photo bytes are no longer available. Re-select the JPEG/PNG, Analyze, and Confirm again — or keep the metadata-only record.",
        "error",
      );
      return;
    }
    initializePhotoStorage();
    const uploaded = await uploadPhotoEvidenceObject({
      issueId,
      contentType: activeImage.image.mimeType,
      bytes: activeImage.image.bytes,
      fileName: activeImage.image.fileName,
    });
    if (!uploaded.ok) {
      await persistPhotoEvidenceUpdate({
        issueId,
        nextStatus: "upload_failed",
        storagePath: null,
        contentType: null,
        byteLength: null,
        uploadedAt: null,
        boundIssueId: null,
      });
      setStatus(uploaded.error || "Photo upload retry failed.", "error");
      return;
    }
    const ready = await persistPhotoEvidenceUpdate({
      issueId,
      nextStatus: "ready",
      storagePath: uploaded.storagePath,
      contentType: uploaded.contentType,
      byteLength: uploaded.byteLength,
      uploadedAt: uploaded.uploadedAt,
      boundIssueId: uploaded.boundIssueId,
    });
    renderSavedIssue(ready as never);
    syncPhotoRetryUi(ready);
    setStatus(
      "Worker photo stored in Firebase Storage and linked to this issue.",
      "ok",
    );
    notifyIssuesChanged();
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
      if (source === "startup") {
        // Fresh Capture should stay actionable; do not paint a permanent error.
        setStatus(
          "Take or upload a photo, write a short note, then Analyze. Confirm saves only after you review the draft.",
          "info",
        );
        setReloadStatus("No prior saved issue to restore.", "info");
      } else {
        setStatus(message, "error");
        setReloadStatus(message, "error");
      }
      return;
    }
    const issue = await loadStoredIssueById(id);
    if (!issue) {
      const message = `No issue found for id=${id}. Emulator data may have been cleared.`;
      if (source === "startup") {
        setStatus(
          "Take or upload a photo, write a short note, then Analyze. Confirm saves only after you review the draft.",
          "info",
        );
        setReloadStatus(
          `Prior saved id was not found in Firestore (may have been cleared).`,
          "info",
        );
      } else if (source === "sync") {
        setReloadStatus(message, "info");
      } else {
        setStatus(message, "error");
        setReloadStatus(message, "error");
      }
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
    cameraImageInput: $("gate41-user-image-camera") as HTMLInputElement,
    userPreviewWrap: $("gate41-user-preview-wrap"),
    userPreviewImg: $("gate41-user-preview") as HTMLImageElement,
    userImageMeta: $("gate41-user-image-meta"),
    removeImageBtn: $("gate41-remove-image") as HTMLButtonElement,
    replaceImageBtn: $("gate41-replace-image") as HTMLButtonElement,
    takePhotoBtn: $("gate41-take-photo") as HTMLButtonElement,
    takePhotoAgainBtn: $("gate41-take-photo-again") as HTMLButtonElement,
    uploadPhotoBtn: $("gate41-upload-photo") as HTMLButtonElement,
    captureEmpty: $("gate41-capture-empty"),
    previewSyntheticBadge: $("gate41-preview-synthetic-badge"),
    dropzone: $("gate41-dropzone"),
    proposalWarning: $("gate41-proposal-warning"),
    previewImg: $("gate41-preview") as HTMLImageElement,
    scenarioSummary: $("gate41-scenario-summary"),
    loadSampleBtn: $("gate41-load-sample") as HTMLButtonElement,
    clearDemoBtn: $("gate41-clear-demo") as HTMLButtonElement,
    noteInput: $("gate41-note") as HTMLTextAreaElement,
    locationInput: $("gate41-location") as HTMLInputElement,
    analyzeBtn: $("gate41-analyze") as HTMLButtonElement,
    recoveryPanel: $("gate41-recovery"),
    recoveryDetail: $("gate41-recovery-detail"),
    retryAnalyzeBtn: $("gate41-retry-analyze") as HTMLButtonElement,
    tryCloudBtn: $("gate41-try-cloud") as HTMLButtonElement,
    cloudConsentHint: $("gate41-cloud-consent-hint"),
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
    void onAnalyze("prefer_on_device");
  });
  els.retryAnalyzeBtn.addEventListener("click", () => {
    onRetryAnalyze();
  });
  els.tryCloudBtn.addEventListener("click", () => {
    onTryCloudAnalyze();
  });
  els.confirmBtn.addEventListener("click", () => {
    void onConfirm();
  });
  hideRecoveryUi();
  els.rejectBtn.addEventListener("click", () => {
    onReject();
  });
  els.reloadBtn.addEventListener("click", () => {
    void onReloadSaved("manual");
  });
  document.getElementById("gate41-retry-photo")?.addEventListener("click", () => {
    void onRetryPhotoEvidence();
  });
  els.loadSampleBtn.addEventListener("click", () => {
    onLoadExample();
  });
  els.clearDemoBtn.addEventListener("click", () => {
    onClearDemoAttachment();
  });
  const openCameraPicker = () => {
    els?.cameraImageInput.click();
  };
  const openUploadPicker = () => {
    els?.userImageInput.click();
  };

  els.userImageInput.addEventListener("change", () => {
    void onUserImageSelected(els?.userImageInput ?? null);
  });
  els.cameraImageInput.addEventListener("change", () => {
    void onUserImageSelected(els?.cameraImageInput ?? null);
  });
  els.removeImageBtn.addEventListener("click", () => {
    onRemoveUserImage();
  });
  els.replaceImageBtn.addEventListener("click", () => {
    openUploadPicker();
  });
  els.takePhotoBtn.addEventListener("click", () => {
    openCameraPicker();
  });
  els.takePhotoAgainBtn.addEventListener("click", () => {
    openCameraPicker();
  });
  els.uploadPhotoBtn.addEventListener("click", () => {
    openUploadPicker();
  });

  const setDrag = (on: boolean) => {
    els?.dropzone.classList.toggle("is-dragover", on);
  };
  els.dropzone.addEventListener("dragenter", (event) => {
    event.preventDefault();
    setDrag(true);
  });
  els.dropzone.addEventListener("dragover", (event) => {
    event.preventDefault();
    setDrag(true);
  });
  els.dropzone.addEventListener("dragleave", () => setDrag(false));
  els.dropzone.addEventListener("drop", (event) => {
    event.preventDefault();
    setDrag(false);
    const file = event.dataTransfer?.files?.[0];
    if (!file || !els) {
      return;
    }
    const transfer = new DataTransfer();
    transfer.items.add(file);
    els.userImageInput.files = transfer.files;
    void onUserImageSelected(els.userImageInput);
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
  els.cameraImageInput.value = "";
  syncAttachmentHint();
  void refreshDemoPreview();

  const status = getPersistenceStatus();
  if (status.ready && readLastIssueId()) {
    void onReloadSaved("startup");
  } else {
    setStatus(
      "Take or upload a photo, write a short note, then Analyze. Confirm saves only after you review the draft.",
      "info",
    );
  }
}
