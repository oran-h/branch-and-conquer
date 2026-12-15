import { describe, expect, it } from "vitest";
import {
  createGame,
  findPath,
  findPathTo,
  findRoute,
  findRouteTo,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  walkable,
} from "@bac/simulation";
import { DEFINITIONS, tileCenter } from "@bac/content";
import {
  TERRAIN_MUD,
  TILE,
  type Entity,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { routeClearance } from "../../simulation/src/systems/movement";

/** Ground units that walk routes (Drones fly, buildings stay put). */
const WALKERS = [
  "soldier",
  "shielded-sentinel",
  "medic",
  "harvester",
  "tank",
  "artillery",
] as const;

/** The default map with no rocks, no deposits and only the two headquarters. */
function openField(): GameState {
  const state = createGame();
  state.map = {
    ...state.map,
    terrain: state.map.terrain.map(() => 0),
    // Flat, too: the map's high ground and valleys (#131) would wall it off.
    elevation: state.map.terrain.map(() => 0),
    deposits: [],
  };
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

function rock(state: GameState, x: number, y: number) {
  state.map.terrain[y * state.map.width + x] = 1;
}

function order(state: GameState, unit: Entity, destination: Point) {
  submitCommand(state, {
    type: "move",
    playerId: unit.owner as PlayerId,
    tick: state.tick,
    entityIds: [unit.id],
    destination,
  });
}

/** Length of the polyline from `from` through each waypoint. */
function length(from: Point, route: readonly Point[]): number {
  let total = 0,
    at = from;
  for (const p of route) {
    total += Math.hypot(p.x - at.x, p.y - at.y);
    at = p;
  }
  return total;
}

/** How far a unit's center is from the nearest blocked tile, within 3 tiles. */
function gapToBlocked(state: GameState, p: Point): number {
  const tx = Math.floor(p.x / TILE),
    ty = Math.floor(p.y / TILE);
  let gap = Infinity;
  for (let y = ty - 3; y <= ty + 3; y++)
    for (let x = tx - 3; x <= tx + 3; x++) {
      if (walkable(state, x, y)) continue;
      const nx = Math.max(x * TILE, Math.min(p.x, (x + 1) * TILE));
      const ny = Math.max(y * TILE, Math.min(p.y, (y + 1) * TILE));
      gap = Math.min(gap, Math.hypot(p.x - nx, p.y - ny));
    }
  return gap;
}

/** Steps until the unit stops moving; returns the ticks taken. */
function walk(
  state: GameState,
  unit: Entity,
  each: () => void = () => {},
  limit = 2000,
): number {
  for (let t = 1; t <= limit; t++) {
    step(state);
    each();
    if (unit.order.type !== "move") return t;
  }
  return limit;
}

describe("straight routes at any angle (#288)", () => {
  it("crosses open ground in one straight line", () => {
    const state = openField();
    const unit = spawnEntity(state, "soldier", 0, tileCenter(5, 5));
    order(state, unit, tileCenter(25, 12));
    step(state);
    // One waypoint: the destination itself, not 20 tile steps.
    expect(unit.movement!.path).toEqual([tileCenter(25, 12)]);
    // Every step points the same way.
    const headings = new Set<number>();
    walk(state, unit, () => headings.add(Math.round(unit.facing * 100)));
    expect(headings.size).toBe(1);
  });

  it("arrives sooner than the 45-degree tile path on an open diagonal", () => {
    const state = openField();
    const from = tileCenter(5, 5),
      to = tileCenter(25, 12);
    const unit = spawnEntity(state, "soldier", 0, from);
    order(state, unit, to);
    const ticks = walk(state, unit);
    const speed = DEFINITIONS.soldier.movement!.speed;
    const straight = Math.hypot(to.x - from.x, to.y - from.y);
    const tilePath = length(from, findPath(state, from, to));
    expect(tilePath).toBeGreaterThan(straight);
    // At most a couple of ticks over the straight-line time, and clearly
    // under the tile path's.
    expect(ticks).toBeLessThanOrEqual(Math.ceil(straight / speed) + 2);
    expect(ticks).toBeLessThan(Math.floor(tilePath / speed));
  });

  it("is never longer than the tile path, and only uses its tiles", () => {
    // Real map: rocks, both bases. Fixed pairs of open tiles.
    const state = createGame();
    const { width, height } = state.map;
    const open: Point[] = [];
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (walkable(state, x, y)) open.push(tileCenter(x, y));
    let seed = 7;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return open[seed % open.length]!;
    };
    let shorter = 0;
    for (let i = 0; i < 300; i++) {
      const from = next(),
        to = next();
      const path = findPath(state, from, to);
      const route = findRoute(state, from, to, 345);
      expect(route.length > 0).toBe(path.length > 0);
      if (!path.length) continue;
      expect(route.at(-1)).toEqual(path.at(-1));
      const tiles = new Set(path.map((p) => `${p.x},${p.y}`));
      for (const p of route) expect(tiles.has(`${p.x},${p.y}`)).toBe(true);
      // (The tolerance only absorbs floating-point summation.)
      expect(length(from, route)).toBeLessThanOrEqual(
        length(from, path) + 1e-6,
      );
      if (length(from, route) < length(from, path) - 1) shorter++;
    }
    // Most routes on this map get shorter; none get longer.
    expect(shorter).toBeGreaterThan(150);
  });

  it("turns around a rock without cutting its corner, for every unit and both owners", () => {
    for (const owner of [0, 1] as const)
      for (const kind of WALKERS) {
        const state = openField();
        // A 3×3 rock between the start and the goal, plus a lone rock
        // beside the way round it.
        for (let y = 9; y <= 11; y++)
          for (let x = 15; x <= 17; x++) rock(state, x, y);
        rock(state, 14, 13);
        const unit = spawnEntity(state, kind, owner, tileCenter(12, 10));
        order(state, unit, tileCenter(20, 10));
        const radius = DEFINITIONS[kind].radius;
        let closest = Infinity;
        walk(state, unit, () => {
          closest = Math.min(closest, gapToBlocked(state, unit));
        });
        expect(Math.floor(unit.x / TILE), `${kind} ${owner}`).toBe(20);
        expect(closest, `${kind} ${owner}`).toBeGreaterThanOrEqual(radius);
      }
  });

  it("keeps its distance from building corners too", () => {
    const state = openField();
    spawnEntity(state, "turret", 1, tileCenter(16, 10));
    for (const kind of WALKERS) {
      const unit = spawnEntity(state, kind, 0, tileCenter(14, 8));
      order(state, unit, tileCenter(18, 12));
      step(state);
      // The diagonal would brush the turret: the route bends round it.
      expect(unit.movement!.path.length, kind).toBeGreaterThan(1);
      let closest = Infinity;
      walk(state, unit, () => {
        closest = Math.min(closest, gapToBlocked(state, unit));
      });
      expect(closest, kind).toBeGreaterThanOrEqual(DEFINITIONS[kind].radius);
      state.entities = state.entities.filter((e) => e !== unit);
    }
  });

  it("straightens area routes too (#284's firing range and unloading goals)", () => {
    const state = openField();
    // Within three tiles of a far point: the tile path takes many steps,
    // the walked route one straight line.
    const target = tileCenter(30, 20);
    const accepts = (p: Point) =>
      Math.hypot(p.x - target.x, p.y - target.y) <= 3 * TILE;
    const from = tileCenter(5, 6);
    const path = findPathTo(state, from, accepts);
    const route = findRouteTo(state, from, accepts, DEFINITIONS.soldier.radius);
    expect(path.length).toBeGreaterThan(15);
    expect(route).toHaveLength(1);
    expect(route[0]).toEqual(path.at(-1));
    expect(accepts(route[0]!)).toBe(true);
  });

  it("walks straight down a one-tile corridor, even as the widest unit", () => {
    const state = openField();
    for (let x = 10; x <= 20; x++) {
      rock(state, x, 9);
      rock(state, x, 11);
    }
    const unit = spawnEntity(state, "artillery", 0, tileCenter(8, 10));
    order(state, unit, tileCenter(22, 10));
    step(state);
    expect(routeClearance(unit)).toBeLessThan(TILE / 2);
    expect(unit.movement!.path).toEqual([tileCenter(22, 10)]);
    walk(state, unit);
    expect(unit.y).toBe(tileCenter(22, 10).y);
  });

  it("bends through a narrow gap and goes straight on either side", () => {
    // A wall across the field with a one-tile gap: the route bends at the
    // gap and is straight on either side, a few waypoints instead of 14.
    const state = openField();
    for (let y = 2; y <= 25; y++) if (y !== 14) rock(state, 15, y);
    const unit = spawnEntity(state, "soldier", 0, tileCenter(8, 6));
    order(state, unit, tileCenter(22, 20));
    step(state);
    expect(findPath(state, unit, tileCenter(22, 20)).length).toBeGreaterThan(
      12,
    );
    expect(unit.movement!.path.length).toBeGreaterThan(1);
    expect(unit.movement!.path.length).toBeLessThanOrEqual(4);
    let closest = Infinity;
    walk(state, unit, () => {
      closest = Math.min(closest, gapToBlocked(state, unit));
    });
    expect(Math.floor(unit.x / TILE)).toBe(22);
    expect(closest).toBeGreaterThanOrEqual(DEFINITIONS.soldier.radius);
  });

  it("stops exactly at a destination inside the goal tile", () => {
    const state = openField();
    const unit = spawnEntity(state, "soldier", 0, tileCenter(5, 5));
    const destination = { x: 20_150, y: 9_820 };
    order(state, unit, destination);
    step(state);
    expect(unit.movement!.path).toEqual([destination]);
  });

  it("is the same route on every run and continues identically from a snapshot", () => {
    const run = () => {
      const state = createGame();
      const units = WALKERS.map((kind, i) =>
        spawnEntity(state, kind, (i % 2) as PlayerId, tileCenter(20 + i, 20)),
      );
      units.forEach((unit, i) =>
        order(state, unit, tileCenter(40 - i, 30 + i)),
      );
      for (let t = 0; t < 60; t++) step(state);
      return state;
    };
    const a = run(),
      b = run();
    expect(hashState(a)).toBe(hashState(b));
    const copy = restore(serialize(a));
    for (let t = 0; t < 300; t++) {
      step(a);
      step(copy);
    }
    expect(hashState(copy)).toBe(hashState(a));
    for (const e of a.entities) {
      expect(Number.isInteger(e.x)).toBe(true);
      expect(Number.isInteger(e.y)).toBe(true);
    }
  });

  it.each([0, 1] as const)(
    "keeps the terrain-weighted detour round mud even when it starts on mud (#686), for owner %i",
    (owner) => {
      // A Sentinel on a mud tile (18, 20) is sent along row 20, across a
      // separate band of mud (x 22-37, y 17-23). The search goes round the
      // band; a shortcut from its mud start must not cut back through it.
      // Half-turned for the second player.
      const state = openField();
      state.garrisons = [];
      const { width, height } = state.map;
      const at = (x: number, y: number): [number, number] =>
        owner === 0 ? [x, y] : [width - 1 - x, height - 1 - y];
      const point = (x: number, y: number): Point =>
        owner === 0 ? { x, y } : { x: width * TILE - x, y: height * TILE - y };
      const mud = (x: number, y: number) => {
        const [mx, my] = at(x, y);
        state.map.terrain[my * width + mx] = TERRAIN_MUD;
      };
      mud(18, 20);
      for (let y = 17; y <= 23; y++) for (let x = 22; x <= 37; x++) mud(x, y);
      const unit = spawnEntity(state, "soldier", owner, point(18500, 20500));
      unit.order = { type: "idle" };
      const goal = point(42500, 20500);
      order(state, unit, goal);
      let ticks = 0;
      while (
        Math.hypot(unit.x - goal.x, unit.y - goal.y) > 160 &&
        ticks < 600
      ) {
        step(state);
        ticks++;
      }
      // The weighted detour arrives in 327 ticks with tile paths; the line
      // through the band took 437. Straightening may only make it sooner.
      expect(ticks).toBeLessThanOrEqual(327);
    },
  );
});
