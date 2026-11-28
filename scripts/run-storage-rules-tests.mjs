/**
 * GATE 5.4C / 6.2 — start an isolated Storage emulator (demo- project, :9199),
 * run the Storage rules tests against the DEPLOYABLE storage.rules, stop.
 * On PASS, writes .rules-attestation/storage.rules.json for verify:production-build.
 */
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { writeRulesAttestation } from "./release-policy.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const CONFIG = "firebase.emulator.judge-integration.json";
const PROJECT = "demo-fieldproof-judge-integration";
const PORT = 9199;

function log(msg) {
  process.stdout.write(`[gate54c-storage-rules] ${msg}\n`);
}

async function waitPort(port, timeoutMs = 90_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/`);
      if (res.status > 0) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for Storage emulator :${port}`);
}

const child = spawn(
  "npx",
  [
    "firebase-tools",
    "emulators:start",
    "--only",
    "storage",
    "--config",
    CONFIG,
    "--project",
    PROJECT,
  ],
  {
    cwd: ROOT,
    env: { ...process.env, FIREBASE_CLI_DISABLE_UPDATE_CHECK: "1" },
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
    // POSIX: own process group so only THIS emulator tree is stopped later.
    detached: process.platform !== "win32",
  },
);
child.stdout.on("data", (b) => process.stdout.write(b));
child.stderr.on("data", (b) => process.stderr.write(b));

let testCode = 1;
try {
  await waitPort(PORT);
  log("Storage emulator ready — running rules tests");
  testCode = await new Promise((resolvePromise) => {
    const vitest = spawn(
      "npx",
      ["vitest", "run", "--config", "vitest.storage-rules.config.ts"],
      {
        cwd: ROOT,
        env: {
          ...process.env,
          FIREBASE_STORAGE_EMULATOR_PORT: String(PORT),
        },
        stdio: "inherit",
        shell: process.platform === "win32",
      },
    );
    vitest.on("exit", (code) => resolvePromise(code ?? 1));
  });
} finally {
  if (process.platform === "win32" && child.pid) {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
      shell: true,
      stdio: "ignore",
    });
  } else {
    try {
      process.kill(-child.pid, "SIGINT");
    } catch {
      child.kill("SIGINT");
    }
  }
}

if (testCode !== 0) {
  log("FAIL");
  process.exit(testCode);
}
const record = writeRulesAttestation(ROOT, "storage.rules", "src/rules/storage.judge.rules.test.ts");
log(`Attested storage.rules sha256=${record.sha256.slice(0, 16)}…`);
log("PASS");
process.exit(0);
