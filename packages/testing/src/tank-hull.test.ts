import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import {
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
} from "@bac/simulation";

// A Tank's chassis heading (#633): set only by its own movement, never by
// aiming or firing.

const OWNERS = [0, 1] as const;
const other = (owner: PlayerId): PlayerId => (owner === 0 ? 1 : 0);

/** Only both headquarters on open, flat, explored ground. */
function field(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.map.terrain.fill(0);
  // The open field has no bridge tiles, so no bridge spans (#594).
  state.bridges = [];
  state.map.elevation?.fill(0);
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  return state;
}

const run = (state: GameState, ticks: number) => {
  for (let i = 0; i < ticks; i++) step(state);
};

describe("a Tank's chassis heading (#633)", () => {
  it.each(OWNERS)(
    "starts with the unit's facing; units without directional armor have none (owner %i)",
    (owner) => {
      const state = field();
      const tank = spawnEntity(state, "tank", owner, tileCenter(30, 20));
      expect(tank.hullFacing).toBe(tank.facing);
      expect(
        spawnEntity(state, "soldier", owner, tileCenter(30, 22)).hullFacing,
      ).toBeUndefined();
    },
  );

  it.each(OWNERS)("turns with the Tank's steps (owner %i)", (owner) => {
    const state = field();
    const tank = spawnEntity(state, "tank", owner, tileCenter(30, 20));
    tank.order = { type: "move", destination: tileCenter(30, 26) };
    run(state, 20);
    // Heading south (+y): its last step points down the map.
    expect(Math.sin(tank.hullFacing!)).toBeGreaterThan(0.7);
    expect(tank.hullFacing).toBe(tank.facing);
    tank.order = { type: "move", destination: { x: tank.x - 6000, y: tank.y } };
    run(state, 20);
    // Then west (-x).
    expect(Math.cos(tank.hullFacing!)).toBeLessThan(-0.7);
  });

  it.each(OWNERS)(
    "does not turn when the Tank aims and fires at a target behind it (owner %i)",
    (owner) => {
      const state = field();
      const tank = spawnEntity(state, "tank", owner, tileCenter(30, 20));
      tank.order = { type: "idle" };
      tank.hullFacing = 0;
      tank.facing = 0;
      // Due west: straight behind a chassis heading east.
      const enemy = spawnEntity(state, "soldier", other(owner), {
        x: tank.x - 3000,
        y: tank.y,
      });
      enemy.order = { type: "idle" };
      enemy.weapon!.nextAttack = 1_000_000;
      run(state, 20);
      expect(enemy.health).toBeLessThan(enemy.maxHealth);
      expect(Math.abs(tank.facing)).toBeCloseTo(Math.PI, 5);
      expect(tank.hullFacing).toBe(0);
    },
  );

  it("is kept in a snapshot, given to an older one, and rejected where it does not belong", () => {
    const state = field();
    const tank = spawnEntity(state, "tank", 0, tileCenter(30, 20));
    const soldier = spawnEntity(state, "soldier", 0, tileCenter(30, 22));
    tank.hullFacing = 1.25;
    tank.facing = -2;
    expect(
      restore(serialize(state)).entities.find((e) => e.id === tank.id)!
        .hullFacing,
    ).toBe(1.25);
    const older = JSON.parse(serialize(state));
    const old = older.entities.find((e: Entity) => e.id === tank.id);
    delete old.hullFacing;
    expect(
      restore(JSON.stringify(older)).entities.find(
        (e: Entity) => e.id === tank.id,
      )!.hullFacing,
    ).toBe(-2);
    old.hullFacing = null;
    expect(() => restore(JSON.stringify(older))).toThrow();
    old.hullFacing = 0;
    older.entities.find((e: Entity) => e.id === soldier.id).hullFacing = 0;
    expect(() => restore(JSON.stringify(older))).toThrow();
  });

  it.each(OWNERS)(
    "continues a fight between Tanks identically from a snapshot (owner %i)",
    (owner) => {
      const state = field();
      const tanks = [0, 1, 2].map((i) =>
        spawnEntity(state, "tank", owner, tileCenter(26, 18 + 2 * i)),
      );
      for (const tank of tanks)
        tank.order = {
          type: "attack-move",
          destination: tileCenter(40, 20),
        } as Entity["order"];
      for (let i = 0; i < 3; i++)
        spawnEntity(
          state,
          "tank",
          other(owner),
          tileCenter(36, 18 + 2 * i),
        ).order = { type: "idle" };
      run(state, 60);
      const resumed = restore(serialize(state));
      run(state, 200);
      run(resumed, 200);
      expect(hashState(resumed)).toBe(hashState(state));
    },
  );
});
