import { defineConfig } from "vitest/config";

/**
 * GATE 5.4C — Storage Security Rules unit tests.
 * Requires Storage emulator on 127.0.0.1:9199 with storage.judge.rules.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/rules/storage.judge.rules.test.ts"],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
