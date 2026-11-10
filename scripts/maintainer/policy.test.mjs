import { test } from "node:test";
import assert from "node:assert/strict";
import { instructorChanges } from "./policy.mjs";

test("ordinary game changes remain open, while maintainer controls need instructor review", () => {
  assert.deepEqual(
    instructorChanges([
      { filename: "apps/web/src/ui/new-panel.ts" },
      { filename: "packages/content/src/maps/new-map.ts" },
      { filename: "tests/browser/feature.spec.ts" },
    ]),
    [],
  );
  assert.deepEqual(
    instructorChanges([
      { filename: ".github/workflows/ci.yml" },
      { filename: "package.json" },
      {
        filename: "renamed.mjs",
        previous_filename: "scripts/maintainer/gate.mjs",
      },
    ]),
    [".github/workflows/ci.yml", "package.json", "renamed.mjs"],
  );
});
