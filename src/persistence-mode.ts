/**
 * GATE 4.8c / 5.1 — persistence mode boundary.
 *
 * legacy (default DEV): flat issues/ on founder/dev Firestore emulator (:8080 by default).
 * visitor + DEV: Anonymous Auth + visitors/{uid}/issues under isolated judge emulators.
 * visitor + PROD: real fieldproof-hybrid Auth/Firestore, visitor-scoped paths only,
 *   no emulators, no legacy flat paths; requests authorized by deployed
 *   Security Rules (deny-all until a founder-authorized rules gate).
 *
 * Never silently redirects founder :8080 into visitor/judge mode.
 * Never uses demo- projects as production backends.
 */

import {
  PRODUCTION_PROJECT_ID,
  assertProductionProjectId,
  validateProductionBuildEnv,
} from "./production-config";

export { PRODUCTION_PROJECT_ID };

export const JUDGE_DEMO_PROJECT_ID = "demo-fieldproof-judge-integration";
export const FOUNDER_FIRESTORE_PORT = 8080;
export const JUDGE_FIRESTORE_PORT_DEFAULT = 8083;
export const JUDGE_AUTH_PORT_DEFAULT = 9098;

export type PersistenceMode = "legacy" | "visitor";

export type PersistenceRuntimeKind =
  | "legacy-emulator"
  | "visitor-emulator"
  | "production-visitor";

export interface PersistenceRuntime {
  kind: PersistenceRuntimeKind;
  mode: PersistenceMode;
}

export interface VisitorEmulatorEndpoints {
  projectId: string;
  firestoreHost: string;
  firestorePort: number;
  authHost: string;
  authPort: number;
}

function readOptionalEnv(key: string): string {
  const value = import.meta.env[key];
  return typeof value === "string" ? value.trim() : "";
}

export function resolvePersistenceMode(
  raw: string | undefined = readOptionalEnv("VITE_PERSISTENCE_MODE"),
): PersistenceMode {
  const normalized = (raw ?? "").trim().toLowerCase();
  if (normalized === "visitor" || normalized === "judge") {
    return "visitor";
  }
  return "legacy";
}

export function isViteProductionBuild(): boolean {
  return Boolean(import.meta.env.PROD) && !import.meta.env.DEV;
}

/**
 * Resolve which persistence backend the current build/runtime may use.
 * Fail closed for illegal production combinations.
 */
export function resolvePersistenceRuntime(
  options: {
    productionBuild?: boolean;
    mode?: PersistenceMode;
    env?: Record<string, string | undefined>;
  } = {},
): PersistenceRuntime {
  const productionBuild =
    options.productionBuild ?? isViteProductionBuild();
  const mode = options.mode ?? resolvePersistenceMode();
  const env = options.env ?? {
    VITE_PERSISTENCE_MODE: readOptionalEnv("VITE_PERSISTENCE_MODE"),
    VITE_USE_FIRESTORE_EMULATOR: readOptionalEnv("VITE_USE_FIRESTORE_EMULATOR"),
    VITE_FIRESTORE_EMULATOR_HOST: readOptionalEnv("VITE_FIRESTORE_EMULATOR_HOST"),
    VITE_FIRESTORE_EMULATOR_PORT: readOptionalEnv("VITE_FIRESTORE_EMULATOR_PORT"),
    VITE_AUTH_EMULATOR_HOST: readOptionalEnv("VITE_AUTH_EMULATOR_HOST"),
    VITE_AUTH_EMULATOR_PORT: readOptionalEnv("VITE_AUTH_EMULATOR_PORT"),
    VITE_STORAGE_EMULATOR_HOST: readOptionalEnv("VITE_STORAGE_EMULATOR_HOST"),
    VITE_STORAGE_EMULATOR_PORT: readOptionalEnv("VITE_STORAGE_EMULATOR_PORT"),
    VITE_JUDGE_PROJECT_ID: readOptionalEnv("VITE_JUDGE_PROJECT_ID"),
    VITE_E2E_TEST_PROPOSAL: readOptionalEnv("VITE_E2E_TEST_PROPOSAL"),
    VITE_FIREBASE_PROJECT_ID: readOptionalEnv("VITE_FIREBASE_PROJECT_ID"),
    VITE_FIREBASE_API_KEY: readOptionalEnv("VITE_FIREBASE_API_KEY"),
    VITE_FIREBASE_AUTH_DOMAIN: readOptionalEnv("VITE_FIREBASE_AUTH_DOMAIN"),
    VITE_FIREBASE_STORAGE_BUCKET: readOptionalEnv("VITE_FIREBASE_STORAGE_BUCKET"),
    VITE_FIREBASE_MESSAGING_SENDER_ID: readOptionalEnv(
      "VITE_FIREBASE_MESSAGING_SENDER_ID",
    ),
    VITE_FIREBASE_APP_ID: readOptionalEnv("VITE_FIREBASE_APP_ID"),
    VITE_RECAPTCHA_ENTERPRISE_SITE_KEY: readOptionalEnv(
      "VITE_RECAPTCHA_ENTERPRISE_SITE_KEY",
    ),
  };

  if (productionBuild) {
    const validation = validateProductionBuildEnv(env);
    if (!validation.ok) {
      throw new Error(
        `GATE 5.1 refused production persistence: ${validation.errors.join(" ")}`,
      );
    }
    const projectId = (env.VITE_FIREBASE_PROJECT_ID || "").trim();
    assertProductionProjectId(projectId);
    return { kind: "production-visitor", mode: "visitor" };
  }

  if (mode === "visitor") {
    return { kind: "visitor-emulator", mode: "visitor" };
  }

  return { kind: "legacy-emulator", mode: "legacy" };
}

