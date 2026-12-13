import { describe, expect, it } from "vitest";
import {
  ELEVATION_HIGH_GROUND,
  TERRAIN_ROCK,
  type Entity,
  type PlayerId,
} from "@bac/shared";
import { DEFINITIONS, tileCenter, tunnelLength } from "@bac/content";
import {
  hashState,
  nearestWalkable,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { advance } from "./index";
import { entrant, tunnelGame } from "./tunnel-fixtures";

const CARDINAL = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
const DIAGONAL = [
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1],
] as const;

function trenchesAround(
  g: ReturnType<typeof tunnelGame>,
  tile: { tileX: number; tileY: number },
  owner: PlayerId,
  offsets: readonly (readonly [number, number])[],
) {
  for (const [dx, dy] of offsets)
    g.s.trenches.push({
      owner,
      tileX: tile.tileX + dx,
      tileY: tile.tileY + dy,
    });
}

describe("tunnel exits blocked by trenches (#826)", () => {
  it("leaves through a diagonal tile when enemy trenches cover every side of the exit", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0);
    trenchesAround(g, g.end, 1, CARDINAL);
    expect(submitCommand(g.s, a.command).ok).toBe(true);
    advance(g.s, 200);
    expect(a.unit.tunnel).toBeUndefined();
    expect(a.unit.order.type).toBe("idle");
    const tileX = Math.floor(a.unit.x / 1000),
      tileY = Math.floor(a.unit.y / 1000);
    expect(Math.abs(tileX - g.end.tileX)).toBe(1);
    expect(Math.abs(tileY - g.end.tileY)).toBe(1);
  });

  it("steps into the unit's own trench next to its own exit", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0);
    trenchesAround(g, g.end, 0, [...CARDINAL, ...DIAGONAL]);
    expect(submitCommand(g.s, a.command).ok).toBe(true);
    advance(g.s, 200);
    expect(a.unit.tunnel).toBeUndefined();
    expect(
      Math.abs(Math.floor(a.unit.x / 1000) - g.end.tileX) +
        Math.abs(Math.floor(a.unit.y / 1000) - g.end.tileY),
    ).toBe(1);
  });

  it("turns back and leaves at its entry when the far exit is sealed on all sides", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0);
    trenchesAround(g, g.end, 1, [...CARDINAL, ...DIAGONAL]);
    expect(submitCommand(g.s, a.command).ok).toBe(true);
    advance(g.s, 60);
    expect(a.unit.tunnel).toBeDefined();
    const copy = restore(serialize(g.s));
    advance(g.s, 300);
    advance(copy, 300);
    expect(hashState(copy)).toBe(hashState(g.s));
    expect(a.unit.tunnel).toBeUndefined();
    expect(a.unit.order.type).toBe("idle");
    expect(
      Math.abs(Math.floor(a.unit.x / 1000) - g.start.tileX),
    ).toBeLessThanOrEqual(1);
  });

  it("keeps using a side tile when only the corners have trenches", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0);
    trenchesAround(g, g.end, 1, DIAGONAL);
    expect(submitCommand(g.s, a.command).ok).toBe(true);
    advance(g.s, 200);
    expect(a.unit.tunnel).toBeUndefined();
    expect(
      Math.abs(Math.floor(a.unit.x / 1000) - g.end.tileX) +
        Math.abs(Math.floor(a.unit.y / 1000) - g.end.tileY),
    ).toBe(1);
  });

  it("waits at an exit where the only free tiles hold units, as before", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0);
    trenchesAround(g, g.end, 1, [...CARDINAL.slice(1), ...DIAGONAL]);
    const [dx, dy] = CARDINAL[0];
    const blocker = spawnEntity(
      g.s,
      "harvester",
      0,
      tileCenter(g.end.tileX + dx, g.end.tileY + dy),
    );
    blocker.order = { type: "idle" };
    expect(submitCommand(g.s, a.command).ok).toBe(true);
    advance(g.s, 200);
    expect(a.unit.tunnel?.progress).toBe(tunnelLength(g.t.route));
    expect(a.unit.tunnel?.entry).toBe(0);
  });
});

