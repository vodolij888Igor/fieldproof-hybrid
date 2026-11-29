import {
  DEFAULT_BOARD_FILTERS,
  ISSUE_STATUSES,
  collectResponsibleOptions,
  displayResponsiblePerson,
  filterStoredIssues,
  formatIssueHiddenByFilterMessage,
  type BoardFilters,
  type IssueLifecycleStatus,
  type StoredIssue,
} from "./domain/board";
import {
  auditEventFields,
  issueDetailFields,
  type StoredAuditEvent,
} from "./domain/detail";
import {
  DEMO_ACTOR_ROLES,
  listAllowedTransitionsForDemoRole,
  type DemoActorRole,
} from "./domain/lifecycle";
import type { FixtureId } from "./domain/issue";
import {
  isKnownFixtureId,
  tryScenarioIdFromFixtureId,
} from "./domain/scenarios";
import { getFixturePreviewDataUrl } from "./fixtures";
import { loadUserPhotoEvidenceUrl } from "./photo-evidence-ui";

/** Approved sample illustrations for board cards (synthetic fixtures only). */
const APPROVED_BOARD_THUMBS: Record<string, string> = {
  "area-inaccessible": "/approved-home/recent-scaffold-photo.png",
  "missing-pipe-coupling": "/approved-home/recent-pipe-photo.png",
};
import {
  boardWriteBusyMessage,
  boardWriteSuccessDetailMessage,
  evaluateBoardWriteGate,
} from "./board-write-gate";
import {
  formatPersistenceError,
  getPersistenceStatus,
  isProductionVisitorPersistence,
  listIssueAuditEvents,
  listStoredIssues,
  loadStoredIssueById,
  persistIssueMetadataUpdate,
  persistLifecycleTransition,
} from "./issue-persistence";
import {
  FIRESTORE_UNAVAILABLE_USER_MESSAGE,
  classifyFirestoreListLoad,
} from "./domain/firestore-load-honesty";
import { showWorkspace } from "./shell";

const ISSUES_CHANGED_EVENT = "fieldproof:issues-changed";
/** Sync Capture "Last saved issue" panel after lifecycle writes (no circular import). */
export const SAVED_ISSUE_SYNC_EVENT = "fieldproof:saved-issue-sync";

type DetailTabId = "overview" | "lifecycle" | "audit";

