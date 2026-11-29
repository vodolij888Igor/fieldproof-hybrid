/**
 * Product shell navigation.
 * Hides/shows workspaces without destroying DOM state, forms, or selection.
 * Navigation alone performs no Firestore writes and no inference.
 */

export type WorkspaceId = "home" | "capture" | "board" | "diagnostics";

const WORKSPACES: WorkspaceId[] = ["home", "capture", "board", "diagnostics"];

const PAGE_COPY: Record<
  WorkspaceId,
  { kicker: string; title: string; subtitle: string }
> = {
  home: {
    kicker: "FieldProof Hybrid",
    title: "Home",
    subtitle: "Capture issues, review AI drafts, and keep unfinished field work visible.",
  },
  capture: {
    kicker: "Step 1 · Report a problem",
    title: "Capture Issue",
    subtitle: "Take or upload a photo, write a short note, then ask AI for a draft suggestion.",
  },
  board: {
    kicker: "Step 2 · Track progress",
    title: "Issue Board",
    subtitle: "See open issues, who owns them, and what to do next.",
  },
  diagnostics: {
    kicker: "Optional checks",
    title: "Diagnostics",
    subtitle: "Technical checks for AI connection. Most field work does not need this screen.",
  },
};

let activeWorkspace: WorkspaceId = "home";

function panelFor(id: WorkspaceId): HTMLElement | null {
  return document.querySelector(`[data-workspace-panel="${id}"]`);
}

function tabFor(id: WorkspaceId): HTMLButtonElement | null {
  return document.querySelector(`button.nav-tab[data-workspace="${id}"]`);
}

function syncPageChrome(id: WorkspaceId): void {
  const copy = PAGE_COPY[id];
  const kicker = document.getElementById("page-kicker");
  const title = document.getElementById("page-title");
  const subtitle = document.getElementById("page-subtitle");
  if (kicker) kicker.textContent = copy.kicker;
  if (title) title.textContent = copy.title;
  if (subtitle) subtitle.textContent = copy.subtitle;
  document.body.dataset.workspace = id;
}

export function getActiveWorkspace(): WorkspaceId {
  return activeWorkspace;
}

/**
 * Switch visible workspace. Keeps all panels in the DOM so capture form,
 * AI proposal, board filters, selection, and diagnostics state survive.
 */
export function showWorkspace(
  next: WorkspaceId,
  options: { moveFocus?: boolean } = {},
): void {
  if (!WORKSPACES.includes(next)) {
    return;
  }
  const moveFocus = options.moveFocus !== false;
  activeWorkspace = next;
  syncPageChrome(next);

  for (const id of WORKSPACES) {
    const panel = panelFor(id);
    const tab = tabFor(id);
    const selected = id === next;
    if (panel) {
      panel.hidden = !selected;
    }
    if (tab) {
      tab.setAttribute("aria-selected", selected ? "true" : "false");
      tab.tabIndex = selected ? 0 : -1;
    }
  }

  const target = panelFor(next);
  if (target) {
    if (!target.hasAttribute("tabindex")) {
      target.setAttribute("tabindex", "-1");
    }
    // Initial bootstrap should not steal focus (avoids a full-page focus rectangle
    // on Ctrl+F5). User-driven navigation still moves focus for assistive tech.
    if (moveFocus) {
      target.focus({ preventScroll: true });
    }
  }
}

export function initializeProductShell(): void {
  const tabs = Array.from(
    document.querySelectorAll<HTMLButtonElement>("button.nav-tab[data-workspace]"),
  );

  for (const tab of tabs) {
    tab.addEventListener("click", (event) => {
      const workspace = tab.dataset.workspace as WorkspaceId | undefined;
      if (workspace) {
        // Mouse clicks (detail >= 1) must not focus the full-page panel — that
        // paints an unwanted outer rectangle in Chrome. Keyboard activation
        // (detail === 0) still moves focus for assistive tech.
        showWorkspace(workspace, { moveFocus: event.detail === 0 });
      }
    });
  }

  document.querySelectorAll<HTMLElement>("[data-workspace-jump]").forEach((el) => {
    el.addEventListener("click", (event) => {
      const workspace = el.dataset.workspaceJump as WorkspaceId | undefined;
      if (workspace) {
        showWorkspace(workspace, { moveFocus: event.detail === 0 });
      }
    });
  });

  showWorkspace("home", { moveFocus: false });
}
