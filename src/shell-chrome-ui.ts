import { isLocalhost } from "./config";
import { matchIssuesBySearch } from "./domain/issue-search";
import type { StoredIssue } from "./domain/board";
import { formatLegacyEmulatorSidebarCopy } from "./domain/firestore-load-honesty";
import {
  formatPersistenceError,
  getPersistenceStatus,
  isProductionVisitorPersistence,
  listStoredIssues,
} from "./issue-persistence";
import { openIssueOnBoard } from "./gate42-ui";

const SEARCH_LIMIT = 8;
const DEBOUNCE_MS = 220;

function isMacPlatform(): boolean {
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function updateTopbarProfileHonesty(): void {
  const profile = document.querySelector<HTMLElement>(".topbar-profile");
  const nameEl = document.querySelector<HTMLElement>(".topbar-profile-name");
  if (!profile || !nameEl) {
    return;
  }
  const status = getPersistenceStatus();
  if (status.mode === "visitor" && status.authUid) {
    nameEl.textContent = "Guest Visitor";
    profile.title =
      "Anonymous Auth guest session for this browser — no account menu";
    profile.setAttribute("aria-label", "Anonymous Auth guest visitor");
    return;
  }
  if (status.mode === "visitor") {
    nameEl.textContent = "Guest Visitor";
    profile.title =
      "Visitor mode without a verified Auth UID yet — no account menu";
    profile.setAttribute("aria-label", "Guest visitor (Auth UID not ready)");
    return;
  }
  nameEl.textContent = "Local Demo";
  profile.title =
    "Legacy local demo identity label — not an Anonymous Auth session";
  profile.setAttribute("aria-label", "Local demo identity (no Auth UID)");
}

function updateSidebarReadyStatus(): void {
  const titleEl = document.getElementById("sidebar-ready-title");
  const metaEl = document.getElementById("sidebar-ready-meta");
  const dotEl = document.getElementById("sidebar-ready-dot");
  const infoEl = document.getElementById("sidebar-ready-info");
  const panel = document.getElementById("sidebar-ready");
  if (!titleEl || !metaEl || !dotEl || !panel) {
    return;
  }

  const status = getPersistenceStatus();
  const productionVisitor = isProductionVisitorPersistence();
  const localhost = isLocalhost();

  updateTopbarProfileHonesty();

  panel.classList.remove("is-ready", "is-warn", "is-error");

  if (!status.ready) {
    panel.classList.add("is-error");
    titleEl.textContent = "Not ready";
    metaEl.textContent = status.message || "Auth/Firestore unavailable";
    if (infoEl) {
      infoEl.title = status.message || "Persistence is not ready.";
    }
    return;
  }

  if (status.usingEmulator) {
    panel.classList.add("is-ready");
    if (status.mode === "visitor" && status.authUid) {
      titleEl.textContent = "Demo ready";
      metaEl.textContent = "Anonymous Auth · Judge emulator";
      if (infoEl) {
        infoEl.title =
          "Local visitor demo: Anonymous Auth UID present and Firestore emulator observed. Does not claim production security or Hybrid AI availability.";
      }
    } else if (status.mode === "visitor") {
      panel.classList.remove("is-ready");
      panel.classList.add("is-warn");
      titleEl.textContent = "Visitor emulator";
      metaEl.textContent = "Auth UID not ready · Emulator Firestore";
      if (infoEl) {
        infoEl.title =
          "Visitor emulator mode without a verified Auth UID yet. Persistence may be incomplete.";
      }
    } else {
      // GATE 5.4C-R2: init selected the emulator target — not a live reachability probe.
      const copy = formatLegacyEmulatorSidebarCopy();
      titleEl.textContent = copy.title;
      metaEl.textContent = copy.meta;
      if (infoEl) {
        infoEl.title = copy.titleAttribute;
      }
    }
    return;
  }

  if (productionVisitor) {
    if (status.authUid) {
      panel.classList.add("is-ready");
      titleEl.textContent = "Visitor connected";
      metaEl.textContent = localhost
        ? "Anonymous Auth · Firestore"
        : "Anonymous Auth · Production Firestore";
      if (infoEl) {
        infoEl.title =
          "Visitor Auth session ready against production Firestore. Live write success is verified in a separate gate — this status does not claim CRUD PASS. Hybrid AI availability is not asserted here.";
      }
    } else {
      panel.classList.add("is-warn");
      titleEl.textContent = "Visitor mode";
      metaEl.textContent = "Auth UID not verified · session incomplete";
      if (infoEl) {
        infoEl.title =
          "Visitor Auth/Firestore configured but Anonymous Auth UID is not ready yet. Hybrid AI availability is not asserted here.";
      }
    }
    return;
  }

  panel.classList.add("is-warn");
  titleEl.textContent = "Unknown connection";
  metaEl.textContent =
    status.mode === "legacy"
      ? "Legacy path · readiness not fully verified"
      : "Auth/Firestore state incomplete";
  if (infoEl) {
    infoEl.title = status.message || "Observed persistence status only.";
  }
}

function showSearchPanel(
  container: HTMLElement,
  content: HTMLElement | DocumentFragment,
): void {
  container.replaceChildren(content);
  container.hidden = false;
}

function showSearchMessage(
  container: HTMLElement,
  text: string,
  kind: "empty" | "error" | "loading" = "empty",
): void {
  const msg = document.createElement("p");
  msg.className =
    kind === "error"
      ? "topbar-search-empty topbar-search-error"
      : kind === "loading"
        ? "topbar-search-empty topbar-search-loading"
        : "topbar-search-empty";
  msg.setAttribute("role", kind === "error" ? "alert" : "status");
  msg.textContent = text;
  showSearchPanel(container, msg);
}

function renderSearchResults(
  container: HTMLElement,
  issues: StoredIssue[],
  query: string,
): void {
  const trimmed = query.trim();
  if (!trimmed) {
    showSearchMessage(
      container,
      "Enter a title, location, or note to search your issues.",
    );
    return;
  }

  if (issues.length === 0) {
    showSearchMessage(
      container,
      "No matching issues among accessible records.",
    );
    return;
  }

  const fragment = document.createDocumentFragment();
  const list = document.createElement("ul");
  list.className = "topbar-search-list";
  for (const issue of issues.slice(0, SEARCH_LIMIT)) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "topbar-search-item";
    button.setAttribute("role", "option");
    button.dataset.issueId = issue.id;
    button.innerHTML = `
      <strong>${escapeHtml(issue.title)}</strong>
      <span>${escapeHtml(issue.locationLabel)} · ${escapeHtml(issue.status)}</span>
    `;
    item.append(button);
    list.append(item);
  }
  fragment.append(list);
  if (issues.length > SEARCH_LIMIT) {
    const more = document.createElement("p");
    more.className = "topbar-search-more";
    more.textContent = `Showing ${SEARCH_LIMIT} of ${issues.length} matches`;
    fragment.append(more);
  }
  showSearchPanel(container, fragment);
}

