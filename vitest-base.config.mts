import { defineConfig } from "vitest/config";

// Merged into the configuration Angular's unit-test builder makes
// (`runnerConfig` in angular.json).
export default defineConfig({
  test: {
    // Run by Vitest in Node, before the (bundled) src/test-setup.ts.
    setupFiles: ["src/test-setup.node.ts"],
    // Some geometry specs (simulating, routing reliefs) take seconds.
    testTimeout: 30_000,
  },
});
