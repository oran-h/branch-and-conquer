import { describe, expect, it } from "vitest";
import { DEFINITIONS, tileCenter, validateDefinitions } from "@bac/content";
import {
  ELEVATION_HIGH_GROUND,
  ELEVATION_PLAIN,
  TICKS_PER_SECOND,
  TILE,
  VANTAGE_RANGE_BONUS,
  type Entity,
  type EntityKind,
  type GameState,
  type Point,
} from "@bac/shared";
import {
  createGame,
  distance,
  effectiveAttackDamage,
  effectiveAttackRange,
  FLYER_SPACING,
  hashState,
  hasVantageBonus,
  maxEffectiveRange,
  observe,
  restore,
  serialize,
  shotDamage,
  spawnEntity,
  step,
  submitCommand,
  tileElevation,
} from "@bac/simulation";
import { resolveWrecks } from "../../simulation/src/systems/crashes";
import { exploreAll } from "./explore";

/** Rockets with splash, the crash and its falling wreck (#328). */
const HELI = DEFINITIONS.aircraft;
const SPLASH = HELI.splash!;
const CRASH = HELI.crash!;

function emptyGame(): GameState {
  const s = exploreAll(createGame());
  s.entities = s.entities.filter((e) => e.kind === "headquarters");
  return s;
}

function place(
  s: GameState,
  kind: EntityKind,
  owner: 0 | 1,
  x: number,
  y: number,
): Entity {
  const e = spawnEntity(s, kind, owner, tileCenter(x, y));
  e.order = { type: "idle" };
  return e;
}

const attack = (s: GameState, attacker: Entity, target: Entity) =>
  submitCommand(s, {
    type: "attack",
    playerId: attacker.owner,
    tick: s.tick,
    entityIds: [attacker.id],
    targetId: target.id,
  });

/** Steps until `heli` has fired once, and returns the tick it fired on. */
function untilFirstShot(s: GameState, heli: Entity): number {
  for (let i = 0; i < 400; i++) {
    step(s);
    const shot = s.events.find(
      (e) => e.type === "shot" && e.entityId === heli.id,
    );
    if (shot) return shot.tick;
  }
  throw new Error("the helicopter never fired");
}

describe("rocket splash", () => {
  it("hits the target and its nearest enemy neighbors, for a share of a direct shot", () => {
    const s = emptyGame();
    const target = place(s, "harvester", 1, 20, 12);
    // Four Sentinels next to the target: only the configured number are hit.
    const neighbors = [
      place(s, "soldier", 1, 21, 12),
      place(s, "soldier", 1, 19, 12),
      place(s, "soldier", 1, 20, 13),
      place(s, "soldier", 1, 20, 11),
    ];
    // Out of the splash radius.
    const far = place(s, "soldier", 1, 23, 12);
    const heli = place(s, "aircraft", 0, 16, 12);
    expect(attack(s, heli, target).ok).toBe(true);
    const tick = untilFirstShot(s, heli);
    const direct = shotDamage(s, heli, neighbors[0]!);
    const splash = Math.floor((direct * SPLASH.percent + 50) / 100);
    const hit = neighbors.filter((n) => n.health < n.maxHealth);
    expect(hit).toHaveLength(SPLASH.maxTargets);
    for (const n of hit) expect(n.maxHealth - n.health).toBe(splash);
    expect(far.health).toBe(far.maxHealth);
    expect(target.maxHealth - target.health).toBe(shotDamage(s, heli, target));
    expect(
      s.events.filter((e) => e.type === "splash-hit" && e.tick === tick),
    ).toHaveLength(SPLASH.maxTargets);
  });

  it("never hits the attacker's own units, or a flyer over the target", () => {
    const s = emptyGame();
    const target = place(s, "harvester", 1, 20, 12);
    const friend = place(s, "soldier", 0, 21, 12);
    // An Anti-Tank Drone: a flyer that cannot shoot the helicopter, so the
    // helicopter keeps firing rockets at the target (an enemy helicopter
    // would draw its fire instead, see "an enemy helicopter comes first").
    const enemyFlyer = place(s, "anti-tank-drone", 1, 20, 13);
    const heli = place(s, "aircraft", 0, 16, 12);
    expect(attack(s, heli, target).ok).toBe(true);
    untilFirstShot(s, heli);
    expect(friend.health).toBe(friend.maxHealth);
    expect(enemyFlyer.health).toBe(enemyFlyer.maxHealth);
  });

  it("leaves weapons without a splash rule hitting only their target", () => {
    const s = emptyGame();
    const target = place(s, "harvester", 1, 20, 12);
    const neighbor = place(s, "soldier", 1, 21, 12);
    const tank = place(s, "tank", 0, 17, 12);
    expect(attack(s, tank, target).ok).toBe(true);
    for (let i = 0; i < 100; i++) step(s);
    expect(target.health).toBeLessThan(target.maxHealth);
    // The Sentinel fires back at the Tank, but nothing splashes onto it.
    expect(s.events.some((e) => e.type === "splash-hit")).toBe(false);
    expect(neighbor.health).toBe(neighbor.maxHealth);
  });
});

