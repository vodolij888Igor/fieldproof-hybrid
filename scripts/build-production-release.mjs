/**
 * GATE 5.1 FINAL — reproducible production release build (Windows-compatible).
 *
 * Does NOT read, print, or modify .env.local.
 * Forces release-critical process.env keys so they beat Vite-loaded .env.local
 * (Vite: existing process.env wins over dotenv files).
 *
 * Public Firebase Web config may still be supplied by the founder environment /
 * Vite env files; this script never logs those values.
 *
 * Does not deploy and does not contact production Firebase services.
 */
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");

/** Release knobs that must not be contaminated by DEV .env.local values. */
const RELEASE_ENV_OVERRIDES = {
  VITE_PERSISTENCE_MODE: "visitor",
  VITE_USE_FIRESTORE_EMULATOR: "false",
  VITE_E2E_TEST_PROPOSAL: "false",
  VITE_FIRESTORE_EMULATOR_HOST: "",
  VITE_FIRESTORE_EMULATOR_PORT: "",
  VITE_AUTH_EMULATOR_HOST: "",
  VITE_AUTH_EMULATOR_PORT: "",
  VITE_STORAGE_EMULATOR_HOST: "",
  VITE_STORAGE_EMULATOR_PORT: "",
  VITE_JUDGE_PROJECT_ID: "",
  FIELDPROOF_RELEASE_BUILD: "1",
};

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    env: { ...process.env, ...RELEASE_ENV_OVERRIDES },
    stdio: "inherit",
    shell: true,
    windowsHide: true,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

console.log(
  "GATE 5.1 release build: forcing visitor + emulator-off + E2E-off (no env dump).",
);
run("npx", ["tsc"]);
run("npx", ["vite", "build"]);
run("node", ["scripts/verify-production-build.mjs"]);
console.log("GATE 5.1 release build: PASS");
