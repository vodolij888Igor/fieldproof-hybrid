/**
 * GATE 5.5E-A — production visitor persistence (Firestore + Storage) unit tests.
 *
 * Production-SHAPED only: the Firebase Firestore/Auth/Storage SDK modules are
 * replaced with in-memory fakes, so these tests never contact any Firebase
 * project, emulator, or network. They prove client routing and guards, NOT
 * live production behavior or deployed Security Rules enforcement.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FirebaseApp } from "firebase/app";
import type { ConfirmedOpenIssue, IssueCreatedAuditEvent } from "./domain/issue";

const h = vi.hoisted(() => {
  const store = new Map<string, Record<string, unknown>>();
  const calls = {
    connectFirestoreEmulator: 0,
    connectAuthEmulator: 0,
    connectStorageEmulator: 0,
    getFirestoreApps: [] as unknown[],
    getStorageApps: [] as unknown[],
    reads: [] as string[],
    writes: [] as string[],
    uploads: [] as { path: string; bytes: Uint8Array; meta: unknown }[],
    downloadPaths: [] as string[],
    signIns: 0,
  };
  const ctl = {
    uid: "prod-visitor-A",
    commitError: null as Error | null,
    signInError: null as Error | null,
    uploadError: null as Error | null,
  };
  function reset(): void {
    store.clear();
    calls.connectFirestoreEmulator = 0;
    calls.connectAuthEmulator = 0;
    calls.connectStorageEmulator = 0;
    calls.getFirestoreApps.length = 0;
    calls.getStorageApps.length = 0;
    calls.reads.length = 0;
    calls.writes.length = 0;
    calls.uploads.length = 0;
    calls.downloadPaths.length = 0;
    calls.signIns = 0;
    ctl.uid = "prod-visitor-A";
    ctl.commitError = null;
    ctl.signInError = null;
    ctl.uploadError = null;
  }
  return { store, calls, ctl, reset };
});

vi.mock("firebase/firestore", () => {
  const snap = (path: string) => {
    const data = h.store.get(path);
    return {
      id: path.split("/").pop() ?? "",
      exists: () => data !== undefined,
      data: () => (data ? structuredClone(data) : undefined),
    };
  };
  return {
    getFirestore: (app: unknown) => {
      h.calls.getFirestoreApps.push(app);
      return { app, __fake: "firestore" };
    },
    connectFirestoreEmulator: () => {
      h.calls.connectFirestoreEmulator += 1;
    },
    doc: (_fs: unknown, ...segments: string[]) => ({ path: segments.join("/") }),
    collection: (_fs: unknown, ...segments: string[]) => ({ path: segments.join("/") }),
    getDoc: async (ref: { path: string }) => {
      h.calls.reads.push(ref.path);
      return snap(ref.path);
    },
    getDocs: async (col: { path: string }) => {
      h.calls.reads.push(col.path);
      const depth = col.path.split("/").length + 1;
      const docs = [...h.store.keys()]
        .filter((k) => k.startsWith(`${col.path}/`) && k.split("/").length === depth)
        .map(snap);
      return { docs };
    },
    writeBatch: () => {
      const ops: [string, Record<string, unknown>][] = [];
      return {
        set: (ref: { path: string }, data: Record<string, unknown>) => {
          ops.push([ref.path, data]);
        },
        commit: async () => {
          if (h.ctl.commitError) throw h.ctl.commitError;
          for (const [path, data] of ops) {
            h.calls.writes.push(path);
            h.store.set(path, structuredClone(data));
          }
        },
      };
    },
    runTransaction: async (
      _fs: unknown,
      fn: (tx: unknown) => Promise<unknown>,
    ) => {
      const ops: ["set" | "update", string, Record<string, unknown>][] = [];
      const tx = {
        get: async (ref: { path: string }) => {
          h.calls.reads.push(ref.path);
          return snap(ref.path);
        },
        set: (ref: { path: string }, data: Record<string, unknown>) => {
          ops.push(["set", ref.path, data]);
          return tx;
        },
        update: (ref: { path: string }, data: Record<string, unknown>) => {
          ops.push(["update", ref.path, data]);
          return tx;
        },
      };
      const result = await fn(tx);
      if (h.ctl.commitError) throw h.ctl.commitError;
      for (const [kind, path, data] of ops) {
        h.calls.writes.push(path);
        h.store.set(
          path,
          kind === "update"
            ? { ...(h.store.get(path) ?? {}), ...structuredClone(data) }
            : structuredClone(data),
        );
      }
      return result;
    },
  };
});

vi.mock("firebase/auth", () => ({
  getAuth: (app: unknown) => ({
    app,
    currentUser: null,
    authStateReady: async () => {},
  }),
  connectAuthEmulator: () => {
    h.calls.connectAuthEmulator += 1;
  },
  onAuthStateChanged: (_auth: unknown, cb: (user: null) => void) => {
    queueMicrotask(() => cb(null));
    return () => {};
  },
  signInAnonymously: async () => {
    h.calls.signIns += 1;
    if (h.ctl.signInError) throw h.ctl.signInError;
    return { user: { uid: h.ctl.uid } };
  },
}));

vi.mock("firebase/storage", () => ({
  getStorage: (app: unknown) => {
    h.calls.getStorageApps.push(app);
    return { app, __fake: "storage" };
  },
  connectStorageEmulator: () => {
    h.calls.connectStorageEmulator += 1;
  },
  ref: (_storage: unknown, path: string) => ({ fullPath: path }),
  uploadBytes: async (
    objectRef: { fullPath: string },
    body: ArrayBuffer,
    meta: unknown,
  ) => {
    if (h.ctl.uploadError) throw h.ctl.uploadError;
    h.calls.uploads.push({
      path: objectRef.fullPath,
      bytes: new Uint8Array(body.slice(0)),
      meta,
    });
    return {};
  },
  getDownloadURL: async (objectRef: { fullPath: string }) => {
    h.calls.downloadPaths.push(objectRef.fullPath);
    return `https://storage.example.invalid/${objectRef.fullPath}`;
  },
}));

/** Public client config placeholders only — not real values. */
const PROD_ENV: Record<string, string> = {
  VITE_FIREBASE_API_KEY: "test-placeholder-api-key",
  VITE_FIREBASE_AUTH_DOMAIN: "fieldproof-hybrid.firebaseapp.com",
  VITE_FIREBASE_PROJECT_ID: "fieldproof-hybrid",
  VITE_FIREBASE_STORAGE_BUCKET: "fieldproof-hybrid.appspot.com",
  VITE_FIREBASE_MESSAGING_SENDER_ID: "000000000000",
  VITE_FIREBASE_APP_ID: "test-placeholder-app-id",
  VITE_RECAPTCHA_ENTERPRISE_SITE_KEY: "test-placeholder-site-key",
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
};

