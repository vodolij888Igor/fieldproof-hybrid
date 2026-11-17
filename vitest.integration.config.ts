import { defineConfig } from "vitest/config";

/**
 * Isolated Firestore Emulator integration suite (GATE 4.7b).
 * Requires FIELDPROOF_TEST_EMULATOR_HOST/PORT pointing at the test emulator
 * (default 127.0.0.1:8081) — never the founder/dev instance on :8080.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/integration/**/*.emulator.test.ts"],
    exclude: [
      "src/integration/judge-visitor.emulator.test.ts",
      "node_modules/**",
    ],
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
