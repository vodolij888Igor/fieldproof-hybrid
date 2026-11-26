/**
 * GATE 4.8d — dual Chrome profile browser E2E against visitor judge emulators.
 *
 * Owns: Auth :9098, Firestore :8083, Vite :5174, Chrome debug :9334/:9335.
 * Never touches founder :5173 or Firestore :8080.
 */

import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = resolve(ROOT, ".qa-screenshots", "gate48d");
const PROJECT = "demo-fieldproof-judge-integration";
const FS_PORT = 8083;
const AUTH_PORT = 9098;
const HUB_PORT = 4403;
const VITE_PORT = 5174;
const FOUNDER_FS = 8080;
const FOUNDER_VITE = 5173;
const CHROME_A_PORT = 9334;
const CHROME_B_PORT = 9335;
const APP_URL = `http://127.0.0.1:${VITE_PORT}/`;
const CHROME =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const children = [];
const evidence = {
  gate: "4.8d",
  startedAt: new Date().toISOString(),
  appUrl: APP_URL,
  projectId: PROJECT,
  ports: { firestore: FS_PORT, auth: AUTH_PORT, vite: VITE_PORT },
  profileA: {},
  profileB: {},
  negatives: {},
  console: { a: [], b: [] },
  screenshots: [],
  pass: false,
  errors: [],
};

function log(msg) {
  process.stdout.write(`[gate48d-e2e] ${msg}\n`);
}

/** Strip App Check debug tokens from evidence artifacts (keep issue ids). */
function sanitizeText(value) {
  return String(value || "")
    .replace(
      /Firebase App Check debug token:\s*[0-9a-f-]{36}/gi,
      "Firebase App Check debug token: [REDACTED]",
    )
    .replace(
      /debugtokens:create\s+[0-9a-f-]{36}/gi,
      "debugtokens:create [REDACTED]",
    )
    .replace(
      /debugtokens:delete\s+[0-9a-f-]{36}/gi,
      "debugtokens:delete [REDACTED]",
    );
}

