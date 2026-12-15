import { describe, expect, it } from "vitest";
import { DEFINITIONS, REPAIR_TICKS, repairCost } from "@bac/content";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import {
  spawnEntity,
  step,
  territoryOwner,
  updateTerritory,
  validateCommand,
} from "@bac/simulation";
import { stageFlip } from "./building-capture-helpers";
import { OWNERS, capture, field, other } from "./engineer-helpers";

// What changes hands with a building an Engineer takes (#142): the same
// transfer as territory capture, so repairs, orders and targeting follow.

/** `owner`'s Engineer right beside a weakened enemy Turret, ready to take it. */
function ready(owner: PlayerId) {
  const set = field(owner);
  const { turret, engineers } = set;
  turret.health = Math.floor(turret.maxHealth / 2) - 1;
  const engineer = engineers[0]!;
  engineer.x = turret.x - DEFINITIONS.turret.radius - 500;
  engineer.y = turret.y;
  return { ...set, engineer };
}

const take = (
  state: GameState,
  owner: PlayerId,
  engineer: Entity,
  turret: Entity,
) => {
  expect(capture(state, owner, [engineer], turret)).toEqual({ ok: true });
  for (let i = 0; i < 5 && turret.owner !== owner; i++) step(state);
  expect(turret.owner).toBe(owner);
};

describe("what an Engineer's capture hands over (#142)", () => {
  it.each(OWNERS)(
    "cancels a running repair and refunds its unspent share to the previous owner (owner %i)",
    (owner) => {
      const { state, turret, engineer } = ready(owner);
      turret.repair = { remaining: REPAIR_TICKS / 4, amount: 100 };
      turret.nextRepairTick = state.tick + 500;
      const refund = Math.floor(
        (repairCost("turret", 100) * (REPAIR_TICKS / 4)) / REPAIR_TICKS,
      );
      expect(refund).toBeGreaterThan(0);
      const before = [state.players[0].credits, state.players[1].credits];
      take(state, owner, engineer, turret);
      expect(turret.repair).toBeNull();
      expect(state.players[other(owner)].credits).toBe(
        before[other(owner)]! + refund,
      );
      expect(state.players[owner].credits).toBe(before[owner]);
    },
  );

  it.each(OWNERS)(
    "turns the Turret on its former owner, whose orders on it still stand (owner %i)",
    (owner) => {
      const { state, turret, engineer } = ready(owner);
      take(state, owner, engineer, turret);
      turret.weapon!.nextAttack = 0;
      const victim = spawnEntity(state, "soldier", other(owner), {
        x: turret.x,
        y: turret.y + 2000,
      });
      victim.order = { type: "idle" };
      victim.weapon!.nextAttack = 1_000_000;
      for (let i = 0; i < 20; i++) step(state);
      expect(victim.health).toBeLessThan(victim.maxHealth);
      // The former owner may now order an attack on it.
      expect(
        validateCommand(state, {
          type: "attack",
          playerId: other(owner),
          tick: state.tick,
          entityIds: [victim.id],
          targetId: turret.id,
        }).ok,
      ).toBe(true);
    },
  );

  it.each(OWNERS)(
    "stops the new owner's units that were attacking it (owner %i)",
    (owner) => {
      const { state, turret, engineer } = ready(owner);
      const gunner = spawnEntity(state, "soldier", owner, {
        x: turret.x,
        y: turret.y - 2500,
      });
      gunner.order = { type: "attack", targetId: turret.id } as Entity["order"];
      take(state, owner, engineer, turret);
      const health = turret.health;
      for (let i = 0; i < 30; i++) step(state);
      expect(gunner.order.type).toBe("idle");
      expect(turret.health).toBe(health);
    },
  );

  it.each(OWNERS)(
    "leaves territory alone: on enemy ground it cannot be sold, and a later flip hands it on (owner %i)",
    (owner) => {
      const { state, turret, engineer, tile } = ready(owner);
      take(state, owner, engineer, turret);
      const sell = () =>
        validateCommand(state, {
          type: "sell",
          playerId: owner,
          tick: state.tick,
          entityIds: [turret.id],
        });
      // The capture flips no ground: the tile is still the enemy's.
      expect(territoryOwner(state, tile.x, tile.y)).toBe(other(owner));
      expect(sell()).toEqual({
        ok: false,
        reason: "Only units and buildings on your territory can be sold.",
      });
      // Its own side takes the ground: now it may be sold.
      stageFlip(state, tile, owner);
      updateTerritory(state);
      expect(territoryOwner(state, tile.x, tile.y)).toBe(owner);
      expect(turret.owner).toBe(owner);
      expect(sell().ok).toBe(true);
      // The enemy takes the ground back, and the building with it.
      state.entities = state.entities.filter(
        (e) => !(e.kind === "tank" && e.owner === owner),
      );
      stageFlip(state, tile, other(owner));
      updateTerritory(state);
      expect(turret.owner).toBe(other(owner));
    },
  );
});