type Gate42Elements = {
  statusEl: HTMLElement;
  refreshBtn: HTMLButtonElement;
  statusFilter: HTMLSelectElement;
  blockerFilter: HTMLSelectElement;
  responsibleFilter: HTMLSelectElement;
  issueCountEl: HTMLElement;
  listEl: HTMLElement;
  emptyEl: HTMLElement;
  detailEl: HTMLElement;
  detailTitleEl: HTMLElement;
  detailSummaryEl: HTMLElement;
  detailStatusPill: HTMLElement;
  detailBlockerChip: HTMLElement;
  detailLocationEl: HTMLElement;
  detailOwnerEl: HTMLElement;
  detailEvidence: HTMLElement;
  detailEvidenceImg: HTMLImageElement;
  detailEvidenceBadge: HTMLElement;
  detailEvidenceCaption: HTMLElement;
  detailAiReview: HTMLElement;
  detailNextAction: HTMLElement;
  detailStatusEl: HTMLElement;
  detailFields: HTMLElement;
  auditList: HTMLElement;
  metadataPanel: HTMLElement;
  metadataResponsibleInput: HTMLInputElement;
  metadataReadinessInput: HTMLTextAreaElement;
  metadataActorLabelInput: HTMLInputElement;
  metadataActorRoleSelect: HTMLSelectElement;
  metadataSaveBtn: HTMLButtonElement;
  metadataStatusEl: HTMLElement;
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
/** Baseline used for optimistic metadata concurrency (set when detail loads). */
let metadataBaseline: {
  responsiblePerson: string | null;
  readinessCondition: string | null;
} | null = null;
let busy = false;
let transitionBusy = false;
let metadataBusy = false;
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

  addOption("ALL", "Anyone");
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

function setMetadataStatus(
  message: string,
  kind: "info" | "error" | "ok" = "info",
): void {
  if (!els) {
    return;
  }
  els.metadataStatusEl.textContent = message;
  els.metadataStatusEl.dataset.kind = kind;
}

function selectedDemoRole(): DemoActorRole {
  const value = els?.actorRoleSelect.value ?? "Worker";
  return (DEMO_ACTOR_ROLES as readonly string[]).includes(value)
    ? (value as DemoActorRole)
    : "Worker";
}

function selectedMetadataDemoRole(): DemoActorRole {
  const value = els?.metadataActorRoleSelect.value ?? "Foreman";
  return (DEMO_ACTOR_ROLES as readonly string[]).includes(value)
    ? (value as DemoActorRole)
    : "Foreman";
}

function syncMetadataForm(issue: StoredIssue | null): void {
  if (!els) {
    return;
  }
  if (!issue) {
    metadataBaseline = null;
    els.metadataResponsibleInput.value = "";
    els.metadataReadinessInput.value = "";
    els.metadataSaveBtn.disabled = true;
    return;
  }

  metadataBaseline = {
    responsiblePerson: issue.responsiblePerson,
    readinessCondition: issue.readinessCondition,
  };
  // Empty inputs mean Unassigned / Not specified — never invent display words into the form.
  els.metadataResponsibleInput.value = issue.responsiblePerson ?? "";
  els.metadataReadinessInput.value = issue.readinessCondition ?? "";
  const closed = issue.status === "VERIFIED_CLOSED";
  els.metadataResponsibleInput.disabled = closed || metadataBusy;
  els.metadataReadinessInput.disabled = closed || metadataBusy;
  els.metadataActorLabelInput.disabled = closed || metadataBusy;
  els.metadataActorRoleSelect.disabled = closed || metadataBusy;
  els.metadataSaveBtn.disabled = closed || metadataBusy;
  if (closed) {
    setMetadataStatus(
      "Verified-closed issues are read-only for ownership/readiness. Reopen first to edit.",
      "info",
    );
  }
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
    delete els.currentStatusEl.dataset.status;
    els.nextStatusSelect.replaceChildren();
    els.confirmRow.hidden = true;
    els.confirmInput.checked = false;
    els.applyBtn.disabled = true;
    return;
  }

  els.currentStatusEl.textContent = issue.status;
  els.currentStatusEl.dataset.status = issue.status;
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

function setDetailTab(tab: DetailTabId): void {
  document.querySelectorAll<HTMLButtonElement>(".detail-tab").forEach((btn) => {
    const active = btn.dataset.detailTab === tab;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.querySelectorAll<HTMLElement>(".detail-tab-panel").forEach((panel) => {
    panel.hidden = panel.dataset.detailPanel !== tab;
  });
}

function showUnavailableEvidence(caption: string): void {
  if (!els) {
    return;
  }
  els.detailEvidence.hidden = false;
  els.detailEvidenceBadge.hidden = true;
  els.detailEvidenceImg.removeAttribute("src");
  els.detailEvidenceImg.alt = "";
  els.detailEvidenceImg.style.cursor = "default";
  els.detailEvidenceImg.onclick = null;
  els.detailEvidenceCaption.textContent = caption;
  els.detailEvidence.classList.add("detail-evidence-unavailable");
}

function syncDetailEvidence(issue: StoredIssue | null): void {
  if (!els) {
    return;
  }
  els.detailEvidence.classList.remove("detail-evidence-unavailable");
  if (!issue) {
    els.detailEvidence.hidden = true;
    els.detailEvidenceBadge.hidden = true;
    els.detailEvidenceImg.removeAttribute("src");
    els.detailEvidenceCaption.textContent = "";
    els.detailAiReview.hidden = true;
    els.detailNextAction.textContent = "—";
    return;
  }

  els.detailAiReview.hidden = false;
  els.detailNextAction.textContent =
    issue.suggestedNextAction?.trim() || "Not specified";

  if (issue.syntheticFixtureId && isKnownFixtureId(issue.syntheticFixtureId)) {
    const fixtureId = issue.syntheticFixtureId as FixtureId;
    void getFixturePreviewDataUrl(fixtureId)
      .then((dataUrl) => {
        if (!els || selectedId !== issue.id) {
          return;
        }
        els.detailEvidence.hidden = false;
        els.detailEvidenceBadge.hidden = false;
        els.detailEvidenceBadge.textContent = "Example photo";
        els.detailEvidenceImg.src = dataUrl;
        els.detailEvidenceImg.alt = `Example photo for ${issue.title}`;
        els.detailEvidenceCaption.textContent =
          "Example photo for this practice case — not a worker upload or original field evidence.";
        els.detailEvidenceImg.style.cursor = "zoom-in";
        els.detailEvidenceImg.onclick = () => {
          openDemoLightbox({
            src: dataUrl,
            title: issue.title,
            caption:
              "Example photo for this practice case. Not a worker upload or original field evidence.",
          });
        };
      })
      .catch(() => {
        if (!els || selectedId !== issue.id) {
          return;
        }
        showUnavailableEvidence(
          "Example photo preview unavailable for this case.",
        );
      });
    return;
  }

  if (issue.imageProvenance === "user_upload") {
    void loadUserPhotoEvidenceUrl(issue).then((result) => {
      if (!els || selectedId !== issue.id) {
        return;
      }
      if (result.ok) {
        els.detailEvidence.hidden = false;
        els.detailEvidenceBadge.hidden = false;
        els.detailEvidenceBadge.textContent = "Worker photo";
        els.detailEvidenceImg.src = result.url;
        els.detailEvidenceImg.alt = `Worker photo for ${issue.title}`;
        els.detailEvidenceCaption.textContent =
          `Stored worker photo for this issue (${issue.userImageFileName || "upload"}). Bound to issue ${issue.id}.`;
        els.detailEvidenceImg.style.cursor = "zoom-in";
        els.detailEvidenceImg.onclick = () => {
          openDemoLightbox({
            src: result.url,
            title: issue.title,
            caption: "Worker photo evidence from Firebase Storage for this issue only.",
          });
        };
        return;
      }
      showUnavailableEvidence(result.caption);
    });
    return;
  }

  showUnavailableEvidence("No image preview is available for this issue.");
}

function syncDetailSummary(issue: StoredIssue | null): void {
  if (!els) {
    return;
  }
  if (!issue) {
    els.detailTitleEl.textContent = "Record & lifecycle";
    els.detailSummaryEl.hidden = true;
    els.detailStatusPill.textContent = "";
    delete els.detailStatusPill.dataset.status;
    els.detailBlockerChip.textContent = "";
    delete els.detailBlockerChip.dataset.blocker;
    els.detailLocationEl.textContent = "";
    els.detailOwnerEl.textContent = "";
    syncDetailEvidence(null);
    return;
  }
  els.detailTitleEl.textContent = issue.title;
  els.detailSummaryEl.hidden = false;
  els.detailStatusPill.textContent = issue.status;
  els.detailStatusPill.dataset.status = issue.status;
  els.detailBlockerChip.textContent = issue.blocker ? "Blocker" : "Non-blocker";
  els.detailBlockerChip.dataset.blocker = issue.blocker ? "true" : "false";
  els.detailLocationEl.textContent = issue.locationLabel || "Unknown";
  els.detailOwnerEl.textContent = displayResponsiblePerson(issue);
  syncDetailEvidence(issue);
}

function updateIssueCount(filteredCount: number): void {
  if (!els) {
    return;
  }
  els.issueCountEl.textContent =
    filteredCount === 1 ? "1 issue" : `${filteredCount} issues`;
}

function clearDetailPanel(): void {
  if (!els) {
    return;
  }
  els.detailEl.hidden = true;
  els.detailFields.replaceChildren();
  els.auditList.replaceChildren();
  selectedIssue = null;
  syncDetailSummary(null);
  syncTransitionForm(null);
  syncMetadataForm(null);
  setDetailStatus("", "info");
  setTransitionStatus("", "info");
  setMetadataStatus("", "info");
  syncDetailPlaceholder();
}

function renderDetailFields(
  fields: ReturnType<typeof issueDetailFields> | null,
  message?: string,
): void {
  if (!els) {
    return;
  }
  els.detailFields.replaceChildren();
  if (message) {
    const p = document.createElement("p");
    p.className = "section-note";
    p.textContent = message;
    els.detailFields.append(p);
    return;
  }
  if (!fields) {
    return;
  }
  const dl = document.createElement("dl");
  dl.className = "detail-field-list";
  for (const field of fields) {
    const dt = document.createElement("dt");
    dt.textContent = field.label;
    const dd = document.createElement("dd");
    dd.textContent = field.value;
    dl.append(dt, dd);
  }
  els.detailFields.append(dl);
}

function renderAuditHistory(
  events: StoredAuditEvent[],
  skippedInvalid: number,
): void {
  if (!els) {
    return;
  }
  els.auditList.replaceChildren();
  if (events.length === 0) {
    const empty = document.createElement("p");
    empty.className = "section-note";
    empty.textContent =
      skippedInvalid > 0
        ? `No valid audit events. ${skippedInvalid} invalid document(s) skipped.`
        : "No audit history recorded for this issue.";
    els.auditList.append(empty);
    return;
  }

  for (const [index, event] of events.entries()) {
    const article = document.createElement("article");
    article.className = "audit-event-card";
    const fields = auditEventFields(event);
    const typeField = fields.find((field) => field.label === "Type");
    const atField = fields.find((field) => field.label === "At");
    const heading = document.createElement("h5");
    heading.className = "audit-event-title";
    heading.textContent = `${index + 1}. ${typeField?.value ?? "Unknown type"}`;
    const timeEl = document.createElement("p");
    timeEl.className = "audit-event-time";
    timeEl.textContent = atField?.value ?? "Unknown time";
    article.append(heading, timeEl);

    const dl = document.createElement("dl");
    dl.className = "detail-field-list audit-field-list";
    for (const field of fields) {
      if (field.label === "Type" || field.label === "At") {
        continue;
      }
      const dt = document.createElement("dt");
      dt.textContent = field.label;
      const dd = document.createElement("dd");
      dd.textContent = field.value;
      // Surface demo actor labels without implying real authorization.
      if (/actor|role/i.test(field.label)) {
        dd.classList.add("demo-sim-value");
      }
      dl.append(dt, dd);
    }
    article.append(dl);
    els.auditList.append(article);
  }

  if (skippedInvalid > 0) {
    const note = document.createElement("p");
    note.className = "section-note";
    note.textContent = `${skippedInvalid} invalid audit document(s) skipped.`;
    els.auditList.append(note);
  }
}

async function loadAndRenderDetail(issueId: string): Promise<void> {
  if (!els) {
    return;
  }
  const token = ++detailLoadToken;
  els.detailEl.hidden = false;
  syncDetailPlaceholder();
  setDetailTab("overview");
  renderDetailFields(null, "Loading issue detail from Firestore…");
  els.auditList.replaceChildren();
  const auditLoading = document.createElement("p");
  auditLoading.className = "section-note";
  auditLoading.textContent = "Loading audit history…";
  els.auditList.append(auditLoading);
  selectedIssue = null;
  syncDetailSummary(null);
  syncTransitionForm(null);
  syncMetadataForm(null);
  setDetailStatus("Reading issue + audit (getDoc / getDocs).", "info");
  setMetadataStatus("", "info");
  // Detail loads must not steal navigation from Home/Capture on startup refresh.
  // Explicit board navigation is handled by openIssueOnBoard / nav clicks.

  try {
    const issue = await loadStoredIssueById(issueId);
    if (token !== detailLoadToken) {
      return;
    }
    if (!issue) {
      renderDetailFields(
        null,
        "Issue document not found. It may have been cleared from the emulator.",
      );
      els.auditList.replaceChildren();
      selectedIssue = null;
      syncDetailSummary(null);
      syncTransitionForm(null);
      syncMetadataForm(null);
      setDetailStatus("Issue missing in Firestore.", "error");
      setBoardStatus(`Issue ${issueId} not found.`, "error");
      return;
    }

    selectedIssue = issue;
    syncDetailSummary(issue);
    renderDetailFields(issueDetailFields(issue));
    syncTransitionForm(issue);
    syncMetadataForm(issue);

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
      els.auditList.replaceChildren();
      const errP = document.createElement("p");
      errP.className = "section-note";
      errP.textContent = formatPersistenceError(auditErr);
      els.auditList.append(errP);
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
    renderDetailFields(null, formatPersistenceError(err));
    els.auditList.replaceChildren();
    selectedIssue = null;
    syncTransitionForm(null);
    syncMetadataForm(null);
    setDetailStatus("Failed to load issue detail.", "error");
    setBoardStatus(formatPersistenceError(err), "error");
  }
}

function openDemoLightbox(opts: {
  src: string;
  title: string;
  caption: string;
}): void {
  const root = document.getElementById("demo-lightbox");
  const img = document.getElementById("demo-lightbox-img") as HTMLImageElement | null;
  const titleEl = document.getElementById("demo-lightbox-title");
  const captionEl = document.getElementById("demo-lightbox-caption");
  const closeBtn = document.getElementById("demo-lightbox-close");
  if (!root || !img || !titleEl || !captionEl) {
    return;
  }
  img.src = opts.src;
  img.alt = `Synthetic demo preview: ${opts.title}`;
  titleEl.textContent = opts.title;
  captionEl.textContent = opts.caption;
  root.hidden = false;
  closeBtn?.focus();
}

function closeDemoLightbox(): void {
  const root = document.getElementById("demo-lightbox");
  const img = document.getElementById("demo-lightbox-img") as HTMLImageElement | null;
  if (!root) {
    return;
  }
  root.hidden = true;
  if (img) {
    img.removeAttribute("src");
    img.alt = "";
  }
}

function renderBoardList(filtered: StoredIssue[]): void {
  if (!els) {
    return;
  }
  els.listEl.replaceChildren();
  updateIssueCount(filtered.length);

  if (filtered.length === 0) {
    els.emptyEl.hidden = false;
    const hiddenSelected =
      selectedId != null
        ? (allIssues.find((issue) => issue.id === selectedId) ?? null)
        : null;
    const copy = document.createElement("p");
    copy.className = "empty-state-copy";
    if (hiddenSelected) {
      copy.textContent = formatIssueHiddenByFilterMessage(
        hiddenSelected,
        filters,
      );
      els.emptyEl.replaceChildren(copy);
    } else if (allIssues.length === 0) {
      copy.textContent =
        "No open issues yet. Capture a problem with a photo to get started.";
      const cta = document.createElement("button");
      cta.type = "button";
      cta.className = "secondary";
      cta.textContent = "Capture an issue";
      cta.addEventListener("click", () => {
        showWorkspace("capture");
      });
      els.emptyEl.replaceChildren(copy, cta);
    } else {
      copy.textContent =
        "No issues match these filters. Try Status: Unresolved or All.";
      els.emptyEl.replaceChildren(copy);
    }
    return;
  }

  els.emptyEl.hidden = true;

  for (const issue of filtered) {
    const card = document.createElement("article");
    card.className = "issue-card";
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    if (issue.id === selectedId) {
      card.classList.add("selected");
    }
    card.setAttribute("data-issue-id", issue.id);
    card.setAttribute(
      "aria-label",
      `${issue.title}, status ${issue.status}, location ${issue.locationLabel}`,
    );

    const thumb = document.createElement("button");
    thumb.type = "button";
    thumb.className = "issue-card-thumb";
    const hasSyntheticPreview =
      Boolean(issue.syntheticFixtureId) &&
      isKnownFixtureId(issue.syntheticFixtureId);
    const hasStoredUserPhoto =
      issue.imageProvenance === "user_upload" &&
      issue.photoEvidenceStatus === "ready" &&
      Boolean(issue.photoStoragePath) &&
      issue.photoBoundIssueId === issue.id;
    const isUserUploadWithoutBytes =
      issue.imageProvenance === "user_upload" && !hasStoredUserPhoto;
    thumb.setAttribute(
      "aria-label",
      hasSyntheticPreview
        ? `Open synthetic demo preview for ${issue.title}`
        : hasStoredUserPhoto
          ? `Open worker photo for ${issue.title}`
          : isUserUploadWithoutBytes
            ? `Original photo unavailable for ${issue.title}`
            : `No preview image for ${issue.title}`,
    );
    const placeholder = document.createElement("div");
    placeholder.className = "issue-card-thumb-placeholder";
    placeholder.textContent = isUserUploadWithoutBytes
      ? "Photo not stored"
      : "No preview";
    thumb.append(placeholder);
    if (!hasSyntheticPreview && !hasStoredUserPhoto) {
      thumb.disabled = true;
      if (isUserUploadWithoutBytes) {
        thumb.classList.add("issue-card-thumb-unavailable");
      }
    }

    const content = document.createElement("div");
    content.className = "issue-card-content";

    const top = document.createElement("div");
    top.className = "issue-card-top";
    const titleWrap = document.createElement("div");
    titleWrap.className = "issue-card-title-wrap";
    const titleEl = document.createElement("span");
    titleEl.className = "issue-card-title";
    titleEl.textContent = issue.title;
    titleWrap.append(titleEl);
    // Keep cards clean for field scanning — example-photo disclosure lives in
    // detail caption / provenance metadata, not as an intrusive card badge.
    const statusPill = document.createElement("span");
    statusPill.className = "issue-status-pill";
    statusPill.dataset.status = issue.status;
    statusPill.textContent = issue.status;
    top.append(titleWrap, statusPill);

    const flags = document.createElement("div");
    flags.className = "issue-card-flags";
    const blockerChip = document.createElement("span");
    blockerChip.className = "blocker-chip";
    blockerChip.dataset.blocker = issue.blocker ? "true" : "false";
    blockerChip.textContent = issue.blocker ? "Blocker" : "Non-blocker";
    flags.append(blockerChip);

    const metaGrid = document.createElement("div");
    metaGrid.className = "issue-meta-grid";
    const appendMetaRow = (label: string, value: string, iconPath: string) => {
      const row = document.createElement("div");
      row.className = "issue-meta-row";
      const ico = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      ico.setAttribute("viewBox", "0 0 24 24");
      ico.setAttribute("class", "issue-meta-ico");
      ico.setAttribute("aria-hidden", "true");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", iconPath);
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "currentColor");
      path.setAttribute("stroke-width", "1.8");
      ico.append(path);
      const labelEl = document.createElement("span");
      labelEl.className = "issue-meta-label";
      labelEl.textContent = label;
      const valueEl = document.createElement("span");
      valueEl.className = "issue-meta-value";
      valueEl.textContent = value;
      row.append(ico, labelEl, valueEl);
      metaGrid.append(row);
    };
    appendMetaRow(
      "Location",
      issue.locationLabel || "Unknown",
      "M12 21s6-4.4 6-10a6 6 0 1 0-12 0c0 5.6 6 10 6 10z",
    );
    appendMetaRow(
      "Responsible",
      displayResponsiblePerson(issue),
      "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
    );
    appendMetaRow(
      "Next action",
      issue.suggestedNextAction || "Not specified",
      "M4 7h16M4 12h10M4 17h7",
    );
    appendMetaRow(
      "Created",
      (() => {
        const parsed = Date.parse(issue.createdAt);
        return Number.isNaN(parsed)
          ? issue.createdAt
          : new Date(parsed).toLocaleString("en-US", {
              dateStyle: "medium",
              timeStyle: "short",
            });
      })(),
      "M8 3v3M16 3v3M5 9h14M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z",
    );
    content.append(top, flags, metaGrid);
    card.append(thumb, content);
    const selectCard = () => {
      selectedId = issue.id;
      renderBoardList(filterStoredIssues(allIssues, filters));
      void loadAndRenderDetail(issue.id);
    };
    card.addEventListener("click", selectCard);
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectCard();
      }
    });
    els.listEl.append(card);

    // Load preview only after the card is connected. Sync approved-path
    // apply used to run while !card.isConnected and silently skipped.
    if (hasSyntheticPreview) {
      const fixtureId = issue.syntheticFixtureId as FixtureId;
      const scenarioId = tryScenarioIdFromFixtureId(fixtureId);
      const approvedSrc =
        scenarioId != null ? APPROVED_BOARD_THUMBS[scenarioId] : undefined;
      const applyPreview = (src: string) => {
        if (!card.isConnected || !thumb.isConnected) {
          return;
        }
        const img = document.createElement("img");
        img.alt = `Sample illustration for ${issue.title}`;
        img.src = src;
        thumb.replaceChildren(img);
        thumb.addEventListener("click", (event) => {
          event.stopPropagation();
          openDemoLightbox({
            src,
            title: issue.title,
            caption:
              "Synthetic sample illustration for this practice case. Not a worker upload or original field evidence.",
          });
        });
      };
      if (approvedSrc) {
        applyPreview(approvedSrc);
      } else {
        void getFixturePreviewDataUrl(fixtureId)
          .then((dataUrl) => applyPreview(dataUrl))
          .catch(() => {
            // Keep neutral placeholder when fixture preview cannot be generated.
          });
      }
    } else if (hasStoredUserPhoto) {
      void loadUserPhotoEvidenceUrl(issue).then((result) => {
        if (!card.isConnected || !thumb.isConnected || !result.ok) {
          if (!result.ok && card.isConnected && thumb.isConnected) {
            placeholder.textContent = result.placeholder;
            thumb.classList.add("issue-card-thumb-unavailable");
            thumb.disabled = true;
          }
          return;
        }
        const img = document.createElement("img");
        img.alt = `Worker photo for ${issue.title}`;
        img.src = result.url;
        thumb.disabled = false;
        thumb.replaceChildren(img);
        thumb.addEventListener("click", (event) => {
          event.stopPropagation();
          openDemoLightbox({
            src: result.url,
            title: issue.title,
            caption: `Worker photo evidence for issue ${issue.id} only.`,
          });
        });
      });
    }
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
    const outcome = classifyFirestoreListLoad({ ok: true, issues });
    if (outcome.kind === "unavailable") {
      throw new Error(outcome.message);
    }
    allIssues = outcome.kind === "ok_empty" ? [] : outcome.issues;
    populateResponsibleFilterOptions(allIssues);
    applyFiltersAndRender();

    const filtered = filterStoredIssues(allIssues, currentFiltersFromUi());
    // Read-only convenience: if issues exist and none selected, open the first for detail viewing.
    // Never creates/edits/saves records.
    if (!selectedId && filtered.length > 0) {
      selectedId = filtered[0].id;
      renderBoardList(filtered);
    }

    const parts = [
      reason === "manual" ? "Manual refresh OK" : "Board loaded",
      `${allIssues.length} issue(s)`,
      `showing ${filtered.length} after filters`,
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
    // GATE 5.4C-R2: failed read ≠ empty collection.
    allIssues = [];
    selectedId = null;
    renderBoardList([]);
    clearDetailPanel();
    const unavailable = classifyFirestoreListLoad({ ok: false });
    const userMessage =
      unavailable.kind === "unavailable"
        ? unavailable.message
        : FIRESTORE_UNAVAILABLE_USER_MESSAGE;
    if (els) {
      els.emptyEl.hidden = false;
      els.emptyEl.textContent = userMessage;
    }
    setBoardStatus(
      `${userMessage} (${formatPersistenceError(err)})`,
      "error",
    );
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
  add("ALL_UNRESOLVED", "Unresolved");
  add("ALL", "All statuses");
  for (const status of ISSUE_STATUSES) {
    add(status, status);
  }
  els.statusFilter.value = DEFAULT_BOARD_FILTERS.status;
}

function newClientRequestId(prefix: "status" | "meta" = "status"): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function saveHumanMetadata(): Promise<void> {
  if (!els || !selectedIssue || !metadataBaseline || metadataBusy) {
    return;
  }

  const issueSnapshot = selectedIssue;
  const persistence = getPersistenceStatus();
  const gate = evaluateBoardWriteGate(persistence, {
    isProductionVisitor: isProductionVisitorPersistence(),
  });
  if (!gate.allowed) {
    setMetadataStatus(gate.error, "error");
    return;
  }

  metadataBusy = true;
  els.metadataSaveBtn.disabled = true;
  els.metadataResponsibleInput.disabled = true;
  els.metadataReadinessInput.disabled = true;
  els.metadataActorLabelInput.disabled = true;
  els.metadataActorRoleSelect.disabled = true;
  setMetadataStatus(boardWriteBusyMessage("metadata", gate.surface), "info");

  const clientRequestId = newClientRequestId("meta");
  const result = await persistIssueMetadataUpdate({
    issueId: issueSnapshot.id,
    expectedResponsiblePerson: metadataBaseline.responsiblePerson,
    expectedReadinessCondition: metadataBaseline.readinessCondition,
    responsiblePersonInput: els.metadataResponsibleInput.value,
    readinessConditionInput: els.metadataReadinessInput.value,
    actor: {
      label: els.metadataActorLabelInput.value,
      role: selectedMetadataDemoRole(),
    },
    nowIso: new Date().toISOString(),
    clientRequestId,
  });

  metadataBusy = false;

  if (!result.ok) {
    syncMetadataForm(selectedIssue);
    setMetadataStatus(`${result.code}: ${result.error}`, "error");
    setDetailStatus("Metadata save rejected — persisted issue unchanged.", "error");
    return;
  }

  setMetadataStatus(
    result.alreadyApplied
      ? `Already applied metadata update (idempotent). Changed: ${result.audit.changedFields.join(", ") || "none"}.`
      : `Saved ownership/readiness. Changed: ${result.audit.changedFields.join(", ")}. Status remained ${result.issue.status}.`,
    "ok",
  );
  setDetailStatus(
    `Metadata updated for ${result.issue.id}. Refreshing board + audit…`,
    "ok",
  );

  selectedId = result.issue.id;
  await refreshIssueBoard("event");
  notifySavedIssueSync();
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
  const gate = evaluateBoardWriteGate(persistence, {
    isProductionVisitor: isProductionVisitorPersistence(),
  });
  if (!gate.allowed) {
    setTransitionStatus(gate.error, "error");
    return;
  }

  transitionBusy = true;
  els.applyBtn.disabled = true;
  setTransitionStatus(boardWriteBusyMessage("lifecycle", gate.surface), "info");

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
    boardWriteSuccessDetailMessage(result.issue.status, gate.surface),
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
    issueCountEl: $("gate42-issue-count"),
    listEl: $("gate42-list"),
    emptyEl: $("gate42-empty"),
    detailEl: $("gate42-detail"),
    detailStatusEl: $("gate42-detail-status"),
    detailTitleEl: $("gate42-detail-title"),
    detailSummaryEl: $("gate42-detail-summary"),
    detailStatusPill: $("gate42-detail-status-pill"),
    detailBlockerChip: $("gate42-detail-blocker"),
    detailLocationEl: $("gate42-detail-location"),
    detailOwnerEl: $("gate42-detail-owner"),
    detailEvidence: $("gate42-detail-evidence"),
    detailEvidenceImg: $("gate42-detail-evidence-img") as HTMLImageElement,
    detailEvidenceBadge: $("gate42-detail-evidence-badge"),
    detailEvidenceCaption: $("gate42-detail-evidence-caption"),
    detailAiReview: $("gate42-detail-ai-review"),
    detailNextAction: $("gate42-detail-next-action"),
    detailFields: $("gate42-detail-fields"),
    auditList: $("gate42-audit-list"),
    metadataPanel: $("gate47-metadata"),
    metadataResponsibleInput: $("gate47-responsible") as HTMLInputElement,
    metadataReadinessInput: $("gate47-readiness") as HTMLTextAreaElement,
    metadataActorLabelInput: $("gate47-actor-label") as HTMLInputElement,
    metadataActorRoleSelect: $("gate47-actor-role") as HTMLSelectElement,
    metadataSaveBtn: $("gate47-save-metadata") as HTMLButtonElement,
    metadataStatusEl: $("gate47-status"),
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
  syncMetadataForm(null);
  syncDetailPlaceholder();
  setDetailTab("overview");
  updateIssueCount(0);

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
  els.metadataSaveBtn.addEventListener("click", () => {
    void saveHumanMetadata();
  });

  document.querySelectorAll<HTMLButtonElement>(".detail-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.detailTab as DetailTabId | undefined;
      if (tab) {
        setDetailTab(tab);
      }
    });
  });

  document.getElementById("detail-action-update")?.addEventListener("click", () => {
    setDetailTab("lifecycle");
    els?.metadataResponsibleInput.focus();
    els?.metadataPanel.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
  document.getElementById("detail-action-status")?.addEventListener("click", () => {
    setDetailTab("lifecycle");
    els?.nextStatusSelect.focus();
    els?.transitionPanel.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });

  document.getElementById("demo-lightbox-close")?.addEventListener("click", () => {
    closeDemoLightbox();
  });
  document.getElementById("demo-lightbox")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) {
      closeDemoLightbox();
    }
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeDemoLightbox();
    }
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