/** A helicopter over (20, 12), shot down on the next tick. */
function shotDown() {
  const s = emptyGame();
  const heli = place(s, "aircraft", 0, 20, 12);
  const under = place(s, "harvester", 0, 20, 12);
  const enemy = place(s, "tank", 1, 21, 12);
  const outside = place(s, "soldier", 1, 23, 12);
  const flyer = place(s, "anti-tank-drone", 1, 20, 13);
  // Keep the Tank from shooting and the helicopter from being shot, so only
  // the wreck deals damage.
  enemy.nextAttack = outside.nextAttack = Number.MAX_SAFE_INTEGER;
  heli.nextAttack = Number.MAX_SAFE_INTEGER;
  heli.health = 0;
  step(s);
  return { s, heli, under, enemy, outside, flyer };
}

describe("crash and falling wreck", () => {
  it("leaves a wreck that lands a fixed time after the helicopter is destroyed", () => {
    const { s, heli } = shotDown();
    expect(s.entities.some((e) => e.id === heli.id)).toBe(false);
    expect(s.wrecks).toHaveLength(1);
    const wreck = s.wrecks[0]!;
    expect(wreck.owner).toBe(0);
    expect(wreck.landTick - wreck.startTick).toBe(CRASH.ticks);
    expect(CRASH.ticks).toBeLessThanOrEqual(2 * TICKS_PER_SECOND);
  });

  it("damages every ground entity of either side under it when it lands, and nothing else", () => {
    const { s, under, enemy, outside, flyer } = shotDown();
    const landTick = s.wrecks[0]!.landTick;
    while (s.tick < landTick) {
      step(s);
      // Nothing is damaged while it falls.
      expect(under.health).toBe(under.maxHealth);
    }
    step(s);
    expect(s.wrecks).toHaveLength(0);
    // Flat damage, friend or foe.
    expect(under.maxHealth - under.health).toBe(CRASH.damage);
    expect(enemy.maxHealth - enemy.health).toBe(CRASH.damage);
    expect(outside.health).toBe(outside.maxHealth);
    expect(flyer.health).toBe(flyer.maxHealth);
    expect(s.events.filter((e) => e.type === "wreck-impact")).toHaveLength(1);
  });

  it("does not hurt an underground traveller beneath it, as for the Base Blast", () => {
    const { s } = shotDown();
    const surface = place(s, "soldier", 0, 20, 12);
    const underground = place(s, "soldier", 0, 20, 12);
    // Tunnel transit is maintained elsewhere; here only the wreck's rule runs.
    underground.tunnel = { id: 1, entry: 0, progress: 0 };
    const landTick = s.wrecks[0]!.landTick;
    s.tick = landTick;
    resolveWrecks(s);
    expect(surface.maxHealth - surface.health).toBe(CRASH.damage);
    expect(underground.health).toBe(underground.maxHealth);
  });

  it("removes what the wreck destroys on the tick it lands", () => {
    const { s, enemy } = shotDown();
    enemy.health = 1;
    const landTick = s.wrecks[0]!.landTick;
    while (s.tick <= landTick) step(s);
    expect(s.entities.some((e) => e.id === enemy.id)).toBe(false);
  });

  it("keeps the wreck's radius within a tile and a half of where it fell", () => {
    expect(CRASH.tileRadius * TILE).toBeLessThanOrEqual(1.5 * TILE);
  });

  it("continues identically from a snapshot taken while the wreck falls", () => {
    const { s } = shotDown();
    for (let i = 0; i < CRASH.ticks / 2; i++) step(s);
    expect(s.wrecks).toHaveLength(1);
    const copy = restore(serialize(s));
    for (let i = 0; i < CRASH.ticks; i++) {
      step(s);
      step(copy);
    }
    expect(hashState(copy)).toBe(hashState(s));
  });

  it("restores an older snapshot without a wreck list", () => {
    const s = createGame();
    const old = JSON.parse(serialize(s)) as Record<string, unknown>;
    delete old.wrecks;
    expect(restore(JSON.stringify(old)).wrecks).toEqual([]);
  });

  it("lands each wreck once: it is keyed by the destroyed unit's id", () => {
    const { s, heli } = shotDown();
    expect(s.wrecks[0]!.id).toBe(heli.id);
  });

  describe("restoring a snapshot with a falling wreck", () => {
    /** A snapshot taken mid-fall, with its wreck list replaced. */
    const withWrecks = (
      change: (wrecks: unknown[], state: GameState) => void,
    ) => {
      const { s } = shotDown();
      for (let i = 0; i < CRASH.ticks / 2; i++) step(s);
      const raw = JSON.parse(serialize(s)) as GameState & { wrecks: unknown[] };
      change(raw.wrecks, raw);
      return JSON.stringify(raw);
    };
    const wreck = (wrecks: unknown[]) => wrecks[0] as Record<string, unknown>;

    it("accepts the wreck this simulation made", () => {
      expect(restore(withWrecks(() => {})).wrecks).toHaveLength(1);
    });

    it("rejects a fall that starts before the match began", () => {
      // The genuine wreck starts at tick 0, lands at 30 and is saved at 16:
      // moving both ends back by one keeps the fall's length, keeps it started
      // before the snapshot and still falling, so only the start bound rejects it.
      const genuine = wreck(JSON.parse(withWrecks(() => {})).wrecks);
      expect([genuine.startTick, genuine.landTick]).toEqual([0, CRASH.ticks]);
      expect(() =>
        restore(
          withWrecks((w) => {
            wreck(w).startTick = -1;
            wreck(w).landTick = CRASH.ticks - 1;
          }),
        ),
      ).toThrow("Invalid falling wrecks");
    });

    it("rejects a missing or malformed entry instead of failing on a later tick", () => {
      for (const bad of [null, 7, "wreck", []])
        expect(
          () => restore(withWrecks((w) => w.splice(0, 1, bad))),
          String(bad),
        ).toThrow("Invalid falling wrecks");
    });

    it("rejects a duplicated wreck, which would deal its landing damage twice", () => {
      expect(() => restore(withWrecks((w) => w.push({ ...wreck(w) })))).toThrow(
        "Invalid falling wrecks",
      );
    });

    it("rejects a wreck that could not have been made or has already landed", () => {
      const cases: [
        string,
        (w: Record<string, unknown>, s: GameState) => void,
      ][] = [
        ["a kind without a crash rule", (w) => (w.kind = "tank")],
        ["an unknown kind", (w) => (w.kind = "spaceship")],
        ["a living entity's id", (w, s) => (w.id = s.entities[0]!.id)],
        ["an id not yet assigned", (w, s) => (w.id = s.nextId)],
        ["an owner that is not a player", (w) => (w.owner = 2)],
        ["a position off the battlefield", (w) => (w.x = -1)],
        ["a fractional position", (w) => (w.y = 100.5)],
        [
          "a fall of the wrong length",
          (w) => (w.landTick = Number(w.landTick) + 1),
        ],
        [
          "a fall that has already landed",
          (w, s) => {
            w.landTick = s.tick - 1;
            w.startTick = s.tick - 1 - CRASH.ticks;
          },
        ],
        [
          "a fall that starts in the future",
          (w, s) => {
            w.startTick = s.tick;
            w.landTick = s.tick + CRASH.ticks;
          },
        ],
        ["a facing that is not a number", (w) => (w.facing = null)],
      ];
      for (const [name, change] of cases)
        expect(
          () => restore(withWrecks((w, s) => change(wreck(w), s))),
          name,
        ).toThrow("Invalid falling wrecks");
    });
  });

  it("hides an enemy wreck that falls on ground the player has not explored", () => {
    const { s } = shotDown();
    expect(observe(s, 1).wrecks).toHaveLength(1);
    s.explored[1] = s.explored[1].map(() => 0);
    expect(observe(s, 1).wrecks).toHaveLength(0);
    expect(observe(s, 0).wrecks).toHaveLength(1);
  });
});