function stubProductionEnv(overrides: Record<string, string> = {}): void {
  vi.stubEnv("PROD", true);
  vi.stubEnv("DEV", false);
  for (const [key, value] of Object.entries({ ...PROD_ENV, ...overrides })) {
    vi.stubEnv(key, value);
  }
}

function fakeApp(projectId = "fieldproof-hybrid"): FirebaseApp {
  return {
    name: "[DEFAULT]",
    automaticDataCollectionEnabled: false,
    options: {
      projectId,
      storageBucket: `${projectId}.appspot.com`,
      apiKey: "test-placeholder-api-key",
      appId: "test-placeholder-app-id",
    },
  } as unknown as FirebaseApp;
}

async function loadModules() {
  vi.resetModules();
  const persistence = await import("./issue-persistence");
  const storage = await import("./photo-storage");
  return { persistence, storage };
}

const JPEG_BYTES = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
]);
const PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

function baseIssue(
  issueId: string,
  overrides: Partial<ConfirmedOpenIssue> = {},
): ConfirmedOpenIssue {
  return {
    id: issueId,
    originalNote: "Synthetic production-shaped unit test note",
    locationLabel: "Bay Unit-1",
    title: "Missing pipe coupling",
    description: "Synthetic fixture for GATE 5.5E-A",
    category: "materials",
    blocker: false,
    suggestedNextAction: "Assign owner",
    status: "OPEN",
    createdAt: "2026-11-27T10:00:00.000Z",
    updatedAt: "2026-11-27T10:00:00.000Z",
    inferenceSource: "in_cloud",
    humanConfirmed: true,
    imageProvenance: "synthetic_fixture",
    syntheticFixtureId: "synthetic-jpeg-missing-coupling",
    userImageFileName: null,
    userImageMimeType: null,
    photoEvidenceStatus: "absent",
    photoStoragePath: null,
    photoContentType: null,
    photoByteLength: null,
    photoUploadedAt: null,
    photoBoundIssueId: null,
    aiSuggestedLocation: "AI suggestion only",
    clientSubmissionId: issueId,
    ...overrides,
  };
}

