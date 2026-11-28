import { expect, test } from "vitest";
import { DEFINITIONS, UNIT_KINDS } from "../../packages/content/src";
import {
  groupProductionUnits,
  productionGroupOf,
} from "../../apps/web/src/ui/production-groups";

test("classifies every trainable unit into Infantry, Vehicles & Siege, or Support & Economy", () => {
  expect(productionGroupOf("soldier")).toBe("infantry");
  expect(productionGroupOf("rpg-soldier")).toBe("infantry");
  expect(productionGroupOf("shielded-sentinel")).toBe("infantry");
  expect(productionGroupOf("anti-tank-drone")).toBe("vehicles");
  expect(productionGroupOf("tank")).toBe("vehicles");
  expect(productionGroupOf("artillery")).toBe("vehicles");
  expect(productionGroupOf("flak-truck")).toBe("vehicles");
  expect(productionGroupOf("harvester")).toBe("support");
  expect(productionGroupOf("heavy-harvester")).toBe("support");
  expect(productionGroupOf("medic")).toBe("support");
  expect(productionGroupOf("robot-dog")).toBe("support");
});

test("lists infantry by role, not weapon: the RPG Soldier's rockets are a cannon weapon but it is Infantry (#556)", () => {
  expect(productionGroupOf("rpg-soldier")).toBe("infantry");
  const groups = groupProductionUnits();
  const holding = groups.filter((g) => g.kinds.includes("rpg-soldier"));
  expect(holding.map((g) => g.id)).toEqual(["infantry"]);

  // The units categorised before #556 keep their category and display order.
  // Units added later (the Flak Truck, for example) may join any category
  // without changing this test.
  const before = {
    infantry: ["soldier", "shielded-sentinel", "rpg-soldier", "grenadier"],
    vehicles: ["artillery", "tank", "anti-tank-drone", "aircraft", "bulldozer"],
    support: ["harvester", "heavy-harvester", "medic"],
    ships: ["gunboat"],
  } as const;
  for (const [id, kinds] of Object.entries(before)) {
    const group = groups.find((g) => g.id === id)!;
    expect(
      group.kinds.filter((kind) => (kinds as readonly string[]).includes(kind)),
      id,
    ).toEqual(kinds);
  }

  // The infantry role decides before the weapon or armor heuristics, while a
  // cannon-armed unit that is not infantry is still a vehicle.
  expect(
    productionGroupOf("rpg-soldier", {
      ...DEFINITIONS["rpg-soldier"],
      armor: "heavy",
    }),
  ).toBe("infantry");
  expect(productionGroupOf("artillery")).toBe("vehicles");
});

test("groups all UNIT_KINDS without loss; the headquarters list opens only the Sentinel category, and the ships (listed only at a port) open", () => {
  const groups = groupProductionUnits();
  expect(groups.map((g) => g.id)).toEqual([
    "infantry",
    "vehicles",
    "support",
    "ships",
  ]);
  expect(groups.flatMap((g) => g.kinds).sort()).toEqual([...UNIT_KINDS].sort());

  // The ships group is hidden unless a port is selected, so it starts open.
  const expanded = groups.filter((g) => g.defaultExpanded && g.id !== "ships");
  expect(expanded).toHaveLength(1);
  expect(expanded[0]!.id).toBe("infantry");
  expect(expanded[0]!.kinds).toContain("soldier");
  expect(groups.find((g) => g.id === "ships")!.kinds).toEqual([
    "gunboat",
    "jet-ski",
    "warship",
  ]);
});

test("omits empty categories when given a subset of units", () => {
  const groups = groupProductionUnits(["soldier", "harvester"]);
  expect(groups.map((g) => g.id)).toEqual(["infantry", "support"]);
  expect(groups[0]!.defaultExpanded).toBe(true);
  expect(groups[1]!.defaultExpanded).toBe(false);
});
