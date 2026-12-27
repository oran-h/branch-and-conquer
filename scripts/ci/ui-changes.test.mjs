import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildUiFilterOutputs,
  hasUiRelevantChanges,
  isUiRelevantPath,
} from "./ui-changes.mjs";

test("isUiRelevantPath and hasUiRelevantChanges distinguish docs/CI from game and UI files", () => {
  assert.equal(isUiRelevantPath("docs/architecture.md"), false);
  assert.equal(isUiRelevantPath(".github/workflows/ci.yml"), false);
  assert.equal(isUiRelevantPath("apps/web/src/ui/almanac-data.ts"), true);
  assert.equal(
    isUiRelevantPath("packages/simulation/src/systems/pontoons.ts"),
    true,
  );
  assert.equal(
    hasUiRelevantChanges(["README.md", "scripts/ci/guard.mjs"]),
    false,
  );
  assert.equal(
    hasUiRelevantChanges(["README.md", "tests/browser/smoke-screen.spec.ts"]),
    true,
  );
});

test("buildUiFilterOutputs emits bounded non-duplicate scopedSpecs only when runUiScreenshots is true", () => {
  const docsOnly = buildUiFilterOutputs([
    "docs/testing.md",
    "scripts/ci/verify-candidate.mjs",
  ]);
  assert.deepEqual(docsOnly, {
    changedFiles: 2,
    runUiScreenshots: false,
    scopedSpecs: [],
  });

  const pontoonAndDialog = buildUiFilterOutputs([
    "packages/simulation/src/systems/pontoons.ts",
    "tests/browser/dialog-layout.spec.ts",
  ]);
  assert.equal(pontoonAndDialog.runUiScreenshots, true);
  assert.deepEqual(pontoonAndDialog.scopedSpecs, [
    "tests/browser/pontoon-bridgelayer.spec.ts",
    "tests/browser/hud-geometry-and-modes.spec.ts",
  ]);
});
