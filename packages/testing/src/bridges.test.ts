import { describe, expect, it } from "vitest";
import { saveGame, loadSavedGame } from "../../../apps/web/src/saved-game";
import { Replayer } from "../../../apps/web/src/replay/replayer";
import type {
  RecordedCommand,
  ReplayRecord,
} from "../../../apps/web/src/replay/record";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  AIRSTRIKE_DAMAGE,
  BRIDGE_HEALTH,
  CLEAR_TICKS,
  DEFINITIONS,
  domainOf,
  SUPPLY_DROP,
  SUPPLY_SITES,
  raining,
  tileCenter,
  verdantSupplyRegion,
} from "@bac/content";
import {
  TILE,
  type Entity,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import {
  bridgeAt,
  canDemolish,
  createGame,
  hashState,
  headquarters,
  inSmoke,
  navigable,
  restore,
  serialize,
  siegeStatus,
  spawnEntity,
  step,
  submitCommand,
  supplyDropSite,
  walkable,
} from "@bac/simulation";
import {
  damageBridge,
  inBridgeRange,
} from "../../simulation/src/systems/bridges";
import { exploreAll } from "./explore";

/** Terrain codes (content/src/maps/terrain.ts). */
const WATER = 2,
  BRIDGE = 3;

/** Verdant Divide with only the headquarters left and every tile explored. */
function river(seed = 1): GameState {
  const state = createGame(seed);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  // Neutral strongpoints are left out as well: one stands on the east end
  // of the north bridge, on the tiles these scenarios walk to.
  state.garrisons = [];
  return exploreAll(state);
}

/** The north flank bridge of Verdant Divide: tiles x26-27, y7-8. */
const north = (state: GameState) => bridgeAt(state, 26, 7)!;

const tileIndex = (state: GameState, point: Point) =>
  Math.floor(point.y / TILE) * state.map.width + Math.floor(point.x / TILE);

function attackBridge(
  state: GameState,
  units: readonly Entity[],
  bridgeId: number,
  playerId: PlayerId = 0,
) {
  return submitCommand(state, {
    type: "attack-bridge",
    playerId,
    tick: state.tick,
    entityIds: units.map((u) => u.id),
    bridgeId,
  });
}

function stepUntil(state: GameState, done: () => boolean, limit: number) {
  for (let t = 0; t < limit && !done(); t++) step(state);
  expect(done(), `reached within ${limit} ticks`).toBe(true);
}

describe("bridge spans (#594)", () => {
  it("groups each 4-connected run of bridge tiles into one numbered span", () => {
    const state = createGame(1);
    const { width } = state.map;
    const neighbours = (t: number) => [t - 1, t + 1, t - width, t + width];
    expect(state.bridges.map((s) => s.id)).toEqual(
      state.bridges.map((_, i) => i + 1),
    );
    // Every bridge tile is in exactly one span.
    const all = state.bridges.flatMap((s) => s.tiles);
    expect(new Set(all).size).toBe(all.length);
    expect(all.sort((a, b) => a - b)).toEqual(
      state.map.terrain.flatMap((t, i) => (t === BRIDGE ? [i] : [])),
    );
    for (const span of state.bridges) {
      // Connected: a flood fill from its first tile reaches all of it...
      const reached = new Set([span.tiles[0]!]);
      for (const t of reached)
        for (const n of neighbours(t))
          if (span.tiles.includes(n)) reached.add(n);
      expect(reached.size).toBe(span.tiles.length);
      // ...and maximal: no other span touches it side to side.
      for (const other of state.bridges)
        if (other !== span)
          expect(
            span.tiles.some((t) =>
              neighbours(t).some((n) => other.tiles.includes(n)),
            ),
          ).toBe(false);
    }
    expect(north(state).tiles).toEqual(
      [
        [26, 7],
        [27, 7],
        [26, 8],
        [27, 8],
      ].map(([x, y]) => y! * state.map.width + x!),
    );
    // A generated map finds its own bridges; a map without any has none.
    expect(createGame(2, "random").bridges).toHaveLength(3);
    expect(createGame(1, "copper-spring").bridges).toEqual([]);
  });
});

describe("attack-bridge orders (#594)", () => {
  it("accepts armed ground-attack units and refuses everything else with a reason", () => {
    const state = river();
    const id = north(state).id;
    const tank = spawnEntity(state, "tank", 0, tileCenter(22, 7));
    const rpg = spawnEntity(state, "rpg-soldier", 0, tileCenter(22, 9));
    const enemy = spawnEntity(state, "tank", 1, tileCenter(31, 7));
    const harvester = spawnEntity(state, "harvester", 0, tileCenter(21, 7));
    const flak = spawnEntity(state, "flak-truck", 0, tileCenter(21, 9));
    const drone = spawnEntity(state, "anti-tank-drone", 0, tileCenter(20, 9));

    expect(attackBridge(state, [tank, rpg], id)).toEqual({ ok: true });
    expect(attackBridge(state, [enemy], id).ok).toBe(false);
    for (const unarmed of [harvester, flak, drone])
      expect(attackBridge(state, [tank, unarmed], id)).toEqual({
        ok: false,
        reason: "Selected units cannot attack a bridge.",
      });
    for (const bad of [0, 99, "1"])
      expect(attackBridge(state, [tank], bad as number).ok).toBe(false);
    expect(
      submitCommand(state, {
        type: "attack-bridge",
        playerId: 0,
        tick: state.tick,
        entityIds: [tank.id],
        bridgeId: id,
        targetId: enemy.id,
      }).ok,
    ).toBe(false);
    step(state);
    expect(tank.order).toEqual({ type: "attack-bridge", bridgeId: id });
    expect(rpg.order).toEqual({ type: "attack-bridge", bridgeId: id });
  });

  it("refuses a UAV: its own flight rules never carry out a bridge order", () => {
    const state = river();
    const id = north(state).id;
    const tank = spawnEntity(state, "tank", 0, tileCenter(22, 7));
    const uav = spawnEntity(state, "uav", 0, tileCenter(22, 9));
    expect(canDemolish("uav")).toBe(false);
    for (const units of [[uav], [tank, uav]])
      expect(attackBridge(state, units, id)).toEqual({
        ok: false,
        reason: "Selected units cannot attack a bridge.",
      });
    step(state);
    expect(uav.order.type).not.toBe("attack-bridge");
    expect(tank.order.type).not.toBe("attack-bridge");
  });

  // Every kind the order accepts must really carry it out: close in from
  // beyond its weapon range and damage the span (a flyer goes straight
  // there, a ship sails up on the water). Artillery reaches the whole map
  // and needs a spotter, so it has its own test below.
  const demolishers = (Object.keys(DEFINITIONS) as Entity["kind"][]).filter(
    (kind) => canDemolish(kind) && kind !== "artillery",
  );
  it.each(demolishers)("lets a %s close in and damage the bridge", (kind) => {
    const state = river();
    const span = north(state);
    const at =
      domainOf(kind) === "water" ? tileCenter(23, 0) : tileCenter(20, 7);
    const unit = spawnEntity(state, kind, 0, at);
    expect(Math.hypot(unit.x - span.x, unit.y - span.y)).toBeGreaterThan(
      DEFINITIONS[kind].weapon!.range + TILE,
    );
    expect(attackBridge(state, [unit], span.id).ok).toBe(true);
    stepUntil(state, () => span.health < BRIDGE_HEALTH, 1500);
    expect(unit.order).toEqual({ type: "attack-bridge", bridgeId: span.id });
  });

  it("refuses a bridge the player has not explored, or one already destroyed", () => {
    const state = createGame(1);
    const tank = spawnEntity(state, "tank", 0, tileCenter(10, 24));
    const far = bridgeAt(state, 60, 30)!;
    expect(far.tiles.some((t) => state.explored[0][t] === 1)).toBe(false);
    expect(attackBridge(state, [tank], far.id)).toEqual({
      ok: false,
      reason: "Choose an intact bridge you have explored.",
    });
    exploreAll(state);
    expect(attackBridge(state, [tank], far.id).ok).toBe(true);
    damageBridge(state, far, BRIDGE_HEALTH, 0);
    expect(attackBridge(state, [tank], far.id).ok).toBe(false);
  });

  it("is never chosen automatically: idle and attack-moving units leave it alone", () => {
    const state = river();
    const span = north(state);
    const idle = spawnEntity(state, "tank", 0, tileCenter(25, 7));
    const mover = spawnEntity(state, "grenadier", 0, tileCenter(23, 8));
    expect(
      submitCommand(state, {
        type: "attack-move",
        playerId: 0,
        tick: state.tick,
        entityIds: [mover.id],
        destination: tileCenter(31, 8),
      }).ok,
    ).toBe(true);
    for (let t = 0; t < 600; t++) step(state);
    expect(idle.order.type).toBe("idle");
    expect(span.health).toBe(BRIDGE_HEALTH);
  });
});

describe("bridge damage (#594)", () => {
  /** What one shot from a fresh `kind` under an attack order takes off the north bridge. */
  function firstShot(kind: "tank" | "soldier"): number {
    const state = river();
    const span = north(state);
    const unit = spawnEntity(state, kind, 0, tileCenter(23, 7));
    expect(attackBridge(state, [unit], span.id).ok).toBe(true);
    stepUntil(state, () => span.health < BRIDGE_HEALTH, 300);
    return BRIDGE_HEALTH - span.health;
  }

  it("takes far less of a rifle's damage than of a cannon's, but never nothing", () => {
    const rifle = firstShot("soldier"),
      cannon = firstShot("tank");
    expect(rifle).toBeGreaterThanOrEqual(1);
    expect(cannon).toBeGreaterThanOrEqual(1);
    // Compared as a share of each weapon's own damage, so the rule holds
    // whatever the Sentinel's and Tank's base damage are tuned to: a rifle
    // keeps at most a third of the share a cannon keeps.
    const rifleShare = rifle / DEFINITIONS.soldier.weapon!.damage,
      cannonShare = cannon / DEFINITIONS.tank.weapon!.damage;
    expect(rifleShare).toBeLessThanOrEqual(cannonShare / 3);
  });

  it("takes an airstrike missile's full damage on each of its tiles hit", () => {
    const state = river();
    const span = north(state);
    state.players[0].credits = 1000;
    // Missiles land on x25, x26 and x27 of row 7: two of them on the bridge.
    expect(
      submitCommand(state, {
        type: "airstrike",
        playerId: 0,
        tick: state.tick,
        headquartersId: headquarters(state, 0)!.id,
        tileX: 26,
        tileY: 7,
      }).ok,
    ).toBe(true);
    stepUntil(state, () => state.airstrikes.length > 0, 5);
    stepUntil(state, () => state.airstrikes.length === 0, 2000);
    expect(span.health).toBe(BRIDGE_HEALTH - 2 * AIRSTRIKE_DAMAGE);
  });
});

describe("Artillery against a bridge (#594)", () => {
  it("fires only while a friendly unit currently sees the span", () => {
    // `river()` explores every tile, so the span is known but nobody of
    // blue's sees it: explored ground is not a spotter.
    const state = river();
    const span = north(state);
    const artillery = spawnEntity(state, "artillery", 0, tileCenter(10, 7));
    const scout = spawnEntity(state, "soldier", 0, tileCenter(20, 7));
    // Shots fired by the Artillery, counted tick by tick: events are not
    // kept for the whole match.
    let shots = 0;
    const tick = () => {
      step(state);
      shots += state.events.filter(
        (e) =>
          e.tick === state.tick - 1 &&
          e.type === "shot" &&
          e.entityId === artillery.id,
      ).length;
    };
    const run = (ticks: number, until: () => boolean = () => false) => {
      for (let t = 0; t < ticks && !until(); t++) tick();
      return until();
    };
    const moveScout = (tileX: number) =>
      expect(
        submitCommand(state, {
          type: "move",
          playerId: 0,
          tick: state.tick,
          entityIds: [scout.id],
          destination: tileCenter(tileX, 7),
        }).ok,
      ).toBe(true);
    expect(attackBridge(state, [artillery], span.id).ok).toBe(true);

    // In range from the start, but withholding fire with no spotter.
    run(400);
    expect(span.health).toBe(BRIDGE_HEALTH);
    expect(shots).toBe(0);
    expect(artillery.order).toEqual({
      type: "attack-bridge",
      bridgeId: span.id,
    });
    expect(siegeStatus(state, artillery)).toBe("needs-spotter");

    // The scout walks up until the bridge is in its sight: Artillery fires.
    moveScout(23);
    expect(run(600, () => span.health < BRIDGE_HEALTH)).toBe(true);
    expect(shots).toBe(1);
    expect(siegeStatus(state, artillery)).toBe("firing");

    // The scout falls back out of sight: fire stops again, order kept.
    moveScout(20);
    expect(
      run(600, () => siegeStatus(state, artillery) === "needs-spotter"),
    ).toBe(true);
    const health = span.health,
      fired = shots;
    run(400);
    expect(span.health).toBe(health);
    expect(shots).toBe(fired);
    expect(span.health).toBeGreaterThan(0);
    expect(artillery.order).toEqual({
      type: "attack-bridge",
      bridgeId: span.id,
    });
  });
});

/** Shots `unit` fired during the tick just stepped. */
const shotsThisTick = (state: GameState, unit: Entity) =>
  state.events.filter(
    (e) =>
      e.tick === state.tick - 1 && e.type === "shot" && e.entityId === unit.id,
  ).length;

describe("weapon set-up before bridge fire (#594, #253)", () => {
  it("holds fire until set up, keeping order and reload, and sets up again after moving", () => {
    // Artillery has no set-up time, so the Machine Gunner, the one weapon
    // with `setupTicks`, stands in for a set-up weapon here.
    const setup = DEFINITIONS["machine-gunner"].setupTicks!;
    const state = river();
    const span = north(state);
    // 4.5 tiles from the span's west edge: out of its 3400 range.
    const gunner = spawnEntity(state, "machine-gunner", 0, tileCenter(21, 7));
    const ordered = { type: "attack-bridge", bridgeId: span.id };

    /** Walks into range, then checks the whole set-up wait tick by tick. */
    const approachAndSetUp = () => {
      expect(attackBridge(state, [gunner], span.id).ok).toBe(true);
      // Closing in: no shot while moving, until it stops in range.
      const range = DEFINITIONS["machine-gunner"].weapon!.range;
      const inRange = () => inBridgeRange(gunner, span, state.map.width, range);
      let moved = gunner.movedAt!;
      for (
        let t = 0;
        t < 300 && !(inRange() && gunner.movedAt === moved);
        t++
      ) {
        moved = gunner.movedAt!;
        step(state);
        expect(shotsThisTick(state, gunner)).toBe(0);
      }
      expect(inRange()).toBe(true);
      expect(gunner.movedAt).toBe(moved);
      // Stood still from `moved` on: it waits `setup` ticks without firing,
      // its order and reload untouched, then fires on the tick it is set up.
      const reload = gunner.weapon!.nextAttack;
      const health = span.health;
      while (state.tick < moved + setup) {
        step(state);
        expect(shotsThisTick(state, gunner)).toBe(0);
        expect(gunner.movedAt).toBe(moved);
        expect(gunner.order).toEqual(ordered);
        expect(gunner.weapon!.nextAttack).toBe(reload);
      }
      expect(span.health).toBe(health);
      step(state);
      expect(shotsThisTick(state, gunner)).toBe(1);
      expect(span.health).toBeLessThan(health);
    };

    approachAndSetUp();
    // Pulled back out of range and ordered in again: set-up starts over.
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: state.tick,
        entityIds: [gunner.id],
        destination: tileCenter(20, 7),
      }).ok,
    ).toBe(true);
    stepUntil(state, () => gunner.order.type === "idle", 300);
    approachAndSetUp();
  });
});

