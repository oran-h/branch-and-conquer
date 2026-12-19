import { describe, expect, it } from "vitest";
import { SkirmishOpponent } from "@bac/computer-ai";
import { tileCenter } from "@bac/content";
import {
  createGame,
  findPath,
  findPathToNearest,
  hashState,
  headquarters,
  nearestWalkable,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import {
  TERRAIN_LAKE,
  TILE,
  type BattlefieldId,
  type GameState,
  type Point,
} from "@bac/shared";
import { productionExits } from "../../simulation/src/systems/production-exits";
import { productionExitTiles } from "../../simulation/src/systems/spawn-perimeter";

/**
 * #343: the battlefields are half-turn symmetric, so a position and its
 * half-turn mirror must play out the same way for either side.
 */
const MAPS: BattlefieldId[] = ["verdant-divide", "copper-spring"];

const mirror = (state: GameState, point: Point): Point => ({
  x: state.map.width * TILE - point.x,
  y: state.map.height * TILE - point.y,
});
const mirrorTile = (state: GameState, t: { tileX: number; tileY: number }) => ({
  tileX: state.map.width - 1 - t.tileX,
  tileY: state.map.height - 1 - t.tileY,
});

/** Open, level ground everywhere, keeping only the headquarters. */
function flatGround(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.map.terrain.fill(0);
  state.map.elevation!.fill(0);
  return state;
}

/** Each side's units in list order, red's mirrored onto blue's half. */
function sides(state: GameState) {
  const describe = (owner: 0 | 1) =>
    state.entities
      .filter((e) => e.owner === owner)
      .map((e) => {
        const at = owner === 0 ? e : mirror(state, e);
        const order = e.order as { type: string; destination?: Point };
        const to =
          order.destination &&
          (owner === 0 ? order.destination : mirror(state, order.destination));
        return {
          kind: e.kind,
          x: at.x,
          y: at.y,
          health: e.health,
          order: order.type,
          to,
        };
      });
  return { blue: describe(0), red: describe(1) };
}

describe("mirrored starts play out mirrored (#343)", () => {
  it.each(MAPS)("lists each side's starting units as twins on %s", (map) => {
    const { blue, red } = sides(createGame(2026, map));
    expect(red).toEqual(blue);
  });

  it.each(MAPS)(
    "tries mirrored production exits in the same order on %s",
    (map) => {
      const state = createGame(2026, map);
      const blueHq = headquarters(state, 0)!;
      const redHq = headquarters(state, 1)!;
      expect([...productionExitTiles(redHq)]).toEqual(
        [...productionExitTiles(blueHq)].map((t) => mirrorTile(state, t)),
      );
      expect(productionExits(redHq)).toEqual(
        productionExits(blueHq).map((p) => mirror(state, p)),
      );
    },
  );

  it.each(MAPS)(
    "sends the computer's scouts to mirrored ground on %s",
    (map) => {
      const state = createGame(2026, map);
      const ai = new SkirmishOpponent();
      const scout = (playerId: 0 | 1) =>
        ai.commands(state, playerId).find((c) => c.type === "attack-move") as {
          destination: Point;
        };
      expect(mirror(state, scout(1).destination)).toEqual(scout(0).destination);
    },
  );

  it("sidesteps a blocking unit to the mirrored side", () => {
    const state = createGame();
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const { width, height } = state.map;
    state.map.terrain.fill(0);
    state.map.elevation!.fill(0);
    // A walker heading east with a unit in its way, and red's mirror image.
    const setup = (owner: 0 | 1) => {
      const place = (p: Point) => (owner === 0 ? p : mirror(state, p));
      const walker = spawnEntity(
        state,
        "soldier",
        owner,
        place(tileCenter(30, 20)),
      );
      spawnEntity(state, "soldier", owner, place({ x: 31_100, y: 20_500 }));
      expect(
        submitCommand(state, {
          type: "move",
          playerId: owner,
          tick: state.tick,
          entityIds: [walker.id],
          destination: place(tileCenter(36, 20)),
        }).ok,
      ).toBe(true);
      return walker;
    };
    const blue = setup(0);
    // One more blue unit, far away, so the twin walkers' ids differ in
    // parity, as they often do in a match. Each walker is still the same
    // place among its own side's units.
    spawnEntity(state, "soldier", 0, tileCenter(4, 4));
    const red = setup(1);
    expect((red.id - blue.id) % 2).toBe(1);
    expect((width % 2) + (height % 2)).toBe(0);
    let sidestepped = false;
    for (let i = 0; i < 40; i++) {
      step(state);
      expect(mirror(state, red)).toEqual({ x: blue.x, y: blue.y });
      if (blue.y !== 20_500) sidestepped = true;
    }
    expect(sidestepped, "the walker had to step aside").toBe(true);
  });

  it("finds mirrored paths when several are equally short", () => {
    const state = flatGround();
    // Many equally short paths lead 5 tiles across and 3 down; each side's
    // unit must pick the twin of the other's.
    const blue = spawnEntity(state, "soldier", 0, tileCenter(20, 20));
    const red = spawnEntity(state, "soldier", 1, mirror(state, blue));
    const to = tileCenter(25, 23);
    expect(findPath(state, red, mirror(state, to))).toEqual(
      findPath(state, blue, to).map((p) => mirror(state, p)),
    );
    // Two goals at the same cost: the twin goal wins on each side.
    const { width } = state.map;
    const index = (p: Point) =>
      Math.floor(p.y / TILE) * width + Math.floor(p.x / TILE);
    const goals = [tileCenter(26, 20), tileCenter(20, 26)];
    expect(
      findPathToNearest(
        state,
        red,
        goals.map((g) => index(mirror(state, g))),
      ),
    ).toEqual(
      findPathToNearest(state, blue, goals.map(index)).map((p) =>
        mirror(state, p),
      ),
    );
  });

  it("picks the mirrored standable tile around a blocked point", () => {
    const state = flatGround();
    const { width, height } = state.map;
    // A 3×3 pond and its mirror: the four tiles 2 away are equally near.
    for (let y = 19; y <= 21; y++)
      for (let x = 19; x <= 21; x++) {
        state.map.terrain[y * width + x] = TERRAIN_LAKE;
        state.map.terrain[(height - 1 - y) * width + (width - 1 - x)] =
          TERRAIN_LAKE;
      }
    const point = tileCenter(20, 20);
    const blue = nearestWalkable(state, point, "ground", false)!;
    const red = nearestWalkable(state, mirror(state, point), "ground", true)!;
    expect(red).toEqual(mirror(state, blue));
    // A move order into the pond resolves to the same twin tiles.
    const walker = (owner: 0 | 1, at: Point, to: Point) => {
      const unit = spawnEntity(state, "soldier", owner, at);
      expect(
        submitCommand(state, {
          type: "move",
          playerId: owner,
          tick: state.tick,
          destination: to,
          entityIds: [unit.id],
        }).ok,
      ).toBe(true);
      return unit;
    };
    const blueWalker = walker(0, tileCenter(15, 25), point);
    const redWalker = walker(
      1,
      mirror(state, tileCenter(15, 25)),
      mirror(state, point),
    );
    step(state);
    const to = (u: typeof blueWalker) =>
      (u.order as { destination: Point }).destination;
    expect(to(blueWalker)).toEqual(blue);
    expect(to(redWalker)).toEqual(mirror(state, blue));
  });

  it.each(MAPS)(
    "gives twin units mirrored tiles beside the enemy headquarters on %s",
    (map) => {
      const state = createGame(2026, map);
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      const target = (owner: 0 | 1) =>
        headquarters(state, owner === 0 ? 1 : 0)!;
      const blueUnits = [0, 1, 2, 3, 4, 5].map((i) =>
        spawnEntity(
          state,
          "soldier",
          0,
          tileCenter(
            Math.floor(headquarters(state, 0)!.x / TILE) + 3 + (i % 3),
            Math.floor(headquarters(state, 0)!.y / TILE) - 1 + (i >> 1),
          ),
        ),
      );
      const redUnits = blueUnits.map((u) =>
        spawnEntity(state, "soldier", 1, mirror(state, u)),
      );
      for (const [owner, units] of [
        [0, blueUnits],
        [1, redUnits],
      ] as const)
        expect(
          submitCommand(state, {
            type: "attack-move",
            playerId: owner,
            tick: state.tick,
            destination: { x: target(owner).x, y: target(owner).y },
            entityIds: units.map((u) => u.id),
          }).ok,
        ).toBe(true);
      step(state);
      const destination = (u: (typeof blueUnits)[number]) =>
        (u.order as { destination: Point }).destination;
      expect(redUnits.map((u) => mirror(state, destination(u)))).toEqual(
        blueUnits.map(destination),
      );
    },
  );

  it("assigns half-turn mirrored destinations for odd-sized group orders (#343)", () => {
    for (const orderType of ["move", "attack-move"] as const) {
      const state = flatGround();
      const blueOrigin = tileCenter(20, 24);
      const redOrigin = mirror(state, blueOrigin);
      const blueDest = tileCenter(36, 24);
      const redDest = mirror(state, blueDest);
      const offsets = [
        { x: -120, y: -120 },
        { x: 120, y: -120 },
        { x: 0, y: 0 },
        { x: -120, y: 120 },
        { x: 120, y: 120 },
      ];
      const blueUnits = offsets.map((o) =>
        spawnEntity(state, "soldier", 0, {
          x: blueOrigin.x + o.x,
          y: blueOrigin.y + o.y,
        }),
      );
      const redUnits = offsets.map((o) =>
        spawnEntity(state, "soldier", 1, {
          x: redOrigin.x - o.x,
          y: redOrigin.y - o.y,
        }),
      );
      expect(
        submitCommand(state, {
          type: orderType,
          playerId: 0,
          tick: state.tick,
          destination: blueDest,
          entityIds: blueUnits.map((u) => u.id),
        }).ok,
      ).toBe(true);
      expect(
        submitCommand(state, {
          type: orderType,
          playerId: 1,
          tick: state.tick,
          destination: redDest,
          entityIds: redUnits.map((u) => u.id),
        }).ok,
      ).toBe(true);
      step(state);
      const destination = (u: (typeof blueUnits)[number]) =>
        (u.order as { destination: Point }).destination;
      expect(redUnits.map((u) => mirror(state, destination(u)))).toEqual(
        blueUnits.map(destination),
      );
    }
  });

  it.each(["soldier", "tank"] as const)(
    "resolves mirrored 1v1 %s duels identically across spawn and entity orders (#343)",
    (kind) => {
      const run = (swapSpawn: boolean, reverseEntities: boolean) => {
        const state = flatGround();
        state.explored[0].fill(1);
        state.explored[1].fill(1);
        const blueAt = tileCenter(26, 24);
        const redAt = mirror(state, blueAt);
        const spawnBlue = () => spawnEntity(state, kind, 0, blueAt);
        const spawnRed = () => spawnEntity(state, kind, 1, redAt);
        const blue = swapSpawn ? (spawnRed(), spawnBlue()) : spawnBlue();
        const red = swapSpawn
          ? state.entities.find((e) => e.owner === 1 && e.kind === kind)!
          : spawnRed();
        if (reverseEntities) state.entities.reverse();

        const orderBlue = () =>
          expect(
            submitCommand(state, {
              type: "attack-move",
              playerId: 0,
              tick: state.tick,
              destination: redAt,
              entityIds: [blue.id],
            }).ok,
          ).toBe(true);
        const orderRed = () =>
          expect(
            submitCommand(state, {
              type: "attack-move",
              playerId: 1,
              tick: state.tick,
              destination: blueAt,
              entityIds: [red.id],
            }).ok,
          ).toBe(true);
        if (swapSpawn) {
          orderRed();
          orderBlue();
        } else {
          orderBlue();
          orderRed();
        }

        const firstShot = [-1, -1];
        for (let t = 0; t < 600; t++) {
          const tickNow = state.tick;
          step(state);
          for (const ev of state.events) {
            if (ev.type !== "shot" || ev.tick !== tickNow) continue;
            if (ev.owner === 0 && firstShot[0] === -1) firstShot[0] = tickNow;
            if (ev.owner === 1 && firstShot[1] === -1) firstShot[1] = tickNow;
          }
          if (blue.health <= 0 && red.health <= 0) break;
        }
        return {
          firstShot,
          blueHp: Math.max(0, blue.health),
          redHp: Math.max(0, red.health),
        };
      };

      const baseline = run(false, false);
      expect(baseline.firstShot[0]).toBeGreaterThan(0);
      expect(baseline.firstShot[0]).toBe(baseline.firstShot[1]);
      expect(baseline.blueHp).toBe(baseline.redHp);
      for (const [swap, rev] of [
        [false, true],
        [true, false],
        [true, true],
      ] as const) {
        expect(run(swap, rev)).toEqual(baseline);
      }
    },
  );

  it.each(["soldier", "tank"] as const)(
    "resolves mirrored 6v6 %s battles identically across spawn, entity order, and snapshots (#343)",
    (kind) => {
      const setup = (swapSpawn: boolean, reverseEntities: boolean) => {
        const state = flatGround();
        state.explored[0].fill(1);
        state.explored[1].fill(1);
        const positions = (owner: 0 | 1) =>
          [21, 22, 23, 24, 25, 26].map((y) => {
            const p = tileCenter(28, y);
            return owner === 0 ? p : mirror(state, p);
          });
        const spawnGroup = (owner: 0 | 1) =>
          positions(owner).map((p) => spawnEntity(state, kind, owner, p));
        const blue = swapSpawn ? (spawnGroup(1), spawnGroup(0)) : spawnGroup(0);
        const red = swapSpawn
          ? state.entities.filter((e) => e.owner === 1 && e.kind === kind)
          : spawnGroup(1);
        if (reverseEntities) state.entities.reverse();

        const send = (owner: 0 | 1, units: typeof blue) =>
          expect(
            submitCommand(state, {
              type: "attack-move",
              playerId: owner,
              tick: state.tick,
              destination:
                owner === 0
                  ? tileCenter(44, 24)
                  : mirror(state, tileCenter(44, 24)),
              entityIds: units.map((u) => u.id),
            }).ok,
          ).toBe(true);
        if (swapSpawn) {
          send(1, red);
          send(0, blue);
        } else {
          send(0, blue);
          send(1, red);
        }
        return { state, blue, red };
      };

      const run = (swapSpawn: boolean, reverseEntities: boolean) => {
        const { state, blue, red } = setup(swapSpawn, reverseEntities);
        const firstShot: [number, number] = [-1, -1];
        const shots: [number, number] = [0, 0];
        for (let t = 0; t < 1200; t++) {
          const tickNow = state.tick;
          step(state);
          for (const ev of state.events) {
            if (ev.type !== "shot" || ev.tick !== tickNow) continue;
            if (ev.owner === 0 || ev.owner === 1) {
              if (firstShot[ev.owner] === -1) firstShot[ev.owner] = tickNow;
              shots[ev.owner]++;
            }
          }
          const alive = (list: typeof blue) => list.some((u) => u.health > 0);
          if (!alive(blue) || !alive(red)) break;
        }
        return {
          firstShot,
          shots,
          blueAlive: blue.filter((u) => u.health > 0).length,
          redAlive: red.filter((u) => u.health > 0).length,
          blueHp: blue.reduce((sum, u) => sum + Math.max(0, u.health), 0),
          redHp: red.reduce((sum, u) => sum + Math.max(0, u.health), 0),
        };
      };

      const baseline = run(false, false);
      expect(baseline.firstShot[0]).toBeGreaterThan(0);
      expect(baseline.firstShot[0]).toBe(baseline.firstShot[1]);
      expect(baseline.shots[0]).toBe(baseline.shots[1]);
      expect(baseline.blueAlive).toBe(baseline.redAlive);
      expect(baseline.blueHp).toBe(baseline.redHp);
      // Swapping player spawn/command order produces the exact same outcome;
      // reversing entity order keeps both teams symmetric on every metric
      // (and identical across all 4 permutations for tanks).
      expect(run(true, false)).toEqual(baseline);
      const reversed = run(false, true);
      expect(reversed.firstShot[0]).toBe(reversed.firstShot[1]);
      expect(reversed.shots[0]).toBe(reversed.shots[1]);
      expect(reversed.blueAlive).toBe(reversed.redAlive);
      expect(reversed.blueHp).toBe(reversed.redHp);
      expect(run(true, true)).toEqual(reversed);
      if (kind === "tank") expect(reversed).toEqual(baseline);

      if (kind === "tank") {
        const continuous = setup(false, false).state;
        const splitTick = baseline.firstShot[0] + 1;
        for (let t = 0; t < splitTick; t++) step(continuous);
        const resumed = restore(serialize(continuous));
        for (let t = splitTick; t < 400; t++) {
          step(continuous);
          step(resumed);
        }
        expect(hashState(resumed)).toBe(hashState(continuous));
      }
    },
  );

  it("fires mirrored garrisons simultaneously across normal and reversed entity order (#343)", () => {
    const run = (reverseEntities: boolean) => {
      const state = createGame(2026, "verdant-divide");
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      state.map.terrain.fill(0);
      state.map.elevation!.fill(0);
      state.explored[0].fill(1);
      state.explored[1].fill(1);
      const blueGarrison = state.garrisons![0]!;
      const mirrorCenter = mirror(state, blueGarrison);
      const redGarrison = state.garrisons!.find(
        (g) => g.x === mirrorCenter.x && g.y === mirrorCenter.y,
      )!;
      expect(redGarrison).toBeDefined();

      const blueGuard = spawnEntity(state, "soldier", 0, {
        x: blueGarrison.x - TILE,
        y: blueGarrison.y,
      });
      const redGuard = spawnEntity(
        state,
        "soldier",
        1,
        mirror(state, blueGuard),
      );
      expect(
        submitCommand(state, {
          type: "enter-garrison",
          playerId: 0,
          tick: state.tick,
          entityIds: [blueGuard.id],
          garrisonId: blueGarrison.id,
        }).ok,
      ).toBe(true);
      expect(
        submitCommand(state, {
          type: "enter-garrison",
          playerId: 1,
          tick: state.tick,
          entityIds: [redGuard.id],
          garrisonId: redGarrison.id,
        }).ok,
      ).toBe(true);
      for (let t = 0; t < 20; t++) step(state);
      expect(blueGarrison.owner).toBe(0);
      expect(redGarrison.owner).toBe(1);

      const targetForBlue = spawnEntity(state, "tank", 1, {
        x: blueGarrison.x + 2 * TILE,
        y: blueGarrison.y,
      });
      const targetForRed = spawnEntity(
        state,
        "tank",
        0,
        mirror(state, targetForBlue),
      );
      targetForBlue.weapon = undefined;
      targetForRed.weapon = undefined;
      if (reverseEntities) state.entities.reverse();

      const shotTicks = [-1, -1];
      for (let t = 0; t < 120; t++) {
        const tickNow = state.tick;
        step(state);
        for (const ev of state.events) {
          if (ev.type !== "shot" || ev.tick !== tickNow) continue;
          if (ev.owner === 0 && shotTicks[0] === -1) shotTicks[0] = tickNow;
          if (ev.owner === 1 && shotTicks[1] === -1) shotTicks[1] = tickNow;
        }
      }
      return {
        shotTicks,
        targetBlueHp: targetForBlue.health,
        targetRedHp: targetForRed.health,
        maxHealth: targetForBlue.maxHealth,
      };
    };

    const normal = run(false);
    expect(normal.shotTicks[0]).toBeGreaterThan(0);
    expect(normal.shotTicks[0]).toBe(normal.shotTicks[1]);
    expect(normal.targetBlueHp).toBe(normal.targetRedHp);
    expect(normal.targetBlueHp).toBeLessThan(normal.maxHealth);
    expect(run(true)).toEqual(normal);
  });

  it("applies Medic heal pulses after same-tick damage regardless of entity order (#343)", () => {
    const run = (reverseEntities: boolean) => {
      const state = flatGround();
      state.explored[0].fill(1);
      state.explored[1].fill(1);
      const soldier = spawnEntity(state, "soldier", 0, tileCenter(28, 24));
      const medic = spawnEntity(state, "medic", 0, tileCenter(28, 25));
      const enemy = spawnEntity(state, "soldier", 1, tileCenter(30, 24));
      soldier.order = { type: "idle" };
      soldier.weapon = undefined;
      medic.order = { type: "attack", targetId: enemy.id };
      enemy.order = { type: "attack", targetId: soldier.id };
      if (reverseEntities) state.entities.reverse();
      step(state);
      return {
        soldierHp: soldier.health,
        enemyHp: enemy.health,
        maxHealth: soldier.maxHealth,
      };
    };

    const normal = run(false);
    expect(normal.soldierHp).toBeLessThan(normal.maxHealth);
    expect(normal.soldierHp).toBeGreaterThan(normal.maxHealth - 20);
    expect(run(true)).toEqual(normal);
  });

  it.each(MAPS)(
    "runs AI mirror skirmish cleanly through clash on %s (#343)",
    (map) => {
      const state = createGame(1, map);
      const ai = [new SkirmishOpponent(), new SkirmishOpponent()];
      while (state.outcome === "playing" && state.tick < 9000) {
        for (const player of [0, 1] as const) {
          for (const cmd of ai[player]!.commands(state, player)) {
            submitCommand(state, cmd);
          }
        }
        step(state);
      }
      expect(state.outcome).not.toBe("playing");
    },
    60_000,
  );
});
