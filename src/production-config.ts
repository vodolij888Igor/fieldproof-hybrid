/**
 * GATE 5.1 — production configuration validators (pure, testable).
 *
 * Production = real fieldproof-hybrid project, visitor-scoped paths only,
 * no emulators, no demo- backend, no E2E test proposal, no App Check debug.
 * GATE 5.5E-A / 6.2: production visitor reads/writes are authorized by the
 * deployed visitor-scoped Security Rules (firestore.rules / storage.rules),
 * proven by isolated emulator rules tests. Nothing here contacts Firebase.
 */

export const PRODUCTION_PROJECT_ID = "fieldproof-hybrid";

export type EnvMap = Record<string, string | undefined>;

export interface ProductionConfigValidation {
  ok: boolean;
  errors: string[];
  warnings: string[];
  projectId: string | null;
  persistenceMode: "legacy" | "visitor" | null;
}

function read(env: EnvMap, key: string): string {
  const value = env[key];
  return typeof value === "string" ? value.trim() : "";
}

export function resolvePersistenceModeFromEnv(env: EnvMap): "legacy" | "visitor" {
  const normalized = read(env, "VITE_PERSISTENCE_MODE").toLowerCase();
  if (normalized === "visitor" || normalized === "judge") {
    return "visitor";
  }
  return "legacy";
}

export function isEmulatorExplicitlyEnabled(env: EnvMap): boolean {
  const flag = read(env, "VITE_USE_FIRESTORE_EMULATOR");
  if (flag === "") {
    // Historical default for local DEV; never acceptable for production builds.
    return true;
  }
  return flag === "true" || flag === "1";
}

export function hasEmulatorEndpointHints(env: EnvMap): boolean {
  return Boolean(
    read(env, "VITE_FIRESTORE_EMULATOR_HOST") ||
      read(env, "VITE_FIRESTORE_EMULATOR_PORT") ||
      read(env, "VITE_AUTH_EMULATOR_HOST") ||
      read(env, "VITE_AUTH_EMULATOR_PORT") ||
      read(env, "VITE_STORAGE_EMULATOR_HOST") ||
      read(env, "VITE_STORAGE_EMULATOR_PORT") ||
      read(env, "VITE_JUDGE_PROJECT_ID"),
  );
}

/**
 * Validate env intended for a production (Vite PROD) build.
 * Does not contact Firebase. Does not treat public Web config fields as secrets.
 */
