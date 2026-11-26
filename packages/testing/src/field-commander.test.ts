import { describe, expect, it } from "vitest";
import {
  createGame,
  hashState,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import type { GameState, PlayerId } from "@bac/shared";
import {
  DEFINITIONS,
  RALLY_CRY_COOLDOWN_TICKS,
  RALLY_CRY_RADIUS,
  RALLY_CRY_RELOAD_PERCENT,
  RALLY_CRY_TICKS,
  tileCenter,
} from "@bac/content";

function field() {
  const state = createGame(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

const rally = (state: GameState, owner: PlayerId, commanderId: number) =>
  submitCommand(state, {
    type: "rally-cry",
    playerId: owner,
    tick: state.tick,
    commanderId,
  });

const produce = (state: GameState, owner: PlayerId) =>
  submitCommand(state, {
    type: "produce",
    playerId: owner,
    tick: state.tick,
    headquartersId: headquarters(state, owner)!.id,
    kind: "commander",
  });

describe("Field Commander limit", () => {
  it.each([0, 1] as const)(
    "lets player %i have only one Commander, counting queued and pending ones",
    (owner) => {
      const state = field();
      state.players[owner].credits = 5000;
      expect(produce(state, owner)).toEqual({ ok: true });
      expect(produce(state, owner)).toEqual({
        ok: false,
        reason: "You can have only one Field Commander.",
      });
      step(state);
      expect(headquarters(state, owner)!.queue).toHaveLength(1);
      expect(produce(state, owner).ok).toBe(false);
      spawnEntity(state, "commander", owner, tileCenter(20, 10));
      headquarters(state, owner)!.queue = [];
      expect(produce(state, owner).ok).toBe(false);
    },
  );

  it("allows a new Commander once the old one has fallen", () => {
    const state = field();
    state.players[0].credits = 5000;
    const commander = spawnEntity(state, "commander", 0, tileCenter(20, 10));
    expect(produce(state, 0).ok).toBe(false);
    commander.health = 0;
    step(state);
    expect(produce(state, 0)).toEqual({ ok: true });
  });
});

describe("Rally Cry", () => {
  it("rallies friendly combat units in range only, for RALLY_CRY_TICKS", () => {
    const state = field();
    const commander = spawnEntity(state, "commander", 0, tileCenter(15, 10));
    const near = spawnEntity(state, "soldier", 0, tileCenter(18, 10));
    const far = spawnEntity(state, "soldier", 0, {
      x: commander.x + RALLY_CRY_RADIUS + 500,
      y: commander.y,
    });
    const enemy = spawnEntity(state, "soldier", 1, tileCenter(15, 13));
    const harvester = spawnEntity(state, "harvester", 0, tileCenter(15, 11));
    expect(rally(state, 0, commander.id)).toEqual({ ok: true });
    step(state);
    const until = state.tick - 1 + RALLY_CRY_TICKS;
    expect(commander.rallyUntilTick).toBe(until);
    expect(near.rallyUntilTick).toBe(until);
    expect(far.rallyUntilTick).toBeUndefined();
    expect(enemy.rallyUntilTick).toBeUndefined();
    expect(harvester.rallyUntilTick).toBeUndefined();
    expect(state.events.some((e) => e.type === "rally-cry")).toBe(true);
  });

  it("shortens reloads while rallied and restores them afterwards", () => {
    const state = field();
    const commander = spawnEntity(state, "commander", 0, tileCenter(15, 10));
    const sentinel = spawnEntity(state, "soldier", 0, tileCenter(15, 11));
    const target = spawnEntity(state, "tank", 1, tileCenter(17, 11));
    target.health = 1e6;
    target.order = { type: "move", destination: { x: target.x, y: target.y } };
    // Under fog of war, sight is computed by a step before anyone can fire.
    step(state);
    sentinel.nextAttack = state.tick;
    rally(state, 0, commander.id);
    step(state);
    const normal = DEFINITIONS.soldier.cooldown;
    const fast = Math.ceil((normal * RALLY_CRY_RELOAD_PERCENT) / 100);
    expect(sentinel.nextAttack - (state.tick - 1)).toBe(fast);
    state.tick = sentinel.rallyUntilTick!;
    sentinel.nextAttack = state.tick;
    step(state);
    expect(sentinel.nextAttack - (state.tick - 1)).toBe(normal);
  });

  it("deals more damage over a fight than an unrallied squad", () => {
    const fight = (useRally: boolean) => {
      const state = field();
      const commander = spawnEntity(state, "commander", 0, tileCenter(15, 10));
      for (let i = 0; i < 3; i++)
        spawnEntity(state, "soldier", 0, tileCenter(15, 11 + i));
      const target = spawnEntity(state, "tank", 1, tileCenter(17, 12));
      target.health = 1e6;
      target.order = {
        type: "move",
        destination: { x: target.x, y: target.y },
      };
      if (useRally) rally(state, 0, commander.id);
      for (let i = 0; i < RALLY_CRY_TICKS; i++) step(state);
      return 1e6 - target.health;
    };
    expect(fight(true)).toBeGreaterThan(fight(false));
  });

  it("has a cooldown and rejects other players, other kinds and duplicates", () => {
    const state = field();
    const commander = spawnEntity(state, "commander", 0, tileCenter(15, 10));
    const sentinel = spawnEntity(state, "soldier", 0, tileCenter(15, 11));
    expect(rally(state, 1, commander.id).ok).toBe(false);
    expect(rally(state, 0, sentinel.id)).toEqual({
      ok: false,
      reason: "Select your Field Commander.",
    });
    expect(rally(state, 0, commander.id)).toEqual({ ok: true });
    expect(rally(state, 0, commander.id)).toEqual({
      ok: false,
      reason: "Rally Cry is already ordered.",
    });
    step(state);
    expect(rally(state, 0, commander.id)).toEqual({
      ok: false,
      reason: "Rally Cry is recovering.",
    });
    for (let i = 0; i < RALLY_CRY_COOLDOWN_TICKS - 1; i++) step(state);
    expect(rally(state, 0, commander.id)).toEqual({ ok: true });
  });

  it("continues identically after serialize and restore and rejects bad state", () => {
    const state = field();
    const commander = spawnEntity(state, "commander", 0, tileCenter(15, 10));
    spawnEntity(state, "soldier", 0, tileCenter(15, 11));
    spawnEntity(state, "soldier", 1, tileCenter(17, 11));
    rally(state, 0, commander.id);
    for (let i = 0; i < 10; i++) step(state);
    const copy = restore(serialize(state));
    for (let i = 0; i < 100; i++) {
      step(state);
      step(copy);
    }
    expect(hashState(copy)).toBe(hashState(state));
    const bad = JSON.parse(serialize(state)) as GameState;
    bad.entities.find((e) => e.kind === "commander")!.nextAbilityTick = -5;
    expect(() => restore(JSON.stringify(bad))).toThrow(
      "Invalid Rally Cry state",
    );
  });
});
