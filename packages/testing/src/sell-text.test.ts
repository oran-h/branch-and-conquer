import { describe, expect, it } from "vitest";
import { DEFINITIONS, tileCenter } from "@bac/content";
import { createGame, sellSummary, spawnEntity } from "@bac/simulation";
import type { EntityKind, GameState, PlayerId } from "@bac/shared";
import {
  sellButtonText,
  sellMessage,
  sellNoun,
} from "../../../apps/web/src/ui/sell-text";

// Blue headquarters (id 1) stands on tile (8, 37).
const BLUE_HQ = 1;

/** A battlefield with only the two headquarters, for isolated scenarios. */
function emptyGame(): GameState {
  const s = createGame();
  s.entities = s.entities.filter((e) => e.kind === "headquarters");
  return s;
}

/** Spawns an idle entity of `kind` on a tile, so it does not wander off. */
function idle(
  s: GameState,
  kind: EntityKind,
  tileX: number,
  tileY: number,
  owner: PlayerId = 0,
) {
  const entity = spawnEntity(s, kind, owner, tileCenter(tileX, tileY));
  entity.order = { type: "idle" };
  return entity;
}

/** The player-facing names, written out rather than read from the code. */
const NAMES: [EntityKind, string][] = [
  ["soldier", "Sentinel"],
  ["shielded-sentinel", "Shielded Sentinel"],
  ["tank", "Tank"],
  ["harvester", "Harvester"],
  ["turret", "Turret"],
  ["sniper-tower", "Sniper Tower"],
];

describe("sell button and message text", () => {
  it.each(NAMES)("names a single %s as %s, with its refund", (kind, name) => {
    const s = emptyGame();
    const entity = idle(s, kind, 12, 40);
    const summary = sellSummary(s, 0, [entity.id]);
    expect(summary.ids).toEqual([entity.id]);
    // Full health: half the price.
    expect(summary.refund).toBe(Math.floor(DEFINITIONS[kind].cost / 2));
    expect(DEFINITIONS[kind].name).toBe(name);
    expect(sellNoun(s, summary.ids)).toBe(name);
    expect(sellButtonText(s, summary)).toEqual({
      label: `Sell ${name}`,
      refund: `◆ ${summary.refund}`,
    });
    expect(sellMessage(s, summary)).toBe(
      `Sold ${name} for ${summary.refund} credits.`,
    );
  });

  it("counts several units as units", () => {
    const s = emptyGame();
    const a = idle(s, "soldier", 12, 37);
    const b = idle(s, "tank", 12, 35);
    const summary = sellSummary(s, 0, [a.id, b.id]);
    expect(summary.ids).toEqual([a.id, b.id]);
    expect(summary.refund).toBe(45 + 150);
    expect(sellNoun(s, summary.ids)).toBe("2 units");
    expect(sellButtonText(s, summary)).toEqual({
      label: "Sell 2 units",
      refund: "◆ 195",
    });
    expect(sellMessage(s, summary)).toBe("Sold 2 units for 195 credits.");
  });

  it("counts several buildings as buildings", () => {
    const s = emptyGame();
    const turret = idle(s, "turret", 12, 40);
    const tower = idle(s, "sniper-tower", 15, 40);
    const summary = sellSummary(s, 0, [turret.id, tower.id]);
    expect(summary.ids).toEqual([turret.id, tower.id]);
    const refund =
      Math.floor(DEFINITIONS.turret.cost / 2) +
      Math.floor(DEFINITIONS["sniper-tower"].cost / 2);
    expect(summary.refund).toBe(refund);
    expect(sellNoun(s, summary.ids)).toBe("2 buildings");
    expect(sellButtonText(s, summary)).toEqual({
      label: "Sell 2 buildings",
      refund: `◆ ${refund}`,
    });
    expect(sellMessage(s, summary)).toBe(
      `Sold 2 buildings for ${refund} credits.`,
    );
  });

  it("calls a mix of units and buildings selected", () => {
    const s = emptyGame();
    const sentinel = idle(s, "soldier", 12, 37);
    const harvester = idle(s, "harvester", 11, 35);
    const turret = idle(s, "turret", 12, 40);
    const summary = sellSummary(s, 0, [sentinel.id, harvester.id, turret.id]);
    expect(summary.ids).toHaveLength(3);
    expect(sellNoun(s, summary.ids)).toBe("3 selected");
    expect(sellButtonText(s, summary).label).toBe("Sell 3 selected");
    expect(sellMessage(s, summary)).toBe(
      `Sold 3 selected for ${summary.refund} credits.`,
    );
  });

  it("counts only the sellable part of the selection", () => {
    const s = emptyGame();
    const near = idle(s, "soldier", 12, 39);
    const far = idle(s, "soldier", 19, 37);
    const tank = idle(s, "tank", 12, 35);
    // The headquarters and the far Sentinel are selected but not sold.
    const summary = sellSummary(s, 0, [near.id, far.id, BLUE_HQ, tank.id]);
    expect(summary.ids).toEqual([near.id, tank.id]);
    expect(sellButtonText(s, summary)).toEqual({
      label: "Sell 2 units",
      refund: "◆ 195",
    });
    expect(sellMessage(s, summary)).toBe("Sold 2 units for 195 credits.");
    // An under-construction building next to an in-range unit is not counted either:
    // the noun follows the sold entities, so this is one Sentinel, not "selected".
    const siteTurret = idle(s, "turret", 13, 39);
    siteTurret.construction = 60;
    const one = sellSummary(s, 0, [near.id, siteTurret.id]);
    expect(one.ids).toEqual([near.id]);
    expect(sellButtonText(s, one)).toEqual({
      label: "Sell Sentinel",
      refund: "◆ 45",
    });
    expect(sellMessage(s, one)).toBe("Sold Sentinel for 45 credits.");
  });

  it("offers a bare Sell with no price when nothing is sellable", () => {
    const s = emptyGame();
    const far = idle(s, "soldier", 19, 37);
    for (const selection of [[far.id], [BLUE_HQ], []]) {
      const summary = sellSummary(s, 0, selection);
      expect(summary.ids).toEqual([]);
      expect(sellButtonText(s, summary)).toEqual({
        label: "Sell",
        refund: null,
      });
    }
  });

  it("names the enemy's entities the same way", () => {
    // The helper only reads kinds, so a red selection reads alike.
    const s = emptyGame();
    const red = idle(s, "tank", 59, 10, 1);
    const summary = sellSummary(s, 1, [red.id]);
    expect(summary.ids).toEqual([red.id]);
    expect(sellButtonText(s, summary)).toEqual({
      label: "Sell Tank",
      refund: "◆ 150",
    });
  });
});
