import { describe, expect, it } from "vitest";
import {
  RALLY_CATEGORIES,
  UNIT_KINDS,
  isInfantry,
  rallyCategoryOf,
} from "@bac/content";
import type { RallyCategory, UnitKind } from "@bac/shared";

// Per-category rally points (#544): which units use which point.

describe("rally categories (#544)", () => {
  it("puts foot soldiers under infantry and ground combat vehicles under vehicles", () => {
    const expected: Partial<Record<UnitKind, RallyCategory | null>> = {
      soldier: "infantry",
      "shielded-sentinel": "infantry",
      medic: "infantry",
      grenadier: "infantry",
      "cryo-trooper": "infantry",
      "flame-trooper": "infantry",
      "rpg-soldier": "infantry",
      "machine-gunner": "infantry",
      // Not infantry for combat, but it gathers with the foot soldiers (#423).
      "attack-dog": "infantry",
      // Infantry, so it gathers with the foot soldiers (#142).
      engineer: "infantry",
      // Unarmed like the Engineer, and gathers with them (#830).
      thief: "infantry",
      tank: "vehicles",
      "attack-jeep": "vehicles",
      artillery: "vehicles",
      "flak-truck": "vehicles",
      aircraft: null,
      uav: null,
      "anti-tank-drone": null,
      scout: null,
      harvester: null,
      "heavy-harvester": null,
      bulldozer: null,
      "troop-transport": null,
      gunboat: null,
    };
    for (const kind of UNIT_KINDS)
      expect(rallyCategoryOf(kind), kind).toBe(expected[kind] ?? null);
    expect(isInfantry("scout")).toBe(true);
    expect(rallyCategoryOf("headquarters")).toBeNull();
    expect(RALLY_CATEGORIES).toEqual(["infantry", "vehicles"]);
  });
});
