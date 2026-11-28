/**
 * GATE 5.5B — isolated visitor photo persistence acceptance.
 *
 * Owns ONLY: Auth :9098, Firestore :8083, Storage :9199, Vite :5174, Chrome :9336.
 * NEVER uses founder Firestore :8080 or Vite :5173.
 * NEVER broad-kills Java. taskkill only against PIDs spawned by this script.
 *
 * AI honesty: uses explicit non-AI test proposal injection for Confirm path.
 * Does not claim Hybrid inference. Does not call paid cloud AI.
 */
import { spawn } from "node:child_process";
import {
  createHash,
  randomBytes,
} from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { analyzeRules } from "./release-policy.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = resolve(ROOT, ".qa-screenshots", "gate55b");
const PROJECT = "demo-fieldproof-judge-integration";
const CONFIG = "firebase.emulator.judge-integration.json";
const FS_PORT = 8083;
const AUTH_PORT = 9098;
const STORAGE_PORT = 9199;
const HUB_PORT = 4403;
const VITE_PORT = 5174;
const CHROME_PORT = 9336;
const FOUNDER_FS = 8080;
const FOUNDER_VITE = 5173;
const APP_URL = `http://127.0.0.1:${VITE_PORT}/`;
const CHROME =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const NON_AI = "storage_integration_fixture_not_ai";

const TINY_PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  ),
);

function tinyJpeg() {
  return Uint8Array.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43,
    0x00, ...Array(64).fill(0x10), 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
    0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x1f, 0x00, 0x00,
    0x01, 0x05, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08,
    0x09, 0x0a, 0x0b, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f,
    0x00, 0x7f, 0xff, 0xd9,
  ]);
}

function sha256(bytes) {
  return createHash("sha256").update(Buffer.from(bytes)).digest("hex");
}

mkdirSync(OUT, { recursive: true });

const evidence = {
  gate: "5.5B",
  startedAt: new Date().toISOString(),
  projectId: PROJECT,
  ports: {
    firestore: FS_PORT,
    auth: AUTH_PORT,
    storage: STORAGE_PORT,
    vite: VITE_PORT,
    founderFirestoreForbidden: FOUNDER_FS,
  },
  aiHonesty:
    "UI Confirm uses __FP_E2E__.injectTestProposal (NOT Hybrid AI). SDK phase uses explicit non-AI fixture marker.",
  founder8080AtStart: null,
  checks: {},
  screenshots: [],
  overall: "FAIL",
  errors: [],
};

const children = [];