function createdAudit(issueId: string): IssueCreatedAuditEvent {
  return {
    type: "issue_created",
    at: "2026-11-27T10:00:00.000Z",
    inferenceSource: "in_cloud",
    humanConfirmed: true,
    clientSubmissionId: issueId,
  };
}

beforeEach(() => {
  h.reset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GATE 5.5E-A production visitor Firestore", () => {
  it("initializes real (non-emulator) Firestore on the production app only", async () => {
    stubProductionEnv();
    const { persistence } = await loadModules();
    const app = fakeApp();
    const status = persistence.initializeIssuePersistence(app);

    expect(persistence.isProductionVisitorPersistence()).toBe(true);
    expect(status.usingEmulator).toBe(false);
    expect(status.ready).toBe(false); // Auth not yet complete
    expect(h.calls.getFirestoreApps).toEqual([app]);
    expect(h.calls.connectFirestoreEmulator).toBe(0);
    expect(h.calls.connectAuthEmulator).toBe(0);
  });

  it("requires real Anonymous Auth before any read; no fallback when sign-in fails", async () => {
    stubProductionEnv();
    const { persistence } = await loadModules();
    persistence.initializeIssuePersistence(fakeApp());
    h.ctl.signInError = new Error("auth/operation-not-allowed");

    await expect(persistence.listStoredIssues()).rejects.toThrow(/Anonymous Auth failed/);
    expect(h.calls.reads).toEqual([]);
    expect(() => persistence.assertPersistenceAccessAllowed()).toThrow(
      /GATE 5\.5E refused production persistence/,
    );
  });

  it("writes and reads only visitors/{uid}/issues paths — never legacy flat issues/", async () => {
    stubProductionEnv();
    const { persistence } = await loadModules();
    persistence.initializeIssuePersistence(fakeApp());

    const ready = await persistence.ensurePersistenceReady();
    expect(ready.ready).toBe(true);
    expect(ready.usingEmulator).toBe(false);
    expect(ready.authUid).toBe("prod-visitor-A");
    expect(() => persistence.assertPersistenceAccessAllowed()).not.toThrow();

    const issueId = "issue-prod-1";
    await persistence.saveConfirmedOpenIssue(baseIssue(issueId), createdAudit(issueId));
    expect(h.calls.writes.sort()).toEqual([
      `visitors/prod-visitor-A/issues/${issueId}`,
      `visitors/prod-visitor-A/issues/${issueId}/audit/${issueId}`,
    ]);
    expect(h.store.get(`visitors/prod-visitor-A/issues/${issueId}`)?.lastAuditEventId).toBe(
      issueId,
    );

    const listed = await persistence.listStoredIssues();
    expect(listed.issues.map((i) => i.id)).toEqual([issueId]);
    const loaded = await persistence.loadStoredIssueById(issueId);
    expect(loaded?.status).toBe("OPEN");
    const audit = await persistence.listIssueAuditEvents(issueId);
    expect(audit.events).toHaveLength(1);

    const all = [...h.calls.reads, ...h.calls.writes];
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((p) => p.startsWith("visitors/prod-visitor-A/issues"))).toBe(true);
    expect(all.some((p) => p.startsWith("issues"))).toBe(false);
    expect(h.calls.connectFirestoreEmulator).toBe(0);
  });

  it("does not read another visitor's subtree", async () => {
    stubProductionEnv();
    h.store.set("visitors/prod-visitor-B/issues/foreign-1", {
      ...baseIssue("foreign-1"),
      lastAuditEventId: "foreign-1",
    });
    const { persistence } = await loadModules();
    persistence.initializeIssuePersistence(fakeApp());

    const listed = await persistence.listStoredIssues();
    expect(listed.issues).toEqual([]);
    expect(await persistence.loadStoredIssueById("foreign-1")).toBeNull();
    expect(h.calls.reads.every((p) => p.startsWith("visitors/prod-visitor-A/"))).toBe(true);
  });

  it("preserves human lifecycle semantics, audit linkage and idempotency", async () => {
    stubProductionEnv();
    const { persistence } = await loadModules();
    persistence.initializeIssuePersistence(fakeApp());
    const issueId = "issue-prod-2";
    await persistence.saveConfirmedOpenIssue(baseIssue(issueId), createdAudit(issueId));

    const illegal = await persistence.persistLifecycleTransition({
      issueId,
      expectedStatus: "OPEN",
      toStatus: "VERIFIED_CLOSED",
      actor: { label: "Demo Verifier", role: "Verifier" },
      nowIso: "2026-11-27T10:05:00.000Z",
      clientRequestId: "req-illegal-1",
    });
    expect(illegal.ok).toBe(false);
    expect(h.store.get(`visitors/prod-visitor-A/issues/${issueId}`)?.status).toBe("OPEN");

    const request = {
      issueId,
      expectedStatus: "OPEN" as const,
      toStatus: "BLOCKED" as const,
      actor: { label: "Demo Worker", role: "Worker" as const },
      reason: "Coupling not on site",
      nowIso: "2026-11-27T10:06:00.000Z",
      clientRequestId: "req-block-1",
    };
    const blocked = await persistence.persistLifecycleTransition(request);
    expect(blocked.ok).toBe(true);
    const issueDoc = h.store.get(`visitors/prod-visitor-A/issues/${issueId}`);
    expect(issueDoc?.status).toBe("BLOCKED");
    expect(issueDoc?.blocker).toBe(true);
    expect(issueDoc?.lastAuditEventId).toBe("req-block-1");
    const auditDoc = h.store.get(
      `visitors/prod-visitor-A/issues/${issueId}/audit/req-block-1`,
    );
    expect(auditDoc?.type).toBe("status_transition");
    expect(auditDoc?.previousStatus).toBe("OPEN");
    expect(auditDoc?.nextStatus).toBe("BLOCKED");
    expect(auditDoc?.initiation).toBe("human");

    const replay = await persistence.persistLifecycleTransition(request);
    expect(replay.ok).toBe(true);
    if (replay.ok) expect(replay.alreadyApplied).toBe(true);

    const stale = await persistence.persistLifecycleTransition({
      ...request,
      clientRequestId: "req-block-2",
    });
    expect(stale.ok).toBe(false);
  });

  it("GATE 6.3S: board write gate allows ready production visitor to reach lifecycle transactions", async () => {
    stubProductionEnv();
    const { persistence } = await loadModules();
    const { evaluateBoardWriteGate } = await import("./board-write-gate");
    persistence.initializeIssuePersistence(fakeApp());

    const beforeAuth = evaluateBoardWriteGate(persistence.getPersistenceStatus(), {
      isProductionVisitor: persistence.isProductionVisitorPersistence(),
    });
    expect(beforeAuth.allowed).toBe(false);

    await persistence.ensurePersistenceReady();
    const afterAuth = evaluateBoardWriteGate(persistence.getPersistenceStatus(), {
      isProductionVisitor: persistence.isProductionVisitorPersistence(),
    });
    expect(afterAuth).toEqual({ allowed: true, surface: "production-visitor" });

    const issueId = "issue-prod-gate-63s";
    await persistence.saveConfirmedOpenIssue(baseIssue(issueId), createdAudit(issueId));
    const blocked = await persistence.persistLifecycleTransition({
      issueId,
      expectedStatus: "OPEN",
      toStatus: "BLOCKED",
      actor: { label: "Demo Worker", role: "Worker" },
      reason: "Part missing",
      nowIso: "2026-11-28T20:00:00.000Z",
      clientRequestId: "req-63s-block",
    });
    expect(blocked.ok).toBe(true);
    expect(h.store.get(`visitors/prod-visitor-A/issues/${issueId}`)?.status).toBe("BLOCKED");
    expect(
      h.store.get(`visitors/prod-visitor-A/issues/${issueId}/audit/req-63s-block`)?.nextStatus,
    ).toBe("BLOCKED");
    expect(h.calls.connectFirestoreEmulator).toBe(0);
  });

  it("GATE 6.3S: metadata updates use the same production visitor access restrictions", async () => {
    stubProductionEnv();
    const { persistence } = await loadModules();
    persistence.initializeIssuePersistence(fakeApp());
    const issueId = "issue-prod-meta-1";
    await persistence.saveConfirmedOpenIssue(baseIssue(issueId), createdAudit(issueId));

    const metaRequest = {
      issueId,
      expectedResponsiblePerson: null as string | null,
      expectedReadinessCondition: null as string | null,
      responsiblePersonInput: "Alex Rivera",
      readinessConditionInput: "Coupling delivered",
      actor: { label: "Demo Foreman", role: "Foreman" as const },
      nowIso: "2026-11-28T20:10:00.000Z",
      clientRequestId: "meta-63s-1",
    };
    const saved = await persistence.persistIssueMetadataUpdate(metaRequest);
    expect(saved.ok).toBe(true);
    const issueDoc = h.store.get(`visitors/prod-visitor-A/issues/${issueId}`);
    expect(issueDoc?.responsiblePerson).toBe("Alex Rivera");
    expect(issueDoc?.readinessCondition).toBe("Coupling delivered");
    expect(issueDoc?.status).toBe("OPEN");
    expect(issueDoc?.lastAuditEventId).toBe("meta-63s-1");
    const auditDoc = h.store.get(
      `visitors/prod-visitor-A/issues/${issueId}/audit/meta-63s-1`,
    );
    expect(auditDoc?.type).toBe("issue_metadata_updated");
    expect(auditDoc?.initiation).toBe("human");

    const replay = await persistence.persistIssueMetadataUpdate(metaRequest);
    expect(replay.ok).toBe(true);
    if (replay.ok) expect(replay.alreadyApplied).toBe(true);
    expect(h.calls.connectFirestoreEmulator).toBe(0);
  });

  it("GATE 6.3S: missing Anonymous Auth fails closed for metadata and lifecycle writes", async () => {
    stubProductionEnv();
    h.ctl.signInError = new Error("Anonymous Auth unavailable");
    const { persistence } = await loadModules();
    const { evaluateBoardWriteGate } = await import("./board-write-gate");
    persistence.initializeIssuePersistence(fakeApp());

    await expect(persistence.ensurePersistenceReady()).rejects.toThrow(/Anonymous Auth failed/);
    const gate = evaluateBoardWriteGate(persistence.getPersistenceStatus(), {
      isProductionVisitor: persistence.isProductionVisitorPersistence(),
    });
    expect(gate.allowed).toBe(false);

    const lifecycle = await persistence.persistLifecycleTransition({
      issueId: "never-written",
      expectedStatus: "OPEN",
      toStatus: "BLOCKED",
      actor: { label: "Demo Worker", role: "Worker" },
      nowIso: "2026-11-28T20:20:00.000Z",
      clientRequestId: "req-noauth",
    });
    expect(lifecycle.ok).toBe(false);
    const metadata = await persistence.persistIssueMetadataUpdate({
      issueId: "never-written",
      expectedResponsiblePerson: null,
      expectedReadinessCondition: null,
      responsiblePersonInput: "Sam",
      readinessConditionInput: "",
      actor: { label: "Demo Foreman", role: "Foreman" },
      nowIso: "2026-11-28T20:20:00.000Z",
      clientRequestId: "meta-noauth",
    });
    expect(metadata.ok).toBe(false);
    expect(h.calls.writes).toEqual([]);
    expect(h.store.size).toBe(0);
  });

  it("surfaces Security Rules denials honestly (deny-all deployment)", async () => {
    stubProductionEnv();
    const { persistence } = await loadModules();
    persistence.initializeIssuePersistence(fakeApp());
    await persistence.ensurePersistenceReady();
    h.ctl.commitError = Object.assign(new Error("Missing or insufficient permissions."), {
      code: "permission-denied",
    });

    let caught: unknown = null;
    try {
      await persistence.saveConfirmedOpenIssue(baseIssue("issue-denied"), createdAudit("issue-denied"));
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(persistence.formatPersistenceError(caught)).toMatch(/Security Rules/);
    expect(h.store.size).toBe(0);
  });

  it("fails closed for a demo- / non-production project id", async () => {
    stubProductionEnv();
    const { persistence } = await loadModules();
    const status = persistence.initializeIssuePersistence(fakeApp("demo-fieldproof-judge"));
    expect(status.ready).toBe(false);
    await expect(persistence.listStoredIssues()).rejects.toThrow();
    expect(h.calls.reads).toEqual([]);
  });

  it("fails closed when any emulator or Storage emulator hint is present in a production build", async () => {
    for (const overrides of [
      { VITE_USE_FIRESTORE_EMULATOR: "true" },
      { VITE_FIRESTORE_EMULATOR_HOST: "127.0.0.1" },
      { VITE_STORAGE_EMULATOR_HOST: "127.0.0.1" },
      { VITE_STORAGE_EMULATOR_PORT: "9199" },
      { VITE_PERSISTENCE_MODE: "legacy" },
      { VITE_E2E_TEST_PROPOSAL: "true" },
    ]) {
      h.reset();
      stubProductionEnv(overrides);
      const { persistence } = await loadModules();
      const status = persistence.initializeIssuePersistence(fakeApp());
      expect(status.ready, JSON.stringify(overrides)).toBe(false);
      expect(status.message).toMatch(/refused production persistence/);
      expect(persistence.isProductionVisitorPersistence()).toBe(false);
      await expect(persistence.listStoredIssues()).rejects.toThrow();
      expect(h.calls.connectFirestoreEmulator).toBe(0);
      expect(h.calls.reads).toEqual([]);
      vi.unstubAllEnvs();
    }
  });
});

