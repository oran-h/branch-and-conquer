import { describe, expect, it } from "vitest";
import { DEFINITIONS, tileCenter } from "@bac/content";
import {
  createGame,
  distance,
  hashState,
  move,
  restore,
  serialize,
  spawnEntity,
  submitCommand,
  walkable,
} from "@bac/simulation";
import {
  TILE,
  type Entity,
  type GameState,
  type PlayerId,
  type Point,
  type UnitKind,
} from "@bac/shared";
import { advance } from "./index";

// Regression scenarios for #183: units sent to a spot where other units
// already stand used to keep their order and step back and forth forever.

/** Open ground between the two bases, far from both headquarters. */
const CLICK = tileCenter(16, 8);
/** How close to its own destination a unit in a crowd may settle. */
const CROWD_REACH = 3 * TILE;
/** Representative movement branches: infantry, heavy radius and harvesting. */
const MOBILE_KINDS = ["soldier", "tank", "harvester"] as const;

type Travel = "move" | "attack-move";

/**
 * A match with only the two headquarters, so no starting unit interferes.
 * The scenarios use tiles 4 to 30 on both axes. They are made open, level
 * ground, so the tests pin crowd behavior and not one battlefield's art.
 */
function emptyMatch(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const { map } = state;
  for (let y = 4; y <= 30; y++)
    for (let x = 4; x <= 30; x++) {
      map.terrain[y * map.width + x] = 0;
      if (map.elevation) map.elevation[y * map.width + x] = 0;
    }
  // Idle Artillery reach the enemy headquarters from almost anywhere on the
  // map. Keep it standing so the match cannot end during a scenario.
  for (const hq of state.entities) hq.health = hq.maxHealth = 1_000_000;
  return state;
}

/** Spawn a unit that stands idle (a new Harvester would start harvesting). */
function spawnIdle(
  state: GameState,
  kind: UnitKind,
  owner: PlayerId,
  at: Point,
): Entity {
  const unit = spawnEntity(state, kind, owner, at);
  unit.order = { type: "idle" };
  return unit;
}

/** Spawn units on open tiles two apart, row by row from `firstRow`. */
function spawnRows(
  state: GameState,
  kind: UnitKind,
  count: number,
  firstRow: number,
  owner: PlayerId = 0,
): Entity[] {
  const units: Entity[] = [];
  for (let y = firstRow; units.length < count && y < state.map.height; y += 2)
    for (let x = 6; units.length < count && x <= 26; x += 2)
      if (walkable(state, x, y))
        units.push(spawnEntity(state, kind, owner, tileCenter(x, y)));
  expect(units).toHaveLength(count);
  return units;
}

/** Submit one order and return each unit's own (spread) destination. */
function send(
  state: GameState,
  units: Entity[],
  type: Travel = "move",
  destination: Point = CLICK,
): Map<number, Point> {
  expect(state.outcome).toBe("playing");
  expect(
    submitCommand(state, {
      type,
      playerId: units[0]!.owner,
      tick: state.tick,
      entityIds: units.map((unit) => unit.id),
      destination,
    }).ok,
  ).toBe(true);
  advance(state, 1);
  const destinations = new Map<number, Point>();
  for (const unit of units) {
    expect(unit.order.type).toBe(type);
    if (unit.order.type === type)
      destinations.set(unit.id, unit.order.destination);
  }
  return destinations;
}

/**
 * Wait for arrival within the original finite tick budget. Positive cases
 * still check destination reach and40 more ticks of stable position/facing.
 * This deliberately omits their longer post-arrival idle horizon.
 */
function advanceUntilIdle(
  state: GameState,
  units: Entity[],
  maxTicks: number,
): void {
  for (let ticks = 0; ticks < maxTicks; ticks++) {
    if (units.every((unit) => unit.order.type === "idle")) return;
    advance(state, 1);
  }
  expect(units.every((unit) => unit.order.type === "idle")).toBe(true);
}

/**
 * Every unit has ended its order, stands still without turning, and is
 * within `reach` of its destination.
 */
