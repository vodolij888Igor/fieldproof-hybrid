/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it } from "vitest";
import { getActiveWorkspace, initializeProductShell, showWorkspace } from "./shell";

function mountShellDom(): void {
  document.body.innerHTML = `
    <p id="page-kicker"></p>
    <h2 id="page-title"></h2>
    <p id="page-subtitle"></p>
    <button class="nav-tab" data-workspace="home" aria-selected="false">Home</button>
    <button class="nav-tab" data-workspace="capture" aria-selected="false">Capture</button>
    <button class="nav-tab" data-workspace="board" aria-selected="false">Board</button>
    <button class="nav-tab" data-workspace="diagnostics" aria-selected="false">Diagnostics</button>
    <div data-workspace-panel="home"></div>
    <div data-workspace-panel="capture" hidden></div>
    <div data-workspace-panel="board" hidden></div>
    <div data-workspace-panel="diagnostics" hidden></div>
  `;
}

describe("product shell root initialization", () => {
  beforeEach(() => {
    mountShellDom();
  });

  it("defaults root bootstrap to Home", () => {
    initializeProductShell();
    expect(getActiveWorkspace()).toBe("home");
    expect(document.body.dataset.workspace).toBe("home");
    expect(
      document.querySelector('button.nav-tab[data-workspace="home"]')?.getAttribute(
        "aria-selected",
      ),
    ).toBe("true");
    expect(
      document.querySelector('button.nav-tab[data-workspace="board"]')?.getAttribute(
        "aria-selected",
      ),
    ).toBe("false");
    expect(
      (document.querySelector('[data-workspace-panel="home"]') as HTMLElement).hidden,
    ).toBe(false);
    expect(
      (document.querySelector('[data-workspace-panel="board"]') as HTMLElement).hidden,
    ).toBe(true);
  });

  it("does not focus the Home panel on bootstrap (avoids full-page focus frame)", () => {
    initializeProductShell();
    const homePanel = document.querySelector(
      '[data-workspace-panel="home"]',
    ) as HTMLElement;
    expect(homePanel.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).not.toBe(homePanel);
  });

  it("moves focus to the panel when moveFocus is requested", () => {
    initializeProductShell();
    showWorkspace("board", { moveFocus: true });
    expect(document.activeElement).toBe(
      document.querySelector('[data-workspace-panel="board"]'),
    );
  });

  it("can switch workspace without moving focus", () => {
    initializeProductShell();
    showWorkspace("board", { moveFocus: false });
    expect(document.activeElement).not.toBe(
      document.querySelector('[data-workspace-panel="board"]'),
    );
    expect(getActiveWorkspace()).toBe("board");
  });

  it("keeps Home after an explicit Home re-selection (refresh-equivalent)", () => {
    initializeProductShell();
    showWorkspace("board");
    expect(getActiveWorkspace()).toBe("board");
    showWorkspace("home");
    expect(getActiveWorkspace()).toBe("home");
    expect(document.body.dataset.workspace).toBe("home");
  });
});
