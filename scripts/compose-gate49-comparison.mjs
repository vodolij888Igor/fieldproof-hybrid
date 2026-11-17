/**
 * GATE 4.9 — compose BEFORE/AFTER contact sheet via headless Chrome.
 * Preserves existing screenshots; writes final-comparison.png.
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = resolve(import.meta.dirname, "..");
const GATE49 = resolve(ROOT, ".qa-screenshots", "gate49");
const OUT = resolve(GATE49, "final-comparison.png");
const DEBUG_PORT = Number(process.env.GATE49_COMPARE_PORT || "9342");
const CHROME =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PROFILE = join(tmpdir(), `fieldproof-gate49-compare-${Date.now()}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PAIRS = [
  ["Capture 1440×900", "01-capture-1440x900.png"],
  ["Capture 1280×800", "01-capture-1280x800.png"],
  ["AI Review 1440×900", "02-ai-review-1440x900.png"],
  ["Issue Board 1440×900", "03-board-1440x900.png"],
  ["Issue Board 1280×800", "03-board-1280x800.png"],
  ["Detail / Audit 1440×900", "04-detail-audit-1440x900.png"],
];

function absUrl(phase, file) {
  return pathToFileURL(resolve(GATE49, phase, file)).href;
}

for (const [, file] of PAIRS) {
  for (const phase of ["before", "after"]) {
    const p = resolve(GATE49, phase, file);
    if (!existsSync(p)) {
      throw new Error(`Missing screenshot: ${p}`);
    }
  }
}

const rows = PAIRS.map(
  ([label, file]) => `
  <section class="row">
    <h2>${label}</h2>
    <div class="pair">
      <figure>
        <figcaption>BEFORE</figcaption>
        <img src="${absUrl("before", file)}" alt="Before ${label}" />
      </figure>
      <figure>
        <figcaption>AFTER</figcaption>
        <img src="${absUrl("after", file)}" alt="After ${label}" />
      </figure>
    </div>
  </section>`,
).join("\n");

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>FieldProof Hybrid — GATE 4.9 Before / After</title>
  <style>
    body {
      margin: 0;
      font-family: "Segoe UI", sans-serif;
      background: #eef1f5;
      color: #152033;
    }
    header {
      padding: 28px 36px 12px;
      background: linear-gradient(145deg, #0f1c2e, #0f766e);
      color: #f5f7fb;
    }
    h1 { margin: 0 0 6px; font-size: 28px; }
    .sub { margin: 0; opacity: 0.85; font-size: 14px; }
    main { padding: 18px 28px 36px; }
    .row { margin-bottom: 28px; }
    h2 { margin: 0 0 10px; font-size: 18px; }
    .pair {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
    }
    figure {
      margin: 0;
      background: #fff;
      border: 1px solid #d8dee8;
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 8px 24px rgba(21,32,51,0.07);
    }
    figcaption {
      padding: 8px 12px;
      font-weight: 700;
      font-size: 12px;
      letter-spacing: 0.06em;
      background: #f6f7f9;
      border-bottom: 1px solid #d8dee8;
    }
    img {
      display: block;
      width: 100%;
      height: auto;
    }
  </style>
</head>
<body>
  <header>
    <h1>FieldProof Hybrid — GATE 4.9 Visual Comparison</h1>
    <p class="sub">BEFORE (HEAD UI) versus AFTER (product polish). Matching viewports and product states.</p>
  </header>
  <main id="sheet">${rows}</main>
</body>
</html>`;

const htmlPath = resolve(GATE49, "final-comparison.html");
writeFileSync(htmlPath, html, "utf8");
mkdirSync(PROFILE, { recursive: true });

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
    "--window-size=1600,1200",
    pathToFileURL(htmlPath).href,
  ],
  { shell: false, stdio: "ignore", windowsHide: true, detached: true },
);

try {
  await waitChrome();
  await sleep(1500);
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
      const entry = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) entry.reject(new Error(JSON.stringify(data.error)));
      else entry.resolveP(data.result);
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
  await send("Page.navigate", { url: pathToFileURL(htmlPath).href });
  await sleep(2500);

  const metrics = await send("Runtime.evaluate", {
    expression: `(() => {
      const sheet = document.getElementById('sheet');
      const height = Math.max(
        document.documentElement.scrollHeight,
        document.body.scrollHeight,
        sheet ? sheet.getBoundingClientRect().bottom + 40 : 2000,
      );
      return { width: 1600, height: Math.ceil(height) };
    })()`,
    returnByValue: true,
  });
  const size = metrics.result.value;
  await send("Emulation.setDeviceMetricsOverride", {
    width: size.width,
    height: Math.min(size.height, 12000),
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(800);
  const png = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    fromSurface: true,
  });
  writeFileSync(OUT, Buffer.from(png.data, "base64"));
  console.log(`[gate49-compare] wrote ${OUT}`);
  ws.close();
} finally {
  if (chrome.pid) {
    spawn("taskkill", ["/pid", String(chrome.pid), "/T", "/F"], {
      shell: true,
      stdio: "ignore",
    });
  }
}
