import { availableParallelism } from "node:os";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // Keep heavy parallel simulation runs from fighting over high core counts
    // on Windows while leaving 2-core CI runners unchanged (#737).
    maxWorkers: Math.min(4, availableParallelism()),
    // Double the finite Vitest teardown/hook defaults as well as case limits.
    teardownTimeout: 20000,
    projects: [
      {
        test: {
          name: "web",
          include: ["tests/unit/**/*.test.ts"],
          exclude: configDefaults.exclude,
          testTimeout: 10000,
          hookTimeout: 20000,
          expect: { poll: { timeout: 2000 } },
        },
      },
      {
        test: {
          name: "sim",
          include: ["packages/**/*.test.ts"],
          exclude: configDefaults.exclude,
          isolate: false,
          testTimeout: 10000,
          hookTimeout: 20000,
          expect: { poll: { timeout: 2000 } },
        },
      },
    ],
  },
});
