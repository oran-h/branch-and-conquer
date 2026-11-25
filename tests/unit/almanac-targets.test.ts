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

  it("leaves the row off pieces without a weapon and the drone", () => {
    for (const kind of [
      "harvester",
      "headquarters",
      "port",
      "anti-tank-drone",
    ] as const)
      expect(targetsRow(kind), kind).toBeUndefined();
  });
});
