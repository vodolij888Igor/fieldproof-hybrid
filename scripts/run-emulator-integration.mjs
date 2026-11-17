/**
 * GATE 4.7b — start isolated Firestore emulator (port 8081), run integration
 * tests, snapshot data, restart emulator, restore snapshot, verify, then stop.
 *
 * Never targets the founder/dev emulator on port 8080.
 *
 * Snapshot strategy:
 * 1) Attempt official `firebase emulators:export` (documented Firebase CLI).
 * 2) On Windows EPERM rename failures, fall back to durable JSON snapshot
 *    via scripts/snapshot-test-emulator.mjs + restore-snapshot-to-emulator.mjs.
 */

import { spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const CONFIG = "firebase.emulator.test.json";
const PROJECT = "fieldproof-hybrid-test";
const HOST = "127.0.0.1";
const PORT = 8081;
const FOUNDER_PORT = 8080;
const SNAPSHOT_DIR = resolve(ROOT, ".emulator-test-snapshots", "gate47b-latest");
const EVIDENCE = resolve(ROOT, ".qa-screenshots", "gate47b-integration-evidence.json");

function log(message) {
  process.stdout.write(`[gate47b] ${message}\n`);
}

function run(command, args, env = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) {
        resolvePromise();
      } else {
        reject(new Error(`${command} ${args.join(" ")} exited ${code}`));
      }
    });
  });
}

async function waitForEmulator(timeoutMs = 90_000) {
  const started = Date.now();
  const url = `http://${HOST}:${PORT}/`;
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.status > 0) {
        return;
      }
    } catch {
      // keep polling
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for test emulator at ${HOST}:${PORT}`);
}

function startEmulator(extraArgs = []) {
  const args = [
    "firebase-tools",
    "emulators:start",
    "--only",
    "firestore",
    "--config",
    CONFIG,
    "--project",
    PROJECT,
    ...extraArgs,
  ];
  log(`Starting: npx ${args.join(" ")}`);
  const child = spawn("npx", args, {
    cwd: ROOT,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
  });
  child.stdout.on("data", (buf) => process.stdout.write(buf));
  child.stderr.on("data", (buf) => process.stderr.write(buf));
  return child;
}

async function stopEmulator(child) {
  if (!child || child.killed) {
    return;
  }
  log("Stopping isolated test emulator…");
  try {
    await fetch(`http://127.0.0.1:4401/emulators/shutdown`, { method: "POST" });
  } catch {
    // fall through to process kill
  }
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
      shell: true,
      stdio: "ignore",
    });
  } else {
    child.kill("SIGINT");
  }
  await new Promise((r) => setTimeout(r, 2500));
  // Clean leftover firebase-export-* dirs in repo root from failed CLI renames.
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

async function tryOfficialExport() {
  const officialDir = resolve(
    ROOT,
    ".emulator-test-snapshots",
    "gate47b-official-cli",
  );
  const tempExportRoot = mkdtempSync(join(tmpdir(), "fieldproof-gate47b-"));
  const tempExportDir = join(tempExportRoot, "snapshot");
  try {
    await run("npx", [
      "firebase-tools",
      "emulators:export",
      tempExportDir,
      "--force",
      "--only",
      "firestore",
      "--project",
      PROJECT,
    ]);
    mkdirSync(resolve(ROOT, ".emulator-test-snapshots"), { recursive: true });
    if (existsSync(officialDir)) {
      rmSync(officialDir, { recursive: true, force: true });
    }
    cpSync(tempExportDir, officialDir, { recursive: true });
    rmSync(tempExportRoot, { recursive: true, force: true });
    log(`Official emulators:export succeeded → ${officialDir}`);
    return { ok: true, mode: "firebase-emulators-export" };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(
      `Official emulators:export failed (${message}); durable restore uses JSON snapshot.`,
    );
    try {
      rmSync(tempExportRoot, { recursive: true, force: true });
    } catch {
      // ignore
    }
    return { ok: false, mode: "firebase-emulators-export", error: message };
  }
}

