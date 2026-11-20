import {
  AIRSTRIKE_DAMAGE,
  ANTI_TANK_DRONE_IMPACT_FRACTION,
  DEFINITIONS,
  MINE_DAMAGE,
} from "../../packages/content/src";
import type { EntityKind } from "../../packages/shared/src";
import { expect, it } from "vitest";
import { almanacEntry } from "../../apps/web/src/ui/almanac-data";
import { pieceStats, pieceStatsText } from "../../apps/web/src/ui/piece-stats";

it.each(Object.keys(DEFINITIONS) as EntityKind[])(
  "uses the same health and direct damage in both views for %s",
  (kind) => {
    const def = DEFINITIONS[kind];
    const stats = pieceStats(kind);
    expect(stats.slice(0, 2)).toEqual([
      { label: "Health", value: String(def.health) },
      kind === "anti-tank-drone"
        ? {
            label: "Impact damage",
            value: `${ANTI_TANK_DRONE_IMPACT_FRACTION * 100}% of Tank max health`,
          }
        : {
            label: "Base damage per shot",
            value: def.damage ? String(def.damage) : "No attack",
          },
    ]);
    expect(almanacEntry(kind).headline.slice(0, stats.length)).toEqual(stats);
    expect(pieceStatsText(kind)).toContain(`Max health: ${def.health}`);
  },
);
it("distinguishes ordered abilities from a normal weapon", () => {
  expect(pieceStatsText("headquarters")).toContain(
    `No attack · Airstrike damage: ${AIRSTRIKE_DAMAGE}`,
  );
  expect(pieceStatsText("soldier")).toContain(`Mine damage: ${MINE_DAMAGE}`);
  expect(pieceStats("harvester")).toHaveLength(2);
});