/**
 * Open Issue Board focused on a specific issue (Home / global search).
 * When revealForSearch is set, board filters widen to All so the hit is not
 * hidden behind stale Unresolved/blocker/owner filters.
 */
export function openIssueOnBoard(
  issueId: string,
  options?: { revealForSearch?: boolean },
): void {
  selectedId = issueId;
  if (options?.revealForSearch && els) {
    els.statusFilter.value = "ALL";
    els.blockerFilter.value = "ALL";
    els.responsibleFilter.value = "ALL";
    filters = currentFiltersFromUi();
  }
  showWorkspace("board");
  void refreshIssueBoard("event").then(() => {
    selectedId = issueId;
    if (options?.revealForSearch && els) {
      // Re-assert after async refresh in case UI defaults re-applied.
      els.statusFilter.value = "ALL";
      els.blockerFilter.value = "ALL";
      els.responsibleFilter.value = "ALL";
      filters = currentFiltersFromUi();
      applyFiltersAndRender();
    }
    void loadAndRenderDetail(issueId);
  });
}

/** Ask GATE 4.1 saved-issue panel to re-read persisted status (read-only getDoc). */
export function notifySavedIssueSync(): void {
  window.dispatchEvent(new CustomEvent(SAVED_ISSUE_SYNC_EVENT));
}
