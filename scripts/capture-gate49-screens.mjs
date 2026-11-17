/**
 * GATE 4.9 — capture before/after product UI screenshots via headless Chrome CDP.
 * Does not run AI inference. Uses UI state only (optional E2E test proposal for review).
 */

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const PHASE = process.argv[2] === "after" ? "after" : "before";
const OUT = resolve(ROOT, ".qa-screenshots", "gate49", PHASE);
const APP_URL = process.env.GATE49_APP_URL || "http://localhost:5173/";
const DEBUG_PORT = Number(process.env.GATE49_CDP_PORT || "9340");
const CHROME =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
// Keep Chrome profile outside the Vite project root to avoid HMR watching noise.
const PROFILE = join(tmpdir(), `fieldproof-gate49-${PHASE}-chrome`);

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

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

async function shot(send, name, width, height) {
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(400);
  const png = await send("Page.captureScreenshot", { format: "png" });
  const file = resolve(OUT, `${name}-${width}x${height}.png`);
  writeFileSync(file, Buffer.from(png.data, "base64"));
  console.log(`[gate49-capture] wrote ${file}`);
  return file;
}

async function assertAppReachable() {
  const res = await fetch(APP_URL);
  if (!res.ok) {
    throw new Error(`App not reachable at ${APP_URL} (HTTP ${res.status})`);
  }
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  if (!existsSync(CHROME)) throw new Error(`Chrome missing: ${CHROME}`);
  await assertAppReachable();
  rmSync(PROFILE, { recursive: true, force: true });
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

  try {
    await waitChrome();
    await sleep(1500);
    await withCdp(async (send) => {
      await send("Page.navigate", { url: APP_URL });
      await sleep(3000);
      const href = await evalJs(send, `location.href`);
      if (!String(href).includes("5173") && !String(href).includes("5175")) {
        throw new Error(`Unexpected page URL after navigate: ${href}`);
      }

      // Capture workspace
      await evalJs(send, `document.getElementById('nav-capture')?.click()`);
      await sleep(400);
      await evalJs(
        send,
        `(() => {
          document.querySelector('#gate41-demo')?.setAttribute('open','');
          document.getElementById('gate41-load-sample')?.click();
          const n = document.getElementById('gate41-note');
          const l = document.getElementById('gate41-location');
          if (n && !n.value) n.value = 'Synthetic baseline note for UI capture';
          if (l && !l.value) l.value = 'Bay UI-Baseline';
          return true;
        })()`,
      );
      await sleep(500);
      await shot(send, "01-capture", 1440, 900);
      // Keep Analyze in frame at 1280×800 without sticky chrome.
      await evalJs(
        send,
        `document.getElementById('gate41-analyze')?.scrollIntoView({ block: 'nearest' })`,
      );
      await sleep(250);
      await shot(send, "01-capture", 1280, 800);

      // Prefer real DEV E2E inject; otherwise populate proposal DOM for visual QA only
      // (clearly labeled TEST PROPOSAL — NOT AI INFERENCE; no SDK call).
      const reviewReady = await evalJs(
        send,
        `(() => {
          if (window.__FP_E2E__?.injectTestProposal) {
            const r = window.__FP_E2E__.injectTestProposal();
            if (r?.ok) {
              document.getElementById('gate41-proposal')?.scrollIntoView({ block: 'start' });
              return 'e2e';
            }
          }
          const panel = document.getElementById('gate41-proposal');
          if (!panel) return 'missing';
          panel.hidden = false;
          const badge = document.getElementById('gate41-proposal-badge');
          if (badge) {
            badge.dataset.kind = 'test';
            badge.textContent = 'TEST PROPOSAL — NOT AI INFERENCE · human review required';
          }
          const heading = document.getElementById('gate41-proposal-heading');
          if (heading) heading.textContent = 'Human review — TEST PROPOSAL — NOT AI INFERENCE';
          const src = document.getElementById('gate41-inference-source');
          if (src) {
            src.textContent = 'TEST PROPOSAL — NOT AI INFERENCE';
            src.dataset.source = 'test';
          }
          const aiLoc = document.getElementById('gate41-ai-location');
          if (aiLoc) aiLoc.textContent = 'AI suggestion ignored on confirm';
          const title = document.getElementById('gate41-title');
          if (title) title.value = 'Missing pipe coupling — visual QA fixture';
          const desc = document.getElementById('gate41-description');
          if (desc) desc.value = 'TEST PROPOSAL — NOT AI INFERENCE. Synthetic review fixture for UI capture only.';
          const cat = document.getElementById('gate41-category');
          if (cat) cat.value = 'mechanical';
          const blocker = document.getElementById('gate41-blocker');
          if (blocker) blocker.checked = true;
          const next = document.getElementById('gate41-next-action');
          if (next) next.value = 'Order coupling and assign responsible person';
          const confirm = document.getElementById('gate41-confirm');
          const reject = document.getElementById('gate41-reject');
          if (confirm) confirm.disabled = false;
          if (reject) reject.disabled = false;
          panel.scrollIntoView({ block: 'start' });
          return 'dom-visual';
        })()`,
      );
      await sleep(500);
      await shot(send, "02-ai-review", 1440, 900);

      // Board
      await evalJs(send, `document.getElementById('nav-board')?.click()`);
      await sleep(600);
      await evalJs(send, `document.getElementById('gate42-refresh')?.click()`);
      await sleep(900);
      await shot(send, "03-board", 1440, 900);
      await shot(send, "03-board", 1280, 800);

      // Detail if a card exists — scroll detail workspace into view
      await evalJs(
        send,
        `document.querySelector('#gate42-list .issue-card')?.click()`,
      );
      await sleep(1000);
      await evalJs(
        send,
        `(() => {
          // Prefer structured identity fields in-frame; audit remains below in panel.
          document.getElementById('gate42-detail-fields')?.scrollIntoView({ block: 'center' });
          return true;
        })()`,
      );
      await sleep(400);
      await shot(send, "04-detail-audit", 1440, 900);

      writeFileSync(
        resolve(OUT, "capture-meta.json"),
        JSON.stringify(
          {
            phase: PHASE,
            appUrl: APP_URL,
            reviewReady,
            at: new Date().toISOString(),
          },
          null,
          2,
        ),
      );
    });
  } finally {
    if (chrome.pid) {
      spawn("taskkill", ["/pid", String(chrome.pid), "/T", "/F"], {
        shell: true,
        stdio: "ignore",
      });
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
