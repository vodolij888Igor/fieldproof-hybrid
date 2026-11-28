/**
 * GATE 4.8c — start isolated Auth+Firestore judge emulators, run Client SDK
 * integration tests against firestore.judge.rules, then stop owned processes only.
 *
 * Never targets founder/dev Firestore :8080.
 */

import { spawn } from "node:child_process";
import { readdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const CONFIG = "firebase.emulator.judge-integration.json";
const PROJECT = "demo-fieldproof-judge-integration";
const FS_HOST = "127.0.0.1";
const FS_PORT = 8083;
const AUTH_PORT = 9098;
const HUB_PORT = 4403;
const FOUNDER_PORT = 8080;

function log(message) {
  process.stdout.write(`[gate48c-judge] ${message}\n`);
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

async function portSeemsOpen(port) {
  try {
    const response = await fetch(`http://${FS_HOST}:${port}/`);
    return response.status > 0;
  } catch {
    return false;
  }
}

async function waitForPort(port, label, timeoutMs = 90_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await portSeemsOpen(port)) return;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${label} at ${FS_HOST}:${port}`);
}

function startEmulator() {
  const args = [
    "firebase-tools",
    "emulators:start",
    "--only",
    "auth,firestore",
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
  log("Stopping judge integration emulators…");
  try {
    await fetch(`http://127.0.0.1:${HUB_PORT}/emulators/shutdown`, {
      method: "POST",
    });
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
  log(
    `Isolation policy: Auth :${AUTH_PORT} + Firestore :${FS_PORT}; never founder :${FOUNDER_PORT}`,
  );

  if (await portSeemsOpen(FS_PORT)) {
    throw new Error(
      `Port ${FS_PORT} already in use. Stop leftover judge Firestore emulator first.`,
    );
  }
  if (await portSeemsOpen(AUTH_PORT)) {
    throw new Error(
      `Port ${AUTH_PORT} already in use. Stop leftover Auth emulator first.`,
    );
  }

  const emulator = startEmulator();
  try {
    await waitForPort(FS_PORT, "Firestore");
    await waitForPort(AUTH_PORT, "Auth");
    await run("npx", ["vitest", "run", "--config", "vitest.judge-integration.config.ts"], {
      FIRESTORE_EMULATOR_HOST: `${FS_HOST}:${FS_PORT}`,
      FIREBASE_AUTH_EMULATOR_HOST: `${FS_HOST}:${AUTH_PORT}`,
      VITE_PERSISTENCE_MODE: "visitor",
      VITE_FIRESTORE_EMULATOR_HOST: FS_HOST,
      VITE_FIRESTORE_EMULATOR_PORT: String(FS_PORT),
      VITE_AUTH_EMULATOR_HOST: FS_HOST,
      VITE_AUTH_EMULATOR_PORT: String(AUTH_PORT),
      VITE_JUDGE_PROJECT_ID: PROJECT,
    });
  } finally {
    await stopEmulator(emulator);
  }
  log("GATE 4.8c judge Client SDK integration tests PASS");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
