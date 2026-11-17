import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Live emulator / rules suites use dedicated configs + ports.
    exclude: [
      "src/integration/**",
      "src/rules/**",
      "node_modules/**",
    ],
  },
});
