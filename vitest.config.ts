import { configDefaults, defineConfig } from "vitest/config";

const skirmish = "packages/testing/src/opponent.test.ts";

export default defineConfig({
  test: {
    environment: "node",
    projects: [
      {
        test: {
          name: "unit",
          include: ["packages/**/*.test.ts", "tests/unit/**/*.test.ts"],
          exclude: [...configDefaults.exclude, skirmish],
          testTimeout: 5000,
        },
      },
      {
        test: {
          name: "skirmish",
          include: [skirmish],
          // Functional full-match scenarios have a tick bound, not a CPU target.
          testTimeout: 30000,
        },
      },
    ],
  },
});