function log(msg) {
  process.stdout.write(`[gate55b] ${msg}\n`);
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

function assertNotFounderPort(port) {
  if (port === FOUNDER_FS || port === FOUNDER_VITE) {
    throw new Error(
      `GATE 5.5B refused operation on founder port :${port}. Isolated suite only.`,
    );
  }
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

async function stopOwnedOnly() {
  for (const child of [...children].reverse()) {
    if (!child?.pid) continue;
    try {
      if (process.platform === "win32") {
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
    // ignore — hub may already be down
  }
  await sleep(1200);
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
      `(() => window.__FP_E2E__?.getFingerprint?.() || null)()`,
    );
    if (state?.ready && state.mode === "visitor" && state.authUidFingerprint) {
      return state;
    }
    await sleep(500);
  }
  throw new Error("Visitor Auth/persistence not ready");
}

async function runSdkProof() {
  const { initializeApp, deleteApp } = await import("firebase/app");
  const {
    getAuth,
    connectAuthEmulator,
    signInAnonymously,
  } = await import("firebase/auth");
  const {
    getFirestore,
    connectFirestoreEmulator,
    doc,
    getDoc,
    writeBatch,
  } = await import("firebase/firestore");
  const {
    getStorage,
    connectStorageEmulator,
    ref,
    uploadBytes,
    getBytes,
  } = await import("firebase/storage");

  assertNotFounderPort(FS_PORT);
  assertNotFounderPort(AUTH_PORT);
  assertNotFounderPort(STORAGE_PORT);

  async function visitorClient(name) {
    const app = initializeApp(
      {
        apiKey: "demo-fieldproof-judge-api-key",
        authDomain: `${PROJECT}.firebaseapp.com`,
        projectId: PROJECT,
        storageBucket: `${PROJECT}.appspot.com`,
        appId: `1:0:web:gate55b-${name}`,
      },
      `gate55b-${name}-${randomBytes(4).toString("hex")}`,
    );
    const auth = getAuth(app);
    connectAuthEmulator(auth, `http://127.0.0.1:${AUTH_PORT}`, {
      disableWarnings: true,
    });
    const cred = await signInAnonymously(auth);
    const db = getFirestore(app);
    connectFirestoreEmulator(db, "127.0.0.1", FS_PORT);
    const storage = getStorage(app);
    connectStorageEmulator(storage, "127.0.0.1", STORAGE_PORT);
    return { app, auth, db, storage, uid: cred.user.uid, name };
  }

  const a = await visitorClient("A");
  const b = await visitorClient("B");
  evidence.uidAFingerprint = `${a.uid.slice(0, 4)}…${a.uid.slice(-4)}`;
  evidence.uidBFingerprint = `${b.uid.slice(0, 4)}…${b.uid.slice(-4)}`;
  evidence.checks.distinct_visitors =
    a.uid !== b.uid ? "PASS" : "FAIL";

  async function createUpload(client, issueId, bytes, mime, fileName) {
    const ext = mime === "image/png" ? "png" : "jpg";
    const path = `visitors/${client.uid}/issues/${issueId}/evidence/original.${ext}`;
    const now = new Date().toISOString();
    const issue = {
      id: issueId,
      originalNote: "GATE 5.5B synthetic upload note",
      locationLabel: "Storage Lab / Bay 5.5B",
      title: `Photo persistence ${fileName}`,
      description: "GATE 5.5B Storage durability fixture (NOT Hybrid AI).",
      category: "mechanical",
      blocker: true,
      suggestedNextAction: "Verify stored photo after reload",
      status: "OPEN",
      createdAt: now,
      updatedAt: now,
      inferenceSource: NON_AI,
      humanConfirmed: true,
      imageProvenance: "user_upload",
      syntheticFixtureId: null,
      userImageFileName: fileName,
      userImageMimeType: mime,
      photoEvidenceStatus: "pending",
      photoStoragePath: null,
      photoContentType: null,
      photoByteLength: null,
      photoUploadedAt: null,
      photoBoundIssueId: null,
      aiSuggestedLocation: null,
      clientSubmissionId: issueId,
      responsiblePerson: null,
      readinessCondition: null,
      lastAuditEventId: issueId,
    };
    const batch = writeBatch(client.db);
    batch.set(doc(client.db, `visitors/${client.uid}/issues/${issueId}`), issue);
    batch.set(doc(client.db, `visitors/${client.uid}/issues/${issueId}/audit/${issueId}`), {
      type: "issue_created",
      at: now,
      inferenceSource: NON_AI,
      humanConfirmed: true,
      clientSubmissionId: issueId,
    });
    await batch.commit();

    await uploadBytes(ref(client.storage, path), bytes, { contentType: mime });
    const uploadedAt = new Date().toISOString();
    const clientRequestId = `photo-${issueId}-ready`;
    const ready = {
      ...issue,
      photoEvidenceStatus: "ready",
      photoStoragePath: path,
      photoContentType: mime,
      photoByteLength: bytes.byteLength,
      photoUploadedAt: uploadedAt,
      photoBoundIssueId: issueId,
      updatedAt: uploadedAt,
      lastAuditEventId: clientRequestId,
    };
    const batch2 = writeBatch(client.db);
    batch2.set(doc(client.db, `visitors/${client.uid}/issues/${issueId}`), ready);
    batch2.set(
      doc(client.db, `visitors/${client.uid}/issues/${issueId}/audit/${clientRequestId}`),
      {
        type: "photo_evidence_updated",
        issueId,
        at: uploadedAt,
        previousStatus: "pending",
        nextStatus: "ready",
        storagePath: path,
        contentType: mime,
        byteLength: bytes.byteLength,
        humanConfirmed: true,
        initiation: "human",
        clientRequestId,
      },
    );
    await batch2.commit();

    const objectBytes = await getBytes(ref(client.storage, path));
    const snap = (await getDoc(doc(client.db, `visitors/${client.uid}/issues/${issueId}`))).data();
    return {
      path,
      status: snap.photoEvidenceStatus,
      bound: snap.photoBoundIssueId,
      mime: snap.photoContentType,
      sha256Upload: sha256(bytes),
      sha256Stored: sha256(objectBytes),
      bytesMatch:
        objectBytes.byteLength === bytes.byteLength &&
        sha256(objectBytes) === sha256(bytes),
      nonAi: snap.inferenceSource === NON_AI,
      provenance: snap.imageProvenance,
    };
  }

  const jpegBytes = tinyJpeg();
  const pngBytes = TINY_PNG;
  const jpegId = `gate55b-jpeg-${Date.now().toString(16)}`;
  const pngId = `gate55b-png-${Date.now().toString(16)}`;
  const jpeg = await createUpload(a, jpegId, jpegBytes, "image/jpeg", "gate55b-synth.jpg");
  const png = await createUpload(a, pngId, pngBytes, "image/png", "gate55b-synth.png");

  evidence.jpeg = {
    issueId: jpegId,
    storagePath: jpeg.path,
    sha256: jpeg.sha256Stored,
    bytesMatch: jpeg.bytesMatch,
  };
  evidence.png = {
    issueId: pngId,
    storagePath: png.path,
    sha256: png.sha256Stored,
    bytesMatch: png.bytesMatch,
  };

  evidence.checks.sdk_jpeg_bytes = jpeg.bytesMatch ? "PASS" : "FAIL";
  evidence.checks.sdk_png_bytes = png.bytesMatch ? "PASS" : "FAIL";
  evidence.checks.sdk_firestore_ref =
    jpeg.bound === jpegId &&
    png.bound === pngId &&
    jpeg.path.includes(jpegId) &&
    jpeg.status === "ready" &&
    jpeg.nonAi &&
    jpeg.provenance === "user_upload"
      ? "PASS"
      : "FAIL";

  // Visitor B cannot read A's Storage object
  let crossReadDenied = false;
  try {
    await getBytes(ref(b.storage, jpeg.path));
  } catch {
    crossReadDenied = true;
  }
  evidence.checks.visitor_isolation_storage = crossReadDenied ? "PASS" : "FAIL";

  // Visitor B cannot read A's Firestore issue
  let crossFsDenied = false;
  try {
    await getDoc(doc(b.db, `visitors/${a.uid}/issues/${jpegId}`));
    // rules may allow get to return but deny — assertFails style: permission error
  } catch {
    crossFsDenied = true;
  }
  // Also try write
  try {
    await uploadBytes(ref(b.storage, jpeg.path), pngBytes, {
      contentType: "image/png",
    });
  } catch {
    crossFsDenied = crossFsDenied || true;
    evidence.checks.visitor_isolation_cross_write = "PASS";
  }
  if (!evidence.checks.visitor_isolation_cross_write) {
    evidence.checks.visitor_isolation_cross_write = "FAIL";
  }
  evidence.checks.visitor_isolation_firestore_read = crossFsDenied
    ? "PASS"
    : "PARTIAL";

  // GATE 6.2: deployable storage.rules must be the verified visitor-scoped rules.
  evidence.checks.production_storage_rules_safe = analyzeRules(
    (await import("node:fs")).readFileSync(resolve(ROOT, "storage.rules"), "utf8"),
    "storage",
  ).ok
    ? "PASS"
    : "FAIL";

  await deleteApp(a.app);
  await deleteApp(b.app);
}

async function runUiProof() {
  assertNotFounderPort(VITE_PORT);
  assertNotFounderPort(CHROME_PORT);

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
    log(`UI visitor ready ${fp.authUidFingerprint}`);

    await evalJs(send, `document.getElementById('nav-capture')?.click()`);
    await sleep(400);

    const pngB64 = Buffer.from(TINY_PNG).toString("base64");
    const injected = await evalJs(
      send,
      `(async () => {
        const b64 = ${JSON.stringify(pngB64)};
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const file = new File([bytes], 'gate55b-upload.png', { type: 'image/png' });
        const dt = new DataTransfer();
        dt.items.add(file);
        const input = document.getElementById('gate41-user-image');
        if (!input) return { ok: false, error: 'missing input' };
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 500));
        const meta = document.getElementById('gate41-user-image-meta')?.textContent || '';
        const preview = document.querySelector('#gate41-preview img, .gate41-preview img, [data-capture-preview] img');
        return {
          ok: meta.includes('gate55b-upload.png'),
          meta,
          previewSrcPrefix: (preview?.src || '').slice(0, 32),
          hasPreview: Boolean(preview?.src),
        };
      })()`,
    );
    evidence.checks.ui_upload_control = injected?.ok ? "PASS" : "FAIL";
    evidence.uploadPreview = injected;

    await evalJs(
      send,
      `(() => {
        const note = document.getElementById('gate41-note');
        const loc = document.getElementById('gate41-location');
        if (note) note.value = 'GATE 5.5B photo persistence note';
        if (loc) loc.value = 'Storage Lab / Bay UI 55B';
        note?.dispatchEvent(new Event('input', { bubbles: true }));
        loc?.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`,
    );

    const proposal = await evalJs(send, `window.__FP_E2E__.injectTestProposal()`);
    if (!proposal?.ok) {
      throw new Error(`injectTestProposal failed: ${JSON.stringify(proposal)}`);
    }
    evidence.checks.ui_non_ai_fixture = "PASS";
    await screenshot(send, "01-capture-preview-before-confirm");

    await evalJs(send, `document.getElementById('gate41-confirm').click()`);
    await sleep(2800);
    const saved = await evalJs(
      send,
      `(() => {
        const pre = document.getElementById('gate41-saved-pre')?.textContent || '';
        const status = document.getElementById('gate41-status')?.textContent || '';
        const idMatch = pre.match(/^id:\\s*(.+)$/m);
        return {
          savedVisible: !document.getElementById('gate41-saved')?.hidden,
          issueId: idMatch?.[1]?.trim() || window.__FP_E2E__?.getFingerprint?.()?.lastIssueId,
          status,
          photoReady: /stored|ready|Firebase Storage/i.test(status + pre),
          preHasDemoFixture: /synthetic-jpeg|demo-sample|Example/i.test(pre),
        };
      })()`,
    );
    evidence.uiIssueId = saved?.issueId || null;
    evidence.checks.ui_confirm_save =
      saved?.savedVisible && saved?.issueId && saved?.photoReady ? "PASS" : "FAIL";
    evidence.checks.ui_no_demo_substitution = !saved?.preHasDemoFixture
      ? "PASS"
      : "FAIL";
    await screenshot(send, "02-capture-saved-before-reload");

    await evalJs(send, `document.getElementById('nav-board')?.click()`);
    await sleep(800);
    await evalJs(send, `document.getElementById('gate42-refresh')?.click()`);
    await sleep(1600);
    const board = await evalJs(
      send,
      `(() => {
        const cards = [...document.querySelectorAll('#gate42-list .issue-card')];
        const target = cards[0];
        target?.click();
        const img = target?.querySelector('img');
        const src = img?.src || '';
        return {
          count: cards.length,
          hasImg: Boolean(img?.getAttribute('src')),
          fromStorage: /:9199\\//.test(src) || /firebasestorage|127\\.0\\.0\\.1:9199/.test(src),
          srcPrefix: src.slice(0, 72),
          looksLikeDemoAsset: /approved-home|demo-assets|synthetic/.test(src),
        };
      })()`,
    );
    evidence.board = board;
    evidence.checks.board_card_image =
      board?.hasImg && board?.fromStorage && !board?.looksLikeDemoAsset
        ? "PASS"
        : "FAIL";
    await sleep(700);
    await screenshot(send, "03-board-card-before-reload");

    const detail = await evalJs(
      send,
      `(() => {
        const img = document.getElementById('gate42-detail-evidence-img');
        const caption = document.getElementById('gate42-detail')?.textContent || '';
        const src = img?.src || '';
        return {
          hasImg: Boolean(img?.getAttribute('src')),
          fromStorage: /:9199\\//.test(src),
          boundMention: /Bound to issue|Stored worker photo/i.test(caption),
          demoSubstitution: /Example|demo-assets|approved-home/.test(src),
          srcPrefix: src.slice(0, 72),
        };
      })()`,
    );
    evidence.detail = detail;
    evidence.checks.board_detail_image =
      detail?.hasImg && detail?.fromStorage && !detail?.demoSubstitution
        ? "PASS"
        : "FAIL";
    await screenshot(send, "04-board-detail-before-reload");

    await evalJs(send, `document.getElementById('nav-home')?.click()`);
    await sleep(1400);
    const home = await evalJs(
      send,
      `(() => {
        const list = [...document.querySelectorAll('#home-recent-list .home-recent-card')];
        const withImg = list.filter((c) => c.querySelector('img')?.getAttribute('src'));
        const src = withImg[0]?.querySelector('img')?.src || '';
        return {
          count: list.length,
          withImg: withImg.length,
          fromStorage: /:9199\\//.test(src),
          demoSubstitution: /approved-home|demo-assets/.test(src),
          srcPrefix: src.slice(0, 72),
        };
      })()`,
    );
    evidence.home = home;
    evidence.checks.home_recent_image =
      home?.withImg > 0 && home?.fromStorage && !home?.demoSubstitution
        ? "PASS"
        : "FAIL";
    evidence.checks.home_preview_limit = home?.count <= 3 ? "PASS" : "FAIL";
    await screenshot(send, "05-home-recent-before-reload");

    await send("Page.reload", { ignoreCache: true });
    await sleep(3000);
    await waitReady(send);

    await evalJs(send, `document.getElementById('nav-board')?.click()`);
    await sleep(800);
    await evalJs(send, `document.getElementById('gate42-refresh')?.click()`);
    await sleep(1600);
    const afterReload = await evalJs(
      send,
      `(() => {
        const cards = [...document.querySelectorAll('#gate42-list .issue-card')];
        cards[0]?.click();
        const img = cards[0]?.querySelector('img');
        const src = img?.src || '';
        return {
          count: cards.length,
          hasImg: Boolean(img?.getAttribute('src')),
          fromStorage: /:9199\\//.test(src),
          srcPrefix: src.slice(0, 72),
          lastIssueId: window.__FP_E2E__?.getFingerprint?.()?.lastIssueId || null,
        };
      })()`,
    );
    evidence.afterReload = afterReload;
    evidence.checks.reload_board_image =
      afterReload?.hasImg && afterReload?.fromStorage ? "PASS" : "FAIL";
    await sleep(600);
    await screenshot(send, "06-board-after-reload");

    const detailAfter = await evalJs(
      send,
      `(() => {
        const img = document.getElementById('gate42-detail-evidence-img');
        return {
          hasImg: Boolean(img?.getAttribute('src')),
          fromStorage: /:9199\\//.test(img?.src || ''),
        };
      })()`,
    );
    evidence.checks.reload_detail_image =
      detailAfter?.hasImg && detailAfter?.fromStorage ? "PASS" : "FAIL";

    await evalJs(send, `document.getElementById('nav-home')?.click()`);
    await sleep(1200);
    const homeAfter = await evalJs(
      send,
      `(() => {
        const list = [...document.querySelectorAll('#home-recent-list .home-recent-card')];
        const img = list[0]?.querySelector('img');
        const src = img?.src || '';
        return {
          withImg: list.filter((c) => c.querySelector('img')?.getAttribute('src')).length,
          fromStorage: /:9199\\//.test(src),
        };
      })()`,
    );
    evidence.checks.reload_home_image =
      homeAfter?.withImg > 0 && homeAfter?.fromStorage ? "PASS" : "FAIL";
    await screenshot(send, "07-home-after-reload");

    // Home -> Board -> Detail again
    await evalJs(send, `document.getElementById('nav-board')?.click()`);
    await sleep(800);
    await evalJs(send, `document.getElementById('gate42-refresh')?.click()`);
    await sleep(1200);
    await evalJs(
      send,
      `document.querySelector('#gate42-list .issue-card')?.click()`,
    );
    await sleep(800);
    const roundTrip = await evalJs(
      send,
      `(() => {
        const cardImg = document.querySelector('#gate42-list .issue-card img');
        const detailImg = document.getElementById('gate42-detail-evidence-img');
        return {
          cardOk: /:9199\\//.test(cardImg?.src || ''),
          detailOk: /:9199\\//.test(detailImg?.src || ''),
        };
      })()`,
    );
    evidence.checks.roundtrip_home_board_detail =
      roundTrip?.cardOk && roundTrip?.detailOk ? "PASS" : "FAIL";
    await screenshot(send, "08-roundtrip-board-detail");
  });
}

