import { describe, expect, it } from "vitest";
import {
  FOOTPRINT,
  SUPPLY_CENTRE,
  SUPPLY_DROP,
  VERDANT_DIVIDE_HEADQUARTERS_TILES,
  VERDANT_DIVIDE_SUPPLY_REGION,
  createBattlefield,
  supplyRegion,
  tileCenter,
  validateSupplySites,
} from "@bac/content";
import {
  TICKS_PER_SECOND,
  type Entity,
  type EntityKind,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import {
  createGame,
  findPath,
  hashState,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  supplyDropPhase,
  supplyDropSite,
} from "@bac/simulation";
import { SkirmishOpponent } from "@bac/computer-ai";
import { advance } from "./index";

/** The tick whose step announces the first drop. */
const ANNOUNCE = SUPPLY_DROP.firstLandTick - SUPPLY_DROP.noticeTicks;
const CAPTURE = SUPPLY_DROP.captureTicks;
/** Match time in ticks: `seconds(90)` is 1:30. */
const seconds = (s: number) => s * TICKS_PER_SECOND;
/** Landing tick of drop `k` (0 is the first). */
const landTickOf = (k: number) =>
  SUPPLY_DROP.firstLandTick + k * SUPPLY_DROP.intervalTicks;

/** Only both headquarters remain, so nothing else captures, fights or earns. */
function battlefield(seed?: number): GameState {
  const state = createGame(seed);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

function stepTo(state: GameState, tick: number): void {
  while (state.tick < tick) step(state);
}

function stepTimes(state: GameState, ticks: number): void {
  for (let i = 0; i < ticks; i++) step(state);
}

function credits(state: GameState): [number, number] {
  return [state.players[0].credits, state.players[1].credits];
}

interface Tile {
  tileX: number;
  tileY: number;
}

interface Drop extends Tile {
  announcedAt: number;
  landTick: number;
}

/**
 * The first `count` drops of an otherwise empty battlefield: the tick whose
 * step announced each one, its site and its landing tick.
 */
function schedule(seed: number, count: number): Drop[] {
  const state = battlefield(seed);
  const drops: Drop[] = [];
  let previous = state.supplyDrop;
  const limit = ANNOUNCE + count * SUPPLY_DROP.intervalTicks + 1;
  while (drops.length < count && state.tick < limit) {
    step(state);
    const drop = state.supplyDrop;
    if (drop && previous === null)
      drops.push({
        announcedAt: state.tick - 1,
        tileX: drop.tileX,
        tileY: drop.tileY,
        landTick: drop.landTick,
      });
    previous = drop;
  }
  return drops;
}

const map = createBattlefield();
const key = ({ tileX, tileY }: Tile) => `${tileX},${tileY}`;
const tile = ({ tileX, tileY }: Tile): Tile => ({ tileX, tileY });
/** The tile a half turn of the map puts in `t`'s place. */
const mirror = ({ tileX, tileY }: Tile): Tile => ({
  tileX: map.width - 1 - tileX,
  tileY: map.height - 1 - tileY,
});
const regionKeys = new Set(VERDANT_DIVIDE_SUPPLY_REGION.map(key));
const inRegion = (t: Tile) => regionKeys.has(key(t));
/** The half-turn mirror of the centre tile, (35,24). */
const CENTRE_MIRROR: Tile = { tileX: 35, tileY: 24 };
/** Where drop 0 lands: the centre tile for even seeds, its mirror for odd. */
const firstSite = (seed: number): Tile =>
  (seed >>> 0) % 2 === 0 ? tile(SUPPLY_CENTRE) : CENTRE_MIRROR;

/**
 * Puts drop `k` on its scheduled site, landed 20 ticks ago (well inside its
 * lifetime and away from the next announcement), and returns the site centre.
 */
function landed(state: GameState, k = 0): Point {
  const { tileX, tileY } = supplyDropSite(state.seed, k);
  state.tick = landTickOf(k) + 20;
  state.supplyDrop = {
    tileX,
    tileY,
    landTick: landTickOf(k),
    holder: null,
    progress: 0,
  };
  return tileCenter(tileX, tileY);
}

/** A piece that never fires, so contested scenarios stay contested. */
function passive(
  state: GameState,
  kind: EntityKind,
  owner: PlayerId,
  at: Point,
  dx = 0,
  dy = 0,
): Entity {
  const entity = spawnEntity(state, kind, owner, {
    x: at.x + dx,
    y: at.y + dy,
  });
  entity.nextAttack = Number.MAX_SAFE_INTEGER;
  if (kind === "harvester") entity.order = { type: "idle" };
  return entity;
}

const other = (owner: PlayerId): PlayerId => (owner === 0 ? 1 : 0);

/**
 * Asserts that `owner` is paid exactly when its `CAPTURE`-th consecutive
 * holding tick is resolved, and not a tick earlier.
 */
function expectCaptureAfterFullHold(state: GameState, owner: PlayerId): void {
  const before = credits(state);
  stepTimes(state, CAPTURE - 1);
  expect(credits(state)).toEqual(before);
  expect(state.supplyDrop).toMatchObject({
    holder: owner,
    progress: CAPTURE - 1,
  });
  step(state);
  const paid = [...before] as [number, number];
  paid[owner] += SUPPLY_DROP.reward;
  expect(credits(state)).toEqual(paid);
  expect(state.supplyDrop).toBeNull();
}

describe("supply drop content", () => {
  it("defines the approved timing, radius and reward", () => {
    expect(SUPPLY_DROP).toEqual({
      firstLandTick: 600,
      intervalTicks: 1800,
      noticeTicks: 300,
      lifetimeTicks: 900,
      captureTicks: 100,
      radius: 1500,
      reward: 250,
    });
    // An unclaimed crate expires before the next one is announced.
    expect(SUPPLY_DROP.noticeTicks + SUPPLY_DROP.lifetimeTicks).toBeLessThan(
      SUPPLY_DROP.intervalTicks,
    );
  });

  it("defines the two centre tiles the first crate alternates between", () => {
    expect(SUPPLY_CENTRE).toEqual({ tileX: 36, tileY: 23 });
    expect(SUPPLY_CENTRE.tileX).toBe(map.width / 2);
    expect(SUPPLY_CENTRE.tileY).toBe(map.height / 2 - 1);
    expect(mirror(SUPPLY_CENTRE)).toEqual(CENTRE_MIRROR);
    for (const t of [SUPPLY_CENTRE, CENTRE_MIRROR]) {
      expect(map.terrain[t.tileY * map.width + t.tileX], key(t)).toBe(0);
      expect(inRegion(t), key(t)).toBe(true);
    }
    // Both are valid open sites (in bounds, open, not a deposit, outside
    // headquarters footprints and exit rings), and together they are closed
    // under the half turn.
    expect(() =>
      validateSupplySites(map, [tile(SUPPLY_CENTRE), CENTRE_MIRROR]),
    ).not.toThrow();
  });

  // The region rules as approved, written out independently of content.
  const open = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < map.width &&
    y < map.height &&
    map.terrain[y * map.width + x] === 0;
  const chebyshev = (ax: number, ay: number, bx: number, by: number) =>
    Math.max(Math.abs(ax - bx), Math.abs(ay - by));
  const deposits = map.deposits.map((d) => ({
    x: Math.floor(d.x / 1000),
    y: Math.floor(d.y / 1000),
  }));
  const rules: Record<string, (x: number, y: number) => boolean> = {
    "an open 3x3 neighbourhood": (x, y) => {
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if (!open(x + dx, y + dy)) return false;
      return true;
    },
    "columns 20 to 51": (x) => x >= 20 && x <= 51,
    "two tiles from the top and bottom edges": (_x, y) =>
      y >= 2 && y <= map.height - 3,
    "no deposit within two tiles": (x, y) =>
      deposits.every((d) => chebyshev(d.x, d.y, x, y) > 2),
    "eighteen tiles from both headquarters": (x, y) =>
      VERDANT_DIVIDE_HEADQUARTERS_TILES.every(
        (hq) => chebyshev(hq.tileX, hq.tileY, x, y) >= 18,
      ),
  };
  const names = Object.keys(rules);
  const tiles: Tile[] = [];
  for (let tileY = 0; tileY < map.height; tileY++)
    for (let tileX = 0; tileX < map.width; tileX++)
      tiles.push({ tileX, tileY });

  it("computes the 370-tile region from the map, closed under the half turn", () => {
    expect(VERDANT_DIVIDE_HEADQUARTERS_TILES).toEqual([
      { tileX: 8, tileY: 37 },
      { tileX: 63, tileY: 10 },
    ]);
    const expected = tiles
      .filter((t) => names.every((name) => rules[name]!(t.tileX, t.tileY)))
      .map(key)
      .sort();
    expect(expected).toHaveLength(370);
    expect(VERDANT_DIVIDE_SUPPLY_REGION).toHaveLength(370);
    expect(VERDANT_DIVIDE_SUPPLY_REGION.map(key).sort()).toEqual(expected);
    // No duplicates, and the precomputed list is what the function gives.
    expect(regionKeys.size).toBe(370);
    expect(supplyRegion(map).map(key).sort()).toEqual(expected);
    expect(
      supplyRegion(map, VERDANT_DIVIDE_HEADQUARTERS_TILES).map(key).sort(),
    ).toEqual(expected);
    for (const t of VERDANT_DIVIDE_SUPPLY_REGION) {
      expect(inRegion(mirror(t)), key(t)).toBe(true);
      for (const name of names)
        expect(rules[name]!(t.tileX, t.tileY), `${key(t)}: ${name}`).toBe(true);
    }
    expect(() =>
      validateSupplySites(map, VERDANT_DIVIDE_SUPPLY_REGION),
    ).not.toThrow();
  });

  it.each(Object.keys(rules))(
    "leaves out tiles that break only the rule of %s",
    (name) => {
      const outside = tiles.filter(
        (t) =>
          !rules[name]!(t.tileX, t.tileY) &&
          names.every(
            (other) => other === name || rules[other]!(t.tileX, t.tileY),
          ),
      );
      expect(outside.length).toBeGreaterThan(0);
      for (const t of outside) expect(inRegion(t), key(t)).toBe(false);
    },
  );

  it.each([
    ["column 19, one left of the band", { tileX: 19, tileY: 4 }],
    ["column 52, one right of the band", { tileX: 52, tileY: 43 }],
    ["row 1, next to the top edge", { tileX: 30, tileY: 1 }],
    ["row 46, next to the bottom edge", { tileX: 41, tileY: 46 }],
    ["a tile two from a deposit", { tileX: 40, tileY: 4 }],
    ["a tile seventeen from Blue's headquarters", { tileX: 25, tileY: 45 }],
    ["a tile seventeen from Red's headquarters", { tileX: 46, tileY: 2 }],
    ["a rock tile", { tileX: 50, tileY: 4 }],
  ])("leaves out %s", (_name, t) => {
    expect(inRegion(t)).toBe(false);
  });

  it("reaches each limit: the band's edge columns, rows two from the edges, eighteen tiles from a headquarters, three from a deposit", () => {
    const region = VERDANT_DIVIDE_SUPPLY_REGION;
    expect(region.some((t) => t.tileX === 20)).toBe(true);
    expect(region.some((t) => t.tileX === 51)).toBe(true);
    expect(region.some((t) => t.tileY === 2)).toBe(true);
    expect(region.some((t) => t.tileY === map.height - 3)).toBe(true);
    for (const hq of VERDANT_DIVIDE_HEADQUARTERS_TILES)
      expect(
        region.some(
          (t) => chebyshev(hq.tileX, hq.tileY, t.tileX, t.tileY) === 18,
        ),
      ).toBe(true);
    expect(
      region.some((t) =>
        deposits.some((d) => chebyshev(d.x, d.y, t.tileX, t.tileY) === 3),
      ),
    ).toBe(true);
  });

  // Each rejected list adds one bad pair (closed under the half turn) to the
  // valid region, so only the named defect can cause the rejection.
  const withPair = (tileX: number, tileY: number) => [
    ...VERDANT_DIVIDE_SUPPLY_REGION,
    { tileX, tileY },
    mirror({ tileX, tileY }),
  ];
  it.each([
    ["an empty list", []],
    ["a tile outside the map", withPair(-1, 5)],
    ["a fractional tile", withPair(36.5, 10)],
    ["a rock tile", withPair(50, 4)],
    ["a crystal deposit tile", withPair(40, 6)],
    ["a headquarters footprint tile", withPair(8, 37)],
    ["a headquarters exit-ring tile", withPair(10, 37)],
    [
      "a list that is not closed under the half turn",
      [tile(VERDANT_DIVIDE_SUPPLY_REGION[0]!)],
    ],
  ])("site validation rejects %s", (_name, sites) => {
    expect(() => validateSupplySites(createBattlefield(), sites)).toThrow();
  });

  it("each region tile is as far from one headquarters as its mirror is from the other", () => {
    const state = createGame();
    const ring = FOOTPRINT.headquarters + 1;
    // The exit facing the enemy: east of Blue's base, west of Red's.
    const facing = (owner: PlayerId) => {
      const hq = headquarters(state, owner)!;
      return tileCenter(
        Math.floor(hq.x / 1000) + (owner === 0 ? ring : -ring),
        Math.floor(hq.y / 1000),
      );
    };
    const steps = (owner: PlayerId, t: Tile) =>
      findPath(state, facing(owner), tileCenter(t.tileX, t.tileY)).length;
    const lengths = VERDANT_DIVIDE_SUPPLY_REGION.map((t) => {
      const blue = steps(0, t);
      expect(blue, key(t)).toBeGreaterThan(0);
      expect(steps(1, mirror(t)), key(t)).toBe(blue);
      return Math.min(blue, steps(1, t));
    });
    // Nothing in the region is a short walk from either base.
    expect(Math.min(...lengths)).toBeGreaterThanOrEqual(8);
    // The centre is as fair as a 72x48 half-turn map allows.
    expect(
      Math.abs(steps(0, SUPPLY_CENTRE) - steps(1, SUPPLY_CENTRE)),
    ).toBeLessThanOrEqual(1);
  });

  it("over the two centre tiles each side is nearer once, from the exits and from the starting Sentinels", () => {
    const state = createGame();
    const ring = FOOTPRINT.headquarters + 1;
    const facing = (owner: PlayerId) => {
      const hq = headquarters(state, owner)!;
      return tileCenter(
        Math.floor(hq.x / 1000) + (owner === 0 ? ring : -ring),
        Math.floor(hq.y / 1000),
      );
    };
    const steps = (from: Point, t: Tile) =>
      findPath(state, from, tileCenter(t.tileX, t.tileY)).length;
    const centre = tile(SUPPLY_CENTRE);
    // Facing exits: Blue's walk to one tile is Red's walk to the other.
    const exit = (owner: PlayerId, t: Tile) => steps(facing(owner), t);
    expect(exit(0, centre)).toBeGreaterThan(0);
    expect(exit(0, centre)).toBe(exit(1, CENTRE_MIRROR));
    expect(exit(1, centre)).toBe(exit(0, CENTRE_MIRROR));
    // Each side is nearer on one of the two tiles (or they are equal).
    const lead = (t: Tile) => Math.sign(exit(0, t) - exit(1, t));
    expect(lead(centre) + lead(CENTRE_MIRROR)).toBe(0);
    expect(Math.abs(exit(0, centre) - exit(1, centre))).toBeLessThanOrEqual(1);

    // Starting Sentinels: Blue's nearest to (36,23) is as far as Red's
    // nearest to (35,24), and the other way round.
    const sentinel = (owner: PlayerId, t: Tile) =>
      Math.min(
        ...state.entities
          .filter((e) => e.owner === owner && e.kind === "soldier")
          .map((e) => steps({ x: e.x, y: e.y }, t)),
      );
    expect(state.entities.filter((e) => e.kind === "soldier")).toHaveLength(6);
    expect(sentinel(0, centre)).toBe(sentinel(1, CENTRE_MIRROR));
    expect(sentinel(1, centre)).toBe(sentinel(0, CENTRE_MIRROR));
    // Red's nearest Sentinel is one step closer to (36,23), Blue's to (35,24).
    expect(sentinel(0, centre) - sentinel(1, centre)).toBe(1);
    expect(sentinel(1, CENTRE_MIRROR) - sentinel(0, CENTRE_MIRROR)).toBe(1);
  });
});

describe("supply drop sites", () => {
  const SEEDS = [1, 2, 3, 7, 2026, 0, 0xffffffff, 123456789];

  it.each([0, 2, 2026, 0xfffffffe, 123456788])(
    "the first crate of even seed %i lands on the centre tile (36,23)",
    (seed) => {
      expect(supplyDropSite(seed, 0)).toEqual({ tileX: 36, tileY: 23 });
      expect(supplyDropSite(seed, 0)).toEqual(SUPPLY_CENTRE);
      expect(tile(schedule(seed, 1)[0]!)).toEqual(SUPPLY_CENTRE);
    },
  );

  it.each([1, 3, 7, 3141592653, 0xffffffff, 123456789])(
    "the first crate of odd seed %i lands on the centre's mirror (35,24)",
    (seed) => {
      expect(supplyDropSite(seed, 0)).toEqual({ tileX: 35, tileY: 24 });
      expect(supplyDropSite(seed, 0)).toEqual(mirror(SUPPLY_CENTRE));
      expect(tile(schedule(seed, 1)[0]!)).toEqual(CENTRE_MIRROR);
    },
  );

  it("over consecutive seeds the first crate alternates between the centre tiles", () => {
    const sites = Array.from({ length: 24 }, (_, i) =>
      key(supplyDropSite(i + 1, 0)),
    );
    expect(sites.filter((s) => s === key(SUPPLY_CENTRE))).toHaveLength(12);
    expect(sites.filter((s) => s === key(CENTRE_MIRROR))).toHaveLength(12);
    sites.forEach((s, i) => expect(s).toBe(key(firstSite(i + 1))));
  });

  // Recorded on the 72x48 map, after drop 0 began to alternate (the
  // earlier record from before the alternation was for the 40x28 map) and
  // after combining the canal crossings with the high ground:
  // the pairs of drops 1 to 6 are a fixed function of the seed.
  it.each([
    [1, "35,24 36,23 36,10 35,37 44,11 27,36"],
    [2, "22,9 49,38 43,14 28,33 31,7 40,40"],
    [2026, "35,28 36,19 26,36 45,11 26,34 45,13"],
    [0xffffffff, "40,3 31,44 46,28 25,19 21,9 50,38"],
  ])("seed %i keeps its recorded pairs for drops 1 to 6", (seed, sites) => {
    expect(
      Array.from({ length: 6 }, (_, i) =>
        key(supplyDropSite(seed, i + 1)),
      ).join(" "),
    ).toBe(sites);
  });

  it.each([
    { hills: false, channels: false, tileX: 30, tileY: 35 },
    { hills: false, channels: true, tileX: 24, tileY: 11 },
    { hills: true, channels: false, tileX: 28, tileY: 33 },
  ])(
    "continues the original crate schedule (hills=$hills, channels=$channels)",
    ({ hills, channels, tileX, tileY }) => {
      const state = battlefield(1);
      state.map = createBattlefield(hills, channels);
      const landTick = SUPPLY_DROP.firstLandTick + SUPPLY_DROP.intervalTicks;
      state.tick = landTick;
      state.supplyDrop = {
        tileX,
        tileY,
        landTick,
        holder: null,
        progress: 0,
      };
      const resumed = restore(serialize(state));
      expect(resumed.supplyDrop).toEqual(state.supplyDrop);
      expect(restore(serialize(resumed)).supplyDrop).toEqual(state.supplyDrop);
      resumed.tick = landTickOf(2) - SUPPLY_DROP.noticeTicks;
      resumed.supplyDrop = null;
      step(resumed);
      expect(resumed.supplyDrop).toMatchObject(mirror({ tileX, tileY }));
    },
  );

  it("later crates come in mirrored pairs from the region", () => {
    for (const seed of SEEDS) {
      const sites = Array.from({ length: 9 }, (_, k) =>
        supplyDropSite(seed, k),
      );
      for (const [k, site] of sites.entries()) {
        expect(
          Number.isInteger(site.tileX) && Number.isInteger(site.tileY),
        ).toBe(true);
        if (k > 0) expect(inRegion(site), `seed ${seed} drop ${k}`).toBe(true);
      }
      // Drops 1 and 2, 3 and 4, ... are a tile and its half-turn mirror, so
      // each side gets the nearer crate of a pair once.
      for (let k = 1; k + 1 < sites.length; k += 2)
        expect(sites[k + 1], `seed ${seed} pair ${k}`).toEqual(
          mirror(sites[k]!),
        );
    }
  });

  it("the simulation lands each crate on the site of its seed and index", () => {
    for (const seed of [5, 2026, 0xdeadbeef]) {
      const drops = schedule(seed, 5);
      expect(drops).toHaveLength(5);
      drops.forEach((drop, k) => {
        expect(drop.landTick).toBe(landTickOf(k));
        expect(tile(drop)).toEqual(supplyDropSite(seed, k));
      });
      expect(tile(drops[2]!)).toEqual(mirror(drops[1]!));
      expect(tile(drops[4]!)).toEqual(mirror(drops[3]!));
    }
  });

  it("the same seed gives the same sequence, different seeds different ones", () => {
    const sequence = (seed: number) =>
      Array.from({ length: 8 }, (_, k) => key(supplyDropSite(seed, k))).join(
        " ",
      );
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    for (const seed of seeds) expect(sequence(seed)).toBe(sequence(seed));
    expect(schedule(42, 3)).toEqual(schedule(42, 3));
    // Distinct seeds almost always differ; allow one accidental match.
    expect(new Set(seeds.map(sequence)).size).toBeGreaterThanOrEqual(
      seeds.length - 1,
    );
    // Within a match the pairs move around: the first two pairs differ.
    const moving = seeds.filter(
      (seed) => key(supplyDropSite(seed, 1)) !== key(supplyDropSite(seed, 3)),
    );
    expect(moving.length).toBeGreaterThanOrEqual(seeds.length - 1);
  });

  it("spreads crates over the region across seeds and across pairs", () => {
    const bySeed = new Set(
      Array.from({ length: 200 }, (_, seed) =>
        key(supplyDropSite(seed + 1, 1)),
      ),
    );
    // 200 uniform draws from 370 tiles cover about 155 of them.
    expect(bySeed.size).toBeGreaterThanOrEqual(110);
    const byPair = new Set(
      Array.from({ length: 200 }, (_, p) =>
        key(supplyDropSite(2026, 2 * p + 1)),
      ),
    );
    expect(byPair.size).toBeGreaterThanOrEqual(110);
  });

  it("follows the seed in a real computer match", () => {
    // Armies fight over the crates; the sites do not depend on that.
    const state = createGame(31337);
    const ai = new SkirmishOpponent();
    const seen: string[] = [];
    let previous: string | null = null;
    while (state.tick <= landTickOf(2) && state.outcome === "playing") {
      for (const owner of [0, 1] as const)
        for (const command of ai.commands(state, owner))
          submitCommand(state, command);
      step(state);
      const drop = state.supplyDrop;
      const now = drop ? `${key(drop)}@${drop.landTick}` : null;
      if (now && now !== previous) seen.push(now);
      previous = now;
    }
    // The match may end before drop 2 (Red wins at 3385 on this seed); every
    // drop announced while it ran is checked, and that includes drops 0 and 1.
    expect(seen.length).toBeGreaterThanOrEqual(2);
    // 31337 is odd: the first crate lands on the centre's mirror.
    expect(seen[0]).toBe(`${key(CENTRE_MIRROR)}@${landTickOf(0)}`);
    expect(seen).toEqual(
      seen.map((_, k) => `${key(supplyDropSite(31337, k))}@${landTickOf(k)}`),
    );
  });
});

describe("supply drop schedule", () => {
  it("announces nothing before 0:15, then lands the first crate at 0:30", () => {
    const state = battlefield();
    while (state.tick < ANNOUNCE) {
      step(state);
      expect(state.supplyDrop).toBeNull();
    }
    expect(supplyDropPhase(state)).toEqual({ phase: "none" });
    // The step resolving tick 0:15 announces the drop for 0:30.
    expect(state.tick).toBe(seconds(15));
    step(state);
    expect(state.supplyDrop).toEqual({
      ...SUPPLY_CENTRE,
      landTick: seconds(30),
      holder: null,
      progress: 0,
    });
    expect(supplyDropPhase(state)).toEqual({
      phase: "announced",
      ticksRemaining: SUPPLY_DROP.firstLandTick - state.tick,
    });
    // Nothing is captured before landing, even with a unit on the site.
    passive(
      state,
      "soldier",
      0,
      tileCenter(state.supplyDrop!.tileX, state.supplyDrop!.tileY),
    );
    stepTo(state, SUPPLY_DROP.firstLandTick);
    expect(state.supplyDrop).toMatchObject({ holder: null, progress: 0 });
    expect(credits(state)).toEqual([360, 360]);
  });

  it("repeats every interval and is stable per seed", () => {
    const drops = schedule(2026, 4);
    expect(drops).toHaveLength(4);
    // Announced at 0:15, 1:45, 3:15 and 4:45; landing 15 s later.
    expect(drops.map((d) => d.announcedAt)).toEqual(
      [15, 105, 195, 285].map(seconds),
    );
    expect(drops.map((d) => d.landTick)).toEqual(
      [30, 120, 210, 300].map(seconds),
    );
    drops.forEach((drop, k) => {
      expect(drop.announcedAt).toBe(ANNOUNCE + k * SUPPLY_DROP.intervalTicks);
      expect(drop.landTick).toBe(landTickOf(k));
    });
    expect(schedule(2026, 4)).toEqual(drops);
  });

  it("never reads or advances the random state", () => {
    for (const seed of [2026, 9]) {
      const state = battlefield(seed);
      const initial = state.randomState;
      const announced: number[] = [];
      while (state.tick <= ANNOUNCE + 2 * SUPPLY_DROP.intervalTicks + 5) {
        const before = state.supplyDrop;
        step(state);
        expect(state.randomState).toBe(initial);
        if (!before && state.supplyDrop) announced.push(state.tick - 1);
      }
      expect(announced).toHaveLength(3);
      // A different random state does not change where crates land.
      const shifted = battlefield(seed);
      shifted.randomState = (initial ^ 0x5a5a5a5a) >>> 0 || 1;
      stepTo(shifted, ANNOUNCE + SUPPLY_DROP.intervalTicks + 1);
      expect(tile(shifted.supplyDrop!)).toEqual(supplyDropSite(seed, 1));
    }
  });

  it("an unheld crate expires unpaid and the next one keeps the schedule", () => {
    const state = battlefield();
    stepTo(state, SUPPLY_DROP.firstLandTick + 1);
    expect(supplyDropPhase(state)).toEqual({
      phase: "landed",
      ticksRemaining:
        SUPPLY_DROP.firstLandTick + SUPPLY_DROP.lifetimeTicks - state.tick,
    });
    const expiry = SUPPLY_DROP.firstLandTick + SUPPLY_DROP.lifetimeTicks;
    stepTo(state, expiry - 1);
    expect(state.supplyDrop).not.toBeNull();
    stepTo(state, expiry + 1);
    expect(state.supplyDrop).toBeNull();
    expect(supplyDropPhase(state)).toEqual({ phase: "none" });
    stepTo(state, ANNOUNCE + SUPPLY_DROP.intervalTicks);
    expect(state.supplyDrop).toBeNull();
    step(state);
    expect(state.supplyDrop).toMatchObject({
      ...supplyDropSite(state.seed, 1),
      landTick: landTickOf(1),
    });
    expect(credits(state)).toEqual([360, 360]);
  });

  it("a crate captured early does not change the next site", () => {
    const state = battlefield(77);
    passive(state, "soldier", 0, landed(state, 1));
    stepTimes(state, CAPTURE);
    expect(state.supplyDrop).toBeNull();
    stepTo(state, landTickOf(2) - SUPPLY_DROP.noticeTicks + 1);
    expect(tile(state.supplyDrop!)).toEqual(mirror(supplyDropSite(77, 1)));
  });

  it("a snapshot taken before an announcement announces the same drop", () => {
    const state = createGame();
    advance(state, ANNOUNCE - 100, [0, 1]);
    expect(state.supplyDrop).toBeNull();
    const restored = restore(serialize(state));
    advance(state, ANNOUNCE + 1 - state.tick, [0, 1]);
    advance(restored, ANNOUNCE + 1 - restored.tick, [0, 1]);
    expect(state.supplyDrop).not.toBeNull();
    expect(restored.supplyDrop).toEqual(state.supplyDrop);
    expect(hashState(restored)).toBe(hashState(state));
  });
});

/**
 * Per-match seeds make browser matches that run past the second drop's
 * announcement play on a different seed each time: the match control
 * (`complete-match.spec.ts`: one Harvester and one Sentinel queued, then up
 * to 12,000 accelerated ticks) and the real defeat in
 * `match-summary.spec.ts`. They must end the same way whatever the seed.
 */
describe("supply drops with per-match seeds", () => {
  it.each([2026, 1, 2, 3, 0xdeadbeef, 0])(
    "the accelerated control match ends before 12,000 ticks with seed %i",
    (seed) => {
      const state = createGame(seed);
      for (const kind of ["harvester", "soldier"] as const)
        expect(
          submitCommand(state, {
            type: "produce",
            playerId: 0,
            tick: state.tick,
            headquartersId: headquarters(state, 0)!.id,
            kind,
          }),
        ).toEqual({ ok: true });
      advance(state, 12000, [1]);
      expect(["blue", "red"]).toContain(state.outcome);
      expect(state.tick).toBeLessThan(12000);
      expect(state.players[0].produced).toBeGreaterThanOrEqual(2);
    },
  );

  // `match-summary.spec.ts`: Blue stays idle and must lose to the opponent.
  it.each([2026, 1, 2, 3, 0xdeadbeef, 0])(
    "an idle Blue loses within 12,000 ticks with seed %i",
    (seed) => {
      const state = createGame(seed);
      advance(state, 12000, [1]);
      expect(state.outcome).toBe("red");
    },
  );
});

describe("supply drop capture", () => {
  it.each([0, 1] as const)(
    "a lone combat unit of player %i is paid exactly once after a full hold",
    (owner) => {
      const state = battlefield();
      const site = landed(state);
      passive(state, "soldier", owner, site);
      const gathered = state.players.map((p) => p.gathered);
      const produced = state.players.map((p) => p.produced);
      expectCaptureAfterFullHold(state, owner);
      // The reward is not harvesting income.
      expect(state.players.map((p) => p.gathered)).toEqual(gathered);
      expect(state.players.map((p) => p.produced)).toEqual(produced);
      // The unit keeps standing there: no second payment.
      const after = credits(state);
      stepTimes(state, 3 * CAPTURE);
      expect(credits(state)).toEqual(after);
      expect(state.supplyDrop).toBeNull();
    },
  );

  it.each(["tank", "shielded-sentinel", "artillery", "medic"] as const)(
    "a %s captures like a Sentinel",
    (kind) => {
      const state = battlefield();
      passive(state, kind, 1, landed(state, 2));
      expectCaptureAfterFullHold(state, 1);
    },
  );

  it("an enemy combat unit in the radius holds progress at zero until it leaves", () => {
    const state = battlefield();
    const site = landed(state, 1);
    passive(state, "soldier", 0, site, -600);
    const enemy = passive(state, "soldier", 1, site, 600);
    const before = credits(state);
    for (let i = 0; i < 3 * CAPTURE; i++) {
      step(state);
      expect(state.supplyDrop).toMatchObject({ holder: null, progress: 0 });
    }
    expect(credits(state)).toEqual(before);
    state.entities = state.entities.filter((e) => e.id !== enemy.id);
    expectCaptureAfterFullHold(state, 0);
  });

  it("a change of holder restarts the capture from zero", () => {
    const state = battlefield();
    const site = landed(state);
    const blue = passive(state, "soldier", 0, site);
    stepTimes(state, 60);
    expect(state.supplyDrop).toMatchObject({ holder: 0, progress: 60 });
    state.entities = state.entities.filter((e) => e.id !== blue.id);
    passive(state, "soldier", 1, site);
    step(state);
    expect(state.supplyDrop).toMatchObject({ holder: 1, progress: 1 });
    stepTimes(state, CAPTURE - 2);
    expect(credits(state)).toEqual([360, 360]);
    step(state);
    expect(credits(state)).toEqual([360, 360 + SUPPLY_DROP.reward]);
    expect(state.supplyDrop).toBeNull();
  });

  it("leaving the radius resets progress; the boundary uses distance from the tile centre", () => {
    const state = battlefield();
    const site = landed(state, 3);
    // 1414 from the centre: inside the 1500 radius.
    const unit = passive(state, "soldier", 0, site, 1000, 1000);
    stepTimes(state, 50);
    expect(state.supplyDrop).toMatchObject({ holder: 0, progress: 50 });
    // 1556 from the centre: outside.
    unit.x = site.x + 1100;
    unit.y = site.y + 1100;
    step(state);
    expect(state.supplyDrop).toMatchObject({ holder: null, progress: 0 });
    stepTimes(state, 2 * CAPTURE);
    expect(state.supplyDrop).toMatchObject({ holder: null, progress: 0 });
    // An enemy just outside the radius does not block a capture.
    passive(state, "soldier", 1, site, 1100, -1100);
    unit.x = site.x;
    unit.y = site.y;
    expectCaptureAfterFullHold(state, 0);
  });

  it("a Harvester neither captures nor blocks", () => {
    const state = battlefield();
    const site = landed(state);
    const harvester = passive(state, "harvester", 0, site);
    stepTimes(state, 3 * CAPTURE);
    expect(harvester.x).toBe(site.x);
    expect(state.supplyDrop).toMatchObject({ holder: null, progress: 0 });
    expect(credits(state)).toEqual([360, 360]);
    passive(state, "soldier", 1, site, 500);
    expectCaptureAfterFullHold(state, 1);
  });

  it("a building neither captures nor blocks", () => {
    const state = battlefield();
    const site = landed(state, 1);
    const { tileX, tileY } = state.supplyDrop!;
    const neighbour = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].find(
      ([dx, dy]) =>
        state.map.terrain[(tileY + dy!) * state.map.width + tileX + dx!] ===
          0 &&
        !state.map.deposits.some(
          (d) =>
            Math.floor(d.x / 1000) === tileX + dx! &&
            Math.floor(d.y / 1000) === tileY + dy!,
        ),
    )!;
    const turret = passive(
      state,
      "turret",
      0,
      tileCenter(tileX + neighbour[0]!, tileY + neighbour[1]!),
    );
    expect(turret.construction).toBe(0);
    stepTimes(state, 3 * CAPTURE);
    expect(state.supplyDrop).toMatchObject({ holder: null, progress: 0 });
    expect(credits(state)).toEqual([360, 360]);
    passive(state, "soldier", 1, site);
    expectCaptureAfterFullHold(state, 1);
  });

  it("a destroyed unit neither captures nor blocks on the tick it dies", () => {
    const blocked = battlefield();
    const site = landed(blocked);
    passive(blocked, "soldier", 0, site);
    passive(blocked, "soldier", 1, site, 500).health = 0;
    blocked.supplyDrop!.holder = 0;
    blocked.supplyDrop!.progress = CAPTURE - 1;
    step(blocked);
    expect(credits(blocked)).toEqual([360 + SUPPLY_DROP.reward, 360]);
    expect(blocked.supplyDrop).toBeNull();

    const lone = battlefield();
    passive(lone, "soldier", 0, landed(lone)).health = 0;
    lone.supplyDrop!.holder = 0;
    lone.supplyDrop!.progress = CAPTURE - 1;
    step(lone);
    expect(credits(lone)).toEqual([360, 360]);
    expect(lone.supplyDrop).toMatchObject({ holder: null, progress: 0 });
  });

  it("expiry interrupts an unfinished capture without payment", () => {
    const state = battlefield();
    const site = landed(state);
    state.supplyDrop!.landTick = state.tick - SUPPLY_DROP.lifetimeTicks + 30;
    passive(state, "soldier", 0, site);
    stepTimes(state, 40);
    expect(state.supplyDrop).toBeNull();
    expect(credits(state)).toEqual([360, 360]);
  });

  it.each([0, 1] as const)(
    "after a real fight, only the survivor's side (player %i) is paid",
    (winner) => {
      const state = battlefield();
      const site = landed(state, 2);
      const loser = other(winner);
      spawnEntity(state, "soldier", winner, { x: site.x - 500, y: site.y });
      spawnEntity(state, "soldier", winner, { x: site.x, y: site.y - 500 });
      const victim = spawnEntity(state, "soldier", loser, {
        x: site.x + 500,
        y: site.y,
      });
      const before = credits(state);
      let died = -1;
      let paid = -1;
      for (let i = 0; i < 800 && state.supplyDrop; i++) {
        step(state);
        if (died < 0 && !state.entities.some((e) => e.id === victim.id))
          died = state.tick;
        if (paid < 0 && credits(state)[winner] !== before[winner])
          paid = state.tick;
      }
      expect(died).toBeGreaterThan(0);
      expect(paid).toBeGreaterThanOrEqual(died + CAPTURE - 1);
      const expected = [...before] as [number, number];
      expected[winner] += SUPPLY_DROP.reward;
      expect(credits(state)).toEqual(expected);
    },
  );
});

describe("supply drop snapshots", () => {
  it("a snapshot taken mid-capture continues to the same payment and hash", () => {
    const state = battlefield();
    passive(state, "soldier", 0, landed(state));
    stepTimes(state, 40);
    const restored = restore(serialize(state));
    expect(restored.supplyDrop).toEqual(state.supplyDrop);
    expect(restored.supplyDrop).toMatchObject({ holder: 0, progress: 40 });
    stepTimes(state, CAPTURE);
    stepTimes(restored, CAPTURE);
    expect(credits(restored)).toEqual([360 + SUPPLY_DROP.reward, 360]);
    expect(hashState(restored)).toBe(hashState(state));
  });

  it.each([2026, 31337])(
    "a full computer match with seed %i continues identically from a snapshot taken after landing",
    (seed) => {
      const state = createGame(seed);
      advance(state, SUPPLY_DROP.firstLandTick + 50, [0, 1]);
      expect(state.supplyDrop).not.toBeNull();
      expect(tile(state.supplyDrop!)).toEqual(firstSite(seed));
      const restored = restore(serialize(state));
      expect(hashState(restored)).toBe(hashState(state));
      advance(state, 1500, [0, 1]);
      advance(restored, 1500, [0, 1]);
      expect(hashState(restored)).toBe(hashState(state));
    },
  );

  it("a snapshot saved before supply drops existed loads with no drop and continues", () => {
    const state = createGame();
    advance(state, 100, [0, 1]);
    expect(state.tick).toBeLessThan(ANNOUNCE);
    const legacy = JSON.parse(serialize(state)) as Record<string, unknown>;
    expect(legacy.supplyDrop).toBeNull();
    delete legacy.supplyDrop;
    const restored = restore(JSON.stringify(legacy));
    expect(restored.supplyDrop).toBeNull();
    // Key order may differ from a fresh game, so compare values, not hashes.
    advance(state, ANNOUNCE + 1 - state.tick, [0, 1]);
    advance(restored, ANNOUNCE + 1 - restored.tick, [0, 1]);
    expect(restored.supplyDrop).not.toBeNull();
    expect(restored.supplyDrop).toEqual(state.supplyDrop);
    expect(restored.randomState).toBe(state.randomState);
    expect(restored.entities).toEqual(state.entities);
    expect(restored.players).toEqual(state.players);
  });

  it("restores a valid record on any scheduled site unchanged", () => {
    for (const seed of [2026, 0xfeedbeef])
      for (const k of [0, 1, 2, 3, 4]) {
        const state = battlefield(seed);
        landed(state, k);
        state.supplyDrop!.holder = 1;
        state.supplyDrop!.progress = 12;
        const restored = restore(serialize(state));
        expect(restored.supplyDrop).toEqual(state.supplyDrop);
        expect(restored.seed).toBe(seed >>> 0);
      }
    // An announced crate, too.
    const state = battlefield(55);
    stepTo(state, landTickOf(1) - 100);
    expect(state.supplyDrop).toMatchObject(supplyDropSite(55, 1));
    expect(restore(serialize(state)).supplyDrop).toEqual(state.supplyDrop);
  });

  it("a snapshot taken during a mirrored pair continues to the mirror crate", () => {
    const state = battlefield(8080);
    passive(state, "soldier", 1, landed(state, 1));
    stepTimes(state, 30);
    const restored = restore(serialize(state));
    stepTo(state, landTickOf(2) - SUPPLY_DROP.noticeTicks + 1);
    stepTo(restored, landTickOf(2) - SUPPLY_DROP.noticeTicks + 1);
    expect(tile(restored.supplyDrop!)).toEqual(mirror(supplyDropSite(8080, 1)));
    expect(restored.supplyDrop).toEqual(state.supplyDrop);
    expect(hashState(restored)).toBe(hashState(state));
  });

  it.each([
    ["even", 2026, CENTRE_MIRROR],
    ["even", 0, CENTRE_MIRROR],
    ["odd", 7, { tileX: 36, tileY: 23 }],
    ["odd", 0xffffffff, { tileX: 36, tileY: 23 }],
  ] as const)(
    "rejects drop 0 of an %s seed (%i) on the other centre tile",
    (_parity, seed, wrong) => {
      const state = battlefield(seed);
      landed(state, 0);
      expect(tile(state.supplyDrop!)).toEqual(firstSite(seed));
      const snapshot = JSON.parse(serialize(state)) as {
        supplyDrop: Record<string, unknown>;
      };
      expect(() => restore(JSON.stringify(snapshot))).not.toThrow();
      Object.assign(snapshot.supplyDrop, wrong);
      expect(() => restore(JSON.stringify(snapshot))).toThrow();
      // An announced drop 0 on the wrong tile is rejected too.
      const announced = battlefield(seed);
      stepTo(announced, ANNOUNCE + 1);
      expect(tile(announced.supplyDrop!)).toEqual(firstSite(seed));
      const early = JSON.parse(serialize(announced)) as {
        supplyDrop: Record<string, unknown>;
      };
      Object.assign(early.supplyDrop, wrong);
      expect(() => restore(JSON.stringify(early))).toThrow();
    },
  );

  const valid = () => {
    const state = battlefield();
    landed(state, 1);
    return JSON.parse(serialize(state)) as Record<string, unknown> & {
      supplyDrop: Record<string, unknown>;
    };
  };
  it.each<[string, (s: ReturnType<typeof valid>) => void]>([
    [
      "a string record",
      (s) => ((s as Record<string, unknown>).supplyDrop = "crate"),
    ],
    [
      "an array record",
      (s) => ((s as Record<string, unknown>).supplyDrop = []),
    ],
    ["an empty record", (s) => (s.supplyDrop = {})],
    ["a missing tileX", (s) => delete s.supplyDrop.tileX],
    ["a fractional tileX", (s) => (s.supplyDrop.tileX = 20.5)],
    ["a negative tileY", (s) => (s.supplyDrop.tileY = -1)],
    ["a tileX outside the map", (s) => (s.supplyDrop.tileX = map.width)],
    ["a tileY outside the map", (s) => (s.supplyDrop.tileY = map.height)],
    ["a string landTick", (s) => (s.supplyDrop.landTick = "600")],
    ["a null landTick", (s) => (s.supplyDrop.landTick = null)],
    ["holder 2", (s) => (s.supplyDrop.holder = 2)],
    ["a string holder", (s) => (s.supplyDrop.holder = "0")],
    ["a negative progress", (s) => (s.supplyDrop.progress = -1)],
    ["a fractional progress", (s) => (s.supplyDrop.progress = 0.5)],
    ["a missing progress", (s) => delete s.supplyDrop.progress],
    // Exactly the five keys tileX, tileY, landTick, holder and progress.
    ["an extra key", (s) => (s.supplyDrop.owner = 0)],
    ["an extra null key", (s) => (s.supplyDrop.winner = null)],
    [
      "an extra key on an announced crate",
      (s) => {
        s.tick = landTickOf(1) - 100;
        s.supplyDrop.extra = "crate";
      },
    ],
    // The record sits on drop 1's scheduled site; any other tile is a
    // record the simulation could not have produced.
    [
      "the mirror of the scheduled tile",
      (s) => Object.assign(s.supplyDrop, mirror(supplyDropSite(2026, 1))),
    ],
    [
      "the centre tile off drop 0",
      (s) => Object.assign(s.supplyDrop, SUPPLY_CENTRE),
    ],
    [
      "another region tile",
      (s) =>
        Object.assign(
          s.supplyDrop,
          tile(
            VERDANT_DIVIDE_SUPPLY_REGION.find(
              (t) => key(t) !== key(supplyDropSite(2026, 1)),
            )!,
          ),
        ),
    ],
    [
      "drop 1's tile under drop 3's landing tick",
      (s) => {
        s.tick = landTickOf(3) + 20;
        s.supplyDrop.landTick = landTickOf(3);
      },
    ],
    [
      "a seed that schedules another tile",
      (s) =>
        (s.seed = [1, 2, 3, 4, 5].find(
          (seed) =>
            key(supplyDropSite(seed, 1)) !== key(supplyDropSite(2026, 1)),
        )),
    ],
  ])("rejects a snapshot with %s", (_name, corrupt) => {
    const snapshot = valid();
    expect(() => restore(JSON.stringify(snapshot))).not.toThrow();
    corrupt(snapshot);
    expect(() => restore(JSON.stringify(snapshot))).toThrow();
  });
});
