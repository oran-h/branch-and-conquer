import { expect, test } from "vitest";
import { UNIT_KINDS } from "../../packages/content/src";
import {
  groupProductionUnits,
  productionGroupOf,
} from "../../apps/web/src/ui/production-groups";

test("classifies every trainable unit into Infantry, Vehicles & Siege, or Support & Economy", () => {
  expect(productionGroupOf("soldier")).toBe("infantry");
  expect(productionGroupOf("shielded-sentinel")).toBe("infantry");
  expect(productionGroupOf("anti-tank-drone")).toBe("vehicles");
  expect(productionGroupOf("tank")).toBe("vehicles");
  expect(productionGroupOf("artillery")).toBe("vehicles");
  expect(productionGroupOf("harvester")).toBe("support");
  expect(productionGroupOf("medic")).toBe("support");
});

test("groups all UNIT_KINDS without loss and expands only the Sentinel category by default", () => {
  const groups = groupProductionUnits();
  expect(groups.map((g) => g.id)).toEqual(["infantry", "vehicles", "support"]);
  expect(groups.flatMap((g) => g.kinds).sort()).toEqual([...UNIT_KINDS].sort());

  const expanded = groups.filter((g) => g.defaultExpanded);
  expect(expanded).toHaveLength(1);
  expect(expanded[0]!.id).toBe("infantry");
  expect(expanded[0]!.kinds).toContain("soldier");
});

test("omits empty categories when given a subset of units", () => {
  const groups = groupProductionUnits(["soldier", "harvester"]);
  expect(groups.map((g) => g.id)).toEqual(["infantry", "support"]);
  expect(groups[0]!.defaultExpanded).toBe(true);
  expect(groups[1]!.defaultExpanded).toBe(false);
});
