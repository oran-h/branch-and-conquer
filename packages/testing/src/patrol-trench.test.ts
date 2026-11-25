import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import {
  createGame,
  hashState,
  isEntrenched,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
} from "@bac/simulation";
import type { Entity, GameState, PlayerId } from "@bac/shared";

// #494: friendly infantry may stand in their own trench, so a patrol may start
// or end there; enemy infantry and vehicles are still kept out.

// Each side's trench tile and an open tile three steps toward the map centre,
// on Verdant Divide near that side's base (the issue's reproduction tiles).
const SITES = {
  0: { trench: [12, 36], open: [15, 36] },
  1: { trench: [59, 11], open: [56, 11] },
} as const;

type Tile = readonly [number, number];
const at = ([x, y]: Tile) => tileCenter(x, y);

function fixture(owner: PlayerId) {
  const { trench, open } = SITES[owner];
  const state = createGame(2026, "verdant-divide");
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.players[owner].credits = 1000;
  const digger = spawnEntity(state, "soldier", owner, at(trench));
  expect(
    submitCommand(state, {
      type: "dig-trench",
      playerId: owner,
      tick: state.tick,
      sentinelId: digger.id,
      tileX: trench[0],
      tileY: trench[1],
    }),
  ).toEqual({ ok: true });
  step(state);
  expect(state.trenches).toEqual([
    { owner, tileX: trench[0], tileY: trench[1] },
  ]);
  return { state, digger, trench, open };
}

const patrol = (
  state: GameState,
  playerId: PlayerId,
  units: Entity[],
  [x, y]: readonly [number, number],
) =>
  submitCommand(state, {
    type: "patrol",
    playerId,
    tick: state.tick,
    entityIds: units.map(({ id }) => id),
    destination: tileCenter(x, y),
  });

const onTile = (entity: Entity, [x, y]: readonly [number, number]) => {
  const tile = tileOf(entity);
  return tile.tileX === x && tile.tileY === y;
};

/** Runs the patrol and records how often it turned and whether it reached each end. */
function run(
  state: GameState,
  unit: Entity,
  trench: readonly [number, number],
  open: readonly [number, number],
  ticks: number,
) {
  let turns = 0,
    inTrench = 0,
    atOpen = 0;
  for (let tick = 0; tick < ticks; tick++) {
    const before = unit.order;
    step(state);
    expect(unit.order.type).toBe("patrol");
    if (
      unit.order.type === "patrol" &&
      before.type === "patrol" &&
      unit.order.returning !== before.returning
    )
      turns++;
    if (onTile(unit, trench) && isEntrenched(state, unit)) inTrench++;
    if (onTile(unit, open)) atOpen++;
  }
  return { turns, inTrench, atOpen };
}

describe("patrols and friendly trenches (#494)", () => {
  it.each([0, 1] as const)(
    "player %i patrols out of its own trench and keeps returning to it",
    (owner) => {
      const { state, digger, trench, open } = fixture(owner);
      expect(isEntrenched(state, digger)).toBe(true);
      expect(patrol(state, owner, [digger], open)).toEqual({ ok: true });
      step(state);
      // Before the fix the patrol ended here: the trench origin looked blocked.
      expect(digger.order).toMatchObject({
        type: "patrol",
        origin: at(trench),
        destination: at(open),
      });
      const resumed = restore(serialize(state));
      const seen = run(state, digger, trench, open, 600);
      expect(seen.turns).toBeGreaterThanOrEqual(4);
      expect(seen.inTrench).toBeGreaterThan(0);
      expect(seen.atOpen).toBeGreaterThan(0);
      // A snapshot taken mid-patrol continues identically.
      for (let tick = 0; tick < 600; tick++) step(resumed);
      expect(hashState(resumed)).toBe(hashState(state));
    },
  );

  it.each([0, 1] as const)(
    "player %i patrols from open ground into its own trench and back",
    (owner) => {
      const { state, digger, trench, open } = fixture(owner);
      const walker = spawnEntity(state, "medic", owner, at(open));
      // Move the digger off the trench so the walker is the only one using it.
      Object.assign(digger, tileCenter(open[0], open[1] + 2));
      // Before the fix: "Choose a reachable patrol destination."
      expect(patrol(state, owner, [walker], trench)).toEqual({ ok: true });
      step(state);
      expect(walker.order).toMatchObject({
        type: "patrol",
        origin: at(open),
        destination: at(trench),
      });
      const seen = run(state, walker, trench, open, 600);
      expect(seen.turns).toBeGreaterThanOrEqual(4);
      expect(seen.inTrench).toBeGreaterThan(0);
      expect(seen.atOpen).toBeGreaterThan(0);
    },
  );

  it.each([0, 1] as const)(
    "keeps enemy infantry and player %i's own vehicles out of its trench",
    (owner) => {
      const { state, digger, trench, open } = fixture(owner);
      const enemy: PlayerId = owner === 0 ? 1 : 0;
      Object.assign(digger, tileCenter(open[0], open[1] + 2));
      const refused = {
        ok: false,
        reason: "Choose a reachable patrol destination.",
      };
      const intruder = spawnEntity(state, "soldier", enemy, at(open));
      expect(patrol(state, enemy, [intruder], trench)).toEqual(refused);
      const tank = spawnEntity(
        state,
        "tank",
        owner,
        tileCenter(open[0], open[1] - 2),
      );
      expect(patrol(state, owner, [tank], trench)).toEqual(refused);
      // A mixed group is refused as a whole when one member cannot reach the end.
      expect(patrol(state, owner, [digger, tank], trench)).toEqual(refused);
      // A flyer still patrols over the trench like any other tile.
      const helicopter = spawnEntity(state, "aircraft", owner, at(open));
      expect(patrol(state, owner, [helicopter], trench)).toEqual({ ok: true });
    },
  );
});
