import { tileCenter } from "@bac/content";
import { TILE, type GameState, type PlayerId } from "@bac/shared";
import { describe, expect, it } from "vitest";
import { createGame, spawnEntity, step, submitCommand } from "@bac/simulation";
import { advance } from "./index";

// #911: a board-cable-car order ends when the platform can no longer be
// reached, instead of tying the unit up forever; a platform that is only
// occupied for now still makes it wait, and ordinary boarding is unchanged.

const OWNERS = [0, 1] as const;
/** Station tiles; each owner boards at its own side's station. */
const STATION_TILES = [
  [10, 7],
  [28, 8],
] as const;
/** Same offsets as the platform in cable-car.ts. */
const PLATFORM_OFFSETS = [
  [0, 0],
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
] as const;
const CLIFF = 2;

/** An open map with the two stations joined by a cliff strip (as cable-car.test.ts). */
function fixture(): GameState {
  const state = createGame();
  state.garrisons = [];
  state.entities = state.entities.filter(
    (unit) => unit.kind === "headquarters",
  );
  state.map.terrain.fill(0);
  state.map.cableCar = {
    stations: STATION_TILES.map(([x, y]) => tileCenter(x, y)) as [
      ReturnType<typeof tileCenter>,
      ReturnType<typeof tileCenter>,
    ],
  };
  for (let y = 6; y <= 9; y++)
    for (let x = 11; x <= 27; x++)
      state.map.terrain[y * state.map.width + x] = CLIFF;
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  return state;
}

const setCliff = (state: GameState, x: number, y: number) => {
  state.map.terrain[y * state.map.width + x] = CLIFF;
};

/** The station's platform tiles that are walkable in the fixture. */
function platformTiles(state: GameState, owner: PlayerId) {
  const [sx, sy] = STATION_TILES[owner];
  return PLATFORM_OFFSETS.map(([dx, dy]) => [sx + dx, sy + dy] as const).filter(
    ([x, y]) => state.map.terrain[y * state.map.width + x] === 0,
  );
}

/** A Sentinel of `owner` six tiles south of its station, ordered to board. */
function boarder(state: GameState, owner: PlayerId) {
  const [sx, sy] = STATION_TILES[owner];
  const unit = spawnEntity(state, "soldier", owner, tileCenter(sx, sy + 6));
  expect(
    submitCommand(state, {
      type: "board-cable-car",
      playerId: owner,
      tick: state.tick,
      station: owner,
      entityIds: [unit.id],
    }),
  ).toEqual({ ok: true });
  step(state);
  expect(unit.order.type).toBe("board-cable-car");
  return unit;
}

describe("cable car boarding that can no longer reach the platform (#911)", () => {
  it.each(OWNERS)(
    "a boarder walled in after its order stops instead of waiting forever (owner %i)",
    (owner) => {
      const state = fixture();
      const unit = boarder(state, owner);
      const [ux, uy] = [Math.floor(unit.x / TILE), Math.floor(unit.y / TILE)];
      // A newly blocked approach: cliff on every tile around the boarder.
      for (let y = uy - 1; y <= uy + 1; y++)
        for (let x = ux - 1; x <= ux + 1; x++)
          if (x !== ux || y !== uy) setCliff(state, x, y);
      advance(state, 60);
      expect(unit.order).toEqual({ type: "idle" });
      expect(state.cableCar?.journey).toBeUndefined();
    },
  );

  it.each(OWNERS)(
    "a boarder whose whole platform becomes unwalkable stops (owner %i)",
    (owner) => {
      const state = fixture();
      const unit = boarder(state, owner);
      for (const [x, y] of platformTiles(state, owner)) setCliff(state, x, y);
      advance(state, 60);
      expect(unit.order).toEqual({ type: "idle" });
    },
  );

  it.each(OWNERS)(
    "a platform that is only occupied keeps the boarder waiting, then it boards (owner %i)",
    (owner) => {
      const state = fixture();
      const unit = boarder(state, owner);
      const order = unit.order as { destination: { x: number; y: number } };
      const reservedTile = [
        Math.floor(order.destination.x / TILE),
        Math.floor(order.destination.y / TILE),
      ];
      // Its slot is built over, and every other slot is taken by a friendly
      // Tank: no slot is free now, but the platform is still reachable.
      const blockers = platformTiles(state, owner)
        .filter(([x, y]) => x !== reservedTile[0] || y !== reservedTile[1])
        .map(([x, y]) => spawnEntity(state, "tank", owner, tileCenter(x, y)));
      setCliff(state, reservedTile[0]!, reservedTile[1]!);
      advance(state, 100);
      expect(unit.order.type).toBe("board-cable-car");
      // Once the Tanks drive off, the same order carries on to the other side.
      for (const blocker of blockers) blocker.y += 12 * TILE;
      advance(state, 400);
      expect(state.entities.some((e) => e.id === unit.id)).toBe(true);
      const other = STATION_TILES[owner === 0 ? 1 : 0][0];
      expect(Math.abs(unit.x - tileCenter(other, 0).x)).toBeLessThan(3 * TILE);
      expect(unit.order).toEqual({ type: "idle" });
    },
  );

  it.each(OWNERS)(
    "ordinary boarding still carries the unit to the other station (owner %i)",
    (owner) => {
      const state = fixture();
      const unit = boarder(state, owner);
      advance(state, 400);
      const other = STATION_TILES[owner === 0 ? 1 : 0][0];
      expect(Math.abs(unit.x - tileCenter(other, 0).x)).toBeLessThan(3 * TILE);
      expect(unit.order).toEqual({ type: "idle" });
    },
  );
});