function expectSettled(
  state: GameState,
  units: Entity[],
  destinations: Map<number, Point>,
  reach = CROWD_REACH,
): void {
  expect(
    units.filter((unit) => unit.order.type !== "idle").map((unit) => unit.id),
  ).toEqual([]);
  const before = units.map((unit) => [unit.x, unit.y, unit.facing]);
  advance(state, 40);
  expect(units.map((unit) => [unit.x, unit.y, unit.facing])).toEqual(before);
  for (const unit of units)
    expect(distance(unit, destinations.get(unit.id)!)).toBeLessThanOrEqual(
      reach,
    );
}

/** A first group settles at the click, then a second group is sent there. */
function secondWave(
  kind: UnitKind,
  size: number,
  type: Travel = "move",
  owner: PlayerId = 0,
): { state: GameState; units: Entity[]; destinations: Map<number, Point> } {
  const state = emptyMatch();
  const first = spawnRows(state, kind, size, 16, owner);
  const second = spawnRows(
    state,
    kind,
    size,
    18 + 2 * Math.ceil(size / 11),
    owner,
  );
  const destinations = send(state, first, type);
  advanceUntilIdle(state, first, 800);
  for (const [id, point] of send(state, second, type))
    destinations.set(id, point);
  return { state, units: [...first, ...second], destinations };
}

