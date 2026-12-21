import { test } from "node:test";
import assert from "node:assert/strict";
import {
  controlChanges,
  requirementsFor,
  maintenanceOnly,
  browserTiming,
} from "./policy.mjs";

test("ordinary game changes remain open, while maintainer controls need an additional control review", () => {
  assert.deepEqual(
    controlChanges([
      { filename: "apps/web/src/ui/new-panel.ts" },
      { filename: "packages/content/src/maps/new-map.ts" },
      { filename: "tests/browser/feature.spec.ts" },
    ]),
    [],
  );
  assert.deepEqual(
    controlChanges([
      { filename: ".github/workflows/ci.yml" },
      { filename: ".agents/skills/bac-simulation/SKILL.md" },
      { filename: "package.json" },
      { filename: "scripts/ci/merge-lane.mjs" },
      { filename: "scripts/kb/validate-skills.mjs" },
      { filename: "scripts/vercel-cd.mjs" },
      { filename: "scripts/verify-live.mjs" },
      {
        filename: "renamed.mjs",
        previous_filename: "scripts/maintainer/gate.mjs",
      },
    ]),
    [
      ".agents/skills/bac-simulation/SKILL.md",
      ".github/workflows/ci.yml",
      "package.json",
      "scripts/ci/merge-lane.mjs",
      "scripts/kb/validate-skills.mjs",
      "scripts/maintainer/gate.mjs",
      "scripts/vercel-cd.mjs",
      "scripts/verify-live.mjs",
    ],
  );
});

test("gameplay, new modules, shared contracts, and test/build configuration require a complete match", () => {
  for (const filename of [
    "packages/simulation/src/new-system.ts",
    "packages/content/src/maps/new-map.ts",
    "packages/shared/src/state.ts",
    "packages/computer-ai/src/index.ts",
    "apps/web/src/input/BattlefieldInput.ts",
    "tests/browser/full-match.spec.ts",
    "apps/web/vite.config.ts",
    "packages/simulation/package.json",
    "playwright.production.config.ts",
    "pnpm-lock.yaml",
  ])
    assert.ok(
      requirementsFor([{ filename }]).commands.includes("pnpm test:match"),
      filename,
    );
  for (const filename of [
    "README.md",
    "apps/web/src/styles/header.css",
    "docs/getting-started.md",
  ])
    assert.equal(requirementsFor([{ filename }]).fullMatch, false, filename);
  assert.equal(
    requirementsFor([
      {
        filename: "docs/moved.txt",
        previous_filename: "packages/simulation/src/combat.ts",
      },
    ]).fullMatch,
    true,
  );
});
test("workspace manifests and configuration require additional control review without stopping autonomous maintenance", () => {
  for (const filename of [
    "apps/web/package.json",
    "packages/simulation/package.json",
    "apps/web/vite.config.ts",
    "new/package.json",
    "new/tsconfig.build.json",
    "new/wrangler.toml",
    "vercel.json",
  ])
    assert.deepEqual(controlChanges([{ filename }]), [filename]);
  assert.equal(
    maintenanceOnly([
      { filename: "scripts/maintainer/recovery.mjs" },
      { filename: "docs/testing.md" },
    ]),
    true,
  );
  assert.equal(
    maintenanceOnly([{ filename: "apps/web/src/new-feature.ts" }]),
    false,
  );
  assert.equal(maintenanceOnly([]), false);
});

test("renderer startup maintenance stays narrow and retains all verification", () => {
  for (const filename of [
    "apps/web/src/main.ts",
    "apps/web/src/game/create-renderer.ts",
    "apps/web/src/game/renderer-support.ts",
  ]) {
    const files = [{ filename }];
    assert.deepEqual(controlChanges(files), [filename]);
    assert.equal(maintenanceOnly(files), true);
    assert.equal(requirementsFor(files).fullMatch, true);
    assert.ok(requirementsFor(files).commands.includes("pnpm test:match"));
  }
  for (const filename of [
    "apps/web/src/game/BattleScene.ts",
    "apps/web/src/game/MatchLoop.ts",
    "apps/web/src/ui/SelectionPanel.ts",
    "packages/simulation/src/systems/mines.ts",
  ])
    assert.equal(maintenanceOnly([{ filename }]), false);
  assert.equal(
    maintenanceOnly([
      {
        filename: "apps/web/src/game/renderer-support.ts",
        previous_filename: "packages/simulation/src/systems/mines.ts",
      },
    ]),
    false,
  );
  assert.equal(
    maintenanceOnly([
      { filename: "apps/web/src/game/create-renderer.ts" },
      { filename: "apps/web/src/input/BattlefieldInput.ts" },
    ]),
    false,
  );
});

