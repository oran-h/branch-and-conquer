import { describe, expect, it } from "vitest";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  BATTLEFIELDS,
  FOOTPRINT,
  SUPPLY_DROP,
  SUPPLY_SITES,
  supplyRegion,
  tileCenter,
  validateSupplySites,
} from "@bac/content";
import { TILE, type GameState, type PlayerId, type Point } from "@bac/shared";
import {
  createGame,
  findPath,
  hashState,
  headquarters,
  restore,
  serialize,
  step,
  supplyDropSite,
} from "@bac/simulation";
import { advance } from "./index";

interface Tile {
  tileX: number;
  tileY: number;
}

const COPPER = "copper-spring" as const;
const sites = SUPPLY_SITES[COPPER];
const map = BATTLEFIELDS[COPPER].create();
const key = ({ tileX, tileY }: Tile) => `${tileX},${tileY}`;
const mirror = ({ tileX, tileY }: Tile): Tile => ({
  tileX: map.width - 1 - tileX,
  tileY: map.height - 1 - tileY,
});
const regionKeys = new Set(sites.region.map(key));
const verdantKeys = new Set(SUPPLY_SITES["verdant-divide"].region.map(key));
const landTickOf = (k: number) =>
  SUPPLY_DROP.firstLandTick + k * SUPPLY_DROP.intervalTicks;
const ANNOUNCE = SUPPLY_DROP.firstLandTick - SUPPLY_DROP.noticeTicks;