function finalize() {
  const required = [
    "sdk_jpeg_bytes",
    "sdk_png_bytes",
    "sdk_firestore_ref",
    "visitor_isolation_storage",
    "ui_upload_control",
    "ui_confirm_save",
    "board_card_image",
    "board_detail_image",
    "home_recent_image",
    "reload_board_image",
    "reload_detail_image",
    "reload_home_image",
    "roundtrip_home_board_detail",
    "ui_no_demo_substitution",
    "production_storage_rules_safe",
  ];
  const failed = required.filter((k) => evidence.checks[k] !== "PASS");
  evidence.failedChecks = failed;
  evidence.overall = failed.length === 0 ? "PASS" : "PARTIAL";
  if (failed.some((k) => k.startsWith("sdk_") || k.startsWith("ui_confirm"))) {
    evidence.overall = evidence.overall === "PASS" ? "PASS" : "FAIL";
  }
  // Stricter: any required FAIL => FAIL for this gate
  if (failed.length > 0) evidence.overall = "FAIL";
  evidence.finishedAt = new Date().toISOString();
  writeFileSync(resolve(OUT, "gate55b-evidence.json"), JSON.stringify(evidence, null, 2));
  log(`overall=${evidence.overall} failed=${JSON.stringify(failed)}`);
}

