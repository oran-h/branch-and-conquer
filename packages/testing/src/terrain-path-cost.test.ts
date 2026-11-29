import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import {
  TERRAIN_MUD,
  TERRAIN_OPEN,
  TERRAIN_ROCK,
  TERRAIN_BRIDGE,
  TERRAIN_LAKE,
  TILE,
  type PlayerId,
} from "@bac/shared";
import {
  createGame,
  findPath,
  findPathToNearest,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { findPathTo } from "../../simulation/src/pathfinding";

describe("terrain route integration (#686)", () => {
  it("selects the faster action goal rather than the nearest by distance", () => {
    const state = createGame();
    state.entities = [];
    state.garrisons = [];
    state.map.terrain.fill(TERRAIN_ROCK);
    state.map.elevation?.fill(0);
    const index = (x: number, y: number) => y * state.map.width + x;
    // Two isolated corridors: five steps east through mud, six south on grass.
    for (let x = 10; x <= 15; x++)
      state.map.terrain[index(x, 10)] = TERRAIN_MUD;
    for (let y = 10; y <= 16; y++)
      state.map.terrain[index(10, y)] = TERRAIN_OPEN;
    state.map.terrain[index(15, 10)] = TERRAIN_OPEN;
    const goals = [index(15, 10), index(10, 16)];
    const start = tileCenter(10, 10);

    expect(findPathToNearest(state, start, goals).at(-1)).toEqual(
      tileCenter(10, 16),
    );
    expect(
      findPathTo(state, start, (p) =>
        goals.includes(index(Math.floor(p.x / TILE), Math.floor(p.y / TILE))),
      ).at(-1),
    ).toEqual(tileCenter(10, 16));
  });

  it("recalculates costs when slow terrain is cleared between searches", () => {
    const state = createGame();
    state.entities = [];
    state.garrisons = [];
    state.map.terrain.fill(TERRAIN_OPEN);
    state.map.elevation?.fill(0);
    for (let x = 12; x <= 18; x++)
      state.map.terrain[10 * state.map.width + x] = TERRAIN_MUD;
    const from = tileCenter(10, 10);
    const to = tileCenter(20, 10);
    expect(findPath(state, from, to).some((p) => p.y !== from.y)).toBe(true);

    state.map.terrain.fill(TERRAIN_OPEN);
    const cleared = findPath(state, from, to);
    expect(cleared).toHaveLength(10);
    expect(cleared.every((p) => p.y === from.y)).toBe(true);
  });

  it("leaves water-domain distance routing unchanged", () => {
    const state = createGame();
    state.entities = [];
    state.garrisons = [];
    // Both a bridge and water are legal for ships. Their speed is unchanged.
    state.map.terrain.fill(TERRAIN_LAKE);
    for (let x = 12; x <= 18; x++)
      state.map.terrain[10 * state.map.width + x] = TERRAIN_BRIDGE;
    const route = findPath(
      state,
      tileCenter(10, 10),
      tileCenter(20, 10),
      new Set(),
      "water",
    );
    expect(route).toHaveLength(10);
    expect(route.every((p) => p.y === tileCenter(10, 10).y)).toBe(true);
  });

  it.each([0, 1] as const)(
    "continues and replays an actual-map detour identically for owner %i",
    (owner: PlayerId) => {
      const state = createGame(2026, "verdant-divide");
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      const point = (x: number, y: number) =>
        owner === 0
          ? tileCenter(x, y)
          : tileCenter(state.map.width - 1 - x, state.map.height - 1 - y);
      const unit = spawnEntity(state, "soldier", owner, point(12, 25));
      expect(
        submitCommand(state, {
          type: "move",
          entityIds: [unit.id],
          playerId: owner,
          tick: 0,
          destination: point(18, 25),
        }),
      ).toEqual({ ok: true });
      const replay = restore(serialize(state));
      for (let tick = 0; tick < 20; tick++) {
        step(state);
        step(replay);
        expect(serialize(replay)).toBe(serialize(state));
      }
      expect(unit.order.type).toBe("move");
      const resumed = restore(serialize(state));
      for (let tick = 0; tick < 100; tick++) {
        step(state);
        step(replay);
        step(resumed);
        expect(serialize(replay)).toBe(serialize(state));
        expect(serialize(resumed)).toBe(serialize(state));
      }
      expect(unit.order.type).toBe("idle");
    },
  );
});