describe("destinations crowded by other units (#183)", () => {
  it.each(MOBILE_KINDS)(
    "settles a second group of %s sent where a first group stands",
    (kind) => {
      const { state, units, destinations } = secondWave(kind, 4);
      advanceUntilIdle(state, units, 600);
      expectSettled(state, units, destinations);
    },
  );

  it.each(["soldier", "tank"] as const)(
    "settles a crowd of 10 + 10 %s",
    (kind) => {
      const { state, units, destinations } = secondWave(kind, 10);
      advanceUntilIdle(state, units, 900);
      expectSettled(state, units, destinations);
    },
  );

  // #228: the formation's slots are closer together than two settled units
  // leave room to pass between, so the slots that fill first can wall in a
  // free slot whose unit is still on its way.
  it.each(["soldier", "tank"] as const)(
    "settles one group of 16 %s whose free slots get walled in",
    (kind) => {
      const state = emptyMatch();
      const units = spawnRows(state, kind, 16, 16);
      const destinations = send(state, units);
      advanceUntilIdle(state, units, 1500);
      expectSettled(state, units, destinations);
    },
  );

  it.each([
    ["soldier", 14],
    ["soldier", 16],
    ["tank", 14],
    ["tank", 16],
  ] as const)(
    "settles a crowd of %s, %i + the same again (#228)",
    (kind, size) => {
      const { state, units, destinations } = secondWave(kind, size);
      advanceUntilIdle(state, units, 1500);
      expectSettled(state, units, destinations);
    },
  );

  // #228 overflow: a crowd this large spreads past three tiles, and its outer
  // units are held by units that are as stuck as they are. They settle once
  // stalled, within six tiles.
  it.each(["soldier", "tank"] as const)(
    "settles a crowd of %s, 30 + the same again, spread past three tiles",
    (kind) => {
      const { state, units, destinations } = secondWave(kind, 30);
      advanceUntilIdle(state, units, 3000);
      expectSettled(state, units, destinations, 6 * TILE);
    },
    60_000,
  );

  it("continues identically from a snapshot taken while a walled-in unit re-plans", () => {
    const state = emptyMatch();
    const units = spawnRows(state, "soldier", 16, 16);
    const destinations = send(state, units);
    let ticks = 0;
    while (!units.some((unit) => (unit.crowdStall?.replans ?? 0) > 0)) {
      expect(++ticks).toBeLessThan(1500);
      advance(state, 1);
    }
    const copy = restore(serialize(state));
    advance(state, 1500);
    advance(copy, 1500);
    expect(hashState(copy)).toBe(hashState(state));
    expectSettled(state, units, destinations);
  });

  it("restores a snapshot without crowd stalls and rejects an invalid one", () => {
    const state = emptyMatch();
    const [unit] = spawnRows(state, "soldier", 1, 16);
    const legacy = restore(serialize(state));
    expect(legacy.entities.find((e) => e.id === unit!.id)!.crowdStall).toBe(
      undefined,
    );
    for (const crowdStall of [
      { replans: -1, closest: 0 },
      { replans: 1, closest: 0.5 },
      { replans: "1", closest: 0 },
      null,
    ]) {
      const snapshot = JSON.parse(serialize(state)) as GameState;
      Object.assign(
        snapshot.entities.find((e) => e.id === unit!.id)!,
        {
          crowdStall,
        },
      );
      expect(() => restore(JSON.stringify(snapshot))).toThrow(
        "Unsupported or invalid snapshot",
      );
    }
  });

  it("settles a second group sent with attack-move", () => {
    const { state, units, destinations } = secondWave(
      "soldier",
      4,
      "attack-move",
    );
    advanceUntilIdle(state, units, 600);
    expectSettled(state, units, destinations);
  });

  it.each(["soldier", "tank"] as const)(
    "settles twelve %s sent to one point by separate orders",
    (kind) => {
      const state = emptyMatch();
      const units = spawnRows(state, kind, 12, 16);
      const destinations = new Map<number, Point>();
      for (const unit of units) {
        for (const [id, point] of send(state, [unit]))
          destinations.set(id, point);
        advance(state, 39);
      }
      advanceUntilIdle(state, units, 600);
      expectSettled(state, units, destinations);
    },
  );

  it("stops beside idle enemies at the destination and fires at them", () => {
    const state = emptyMatch();
    const enemies = [
      spawnEntity(state, "soldier", 1, CLICK),
      spawnEntity(state, "soldier", 1, tileCenter(17, 8)),
    ];
    // One tank, ordered onto the enemies' own tile: only it can damage them.
    const tank = spawnEntity(state, "tank", 0, tileCenter(16, 14));
    send(state, [tank]);
    advance(state, 250);
    // A plain move ignores enemies on the way. Once the order ends beside
    // them, the idle tank fires at enemies within weapon range.
    expect(tank.health).toBeGreaterThan(0);
    expect(tank.order.type).toBe("idle");
    expect(
      enemies.some((enemy) => enemy.health < DEFINITIONS.soldier.health),
    ).toBe(true);
  });

  it("still engages idle enemies normally with attack-move", () => {
    const state = emptyMatch();
    const enemies = [
      spawnEntity(state, "soldier", 1, CLICK),
      spawnEntity(state, "soldier", 1, tileCenter(17, 8)),
    ];
    const attackers = spawnRows(state, "soldier", 4, 16);
    send(state, attackers, "attack-move");
    advance(state, 300);
    expect(
      enemies.every((enemy) => enemy.health < DEFINITIONS.soldier.health),
    ).toBe(true);
  });

  it("does not stop early when it passes idle units far from its destination", () => {
    const state = emptyMatch();
    // An idle block four to five tiles wide stands across the route.
    for (const y of [6, 7, 8, 9, 10])
      for (const x of [10, 11])
        if (walkable(state, x, y))
          spawnEntity(state, "soldier", 0, tileCenter(x, y));
    const traveller = spawnEntity(state, "soldier", 0, tileCenter(7, 8));
    const destination = tileCenter(20, 8);
    send(state, [traveller], "move", destination);
    advance(state, 600);
    expect(traveller.order.type).toBe("idle");
    expect(distance(traveller, destination)).toBeLessThan(160);
  });

  it.each([0, 1] as const)(
    "settles a second group the same way for player %i",
    (owner) => {
      const { state, units, destinations } = secondWave(
        "soldier",
        4,
        "move",
        owner,
      );
      expect(units.every((unit) => unit.owner === owner)).toBe(true);
      advanceUntilIdle(state, units, 600);
      expectSettled(state, units, destinations);
    },
  );
});