describe("smoke and bridge fire (#594, #630)", () => {
  // A Sentinel on tile (23,7) has the north span's nearest point, (26000,
  // 7500) on its west edge, 2500 away: inside its 3000 range. That point is
  // the aim point the smoke rule judges.
  const aim = { x: 26 * TILE, y: 7 * TILE + TILE / 2 };

  /** `kind` of blue's on tile (23,7), with a fresh cloud on `cloudTileX`. */
  function setUp(kind: Entity["kind"], cloudTileX: number) {
    const state = river();
    const span = north(state);
    const shooter = spawnEntity(state, kind, 0, tileCenter(23, 7));
    state.smokeScreens.push({
      owner: 1,
      tileX: cloudTileX,
      tileY: 7,
      startTick: state.tick,
    });
    expect(attackBridge(state, [shooter], span.id).ok).toBe(true);
    return { state, span, shooter };
  }

  it.each([
    // Cloud on (21,7): the shooter 2000 from its centre, the aim point 4500.
    ["the shooter is inside and the bridge outside", 21, true, false],
    // Cloud on (27,7): the shooter 4000 from its centre, the aim point 1500.
    ["the bridge is inside and the shooter outside", 27, false, true],
  ] as const)(
    "holds fire when %s, keeping order and reload",
    (_, cloudTileX, shooterIn, aimIn) => {
      const { state, span, shooter } = setUp("soldier", cloudTileX);
      expect(inSmoke(state, shooter)).toBe(shooterIn);
      expect(inSmoke(state, aim)).toBe(aimIn);
      const reload = shooter.weapon!.nextAttack;
      for (let t = 0; t < 60; t++) {
        step(state);
        expect(shotsThisTick(state, shooter)).toBe(0);
      }
      expect(span.health).toBe(BRIDGE_HEALTH);
      expect(shooter.order).toEqual({
        type: "attack-bridge",
        bridgeId: span.id,
      });
      expect(shooter.weapon!.nextAttack).toBe(reload);
    },
  );

  it("fires when shooter and bridge are inside the same cloud", () => {
    // Cloud on (25,7): the shooter 2000 from its centre, the aim point 500.
    const { state, span, shooter } = setUp("soldier", 25);
    expect(inSmoke(state, shooter)).toBe(true);
    expect(inSmoke(state, aim)).toBe(true);
    stepUntil(state, () => span.health < BRIDGE_HEALTH, 60);
  });

  it("does not stop an airborne demolisher in the cloud", () => {
    const { state, span, shooter } = setUp("aircraft", 21);
    expect(inSmoke(state, shooter)).toBe(true);
    expect(inSmoke(state, aim)).toBe(false);
    stepUntil(state, () => span.health < BRIDGE_HEALTH, 60);
  });
});

