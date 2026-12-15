import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  GARRISON,
  SMOKE_SCREEN_TICKS,
  tileCenter,
} from "@bac/content";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import {
  createGame,
  inSmoke,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { nearestEnemyGarrison } from "../../simulation/src/garrisons/combat";
import { OWNERS, other } from "./smoke-screen-helpers";

// Smoke and direct fire at an occupied strongpoint (#630): the same edge
// rule, judged at the strongpoint's centre.

/**
 * A strongpoint held by `other(attacker)`'s three Sentinels, holding fire,
 * and one Sentinel of `attacker`'s 3.5 tiles west of its centre, within
 * reach of its shell.
 */
function siege(attacker: PlayerId) {
  const state = createGame(632);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.map.terrain.fill(0);
  state.map.elevation!.fill(0);
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  const building = state.garrisons![0]!;
  const defenders = [0, 1, 2].map((i) =>
    spawnEntity(state, "soldier", other(attacker), tileCenter(29 + i, 5)),
  );
  expect(
    submitCommand(state, {
      type: "enter-garrison",
      playerId: other(attacker),
      tick: state.tick,
      entityIds: defenders.map((u) => u.id),
      garrisonId: building.id,
    }),
  ).toEqual({ ok: true });
  for (let i = 0; i < 40 && building.occupants.length < 3; i++) step(state);
  expect(building.owner).toBe(other(attacker));
  for (const occupant of building.occupants)
    occupant.weapon!.nextAttack = 1_000_000;
  const shooter = spawnEntity(state, "soldier", attacker, {
    x: building.x - 3500,
    y: building.y,
  });
  shooter.order = { type: "idle" };
  return { state, building, shooter };
}

/** A cloud of `owner`'s on `unit`'s tile, laid now. */
const cloudOn = (state: GameState, owner: PlayerId, unit: Entity) =>
  state.smokeScreens.push({
    owner,
    tileX: Math.floor(unit.x / 1000),
    tileY: Math.floor(unit.y / 1000),
    startTick: state.tick,
  });

const run = (state: GameState, ticks: number) => {
  for (let i = 0; i < ticks; i++) step(state);
};

describe("smoke and an occupied strongpoint (#630)", () => {
  it.each(OWNERS)(
    "a Sentinel in the open shoots the shell by itself (attacker %i)",
    (owner) => {
      const { state, building } = siege(owner);
      run(state, 40);
      expect(building.health).toBeLessThan(GARRISON.health);
    },
  );

  it.each(OWNERS)(
    "never picks the shell across the edge, spending no shot (attacker %i)",
    (owner) => {
      const { state, building, shooter } = siege(owner);
      const range = DEFINITIONS.soldier.weapon!.range;
      expect(nearestEnemyGarrison(state, shooter, range)).toBe(building);
      cloudOn(state, owner, shooter);
      expect(inSmoke(state, shooter)).toBe(true);
      expect(inSmoke(state, building)).toBe(false);
      // Not even chosen, so the Sentinel is not held facing it.
      expect(nearestEnemyGarrison(state, shooter, range)).toBeUndefined();
      run(state, 60);
      expect(building.health).toBe(GARRISON.health);
      expect(shooter.weapon!.nextAttack).toBe(0);
    },
  );

  it.each(OWNERS)(
    "keeps an explicit attack across the edge without firing, and fires once the cloud is gone (attacker %i)",
    (owner) => {
      const { state, building, shooter } = siege(owner);
      cloudOn(state, owner, shooter);
      expect(
        submitCommand(state, {
          type: "attack-garrison",
          playerId: owner,
          tick: state.tick,
          entityIds: [shooter.id],
          garrisonId: building.id,
        }),
      ).toEqual({ ok: true });
      run(state, 60);
      expect(shooter.order).toEqual({
        type: "attack-garrison",
        garrisonId: building.id,
      });
      expect(building.health).toBe(GARRISON.health);
      expect(shooter.weapon!.nextAttack).toBe(0);
      run(state, SMOKE_SCREEN_TICKS);
      expect(building.health).toBeLessThan(GARRISON.health);
    },
  );

  it.each(OWNERS)(
    "fires on a shell in the same cloud (attacker %i)",
    (owner) => {
      const { state, building, shooter } = siege(owner);
      state.smokeScreens.push({
        owner,
        tileX: Math.floor((shooter.x + building.x) / 2000),
        tileY: Math.floor(building.y / 1000),
        startTick: state.tick,
      });
      expect(inSmoke(state, shooter)).toBe(true);
      expect(inSmoke(state, building)).toBe(true);
      run(state, 40);
      expect(building.health).toBeLessThan(GARRISON.health);
    },
  );
});
