import { test } from "node:test";
import assert from "node:assert/strict";
import { staticPublisherConfig } from "./publisher-config.mjs";
const config = {
  name: "branch-and-conquer",
  compatibility_date: "2026-11-09",
  workers_dev: true,
  assets: { directory: "./apps/web/dist" },
};
test("JSONC comments and trailing commas remain valid without evaluating host build hooks", () => {
  assert.deepEqual(
    staticPublisherConfig(
      '{ "name":"branch-and-conquer", /* comment */ "compatibility_date":"2026-11-09", "workers_dev":true, "assets":{"directory":"./apps/web/dist", // comment\n}, }',
    ),
    config,
  );
  for (const extra of [
    { main: "src/worker.ts" },
    { build: { command: "run-untrusted-code" } },
    { env: { production: { name: "other-worker" } } },
    { name: "other-worker" },
    { routes: ["other.example/*"] },
  ])
    assert.throws(
      () => staticPublisherConfig(JSON.stringify({ ...config, ...extra })),
      /existing static game/,
    );
});