// The settle rule is only for a move or attack-move order's own destination.
// An escort calls `move` with the Harvester it follows as the destination,
// and that Harvester always stands there.
describe("units following an entity in a crowd (#183)", () => {
  /** A soldier two tiles from `target`, with an idle wall in between. */
  function chaseScene(): { state: GameState; chaser: Entity; target: Entity } {
    const state = emptyMatch();
    const target = spawnIdle(state, "harvester", 0, CLICK);
    for (let x = 12; x <= 20; x++)
      spawnEntity(state, "soldier", 0, tileCenter(x, 9));
    const chaser = spawnEntity(state, "soldier", 0, tileCenter(16, 10));
    return { state, chaser, target };
  }

  it("never treats a blocked escort as arrived beside its Harvester", () => {
    const { state, chaser, target } = chaseScene();
    const results = [];
    for (let tick = 0; tick < 80; tick++)
      results.push(move(state, chaser, target));
    expect(results).not.toContain("arrived");
    // As on main: after 20 blocked ticks it re-plans around the wall.
    expect(chaser.movement!.path.length).toBeGreaterThan(0);
  });

  it("settles the same unit when it is a move order's destination", () => {
    // Control for the test above: the scene does reach the settle rule.
    const { state, chaser, target } = chaseScene();
    const results = [];
    for (let tick = 0; tick < 80; tick++)
      results.push(move(state, chaser, target, { settleInCrowd: true }));
    expect(results).toContain("arrived");
  });
});

// Settling uses the same blocker rule as the step itself: a unit this one may
// pass through (#226: a Harvester passes its own side's Harvesters) never
// counts as standing on the destination or as the idle blocker.
describe("passable units in a crowd (#183, #226)", () => {
  /**
   * A Harvester two tiles from CLICK, one tick before its 20th blocked tick,
   * with `blockers` spawned just past its next step (each overlaps that step
   * but not the Harvester).
   */
  function blockedHarvester(
    state: GameState,
    blockers: (spot: Point) => void,
  ): Entity {
    const mover = spawnIdle(state, "harvester", 0, tileCenter(16, 10));
    expect(move(state, mover, CLICK, { settleInCrowd: true })).toBe("moving");
    const next = mover.movement!.path[0]!;
    const length = distance(mover, next);
    const reach =
      DEFINITIONS.harvester.movement!.speed +
      DEFINITIONS.harvester.radius * 2 -
      1;
    blockers({
      x: Math.round(mover.x + ((next.x - mover.x) / length) * reach),
      y: Math.round(mover.y + ((next.y - mover.y) / length) * reach),
    });
    mover.movement!.blockedTicks = 19;
    return mover;
  }

  it("does not settle because its own Harvester stands on its destination", () => {
    const state = emptyMatch();
    // Passable: a Harvester always passes its own side's Harvesters.
    spawnIdle(state, "harvester", 0, CLICK);
    const mover = blockedHarvester(state, (spot) => {
      // An idle enemy blocks the way (enemy Harvesters never fire).
      spawnIdle(state, "harvester", 1, spot);
    });
    expect(move(state, mover, CLICK, { settleInCrowd: true })).toBe("blocked");
    expect(mover.movement!.path.length).toBeGreaterThan(0);
  });

  it("does not count its own idle Harvester in the way as the idle blocker", () => {
    const state = emptyMatch();
    // An enemy stands on the destination.
    spawnIdle(state, "harvester", 1, CLICK);
    const mover = blockedHarvester(state, (spot) => {
      // A moving enemy blocks but is not idle; the mover's own idle
      // Harvester is idle but passable.
      const moving = spawnEntity(state, "harvester", 1, spot);
      moving.order = { type: "move", destination: tileCenter(16, 4) };
      spawnIdle(state, "harvester", 0, spot);
    });
    expect(move(state, mover, CLICK, { settleInCrowd: true })).toBe("blocked");
    expect(mover.movement!.path.length).toBeGreaterThan(0);
  });

  it("still settles beside a blocking idle enemy when an enemy stands on its destination", () => {
    // Control for the two tests above: with nothing passable, it settles.
    const state = emptyMatch();
    spawnIdle(state, "harvester", 1, CLICK);
    const mover = blockedHarvester(state, (spot) => {
      spawnIdle(state, "harvester", 1, spot);
    });
    expect(move(state, mover, CLICK, { settleInCrowd: true })).toBe("arrived");
  });
});
