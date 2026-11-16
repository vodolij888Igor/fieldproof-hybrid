/**
 * GATE 4.5b — product shell navigation.
 * Hides/shows workspaces without destroying DOM state, forms, or selection.
 * Navigation alone performs no Firestore writes and no inference.
 */

export type WorkspaceId = "capture" | "board" | "diagnostics";

const WORKSPACES: WorkspaceId[] = ["capture", "board", "diagnostics"];

let activeWorkspace: WorkspaceId = "capture";

function panelFor(id: WorkspaceId): HTMLElement | null {
  return document.querySelector(`[data-workspace-panel="${id}"]`);
}

function tabFor(id: WorkspaceId): HTMLButtonElement | null {
  return document.querySelector(`button.nav-tab[data-workspace="${id}"]`);
}

export function getActiveWorkspace(): WorkspaceId {
  return activeWorkspace;
}

/**
 * Switch visible workspace. Keeps all panels in the DOM so capture form,
 * AI proposal, board filters, selection, and diagnostics state survive.
 */
export function showWorkspace(next: WorkspaceId): void {
  if (!WORKSPACES.includes(next)) {
    return;
  }
  activeWorkspace = next;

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
    // Focus the panel for keyboard users without scrolling away violently.
    if (!target.hasAttribute("tabindex")) {
      target.setAttribute("tabindex", "-1");
    }
    target.focus({ preventScroll: true });
  }
}

export function initializeProductShell(): void {
  const tabs = Array.from(
    document.querySelectorAll<HTMLButtonElement>("button.nav-tab[data-workspace]"),
  );

  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      const workspace = tab.dataset.workspace as WorkspaceId | undefined;
      if (workspace) {
        showWorkspace(workspace);
      }
    });
  }

  document.querySelectorAll<HTMLElement>("[data-workspace-jump]").forEach((el) => {
    el.addEventListener("click", () => {
      const workspace = el.dataset.workspaceJump as WorkspaceId | undefined;
      if (workspace) {
        showWorkspace(workspace);
      }
    });
  });

  // Capture is the default judge-facing workspace; diagnostics stay off-path.
  showWorkspace("capture");
}