/**
 * The balance trial requested on #167, for the numbers chosen on #328: one
 * helicopter ordered to attack a Harvester, against each defense standing next
 * to it. The helicopter's range is just short of a Tank's.
 */
function raid(defenders: [EntityKind, number, number][]) {
  const s = emptyGame();
  const harvester = place(s, "harvester", 1, 24, 24);
  defenders.forEach(([kind, x, y]) => place(s, kind, 1, x, y));
  const heli = place(s, "aircraft", 0, 16, 24);
  expect(attack(s, heli, harvester).ok).toBe(true);
  for (let i = 0; i < 60 * TICKS_PER_SECOND; i++) step(s);
  return {
    harvesterAlive: s.entities.some((e) => e.id === harvester.id),
    heliAlive: s.entities.some((e) => e.id === heli.id),
  };
}

describe("balance trial: a lone raid on a Harvester", () => {
  it("kills an unprotected Harvester and survives", () => {
    expect(raid([])).toEqual({ harvesterAlive: false, heliAlive: true });
  });

  it("is not stopped by Sentinels, which cannot shoot it", () => {
    expect(
      raid([
        ["soldier", 23, 23],
        ["soldier", 25, 23],
        ["soldier", 23, 25],
        ["soldier", 25, 25],
      ]),
    ).toEqual({ harvesterAlive: false, heliAlive: true });
  });

  it("is shot down by one Turret or one Tank, after it kills the Harvester", () => {
    for (const defender of [
      ["turret", 24, 26],
      ["tank", 24, 23],
    ] as [EntityKind, number, number][])
      expect(raid([defender]), defender[0]).toEqual({
        harvesterAlive: false,
        heliAlive: false,
      });
  });

  it("is shot down by two Tanks before it kills the Harvester", () => {
    expect(
      raid([
        ["tank", 24, 23],
        ["tank", 24, 25],
      ]),
    ).toEqual({ harvesterAlive: true, heliAlive: false });
  });
});

