/**
 * GATE 4.8b / 6.2 — start isolated rules emulator on :8082, run the Firestore
 * rules tests against the DEPLOYABLE firestore.rules, stop.
 * Never targets founder/dev emulator :8080.
 * On PASS, writes .rules-attestation/firestore.rules.json (SHA-256 of the exact
 * rules text tested) for verify:production-build.
 */

import { spawn } from "node:child_process";
import { readdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { writeRulesAttestation } from "./release-policy.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const CONFIG = "firebase.emulator.rules-test.json";
const PROJECT = "fieldproof-hybrid-rules";
const HOST = "127.0.0.1";
const PORT = 8082;
const FOUNDER_PORT = 8080;

function log(message) {
  process.stdout.write(`[gate48b-rules] ${message}\n`);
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
      if (code === 0) resolvePromise();
      else reject(new Error(`${command} ${args.join(" ")} exited ${code}`));
    });
  });
}

async function waitForEmulator(timeoutMs = 90_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`http://${HOST}:${PORT}/`);
      if (response.status > 0) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for rules emulator at ${HOST}:${PORT}`);
}

function startEmulator() {
  const args = [
    "firebase-tools",
    "emulators:start",
    "--only",
    "firestore",
    "--config",
    CONFIG,
    "--project",
    PROJECT,
  ];
  log(`Starting: npx ${args.join(" ")}`);
  const child = spawn("npx", args, {
    cwd: ROOT,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
    // POSIX: own process group so only THIS emulator tree is stopped later.
    detached: process.platform !== "win32",
  });
  child.stdout.on("data", (buf) => process.stdout.write(buf));
  child.stderr.on("data", (buf) => process.stderr.write(buf));
  return child;
}

async function stopEmulator(child) {
  if (!child || child.killed) return;
  log("Stopping rules test emulator…");
  try {
    await fetch("http://127.0.0.1:4402/emulators/shutdown", { method: "POST" });
  } catch {
    // ignore
  }
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
      shell: true,
      stdio: "ignore",
    });
  } else {
    try {
      // Signal only the process group this script spawned (never other JVMs).
      process.kill(-child.pid, "SIGINT");
    } catch {
      child.kill("SIGINT");
    }
  }
  await new Promise((r) => setTimeout(r, 2000));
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

async function main() {
  log(`Isolation policy: rules tests on ${HOST}:${PORT}; never ${FOUNDER_PORT}`);
  try {
    await fetch(`http://${HOST}:${PORT}/`);
    throw new Error(`Port ${PORT} already in use. Stop leftover rules emulator first.`);
  } catch (err) {
    if (err instanceof Error && /already in use/.test(err.message)) throw err;
  }

  const emulator = startEmulator();
  try {
    await waitForEmulator();
    await run("npx", ["vitest", "run", "--config", "vitest.rules.config.ts"], {
      FIRESTORE_EMULATOR_HOST: `${HOST}:${PORT}`,
    });
  } finally {
    await stopEmulator(emulator);
  }
  const record = writeRulesAttestation(ROOT, "firestore.rules", "src/rules/firestore.judge.rules.test.ts");
  log(`Attested firestore.rules sha256=${record.sha256.slice(0, 16)}…`);
  log("GATE 4.8b / 6.2 deployable Firestore rules tests PASS");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
