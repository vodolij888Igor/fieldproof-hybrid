/**
 * GATE 5.1 / 6.2 — production build safety checks.
 * Does not deploy. Does not contact production Auth/Firestore/AI.
 * Does not print secret values (scans for forbidden patterns only).
 *
 * When FIELDPROOF_RELEASE_BUILD=1 (set by build:release), the build is a
 * functional judge release: incorrect inlined release env values, missing
 * public Firebase config, deny-all rules, unsafe rules, and rules that have no
 * passing isolated rules-test attestation are hard failures.
 */
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  evaluateBundlePublicConfig,
  evaluateDeployableRules,
  evaluateRulesAttestation,
  findAppCheckDebugBypass,
  readRulesAttestation,
} from "./release-policy.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const DIST = resolve(ROOT, "dist");
const releaseBuild = process.env.FIELDPROOF_RELEASE_BUILD === "1";
const errors = [];
const warnings = [];

function fail(message) {
  errors.push(message);
}

function warn(message) {
  warnings.push(message);
}

function walkFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

function isEmulatorExplicitlyEnabled(flag) {
  const value = typeof flag === "string" ? flag.trim() : "";
  if (value === "") return true;
  return value === "true" || value === "1";
}

function evaluateReleaseBundleSignals(bundleText) {
  const localErrors = [];
  const localWarnings = [];

  if (!/fieldproof-hybrid/.test(bundleText)) {
    localErrors.push(
      "Release bundle missing production project identity (fieldproof-hybrid).",
    );
  }
  if (
    /VITE_USE_FIRESTORE_EMULATOR["']?\s*:\s*["']true["']/.test(bundleText) ||
    /VITE_USE_FIRESTORE_EMULATOR["']\s*,\s*["']true["']/.test(bundleText)
  ) {
    localErrors.push(
      "Release bundle inlines VITE_USE_FIRESTORE_EMULATOR=true (emulator must be disabled).",
    );
  }
  if (
    /VITE_PERSISTENCE_MODE["']?\s*:\s*["']legacy["']/.test(bundleText) ||
    /VITE_PERSISTENCE_MODE["']\s*,\s*["']legacy["']/.test(bundleText)
  ) {
    localErrors.push(
      "Release bundle inlines VITE_PERSISTENCE_MODE=legacy (production requires visitor).",
    );
  }
  if (
    /VITE_E2E_TEST_PROPOSAL["']?\s*:\s*["']true["']/.test(bundleText) ||
    /VITE_E2E_TEST_PROPOSAL["']\s*,\s*["']true["']/.test(bundleText)
  ) {
    localErrors.push(
      "Release bundle inlines VITE_E2E_TEST_PROPOSAL=true (forbidden in production).",
    );
  }
  for (const e of findAppCheckDebugBypass(bundleText)) {
    localErrors.push(e);
  }
  if (
    /VITE_JUDGE_PROJECT_ID["']?\s*:\s*["']demo-[^"']+["']/.test(bundleText) ||
    /VITE_JUDGE_PROJECT_ID["']\s*,\s*["']demo-[^"']+["']/.test(bundleText)
  ) {
    localErrors.push(
      "Release bundle inlines a demo- VITE_JUDGE_PROJECT_ID (not a production backend).",
    );
  }
  if (
    /VITE_FIRESTORE_EMULATOR_HOST["']?\s*:\s*["'](?!["'])[^"']+["']/.test(
      bundleText,
    ) ||
    /VITE_AUTH_EMULATOR_HOST["']?\s*:\s*["'](?!["'])[^"']+["']/.test(bundleText)
  ) {
    localErrors.push(
      "Release bundle inlines non-empty Auth/Firestore emulator host values.",
    );
  }
  if (
    /VITE_STORAGE_EMULATOR_HOST["']?\s*:\s*["'](?!["'])[^"']+["']/.test(bundleText) ||
    /VITE_STORAGE_EMULATOR_PORT["']?\s*:\s*["'](?!["'])[^"']+["']/.test(bundleText)
  ) {
    localErrors.push(
      "Release bundle inlines non-empty Storage emulator host/port values.",
    );
  }
  if (
    /connectFirestoreEmulator/.test(bundleText) ||
    /connectAuthEmulator/.test(bundleText)
  ) {
    localWarnings.push(
      "Bundle still contains DEV emulator connector references; PROD runtime must keep them disabled.",
    );
  }
  if (!/GATE 5\.5E refused production persistence/.test(bundleText)) {
    localWarnings.push(
      "Could not find production visitor access-guard string in bundle (may be minified differently).",
    );
  }
  return { errors: localErrors, warnings: localWarnings };
}

// Regression: "false" must never be treated as truthy emulator enablement.
if (isEmulatorExplicitlyEnabled("false")) {
  fail('VITE_USE_FIRESTORE_EMULATOR="false" was incorrectly treated as enabled.');
}
if (!isEmulatorExplicitlyEnabled("true")) {
  fail('VITE_USE_FIRESTORE_EMULATOR="true" was incorrectly treated as disabled.');
}

const firebaseJson = JSON.parse(
  readFileSync(resolve(ROOT, "firebase.json"), "utf8"),
);
if (firebaseJson?.firestore?.rules !== "firestore.rules") {
  fail('firebase.json must deploy firestore.rules (the verified visitor-scoped rules).');
}
if (firebaseJson?.storage?.rules !== "storage.rules") {
  fail('firebase.json must deploy storage.rules (the verified visitor-scoped rules).');
}
if (/judge|emulator/.test(String(firebaseJson?.firestore?.rules || ""))) {
  fail("firebase.json must not deploy judge/emulator Firestore rules files.");
}
if (/judge|emulator/.test(String(firebaseJson?.storage?.rules || ""))) {
  fail("firebase.json must not deploy judge/emulator Storage rules files.");
}
if (firebaseJson?.emulators) {
  fail("firebase.json (deploy config) must not define emulators; use firebase.emulator.*.json.");
}
if (firebaseJson?.hosting?.public !== "dist") {
  fail('firebase.json hosting.public must be "dist".');
}
const rewrites = firebaseJson?.hosting?.rewrites || [];
const spa = rewrites.some(
  (r) => r && r.source === "**" && r.destination === "/index.html",
);
if (!spa) {
  fail("firebase.json hosting must include SPA rewrite to /index.html.");
}
if (rewrites.some((r) => r && (r.function || r.run))) {
  fail("firebase.json hosting must not rewrite to Functions/Cloud Run in this release.");
}

const firebaserc = JSON.parse(
  readFileSync(resolve(ROOT, ".firebaserc"), "utf8"),
);
if (firebaserc?.projects?.default !== "fieldproof-hybrid") {
  fail('.firebaserc default project must be "fieldproof-hybrid".');
}

// GATE 6.2 — deployable rules: structural safety + isolated-test attestation.
function readOptional(name) {
  const path = resolve(ROOT, name);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}
const firestoreRulesText = readFileSync(resolve(ROOT, "firestore.rules"), "utf8");
const storageRulesText = readFileSync(resolve(ROOT, "storage.rules"), "utf8");
const rulesEval = evaluateDeployableRules({
  firestoreRules: firestoreRulesText,
  storageRules: storageRulesText,
  firestoreMirror: readOptional("firestore.judge.rules"),
  storageMirror: readOptional("storage.judge.rules"),
  functionalRelease: releaseBuild,
});
for (const e of rulesEval.errors) fail(e);
for (const w of rulesEval.warnings) warn(w);

for (const [file, text, command] of [
  ["firestore.rules", firestoreRulesText, "npm run test:rules"],
  ["storage.rules", storageRulesText, "npm run test:storage-rules"],
]) {
  const att = evaluateRulesAttestation(readRulesAttestation(ROOT, file), file, text);
  if (!att.ok) {
    const message = `${att.error} (${command})`;
    if (releaseBuild) fail(message);
    else warn(message);
  }
}

if (!existsSync(DIST) || !existsSync(join(DIST, "index.html"))) {
  fail("dist/ missing. Run npm run build:release (or npm run build) before verify.");
} else {
  const indexHtml = readFileSync(join(DIST, "index.html"), "utf8");
  if (
    !/assets\/index-.*\.js/.test(indexHtml) ||
    !/assets\/index-.*\.css/.test(indexHtml)
  ) {
    fail("dist/index.html does not reference expected Vite JS/CSS assets.");
  }

  const files = walkFiles(DIST);
  const textFiles = files.filter((f) =>
    /\.(js|css|html|map|json|txt)$/i.test(f),
  );
  const blob = textFiles.map((f) => readFileSync(f, "utf8")).join("\n");

  if (/BEGIN (RSA )?PRIVATE KEY|-----BEGIN/.test(blob)) {
    fail("Distributable appears to contain PEM private key material.");
  }
  if (/\\"private_key\\"\s*:\s*\\"-----/.test(blob)) {
    fail("Distributable appears to contain a private_key field.");
  }

  const signals = evaluateReleaseBundleSignals(blob);
  for (const e of signals.errors) fail(e);
  for (const w of signals.warnings) warn(w);

  if (releaseBuild) {
    for (const e of evaluateBundlePublicConfig(blob).errors) fail(e);
    if (/VITE_USE_FIRESTORE_EMULATOR["']?\s*:\s*["']true["']/.test(blob)) {
      fail("Release build still inlines emulator enabled=true.");
    }
    if (/VITE_E2E_TEST_PROPOSAL["']?\s*:\s*["']true["']/.test(blob)) {
      fail("Release build inlines E2E test proposal enabled.");
    }
    if (/VITE_PERSISTENCE_MODE["']?\s*:\s*["']legacy["']/.test(blob)) {
      fail("Release build inlines legacy persistence mode.");
    }
    if (
      /VITE_PERSISTENCE_MODE["']?\s*:\s*["']/.test(blob) &&
      !/VITE_PERSISTENCE_MODE["']?\s*:\s*["']visitor["']/.test(blob)
    ) {
      fail("Release build persistence mode inline is not visitor.");
    }
    if (
      /VITE_FIRESTORE_EMULATOR_HOST["']?\s*:\s*["']127\.0\.0\.1["']/.test(blob) ||
      /VITE_AUTH_EMULATOR_HOST["']?\s*:\s*["']127\.0\.0\.1["']/.test(blob) ||
      /VITE_STORAGE_EMULATOR_HOST["']?\s*:\s*["']127\.0\.0\.1["']/.test(blob)
    ) {
      fail("Release build inlines localhost emulator hosts.");
    }
  }
}

console.log(
  releaseBuild
    ? "GATE 6.2 production build verification (functional release mode)"
    : "GATE 6.2 production build verification",
);
for (const w of warnings) console.log(`WARN  ${w}`);
for (const e of errors) console.log(`FAIL  ${e}`);
if (errors.length === 0) {
  console.log("PASS  Hosting/rules targeting + distributable safety checks");
  process.exit(0);
}
console.log(`FAIL  ${errors.length} blocking issue(s)`);
process.exit(1);