describe("bridge collapse (#594)", () => {
  it("turns the span into water when its health reaches 0, and ends the order", () => {
    const state = river();
    const span = north(state);
    const tank = spawnEntity(state, "tank", 0, tileCenter(23, 7));
    expect(attackBridge(state, [tank], span.id).ok).toBe(true);
    stepUntil(state, () => span.health === 0, 1500);
    for (const tile of span.tiles) expect(state.map.terrain[tile]).toBe(WATER);
    expect(walkable(state, 26, 7)).toBe(false);
    expect(navigable(state, 26, 7)).toBe(true);
    const collapse = state.events.filter((e) => e.type === "bridge-destroyed");
    expect(collapse).toEqual([
      expect.objectContaining({
        bridgeId: span.id,
        owner: 0,
        from: { x: span.x, y: span.y },
      }),
    ]);
    expect(tank.order.type).toBe("idle");
  });

  it("destroys ground units and mines on the span, but not ships under it or flyers over it", () => {
    const state = river();
    const span = north(state);
    const soldier = spawnEntity(state, "soldier", 0, tileCenter(26, 7));
    const harvester = spawnEntity(state, "harvester", 1, tileCenter(27, 8));
    const ship = spawnEntity(state, "gunboat", 1, tileCenter(26, 8));
    const flyer = spawnEntity(state, "aircraft", 1, tileCenter(27, 7));
    const beside = spawnEntity(state, "soldier", 0, tileCenter(24, 7));
    state.mines.push({ owner: 1, tileX: 27, tileY: 8 });
    const lost = state.players.map((p) => p.lost);
    damageBridge(state, span, BRIDGE_HEALTH, 0);
    step(state);
    const alive = new Set(state.entities.map((e) => e.id));
    expect(alive.has(soldier.id)).toBe(false);
    expect(alive.has(harvester.id)).toBe(false);
    expect(alive.has(ship.id)).toBe(true);
    expect(alive.has(flyer.id)).toBe(true);
    expect(alive.has(beside.id)).toBe(true);
    expect(state.players.map((p) => p.lost)).toEqual([
      lost[0]! + 1,
      lost[1]! + 1,
    ]);
    const destroyed = state.events.filter((e) => e.type === "destroyed");
    expect(destroyed.map((e) => e.entityId).sort()).toEqual(
      [soldier.id, harvester.id].sort(),
    );
    expect(state.mines).toEqual([]);
  });

  it("sinks a loaded Harvester's cargo with it instead of leaving salvage on the water", () => {
    const state = river();
    const span = north(state);
    const harvester = spawnEntity(state, "harvester", 0, tileCenter(26, 7));
    harvester.cargo = 100;
    const deposits = state.map.deposits.length;
    damageBridge(state, span, BRIDGE_HEALTH, 1);
    step(state);
    expect(state.entities.some((e) => e.id === harvester.id)).toBe(false);
    expect(state.map.deposits).toHaveLength(deposits);
    expect(state.map.deposits.some((d) => d.salvage)).toBe(false);
  });

  it("makes a ground unit whose route crossed the span plan a new route around it", () => {
    const state = river();
    const span = north(state);
    const soldier = spawnEntity(state, "soldier", 0, tileCenter(23, 7));
    const goal = tileCenter(31, 7);
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: state.tick,
        entityIds: [soldier.id],
        destination: goal,
      }).ok,
    ).toBe(true);
    for (let t = 0; t < 3; t++) step(state);
    const onSpan = (p: Point) => span.tiles.includes(tileIndex(state, p));
    expect(
      soldier.movement!.path.some(onSpan),
      "first route uses the bridge",
    ).toBe(true);
    damageBridge(state, span, BRIDGE_HEALTH, 1);
    expect(soldier.health).toBeGreaterThan(0);
    stepUntil(
      state,
      () => {
        expect(state.map.terrain[tileIndex(state, soldier)]).not.toBe(WATER);
        return Math.hypot(soldier.x - goal.x, soldier.y - goal.y) < TILE;
      },
      6000,
    );
  });

  it("still lets a ship sail through where the bridge stood", () => {
    const state = river();
    const span = north(state);
    damageBridge(state, span, BRIDGE_HEALTH, 0);
    const ship = spawnEntity(state, "gunboat", 0, tileCenter(26, 4));
    const goal = tileCenter(26, 11);
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: state.tick,
        entityIds: [ship.id],
        destination: goal,
      }).ok,
    ).toBe(true);
    let crossed = false;
    stepUntil(
      state,
      () => {
        if (span.tiles.includes(tileIndex(state, ship))) crossed = true;
        return Math.hypot(ship.x - goal.x, ship.y - goal.y) < TILE;
      },
      1200,
    );
    expect(crossed).toBe(true);
  });
});

