import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PRODUCTION_PROJECT_ID,
  assertProductionProjectId,
  evaluateReleaseBundleSignals,
  isEmulatorExplicitlyEnabled,
  validateFirebaseJsonForHosting,
  validateProductionBuildEnv,
} from "./production-config";
import { resolvePersistenceRuntime } from "./persistence-mode";

const validProdEnv = {
  VITE_FIREBASE_API_KEY: "public-web-api-key",
  VITE_FIREBASE_AUTH_DOMAIN: "fieldproof-hybrid.firebaseapp.com",
  VITE_FIREBASE_PROJECT_ID: PRODUCTION_PROJECT_ID,
  VITE_FIREBASE_STORAGE_BUCKET: "fieldproof-hybrid.appspot.com",
  VITE_FIREBASE_MESSAGING_SENDER_ID: "123456789012",
  VITE_FIREBASE_APP_ID: "1:123456789012:web:abcdef",
  VITE_RECAPTCHA_ENTERPRISE_SITE_KEY: "public-recaptcha-site-key",
  VITE_PERSISTENCE_MODE: "visitor",
  VITE_USE_FIRESTORE_EMULATOR: "false",
  VITE_E2E_TEST_PROPOSAL: "false",
};

describe("GATE 5.1 production configuration", () => {
  it("accepts a valid production visitor env", () => {
    const result = validateProductionBuildEnv(validProdEnv);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.persistenceMode).toBe("visitor");
    expect(result.projectId).toBe(PRODUCTION_PROJECT_ID);
  });

  it("rejects legacy mode, emulators, demo projects, and E2E proposals", () => {
    expect(
      validateProductionBuildEnv({
        ...validProdEnv,
        VITE_PERSISTENCE_MODE: "legacy",
      }).ok,
    ).toBe(false);

    expect(
      validateProductionBuildEnv({
        ...validProdEnv,
        VITE_USE_FIRESTORE_EMULATOR: "true",
      }).ok,
    ).toBe(false);

    expect(
      validateProductionBuildEnv({
        ...validProdEnv,
        VITE_FIREBASE_PROJECT_ID: "demo-fieldproof-judge-integration",
      }).ok,
    ).toBe(false);

    expect(
      validateProductionBuildEnv({
        ...validProdEnv,
        VITE_FIRESTORE_EMULATOR_HOST: "127.0.0.1",
      }).ok,
    ).toBe(false);

    expect(
      validateProductionBuildEnv({
        ...validProdEnv,
        VITE_E2E_TEST_PROPOSAL: "true",
      }).ok,
    ).toBe(false);
  });

  it("assertProductionProjectId fails closed for non-production ids", () => {
    expect(() => assertProductionProjectId(PRODUCTION_PROJECT_ID)).not.toThrow();
    expect(() => assertProductionProjectId("demo-x")).toThrow(/demo-/);
    expect(() => assertProductionProjectId("other-project")).toThrow(
      /fieldproof-hybrid/,
    );
  });

  it("resolves production-visitor runtime only for valid PROD env", () => {
    const runtime = resolvePersistenceRuntime({
      productionBuild: true,
      mode: "visitor",
      env: validProdEnv,
    });
    expect(runtime).toEqual({ kind: "production-visitor", mode: "visitor" });

    expect(() =>
      resolvePersistenceRuntime({
        productionBuild: true,
        mode: "legacy",
        env: { ...validProdEnv, VITE_PERSISTENCE_MODE: "legacy" },
      }),
    ).toThrow(/visitor/);
  });

  it("keeps DEV visitor on emulator runtime", () => {
    const runtime = resolvePersistenceRuntime({
      productionBuild: false,
      mode: "visitor",
      env: {
        VITE_PERSISTENCE_MODE: "visitor",
        VITE_USE_FIRESTORE_EMULATOR: "true",
      },
    });
    expect(runtime.kind).toBe("visitor-emulator");
  });

  it("firebase.json targets dist SPA rewrite and the deployable rules files", () => {
    const raw = JSON.parse(
      readFileSync(resolve(process.cwd(), "firebase.json"), "utf8"),
    );
    const result = validateFirebaseJsonForHosting(raw);
    expect(result.ok).toBe(true);
    expect(raw.firestore.rules).toBe("firestore.rules");
    expect(raw.storage.rules).toBe("storage.rules");
    expect(raw.hosting.public).toBe("dist");
    expect(raw.emulators).toBeUndefined();
  });

  it('treats VITE_USE_FIRESTORE_EMULATOR="false" as disabled (not truthy)', () => {
    expect(isEmulatorExplicitlyEnabled({ VITE_USE_FIRESTORE_EMULATOR: "false" })).toBe(
      false,
    );
    expect(isEmulatorExplicitlyEnabled({ VITE_USE_FIRESTORE_EMULATOR: "0" })).toBe(
      false,
    );
    expect(isEmulatorExplicitlyEnabled({ VITE_USE_FIRESTORE_EMULATOR: "true" })).toBe(
      true,
    );
    expect(isEmulatorExplicitlyEnabled({ VITE_USE_FIRESTORE_EMULATOR: "" })).toBe(
      true,
    );
  });

  it("flags enabled DEV contamination in release bundle signals", () => {
    const contaminated = evaluateReleaseBundleSignals(`
      {"VITE_PERSISTENCE_MODE":"legacy","VITE_USE_FIRESTORE_EMULATOR":"true","VITE_E2E_TEST_PROPOSAL":"true","VITE_JUDGE_PROJECT_ID":"demo-x","VITE_FIRESTORE_EMULATOR_HOST":"127.0.0.1"}
      FIREBASE_APPCHECK_DEBUG_TOKEN=true
    `);
    expect(contaminated.ok).toBe(false);
    expect(contaminated.errors.join(" ")).toMatch(/legacy|emulator|E2E|demo-|DEBUG|host/i);

    const clean = evaluateReleaseBundleSignals(`
      fieldproof-hybrid
      {"VITE_PERSISTENCE_MODE":"visitor","VITE_USE_FIRESTORE_EMULATOR":"false","VITE_E2E_TEST_PROPOSAL":"false","VITE_FIRESTORE_EMULATOR_HOST":""}
      GATE 5.5E refused production persistence: Anonymous Auth is required.
      connectFirestoreEmulator
    `);
    expect(clean.ok).toBe(true);
    expect(clean.warnings.some((w) => /emulator connector/i.test(w))).toBe(true);
  });
});