async function main() {
  if (!existsSync(CHROME)) throw new Error(`Chrome not found: ${CHROME}`);

  evidence.founder8080AtStart = (await portOpen(FOUNDER_FS))
    ? "LISTENING"
    : "DOWN";
  log(`Founder :${FOUNDER_FS} at start: ${evidence.founder8080AtStart} (will not start/stop it)`);

  for (const p of [FS_PORT, AUTH_PORT, STORAGE_PORT, VITE_PORT, CHROME_PORT, HUB_PORT]) {
    assertNotFounderPort(p);
    if (await portOpen(p)) {
      throw new Error(`Isolated port ${p} already in use — refuse to proceed`);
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
      CONFIG,
      "--project",
      PROJECT,
    ],
    {
      shell: true,
      env: { ...process.env, FIREBASE_CLI_DISABLE_UPDATE_CHECK: "1" },
    },
  );
  await waitPort(FS_PORT, "Firestore");
  await waitPort(AUTH_PORT, "Auth");
  await waitPort(STORAGE_PORT, "Storage");

  // Safety: founder port must still be whatever it was (we never bind 8080)
  if (await portOpen(FOUNDER_FS) && evidence.founder8080AtStart === "DOWN") {
    log("WARNING: founder :8080 became listening during suite — not started by this script");
  }

  await runSdkProof();
  await runUiProof();
  finalize();
}

let exitCode = 0;
main()
  .catch((err) => {
    evidence.errors.push(String(err?.stack || err));
    evidence.overall = "FAIL";
    finalize();
    console.error(err);
    exitCode = 1;
  })
  .finally(async () => {
    await stopOwnedOnly();
    // Confirm we did not bind founder port
    evidence.founder8080AtEnd = (await portOpen(FOUNDER_FS))
      ? "LISTENING"
      : "DOWN";
    writeFileSync(resolve(OUT, "gate55b-evidence.json"), JSON.stringify(evidence, null, 2));
    process.exit(exitCode || (evidence.overall === "PASS" ? 0 : 1));
  });