describe("GATE 5.5E-A production visitor Storage", () => {
  async function readyProduction() {
    stubProductionEnv();
    const mods = await loadModules();
    const app = fakeApp();
    mods.persistence.initializeIssuePersistence(app);
    await mods.persistence.ensurePersistenceReady();
    return { ...mods, app };
  }

  it("uses getStorage on the verified primary app and never connects an emulator", async () => {
    const { storage, app } = await readyProduction();
    expect(storage.initializePhotoStorage().ok).toBe(true);
    expect(h.calls.getStorageApps).toContain(app);
    expect(h.calls.connectStorageEmulator).toBe(0);
    const status = storage.getPhotoStorageStatus();
    expect(status.ready).toBe(true);
    expect(status.usingEmulator).toBe(false);
  });

  it("refuses emulator overrides and Storage emulator env in production", async () => {
    const { storage } = await readyProduction();
    storage.resetPhotoStorageForTests();
    const refused = storage.initializePhotoStorage({ host: "127.0.0.1", port: 9199 });
    expect(refused.ok).toBe(false);
    expect(h.calls.connectStorageEmulator).toBe(0);

    h.reset();
    stubProductionEnv({ VITE_STORAGE_EMULATOR_HOST: "127.0.0.1" });
    const mods = await loadModules();
    const init = mods.storage.initializePhotoStorage({ requireVisitorAuth: false });
    expect(init.ok).toBe(false);
    expect(h.calls.getStorageApps).toEqual([]);
    expect(h.calls.connectStorageEmulator).toBe(0);
  });

  it("uploads exact original bytes to the uid/issue-bound path", async () => {
    const { storage } = await readyProduction();
    const result = await storage.uploadPhotoEvidenceObject({
      issueId: "issue-photo-1",
      contentType: "image/jpeg",
      bytes: JPEG_BYTES,
      fileName: "site.jpg",
    });
    expect(result.ok).toBe(true);
    expect(result.storagePath).toBe(
      "visitors/prod-visitor-A/issues/issue-photo-1/evidence/original.jpg",
    );
    expect(h.calls.uploads).toHaveLength(1);
    expect(Array.from(h.calls.uploads[0].bytes)).toEqual(Array.from(JPEG_BYTES));
    expect((h.calls.uploads[0].meta as { contentType: string }).contentType).toBe("image/jpeg");
    expect(h.calls.connectStorageEmulator).toBe(0);
  });

  it("rejects mismatched signatures, unsupported MIME and oversized photos before upload", async () => {
    const { storage } = await readyProduction();
    const mismatch = await storage.uploadPhotoEvidenceObject({
      issueId: "issue-photo-2",
      contentType: "image/jpeg",
      bytes: PNG_BYTES,
    });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.status).toBe("upload_failed");

    const gif = await storage.uploadPhotoEvidenceObject({
      issueId: "issue-photo-2",
      contentType: "image/gif",
      bytes: JPEG_BYTES,
    });
    expect(gif.ok).toBe(false);

    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set([0xff, 0xd8, 0xff]);
    const oversized = await storage.uploadPhotoEvidenceObject({
      issueId: "issue-photo-2",
      contentType: "image/jpeg",
      bytes: big,
    });
    expect(oversized.ok).toBe(false);
    expect(h.calls.uploads).toHaveLength(0);
  });

  it("reports a denied upload honestly (no fake success)", async () => {
    const { storage } = await readyProduction();
    h.ctl.uploadError = Object.assign(new Error("storage/unauthorized"), {
      code: "storage/unauthorized",
    });
    const result = await storage.uploadPhotoEvidenceObject({
      issueId: "issue-photo-3",
      contentType: "image/png",
      bytes: PNG_BYTES,
    });
    expect(result.ok).toBe(false);
    expect(result.status).toBe("upload_failed");
    expect(result.storagePath).toBeNull();
    expect(result.error).toMatch(/unauthorized/);
  });

  it("refuses cross-visitor and cross-issue photo resolution", async () => {
    const { storage } = await readyProduction();
    const foreign = await storage.resolvePhotoEvidenceDownloadUrl({
      issueId: "issue-photo-4",
      storagePath: "visitors/prod-visitor-B/issues/issue-photo-4/evidence/original.jpg",
    });
    expect(foreign.ok).toBe(false);
    const crossIssue = await storage.resolvePhotoEvidenceDownloadUrl({
      issueId: "issue-photo-4",
      storagePath: "visitors/prod-visitor-A/issues/other-issue/evidence/original.jpg",
    });
    expect(crossIssue.ok).toBe(false);
    expect(h.calls.downloadPaths).toEqual([]);

    const own = await storage.resolvePhotoEvidenceDownloadUrl({
      issueId: "issue-photo-4",
      storagePath: "visitors/prod-visitor-A/issues/issue-photo-4/evidence/original.jpg",
    });
    expect(own.ok).toBe(true);
    expect(h.calls.downloadPaths).toEqual([
      "visitors/prod-visitor-A/issues/issue-photo-4/evidence/original.jpg",
    ]);
  });

  it("links an uploaded original to its issue with a photo audit, and recovers after reload", async () => {
    const { persistence, storage } = await readyProduction();
    const issueId = "issue-photo-5";
    const issue = baseIssue(issueId, {
      imageProvenance: "user_upload",
      syntheticFixtureId: null,
      userImageFileName: "site.png",
      userImageMimeType: "image/png",
      photoEvidenceStatus: "pending",
    });
    await persistence.saveConfirmedOpenIssue(issue, createdAudit(issueId));

    const linked = await persistence.persistConfirmedIssuePhotoEvidence({
      issue,
      sessionBytes: PNG_BYTES,
    });
    expect(linked.uploadAttempted).toBe(true);
    expect(linked.issue.photoEvidenceStatus).toBe("ready");
    const path = `visitors/prod-visitor-A/issues/${issueId}/evidence/original.png`;
    const stored = h.store.get(`visitors/prod-visitor-A/issues/${issueId}`);
    expect(stored?.photoStoragePath).toBe(path);
    expect(stored?.photoBoundIssueId).toBe(issueId);
    expect(stored?.photoByteLength).toBe(PNG_BYTES.byteLength);
    const photoAuditId = stored?.lastAuditEventId as string;
    expect(
      h.store.get(`visitors/prod-visitor-A/issues/${issueId}/audit/${photoAuditId}`)?.type,
    ).toBe("photo_evidence_updated");

    // Simulated reload: fresh modules, same Anonymous UID, same backing store.
    stubProductionEnv();
    const reloaded = await loadModules();
    reloaded.persistence.initializeIssuePersistence(fakeApp());
    const again = await reloaded.persistence.loadStoredIssueById(issueId);
    expect(again?.photoStoragePath).toBe(path);
    const url = await reloaded.storage.resolvePhotoEvidenceDownloadUrl({
      issueId,
      storagePath: path,
    });
    expect(url.ok).toBe(true);
    expect(h.calls.connectStorageEmulator).toBe(0);
    void storage;
  });

  it("records upload_failed honestly when Storage denies the original", async () => {
    const { persistence } = await readyProduction();
    const issueId = "issue-photo-6";
    const issue = baseIssue(issueId, {
      imageProvenance: "user_upload",
      syntheticFixtureId: null,
      userImageFileName: "site.jpg",
      userImageMimeType: "image/jpeg",
      photoEvidenceStatus: "pending",
    });
    await persistence.saveConfirmedOpenIssue(issue, createdAudit(issueId));
    h.ctl.uploadError = new Error("storage/unauthorized");

    const result = await persistence.persistConfirmedIssuePhotoEvidence({
      issue,
      sessionBytes: JPEG_BYTES,
    });
    expect(result.issue.photoEvidenceStatus).toBe("upload_failed");
    expect(result.issue.photoStoragePath).toBeNull();
    expect(h.store.get(`visitors/prod-visitor-A/issues/${issueId}`)?.photoEvidenceStatus).toBe(
      "upload_failed",
    );
  });
});

