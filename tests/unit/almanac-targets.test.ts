import { DEFINITIONS } from "../../packages/content/src";
import type { EntityKind } from "../../packages/shared/src";
import { canTarget } from "../../packages/simulation/src";
import { describe, expect, it } from "vitest";
import {
  almanacEntry,
  damagePerSecond,
} from "../../apps/web/src/ui/almanac-data";

// #390: every armed Almanac card says whether it can hit aircraft, and the
// answer always agrees with the combat rule.

const kinds = Object.keys(DEFINITIONS) as EntityKind[];
const layerOf = (kind: EntityKind) => DEFINITIONS[kind].layer ?? "ground";
const airKinds = kinds.filter((kind) => layerOf(kind) === "air");
const groundKinds = kinds.filter((kind) => layerOf(kind) === "ground");
const targetsRow = (kind: EntityKind) =>
  almanacEntry(kind).headline.find((stat) => stat.label === "Targets")?.value;

describe("Almanac Targets row", () => {
  it.each(kinds.filter((kind) => damagePerSecond(kind) !== undefined))(
    "matches canTarget against every ground and air kind for %s",
    (kind) => {
      const hitsGround = groundKinds.every((target) =>
        canTarget({ kind }, { kind: target }),
      );
      const hitsAir = airKinds.every((target) =>
        canTarget({ kind }, { kind: target }),
      );
      expect(targetsRow(kind)).toBe(
        hitsGround && hitsAir
          ? "Ground and air"
          : hitsGround
            ? "Ground only"
            : "Air only",
      );
    },
  );

  // Attack Helicopter (#328): infantry rifles cannot reach a helicopter, so only
  // the Tank and the Turret are anti-air.
  it("names the units that can and cannot shoot down an Aircraft", () => {
    for (const kind of ["tank", "turret"] as const)
      expect(targetsRow(kind), kind).toBe("Ground and air");
    for (const kind of [
      "soldier",
      "shielded-sentinel",
      "medic",
      "artillery",
      "sniper-tower",
      "rpg-soldier",
      "grenadier",
      "gunboat",
    ] as const)
      expect(targetsRow(kind), kind).toBe("Ground only");
    // Its chin gun reaches other flyers (#328 phase 2).
    expect(targetsRow("aircraft")).toBe("Ground and air");
  });

  it("leaves the row off pieces without a weapon and the drone", () => {
    for (const kind of [
      "harvester",
      "headquarters",
      "port",
      "anti-tank-drone",
    ] as const)
      expect(targetsRow(kind), kind).toBeUndefined();
  });

  it("no longer lists only some anti-air units on the Aircraft card", () => {
    const role = almanacEntry("aircraft").role;
    expect(role).not.toContain("Sentinels and Turrets can shoot it down");
    expect(role).toContain("Targets row");
  });
});