describe("tunnels sealed at both ends (#826)", () => {
  const ALL = [...CARDINAL, ...DIAGONAL];

  it.each([0, 1] as const)(
    "brings player %i's traveler up near the far end instead of bouncing forever",
    (owner) => {
      const g = tunnelGame(owner),
        a = entrant(g, owner, 0);
      expect(submitCommand(g.s, a.command).ok).toBe(true);
      for (let i = 0; i < 20 && !a.unit.tunnel; i++) advance(g.s, 1);
      expect(a.unit.tunnel).toBeDefined();
      // Seal both ends once the unit is underground: the far end with the
      // enemy's 8 trenches (its whole limit) and the near end with rock.
      const enemy = owner === 0 ? 1 : 0;
      trenchesAround(g, g.end, enemy, ALL);
      const { width } = g.s.map;
      for (const [dx, dy] of ALL)
        g.s.map.terrain[(g.start.tileY + dy) * width + g.start.tileX + dx] =
          TERRAIN_ROCK;
      advance(g.s, 40);
      const copy = restore(serialize(g.s));
      advance(g.s, 400);
      advance(copy, 400);
      expect(hashState(copy)).toBe(hashState(g.s));
      expect(a.unit.tunnel).toBeUndefined();
      expect(a.unit.order.type).toBe("idle");
      // It comes up beside the far end, outside the sealed ring.
      const tileX = Math.floor(a.unit.x / 1000),
        tileY = Math.floor(a.unit.y / 1000);
      expect(
        Math.max(Math.abs(tileX - g.end.tileX), Math.abs(tileY - g.end.tileY)),
      ).toBeLessThanOrEqual(2);
      // And it takes orders again.
      expect(
        submitCommand(g.s, {
          type: "stop",
          playerId: owner,
          tick: g.s.tick,
          entityIds: [a.unit.id],
        }).ok,
      ).toBe(true);
    },
  );

  it.each([0, 1] as const)(
    "still turns player %i's traveler back when only the far end is sealed",
    (owner) => {
      const g = tunnelGame(owner),
        a = entrant(g, owner, 0);
      trenchesAround(g, g.end, owner === 0 ? 1 : 0, ALL);
      expect(submitCommand(g.s, a.command).ok).toBe(true);
      advance(g.s, 400);
      expect(a.unit.tunnel).toBeUndefined();
      expect(
        Math.abs(Math.floor(a.unit.x / 1000) - g.start.tileX),
      ).toBeLessThanOrEqual(1);
    },
  );

  it.each([0, 1] as const)(
    "brings player %i's collapse survivors up even when their origin end is sealed",
    (owner) => {
      const g = tunnelGame(owner),
        a = entrant(g, owner, 0);
      expect(submitCommand(g.s, a.command).ok).toBe(true);
      for (let i = 0; i < 20 && !a.unit.tunnel; i++) advance(g.s, 1);
      expect(a.unit.tunnel).toBeDefined();
      trenchesAround(g, g.start, owner === 0 ? 1 : 0, ALL);
      g.s.entities.find((e) => e.id === g.t.entrances[1])!.health = 0;
      advance(g.s, 3);
      expect(a.unit.tunnel).toBeUndefined();
      expect(a.unit.health).toBeGreaterThan(0);
      expect(g.s.tunnels).toHaveLength(0);
    },
  );
});

/** Rock on the eight tiles around `tile`. */
function rockAround(
  g: ReturnType<typeof tunnelGame>,
  tile: { tileX: number; tileY: number },
) {
  const { width } = g.s.map;
  for (const [dx, dy] of [...CARDINAL, ...DIAGONAL])
    g.s.map.terrain[(tile.tileY + dy) * width + tile.tileX + dx] = TERRAIN_ROCK;
}

/** Sends `count` Sentinels of `owner` into the start entrance and waits until all are underground. */
function travelers(
  g: ReturnType<typeof tunnelGame>,
  owner: PlayerId,
  count: number,
): Entity[] {
  const units = Array.from({ length: count }, (_, i) => {
    const unit = spawnEntity(
      g.s,
      "soldier",
      owner,
      tileCenter(g.start.tileX + i, g.start.tileY + 2),
    );
    unit.order = { type: "idle" };
    return unit;
  });
  expect(
    submitCommand(g.s, {
      type: "enter-tunnel",
      playerId: owner,
      tick: g.s.tick,
      entityIds: units.map((u) => u.id),
      entranceId: g.t.entrances[0],
    }).ok,
  ).toBe(true);
  for (let i = 0; i < 200 && units.some((u) => !u.tunnel); i++) advance(g.s, 1);
  for (const u of units) expect(u.tunnel).toBeDefined();
  return units;
}

function expectSpaced(a: Entity, b: Entity) {
  expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(
    DEFINITIONS[a.kind].radius + DEFINITIONS[b.kind].radius,
  );
}