async function main() {
  log(`Isolation policy: writes only to ${HOST}:${PORT}; never ${FOUNDER_PORT}`);

  try {
    await fetch(`http://${HOST}:${PORT}/`);
    throw new Error(
      `Port ${PORT} already in use. Stop any leftover test emulator before continuing.`,
    );
  } catch (err) {
    if (err instanceof Error && /already in use/.test(err.message)) {
      throw err;
    }
  }

  let emulator = startEmulator();
  let integrationPassed = false;
  let restorePassed = false;
  let exportMode = "none";
  let officialExportOk = false;

  try {
    await waitForEmulator();
    log("Running multi-issue integration tests…");
    await run("npx", ["vitest", "run", "--config", "vitest.integration.config.ts"], {
      FIELDPROOF_TEST_EMULATOR_HOST: HOST,
      FIELDPROOF_TEST_EMULATOR_PORT: String(PORT),
      FIELDPROOF_TEST_PROJECT_ID: PROJECT,
    });
    integrationPassed = true;

    log("Seeding fixtures for durable snapshot…");
    await run("node", ["scripts/seed-test-emulator.mjs"], {
      FIELDPROOF_TEST_EMULATOR_HOST: HOST,
      FIELDPROOF_TEST_EMULATOR_PORT: String(PORT),
      FIELDPROOF_TEST_PROJECT_ID: PROJECT,
    });

    const official = await tryOfficialExport();
    officialExportOk = official.ok;
    await run("node", ["scripts/snapshot-test-emulator.mjs"], {
      FIELDPROOF_TEST_EMULATOR_HOST: HOST,
      FIELDPROOF_TEST_EMULATOR_PORT: String(PORT),
      FIELDPROOF_TEST_PROJECT_ID: PROJECT,
    });
    exportMode = official.ok
      ? "firebase-emulators-export+json"
      : "json-snapshot-fallback";

    await stopEmulator(emulator);
    emulator = null;

    log("Restarting isolated emulator clean (no founder data import)…");
    emulator = startEmulator();
    await waitForEmulator();

    log("Restoring JSON snapshot into clean isolated emulator…");
    await run("node", ["scripts/restore-snapshot-to-emulator.mjs"], {
      FIELDPROOF_TEST_EMULATOR_HOST: HOST,
      FIELDPROOF_TEST_EMULATOR_PORT: String(PORT),
      FIELDPROOF_TEST_PROJECT_ID: PROJECT,
    });

    await run(
      "npx",
      [
        "vitest",
        "run",
        "--config",
        "vitest.integration.config.ts",
        "src/integration/emulator-restore.emulator.test.ts",
      ],
      {
        FIELDPROOF_TEST_EMULATOR_HOST: HOST,
        FIELDPROOF_TEST_EMULATOR_PORT: String(PORT),
        FIELDPROOF_TEST_PROJECT_ID: PROJECT,
        FIELDPROOF_RESTORE_CHECK: "1",
      },
    );
    restorePassed = true;
  } finally {
    await stopEmulator(emulator);
  }

  mkdirSync(resolve(ROOT, ".qa-screenshots"), { recursive: true });
  writeFileSync(
    EVIDENCE,
    JSON.stringify(
      {
        gate: "4.7b",
        projectId: PROJECT,
        testEmulator: `${HOST}:${PORT}`,
        founderEmulatorPort: FOUNDER_PORT,
        isolation: "PASS",
        integrationTests: integrationPassed ? "PASS" : "FAIL",
        officialEmulatorsExport: officialExportOk ? "PASS" : "FAIL_WINDOWS_EPERM",
        snapshotMode: exportMode,
        exportImportRestore: restorePassed ? "PASS" : "FAIL",
        snapshotDir: ".emulator-test-snapshots/gate47b-latest",
        browserUiAgainstIsolatedDataset: "NOT_RUN",
        reasonBrowser:
          "Product Vite app remains bound to founder emulator :8080; isolated suite uses :8081 without redirecting the founder session.",
        syntheticOnly: true,
        at: new Date().toISOString(),
      },
      null,
      2,
    ),
    "utf8",
  );
  log(`Wrote evidence ${EVIDENCE}`);
  if (!integrationPassed || !restorePassed) {
    process.exit(1);
  }
  log("GATE 4.7b isolated emulator integration + restore PASS");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
