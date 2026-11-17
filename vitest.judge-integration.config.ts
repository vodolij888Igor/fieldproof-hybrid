import { defineConfig } from "vitest/config";

/**
 * GATE 4.8c — real Client SDK Auth + Firestore against isolated judge emulators.
 * Ports: Firestore 8083, Auth 9098. Never founder :8080.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/integration/judge-visitor.emulator.test.ts"],
    fileParallelism: false,
    testTimeout: 90_000,
    hookTimeout: 90_000,
    env: {
      VITE_PERSISTENCE_MODE: "visitor",
      VITE_USE_FIRESTORE_EMULATOR: "true",
      VITE_FIRESTORE_EMULATOR_HOST: "127.0.0.1",
      VITE_FIRESTORE_EMULATOR_PORT: "8083",
      VITE_AUTH_EMULATOR_HOST: "127.0.0.1",
      VITE_AUTH_EMULATOR_PORT: "9098",
      VITE_JUDGE_PROJECT_ID: "demo-fieldproof-judge-integration",
    },
  },
});