describe("content validation of the splash and crash rules", () => {
  const withHeli = (changes: Record<string, unknown>) => ({
    ...DEFINITIONS,
    aircraft: { ...HELI, ...changes },
  });

  it("accepts the released definitions", () => {
    expect(() => validateDefinitions(DEFINITIONS)).not.toThrow();
  });

  it("rejects a splash or crash rule that is not made of positive integers", () => {
    for (const splash of [
      { ...SPLASH, percent: 0 },
      { ...SPLASH, percent: 101 },
      { ...SPLASH, tileRadius: -1 },
      { ...SPLASH, maxTargets: 1.5 },
    ])
      expect(() => validateDefinitions(withHeli({ splash }))).toThrow(
        "Invalid aircraft.splash",
      );
    for (const crash of [
      { ...CRASH, ticks: 0 },
      { ...CRASH, damage: -60 },
      { ...CRASH, tileRadius: Number.NaN },
    ])
      expect(() => validateDefinitions(withHeli({ crash }))).toThrow(
        "Invalid aircraft.crash",
      );
  });

  it("rejects a splash on an unarmed piece and a crash on a building", () => {
    expect(() =>
      validateDefinitions({
        ...DEFINITIONS,
        harvester: { ...DEFINITIONS.harvester, splash: SPLASH },
      }),
    ).toThrow("Invalid harvester.splash");
    expect(() =>
      validateDefinitions({
        ...DEFINITIONS,
        turret: { ...DEFINITIONS.turret, crash: CRASH },
      }),
    ).toThrow("Invalid turret.crash");
  });
});

