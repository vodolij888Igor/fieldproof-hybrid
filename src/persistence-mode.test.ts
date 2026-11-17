import { describe, expect, it } from "vitest";
import {
  FOUNDER_FIRESTORE_PORT,
  JUDGE_FIRESTORE_PORT_DEFAULT,
  assertVisitorFirestorePortAllowed,
  resolvePersistenceMode,
  resolveVisitorEmulatorEndpoints,
  visitorIssuePath,
} from "./persistence-mode";

describe("GATE 4.8c persistence mode", () => {
  it("defaults to legacy and accepts visitor aliases", () => {
    expect(resolvePersistenceMode("")).toBe("legacy");
    expect(resolvePersistenceMode("legacy")).toBe("legacy");
    expect(resolvePersistenceMode("visitor")).toBe("visitor");
    expect(resolvePersistenceMode("judge")).toBe("visitor");
  });

  it("rejects founder Firestore port for visitor mode", () => {
    expect(() => assertVisitorFirestorePortAllowed(FOUNDER_FIRESTORE_PORT)).toThrow(
      /founder\/dev emulator/,
    );
    expect(() =>
      assertVisitorFirestorePortAllowed(JUDGE_FIRESTORE_PORT_DEFAULT),
    ).not.toThrow();
  });

  it("resolves demo judge endpoints and visitor paths", () => {
    const endpoints = resolveVisitorEmulatorEndpoints({
      VITE_FIRESTORE_EMULATOR_HOST: "127.0.0.1",
      VITE_FIRESTORE_EMULATOR_PORT: "8083",
      VITE_AUTH_EMULATOR_HOST: "127.0.0.1",
      VITE_AUTH_EMULATOR_PORT: "9098",
      VITE_JUDGE_PROJECT_ID: "demo-fieldproof-judge-integration",
    });
    expect(endpoints.projectId).toBe("demo-fieldproof-judge-integration");
    expect(endpoints.firestorePort).toBe(8083);
    expect(endpoints.authPort).toBe(9098);
    expect(visitorIssuePath("uid-a", "issue-1")).toBe(
      "visitors/uid-a/issues/issue-1",
    );
  });

  it("rejects non-demo project ids in visitor mode", () => {
    expect(() =>
      resolveVisitorEmulatorEndpoints({
        VITE_JUDGE_PROJECT_ID: "fieldproof-hybrid",
      }),
    ).toThrow(/demo-/);
  });
});
