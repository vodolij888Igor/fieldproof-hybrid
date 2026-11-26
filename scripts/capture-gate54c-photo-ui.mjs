/**
 * GATE 5.4C — browser UI proof: user JPEG/PNG → Confirm → Board/Home/Detail reload.
 * Uses visitor Auth + Firestore + Storage emulators. Explicitly non-AI test proposal.
 * Does not claim Hybrid inference.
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
const OUT = resolve(ROOT, ".qa-screenshots", "gate54c");
const PROJECT = "demo-fieldproof-judge-integration";
const FS_PORT = 8083;
const AUTH_PORT = 9098;
const STORAGE_PORT = 9199;
const HUB_PORT = 4403;
const VITE_PORT = 5174;
const CHROME_PORT = 9336;
const APP_URL = `http://127.0.0.1:${VITE_PORT}/`;
const CHROME =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const TINY_PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const children = [];
const evidence = {
  gate: "5.4C-ui",
  startedAt: new Date().toISOString(),
  screenshots: [],
  checks: {},
  pass: false,
  errors: [],
};

function log(msg) {
  process.stdout.write(`[gate54c-ui] ${msg}\n`);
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
    return await fn({ send });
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
  log(`screenshot ${name}`);
  return file;
}

async function waitReady(send, timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const state = await evalJs(
      send,
      `(() => {
        const fp = window.__FP_E2E__?.getFingerprint?.();
        return fp || null;
      })()`,
    );
    if (state?.ready && state.mode === "visitor" && state.authUidFingerprint) {
      return state;
    }
    await sleep(500);
  }
  throw new Error("Visitor Auth/persistence not ready");
}

mkdirSync(OUT, { recursive: true });

async function main() {
  if (!existsSync(CHROME)) throw new Error(`Chrome not found at ${CHROME}`);
  for (const p of [FS_PORT, AUTH_PORT, STORAGE_PORT, VITE_PORT, CHROME_PORT]) {
    if (await portOpen(p)) {
      throw new Error(`Port ${p} already in use — stop leftovers first`);
    }
  }

  spawnOwned(
    "npx",
    [
      "firebase-tools",
      "emulators:start",
      "--only",
      "auth,firestore,storage",
      "--config",
      "firebase.emulator.judge-integration.json",
      "--project",
      PROJECT,
    ],
    { shell: true },
  );
  await waitPort(FS_PORT, "Firestore");
  await waitPort(AUTH_PORT, "Auth");
  await waitPort(STORAGE_PORT, "Storage");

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
        VITE_STORAGE_EMULATOR_HOST: "127.0.0.1",
        VITE_STORAGE_EMULATOR_PORT: String(STORAGE_PORT),
        VITE_JUDGE_PROJECT_ID: PROJECT,
        VITE_E2E_TEST_PROPOSAL: "true",
      },
    },
  );
  await waitPort(VITE_PORT, "Vite");

  const profile = resolve(OUT, "chrome-profile");
  rmSync(profile, { recursive: true, force: true });
  mkdirSync(profile, { recursive: true });
  spawnOwned(
    CHROME,
    [
      `--user-data-dir=${profile}`,
      `--remote-debugging-port=${CHROME_PORT}`,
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
    { shell: false, pipe: false, stdio: "ignore", detached: true },
  );
  await waitChromeDebug(CHROME_PORT);
  await sleep(1500);

  await withCdp(CHROME_PORT, async ({ send }) => {
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url: APP_URL });
    await sleep(2500);
    const fp = await waitReady(send);
    log(`ready ${fp.authUidFingerprint}`);

    await evalJs(
      send,
      `(() => {
        document.getElementById('nav-capture')?.click();
        return true;
      })()`,
    );
    await sleep(400);

    // Inject independently created synthetic PNG (not Hybrid AI).
    const injected = await evalJs(
      send,
      `(async () => {
        const b64 = ${JSON.stringify(TINY_PNG_B64)};
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const file = new File([bytes], 'gate54c-synth.png', { type: 'image/png' });
        const dt = new DataTransfer();
        dt.items.add(file);
        const input = document.getElementById('gate41-user-image');
        if (!input) return { ok: false, error: 'missing file input' };
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 400));
        const meta = document.getElementById('gate41-user-image-meta')?.textContent || '';
        return { ok: meta.includes('gate54c-synth.png'), meta };
      })()`,
    );
    if (!injected?.ok) throw new Error(`PNG inject failed: ${JSON.stringify(injected)}`);
    evidence.checks.user_png_selected = "PASS";

    await evalJs(
      send,
      `(() => {
        const note = document.getElementById('gate41-note');
        const loc = document.getElementById('gate41-location');
        if (note) note.value = 'GATE 5.4C photo persistence note';
        if (loc) loc.value = 'Storage Lab / Bay UI';
        note?.dispatchEvent(new Event('input', { bubbles: true }));
        loc?.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`,
    );

    const proposal = await evalJs(send, `window.__FP_E2E__.injectTestProposal()`);
    if (!proposal?.ok) throw new Error(`injectTestProposal failed: ${JSON.stringify(proposal)}`);
    evidence.checks.non_ai_fixture = "PASS";
    await screenshot(send, "01-capture-review-user-png");

    await evalJs(send, `document.getElementById('gate41-confirm').click()`);
    await sleep(2500);
    const saved = await evalJs(
      send,
      `(() => {
        const pre = document.getElementById('gate41-saved-pre')?.textContent || '';
        const status = document.getElementById('gate41-status')?.textContent || '';
        const idMatch = pre.match(/^id:\\s*(.+)$/m);
        return {
          savedVisible: !document.getElementById('gate41-saved')?.hidden,
          issueId: idMatch?.[1]?.trim() || window.__FP_E2E__.getFingerprint().lastIssueId,
          pre,
          status,
          photoReady: /Photo evidence stored|ready/i.test(status + pre) || /photoEvidenceStatus:\\s*ready/i.test(pre),
        };
      })()`,
    );
    if (!saved?.savedVisible || !saved.issueId) {
      throw new Error(`Confirm did not save: ${JSON.stringify(saved)}`);
    }
    evidence.checks.confirm_save = saved.photoReady ? "PASS" : "PARTIAL";
    evidence.issueId = saved.issueId;
    evidence.savedStatus = saved.status;
    await screenshot(send, "02-capture-saved-photo-ready");

    // Issue Board
    await evalJs(send, `document.getElementById('nav-board').click()`);
    await sleep(800);
    await evalJs(send, `document.getElementById('gate42-refresh')?.click()`);
    await sleep(1500);
    const board = await evalJs(
      send,
      `(() => {
        const cards = [...document.querySelectorAll('#gate42-list .issue-card')];
        const target = cards.find((c) => (c.textContent || '').includes(${JSON.stringify(saved.issueId.slice(0, 8))}))
          || cards[0];
        target?.click();
        const img = target?.querySelector('img');
        const ph = target?.querySelector('.issue-card-thumb, [data-photo-placeholder]');
        return {
          count: cards.length,
          hasImg: Boolean(img?.src),
          imgSrcPrefix: (img?.src || '').slice(0, 48),
          placeholder: ph?.textContent?.trim() || null,
        };
      })()`,
    );
    evidence.checks.board_image = board?.hasImg ? "PASS" : "FAIL";
    evidence.board = board;
    await sleep(800);
    await screenshot(send, "03-board-with-photo");

    // Detail (already opened via card click)
    await sleep(500);
    const detail = await evalJs(
      send,
      `(() => {
        const img = document.getElementById('gate42-detail-evidence-img');
        const text = document.getElementById('gate42-detail')?.textContent || '';
        return {
          hasImg: Boolean(img?.getAttribute('src')),
          imgSrcPrefix: (img?.src || '').slice(0, 64),
          mentionsPhotoNotStored: /Photo not stored/i.test(text),
        };
      })()`,
    );
    evidence.checks.detail_image = detail?.hasImg ? "PASS" : "FAIL";
    evidence.detail = detail;
    await screenshot(send, "04-detail-with-photo");

    // Home recent preview (max 3 preserved)
    await evalJs(send, `document.getElementById('nav-home')?.click()`);
    await sleep(1200);
    const home = await evalJs(
      send,
      `(() => {
        const list = [...document.querySelectorAll('#home-recent-list .home-recent-card')];
        const withImg = list.filter((c) => c.querySelector('img')?.getAttribute('src'));
        return {
          count: list.length,
          withImg: withImg.length,
          firstImg: (withImg[0]?.querySelector('img')?.src || '').slice(0, 64),
        };
      })()`,
    );
    evidence.checks.home_preview_limit =
      home?.count <= 3 ? "PASS" : "FAIL";
    evidence.checks.home_image =
      home?.withImg > 0 ? "PASS" : "FAIL";
    evidence.home = home;
    await screenshot(send, "05-home-recent-with-photo");

    // Reload persistence
    await send("Page.reload", { ignoreCache: true });
    await sleep(3000);
    await waitReady(send);
    await evalJs(send, `document.getElementById('nav-board')?.click()`);
    await sleep(800);
    await evalJs(send, `document.getElementById('gate42-refresh')?.click()`);
    await sleep(1500);
    const afterReload = await evalJs(
      send,
      `(() => {
        const cards = [...document.querySelectorAll('#gate42-list .issue-card')];
        const img = cards[0]?.querySelector('img');
        return {
          count: cards.length,
          hasImg: Boolean(img?.src),
          imgSrcPrefix: (img?.src || '').slice(0, 48),
          lastIssueId: window.__FP_E2E__?.getFingerprint?.()?.lastIssueId || null,
        };
      })()`,
    );
    evidence.checks.reload_image = afterReload?.hasImg ? "PASS" : "FAIL";
    evidence.afterReload = afterReload;
    await screenshot(send, "06-board-after-reload");
  });

  const required = [
    "user_png_selected",
    "non_ai_fixture",
    "confirm_save",
    "board_image",
    "detail_image",
    "home_preview_limit",
    "home_image",
    "reload_image",
  ];
  evidence.pass = required.every(
    (k) => evidence.checks[k] === "PASS" || evidence.checks[k] === "PARTIAL",
  ) && evidence.checks.board_image === "PASS" && evidence.checks.reload_image === "PASS";
  evidence.finishedAt = new Date().toISOString();
  writeFileSync(resolve(OUT, "gate54c-ui-evidence.json"), JSON.stringify(evidence, null, 2));
  log(`pass=${evidence.pass} checks=${JSON.stringify(evidence.checks)}`);
  if (!evidence.pass) process.exitCode = 1;
}

main()
  .catch((err) => {
    evidence.errors.push(String(err?.stack || err));
    evidence.pass = false;
    evidence.finishedAt = new Date().toISOString();
    writeFileSync(resolve(OUT, "gate54c-ui-evidence.json"), JSON.stringify(evidence, null, 2));
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await stopOwned();
    process.exit(process.exitCode || 0);
  });
