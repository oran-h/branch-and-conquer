import assert from "node:assert/strict";
import { test } from "node:test";
import { hasUiRelevantChanges, isUiRelevantPath } from "./ui-changes.mjs";

test("detects UI and gameplay paths while skipping docs and CI-only changes", () => {
  assert.equal(isUiRelevantPath("apps/web/src/ui/main-menu.ts"), true);
  assert.equal(isUiRelevantPath("packages/simulation/src/index.ts"), true);
  assert.equal(isUiRelevantPath("tests/browser/dialog-layout.spec.ts"), true);
  assert.equal(isUiRelevantPath("playwright.production.config.ts"), true);

  assert.equal(isUiRelevantPath("docs/merge-lane.md"), false);
  assert.equal(isUiRelevantPath("scripts/ci/merge-lane.mjs"), false);
  assert.equal(isUiRelevantPath(".github/workflows/ci.yml"), false);
  assert.equal(
    isUiRelevantPath("packages/testing/src/mirror-symmetry.test.ts"),
    false,
  );

  assert.equal(
    hasUiRelevantChanges(["docs/release-process.md", "scripts/ci/freeze.mjs"]),
    false,
  );
  assert.equal(
    hasUiRelevantChanges([
      "docs/release-process.md",
      "apps/web/src/styles/base.css",
    ]),
    true,
  );
});