function sanitizeEvidence(obj) {
  return JSON.parse(sanitizeText(JSON.stringify(obj)));
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function portOpen(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/`);
    return res.status > 0;
  } catch {
    return false;
  }
}

async function waitPort(port, label, timeoutMs = 90_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await portOpen(port)) return;
    await sleep(400);
  }
  throw new Error(`Timed out waiting for ${label} :${port}`);
}

function spawnOwned(command, args, opts = {}) {
  const child = spawn(command, args, {
    cwd: ROOT,
    shell: opts.shell ?? false,
    stdio: opts.stdio ?? ["ignore", "pipe", "pipe"],
    env: { ...process.env, ...opts.env },
    detached: opts.detached ?? false,
    windowsHide: true,
  });
  children.push(child);
  if (opts.pipe !== false) {
    child.stdout?.on("data", (b) => process.stdout.write(b));
    child.stderr?.on("data", (b) => process.stderr.write(b));
  }
  child.on("exit", (code, signal) => {
    log(`Process exit ${command} code=${code} signal=${signal}`);
  });
  return child;
}

async function waitChromeDebug(port, timeoutMs = 90_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(500);
  }
  throw new Error(`Timed out waiting for Chrome debug :${port}`);
}

async function stopOwned() {
  for (const child of [...children].reverse()) {
    if (!child || child.killed) continue;
    try {
      if (process.platform === "win32" && child.pid) {
        spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
          shell: true,
          stdio: "ignore",
        });
      } else {
        child.kill("SIGINT");
      }
    } catch {
      // ignore
    }
  }
  try {
    await fetch(`http://127.0.0.1:${HUB_PORT}/emulators/shutdown`, {
      method: "POST",
    });
  } catch {
    // ignore
  }
  await sleep(1500);
  for (const name of readdirSync(ROOT)) {
    if (name.startsWith("firebase-export-")) {
      try {
        rmSync(resolve(ROOT, name), { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  }
}

async function withCdp(port, fn) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
  if (!page) throw new Error(`No CDP page on :${port}`);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolveP, reject) => {
    ws.addEventListener("open", resolveP);
    ws.addEventListener("error", reject);
  });
  let id = 0;
  const pending = new Map();
  const consoleMsgs = [];
  ws.addEventListener("message", (ev) => {
    const data = JSON.parse(String(ev.data));
    if (data.id && pending.has(data.id)) {
      const { resolveP, reject } = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) reject(new Error(JSON.stringify(data.error)));
      else resolveP(data.result);
    }
    if (data.method === "Runtime.consoleAPICalled") {
      const text = (data.params?.args || [])
        .map((a) => a.value ?? a.description ?? "")
        .join(" ");
      consoleMsgs.push(text);
    }
    if (data.method === "Log.entryAdded") {
      consoleMsgs.push(data.params?.entry?.text || "");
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
  await send("Log.enable");
  await send("Network.enable");
  const network = {
    productionAuthFirestoreHits: [],
    appCheckHits: [],
    emulatorHits: [],
  };
  ws.addEventListener("message", (ev) => {
    const data = JSON.parse(String(ev.data));
    if (data.method === "Page.javascriptDialogOpening") {
      void send("Page.handleJavaScriptDialog", { accept: true });
      return;
    }
    if (data.method === "Network.requestWillBeSent") {
      const url = data.params?.request?.url || "";
      const bare = url.split("?")[0];
      let host = "";
      try {
        host = new URL(url).hostname;
      } catch {
        host = "";
      }
      const local = host === "127.0.0.1" || host === "localhost";
      if (local && /:(8083|9098|5174)(\/|$)/.test(url)) {
        network.emulatorHits.push(bare);
      } else if (/firebaseappcheck\.googleapis\.com/.test(url)) {
        // Primary Hybrid/App Check app still initializes; persistence uses emulators.
        network.appCheckHits.push(bare);
      } else if (
        !local &&
        /(identitytoolkit|securetoken|firestore\.googleapis|firebaseio\.com)/.test(url)
      ) {
        network.productionAuthFirestoreHits.push(bare);
      }
    }
  });
  try {
    const result = await fn({ send, consoleMsgs, network });
    return { ...result, consoleMsgs, network };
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
    throw new Error(
      r.exceptionDetails.text ||
        r.exceptionDetails.exception?.description ||
        "Runtime.evaluate failed",
    );
  }
  return r.result?.value;
}

async function screenshot(send, name) {
  const shot = await send("Page.captureScreenshot", { format: "png" });
  const file = resolve(OUT, `${name}.png`);
  writeFileSync(file, Buffer.from(shot.data, "base64"));
  evidence.screenshots.push(file);
  return file;
}

async function waitReady(send, timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const state = await evalJs(
      send,
      `(() => {
        const fp = window.__FP_E2E__?.getFingerprint?.();
        const banner = document.getElementById('gate41-persistence');
        return {
          hook: Boolean(window.__FP_E2E__),
          fp,
          banner: banner?.textContent || '',
          kind: banner?.dataset?.kind || ''
        };
      })()`,
    );
    if (state?.fp?.ready && state.fp.mode === "visitor" && state.fp.authUidFingerprint) {
      return state.fp;
    }
    await sleep(500);
  }
  throw new Error("Visitor Auth/persistence not ready in browser");
}

async function runProfileFlow(label, debugPort, opts = {}) {
  return withCdp(debugPort, async ({ send, consoleMsgs, network }) => {
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url: APP_URL });
    await sleep(2500);
    const fp = await waitReady(send);
    log(`${label} ready ${fp.authUidFingerprint} port=${fp.port}`);

    // Capture: load demo + inject test proposal + confirm
    await evalJs(
      send,
      `(() => {
        document.getElementById('nav-capture')?.click();
        document.querySelector('#gate41-demo')?.setAttribute('open','');
        return true;
      })()`,
    );
    await sleep(500);
    // Retry example load — confirm dialogs are auto-accepted via CDP.
    let fixtureReady = false;
    for (let attempt = 0; attempt < 5; attempt++) {
      await evalJs(send, `document.getElementById('gate41-load-sample')?.click()`);
      await sleep(350);
      fixtureReady = Boolean(
        await evalJs(
          send,
          `Boolean(document.getElementById('gate41-fixture')?.value)`,
        ),
      );
      if (fixtureReady) break;
    }
    if (!fixtureReady) {
      throw new Error(`${label} failed to load synthetic demo fixture`);
    }
    await evalJs(
      send,
      `(() => {
        const note = document.getElementById('gate41-note');
        const loc = document.getElementById('gate41-location');
        if (note) note.value = ${JSON.stringify(opts.note || `${label} synthetic note`)};
        if (loc) loc.value = ${JSON.stringify(opts.location || `${label} Bay`)};
        note?.dispatchEvent(new Event('input', { bubbles: true }));
        loc?.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`,
    );
    await sleep(200);

    if (opts.rejectOnly) {
      await evalJs(send, `window.__FP_E2E__.injectTestProposal()`);
      await sleep(200);
      await evalJs(send, `document.getElementById('gate41-reject').click()`);
      await sleep(500);
      const afterReject = await evalJs(
        send,
        `({ saved: !document.getElementById('gate41-saved').hidden, last: window.__FP_E2E__.getFingerprint().lastIssueId })`,
      );
      await screenshot(send, `${label}-reject`);
      return { fingerprint: fp, afterReject, consoleMsgs, network };
    }

    const injected = await evalJs(send, `window.__FP_E2E__.injectTestProposal()`);
    if (!injected?.ok) throw new Error(`${label} inject failed: ${injected?.error}`);
    await sleep(300);
    await screenshot(send, `${label}-review`);

    await evalJs(send, `document.getElementById('gate41-confirm').click()`);
    await sleep(1500);
    const afterConfirm = await evalJs(
      send,
      `(() => {
        const pre = document.getElementById('gate41-saved-pre')?.textContent || '';
        const idMatch = pre.match(/^id:\\s*(.+)$/m);
        return {
          savedVisible: !document.getElementById('gate41-saved').hidden,
          issueId: idMatch?.[1]?.trim() || window.__FP_E2E__.getFingerprint().lastIssueId,
          pre,
          inference: pre.includes('TEST PROPOSAL') || pre.includes('NOT AI INFERENCE'),
          fp: window.__FP_E2E__.getFingerprint()
        };
      })()`,
    );
    if (!afterConfirm.savedVisible || !afterConfirm.issueId) {
      throw new Error(`${label} confirm did not persist issue`);
    }
    await screenshot(send, `${label}-saved`);

    // Board + detail
    await evalJs(send, `document.getElementById('nav-board').click()`);
    await sleep(800);
    await evalJs(send, `document.getElementById('gate42-refresh').click()`);
    await sleep(1000);
    const board = await evalJs(
      send,
      `(() => {
        const cards = [...document.querySelectorAll('#gate42-list .issue-card')];
        cards[0]?.click();
        return {
          count: cards.length,
          titles: cards.map(c => c.querySelector('.issue-card-title')?.textContent || '')
        };
      })()`,
    );
    await sleep(1000);
    await screenshot(send, `${label}-board-detail`);

    if (opts.metadataAndLifecycle) {
      await evalJs(
        send,
        `(() => {
          const r = document.getElementById('gate47-responsible');
          const ready = document.getElementById('gate47-readiness');
          const actor = document.getElementById('gate47-actor-label');
          const role = document.getElementById('gate47-actor-role');
          r.value = 'Demo Foreman A';
          ready.value = 'Parts staged for E2E';
          actor.value = 'Demo Foreman A';
          role.value = 'Foreman';
          r.dispatchEvent(new Event('input', { bubbles: true }));
          ready.dispatchEvent(new Event('input', { bubbles: true }));
          document.getElementById('gate47-save-metadata').click();
          return true;
        })()`,
      );
      await sleep(1200);
      await screenshot(send, `${label}-metadata`);

      const transitions = [
        { role: "Worker", next: "BLOCKED", notes: "", confirm: false, actor: "Demo Worker A" },
        {
          role: "Foreman",
          next: "READY_TO_RESUME",
          notes: "Blocker cleared on site",
          confirm: true,
          actor: "Demo Foreman A",
        },
        { role: "Worker", next: "WORK_REPORTED_DONE", notes: "", confirm: false, actor: "Demo Worker A" },
        { role: "Worker", next: "PENDING_VERIFICATION", notes: "", confirm: false, actor: "Demo Worker A" },
        {
          role: "Verifier",
          next: "VERIFIED_CLOSED",
          notes: "Verified complete in simulation",
          confirm: true,
          actor: "Demo Verifier A",
        },
      ];
      for (const step of transitions) {
        await evalJs(
          send,
          `(() => {
            const role = document.getElementById('gate44-actor-role');
            const actor = document.getElementById('gate44-actor-label');
            const next = document.getElementById('gate44-next-status');
            const notes = document.getElementById('gate44-notes');
            const reason = document.getElementById('gate44-reason');
            const confirm = document.getElementById('gate44-confirm');
            role.value = ${JSON.stringify(step.role)};
            role.dispatchEvent(new Event('change', { bubbles: true }));
            actor.value = ${JSON.stringify(step.actor)};
            // allow options to rebuild
            return true;
          })()`,
        );
        await sleep(300);
        await evalJs(
          send,
          `(() => {
            const next = document.getElementById('gate44-next-status');
            next.value = ${JSON.stringify(step.next)};
            next.dispatchEvent(new Event('change', { bubbles: true }));
            document.getElementById('gate44-notes').value = ${JSON.stringify(step.notes)};
            document.getElementById('gate44-reason').value = '';
            const confirm = document.getElementById('gate44-confirm');
            confirm.checked = ${step.confirm ? "true" : "false"};
            document.getElementById('gate44-apply').click();
            return next.value;
          })()`,
        );
        await sleep(1200);
      }
      await screenshot(send, `${label}-closed`);

      // Illegal jump attempt while OPEN was already done; try metadata while closed
      const closedMeta = await evalJs(
        send,
        `(() => {
          const btn = document.getElementById('gate47-save-metadata');
          return { disabled: Boolean(btn?.disabled), status: document.getElementById('gate44-current-status')?.textContent };
        })()`,
      );

      // Reopen
      await evalJs(
        send,
        `(() => {
          const role = document.getElementById('gate44-actor-role');
          role.value = 'Verifier';
          role.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        })()`,
      );
      await sleep(300);
      await evalJs(
        send,
        `(() => {
          const next = document.getElementById('gate44-next-status');
          next.value = 'REOPENED';
          next.dispatchEvent(new Event('change', { bubbles: true }));
          document.getElementById('gate44-reason').value = 'New synthetic defect after closeout';
          document.getElementById('gate44-notes').value = '';
          document.getElementById('gate44-confirm').checked = false;
          document.getElementById('gate44-apply').click();
          return true;
        })()`,
      );
      await sleep(1200);
      await screenshot(send, `${label}-reopened`);

      const detail = await evalJs(
        send,
        `(() => {
          const pre = document.getElementById('gate42-detail-pre')?.textContent || '';
          const audit =
            document.getElementById('gate42-audit-list')?.textContent ||
            document.getElementById('gate42-audit-pre')?.textContent ||
            '';
          return {
            status: document.getElementById('gate44-current-status')?.textContent,
            detail: pre,
            audit,
            hasCreated:
              audit.includes('issue_created') || audit.includes('Issue created'),
            hasMeta:
              audit.includes('issue_metadata_updated') ||
              audit.includes('Ownership / readiness updated'),
            hasTransition:
              audit.includes('status_transition') ||
              audit.includes('Status transition'),
            cardCount: document.querySelectorAll('#gate42-list .issue-card').length
          };
        })()`,
      );

      // Reload persistence
      const beforeReload = await evalJs(send, `window.__FP_E2E__.getFingerprint()`);
      await send("Page.reload", { ignoreCache: false });
      await sleep(3000);
      const afterReloadFp = await waitReady(send);
      await evalJs(send, `document.getElementById('nav-board').click()`);
      await sleep(500);
      await evalJs(send, `document.getElementById('gate42-refresh').click()`);
      await sleep(1000);
      const afterReloadBoard = await evalJs(
        send,
        `(() => {
          const cards = [...document.querySelectorAll('#gate42-list .issue-card')];
          cards[0]?.click();
          return {
            count: cards.length,
            fp: window.__FP_E2E__.getFingerprint(),
            auditLen: (
              document.getElementById('gate42-audit-list')?.textContent ||
              document.getElementById('gate42-audit-pre')?.textContent ||
              ''
            ).length
          };
        })()`,
      );
      await sleep(800);
      await screenshot(send, `${label}-after-reload`);

      // Negative: invalid transition from REOPENED to VERIFIED_CLOSED
      await evalJs(
        send,
        `(() => {
          const role = document.getElementById('gate44-actor-role');
          role.value = 'Verifier';
          role.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        })()`,
      );
      await sleep(250);
      const illegal = await evalJs(
        send,
        `(() => {
          const next = document.getElementById('gate44-next-status');
          const options = [...next.options].map(o => o.value);
          // Try to force an illegal value if not in list
          next.value = 'VERIFIED_CLOSED';
          next.dispatchEvent(new Event('change', { bubbles: true }));
          document.getElementById('gate44-apply').click();
          return {
            options,
            statusText: document.getElementById('gate44-status')?.textContent || '',
            current: document.getElementById('gate44-current-status')?.textContent || ''
          };
        })()`,
      );
      await sleep(800);

      return {
        fingerprint: fp,
        issueId: afterConfirm.issueId,
        afterConfirm,
        board,
        closedMeta,
        detail,
        beforeReload,
        afterReloadFp,
        afterReloadBoard,
        illegal,
        consoleMsgs,
        network,
      };
    }

    return {
      fingerprint: fp,
      issueId: afterConfirm.issueId,
      afterConfirm,
      board,
      consoleMsgs,
      network,
    };
  });
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  log(`Isolation: Vite :${VITE_PORT}, Auth :${AUTH_PORT}, FS :${FS_PORT}; never :${FOUNDER_VITE}/:${FOUNDER_FS}`);

  if (!(await portOpen(FOUNDER_FS))) {
    log(`Note: founder :${FOUNDER_FS} not listening (OK if unused)`);
  } else {
    log(`Founder Firestore :${FOUNDER_FS} remains untouched`);
  }
  if (await portOpen(FS_PORT)) throw new Error(`Port ${FS_PORT} already in use`);
  if (await portOpen(AUTH_PORT)) throw new Error(`Port ${AUTH_PORT} already in use`);
  if (await portOpen(VITE_PORT)) throw new Error(`Port ${VITE_PORT} already in use`);
  if (!existsSync(CHROME)) throw new Error(`Chrome not found at ${CHROME}`);

  // Judge emulators (npx needs shell on Windows)
  spawnOwned(
    "npx",
    [
      "firebase-tools",
      "emulators:start",
      "--only",
      "auth,firestore",
      "--config",
      "firebase.emulator.judge-integration.json",
      "--project",
      PROJECT,
    ],
    { shell: true },
  );
  await waitPort(FS_PORT, "Firestore");
  await waitPort(AUTH_PORT, "Auth");

  // Vite visitor E2E app
  spawnOwned(
    "npx",
    ["vite", "--host", "127.0.0.1", "--port", String(VITE_PORT), "--strictPort"],
    {
      shell: true,
      env: {
        VITE_PERSISTENCE_MODE: "visitor",
        VITE_USE_FIRESTORE_EMULATOR: "true",
        VITE_FIRESTORE_EMULATOR_HOST: "127.0.0.1",
        VITE_FIRESTORE_EMULATOR_PORT: String(FS_PORT),
        VITE_AUTH_EMULATOR_HOST: "127.0.0.1",
        VITE_AUTH_EMULATOR_PORT: String(AUTH_PORT),
        VITE_JUDGE_PROJECT_ID: PROJECT,
        VITE_E2E_TEST_PROPOSAL: "true",
      },
    },
  );
  await waitPort(VITE_PORT, "Vite");

  const profileA = resolve(OUT, "chrome-profile-a");
  const profileB = resolve(OUT, "chrome-profile-b");
  rmSync(profileA, { recursive: true, force: true });
  rmSync(profileB, { recursive: true, force: true });
  mkdirSync(profileA, { recursive: true });
  mkdirSync(profileB, { recursive: true });

  const chromeArgs = (profile, port) => [
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${port}`,
    "--remote-debugging-address=127.0.0.1",
    "--remote-allow-origins=*",
    "--headless=new",
    "--disable-gpu",
    "--disable-extensions",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-popup-blocking",
    "--window-size=1440,900",
    APP_URL,
  ];

  // Chrome must not use shell:true — it breaks quoted user-data-dir paths on Windows.
  spawnOwned(CHROME, chromeArgs(profileA, CHROME_A_PORT), {
    shell: false,
    pipe: false,
    stdio: "ignore",
    detached: true,
  });
  spawnOwned(CHROME, chromeArgs(profileB, CHROME_B_PORT), {
    shell: false,
    pipe: false,
    stdio: "ignore",
    detached: true,
  });
  await waitChromeDebug(CHROME_A_PORT);
  await waitChromeDebug(CHROME_B_PORT);
  await sleep(2000);

  // Reject-only negative in a fresh navigation on A first? Do full A flow, then B.
  const a = await runProfileFlow("profileA", CHROME_A_PORT, {
    note: "Profile A synthetic note — missing coupling",
    location: "Bay A-E2E",
    metadataAndLifecycle: true,
  });
  evidence.profileA = {
    uidFingerprint: a.fingerprint.authUidFingerprint,
    issueId: a.issueId,
    boardCount: a.board.count,
    reloadUidMatch:
      a.beforeReload.authUidFingerprint === a.afterReloadFp.authUidFingerprint,
    reloadIssueMatch: a.afterReloadBoard.fp.lastIssueId === a.issueId,
    reloadBoardCount: a.afterReloadBoard.count,
    auditSurvived: a.afterReloadBoard.auditLen > 0,
    detail: {
      status: a.detail.status,
      hasCreated: a.detail.hasCreated,
      hasMeta: a.detail.hasMeta,
      hasTransition: a.detail.hasTransition,
    },
    closedMetadataDisabled: a.closedMeta.disabled,
    productionAuthFirestoreHits: a.network.productionAuthFirestoreHits,
    appCheckHits: a.network.appCheckHits?.length || 0,
  };
  evidence.console.a = a.consoleMsgs.slice(-30).map(sanitizeText);

  const b = await runProfileFlow("profileB", CHROME_B_PORT, {
    note: "Profile B synthetic note — independent visitor",
    location: "Bay B-E2E",
    metadataAndLifecycle: false,
  });
  evidence.profileB = {
    uidFingerprint: b.fingerprint.authUidFingerprint,
    issueId: b.issueId,
    boardCount: b.board.count,
    distinctUid: b.fingerprint.authUidFingerprint !== a.fingerprint.authUidFingerprint,
    distinctIssue: b.issueId !== a.issueId,
    productionAuthFirestoreHits: b.network.productionAuthFirestoreHits,
    appCheckHits: b.network.appCheckHits?.length || 0,
  };
  evidence.console.b = b.consoleMsgs.slice(-30).map(sanitizeText);

  // Reload B session
  const bReload = await withCdp(CHROME_B_PORT, async ({ send }) => {
    const before = await evalJs(send, `window.__FP_E2E__.getFingerprint()`);
    await send("Page.reload", { ignoreCache: false });
    await sleep(3000);
    const after = await waitReady(send);
    await evalJs(send, `document.getElementById('nav-board').click()`);
    await sleep(500);
    await evalJs(send, `document.getElementById('gate42-refresh').click()`);
    await sleep(800);
    const board = await evalJs(
      send,
      `({ count: document.querySelectorAll('#gate42-list .issue-card').length, fp: window.__FP_E2E__.getFingerprint() })`,
    );
    await screenshot(send, "profileB-after-reload");
    return { before, after, board };
  });
  evidence.profileB.reloadUidMatch =
    bReload.before.authUidFingerprint === bReload.after.authUidFingerprint;
  evidence.profileB.reloadBoardCount = bReload.board.count;

  // Re-check A still isolated after B activity
  const aIsolation = await withCdp(CHROME_A_PORT, async ({ send }) => {
    await evalJs(send, `document.getElementById('nav-board').click()`);
    await sleep(300);
    await evalJs(send, `document.getElementById('gate42-refresh').click()`);
    await sleep(800);
    return evalJs(
      send,
      `({
        count: document.querySelectorAll('#gate42-list .issue-card').length,
        fp: window.__FP_E2E__.getFingerprint(),
        titles: [...document.querySelectorAll('#gate42-list .issue-card-title')].map(t => t.textContent)
      })`,
    );
  });
  evidence.profileA.isolationAfterB = aIsolation;

  // Reject path on B (new proposal reject should not add issue)
  const reject = await withCdp(CHROME_B_PORT, async ({ send }) => {
    await evalJs(send, `document.getElementById('nav-capture').click()`);
    await sleep(200);
    await evalJs(
      send,
      `(() => {
        document.querySelector('#gate41-demo')?.setAttribute('open','');
        document.getElementById('gate41-load-sample')?.click();
        return window.__FP_E2E__.injectTestProposal();
      })()`,
    );
    await sleep(300);
    const before = await evalJs(send, `window.__FP_E2E__.getFingerprint().lastIssueId`);
    await evalJs(send, `document.getElementById('gate41-reject').click()`);
    await sleep(500);
    await evalJs(send, `document.getElementById('nav-board').click()`);
    await evalJs(send, `document.getElementById('gate42-refresh').click()`);
    await sleep(800);
    const after = await evalJs(
      send,
      `({ count: document.querySelectorAll('#gate42-list .issue-card').length, last: window.__FP_E2E__.getFingerprint().lastIssueId })`,
    );
    return { before, after };
  });
  evidence.negatives.rejectNoNewIssue =
    reject.after.count === 1 && reject.after.last === reject.before;

  evidence.negatives.noProductionAuthFirestore =
    (a.network.productionAuthFirestoreHits?.length || 0) === 0 &&
    (b.network.productionAuthFirestoreHits?.length || 0) === 0;
  evidence.negatives.appCheckInitObserved =
    (a.network.appCheckHits?.length || 0) > 0 ||
    (b.network.appCheckHits?.length || 0) > 0;
  evidence.negatives.distinctVisitors = evidence.profileB.distinctUid && evidence.profileB.distinctIssue;
  evidence.negatives.aSeesOnlyOwn =
    aIsolation.count === 1 && aIsolation.fp.lastIssueId === a.issueId;
  evidence.negatives.reloadPersistenceA = evidence.profileA.reloadUidMatch && evidence.profileA.reloadIssueMatch;

  const failures = [];
  if (!evidence.profileA.reloadUidMatch) failures.push("A reload UID mismatch");
  if (!evidence.profileA.reloadIssueMatch) failures.push("A reload issue mismatch");
  if (!evidence.profileB.distinctUid) failures.push("A/B UID collision");
  if (!evidence.profileB.distinctIssue) failures.push("A/B issue collision");
  if (!evidence.negatives.aSeesOnlyOwn) failures.push("A saw foreign issues");
  if (!evidence.negatives.rejectNoNewIssue) failures.push("Reject created/changed issue unexpectedly");
  if (!evidence.negatives.noProductionAuthFirestore) failures.push("Production Auth/Firestore network hits");
  if (!a.detail?.hasCreated || !a.detail?.hasMeta || !a.detail?.hasTransition) {
    failures.push("Missing expected audit types on A");
  }
  if (a.afterReloadBoard.count !== 1) failures.push("A reload created duplicate cards");

  evidence.errors = failures;
  evidence.pass = failures.length === 0;
  evidence.finishedAt = new Date().toISOString();
  writeFileSync(
    resolve(OUT, "gate48d-evidence.json"),
    JSON.stringify(sanitizeEvidence(evidence), null, 2),
  );
  log(evidence.pass ? "GATE 4.8d browser E2E PASS" : `GATE 4.8d browser E2E FAIL: ${failures.join("; ")}`);
  if (!evidence.pass) process.exitCode = 1;
}

main()
  .catch((err) => {
    evidence.pass = false;
    evidence.errors.push(String(err));
    evidence.finishedAt = new Date().toISOString();
    try {
      mkdirSync(OUT, { recursive: true });
      writeFileSync(
        resolve(OUT, "gate48d-evidence.json"),
        JSON.stringify(sanitizeEvidence(evidence), null, 2),
      );
    } catch {
      // ignore
    }
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await stopOwned();
  });
