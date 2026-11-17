import { defineConfig } from "vitest/config";

/**
 * GATE 4.8b — Firestore Security Rules unit tests.
 * Requires isolated emulator on 127.0.0.1:8082 loading firestore.judge.rules.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/rules/**/*.rules.test.ts"],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
