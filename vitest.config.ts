import { configDefaults, defineConfig } from "vitest/config";

const skirmish = "packages/testing/src/opponent.test.ts";

export default defineConfig({
  test: {
    environment: "node",
    // Double the finite Vitest teardown/hook defaults as well as case limits.
    teardownTimeout: 20000,
    projects: [
      {
        test: {
          name: "unit",
          include: ["packages/**/*.test.ts", "tests/unit/**/*.test.ts"],
          exclude: [...configDefaults.exclude, skirmish],
          testTimeout: 10000,
          hookTimeout: 20000,
          expect: { poll: { timeout: 2000 } },
        },
      },
      {
        test: {
          name: "skirmish",
          include: [skirmish],
          // Functional full-match scenarios have a tick bound, not a CPU target.
          testTimeout: 60000,
          hookTimeout: 20000,
          expect: { poll: { timeout: 2000 } },
        },
      },
    ],
  },
});