/** A Copper Spring match with only both headquarters left. */
function copper(seed = 2026): GameState {
  const state = createGame(seed, COPPER);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

/** The sites of the first `count` drops, read from an empty Copper match. */
function scheduled(seed: number, count: number): Tile[] {
  const state = copper(seed);
  const seen: Tile[] = [];
  let previous = state.supplyDrop;
  while (seen.length < count) {
    step(state);
    const drop = state.supplyDrop;
    if (drop && previous === null)
      seen.push({ tileX: drop.tileX, tileY: drop.tileY });
    previous = drop;
  }
  return seen;
}

describe("supply drops on Copper Spring", () => {
  it("has its own region: open, clear of water, rock and deposits, ten tiles from both headquarters", () => {
    expect(map.id).toBe(COPPER);
    expect(map.width).toBe(40);
    expect(map.height).toBe(28);
    expect(sites.width).toBe(40);
    expect(sites.height).toBe(28);
    expect(sites.headquarters).toEqual([
      { tileX: 5, tileY: 13 },
      { tileX: 34, tileY: 14 },
    ]);
    expect(sites.region).toHaveLength(76);
    expect(sites.region.map(key)).toEqual(supplyRegion(map).map(key));
    for (const t of sites.region) {
      expect(t.tileX, key(t)).toBeGreaterThanOrEqual(11);
      expect(t.tileX, key(t)).toBeLessThanOrEqual(28);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          expect(
            map.terrain[(t.tileY + dy) * map.width + t.tileX + dx],
            key(t),
          ).toBe(0);
      for (const hq of sites.headquarters)
        expect(
          Math.max(Math.abs(hq.tileX - t.tileX), Math.abs(hq.tileY - t.tileY)),
        ).toBeGreaterThanOrEqual(10);
      expect(regionKeys.has(key(mirror(t))), key(t)).toBe(true);
    }
    expect(() =>
      validateSupplySites(map, sites.region, sites.headquarters),
    ).not.toThrow();
  });

  it("does not reuse Verdant Divide's 72x48 coordinates", () => {
    // The two maps' regions are computed from their own terrain; a Verdant
    // site would be off the map or in the wrong place on Copper Spring.
    expect(sites.region.some((t) => !verdantKeys.has(key(t)))).toBe(true);
    for (const t of SUPPLY_SITES["verdant-divide"].region.slice(-20))
      expect(t.tileX >= map.width || t.tileY >= map.height).toBe(true);
  });

  it("validation rejects a site in the lake and a site on its headquarters' exits", () => {
    // (20,13) is the middle of the map, under the lake.
    expect(map.terrain[13 * map.width + 20]).not.toBe(0);
    expect(() =>
      validateSupplySites(map, [
        { tileX: 20, tileY: 13 },
        { tileX: 19, tileY: 14 },
      ]),
    ).toThrow(/not open ground/);
    const ring = FOOTPRINT.headquarters + 1;
    expect(() =>
      validateSupplySites(map, [
        { tileX: 5 + ring, tileY: 13 },
        { tileX: 34 - ring, tileY: 14 },
      ]),
    ).toThrow(/headquarters/);
  });

  it("the first crate lands on (17,5) for an even seed and on its mirror (22,22) for an odd seed", () => {
    expect(sites.centre).toEqual({ tileX: 17, tileY: 5 });
    expect(mirror(sites.centre)).toEqual({ tileX: 22, tileY: 22 });
    expect(regionKeys.has(key(sites.centre))).toBe(true);
    expect(supplyDropSite(2026, 0, COPPER)).toEqual({ tileX: 17, tileY: 5 });
    expect(supplyDropSite(7, 0, COPPER)).toEqual({ tileX: 22, tileY: 22 });
    expect(scheduled(2026, 1)).toEqual([{ tileX: 17, tileY: 5 }]);
    expect(scheduled(7, 1)).toEqual([{ tileX: 22, tileY: 22 }]);
  });

  it("every later crate is a region tile, and drops 2p + 1 and 2p + 2 mirror each other", () => {
    for (const seed of [1, 2, 2026, 0xffffffff]) {
      const drops = scheduled(seed, 7);
      for (let k = 1; k < drops.length; k++) {
        expect(regionKeys.has(key(drops[k]!)), `${seed}:${k}`).toBe(true);
        expect(drops[k]).toEqual(supplyDropSite(seed, k, COPPER));
      }
      for (let p = 0; p < 3; p++)
        expect(drops[2 * p + 2]).toEqual(mirror(drops[2 * p + 1]!));
    }
  });

  it("both sides reach every site on the ground, and each tile is as far for one side as its mirror is for the other", () => {
    const state = createGame(2026, COPPER);
    const ring = FOOTPRINT.headquarters + 1;
    const facing = (owner: PlayerId) => {
      const hq = headquarters(state, owner)!;
      return tileCenter(
        Math.floor(hq.x / TILE) + (owner === 0 ? ring : -ring),
        Math.floor(hq.y / TILE),
      );
    };
    const steps = (from: Point, t: Tile) =>
      findPath(state, from, tileCenter(t.tileX, t.tileY)).length;
    for (const t of sites.region) {
      const blue = steps(facing(0), t);
      expect(blue, key(t)).toBeGreaterThanOrEqual(8);
      expect(steps(facing(1), t), key(t)).toBeGreaterThanOrEqual(8);
      expect(steps(facing(1), mirror(t)), key(t)).toBe(blue);
    }
    // Starting Sentinels: Red's nearest is one step closer to (17,5) than
    // Blue's (14 against 15), and Blue's one step closer to (22,22).
    const sentinel = (owner: PlayerId, t: Tile) =>
      Math.min(
        ...state.entities
          .filter((e) => e.owner === owner && e.kind === "soldier")
          .map((e) => steps({ x: e.x, y: e.y }, t)),
      );
    const centre = sites.centre;
    expect(sentinel(1, centre)).toBe(14);
    expect(sentinel(0, centre)).toBe(15);
    expect(sentinel(0, mirror(centre))).toBe(14);
    expect(sentinel(1, mirror(centre))).toBe(15);
  });

  it("the computer opponent sends idle Sentinels to a Copper Spring crate", () => {
    for (const owner of [0, 1] as const)
      for (const seed of [2026, 7]) {
        const state = createGame(seed, COPPER);
        state.entities = state.entities.filter(
          (e) =>
            e.kind === "headquarters" ||
            (e.owner === owner && e.kind === "soldier"),
        );
        state.players[0].credits = 0;
        state.players[1].credits = 0;
        const site = supplyDropSite(seed, 0, COPPER);
        state.tick = landTickOf(0) + 20;
        state.supplyDrop = {
          ...site,
          landTick: landTickOf(0),
          holder: null,
          progress: 0,
        };
        const centre = tileCenter(site.tileX, site.tileY);
        const commands = new SkirmishOpponent().commands(state, owner);
        expect(
          commands.some(
            (c) =>
              c.type === "attack-move" &&
              Math.abs(c.destination.x - centre.x) <= TILE &&
              Math.abs(c.destination.y - centre.y) <= TILE,
          ),
          `${owner}:${seed}`,
        ).toBe(true);
      }
  });

  it("a Copper Spring match pays a captured crate and continues identically from a snapshot", () => {
    const state = createGame(2026, COPPER);
    advance(state, SUPPLY_DROP.firstLandTick + 50, [0, 1]);
    expect(state.supplyDrop).toMatchObject({ tileX: 17, tileY: 5 });
    const restored = restore(serialize(state));
    expect(restored.map.id).toBe(COPPER);
    expect(restored.supplyDrop).toEqual(state.supplyDrop);
    expect(hashState(restored)).toBe(hashState(state));
    advance(state, 1500, [0, 1]);
    advance(restored, 1500, [0, 1]);
    expect(hashState(restored)).toBe(hashState(state));
  });

  it("restore checks a Copper Spring crate against Copper Spring's schedule", () => {
    const state = copper(2026);
    while (state.tick <= ANNOUNCE) step(state);
    expect(state.supplyDrop).toMatchObject({ tileX: 17, tileY: 5 });
    expect(restore(serialize(state)).supplyDrop).toEqual(state.supplyDrop);

    const snapshot = () =>
      JSON.parse(serialize(state)) as {
        map: { id?: string };
        supplyDrop: Tile;
      };
    // Verdant Divide's first site for the same seed is not on this schedule.
    const verdant = snapshot();
    Object.assign(verdant.supplyDrop, supplyDropSite(2026, 0));
    expect(() => restore(JSON.stringify(verdant))).toThrow(
      "Invalid supply drop in snapshot",
    );
  });

  it("restore rejects a battlefield with no supply sites, with or without a crate", () => {
    const state = copper(2026);
    const announced = copper(2026);
    while (announced.tick <= ANNOUNCE) step(announced);
    expect(announced.supplyDrop).not.toBeNull();
    const withCrate = JSON.parse(serialize(announced)) as {
      map: { id?: string };
      supplyDrop: unknown;
    };
    withCrate.map.id = "atlantis";
    expect(() => restore(JSON.stringify(withCrate))).toThrow(
      "Invalid battlefield in snapshot",
    );
    // Before the first announcement there is no crate, and the next step
    // would still look the battlefield's sites up.
    expect(state.supplyDrop).toBeNull();
    const empty = JSON.parse(serialize(state)) as { map: { id?: unknown } };
    for (const id of ["atlantis", "constructor", 7]) {
      empty.map.id = id;
      expect(() => restore(JSON.stringify(empty)), String(id)).toThrow(
        "Invalid battlefield in snapshot",
      );
    }
    // A Verdant Divide snapshot without an id (made before map selection)
    // still loads.
    const legacy = JSON.parse(serialize(createGame(2026))) as {
      map: { id?: string };
    };
    delete legacy.map.id;
    expect(() => restore(JSON.stringify(legacy))).not.toThrow();
  });
});