export function isLocalEmulatorHost(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

/**
 * Fail closed: visitor/judge mode must never bind to founder Firestore :8080.
 */
export function assertVisitorFirestorePortAllowed(port: number): void {
  if (port === FOUNDER_FIRESTORE_PORT) {
    throw new Error(
      `GATE 4.8c refused visitor persistence: Firestore port ${port} is the founder/dev emulator. Use ${JUDGE_FIRESTORE_PORT_DEFAULT} (or another non-${FOUNDER_FIRESTORE_PORT} port).`,
    );
  }
}

export function resolveVisitorEmulatorEndpoints(
  env: Record<string, string | undefined> = {
    VITE_FIRESTORE_EMULATOR_HOST: readOptionalEnv("VITE_FIRESTORE_EMULATOR_HOST"),
    VITE_FIRESTORE_EMULATOR_PORT: readOptionalEnv("VITE_FIRESTORE_EMULATOR_PORT"),
    VITE_AUTH_EMULATOR_HOST: readOptionalEnv("VITE_AUTH_EMULATOR_HOST"),
    VITE_AUTH_EMULATOR_PORT: readOptionalEnv("VITE_AUTH_EMULATOR_PORT"),
    VITE_JUDGE_PROJECT_ID: readOptionalEnv("VITE_JUDGE_PROJECT_ID"),
  },
): VisitorEmulatorEndpoints {
  const firestoreHost = (env.VITE_FIRESTORE_EMULATOR_HOST || "127.0.0.1").trim();
  const authHost = (env.VITE_AUTH_EMULATOR_HOST || firestoreHost || "127.0.0.1").trim();
  const firestorePort = Number(
    env.VITE_FIRESTORE_EMULATOR_PORT || String(JUDGE_FIRESTORE_PORT_DEFAULT),
  );
  const authPort = Number(env.VITE_AUTH_EMULATOR_PORT || String(JUDGE_AUTH_PORT_DEFAULT));
  const projectId = (env.VITE_JUDGE_PROJECT_ID || JUDGE_DEMO_PROJECT_ID).trim();

  if (!Number.isFinite(firestorePort) || firestorePort <= 0) {
    throw new Error("GATE 4.8c: invalid visitor Firestore emulator port.");
  }
  if (!Number.isFinite(authPort) || authPort <= 0) {
    throw new Error("GATE 4.8c: invalid Auth emulator port.");
  }
  if (!isLocalEmulatorHost(firestoreHost) || !isLocalEmulatorHost(authHost)) {
    throw new Error(
      "GATE 4.8c: visitor Auth/Firestore emulators must use localhost / 127.0.0.1.",
    );
  }
  assertVisitorFirestorePortAllowed(firestorePort);
  if (!projectId.startsWith("demo-")) {
    throw new Error(
      `GATE 4.8c: visitor mode requires a demo- project id (got "${projectId}").`,
    );
  }

  return {
    projectId,
    firestoreHost,
    firestorePort,
    authHost,
    authPort,
  };
}

export function visitorIssuesCollection(uid: string): string {
  if (!uid.trim()) {
    throw new Error("GATE 4.8c: visitor UID is required for document paths.");
  }
  return `visitors/${uid}/issues`;
}

export function visitorIssuePath(uid: string, issueId: string): string {
  return `${visitorIssuesCollection(uid)}/${issueId}`;
}

export function visitorAuditPath(
  uid: string,
  issueId: string,
  eventId: string,
): string {
  return `${visitorIssuePath(uid, issueId)}/audit/${eventId}`;
}

export function demoJudgeFirebaseConfig(projectId: string = JUDGE_DEMO_PROJECT_ID) {
  return {
    apiKey: "demo-fieldproof-judge-api-key",
    authDomain: `${projectId}.firebaseapp.com`,
    projectId,
    storageBucket: `${projectId}.appspot.com`,
    messagingSenderId: "000000000000",
    appId: "1:000000000000:web:demo-fieldproof-judge",
  };
}