describe("air-to-air: the chin gun (#328 phase 2)", () => {
  it("deals a reduced share of the damage to a flyer, and full rockets to the ground", () => {
    const s = emptyGame();
    const heli = place(s, "aircraft", 0, 10, 10);
    const enemy = place(s, "aircraft", 1, 12, 10);
    const tank = place(s, "tank", 1, 12, 12);
    const air = Math.floor((HELI.damage * HELI.airDamagePercent! + 50) / 100);
    expect(shotDamage(s, heli, enemy)).toBe(air);
    expect(shotDamage(s, heli, enemy)).toBeLessThan(shotDamage(s, heli, tank));
  });

  it("does not splash when it shoots a flyer", () => {
    const s = emptyGame();
    const enemy = place(s, "aircraft", 1, 20, 12);
    enemy.maxHealth = enemy.health = 100000;
    enemy.nextAttack = Number.MAX_SAFE_INTEGER;
    const wingman = place(s, "aircraft", 1, 21, 12);
    wingman.nextAttack = Number.MAX_SAFE_INTEGER;
    const below = place(s, "soldier", 1, 20, 13);
    below.nextAttack = Number.MAX_SAFE_INTEGER;
    const heli = place(s, "aircraft", 0, 16, 12);
    expect(attack(s, heli, enemy).ok).toBe(true);
    untilFirstShot(s, heli);
    expect(enemy.health).toBeLessThan(enemy.maxHealth);
    expect(wingman.health).toBe(wingman.maxHealth);
    expect(below.health).toBe(below.maxHealth);
    expect(s.events.some((e) => e.type === "splash-hit")).toBe(false);
  });

  it("lets two helicopters fight until one is shot down", () => {
    const s = emptyGame();
    const a = place(s, "aircraft", 0, 12, 12);
    const b = place(s, "aircraft", 1, 15, 12);
    for (let i = 0; i < 60 * TICKS_PER_SECOND; i++) step(s);
    const alive = [a, b].filter((h) => s.entities.includes(h));
    expect(alive.length).toBeLessThan(2);
  });

  it("rejects an anti-air share that is not a percentage or has no air target", () => {
    const heli = (changes: Record<string, unknown>) => ({
      ...DEFINITIONS,
      aircraft: { ...HELI, ...changes },
    });
    for (const airDamagePercent of [0, 101, 2.5])
      expect(() => validateDefinitions(heli({ airDamagePercent }))).toThrow(
        "Invalid aircraft.airDamagePercent",
      );
    expect(() => validateDefinitions(heli({ targets: ["ground"] }))).toThrow(
      "Invalid aircraft.airDamagePercent",
    );
    expect(() =>
      validateDefinitions(
        heli({ targets: ["ground"], airDamagePercent: undefined }),
      ),
    ).toThrow("Invalid aircraft.prioritizesAirThreats");
  });
});

describe("an enemy helicopter comes first (#328 phase 2)", () => {
  /** A blue helicopter on a raid and a red one that arrives within its sight. */
  function duel() {
    const s = emptyGame();
    const harvester = place(s, "harvester", 1, 30, 12);
    harvester.maxHealth = harvester.health = 100000;
    const heli = place(s, "aircraft", 0, 16, 12);
    expect(attack(s, heli, harvester).ok).toBe(true);
    const enemy = place(s, "aircraft", 1, 16, 16);
    enemy.nextAttack = Number.MAX_SAFE_INTEGER;
    return { s, harvester, heli, enemy };
  }

  it("breaks off a raid to fight it, keeping its order", () => {
    const { s, harvester, heli, enemy } = duel();
    for (let i = 0; i < 40; i++) step(s);
    expect(enemy.health).toBeLessThan(enemy.maxHealth);
    expect(harvester.health).toBe(harvester.maxHealth);
    expect(heli.order).toEqual({ type: "attack", targetId: harvester.id });
  });

  it("goes back to the raid once the enemy helicopter is gone", () => {
    const { s, harvester, enemy } = duel();
    for (let i = 0; i < 10; i++) step(s);
    enemy.health = 0;
    for (let i = 0; i < 300; i++) step(s);
    expect(harvester.health).toBeLessThan(harvester.maxHealth);
  });

  it("does not interrupt a plain move", () => {
    const { s, heli, enemy } = duel();
    submitCommand(s, {
      type: "move",
      playerId: 0,
      tick: s.tick,
      entityIds: [heli.id],
      // Far enough that it is still flying after 40 ticks: once it arrives
      // it is idle again and fights.
      destination: tileCenter(2, 12),
    });
    for (let i = 0; i < 40; i++) step(s);
    expect(heli.order.type).toBe("move");
    expect(enemy.health).toBe(enemy.maxHealth);
  });

  it("ignores an enemy helicopter beyond its sight, and a Drone that cannot hit it", () => {
    const s = emptyGame();
    const harvester = place(s, "harvester", 1, 20, 12);
    harvester.maxHealth = harvester.health = 100000;
    const heli = place(s, "aircraft", 0, 16, 12);
    expect(attack(s, heli, harvester).ok).toBe(true);
    const far = place(s, "aircraft", 1, 16, 12 + 1 + HELI.vision / TILE + 4);
    far.nextAttack = Number.MAX_SAFE_INTEGER;
    const drone = place(s, "anti-tank-drone", 1, 16, 14);
    for (let i = 0; i < 40; i++) step(s);
    expect(harvester.health).toBeLessThan(harvester.maxHealth);
    expect(far.health).toBe(far.maxHealth);
    expect(drone.health).toBe(drone.maxHealth);
  });
});