export function validateProductionBuildEnv(env: EnvMap): ProductionConfigValidation {
  const errors: string[] = [];
  const warnings: string[] = [];

  const required = [
    "VITE_FIREBASE_API_KEY",
    "VITE_FIREBASE_AUTH_DOMAIN",
    "VITE_FIREBASE_PROJECT_ID",
    "VITE_FIREBASE_STORAGE_BUCKET",
    "VITE_FIREBASE_MESSAGING_SENDER_ID",
    "VITE_FIREBASE_APP_ID",
    "VITE_RECAPTCHA_ENTERPRISE_SITE_KEY",
  ] as const;

  for (const key of required) {
    if (!read(env, key)) {
      errors.push(`Missing required production config: ${key}`);
    }
  }

  const projectId = read(env, "VITE_FIREBASE_PROJECT_ID") || null;
  if (projectId) {
    if (projectId !== PRODUCTION_PROJECT_ID) {
      errors.push(
        `Production projectId must be "${PRODUCTION_PROJECT_ID}" (got "${projectId}").`,
      );
    }
    if (projectId.startsWith("demo-")) {
      errors.push("demo- project ids are never valid production backends.");
    }
  }

  const persistenceMode = resolvePersistenceModeFromEnv(env);
  if (persistenceMode !== "visitor") {
    errors.push(
      'Production builds require VITE_PERSISTENCE_MODE=visitor (legacy flat issues/ is forbidden).',
    );
  }

  if (isEmulatorExplicitlyEnabled(env)) {
    errors.push(
      "Production builds must set VITE_USE_FIRESTORE_EMULATOR=false (emulators forbidden).",
    );
  }

  if (hasEmulatorEndpointHints(env)) {
    errors.push(
      "Production builds must not set Auth/Firestore/Storage emulator hosts, ports, or VITE_JUDGE_PROJECT_ID.",
    );
  }

  if (read(env, "VITE_APPCHECK_DEBUG_TOKEN") || read(env, "FIREBASE_APPCHECK_DEBUG_TOKEN")) {
    errors.push(
      "App Check debug tokens must not be set for production builds (debug bypass forbidden).",
    );
  }

  if (read(env, "VITE_E2E_TEST_PROPOSAL") === "true") {
    errors.push(
      "VITE_E2E_TEST_PROPOSAL must not be true for production builds (test proposal injection forbidden).",
    );
  }

  const authDomain = read(env, "VITE_FIREBASE_AUTH_DOMAIN");
  if (authDomain && projectId === PRODUCTION_PROJECT_ID) {
    const expected = `${PRODUCTION_PROJECT_ID}.firebaseapp.com`;
    if (authDomain !== expected && !authDomain.endsWith(".firebaseapp.com")) {
      warnings.push(
        `Unexpected authDomain "${authDomain}". Expected ${expected} or a Firebase Auth domain for this project.`,
      );
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    projectId,
    persistenceMode,
  };
}

export function assertProductionProjectId(projectId: string): void {
  const trimmed = projectId.trim();
  if (!trimmed) {
    throw new Error("GATE 5.1 refused production persistence: missing projectId.");
  }
  if (trimmed.startsWith("demo-")) {
    throw new Error(
      "GATE 5.1 refused production persistence: demo- project ids are not production backends.",
    );
  }
  if (trimmed !== PRODUCTION_PROJECT_ID) {
    throw new Error(
      `GATE 5.1 refused production persistence: expected project "${PRODUCTION_PROJECT_ID}", got "${trimmed}".`,
    );
  }
}

/**
 * Inspect compiled Vite bundle text for *enabled* release configuration.
 * Unused DEV code strings alone are warnings; enabled DEV feature inlines are failures.
 * Never expects or prints secret values.
 */
export function evaluateReleaseBundleSignals(bundleText: string): {
  ok: boolean;
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];
  const text = bundleText;

  if (!/fieldproof-hybrid/.test(text)) {
    errors.push(
      "Release bundle missing production project identity (fieldproof-hybrid).",
    );
  }

  // Vite inlines import.meta.env values as string literals in the client bundle.
  if (
    /VITE_USE_FIRESTORE_EMULATOR["']?\s*:\s*["']true["']/.test(text) ||
    /VITE_USE_FIRESTORE_EMULATOR["']\s*,\s*["']true["']/.test(text)
  ) {
    errors.push(
      "Release bundle inlines VITE_USE_FIRESTORE_EMULATOR=true (emulator must be disabled).",
    );
  }

  const emulatorFlagFalse =
    /VITE_USE_FIRESTORE_EMULATOR["']?\s*:\s*["']false["']/.test(text) ||
    /["']false["']/.test(text); // soft signal; stronger checks below
  void emulatorFlagFalse;

  if (
    /VITE_PERSISTENCE_MODE["']?\s*:\s*["']legacy["']/.test(text) ||
    /VITE_PERSISTENCE_MODE["']\s*,\s*["']legacy["']/.test(text)
  ) {
    errors.push(
      "Release bundle inlines VITE_PERSISTENCE_MODE=legacy (production requires visitor).",
    );
  }

  if (
    /VITE_E2E_TEST_PROPOSAL["']?\s*:\s*["']true["']/.test(text) ||
    /VITE_E2E_TEST_PROPOSAL["']\s*,\s*["']true["']/.test(text)
  ) {
    errors.push(
      "Release bundle inlines VITE_E2E_TEST_PROPOSAL=true (forbidden in production).",
    );
  }

  // Any assignment (true / !0 / literal token) is a debug bypass; SDK reads are fine.
  if (
    /FIREBASE_APPCHECK_DEBUG_TOKEN\s*=(?!=)\s*(?:true|!0|["'][^"']+["'])/.test(text)
  ) {
    errors.push(
      "Release bundle assigns FIREBASE_APPCHECK_DEBUG_TOKEN (App Check debug bypass forbidden in production).",
    );
  }
  if (/VITE_APPCHECK_DEBUG_TOKEN["']?\s*:\s*["'](?!["'])[^"']+["']/.test(text)) {
    errors.push("Release bundle inlines a non-empty VITE_APPCHECK_DEBUG_TOKEN.");
  }

  if (
    /VITE_JUDGE_PROJECT_ID["']?\s*:\s*["']demo-[^"']+["']/.test(text) ||
    /VITE_JUDGE_PROJECT_ID["']\s*,\s*["']demo-[^"']+["']/.test(text)
  ) {
    errors.push(
      "Release bundle inlines a demo- VITE_JUDGE_PROJECT_ID (not a production backend).",
    );
  }

  // Active emulator endpoint inlines (empty string is OK / cleared).
  if (
    /VITE_FIRESTORE_EMULATOR_HOST["']?\s*:\s*["'](?!["'])[^"']+["']/.test(text) ||
    /VITE_AUTH_EMULATOR_HOST["']?\s*:\s*["'](?!["'])[^"']+["']/.test(text)
  ) {
    errors.push(
      "Release bundle inlines non-empty Auth/Firestore emulator host values.",
    );
  }
  if (
    /VITE_STORAGE_EMULATOR_HOST["']?\s*:\s*["'](?!["'])[^"']+["']/.test(text) ||
    /VITE_STORAGE_EMULATOR_PORT["']?\s*:\s*["'](?!["'])[^"']+["']/.test(text)
  ) {
    errors.push(
      "Release bundle inlines non-empty Storage emulator host/port values.",
    );
  }

  if (/connectFirestoreEmulator/.test(text) || /connectAuthEmulator/.test(text)) {
    warnings.push(
      "Bundle still contains DEV emulator connector references; ensure PROD runtime cannot enable them.",
    );
  }

  if (/GATE 5\.5E refused production persistence/.test(text)) {
    // Positive signal that the production visitor access guard is compiled in.
  } else {
    warnings.push(
      "Could not find production visitor access-guard string in bundle (may be minified differently).",
    );
  }

  return { ok: errors.length === 0, errors, warnings };
}

/** Hosting / rules safety expectations for firebase.json (structural). */
export function validateFirebaseJsonForHosting(raw: unknown): {
  ok: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object") {
    return { ok: false, errors: ["firebase.json is missing or invalid."] };
  }
  const config = raw as Record<string, unknown>;
  const firestore = config.firestore as Record<string, unknown> | undefined;
  if (!firestore || firestore.rules !== "firestore.rules") {
    errors.push(
      'firebase.json firestore.rules must be "firestore.rules" (verified visitor-scoped rules). Do not deploy judge/emulator rules files.',
    );
  }
  const storage = config.storage as Record<string, unknown> | undefined;
  if (!storage || storage.rules !== "storage.rules") {
    errors.push(
      'firebase.json storage.rules must be "storage.rules" (verified visitor-scoped rules). Do not deploy judge/emulator rules files.',
    );
  }
  const hosting = config.hosting as Record<string, unknown> | undefined;
  if (!hosting) {
    errors.push("firebase.json must define hosting.");
  } else {
    if (hosting.public !== "dist") {
      errors.push('firebase.json hosting.public must be "dist".');
    }
    const rewrites = hosting.rewrites;
    const hasSpaRewrite =
      Array.isArray(rewrites) &&
      rewrites.some(
        (rule) =>
          rule &&
          typeof rule === "object" &&
          (rule as { source?: string; destination?: string }).source === "**" &&
          (rule as { destination?: string }).destination === "/index.html",
      );
    if (!hasSpaRewrite) {
      errors.push(
        'firebase.json hosting.rewrites must include SPA fallback { "source": "**", "destination": "/index.html" }.',
      );
    }
  }
  return { ok: errors.length === 0, errors };
}
