import { configDefaults, defineConfig } from "vitest/config";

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
          exclude: configDefaults.exclude,
          testTimeout: 10000,
          hookTimeout: 20000,
          expect: { poll: { timeout: 2000 } },
        },
      },
    ],
  },
});
