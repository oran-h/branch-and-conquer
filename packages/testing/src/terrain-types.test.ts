import { describe, expect, it } from "vitest";
import {
  TERRAIN_FOREST,
  TERRAIN_SPARSE_FOREST,
  TERRAIN_LAKE,
  TERRAIN_BRIDGE,
  TERRAIN_MUD,
  TERRAIN_OPEN,
} from "@bac/shared";
import { tileCenter } from "@bac/content";
import {
  createGame,
  findPath,
  placementCheck,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
  walkable,
} from "@bac/simulation";

describe("new terrain types (lakes, forests, mud)", () => {
  it("keeps Verdant Divide terrain symmetrically mirrored across both teams", () => {
    const state = createGame(1);
    const { width, height, terrain } = state.map;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        expect(terrain[y * width + x]).toBe(
          terrain[(height - 1 - y) * width + (width - 1 - x)],
        );
      }
    }
    expect(terrain.includes(TERRAIN_LAKE)).toBe(true);
    expect(terrain.includes(TERRAIN_FOREST)).toBe(true);
    expect(terrain.includes(TERRAIN_SPARSE_FOREST)).toBe(true);
    expect(terrain.includes(TERRAIN_MUD)).toBe(true);
  });

  it("places mirrored three-by-three mud patches on the bank and leaves the canal crossing intact", () => {
    const { map } = createGame();
    const at = (x: number, y: number) => map.terrain[y * map.width + x];
    for (let y = 24; y <= 26; y++) {
      for (let x = 14; x <= 16; x++) {
        expect(at(x, y)).toBe(TERRAIN_MUD);
        expect(at(map.width - 1 - x, map.height - 1 - y)).toBe(TERRAIN_MUD);
      }
    }
    expect(at(10, 16)).toBe(TERRAIN_BRIDGE);
    expect(at(12, 16)).toBe(TERRAIN_LAKE);
  });

  it("restores Copper Spring without applying the 40×28 prototype conversion", () => {
    const state = createGame(1, "copper-spring");
    // A modern 40×28 save must preserve its terrain codes, even on customized ground.
    state.map.terrain[0] = TERRAIN_FOREST;
    const resumed = restore(serialize(state));
    expect(resumed.map.terrain).toEqual(state.map.terrain);
    expect(serialize(resumed)).toBe(serialize(state));
  });

  it("keeps dense groves closed and sparse woodland and bridge tiles open", () => {
    const state = createGame();
    for (const [tile, allowed] of [
      [TERRAIN_FOREST, false],
      [TERRAIN_SPARSE_FOREST, true],
      [3, true],
    ] as const) {
      const index = state.map.terrain.indexOf(tile);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(
        walkable(
          state,
          index % state.map.width,
          Math.floor(index / state.map.width),
        ),
      ).toBe(allowed);
    }
  });

  it("restores the slow forest and mud meaning of the 40×28 prototype", () => {
    const state = createGame();
    Object.assign(state.map, {
      width: 40,
      height: 28,
      terrain: Array(40 * 28).fill(0),
      elevation: undefined,
      vantagePoints: undefined,
    });
    state.explored = [Array(40 * 28).fill(0), Array(40 * 28).fill(0)];
    // A prototype snapshot predates territory (#365), so it has none; restore
    // builds the starting territory for the map it loads.
    delete state.territory;
    // It predates destructible bridges (#594) too.
    delete (state as { bridges?: unknown }).bridges;
    state.map.terrain[0] = 4;
    state.map.terrain[1] = 5;
    expect(restore(serialize(state)).map.terrain.slice(0, 2)).toEqual([
      TERRAIN_SPARSE_FOREST,
      TERRAIN_MUD,
    ]);
  });

  it("blocks ground movement on lakes while letting units route around and shoot across", () => {
    const state = createGame(2);
    state.map.terrain.fill(TERRAIN_OPEN);
    for (let y = 2; y <= 4; y++)
      state.map.terrain[y * state.map.width + 12] = TERRAIN_LAKE;
    expect(state.map.terrain[2 * state.map.width + 12]).toBe(TERRAIN_LAKE);
    expect(walkable(state, 12, 2)).toBe(false);

    const path = findPath(state, tileCenter(10, 2), tileCenter(14, 2));
    expect(path.at(-1)).toEqual(tileCenter(14, 2));
    expect(
      path.some(
        (p) =>
          tileOf(p).tileX === 12 &&
          (tileOf(p).tileY < 2 || tileOf(p).tileY > 4),
      ),
    ).toBe(true);
    expect(
      path.some((p) => {
        const t = tileOf(p);
        return (
          state.map.terrain[t.tileY * state.map.width + t.tileX] ===
          TERRAIN_LAKE
        );
      }),
    ).toBe(false);

    // Units can still fire across a 1-tile lake strip.
    const blue = spawnEntity(state, "soldier", 0, tileCenter(11, 4));
    const red = spawnEntity(state, "soldier", 1, tileCenter(13, 4));
    const hpBefore = red.health;
    for (let i = 0; i < 20; i++) step(state);
    expect(red.health).toBeLessThan(hpBefore);
    expect(blue.health).toBeGreaterThan(0);
  });

  it("slows ground movement deterministically on forest (70%) and mud (55%) tiles", () => {
    const measureDistance = (tileKind: number) => {
      const state = createGame(3);
      for (let x = 10; x <= 20; x++) {
        state.map.terrain[14 * state.map.width + x] = tileKind;
      }
      const unit = spawnEntity(state, "soldier", 0, tileCenter(10, 14));
      const startX = unit.x;
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: state.tick,
        entityIds: [unit.id],
        destination: tileCenter(20, 14),
      });
      for (let i = 0; i < 25; i++) step(state);
      return unit.x - startX;
    };

    const openDist = measureDistance(TERRAIN_OPEN);
    const forestDist = measureDistance(TERRAIN_SPARSE_FOREST);
    const mudDist = measureDistance(TERRAIN_MUD);

    expect(forestDist).toBeLessThan(openDist);
    expect(mudDist).toBeLessThan(forestDist);
    expect(mudDist).toBeGreaterThan(0);
  });

  it("forbids building placement on lakes, forests, and mud", () => {
    const state = createGame(4);
    state.players[0].credits = 2000;
    // All sample sites are inside the Blue HQ construction radius.
    const samples: [number, number, number][] = [
      [12, 36, TERRAIN_LAKE],
      [12, 37, TERRAIN_SPARSE_FOREST],
      [12, 38, TERRAIN_MUD],
    ];
    for (const [x, y, kind] of samples) {
      state.map.terrain[y * state.map.width + x] = kind;
      const result = placementCheck(state, 0, "turret", x, y);
      expect(result.ok).toBe(false);
    }
  });
});