describe("helicopters keep their distance", () => {
  const gaps = (s: GameState) => {
    const helis = s.entities.filter((e) => e.kind === "aircraft");
    return helis.flatMap((a, i) =>
      helis.slice(i + 1).map((b) => distance(a, b)),
    );
  };

  it("drift apart from the same point and stay apart", () => {
    const s = emptyGame();
    for (let i = 0; i < 3; i++) place(s, "aircraft", 0, 20, 20);
    for (let i = 0; i < 80; i++) step(s);
    for (const gap of gaps(s))
      expect(gap).toBeGreaterThanOrEqual(FLYER_SPACING - 2);
    for (let i = 0; i < 40; i++) step(s);
    for (const gap of gaps(s))
      expect(gap).toBeGreaterThanOrEqual(FLYER_SPACING - 2);
  });

  it("move apart only a little each tick", () => {
    const s = emptyGame();
    const a = place(s, "aircraft", 0, 20, 20);
    place(s, "aircraft", 0, 20, 20);
    step(s);
    expect(distance(a, tileCenter(20, 20))).toBeLessThanOrEqual(41);
  });

  for (const count of [2, 3])
    it(`lets ${count} helicopters all fire on one target while keeping apart`, () => {
      const s = emptyGame();
      const target = place(s, "harvester", 1, 24, 20);
      target.maxHealth = target.health = 100000;
      const helis = Array.from({ length: count }, () =>
        place(s, "aircraft", 0, 18, 20),
      );
      for (const h of helis) expect(attack(s, h, target).ok).toBe(true);
      for (let i = 0; i < 200; i++) step(s);
      for (const gap of gaps(s))
        expect(gap).toBeGreaterThanOrEqual(FLYER_SPACING - 2);
      const shooters = new Set<number>();
      for (let i = 0; i < 100; i++) {
        step(s);
        for (const e of s.events)
          if (e.type === "shot" && e.tick === s.tick - 1)
            shooters.add(e.entityId);
      }
      expect([...shooters].sort()).toEqual(helis.map((h) => h.id).sort());
    });

  it("does not push ground units, or a Drone, out of the way", () => {
    const s = emptyGame();
    const heli = place(s, "aircraft", 0, 20, 20);
    heli.nextAttack = Number.MAX_SAFE_INTEGER;
    const tank = place(s, "tank", 0, 20, 20);
    const drone = place(s, "anti-tank-drone", 0, 20, 21);
    const before = [tank, drone].map((e) => ({ x: e.x, y: e.y }));
    for (let i = 0; i < 20; i++) step(s);
    expect([tank, drone].map((e) => ({ x: e.x, y: e.y }))).toEqual(before);
    expect(distance(heli, tileCenter(20, 20))).toBe(0);
  });

  it("continues identically from a snapshot taken while they part", () => {
    const s = emptyGame();
    for (let i = 0; i < 3; i++) place(s, "aircraft", 0, 20, 20);
    for (let i = 0; i < 10; i++) step(s);
    const copy = restore(serialize(s));
    for (let i = 0; i < 60; i++) {
      step(s);
      step(copy);
    }
    expect(hashState(copy)).toBe(hashState(s));
  });

  /** Places a helicopter at each of `starts` and gives them one order. */
  const flyTogether = (
    s: GameState,
    starts: Point[],
    type: "move" | "attack-move",
    destination: Point,
  ) => {
    const helis = starts.map((p) => {
      const h = place(s, "aircraft", 0, 0, 0);
      h.x = p.x;
      h.y = p.y;
      return h;
    });
    submitCommand(s, {
      type,
      playerId: 0,
      tick: s.tick,
      entityIds: helis.map((h) => h.id),
      destination,
    });
    return helis;
  };
  const where = (helis: Entity[]) => helis.map((h) => `${h.x},${h.y}`).join();

  for (const count of [2, 3])
    it(`lets ${count} helicopters sent to one point finish the order and stop`, () => {
      const s = emptyGame();
      const from = tileCenter(10, 10);
      const to = tileCenter(30, 25);
      const starts = Array.from({ length: count }, (_, i) =>
        tileCenter(10 + i, 10),
      );
      const helis = flyTogether(s, starts, "move", to);
      // The flight itself plus 20 ticks: the slots are FLYER_SPACING apart,
      // so separation only has to undo the start's 1000 gap (5 × 80 a tick).
      // Without the bound an order that never completes would loop forever.
      const limit = Math.ceil(distance(from, to) / HELI.speed) + 20;
      step(s); // Commands apply on the next tick.
      expect(helis.every((h) => h.order.type === "move")).toBe(true);
      let ticks = 1;
      while (helis.some((h) => h.order.type !== "idle")) {
        expect(++ticks).toBeLessThanOrEqual(limit);
        step(s);
      }
      for (let i = 0; i < 20; i++) step(s);
      const settled = where(helis);
      for (let i = 0; i < 100; i++) step(s);
      expect(where(helis)).toBe(settled);
      expect(helis.every((h) => h.order.type === "idle")).toBe(true);
      for (const gap of gaps(s))
        expect(gap).toBeGreaterThanOrEqual(FLYER_SPACING - 2);
      for (const h of helis)
        expect(distance(h, to)).toBeLessThan(2 * FLYER_SPACING);
    });

  it("keeps helicopters pressed into a map corner inside the map, and apart", () => {
    const s = emptyGame();
    const maxX = s.map.width * TILE - 1;
    const maxY = s.map.height * TILE - 1;
    // Formation slots past the edge are clamped onto it, so all three aim
    // at nearly one point in the corner.
    const corner = { x: maxX, y: maxY };
    const starts = [0, 1, 2].map((i) =>
      tileCenter(s.map.width - 6 + i, s.map.height - 6),
    );
    const helis = flyTogether(s, starts, "move", corner);
    for (let i = 0; i < 300; i++) {
      step(s);
      for (const h of helis) {
        expect(h.x).toBeGreaterThanOrEqual(0);
        expect(h.x).toBeLessThanOrEqual(maxX);
        expect(h.y).toBeGreaterThanOrEqual(0);
        expect(h.y).toBeLessThanOrEqual(maxY);
        expect(Number.isInteger(h.x) && Number.isInteger(h.y)).toBe(true);
      }
    }
    for (const gap of gaps(s))
      expect(gap).toBeGreaterThanOrEqual(FLYER_SPACING - 2);
  });

  it("gives the same result whatever order the entities are stored in", () => {
    const s = emptyGame();
    for (const [x, y] of [
      [20, 20],
      [20, 20],
      [21, 20],
      [20, 21],
      [21, 21],
    ])
      place(s, "aircraft", 0, x!, y!);
    const shuffled = restore(serialize(s));
    // A fixed permutation: reversed, then rotated, so no flyer keeps its index.
    shuffled.entities.reverse();
    shuffled.entities.push(...shuffled.entities.splice(0, 2));
    expect(shuffled.entities.map((e) => e.id)).not.toEqual(
      s.entities.map((e) => e.id),
    );
    for (let i = 0; i < 60; i++) {
      step(s);
      step(shuffled);
    }
    shuffled.entities.sort((a, b) => a.id - b.id);
    s.entities.sort((a, b) => a.id - b.id);
    expect(gaps(s).every((gap) => gap >= FLYER_SPACING - 2)).toBe(true);
    expect(hashState(shuffled)).toBe(hashState(s));
  });

  it("does not shove a formation that is moving together", () => {
    const s = emptyGame();
    // Three helicopters already in the slots a three-unit order gives them
    // (a 2 × 2 grid, FLYER_SPACING apart), flying right across the map.
    const center = tileCenter(10, 20);
    const starts = [
      [-0.5, -0.5],
      [0.5, -0.5],
      [-0.5, 0.5],
    ].map(([dx, dy]) => ({
      x: center.x + dx! * FLYER_SPACING,
      y: center.y + dy! * FLYER_SPACING,
    }));
    const helis = flyTogether(s, starts, "attack-move", tileCenter(50, 20));
    const rows = helis.map((h) => h.y);
    let drift = 0;
    for (let i = 0; i < 300; i++) {
      step(s);
      helis.forEach(
        (h, k) => (drift = Math.max(drift, Math.abs(h.y - rows[k]!))),
      );
    }
    expect(helis.every((h) => h.order.type === "idle")).toBe(true);
    // Each flies a straight horizontal line: only rounding moves it up or down.
    expect(drift).toBeLessThanOrEqual(2);
  });

  it("does not push ships: only combat flyers keep this distance", () => {
    const s = emptyGame();
    const heli = place(s, "aircraft", 0, 20, 20);
    heli.nextAttack = Number.MAX_SAFE_INTEGER;
    const ship = place(s, "gunboat", 0, 20, 20);
    ship.nextAttack = Number.MAX_SAFE_INTEGER;
    const before = { x: ship.x, y: ship.y };
    for (let i = 0; i < 20; i++) step(s);
    expect({ x: ship.x, y: ship.y }).toEqual(before);
    expect(distance(heli, ship)).toBe(0);
  });
});

