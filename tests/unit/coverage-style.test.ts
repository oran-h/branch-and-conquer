import { expect, test } from "vitest";
import { DEFINITIONS } from "../../packages/content/src/index";
import type { EntityKind } from "../../packages/shared/src/index";
import {
  AIR_ONLY_COVERAGE,
  GROUND_COVERAGE,
  coverageStyle,
  styleForTargets,
} from "../../apps/web/src/rendering/coverage-style";

const defenses = (Object.keys(DEFINITIONS) as EntityKind[]).filter(
  (kind) => DEFINITIONS[kind].behavior === "defense",
);

test("an air-only defense gets its own coverage style (#490)", () => {
  expect(DEFINITIONS["iron-dome"].targets).toEqual(["air"]);
  expect(coverageStyle("iron-dome")).toBe(AIR_ONLY_COVERAGE);
});

test("defenses that can hit the ground keep the blue dashed ring", () => {
  for (const kind of ["turret", "sniper-tower"] as const)
    expect(coverageStyle(kind), kind).toBe(GROUND_COVERAGE);
});

test("violet means exactly: can hit the air and not the ground", () => {
  expect(styleForTargets(["air"])).toBe(AIR_ONLY_COVERAGE);
  expect(styleForTargets(["ground"])).toBe(GROUND_COVERAGE);
  expect(styleForTargets(["ground", "air"])).toBe(GROUND_COVERAGE);
  expect(styleForTargets(["air", "ground"])).toBe(GROUND_COVERAGE);
  // Both layers by default; a weapon that can hit nothing promises no air cover.
  expect(styleForTargets(undefined)).toBe(GROUND_COVERAGE);
  expect(styleForTargets([])).toBe(GROUND_COVERAGE);
});

test("every current defense follows that rule, and only the Iron Dome is violet", () => {
  for (const kind of defenses)
    expect(coverageStyle(kind), kind).toBe(
      styleForTargets(DEFINITIONS[kind].targets),
    );
  expect(
    defenses.filter((kind) => coverageStyle(kind) === AIR_ONLY_COVERAGE),
  ).toEqual(["iron-dome"]);
});

test("the two styles differ in both colour and pattern", () => {
  expect(AIR_ONLY_COVERAGE.color).not.toBe(GROUND_COVERAGE.color);
  // Dotted: more, shorter marks than the ground ring's dashes.
  expect(AIR_ONLY_COVERAGE.marks).toBeGreaterThan(GROUND_COVERAGE.marks);
  expect(AIR_ONLY_COVERAGE.drawn).toBeLessThan(GROUND_COVERAGE.drawn);
});
