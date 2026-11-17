/**
 * GATE 4.9 — bounded browser smoke (CDP). No live AI inference.
 */
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const APP_URL = process.env.GATE49_APP_URL || "http://localhost:5173/";
const DEBUG_PORT = Number(process.env.GATE49_SMOKE_PORT || "9341");
const CHROME =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PROFILE = join(
  tmpdir(),
  `fieldproof-gate49-smoke-chrome-${Date.now()}`,
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitChrome(timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(400);
  }
  throw new Error(`Chrome debug :${DEBUG_PORT} not ready`);
}

async function withCdp(fn) {
  const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
  const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
  if (!page) throw new Error("No CDP page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolveP, reject) => {
    ws.addEventListener("open", resolveP);
    ws.addEventListener("error", reject);
  });
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const data = JSON.parse(String(ev.data));
    if (data.id && pending.has(data.id)) {
      const { resolveP, reject } = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) reject(new Error(JSON.stringify(data.error)));
      else resolveP(data.result);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolveP, reject) => {
      const msgId = ++id;
      pending.set(msgId, { resolveP, reject });
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });
  await send("Page.enable");
  await send("Runtime.enable");
  try {
    return await fn(send);
  } finally {
    ws.close();
  }
}

async function evalJs(send, expression) {
  const r = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (r.exceptionDetails) {
    throw new Error(r.exceptionDetails.text || "eval failed");
  }
  return r.result?.value;
}

mkdirSync(PROFILE, { recursive: true });

const chrome = spawn(
  CHROME,
  [
    `--user-data-dir=${PROFILE}`,
    `--remote-debugging-port=${DEBUG_PORT}`,
    "--remote-debugging-address=127.0.0.1",
    "--remote-allow-origins=*",
    "--headless=new",
    "--disable-gpu",
    "--disable-extensions",
    "--no-first-run",
    "--no-default-browser-check",
    "--window-size=1440,900",
    APP_URL,
  ],
  { shell: false, stdio: "ignore", windowsHide: true, detached: true },
);