function elevationAt(g: ReturnType<typeof tunnelGame>, x: number, y: number) {
  const { width, elevation } = g.s.map;
  return elevation![Math.floor(y / 1000) * width + Math.floor(x / 1000)];
}

describe("sealed-tunnel fallback keeps bodies apart and stays level (#847)", () => {
  const ALL = [...CARDINAL, ...DIAGONAL];

  it.each([0, 1] as const)(
    "surfaces player %i's two travelers on separate, spaced points",
    (owner) => {
      const g = tunnelGame(owner);
      const [a, b] = travelers(g, owner, 2);
      trenchesAround(g, g.end, owner === 0 ? 1 : 0, ALL);
      rockAround(g, g.start);
      advance(g.s, 400);
      expect(a!.tunnel).toBeUndefined();
      expect(b!.tunnel).toBeUndefined();
      expectSpaced(a!, b!);
    },
  );

  it.each([0, 1] as const)(
    "keeps player %i's traveler off a holding Sentinel beside the nearest free tile",
    (owner) => {
      const g = tunnelGame(owner);
      const [a] = travelers(g, owner, 1);
      trenchesAround(g, g.end, owner === 0 ? 1 : 0, ALL);
      rockAround(g, g.start);
      // Where the fallback would land with nobody around.
      const spot = nearestWalkable(
        g.s,
        tileCenter(g.end.tileX, g.end.tileY),
        a!,
        owner === 1,
      )!;
      const blocker = spawnEntity(g.s, "soldier", owner, {
        x: spot.x + 100,
        y: spot.y,
      });
      blocker.order = { type: "hold-position" };
      advance(g.s, 400);
      expect(a!.tunnel).toBeUndefined();
      expectSpaced(a!, blocker);
    },
  );

  it.each([0, 1] as const)(
    "brings player %i's traveler up on the end's level, not onto a cliff ring",
    (owner) => {
      const g = tunnelGame(owner);
      const [a] = travelers(g, owner, 1);
      // A high-ground ring with no ramp seals the far end; rock seals the near one.
      const { width } = g.s.map;
      for (const [dx, dy] of ALL)
        g.s.map.elevation![(g.end.tileY + dy) * width + g.end.tileX + dx] =
          ELEVATION_HIGH_GROUND;
      rockAround(g, g.start);
      advance(g.s, 400);
      expect(a!.tunnel).toBeUndefined();
      expect(elevationAt(g, a!.x, a!.y)).toBe(
        g.s.map.elevation![g.end.tileY * width + g.end.tileX],
      );
    },
  );

  it.each([0, 1] as const)(
    "spaces player %i's two collapse survivors",
    (owner) => {
      const g = tunnelGame(owner);
      const [a, b] = travelers(g, owner, 2);
      trenchesAround(g, g.start, owner === 0 ? 1 : 0, ALL);
      g.s.entities.find((e) => e.id === g.t.entrances[1])!.health = 0;
      advance(g.s, 3);
      expect(a!.tunnel).toBeUndefined();
      expect(b!.tunnel).toBeUndefined();
      expectSpaced(a!, b!);
    },
  );

  it.each([0, 1] as const)(
    "updates player %i's surfaced survivor in the spatial index on the same tick (#826)",
    (owner) => {
      const g = tunnelGame(owner, true, 10);
      const [a] = travelers(g, owner, 1);
      const enemy: PlayerId = owner === 0 ? 1 : 0;
      g.s.explored[enemy].fill(1);
      trenchesAround(g, g.start, enemy, ALL);
      // Advance deep into the 11-tile tunnel so `a`'s pre-collapse X bucket
      // is well beyond `nearestEnemy`'s padded lookup reach (5185) from
      // `guard`, while `surfaceNear` puts `a` at `(g.start.tileX, g.start.tileY + 2 * dir)`
      // — 3000 units away from `guard`, inside soldier range (3000 + radius).
      advance(g.s, 100);
      expect(a!.tunnel).toBeDefined();
      const dir = owner === 0 ? -1 : 1;
      const guard = spawnEntity(
        g.s,
        "soldier",
        enemy,
        tileCenter(g.start.tileX, g.start.tileY + 5 * dir),
      );
      guard.order = { type: "hold-position" };
      expect(Math.abs(a!.x - guard.x)).toBeGreaterThan(6000);
      g.s.entities.find((e) => e.id === g.t.entrances[1])!.health = 0;
      step(g.s);
      expect(a!.tunnel).toBeUndefined();
      expect(a!.health).toBeLessThan(a!.maxHealth);
    },
  );
});