describe("flyers are above the hills (#225 terrain, #328)", () => {
  // Tile (21, 21) is high ground and (21, 24) plain on the default map; the
  // tactical-topography tests rely on the same tiles.
  const hill = tileCenter(21, 21);
  const plain = tileCenter(21, 24);

  it("gives a helicopter over high ground no range or damage bonus", () => {
    const s = createGame();
    expect(tileElevation(s, 21, 21)).toBe(ELEVATION_HIGH_GROUND);
    expect(tileElevation(s, 21, 24)).toBe(ELEVATION_PLAIN);
    const heli = { ...hill, owner: 0 as const, kind: "aircraft" as const };
    const target = { ...plain, owner: 1 as const, kind: "tank" as const };
    expect(effectiveAttackRange(s, heli, target, HELI.range)).toBe(HELI.range);
    expect(effectiveAttackDamage(s, heli, target, HELI.damage)).toBe(
      HELI.damage,
    );
    expect(maxEffectiveRange(s, heli, HELI.range)).toBe(HELI.range);
    // The same position without a kind still counts as ground (#225).
    expect(
      effectiveAttackRange(s, { ...hill, owner: 0 }, target, HELI.range),
    ).toBeGreaterThan(HELI.range);
  });

  it("makes a shot at a helicopter neither downhill nor uphill", () => {
    const s = createGame();
    const tank = DEFINITIONS.tank;
    const heliOverHill = {
      ...hill,
      owner: 1 as const,
      kind: "aircraft" as const,
    };
    const heliOverPlain = {
      ...plain,
      owner: 1 as const,
      kind: "aircraft" as const,
    };
    const tankOnHill = { ...hill, owner: 0 as const, kind: "tank" as const };
    const tankOnPlain = { ...plain, owner: 0 as const, kind: "tank" as const };
    expect(effectiveAttackRange(s, tankOnHill, heliOverPlain, tank.range)).toBe(
      tank.range,
    );
    expect(effectiveAttackRange(s, tankOnPlain, heliOverHill, tank.range)).toBe(
      tank.range,
    );
    expect(
      effectiveAttackDamage(s, tankOnPlain, heliOverHill, tank.damage),
    ).toBe(tank.damage);
  });

  it("keeps a ground unit's own vantage bonus, but gives a flyer none", () => {
    const s = createGame();
    const vantage = s.map.vantagePoints!.find((vp) => vp.id === 3)!;
    const soldier = spawnEntity(s, "soldier", 0, vantage);
    const heli = spawnEntity(s, "aircraft", 0, vantage);
    expect(hasVantageBonus(s, soldier)).toBe(true);
    expect(hasVantageBonus(s, heli)).toBe(false);
    const enemyHeli = {
      ...vantage,
      x: vantage.x + 3000,
      owner: 1 as const,
      kind: "aircraft" as const,
    };
    const range = DEFINITIONS.soldier.range;
    expect(effectiveAttackRange(s, soldier, enemyHeli, range)).toBe(
      range + VANTAGE_RANGE_BONUS,
    );
  });

  it("hits for the plain rocket damage from over a hill in a real fight", () => {
    const s = emptyGame();
    const heli = spawnEntity(s, "aircraft", 0, hill);
    heli.order = { type: "idle" };
    const target = spawnEntity(s, "tank", 1, plain);
    target.order = { type: "idle" };
    target.nextAttack = Number.MAX_SAFE_INTEGER;
    const expected = shotDamage(s, heli, target);
    const before = target.health;
    untilFirstShot(s, heli);
    expect(before - target.health).toBe(expected);
  });
});
