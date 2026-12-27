import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_CI_UI_SCREENSHOT_SPECS,
  NON_FEATURE_BROWSER_SPECS,
  listAvailableBrowserSpecs,
  resolveBrowserTestScope,
  resolveCiScopedSpecs,
} from "./test-scope.mjs";

test("docs, scripts, and unit/harness-only changes schedule zero browser suites", () => {
  const plan = resolveBrowserTestScope([
    "docs/ui-design-system.md",
    "README.md",
    "packages/testing/src/harness/world-invariants.ts",
    "tests/unit/almanac-and-save-parity.test.ts",
    "scripts/ci/verify-candidate-plan.mjs",
  ]);
  assert.deepEqual(plan, {
    featureSpecs: [],
    runHudSuite: false,
    runProductionSmoke: false,
    recommendFullMatch: false,
    recommendedCommands: [],
  });
});

test("maps simulation systems and content units to matching feature specs while excluding testIgnore specs", () => {
  const pontoonPlan = resolveBrowserTestScope([
    "packages/simulation/src/systems/pontoons.ts",
    "packages/content/src/units/sniper-tower.ts",
  ]);
  assert.equal(pontoonPlan.runProductionSmoke, true);
  assert.equal(pontoonPlan.runHudSuite, false);
  assert.ok(
    pontoonPlan.featureSpecs.includes(
      "tests/browser/pontoon-bridgelayer.spec.ts",
    ),
  );
  assert.ok(
    pontoonPlan.featureSpecs.includes("tests/browser/sniper-tower.spec.ts"),
  );

  // Smoke system maps to smoke-screen.spec.ts, never ignored smoke.spec.ts
  const smokePlan = resolveBrowserTestScope([
    "packages/simulation/src/systems/smoke.ts",
  ]);
  assert.ok(
    smokePlan.featureSpecs.includes("tests/browser/smoke-screen.spec.ts"),
  );
  for (const specPath of smokePlan.featureSpecs) {
    const base = specPath.replace("tests/browser/", "");
    assert.equal(NON_FEATURE_BROWSER_SPECS.has(base), false);
  }
});

test("UI and stylesheet changes trigger HUD verification alongside targeted UI feature specs", () => {
  const uiPlan = resolveBrowserTestScope([
    "apps/web/src/ui/almanac-data.ts",
    "apps/web/src/styles/base.css",
  ]);
  assert.equal(uiPlan.runHudSuite, true);
  assert.equal(uiPlan.runProductionSmoke, true);
  assert.ok(
    uiPlan.featureSpecs.includes("tests/browser/almanac-loading.spec.ts"),
  );
  assert.ok(uiPlan.recommendedCommands.includes("pnpm test:browser:hud"));
  assert.ok(uiPlan.recommendedCommands.includes("pnpm test:production"));
});

test("enforces maxFeatureSpecs cap (<= 4 by default), direct spec priority, and step.ts escalation", () => {
  const allSpecs = listAvailableBrowserSpecs();
  assert.ok(allSpecs.length >= 150);

  const broadPlan = resolveBrowserTestScope([
    "tests/browser/tunnels.spec.ts",
    "packages/simulation/src/step.ts",
    "packages/content/src/units/aircraft.ts",
    "packages/content/src/units/bulldozer.ts",
    "packages/content/src/units/cryo-trooper.ts",
    "packages/content/src/units/grenadier.ts",
    "packages/content/src/units/iron-dome.ts",
    "packages/content/src/units/repair-depot.ts",
  ]);

  assert.equal(broadPlan.featureSpecs.length, 4);
  // Direct browser spec edit always takes top slot #1
  assert.equal(broadPlan.featureSpecs[0], "tests/browser/tunnels.spec.ts");
  assert.equal(broadPlan.recommendFullMatch, true);
  assert.ok(broadPlan.recommendedCommands.includes("pnpm test:match"));
});

test("validates inputs strictly and ignores parent-traversal path segments", () => {
  assert.throws(
    () => resolveBrowserTestScope("not-an-array"),
    /changedPaths must be an array/,
  );
  assert.throws(
    () => resolveBrowserTestScope([], { maxFeatureSpecs: 0 }),
    /maxFeatureSpecs must be an integer between 1 and 12/,
  );
  const traversalPlan = resolveBrowserTestScope([
    "../outside/secret.ts",
    "apps/web/../../etc/passwd",
  ]);
  assert.deepEqual(traversalPlan.featureSpecs, []);
  assert.equal(traversalPlan.runProductionSmoke, false);
});

test("resolveCiScopedSpecs caps PR CI specs to 2 and excludes specs already run in ui-screenshots", () => {
  const settingsSpecs = resolveCiScopedSpecs([
    "apps/web/src/ui/settings-dialog.ts",
    "tests/browser/main-menu-fit.spec.ts",
    "packages/simulation/src/systems/pontoons.ts",
    "packages/simulation/src/systems/smoke.ts",
  ]);
  assert.equal(settingsSpecs.length, 2);
  for (const spec of settingsSpecs) {
    assert.equal(DEFAULT_CI_UI_SCREENSHOT_SPECS.has(spec), false);
    assert.match(spec, /^tests\/browser\/[a-z0-9-]+\.spec\.ts$/);
  }
  assert.ok(
    settingsSpecs.includes("tests/browser/settings-arrow-keys.spec.ts") ||
      settingsSpecs.includes("tests/browser/pontoon-bridgelayer.spec.ts"),
  );

  const modeSpecs = resolveCiScopedSpecs([
    "apps/web/src/input/targeting.ts",
    "apps/web/src/ui/more-orders.ts",
  ]);
  assert.equal(modeSpecs[0], "tests/browser/hud-geometry-and-modes.spec.ts");
});
