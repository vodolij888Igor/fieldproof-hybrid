/**
 * GATE 6.2 — production release policy helpers (pure, no I/O side effects
 * except the explicit attestation read/write helpers).
 *
 * Shared by scripts/verify-production-build.mjs, the rules-test runners and
 * unit tests (src/release-policy.test.ts).
 *
 * Security model:
 * - The AUTHORITATIVE behavior checks are the isolated emulator rules suites
 *   (npm run test:rules / npm run test:storage-rules) that load the deployable
 *   firestore.rules / storage.rules. On success the runners write an
 *   attestation containing the SHA-256 of the exact rules text tested.
 * - The structural analysis below is a second, independent guard that rejects
 *   obviously unsafe rules (deny-all for a functional release, `if true`,
 *   unconditional allows, recursive-wildcard allows, allows not bound to the
 *   visitor UID, time-bomb "test mode" rules) without relying on one string.
 * - The attestation is a local drift guard, not a cryptographic proof: it
 *   prevents shipping rules that were edited after the tests ran.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export const ATTESTATION_DIR = ".rules-attestation";

/** Remove // and /* *\/ comments while keeping string literals intact. */
export function stripRulesComments(text) {
  let out = "";
  let i = 0;
  let quote = null;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (quote) {
      out += ch;
      if (ch === "\\") {
        out += next ?? "";
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
      out += " ";
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

const MATCH_HEADER = /match\s+((?:\/(?:\{[^}]*\}|[^\s/{]+))+)\s*\{/y;
const ALLOW_STATEMENT = /allow\s+([a-z,\s]+?)\s*(?::\s*if\s+([^;]*))?;/y;

/**
 * Parse allow statements together with their enclosing match paths.
 * @returns {{ allows: Array<{methods: string[], condition: string|null, paths: string[]}>, parseErrors: string[] }}
 */
export function parseRulesAllows(rawText) {
  const text = stripRulesComments(String(rawText ?? ""));
  const stack = [];
  const allows = [];
  const parseErrors = [];
  let i = 0;
  let quote = null;
  while (i < text.length) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      i += 1;
      continue;
    }
    const prev = i === 0 ? " " : text[i - 1];
    const atWord = !/[A-Za-z0-9_.]/.test(prev);
    if (atWord && text.startsWith("match", i)) {
      MATCH_HEADER.lastIndex = i;
      const m = MATCH_HEADER.exec(text);
      if (m) {
        stack.push({ type: "match", path: m[1] });
        i = MATCH_HEADER.lastIndex;
        continue;
      }
    }
    if (atWord && text.startsWith("allow", i) && /\s/.test(text[i + 5] ?? "")) {
      ALLOW_STATEMENT.lastIndex = i;
      const a = ALLOW_STATEMENT.exec(text);
      if (!a) {
        parseErrors.push(`Unparseable allow statement near offset ${i}.`);
        i += 5;
        continue;
      }
      allows.push({
        methods: a[1].split(",").map((s) => s.trim()).filter(Boolean),
        condition: a[2] == null ? null : a[2].replace(/\s+/g, " ").trim(),
        paths: stack.filter((f) => f.type === "match").map((f) => f.path),
      });
      i = ALLOW_STATEMENT.lastIndex;
      continue;
    }
    if (ch === "{") stack.push({ type: "block" });
    else if (ch === "}") {
      if (stack.length === 0) parseErrors.push("Unbalanced closing brace in rules.");
      else stack.pop();
    }
    i += 1;
  }
  if (stack.length !== 0) parseErrors.push("Unbalanced braces in rules (unclosed block).");
  return { allows, parseErrors };
}

function isFalseCondition(condition) {
  return condition != null && condition.trim() === "false";
}

/**
 * Structural safety analysis of one rules file.
 * @param {string} rawText
 * @param {"firestore"|"storage"} service
 */
export function analyzeRules(rawText, service) {
  const errors = [];
  const text = stripRulesComments(String(rawText ?? ""));
  const label = service === "firestore" ? "firestore.rules" : "storage.rules";

  if (!/rules_version\s*=\s*['"]2['"]/.test(text)) {
    errors.push(`${label}: rules_version = '2' is required.`);
  }
  const serviceRe =
    service === "firestore" ? /service\s+cloud\.firestore\s*\{/ : /service\s+firebase\.storage\s*\{/;
  if (!serviceRe.test(text)) {
    errors.push(`${label}: missing the ${service} service block.`);
  }

  const { allows, parseErrors } = parseRulesAllows(rawText);
  errors.push(...parseErrors.map((e) => `${label}: ${e}`));
  if (allows.length === 0) {
    errors.push(`${label}: no allow statements found.`);
  }

  const permissive = allows.filter((a) => !isFalseCondition(a.condition));
  const denyAll = allows.length > 0 && permissive.length === 0;

  if (/request\.time\s*</.test(text)) {
    errors.push(`${label}: time-limited "test mode" rules (request.time < …) are forbidden.`);
  }

  for (const a of permissive) {
    const where = a.paths.join(" ") || "(service root)";
    const verbs = a.methods.join(", ");
    if (a.condition == null) {
      errors.push(`${label}: unconditional "allow ${verbs}" at ${where}.`);
      continue;
    }
    const cond = a.condition;
    if (/(^|\|\|)\s*\(?\s*true\s*\)?\s*($|\|\|)/.test(cond)) {
      errors.push(`${label}: "allow ${verbs}: if ${cond}" at ${where} is effectively public.`);
    }
    if (/request\.auth\s*==\s*null/.test(cond)) {
      errors.push(`${label}: "allow ${verbs}" at ${where} grants unauthenticated access.`);
    }
    if (a.paths.some((p) => /=\*\*\}/.test(p))) {
      errors.push(`${label}: "allow ${verbs}" inside recursive wildcard match ${where}.`);
    }
    const underVisitor = a.paths.some((p) => /^\/visitors\/\{uid\}/.test(p));
    const boundToUid = /\b(isVisitor|isOwner)\(\s*uid\s*\)/.test(cond);
    if (!underVisitor || !boundToUid) {
      errors.push(
        `${label}: "allow ${verbs}" at ${where} is not bound to the visitor UID path (visitors/{uid}) via isVisitor(uid)/isOwner(uid).`,
      );
    }
    if (a.methods.includes("delete") || a.methods.includes("write")) {
      errors.push(
        `${label}: "allow ${verbs}" at ${where} permits delete (grant only read/get/list/create/update).`,
      );
    }
  }

  if (!denyAll) {
    if (!/request\.auth\s*!=\s*null/.test(text)) {
      errors.push(`${label}: no request.auth != null authentication check found.`);
    }
    if (!/request\.auth\.uid\s*==\s*uid/.test(text)) {
      errors.push(`${label}: no request.auth.uid == uid ownership binding found.`);
    }
    if (service === "firestore") {
      if (!/match\s+\/audit\/\{eventId\}/.test(text)) {
        errors.push(`${label}: missing append-only audit subcollection match.`);
      }
      if (!/allow\s+update\s*,\s*delete\s*:\s*if\s+false\s*;/.test(text)) {
        errors.push(`${label}: audit records must be append-only (allow update, delete: if false).`);
      }
    }
    if (service === "storage") {
      if (!/size\s*<=\s*5\s*\*\s*1024\s*\*\s*1024/.test(text)) {
        errors.push(`${label}: missing 5 MiB object size limit.`);
      }
      if (!/image\/jpeg/.test(text) || !/image\/png/.test(text)) {
        errors.push(`${label}: missing JPEG/PNG content-type restriction.`);
      }
    }
  }

  return { ok: errors.length === 0, denyAll, errors, allowCount: allows.length };
}

export function sha256(text) {
  return createHash("sha256").update(String(text), "utf8").digest("hex");
}

/**
 * Evaluate deployable rules for a release.
 * @param {{ firestoreRules: string, storageRules: string,
 *           firestoreMirror?: string|null, storageMirror?: string|null,
 *           functionalRelease: boolean }} input
 */
export function evaluateDeployableRules(input) {
  const errors = [];
  const warnings = [];
  const fs = analyzeRules(input.firestoreRules, "firestore");
  const st = analyzeRules(input.storageRules, "storage");
  for (const r of [fs, st]) {
    for (const e of r.errors) errors.push(e);
  }
  for (const [label, r] of [
    ["firestore.rules", fs],
    ["storage.rules", st],
  ]) {
    if (r.denyAll) {
      const msg = `${label} is deny-all: a functional judge release cannot persist visitor data.`;
      if (input.functionalRelease) errors.push(msg);
      else warnings.push(msg);
    }
  }
  if (input.firestoreMirror != null && input.firestoreMirror !== input.firestoreRules) {
    errors.push("firestore.judge.rules has drifted from the deployable firestore.rules.");
  }
  if (input.storageMirror != null && input.storageMirror !== input.storageRules) {
    errors.push("storage.judge.rules has drifted from the deployable storage.rules.");
  }
  return { ok: errors.length === 0, errors, warnings, firestore: fs, storage: st };
}

/**
 * Compare a rules-test attestation against the current deployable rules text.
 * @param {unknown} attestation parsed JSON or null
 */
export function evaluateRulesAttestation(attestation, rulesFile, rulesText) {
  const expected = sha256(rulesText);
  if (!attestation || typeof attestation !== "object") {
    return {
      ok: false,
      error: `No passing isolated rules-test attestation for ${rulesFile}. Run the emulator rules suite first.`,
    };
  }
  const a = /** @type {Record<string, unknown>} */ (attestation);
  if (a.rulesFile !== rulesFile || a.result !== "pass") {
    return { ok: false, error: `Rules-test attestation for ${rulesFile} is not a passing result.` };
  }
  if (a.sha256 !== expected) {
    return {
      ok: false,
      error: `${rulesFile} changed after its isolated rules tests passed (attested ${String(a.sha256).slice(0, 12)}…, current ${expected.slice(0, 12)}…). Re-run the rules suite.`,
    };
  }
  return { ok: true, error: null };
}

export function attestationPath(root, rulesFile) {
  return resolve(root, ATTESTATION_DIR, `${rulesFile}.json`);
}

export function readRulesAttestation(root, rulesFile) {
  const path = attestationPath(root, rulesFile);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/** Called by the rules-test runners only after the suite exited 0. */
export function writeRulesAttestation(root, rulesFile, suite) {
  const rulesText = readFileSync(resolve(root, rulesFile), "utf8");
  const path = attestationPath(root, rulesFile);
  mkdirSync(dirname(path), { recursive: true });
  const record = {
    rulesFile,
    sha256: sha256(rulesText),
    suite,
    result: "pass",
    at: new Date().toISOString(),
  };
  writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

export const REQUIRED_PUBLIC_CONFIG_KEYS = [
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_STORAGE_BUCKET",
  "VITE_FIREBASE_MESSAGING_SENDER_ID",
  "VITE_FIREBASE_APP_ID",
  "VITE_RECAPTCHA_ENTERPRISE_SITE_KEY",
];

/**
 * Release bundle must inline every required public Firebase Web config value
 * (non-empty) and the production project id. Values are never printed.
 */
export function evaluateBundlePublicConfig(bundleText) {
  const errors = [];
  for (const key of REQUIRED_PUBLIC_CONFIG_KEYS) {
    const re = new RegExp(`${key}["']?\\s*:\\s*["']([^"']*)["']`);
    const m = re.exec(bundleText);
    if (!m || m[1].trim() === "") {
      errors.push(`Release bundle is missing production Firebase config value ${key}.`);
    }
  }
  const pid = /VITE_FIREBASE_PROJECT_ID["']?\s*:\s*["']([^"']*)["']/.exec(bundleText);
  if (pid && pid[1].trim() !== "" && pid[1].trim() !== "fieldproof-hybrid") {
    errors.push('Release bundle VITE_FIREBASE_PROJECT_ID is not "fieldproof-hybrid".');
  }
  return { ok: errors.length === 0, errors };
}

/** App Check debug bypass: any assignment of the debug token, or a debug env inline. */
export function findAppCheckDebugBypass(bundleText) {
  const errors = [];
  if (
    /FIREBASE_APPCHECK_DEBUG_TOKEN\s*=(?!=)\s*(?:true|!0|["'][^"']+["'])/.test(bundleText)
  ) {
    errors.push(
      "Release bundle assigns FIREBASE_APPCHECK_DEBUG_TOKEN (App Check debug bypass forbidden in production).",
    );
  }
  if (/VITE_APPCHECK_DEBUG_TOKEN["']?\s*:\s*["'](?!["'])[^"']+["']/.test(bundleText)) {
    errors.push("Release bundle inlines a non-empty VITE_APPCHECK_DEBUG_TOKEN.");
  }
  return errors;
}
