import { describe, expect, it } from "vitest";
import { DEFINITIONS, tileCenter } from "@bac/content";
import {
  createGame,
  hashState,
  headquarters,
  isEntrenched,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
} from "@bac/simulation";
import type { Entity, GameState, PlayerId, UnitKind } from "@bac/shared";

// #506: a headquarters rally point may sit in the player's own trench. New
// infantry gather in the trench; vehicles, which cannot enter trenches, stop
// on an open tile nearby. Enemy trenches are still refused.

// An open tile three steps from each base on Verdant Divide (the #494 sites).
const SITE = { 0: [15, 36], 1: [56, 11] } as const;

type Tile = readonly [number, number];
const at = ([x, y]: Tile) => tileCenter(x, y);
const onTile = (entity: Entity, [x, y]: Tile) => {
  const tile = tileOf(entity);
  return tile.tileX === x && tile.tileY === y;
};

/** A bare battlefield with one trench dug by `trenchOwner` at `tile`. */
function withTrench(trenchOwner: PlayerId, tile: Tile): GameState {
  const state = createGame(2026, "verdant-divide");
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.players[0].credits = state.players[1].credits = 2000;
  const digger = spawnEntity(state, "soldier", trenchOwner, at(tile));
  expect(
    submitCommand(state, {
      type: "dig-trench",
      playerId: trenchOwner,
      tick: state.tick,
      sentinelId: digger.id,
      tileX: tile[0],
      tileY: tile[1],
    }),
  ).toEqual({ ok: true });
  step(state);
  expect(state.trenches).toEqual([
    { owner: trenchOwner, tileX: tile[0], tileY: tile[1] },
  ]);
  // The digger would otherwise occupy the trench the recruits should take.
  state.entities = state.entities.filter((e) => e.id !== digger.id);
  return state;
}

const setRally = (state: GameState, playerId: PlayerId, tile: Tile) =>
  submitCommand(state, {
    type: "set-rally",
    playerId,
    tick: state.tick,
    headquartersId: headquarters(state, playerId)!.id,
    destination: at(tile),
  });

/** Queues one unit and steps until it leaves the headquarters. */
function produce(state: GameState, owner: PlayerId, kind: UnitKind): Entity {
  expect(
    submitCommand(state, {
      type: "produce",
      playerId: owner,
      tick: state.tick,
      headquartersId: headquarters(state, owner)!.id,
      kind,
    }),
  ).toEqual({ ok: true });
  const before = new Set(state.entities.map((e) => e.id));
  for (let i = 0; i <= DEFINITIONS[kind].buildTicks + 1; i++) step(state);
  const unit = state.entities.find((e) => !before.has(e.id));
  expect(unit?.kind).toBe(kind);
  return unit!;
}

describe("rally points in friendly trenches (#506)", () => {
  it.each([0, 1] as const)(
    "player %i can rally into its own trench and new Sentinels entrench there",
    (owner) => {
      const tile = SITE[owner];
      const state = withTrench(owner, tile);
      // Before the fix: "Units cannot rally there."
      expect(setRally(state, owner, tile)).toEqual({ ok: true });
      step(state);
      expect(headquarters(state, owner)!.rally).toEqual(at(tile));

      const sentinel = produce(state, owner, "soldier");
      expect(sentinel.order).toMatchObject({
        type: "attack-move",
        destination: at(tile),
      });
      for (let i = 0; i < 400 && !onTile(sentinel, tile); i++) step(state);
      expect(onTile(sentinel, tile)).toBe(true);
      expect(isEntrenched(state, sentinel)).toBe(true);
    },
  );

  it.each([0, 1] as const)(
    "player %i's vehicles stop on open ground beside a trench rally point",
    (owner) => {
      const tile = SITE[owner];
      const state = withTrench(owner, tile);
      expect(setRally(state, owner, tile)).toEqual({ ok: true });
      step(state);
      const tank = produce(state, owner, "tank");
      expect(tank.order.type).toBe("attack-move");
      if (tank.order.type !== "attack-move") return;
      const goal = tank.order.destination;
      // Not the trench, but a nearby formation slot.
      expect(goal).not.toEqual(at(tile));
      const goalTile = tileOf(goal);
      expect(
        Math.max(
          Math.abs(goalTile.tileX - tile[0]),
          Math.abs(goalTile.tileY - tile[1]),
        ),
      ).toBeLessThanOrEqual(3);
      for (let i = 0; i < 600; i++) step(state);
      // It reaches its slot and never drives into the trench.
      expect(onTile(tank, [goalTile.tileX, goalTile.tileY])).toBe(true);
      expect(onTile(tank, tile)).toBe(false);
    },
  );

  it("still refuses a rally point in the enemy's trench without changing state", () => {
    const state = withTrench(1, SITE[0]);
    const before = serialize(state);
    expect(setRally(state, 0, SITE[0])).toEqual({
      ok: false,
      reason: "Units cannot rally there.",
    });
    expect(serialize(state)).toBe(before);
  });

  it("continues identically from a snapshot taken while recruits head into the trench", () => {
    const state = withTrench(0, SITE[0]);
    setRally(state, 0, SITE[0]);
    step(state);
    produce(state, 0, "soldier");
    const restored = restore(serialize(state));
    expect(headquarters(restored, 0)!.rally).toEqual(at(SITE[0]));
    for (let i = 0; i < 300; i++) {
      step(state);
      step(restored);
    }
    expect(hashState(restored)).toBe(hashState(state));
  });
});
