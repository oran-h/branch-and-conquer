/**
 * `commandCost`: the credits each command spends. It is what reserves the
 * credits of queued commands (`availableCredits`), and what the screen plays
 * the purchase sound for (#234).
 */
import { describe, expect, it } from "vitest";
import {
  AIRSTRIKE_COST,
  BASE_PRICE_HARVESTERS,
  DEFINITIONS,
  HARVESTER_PRICE_STEP,
  MINE_COST,
  STIM_PRICES,
  TRENCH_COST,
  UNIT_UPGRADES,
  UPGRADES,
  repairCost,
  tileCenter,
} from "@bac/content";
import type { PlayerCommand } from "@bac/shared";
import {
  commandCost,
  createGame,
  headquarters,
  spawnEntity,
} from "@bac/simulation";

describe("commandCost", () => {
  const state = createGame();
  const hq = headquarters(state, 0)!;
  const soldier = state.entities.find(
    (e) => e.owner === 0 && e.kind === "soldier",
  )!;

  it.each<[string, PlayerCommand, number]>([
    [
      "produce",
      { type: "produce", headquartersId: hq.id, kind: "tank" },
      DEFINITIONS.tank.cost,
    ],
    [
      "build",
      { type: "build", buildingKind: "turret", tileX: 5, tileY: 5 },
      DEFINITIONS.turret.cost,
    ],
    [
      "research",
      {
        type: "research",
        headquartersId: hq.id,
        upgrade: "sentinel-weapons",
      },
      UPGRADES["sentinel-weapons"].cost,
    ],
    [
      "upgrade-unit (per unit)",
      { type: "upgrade-unit", upgrade: "tank-cannon", entityIds: [1, 2, 3] },
      UNIT_UPGRADES["tank-cannon"].cost * 3,
    ],
    [
      "airstrike",
      { type: "airstrike", headquartersId: hq.id, tileX: 5, tileY: 5 },
      AIRSTRIKE_COST,
    ],
    ["place-mine", { type: "place-mine", sentinelId: soldier.id }, MINE_COST],
    [
      "combat-stim",
      { type: "combat-stim", entityIds: [soldier.id] },
      STIM_PRICES.soldier!,
    ],
    [
      "dig-trench",
      { type: "dig-trench", sentinelId: soldier.id, tileX: 5, tileY: 5 },
      TRENCH_COST,
    ],
  ])("prices %s", (_name, command, cost) => {
    expect(cost).toBeGreaterThan(0);
    expect(commandCost(state, command)).toBe(cost);
  });

  it("prices a repair by the building's damage now", () => {
    const damaged = createGame();
    const turret = spawnEntity(damaged, "turret", 0, tileCenter(5, 5));
    const repair: PlayerCommand = { type: "repair", buildingId: turret.id };
    expect(commandCost(damaged, repair)).toBe(0);
    turret.health -= 100;
    expect(commandCost(damaged, repair)).toBe(repairCost("turret", 100));
    expect(commandCost(damaged, repair)).toBeGreaterThan(0);
  });

  it("prices a harvest unit at its escalated price (#278)", () => {
    const game = createGame();
    const base = headquarters(game, 0)!;
    const produce: PlayerCommand = {
      type: "produce",
      headquartersId: base.id,
      kind: "harvester",
    };
    // Fill the base-price allowance, so the next one pays the first step.
    while (
      game.entities.filter((e) => e.owner === 0 && e.kind === "harvester")
        .length < BASE_PRICE_HARVESTERS
    )
      spawnEntity(game, "harvester", 0, tileCenter(6, 6));
    const cost = DEFINITIONS.harvester.cost;
    expect(commandCost(game, produce)).toBe(cost + HARVESTER_PRICE_STEP);
    expect(commandCost(game, produce, 0)).toBe(cost + HARVESTER_PRICE_STEP);
    expect(commandCost(game, produce, 0, 2)).toBe(
      cost + 3 * HARVESTER_PRICE_STEP,
    );
    // The surcharge counts harvest units only.
    expect(
      commandCost(game, { ...produce, kind: "tank" } as PlayerCommand, 0, 2),
    ).toBe(DEFINITIONS.tank.cost);
  });

  it("is 0 for orders that spend nothing", () => {
    for (const command of [
      { type: "move", entityIds: [soldier.id], destination: hq },
      { type: "stop", entityIds: [soldier.id] },
      { type: "set-rally", headquartersId: hq.id, point: hq },
    ] as PlayerCommand[])
      expect(commandCost(state, command)).toBe(0);
  });
});
