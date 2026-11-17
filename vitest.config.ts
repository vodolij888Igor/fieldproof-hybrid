import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Live emulator integration suites run via vitest.integration.config.ts only.
    exclude: ["src/integration/**", "node_modules/**"],
  },
});