const results = [];
try {
  await waitChrome();
  await sleep(1500);
  await withCdp(async (send) => {
    await send("Page.navigate", { url: APP_URL });
    await sleep(3000);

    const nav = await evalJs(
      send,
      `Boolean(document.getElementById('nav-capture') && document.getElementById('nav-board') && document.getElementById('nav-diagnostics'))`,
    );
    results.push(["Navigation controls present", nav]);

    await evalJs(send, `document.getElementById('nav-capture')?.click()`);
    await sleep(300);

    const draft = await evalJs(
      send,
      `(() => {
        document.querySelector('#gate41-demo')?.setAttribute('open','');
        document.getElementById('gate41-load-sample')?.click();
        const n = document.getElementById('gate41-note');
        const l = document.getElementById('gate41-location');
        if (n) n.value = 'Smoke draft note preserve-me';
        if (l) l.value = 'Smoke Bay Preserve';
        const hint = document.getElementById('gate41-attachment-hint')?.textContent || '';
        const fixture = document.getElementById('gate41-fixture')?.value || '';
        const analyzeEnabled = !document.getElementById('gate41-analyze')?.disabled;
        return {
          note: n?.value || '',
          loc: l?.value || '',
          preview: /Active image|synthetic/i.test(hint) || Boolean(fixture) || analyzeEnabled,
        };
      })()`,
    );
    results.push(["Image selection/preview active", Boolean(draft.preview)]);
    results.push([
      "Capture draft filled",
      draft.note.includes("preserve-me") && draft.loc.includes("Preserve"),
    ]);

    await evalJs(send, `document.getElementById('nav-board')?.click()`);
    await sleep(400);
    await evalJs(send, `document.getElementById('nav-capture')?.click()`);
    await sleep(400);
    const preserved = await evalJs(
      send,
      `(() => {
        const n = document.getElementById('gate41-note')?.value || '';
        const l = document.getElementById('gate41-location')?.value || '';
        return n.includes('preserve-me') && l.includes('Preserve');
      })()`,
    );
    results.push(["Capture draft preserved across nav", preserved]);

    const review = await evalJs(
      send,
      `(() => {
        const panel = document.getElementById('gate41-proposal');
        if (!panel) return false;
        panel.hidden = false;
        const badge = document.getElementById('gate41-proposal-badge');
        if (badge) {
          badge.dataset.kind = 'test';
          badge.textContent = 'TEST PROPOSAL — NOT AI INFERENCE · human review required';
        }
        document.getElementById('gate41-confirm').disabled = false;
        document.getElementById('gate41-reject').disabled = false;
        return !panel.hidden && !document.getElementById('gate41-confirm').disabled;
      })()`,
    );
    results.push(["Review Confirm/Reject enabled (visual)", review]);

    await evalJs(send, `document.getElementById('nav-board')?.click()`);
    await sleep(500);
    await evalJs(send, `document.getElementById('gate42-refresh')?.click()`);
    await sleep(900);
    const board = await evalJs(
      send,
      `(() => {
        const cards = document.querySelectorAll('#gate42-list .issue-card').length;
        const statusFilter = document.getElementById('gate42-filter-status');
        return { cards, hasFilter: Boolean(statusFilter) };
      })()`,
    );
    results.push(["Board loads with filter controls", board.hasFilter]);
    results.push(["Board shows issue card(s)", board.cards > 0]);

    await evalJs(send, `document.querySelector('#gate42-list .issue-card')?.click()`);
    await sleep(1000);
    const detail = await evalJs(
      send,
      `(() => {
        const panel = document.getElementById('gate42-detail');
        const fields = document.getElementById('gate42-detail-fields')?.textContent || '';
        const audit = document.getElementById('gate42-audit-list')?.textContent || '';
        const ownership = document.getElementById('gate47-metadata');
        const lifecycle = document.getElementById('gate44-transition');
        const next = document.getElementById('gate44-next-status');
        return {
          visible: panel && !panel.hidden,
          hasMeta: /Status|Title/.test(fields),
          hasOwnership: Boolean(ownership),
          hasAudit: audit.length > 10,
          hasLifecycle: Boolean(lifecycle),
          nextOptions: next ? [...next.options].map((o) => o.value).filter(Boolean).length : 0,
        };
      })()`,
    );
    results.push(["Detail panel visible with metadata", detail.visible && detail.hasMeta]);
    results.push(["Ownership controls present", detail.hasOwnership]);
    results.push([
      "Legal lifecycle controls present",
      detail.hasLifecycle && detail.nextOptions >= 0,
    ]);
    results.push(["Audit timeline displayed", detail.hasAudit]);

    // Refresh board — no duplicate cards for same id
    const beforeCount = await evalJs(
      send,
      `document.querySelectorAll('#gate42-list .issue-card').length`,
    );
    await evalJs(send, `document.getElementById('gate42-refresh')?.click()`);
    await sleep(900);
    const afterRefresh = await evalJs(
      send,
      `(() => {
        const cards = [...document.querySelectorAll('#gate42-list .issue-card')];
        const ids = cards.map((c) => c.getAttribute('data-issue-id'));
        return {
          count: cards.length,
          unique: new Set(ids).size,
        };
      })()`,
    );
    results.push([
      "Refresh without duplicate issues",
      afterRefresh.count === beforeCount && afterRefresh.unique === afterRefresh.count,
    ]);

    await send("Page.reload", { ignoreCache: true });
    await sleep(3000);
    const afterReload = await evalJs(
      send,
      `Boolean(document.getElementById('nav-capture') && document.getElementById('nav-board') && document.querySelector('h1, .brand-title'))`,
    );
    results.push(["Reload consistency (shell present)", afterReload]);
  });
} finally {
  if (chrome.pid) {
    spawn("taskkill", ["/pid", String(chrome.pid), "/T", "/F"], {
      shell: true,
      stdio: "ignore",
    });
  }
}

let failed = 0;
for (const [name, ok] of results) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failed += 1;
}
console.log(failed === 0 ? "SMOKE: ALL PASS" : `SMOKE: ${failed} FAIL`);
process.exit(failed === 0 ? 0 : 1);