describe("bridges in the rain (#594, #280)", () => {
  /**
   * Sends `kind` from `start` to `goal` on Verdant Divide, starting at the
   * first tick of a rain shower or in clear weather. With `collapse`, the
   * north bridge falls three ticks in, once the first route is planned.
   * Returns the ticks to arrive and the game, checking that a ground unit
   * never stands on water on the way.
   */
  function travel(
    kind: "soldier" | "gunboat",
    start: Point,
    goal: Point,
    options: { rain: boolean; collapse: boolean },
  ) {
    const state = river();
    state.tick = options.rain ? CLEAR_TICKS : 0;
    expect(raining(state.tick)).toBe(options.rain);
    const span = north(state);
    if (kind === "gunboat") damageBridge(state, span, BRIDGE_HEALTH, 0);
    const unit = spawnEntity(state, kind, 0, start);
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: state.tick,
        entityIds: [unit.id],
        destination: goal,
      }).ok,
    ).toBe(true);
    const began = state.tick;
    for (let t = 0; t < 3; t++) step(state);
    const onSpan = (p: Point) => span.tiles.includes(tileIndex(state, p));
    if (kind === "soldier") {
      expect(
        unit.movement!.path.some(onSpan),
        "first route uses the bridge",
      ).toBe(true);
      if (options.collapse) damageBridge(state, span, BRIDGE_HEALTH, 1);
    }
    stepUntil(
      state,
      () => {
        if (kind === "soldier")
          expect(state.map.terrain[tileIndex(state, unit)]).not.toBe(WATER);
        return Math.hypot(unit.x - goal.x, unit.y - goal.y) < TILE;
      },
      6000,
    );
    return { ticks: state.tick - began, state, unit };
  }

  const west = tileCenter(23, 7),
    east = tileCenter(31, 7);

  it("slows a ground unit crossing an intact bridge in the rain", () => {
    const clear = travel("soldier", west, east, {
      rain: false,
      collapse: false,
    });
    const wet = travel("soldier", west, east, { rain: true, collapse: false });
    expect(wet.ticks).toBeGreaterThan(clear.ticks);
  });

  it("re-routes a ground unit when the bridge collapses mid-shower, at the rain's pace", () => {
    const clear = travel("soldier", west, east, {
      rain: false,
      collapse: true,
    });
    const wet = travel("soldier", west, east, { rain: true, collapse: true });
    // The detour is longer than the crossing in either weather...
    const crossing = travel("soldier", west, east, {
      rain: false,
      collapse: false,
    });
    expect(clear.ticks).toBeGreaterThan(crossing.ticks);
    // ...and rain slows it: both reach the far bank, the wet one later.
    expect(wet.ticks).toBeGreaterThan(clear.ticks);
  });

  it("continues a rain detour identically after a snapshot", () => {
    const state = river();
    state.tick = CLEAR_TICKS;
    const span = north(state);
    const soldier = spawnEntity(state, "soldier", 0, west);
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: state.tick,
        entityIds: [soldier.id],
        destination: east,
      }).ok,
    ).toBe(true);
    for (let t = 0; t < 3; t++) step(state);
    damageBridge(state, span, BRIDGE_HEALTH, 1);
    for (let t = 0; t < 40; t++) step(state);
    expect(raining(state.tick)).toBe(true);
    const copy = restore(serialize(state));
    for (let t = 0; t < 600; t++) {
      step(state);
      step(copy);
    }
    expect(hashState(copy)).toBe(hashState(state));
  });

  it("does not slow a ship sailing through the fallen bridge", () => {
    const from = tileCenter(26, 4),
      to = tileCenter(26, 11);
    const clear = travel("gunboat", from, to, { rain: false, collapse: true });
    const wet = travel("gunboat", from, to, { rain: true, collapse: true });
    expect(wet.ticks).toBe(clear.ticks);
  });
});