describe("GATE 5.5E-A DEV modes remain intact", () => {
  it("visitor-emulator Storage still connects only to the isolated emulator in DEV", async () => {
    vi.stubEnv("PROD", false);
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_STORAGE_EMULATOR_HOST", "");
    vi.stubEnv("VITE_STORAGE_EMULATOR_PORT", "");
    vi.resetModules();
    const storage = await import("./photo-storage");
    const init = storage.initializePhotoStorage({
      app: fakeApp("demo-fieldproof-judge-integration"),
      requireVisitorAuth: false,
    });
    expect(init.ok).toBe(true);
    expect(h.calls.connectStorageEmulator).toBe(1);
    expect(storage.getPhotoStorageStatus().usingEmulator).toBe(true);
  });

  it("legacy (non-production) persistence never selects the production visitor guard", async () => {
    vi.stubEnv("PROD", false);
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_PERSISTENCE_MODE", "legacy");
    vi.stubEnv("VITE_USE_FIRESTORE_EMULATOR", "true");
    vi.resetModules();
    const persistence = await import("./issue-persistence");
    // Node has no window: legacy refuses to connect (no localhost) — fail closed.
    const status = persistence.initializeIssuePersistence(fakeApp("fieldproof-hybrid-test"));
    expect(persistence.isProductionVisitorPersistence()).toBe(false);
    expect(persistence.getPersistenceMode()).toBe("legacy");
    expect(status.usingEmulator).toBe(false);
    expect(() => persistence.assertPersistenceAccessAllowed()).toThrow(/emulator/i);
  });
});
