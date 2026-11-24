import { describe, expect, it } from "vitest";
import {
  createGame,
  findPath,
  HARVESTER_UNSTICK_TICKS,
  siteCheck,
  tileOf,
  walkable,
  hashState,
  headquarters,
  passesThrough,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { DEFINITIONS, tileCenter } from "@bac/content";
import { TILE, type GameState, type Point } from "@bac/shared";
import { advance } from "./index";
import { productionExitTiles } from "../../simulation/src/systems/spawn-perimeter";
import { setOrder } from "../../simulation/src/orders";
import { occupiedTiles } from "../../simulation/src/systems/movement";

const tile = (p: Point): [number, number] => [
  Math.floor(p.x / TILE),
  Math.floor(p.y / TILE),
];

/**
 * The default map with no rocks and only the two headquarters (the match
 * ends without them): open ground away from the bases.
 */
function openField(): GameState {
  const state = createGame();
  state.map = { ...state.map, terrain: state.map.terrain.map(() => 0) };
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

function rock(state: GameState, x: number, y: number) {
  state.map.terrain[y * state.map.width + x] = 1;
}

/** Each step of a path, with the tile it starts from. */
function steps(from: Point, path: Point[]) {
  return path.map((p, i) => [tile(i ? path[i - 1]! : from), tile(p)] as const);
}

describe("pathfinding: A* with diagonal moves (#221)", () => {
  it("takes a straight diagonal across open ground", () => {
    const state = openField();
    const path = findPath(state, tileCenter(10, 5), tileCenter(15, 10));
    expect(path.map(tile)).toEqual([11, 12, 13, 14, 15].map((x) => [x, x - 5]));
  });

  it("finds the shortest mix of diagonal and straight steps", () => {
    const state = openField();
    // Three diagonal and four straight steps, seven in all; a straight-only
    // path would need ten.
    const path = findPath(state, tileCenter(10, 5), tileCenter(17, 8));
    expect(path).toHaveLength(7);
    expect(path.at(-1)).toEqual(tileCenter(17, 8));
  });

  it("prices a diagonal step at 14 and a straight one at 10", () => {
    const state = openField();
    // Eight across and one down: the cheapest route is one diagonal and seven
    // straight steps (84). Priced like a straight step, a diagonal would make
    // a zig-zag through several diagonals look just as short.
    const path = findPath(state, tileCenter(9, 10), tileCenter(17, 11));
    const diagonals = steps(tileCenter(9, 10), path).filter(
      ([[x0, y0], [x1, y1]]) => x0 !== x1 && y0 !== y1,
    ).length;
    expect(path).toHaveLength(8);
    expect(diagonals).toBe(1);
  });

  it("never cuts the corner of a rock", () => {
    const state = openField();
    rock(state, 11, 5);
    const path = findPath(state, tileCenter(10, 5), tileCenter(11, 6));
    // The diagonal would pass the rock's corner, so it goes around it.
    expect(path.map(tile)).toEqual([
      [10, 6],
      [11, 6],
    ]);
    for (const [[ax, ay], [bx, by]] of steps(tileCenter(10, 5), path))
      if (ax !== bx && ay !== by) {
        expect(state.map.terrain[ay * state.map.width + bx]).toBe(0);
        expect(state.map.terrain[by * state.map.width + ax]).toBe(0);
      }
  });

  it("reaches only what straight steps could: no squeezing through a diagonal gap", () => {
    const state = openField();
    // A tile walled in on its four sides, open only at its corners.
    for (const [x, y] of [
      [12, 11],
      [11, 12],
      [13, 12],
      [12, 13],
    ] as const)
      rock(state, x, y);
    expect(findPath(state, tileCenter(5, 5), tileCenter(12, 12))).toEqual([]);
  });

  it("does not squeeze diagonally past a unit it is avoiding", () => {
    const state = openField();
    const width = state.map.width;
    const occupied = new Set([5 * width + 11]);
    const path = findPath(
      state,
      tileCenter(10, 5),
      tileCenter(11, 6),
      occupied,
    );
    expect(path.map(tile)).toEqual([
      [10, 6],
      [11, 6],
    ]);
  });

  it("moves no faster diagonally than straight", () => {
    const speed = (to: Point) => {
      const state = openField();
      const unit = spawnEntity(state, "soldier", 0, tileCenter(10, 5));
      unit.order = { type: "move", destination: to };
      let fastest = 0;
      for (let t = 0; t < 40; t++) {
        const before = { x: unit.x, y: unit.y };
        step(state);
        fastest = Math.max(
          fastest,
          Math.hypot(unit.x - before.x, unit.y - before.y),
        );
      }
      return fastest;
    };
    const limit = DEFINITIONS.soldier.speed;
    // Rounding to integer positions can add under one unit per axis.
    expect(speed(tileCenter(20, 15))).toBeLessThanOrEqual(limit + 1);
    expect(speed(tileCenter(20, 5))).toBeLessThanOrEqual(limit + 1);
    expect(speed(tileCenter(20, 15))).toBeGreaterThan(limit - 2);
  });

  it("always returns the same path for the same inputs", () => {
    const first = createGame(),
      second = createGame();
    // Across the whole map: from a blue Sentinel to a red one.
    const sentinel = (owner: number) =>
      first.entities.find((e) => e.owner === owner && e.kind === "soldier")!;
    const [from, to] = [sentinel(0), sentinel(1)];
    const a = findPath(first, from, to);
    const b = findPath(second, from, to);
    expect(a.length).toBeGreaterThan(0);
    expect(a).toEqual(b);
    expect(findPath(first, from, to)).toEqual(a);
  });

  it("continues a diagonal walk identically from a snapshot", () => {
    const state = openField();
    const unit = spawnEntity(state, "soldier", 0, tileCenter(5, 5));
    submitCommand(state, {
      type: "move",
      playerId: 0,
      tick: 0,
      entityIds: [unit.id],
      destination: tileCenter(15, 15),
    });
    advance(state, 20);
    const copy = restore(serialize(state));
    advance(state, 200);
    advance(copy, 200);
    expect(hashState(copy)).toBe(hashState(state));
    expect(tile(unit)).toEqual([15, 15]);
  });
});

describe("Harvesters and their own side's units (#221, #222)", () => {
  /** A Harvester walking east along row 10 into a wall of three units. */
  function walk(wall: "own harvesters" | "own sentinels" | "enemy harvesters") {
    const state = openField();
    const harvester = spawnEntity(state, "harvester", 0, tileCenter(5, 10));
    harvester.order = { type: "move", destination: tileCenter(12, 10) };
    for (const y of [9, 10, 11])
      spawnEntity(
        state,
        wall === "own sentinels" ? "soldier" : "harvester",
        wall === "enemy harvesters" ? 1 : 0,
        tileCenter(8, y),
      ).order = { type: "idle" };
    let blocked = 0;
    for (let t = 0; t < 400 && harvester.order.type === "move"; t++) {
      step(state);
      if (harvester.blockedTicks > 0) blocked++;
    }
    return { harvester, blocked };
  }

  it("passes only its own units: never buildings, enemies, or as a combat unit", () => {
    const state = openField();
    const at = (
      kind: Parameters<typeof spawnEntity>[1],
      owner: 0 | 1,
      x = 30,
    ) => spawnEntity(state, kind, owner, tileCenter(x, 20));
    const harvester = at("harvester", 0, 20);
    const sentinel = at("soldier", 0, 21);
    const ownHarvester = at("harvester", 0, 22);
    const enemySentinel = at("soldier", 1, 23);
    const enemyHarvester = at("harvester", 1, 24);
    const turret = at("turret", 0, 25);
    const hq = headquarters(state, 0)!;
    for (const blocked of [0, HARVESTER_UNSTICK_TICKS - 1]) {
      harvester.blockedTicks = blocked;
      expect(passesThrough(harvester, ownHarvester)).toBe(true);
      expect(passesThrough(harvester, sentinel)).toBe(false);
    }
    // From the threshold on, still only its own units.
    for (const blocked of [HARVESTER_UNSTICK_TICKS, 1000]) {
      harvester.blockedTicks = blocked;
      expect(passesThrough(harvester, sentinel)).toBe(true);
      expect(passesThrough(harvester, ownHarvester)).toBe(true);
      for (const other of [
        turret,
        hq,
        enemySentinel,
        enemyHarvester,
        harvester,
      ])
        expect(passesThrough(harvester, other)).toBe(false);
    }
    // A combat unit passes nothing, however long it has been blocked.
    sentinel.blockedTicks = 1000;
    for (const other of [harvester, ownHarvester, turret, enemySentinel])
      expect(passesThrough(sentinel, other)).toBe(false);
  });

  it("counts refused forward steps, sidesteps included, and resets on a new order or path", () => {
    // A Harvester walks east into three of its own idle Sentinels. Once its
    // step is refused it slides around the middle one, moving every tick, and
    // each such tick counts. It may pass on the tick the count reaches
    // HARVESTER_UNSTICK_TICKS, and never overlaps a Sentinel before then.
    const state = openField();
    const harvester = spawnEntity(state, "harvester", 0, tileCenter(5, 10));
    harvester.order = { type: "move", destination: tileCenter(12, 10) };
    const wall = [9, 10, 11].map((y) => {
      const sentinel = spawnEntity(state, "soldier", 0, tileCenter(8, y));
      sentinel.order = { type: "idle" };
      return sentinel;
    });
    const touching = DEFINITIONS.harvester.radius + DEFINITIONS.soldier.radius;
    const overlaps = () =>
      wall.some(
        (s) => Math.hypot(s.x - harvester.x, s.y - harvester.y) < touching,
      );
    let firstBlocked = -1,
      allowed = -1,
      firstOverlap = -1,
      slidWhileCounting = 0;
    for (let t = 0; t < 200 && firstOverlap < 0; t++) {
      const before = { x: harvester.x, y: harvester.y };
      const count = harvester.blockedTicks;
      step(state);
      const moved = harvester.x !== before.x || harvester.y !== before.y;
      if (harvester.blockedTicks === count + 1) {
        if (firstBlocked < 0) firstBlocked = state.tick;
        if (moved) slidWhileCounting++;
      }
      if (allowed < 0 && passesThrough(harvester, wall[1]!)) {
        allowed = state.tick;
        expect(harvester.blockedTicks).toBe(HARVESTER_UNSTICK_TICKS);
      }
      if (overlaps()) firstOverlap = state.tick;
    }
    expect(firstBlocked).toBeGreaterThan(0);
    // Every counted tick here was a sidestep, not a standstill.
    expect(slidWhileCounting).toBe(HARVESTER_UNSTICK_TICKS);
    expect(allowed).toBe(firstBlocked + HARVESTER_UNSTICK_TICKS - 1);
    expect(firstOverlap).toBeGreaterThan(allowed);

    // A new order resets the count, and with it the permission.
    setOrder(harvester, { type: "move", destination: tileCenter(12, 10) });
    expect(harvester.blockedTicks).toBe(0);
    expect(passesThrough(harvester, wall[1]!)).toBe(false);
    // So does replanning to a new destination tile.
    harvester.blockedTicks = HARVESTER_UNSTICK_TICKS + 3;
    harvester.order = { type: "move", destination: tileCenter(14, 4) };
    step(state);
    expect(harvester.blockedTicks).toBeLessThanOrEqual(1);
    expect(passesThrough(harvester, wall[1]!)).toBe(false);
  });

  it("loses the permission once clear, so the next wall of its own units blocks it again", () => {
    // Two walls of three idle Sentinels on its way east, 12 tiles apart.
    const state = openField();
    const harvester = spawnEntity(state, "harvester", 0, tileCenter(5, 10));
    harvester.order = { type: "move", destination: tileCenter(30, 10) };
    const wall = (x: number) =>
      [9, 10, 11].map((y) => {
        const sentinel = spawnEntity(state, "soldier", 0, tileCenter(x, y));
        sentinel.order = { type: "idle" };
        return sentinel;
      });
    const first = wall(8),
      second = wall(20);
    const touching = DEFINITIONS.harvester.radius + DEFINITIONS.soldier.radius;
    const inside = (units: typeof first) =>
      units.some(
        (s) => Math.hypot(s.x - harvester.x, s.y - harvester.y) < touching,
      );
    let passedFirst = false,
      clearedFirst = -1,
      refusedAtSecond = -1,
      insideSecond = -1;
    for (let t = 0; t < 800 && harvester.order.type === "move"; t++) {
      const count = harvester.blockedTicks;
      step(state);
      if (inside(first)) passedFirst = true;
      // Between the walls, after slipping through the first.
      if (
        passedFirst &&
        clearedFirst < 0 &&
        !inside(first) &&
        harvester.x > first[0]!.x
      ) {
        clearedFirst = state.tick;
        expect(harvester.blockedTicks).toBe(0);
        expect(passesThrough(harvester, second[1]!)).toBe(false);
      }
      if (
        clearedFirst > 0 &&
        refusedAtSecond < 0 &&
        harvester.blockedTicks === count + 1
      )
        refusedAtSecond = state.tick;
      if (insideSecond < 0 && inside(second)) insideSecond = state.tick;
    }
    expect(passedFirst).toBe(true);
    expect(clearedFirst).toBeGreaterThan(0);
    // The second wall refuses it before it may overlap any of them.
    expect(refusedAtSecond).toBeGreaterThan(clearedFirst);
    expect(insideSecond).toBeGreaterThan(refusedAtSecond);
    expect(tile(harvester)).toEqual([30, 10]);
  });

  it("does not count its own Harvesters as obstacles when it replans", () => {
    const state = openField();
    const harvester = spawnEntity(state, "harvester", 0, tileCenter(5, 10));
    spawnEntity(state, "harvester", 0, tileCenter(8, 10));
    spawnEntity(state, "soldier", 0, tileCenter(8, 12));
    spawnEntity(state, "harvester", 1, tileCenter(8, 14));
    const key = (x: number, y: number) => y * state.map.width + x;
    const occupied = occupiedTiles(state, harvester);
    expect(occupied.has(key(8, 10))).toBe(false);
    expect(occupied.has(key(8, 12))).toBe(true);
    expect(occupied.has(key(8, 14))).toBe(true);
    // Stuck long enough, it may pass its own Sentinel too.
    harvester.blockedTicks = HARVESTER_UNSTICK_TICKS;
    expect(occupiedTiles(state, harvester).has(key(8, 12))).toBe(false);
    expect(occupiedTiles(state, harvester).has(key(8, 14))).toBe(true);
  });

  it("frees a Sentinel that a stopped Harvester still overlaps (YaelYaniv123's case)", () => {
    const state = openField();
    const wall = [11, 12, 13, 14, 15, 16, 17].map((y) => {
      const sentinel = spawnEntity(state, "soldier", 0, tileCenter(14, y));
      sentinel.order = { type: "idle" };
      return sentinel;
    });
    const harvester = spawnEntity(state, "harvester", 0, tileCenter(11, 14));
    harvester.order = { type: "move", destination: tileCenter(18, 14) };
    const touching = DEFINITIONS.harvester.radius + DEFINITIONS.soldier.radius;
    const apart = (a: { x: number; y: number }, b: { x: number; y: number }) =>
      Math.hypot(a.x - b.x, a.y - b.y);
    // Deep inside, not just touching: two Harvester steps past the edge.
    const deep = touching - 2 * DEFINITIONS.harvester.speed;
    let overlapped: (typeof wall)[number] | undefined;
    for (let t = 0; t < 400 && !overlapped; t++) {
      step(state);
      overlapped = wall.find((s) => apart(s, harvester) < deep);
    }
    expect(overlapped).toBeDefined();
    // The Harvester is stopped inside the Sentinel; then the Sentinel is
    // ordered away.
    submitCommand(state, {
      type: "stop",
      playerId: 0,
      tick: state.tick,
      entityIds: [harvester.id],
    });
    step(state);
    const before = { x: overlapped!.x, y: overlapped!.y };
    setOrder(overlapped!, { type: "move", destination: tileCenter(6, 4) });
    let deeper = false;
    for (let t = 0; t < 600; t++) {
      const gap = apart(overlapped!, harvester);
      step(state);
      // Leaving may never take it deeper into the Harvester.
      if (apart(overlapped!, harvester) < gap) deeper = true;
      if (apart(overlapped!, harvester) >= touching) break;
    }
    expect(deeper).toBe(false);
    expect(apart(overlapped!, before)).toBeGreaterThan(0);
    advance(state, 2000);
    expect(apart(overlapped!, before)).toBeGreaterThan(1000);
  });

  it("walks straight through its own side's Harvesters", () => {
    const { harvester, blocked } = walk("own harvesters");
    expect(tile(harvester)).toEqual([12, 10]);
    expect(blocked).toBe(0);
  });

  it("is blocked by its own Sentinels, then slips through instead of idling", () => {
    const { harvester, blocked } = walk("own sentinels");
    expect(blocked).toBeGreaterThanOrEqual(HARVESTER_UNSTICK_TICKS);
    expect(harvester.order.type).toBe("idle");
    expect(tile(harvester)).toEqual([12, 10]);
  });

  it("is still blocked by the other side's units", () => {
    // (Walking head-on into a solid wall of units can wedge a unit in a
    // notch, as before #221; that is outside this change.)
    const { harvester, blocked } = walk("enemy harvesters");
    expect(blocked).toBeGreaterThan(0);
    expect(tile(harvester)[0]).toBeLessThan(9);
  });

  it("keeps delivering past Sentinels gathering at its rally point", () => {
    // Red's new Sentinels gather in ranks on its Harvester's route. With
    // diagonal paths the Harvester walks into their one-tile gap, which is
    // passable only exactly sideways, and stayed pinned there idle for the
    // whole match until it could slip through its own units.
    for (const owner of [0, 1] as const) {
      const state = createGame();
      for (let i = 0; i < 2; i++)
        submitCommand(state, {
          type: "produce",
          kind: "soldier",
          headquartersId: headquarters(state, owner)!.id,
          playerId: owner,
          tick: state.tick,
        });
      advance(state, 1500);
      expect(state.players[owner].gathered).toBeGreaterThan(0);
    }
  });

  it("never ends up inside an enemy unit or a building, even after being stuck", () => {
    // Walled in on all sides: own Sentinels to the east (it may slip through
    // those once stuck), an enemy Harvester to the north, own Turrets to the
    // south and west. It must never overlap the enemy or stand on a building.
    const state = openField();
    const harvester = spawnEntity(state, "harvester", 0, tileCenter(20, 10));
    harvester.order = { type: "move", destination: tileCenter(20, 4) };
    const enemy = spawnEntity(state, "harvester", 1, tileCenter(20, 9));
    enemy.order = { type: "idle" };
    for (const [x, y] of [
      [19, 10],
      [20, 11],
    ] as const)
      spawnEntity(state, "turret", 0, tileCenter(x, y));
    spawnEntity(state, "soldier", 0, tileCenter(21, 10)).order = {
      type: "idle",
    };
    const reach =
      DEFINITIONS.harvester.radius + DEFINITIONS.harvester.radius - 1;
    let unstuck = false;
    for (let t = 0; t < 400; t++) {
      step(state);
      if (harvester.blockedTicks >= HARVESTER_UNSTICK_TICKS) unstuck = true;
      expect(
        Math.hypot(harvester.x - enemy.x, harvester.y - enemy.y),
      ).toBeGreaterThan(reach);
      const [x, y] = tile(harvester);
      expect(walkable(state, x, y)).toBe(true);
    }
    expect(unstuck).toBe(true);
  });

  it("leaves building placement and production exits as they were", () => {
    const state = createGame();
    const hq = headquarters(state, 0)!;
    // A Harvester standing on a site still blocks a building there.
    const site = tileOf(hq);
    const harvester = spawnEntity(
      state,
      "harvester",
      0,
      tileCenter(site.tileX + 4, site.tileY),
    );
    harvester.order = { type: "idle" };
    expect(siteCheck(state, 0, "turret", site.tileX + 4, site.tileY).ok).toBe(
      false,
    );
    // A Harvester parked on a production exit still makes a new unit spawn
    // elsewhere instead of on top of it.
    const exit = productionExitTiles(hq).next().value!;
    Object.assign(harvester, tileCenter(exit.tileX, exit.tileY));
    hq.queue = [{ kind: "soldier", remaining: 1, total: 1, id: 1, price: 90 }];
    step(state);
    const recruit = state.entities.at(-1)!;
    expect(recruit.kind).toBe("soldier");
    expect(
      Math.hypot(recruit.x - harvester.x, recruit.y - harvester.y),
    ).toBeGreaterThanOrEqual(
      DEFINITIONS.harvester.radius + DEFINITIONS.soldier.radius,
    );
  });

  it("continues identically from a snapshot taken while slipping through", () => {
    const state = openField();
    const harvester = spawnEntity(state, "harvester", 0, tileCenter(5, 10));
    harvester.order = { type: "move", destination: tileCenter(12, 10) };
    for (const y of [9, 10, 11])
      spawnEntity(state, "soldier", 0, tileCenter(8, y)).order = {
        type: "idle",
      };
    for (
      let t = 0;
      t < 200 && harvester.blockedTicks < HARVESTER_UNSTICK_TICKS;
      t++
    )
      step(state);
    expect(harvester.blockedTicks).toBe(HARVESTER_UNSTICK_TICKS);
    const copy = restore(serialize(state));
    advance(state, 200);
    advance(copy, 200);
    expect(hashState(copy)).toBe(hashState(state));
    expect(tile(harvester)).toEqual([12, 10]);
  });

  it("lets Harvesters sharing a field each earn about what one alone does", () => {
    const income = (count: number) => {
      const state = createGame();
      state.entities = state.entities.filter(
        (e) => e.owner === 0 || e.kind === "headquarters",
      );
      // Labelled fixture: fields that cannot run out, so this measures
      // sharing a field rather than emptying it.
      for (const deposit of state.map.deposits) deposit.amount = 1_000_000;
      const hq = headquarters(state, 0)!;
      state.players[0].credits = 10_000;
      for (let i = 1; i < count; i++)
        submitCommand(state, {
          type: "produce",
          kind: "harvester",
          headquartersId: hq.id,
          playerId: 0,
          tick: state.tick,
        });
      advance(state, 6000);
      return state.players[0].gathered / count;
    };
    // Without the Harvester rule, four on one field each earn about a quarter
    // less (72% on the 72×48 map).
    expect(income(4)).toBeGreaterThanOrEqual(0.9 * income(1));
  });
});