describe("bridge snapshots and replays (#594)", () => {
  function collapsed(): GameState {
    const state = river(3);
    damageBridge(state, north(state), BRIDGE_HEALTH, 0);
    damageBridge(state, bridgeAt(state, 43, 22)!, 140, 1);
    step(state);
    return state;
  }

  it("restores destroyed and damaged bridges and continues identically", () => {
    const state = collapsed();
    const copy = restore(serialize(state));
    expect(copy.bridges).toEqual(state.bridges);
    expect(hashState(copy)).toBe(hashState(state));
    for (const game of [state, copy]) {
      const tank = spawnEntity(game, "tank", 0, tileCenter(40, 22));
      expect(attackBridge(game, [tank], 4).ok).toBe(true);
      for (let t = 0; t < 600; t++) step(game);
    }
    expect(hashState(copy)).toBe(hashState(state));
    expect(copy.bridges[3]!.health).toBe(0);
  });

  it("loads a browser save with a destroyed bridge", () => {
    const state = collapsed();
    let saved: string | null = null;
    const store = {
      getItem: () => saved,
      setItem: (_key: string, value: string) => {
        saved = value;
      },
      removeItem: () => {
        saved = null;
      },
    };
    expect(saveGame(state, store, 1)).toBe(true);
    const loaded = loadSavedGame(store);
    if (!loaded.ok) throw new Error(loaded.reason);
    expect(hashState(loaded.state)).toBe(hashState(state));
  });

  it("finds the bridges of a snapshot made before #594", () => {
    const state = createGame(1);
    const legacy = JSON.parse(serialize(state)) as Record<string, unknown>;
    delete legacy.bridges;
    expect(restore(JSON.stringify(legacy)).bridges).toEqual(state.bridges);
  });

  it.each<[string, (snapshot: GameState) => void]>([
    ["health above the maximum", (s) => void (s.bridges[0]!.health = 401)],
    ["an intact span over water", (s) => void (s.bridges[1]!.health = 50)],
    ["a destroyed span still standing", (s) => void (s.bridges[2]!.health = 0)],
    ["a bridge tile without a span", (s) => void s.bridges.pop()],
    [
      "a span with a tile out of range",
      (s) => void s.bridges[0]!.tiles.push(1e9),
    ],
    [
      "an order on a destroyed bridge",
      (s) =>
        void (s.entities[0]!.order = {
          type: "attack-bridge",
          bridgeId: s.bridges[1]!.id,
        }),
    ],
  ])("refuses a snapshot with %s", (_name, corrupt) => {
    const state = createGame(1);
    // Span 2 (x10-11, y16-17) is collapsed; spans 1 and 3 stand.
    damageBridge(state, state.bridges[1]!, BRIDGE_HEALTH, 0);
    const snapshot = JSON.parse(serialize(state)) as GameState;
    expect(() => restore(JSON.stringify(snapshot))).not.toThrow();
    corrupt(snapshot);
    expect(() => restore(JSON.stringify(snapshot))).toThrow();
  });

  it("rebuilds a match that destroyed a bridge from its recorded commands", () => {
    const state = createGame(11);
    const commands: RecordedCommand[] = [];
    const submit = (command: Parameters<typeof submitCommand>[1]) => {
      const ok = submitCommand(state, command).ok;
      if (ok)
        commands.push({
          tick: state.tick,
          command: structuredClone(command) as RecordedCommand["command"],
        });
      return ok;
    };
    // Blue's three starting Sentinels walk to the canal bridge nearest its
    // base, attack it once they have explored it, and an airstrike helps,
    // while the opponent plays normally.
    const span = bridgeAt(state, 22, 16)!;
    const sentinels = state.entities
      .filter((e) => e.owner === 0 && e.kind === "soldier")
      .map((e) => e.id);
    const ai = new SkirmishOpponent();
    let ordered = false;
    expect(
      submit({
        type: "move",
        playerId: 0,
        tick: state.tick,
        entityIds: sentinels,
        destination: tileCenter(20, 16),
      }),
    ).toBe(true);
    for (let t = 0; t < 3000 && span.health > 0; t++) {
      if (!ordered && span.tiles.some((i) => state.explored[0][i] === 1)) {
        ordered = true;
        expect(
          submit({
            type: "attack-bridge",
            playerId: 0,
            tick: state.tick,
            entityIds: sentinels,
            bridgeId: span.id,
          }),
        ).toBe(true);
        expect(
          submit({
            type: "airstrike",
            playerId: 0,
            tick: state.tick,
            headquartersId: headquarters(state, 0)!.id,
            tileX: 22,
            tileY: 16,
          }),
        ).toBe(true);
      }
      for (const command of ai.commands(state, 1)) submit(command);
      step(state);
    }
    expect(ordered).toBe(true);
    expect(span.health).toBe(0);
    // Play on a little after the collapse.
    for (let t = 0; t < 100; t++) {
      for (const command of ai.commands(state, 1)) submit(command);
      step(state);
    }
    const record: ReplayRecord = {
      formatVersion: 1,
      build: "test",
      seed: 11,
      battlefield: "verdant-divide",
      mode: "skirmish",
      difficulty: state.difficulty,
      commands,
      checkpoints: [],
      endTick: state.tick,
      outcome: state.outcome,
      endHash: hashState(state),
    };
    const replay = new Replayer(record);
    while (!replay.finished) replay.stepSilently();
    expect(replay.mismatch).toBeNull();
    expect(replay.verified).toBe(true);
    expect(replay.state.bridges).toEqual(state.bridges);
    expect(replay.state.map.terrain).toEqual(state.map.terrain);
  });
});