describe("GATE 5.5E-A release configuration guards", () => {
  it("rejects any non-empty Storage emulator host or port in production env", () => {
    for (const extra of [
      { VITE_STORAGE_EMULATOR_HOST: "127.0.0.1" },
      { VITE_STORAGE_EMULATOR_PORT: "9199" },
    ]) {
      const result = validateProductionBuildEnv({ ...validProdEnv, ...extra });
      expect(result.ok, JSON.stringify(extra)).toBe(false);
      expect(result.errors.join(" ")).toMatch(/Storage emulator/);
    }
    const cleared = validateProductionBuildEnv({
      ...validProdEnv,
      VITE_STORAGE_EMULATOR_HOST: "",
      VITE_STORAGE_EMULATOR_PORT: "",
    });
    expect(cleared.ok).toBe(true);
  });

  it("still rejects debug/test contamination alongside Storage settings", () => {
    const result = validateProductionBuildEnv({
      ...validProdEnv,
      VITE_E2E_TEST_PROPOSAL: "true",
      VITE_JUDGE_PROJECT_ID: "demo-fieldproof-judge-integration",
      VITE_STORAGE_EMULATOR_HOST: "localhost",
    });
    expect(result.ok).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(2);
  });

  it("flags inlined Storage emulator values in a release bundle", () => {
    const contaminated = evaluateReleaseBundleSignals(`
      fieldproof-hybrid
      {"VITE_STORAGE_EMULATOR_HOST":"127.0.0.1","VITE_STORAGE_EMULATOR_PORT":"9199"}
    `);
    expect(contaminated.ok).toBe(false);
    expect(contaminated.errors.join(" ")).toMatch(/Storage emulator/);

    const cleared = evaluateReleaseBundleSignals(`
      fieldproof-hybrid
      {"VITE_STORAGE_EMULATOR_HOST":"","VITE_STORAGE_EMULATOR_PORT":""}
      GATE 5.5E refused production persistence
    `);
    expect(cleared.ok).toBe(true);
  });

  it("release build script and committed .env.production clear Storage emulator settings", () => {
    const script = readFileSync(
      resolve(import.meta.dirname, "..", "scripts", "build-production-release.mjs"),
      "utf8",
    );
    expect(script).toMatch(/VITE_STORAGE_EMULATOR_HOST:\s*""/);
    expect(script).toMatch(/VITE_STORAGE_EMULATOR_PORT:\s*""/);
    const envProd = readFileSync(resolve(import.meta.dirname, "..", ".env.production"), "utf8");
    expect(envProd).toMatch(/^VITE_STORAGE_EMULATOR_HOST=$/m);
    expect(envProd).toMatch(/^VITE_STORAGE_EMULATOR_PORT=$/m);
  });
});

describe("GATE 5.5E-A minified bundle detection", () => {
  it("detects contamination when Vite minification emits unquoted env keys", () => {
    for (const inline of [
      'VITE_USE_FIRESTORE_EMULATOR:"true"',
      'VITE_PERSISTENCE_MODE:"legacy"',
      'VITE_E2E_TEST_PROPOSAL:"true"',
      'VITE_JUDGE_PROJECT_ID:"demo-fieldproof-judge-integration"',
      'VITE_FIRESTORE_EMULATOR_HOST:"127.0.0.1"',
      'VITE_AUTH_EMULATOR_HOST:"127.0.0.1"',
      'VITE_STORAGE_EMULATOR_HOST:"127.0.0.1"',
      'VITE_STORAGE_EMULATOR_PORT:"9199"',
    ]) {
      const result = evaluateReleaseBundleSignals(`fieldproof-hybrid {${inline}}`);
      expect(result.ok, inline).toBe(false);
    }
    const clean = evaluateReleaseBundleSignals(
      'fieldproof-hybrid {VITE_PERSISTENCE_MODE:"visitor",VITE_USE_FIRESTORE_EMULATOR:"false",VITE_E2E_TEST_PROPOSAL:"false",VITE_FIRESTORE_EMULATOR_HOST:"",VITE_AUTH_EMULATOR_HOST:"",VITE_STORAGE_EMULATOR_HOST:"",VITE_STORAGE_EMULATOR_PORT:"",VITE_JUDGE_PROJECT_ID:""} GATE 5.5E refused production persistence',
    );
    expect(clean.ok).toBe(true);
  });
});
