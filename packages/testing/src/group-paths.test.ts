import { describe, expect, it, vi } from "vitest";
import { FOOTPRINT, tileCenter } from "@bac/content";
import {
  createGame,
  findPath,
  findPathToNearest,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type GameState, type Point } from "@bac/shared";

// Count every path search made while a tick runs, without changing results.
vi.mock("../../simulation/src/pathfinding", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../simulation/src/pathfinding")>();
  return {
    ...actual,
    findPath: vi.fn(actual.findPath),
    findPathTo: vi.fn(actual.findPathTo),
    findPathToNearest: vi.fn(actual.findPathToNearest),
  };
});
const pathfinding = await import("../../simulation/src/pathfinding");
const searches = () =>
  vi.mocked(pathfinding.findPath).mock.calls.length +
  vi.mocked(pathfinding.findPathTo).mock.calls.length +
  vi.mocked(pathfinding.findPathToNearest).mock.calls.length;

const tileIndex = (state: GameState, point: Point) =>
  Math.floor(point.y / TILE) * state.map.width + Math.floor(point.x / TILE);

/** Movement cost of a path from `from`: 10 per straight step, 14 per diagonal. */
function cost(from: Point, path: Point[]): number {
  let total = 0;
  let x = Math.floor(from.x / TILE),
    y = Math.floor(from.y / TILE);
  for (const point of path) {
    const nx = Math.floor(point.x / TILE),
      ny = Math.floor(point.y / TILE);
    total += nx !== x && ny !== y ? 14 : 10;
    x = nx;
    y = ny;
  }
  return total;
}

/**
 * Twelve Sentinels spread out beside blue's base, as in the opponent's first
 * wave, ordered onto red's headquarters: one free edge tile each.
 */
function groupAttack() {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const blue = headquarters(state, 0)!;
  const red = headquarters(state, 1)!;
  const units = Array.from({ length: 12 }, (_, i) =>
    spawnEntity(
      state,
      "soldier",
      0,
      tileCenter(
        Math.floor(blue.x / TILE) + 3 + 2 * (i % 4),
        Math.floor(blue.y / TILE) - 3 + 2 * Math.floor(i / 4),
      ),
    ),
  );
  expect(
    submitCommand(state, {
      type: "attack-move",
      playerId: 0,
      tick: state.tick,
      destination: { x: red.x, y: red.y },
      entityIds: units.map((u) => u.id),
    }).ok,
  ).toBe(true);
  return { state, red, units };
}

describe("finding the nearest of several goals (#345)", () => {
  const state = createGame();
  const from = tileCenter(10, 30);
  const goals = [
    [40, 12],
    [20, 40],
    [60, 30],
    [15, 20],
  ].map(([x, y]) => y! * state.map.width + x!);

  it("ends on the goal with the cheapest path, at that path's cost", () => {
    const path = findPathToNearest(state, from, goals);
    const best = Math.min(
      ...goals.map((goal) => {
        const tile = tileCenter(
          goal % state.map.width,
          Math.floor(goal / state.map.width),
        );
        const direct = findPath(state, from, tile);
        return direct.length ? cost(from, direct) : Infinity;
      }),
    );
    expect(path.length).toBeGreaterThan(0);
    expect(goals).toContain(tileIndex(state, path.at(-1)!));
    expect(cost(from, path)).toBe(best);
  });

  it("returns no path without goals, and stays put on a goal", () => {
    expect(findPathToNearest(state, from, [])).toEqual([]);
    const here = tileIndex(state, from);
    expect(findPathToNearest(state, from, [here, ...goals])).toEqual([
      tileCenter(10, 30),
    ]);
  });

  it("gives the same answer in any goal order", () => {
    const forward = findPathToNearest(state, from, goals);
    expect(findPathToNearest(state, from, [...goals].reverse())).toEqual(
      forward,
    );
  });
});

describe("a group ordered onto a building (#345)", () => {
  it("makes one search per unit to choose its edge tile, not one per tile", () => {
    const { state, units } = groupAttack();
    vi.clearAllMocks();
    step(state);
    // One search per unit to pick its free edge tile, plus at most one more
    // when it starts walking there. The old code searched once per edge tile.
    expect(searches()).toBeLessThanOrEqual(units.length * 2);
  });

  it("gives every unit its own free tile beside the headquarters", () => {
    const { state, red, units } = groupAttack();
    step(state);
    const half = FOOTPRINT.headquarters;
    const rx = Math.floor(red.x / TILE),
      ry = Math.floor(red.y / TILE);
    const tiles = units.map((unit) => {
      expect(unit.order.type).toBe("attack-move");
      const { destination } = unit.order as { destination: Point };
      const x = Math.floor(destination.x / TILE),
        y = Math.floor(destination.y / TILE);
      const ring = Math.max(Math.abs(x - rx), Math.abs(y - ry));
      expect(ring).toBe(half + 1);
      return `${x},${y}`;
    });
    expect(new Set(tiles).size).toBe(units.length);
  });

  it("chooses the same tiles after restoring a snapshot", () => {
    const { state } = groupAttack();
    const copy = restore(serialize(state));
    step(state);
    step(copy);
    expect(serialize(copy)).toBe(serialize(state));
  });
});