function initializeIssueSearch(): void {
  const form = document.querySelector<HTMLFormElement>("#global-search-form");
  const input = document.querySelector<HTMLInputElement>("#global-issue-search");
  const results = document.querySelector<HTMLElement>("#global-search-results");
  const submitBtn = document.querySelector<HTMLButtonElement>(
    "#global-search-submit",
  );
  if (!form || !input || !results) {
    return;
  }

  if (submitBtn) {
    const tip = isMacPlatform() ? "⌘K focuses search" : "Ctrl+K focuses search";
    submitBtn.title = `Search issues (${tip})`;
  }

  let timer: number | null = null;
  let lastQuery = "";
  let requestId = 0;
  let searching = false;

  const setSearchingUi = (busy: boolean): void => {
    searching = busy;
    if (submitBtn) {
      submitBtn.disabled = busy;
      submitBtn.setAttribute("aria-busy", busy ? "true" : "false");
    }
  };

  const closeResults = (): void => {
    results.hidden = true;
  };

  const clearSearch = (): void => {
    if (timer != null) {
      window.clearTimeout(timer);
      timer = null;
    }
    input.value = "";
    lastQuery = "";
    closeResults();
  };

  const runSearch = async (
    query: string,
    options?: { fromSubmit?: boolean },
  ): Promise<void> => {
    lastQuery = query;
    const trimmed = query.trim();

    if (!trimmed) {
      if (options?.fromSubmit) {
        showSearchMessage(
          results,
          "Enter a title, location, or note to search your issues.",
        );
      } else {
        closeResults();
      }
      return;
    }

    const status = getPersistenceStatus();
    if (!status.ready) {
      showSearchMessage(
        results,
        "Search unavailable — Auth/Firestore not ready.",
        "error",
      );
      return;
    }

    const current = ++requestId;
    setSearchingUi(true);
    showSearchMessage(results, "Searching…", "loading");

    try {
      const { issues } = await listStoredIssues();
      if (current !== requestId || lastQuery !== query) {
        return;
      }
      const matched = matchIssuesBySearch(issues, query);
      renderSearchResults(results, matched, query);
    } catch (err) {
      if (current !== requestId) {
        return;
      }
      showSearchMessage(
        results,
        `Search failed — ${formatPersistenceError(err)}`,
        "error",
      );
    } finally {
      if (current === requestId) {
        setSearchingUi(false);
      }
    }
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (timer != null) {
      window.clearTimeout(timer);
      timer = null;
    }
    void runSearch(input.value, { fromSubmit: true });
  });

  input.addEventListener("input", () => {
    if (timer != null) {
      window.clearTimeout(timer);
    }
    const value = input.value;
    if (!value.trim()) {
      timer = null;
      closeResults();
      return;
    }
    timer = window.setTimeout(() => {
      void runSearch(value);
    }, DEBOUNCE_MS);
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      clearSearch();
      input.blur();
      return;
    }
    // Enter is handled by form submit; keep explicit path for certainty.
    if (event.key === "Enter") {
      event.preventDefault();
      if (timer != null) {
        window.clearTimeout(timer);
        timer = null;
      }
      void runSearch(input.value, { fromSubmit: true });
    }
  });

  results.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const button = target.closest<HTMLButtonElement>(".topbar-search-item");
    const issueId = button?.dataset.issueId;
    if (!issueId) {
      return;
    }
    openIssueOnBoard(issueId, { revealForSearch: true });
    clearSearch();
  });

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Node)) {
      return;
    }
    const wrap = form.closest(".topbar-search-wrap");
    if (wrap && !wrap.contains(target)) {
      closeResults();
    }
  });

  window.addEventListener("keydown", (event) => {
    if (searching) {
      return;
    }
    const meta = isMacPlatform() ? event.metaKey : event.ctrlKey;
    if (meta && event.key.toLowerCase() === "k") {
      event.preventDefault();
      input.focus();
      input.select();
    }
  });
}

export function initializeShellChromeUi(): void {
  updateSidebarReadyStatus();
  initializeIssueSearch();
}

export function refreshShellChromeStatus(): void {
  updateSidebarReadyStatus();
}
