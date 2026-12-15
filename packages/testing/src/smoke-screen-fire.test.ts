import { describe, expect, it } from "vitest";
import { DEFINITIONS, SMOKE_SCREEN_TICKS, tileCenter } from "@bac/content";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import { inSmoke, smokeBlocks, spawnEntity, step } from "@bac/simulation";
import { splashShot } from "../../simulation/src/systems/splash";
import { OWNERS, other, smokeGame } from "./smoke-screen-helpers";

// Smoke blocks direct fire across its edge, in either direction (#630).

/**
 * Only both headquarters remain. `owner`'s Sentinel stands in the open with
 * an enemy Sentinel 2.5 tiles east of it, inside its weapon range.
 */
function duel(owner: PlayerId) {
  const state = smokeGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const shooter = spawnEntity(state, "soldier", owner, tileCenter(30, 20));
  const enemy = spawnEntity(state, "soldier", other(owner), {
    x: shooter.x + 2500,
    y: shooter.y,
  });
  for (const unit of [shooter, enemy]) unit.order = { type: "idle" };
  return { state, shooter, enemy };
}

/** A cloud of `owner`'s centred on `unit`'s tile, laid now. */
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
const hurt = (unit: Entity) => unit.health < unit.maxHealth;

describe("smoke and direct fire (#630)", () => {
  it.each(OWNERS)(
    "two Sentinels in the open fire at each other (owner %i)",
    (owner) => {
      const { state, shooter, enemy } = duel(owner);
      run(state, 30);
      expect(hurt(enemy)).toBe(true);
      expect(hurt(shooter)).toBe(true);
    },
  );

  it.each(OWNERS)(
    "neither fires across the edge, in either direction (owner %i)",
    (owner) => {
      const { state, shooter, enemy } = duel(owner);
      cloudOn(state, owner, enemy);
      expect(inSmoke(state, enemy)).toBe(true);
      expect(inSmoke(state, shooter)).toBe(false);
      run(state, 60);
      expect(hurt(enemy)).toBe(false);
      expect(hurt(shooter)).toBe(false);
    },
  );

  it.each(OWNERS)("both inside the smoke still fight (owner %i)", (owner) => {
    const { state, shooter, enemy } = duel(owner);
    cloudOn(state, owner, enemy);
    shooter.x = enemy.x - 1500;
    expect(inSmoke(state, shooter)).toBe(true);
    run(state, 30);
    expect(hurt(enemy)).toBe(true);
  });

  it.each(OWNERS)(
    "keeps an explicit attack order across the edge, holding fire until the cloud is gone (owner %i)",
    (owner) => {
      const { state, shooter, enemy } = duel(owner);
      enemy.weapon!.nextAttack = 1_000_000;
      // The shooter stands still in the open, out of the smoke.
      shooter.order = { type: "attack", targetId: enemy.id } as Entity["order"];
      cloudOn(state, owner, enemy);
      run(state, 60);
      expect(shooter.order).toEqual({ type: "attack", targetId: enemy.id });
      expect(hurt(enemy)).toBe(false);
      run(state, SMOKE_SCREEN_TICKS);
      expect(hurt(enemy)).toBe(true);
    },
  );

  it.each(OWNERS)(
    "a Turret outside does not fire into the smoke, nor one inside out of it (owner %i)",
    (owner) => {
      const { state, enemy } = duel(owner);
      state.entities = state.entities.filter(
        (e) => e.owner !== owner || e.kind === "headquarters",
      );
      const turret = spawnEntity(state, "turret", owner, tileCenter(30, 20));
      enemy.weapon!.nextAttack = 1_000_000;
      cloudOn(state, owner, enemy);
      run(state, 60);
      expect(hurt(enemy)).toBe(false);
      // Now the Turret is the one in smoke, the Sentinel in the open.
      state.smokeScreens = [];
      cloudOn(state, owner, turret);
      enemy.x = turret.x + DEFINITIONS.turret.weapon!.range - 200;
      expect(inSmoke(state, enemy)).toBe(false);
      run(state, 60);
      expect(hurt(enemy)).toBe(false);
    },
  );

  it.each(OWNERS)(
    "never blocks a flyer, and leaves area damage alone (owner %i)",
    (owner) => {
      const { state, shooter, enemy } = duel(owner);
      cloudOn(state, owner, enemy);
      const flyer = spawnEntity(state, "aircraft", other(owner), {
        x: enemy.x,
        y: enemy.y,
      });
      expect(inSmoke(state, flyer)).toBe(true);
      expect(smokeBlocks(state, shooter, flyer)).toBe(false);
      expect(smokeBlocks(state, flyer, shooter)).toBe(false);
      expect(smokeBlocks(state, shooter, enemy)).toBe(true);
      const health = enemy.health;
      splashShot(state, shooter, enemy, {
        radius: 2000,
        reach: "body",
        primary: "included",
        percent: 100,
      });
      expect(enemy.health).toBeLessThan(health);
    },
  );
});