test("complete-match helper changes retain control review and a real match even when renamed", () => {
  for (const filename of [
    "tests/browser/match-controls.ts",
    "tests/browser/match-controls.spec.ts",
  ]) {
    for (const files of [
      [{ filename }],
      [
        {
          filename: "tests/browser/renamed-helper.ts",
          previous_filename: filename,
        },
      ],
    ]) {
      assert.deepEqual(controlChanges(files), [filename]);
      assert.equal(requirementsFor(files).fullMatch, true);
      assert.ok(requirementsFor(files).commands.includes("pnpm test:match"));
    }
  }
});

test("the combined required browser budget fails closed on absent, duplicate, invalid or excessive timings", () => {
  const checks = ["pnpm test:production", "pnpm test:match"].map((command) => ({
    command,
    exitCode: 0,
    seconds: 300,
  }));
  assert.equal(browserTiming(checks, true).seconds, 600);
  assert.throws(
    () =>
      browserTiming([{ ...checks[0], seconds: 301 }, ...checks.slice(1)], true),
    /budget/,
  );
  assert.throws(() => browserTiming(checks.slice(0, 1), true), /Missing/);
  assert.throws(() => browserTiming([...checks, checks[0]], true), /Missing/);
  for (const seconds of [NaN, Infinity, -1, undefined])
    assert.throws(
      () =>
        browserTiming([{ ...checks[0], seconds }, ...checks.slice(1)], true),
      /invalid/,
    );
});

// The maintainer requested test-deadline maintenance, including this explicit case.
test("named full-skirmish test maintenance needs control review and a complete match", () => {
  for (const path of [
    "packages/testing/src/opponent.test.ts",
    "packages/testing/src/supply-drops.test.ts",
  ]) {
    assert.deepEqual(controlChanges([{ filename: path }]), [path]);
    assert.equal(maintenanceOnly([{ filename: path }]), true);
    assert.equal(requirementsFor([{ filename: path }]).fullMatch, true);
    const moved = [
      { filename: "tests/unit/moved.test.ts", previous_filename: path },
    ];
    assert.deepEqual(controlChanges(moved), [path]);
    assert.equal(requirementsFor(moved).fullMatch, true);
    assert.equal(
      maintenanceOnly([
        {
          filename: path,
          previous_filename: "packages/simulation/src/systems/combat.ts",
        },
      ]),
      false,
    );
    assert.equal(
      maintenanceOnly([
        { filename: path },
        { filename: "packages/computer-ai/src/opponent.ts" },
      ]),
      false,
    );
  }
  for (const filename of [
    "packages/testing/src/index.ts",
    "packages/simulation/src/new-feature.test.ts",
    "packages/computer-ai/src/opponent.ts",
    "packages/simulation/src/systems/combat.ts",
  ])
    assert.equal(maintenanceOnly([{ filename }]), false);
});

// Owner-authored work still needs checkedControlReview in run.mjs regardless of isControl.
test("test-only scenario maintenance excludes runtime, helper, mixed and renamed gameplay", () => {
  for (const path of [
    "packages/testing/src/difficulty.test.ts",
    "packages/testing/src/survival.test.ts",
  ]) {
    assert.equal(maintenanceOnly([{ filename: path }]), true);
    assert.equal(requirementsFor([{ filename: path }]).fullMatch, true);
    assert.equal(
      maintenanceOnly([
        {
          filename: path,
          previous_filename: "packages/computer-ai/src/opponent.ts",
        },
      ]),
      false,
    );
    assert.equal(
      maintenanceOnly([
        { filename: path },
        { filename: "packages/simulation/src/step.ts" },
      ]),
      false,
    );
  }
  for (const filename of [
    "packages/testing/src/index.ts",
    "packages/testing/src/benchmark.ts",
    "packages/testing/src/fixture.ts",
    "packages/simulation/src/combat.test.ts",
    "packages/computer-ai/src/opponent.ts",
  ])
    assert.equal(maintenanceOnly([{ filename }]), false);
});
