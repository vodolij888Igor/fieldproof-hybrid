/**
 * GATE 4.8c / 5.1 — Firebase Anonymous Auth for visitor-scoped persistence.
 *
 * DEV: Auth emulator + demo- judge app (never production).
 * PROD: real fieldproof-hybrid Auth on the primary Firebase app (no emulator).
 * Demo Worker/Foreman/Verifier labels are NOT Auth roles.
 * Never invents a UID for authorization; Auth UID is the sole path key.
 */

import {
  deleteApp,
  getApp,
  getApps,
  initializeApp,
  type FirebaseApp,
} from "firebase/app";
import {
  connectAuthEmulator,
  getAuth,
  onAuthStateChanged,
  signInAnonymously,
  type Auth,
  type User,
} from "firebase/auth";
import {
  demoJudgeFirebaseConfig,
  resolveVisitorEmulatorEndpoints,
  type VisitorEmulatorEndpoints,
} from "./persistence-mode";
import { redactSensitive } from "./redact";

export interface VisitorAuthStatus {
  ready: boolean;
  uid: string | null;
  message: string;
}

let judgeApp: FirebaseApp | null = null;
let auth: Auth | null = null;
let endpoints: VisitorEmulatorEndpoints | null = null;
let authEmulatorConnected = false;
/** "emulator" = judge DEV path; "production" = primary app, no emulator. */
let authBackend: "emulator" | "production" | null = null;
let readyPromise: Promise<string> | null = null;
let currentUid: string | null = null;
let lastError: string | null = null;

export function getVisitorAuthStatus(): VisitorAuthStatus {
  if (lastError) {
    return { ready: false, uid: null, message: lastError };
  }
  if (currentUid) {
    return {
      ready: true,
      uid: currentUid,
      message: `Anonymous visitor signed in (uid=${currentUid}).`,
    };
  }
  return {
    ready: false,
    uid: null,
    message: "Anonymous visitor Auth is not ready.",
  };
}

export function getJudgeFirebaseApp(): FirebaseApp | null {
  return judgeApp;
}

export function getVisitorAuth(): Auth | null {
  return auth;
}

export function getVisitorEndpoints(): VisitorEmulatorEndpoints | null {
  return endpoints;
}

/**
 * Initialize demo-project Auth + connect Auth emulator. Sync; sign-in is async.
 * DEV / localhost only — never call from a production build path.
 */
export function initializeVisitorAuth(
  overrides?: Partial<VisitorEmulatorEndpoints>,
): VisitorEmulatorEndpoints {
  if (authBackend === "production") {
    throw new Error(
      "GATE 5.1 refused Auth emulator init: production visitor Auth is already configured.",
    );
  }
  if (auth && endpoints && authBackend === "emulator") {
    return endpoints;
  }

  const resolved = {
    ...resolveVisitorEmulatorEndpoints(),
    ...overrides,
  };
  endpoints = resolved;
  authBackend = "emulator";

  const existing = getApps().find((app) => app.name === "fieldproof-judge");
  judgeApp = existing
    ? getApp("fieldproof-judge")
    : initializeApp(demoJudgeFirebaseConfig(resolved.projectId), "fieldproof-judge");
  auth = getAuth(judgeApp);

  try {
    connectAuthEmulator(auth, `http://${resolved.authHost}:${resolved.authPort}`, {
      disableWarnings: true,
    });
    authEmulatorConnected = true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!/already been|has already been/i.test(message)) {
      lastError = redactSensitive(
        `Failed to connect Auth emulator at ${resolved.authHost}:${resolved.authPort}. ${message}`,
      );
      throw new Error(lastError);
    }
    authEmulatorConnected = true;
  }

  return resolved;
}

/**
 * Production visitor Auth on the primary Firebase app (real project).
 * No Auth emulator. Anonymous sign-in completes in ensureAnonymousVisitor().
 */
export function initializeVisitorAuthForProduction(app: FirebaseApp): void {
  if (authBackend === "emulator") {
    throw new Error(
      "GATE 5.1 refused production Auth: emulator visitor Auth is already configured.",
    );
  }
  if (auth && authBackend === "production") {
    return;
  }
  judgeApp = app;
  auth = getAuth(app);
  endpoints = null;
  authEmulatorConnected = false;
  authBackend = "production";
  lastError = null;
}

export function getVisitorAuthBackend(): "emulator" | "production" | null {
  return authBackend;
}

function waitForAuthUser(instance: Auth): Promise<User | null> {
  if (instance.currentUser) {
    return Promise.resolve(instance.currentUser);
  }
  return new Promise((resolve) => {
    const unsub = onAuthStateChanged(instance, (user) => {
      unsub();
      resolve(user);
    });
  });
}

/**
 * Single-flight Anonymous sign-in. Reuses an existing anonymous session when present.
 * Fail closed: never falls back to an unauthenticated or legacy path.
 */
export async function ensureAnonymousVisitor(): Promise<string> {
  if (currentUid) {
    return currentUid;
  }
  if (readyPromise) {
    return readyPromise;
  }

  readyPromise = (async () => {
    if (!auth || !authBackend) {
      throw new Error(
        "GATE 5.1 refused Auth: visitor Auth is not configured.",
      );
    }
    if (authBackend === "emulator" && (!authEmulatorConnected || !endpoints)) {
      throw new Error(
        "GATE 4.8c refused Auth: visitor Auth emulator is not configured. Start the judge Auth+Firestore emulators.",
      );
    }

    try {
      await auth.authStateReady();
      let user = await waitForAuthUser(auth);
      if (!user) {
        const credential = await signInAnonymously(auth);
        user = credential.user;
      }
      if (!user?.uid) {
        throw new Error("Anonymous sign-in returned no UID.");
      }
      currentUid = user.uid;
      lastError = null;
      return currentUid;
    } catch (err) {
      const message = redactSensitive(
        err instanceof Error ? err.message : String(err),
      );
      lastError = `Anonymous Auth failed: ${message}`;
      currentUid = null;
      readyPromise = null;
      throw new Error(lastError);
    }
  })();

  return readyPromise;
}

/** Test helper: bind a pre-built Auth/app (separate visitor A/B contexts). */
export function bindVisitorAuthForTests(args: {
  app: FirebaseApp;
  auth: Auth;
  endpoints: VisitorEmulatorEndpoints;
  uid: string;
}): void {
  judgeApp = args.app;
  auth = args.auth;
  endpoints = args.endpoints;
  authEmulatorConnected = true;
  authBackend = "emulator";
  currentUid = args.uid;
  lastError = null;
  readyPromise = Promise.resolve(args.uid);
}

/** Test helper: clear module state between suites. */
export async function resetVisitorAuthForTests(): Promise<void> {
  const app = judgeApp;
  const backend = authBackend;
  judgeApp = null;
  auth = null;
  endpoints = null;
  authEmulatorConnected = false;
  authBackend = null;
  readyPromise = null;
  currentUid = null;
  lastError = null;
  // Only delete the isolated judge demo app — never the primary production app.
  if (app && backend === "emulator") {
    try {
      await deleteApp(app);
    } catch {
      // ignore already-deleted
    }
  }
}