describe("bridges and supply crates (#594)", () => {
  it("keeps Verdant Divide's crate region and schedule when the (22,16) bridge falls", () => {
    const state = createGame(5);
    const before = Array.from({ length: 12 }, (_, k) =>
      supplyDropSite(state.seed, k, state.map, false, state.bridges),
    );
    const canal = bridgeAt(state, 22, 16)!;
    damageBridge(state, canal, BRIDGE_HEALTH, 0);
    expect(state.map.terrain[16 * state.map.width + 22]).toBe(WATER);
    // Read from the terrain alone, the region would change mid-match.
    expect(verdantSupplyRegion(state.map)).not.toBe(
      SUPPLY_SITES["verdant-divide"].region,
    );
    expect(verdantSupplyRegion(state.map, state.bridges)).toBe(
      SUPPLY_SITES["verdant-divide"].region,
    );
    expect(
      Array.from({ length: 12 }, (_, k) =>
        supplyDropSite(state.seed, k, state.map, false, state.bridges),
      ),
    ).toEqual(before);
    expect(before.slice(1)).toEqual(
      Array.from({ length: 11 }, (_, k) => supplyDropSite(state.seed, k + 1)),
    );
  });

  it("restores a save with a scheduled crate after that bridge falls, and announces the next crate on schedule", () => {
    const state = createGame(5);
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const landTick = SUPPLY_DROP.firstLandTick + SUPPLY_DROP.intervalTicks;
    const site = supplyDropSite(state.seed, 1);
    state.tick = landTick + 20;
    state.supplyDrop = { ...site, landTick, holder: null, progress: 0 };
    damageBridge(state, bridgeAt(state, 22, 16)!, BRIDGE_HEALTH, 0);
    const resumed = restore(serialize(state));
    expect(resumed.supplyDrop).toEqual(state.supplyDrop);
    let saved: string | null = null;
    const store = {
      getItem: () => saved,
      setItem: (_key: string, value: string) => {
        saved = value;
      },
      removeItem: () => {
        saved = null;
      },
    };
    expect(saveGame(state, store, 1)).toBe(true);
    const loaded = loadSavedGame(store);
    if (!loaded.ok) throw new Error(loaded.reason);
    expect(loaded.state.supplyDrop).toEqual(state.supplyDrop);
    const next = landTick + SUPPLY_DROP.intervalTicks;
    resumed.tick = next - SUPPLY_DROP.noticeTicks;
    resumed.supplyDrop = null;
    step(resumed);
    expect(resumed.supplyDrop).toMatchObject(supplyDropSite(state.seed, 2));
  });
});
