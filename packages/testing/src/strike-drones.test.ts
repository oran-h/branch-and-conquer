import { describe, expect, it } from "vitest";
import {
  DRONE_CENTER_DAMAGE,
  DRONE_EDGE_DAMAGE,
  DRONE_HEALTH,
  DRONE_MAX_STOCK,
  DRONE_RENEW_TICKS,
  DRONE_SPEED,
  DRONE_START_STOCK,
  tileCenter,
} from "@bac/content";
import type { Entity, GameState, PlayerId, UnitKind } from "@bac/shared";
import {
  createGame,
  dronesReady,
  hashState,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  DEFENSE_RANGE,
  FIRST_DRONE_TICK,
  droneTarget,
} from "../../computer-ai/src/drone-target";
import { advance } from "./index";
import { HIDDEN_SOURCE, observe } from "@bac/simulation";

// Strike drones (#159): a renewable stock launched from the headquarters at
// a tile, exploding there for heavy, local damage. Headquarters are immune,
// friendly fire is on, and rifles in range shoot drones down in flight.

/**
 * The battlefield with only the two headquarters, already scouted by both
 * sides: drones may only be aimed at explored ground, and these scenarios
 * are about the blast, flight and interception, not about fog.
 */
function battlefield(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  scout(state, 0);
  scout(state, 1);
  return state;
}

/** Marks every tile explored for `owner`. */
function scout(state: GameState, owner: PlayerId): void {
  state.explored[owner].fill(1);
}

function launch(
  state: GameState,
  tileX: number,
  tileY: number,
  owner: PlayerId = 0,
) {
  return {
    type: "launch-drone" as const,
    tick: state.tick,
    playerId: owner,
    headquartersId: headquarters(state, owner)!.id,
    tileX,
    tileY,
  };
}

function place(
  state: GameState,
  kind: UnitKind | "turret",
  owner: PlayerId,
  tileX: number,
  tileY: number,
): Entity {
  const entity = spawnEntity(state, kind, owner, tileCenter(tileX, tileY));
  entity.order = { type: "idle" };
  return entity;
}

/**
 * An open stretch east of the blue headquarters on the current map: the
 * target used by the flight, interception and counterplay scenarios.
 */
const OPEN_TARGET = { x: 30, y: 37 };

/** The tile `share` of the way along `owner`'s flight to a target tile. */
function alongFlight(
  state: GameState,
  owner: PlayerId,
  target: { x: number; y: number },
  share: number,
): { x: number; y: number } {
  const hq = headquarters(state, owner)!;
  const to = tileCenter(target.x, target.y);
  return {
    x: Math.floor((hq.x + (to.x - hq.x) * share) / 1000),
    y: Math.floor((hq.y + (to.y - hq.y) * share) / 1000),
  };
}

/** Steps until no drone is in flight (or `limit` ticks pass). */
function untilLanded(state: GameState, limit = 400): number {
  let ticks = 0;
  do {
    step(state);
    ticks++;
  } while (state.drones.length && ticks < limit);
  return ticks;
}

describe("strike drone stock", () => {
  it("starts with one drone, earns one a minute, and holds at most three", () => {
    expect(DRONE_RENEW_TICKS).toBe(1200);
    expect(DRONE_MAX_STOCK).toBe(3);
    const state = battlefield();
    expect(state.players.map((p) => p.drones)).toEqual([
      DRONE_START_STOCK,
      DRONE_START_STOCK,
    ]);
    advance(state, DRONE_RENEW_TICKS);
    expect(state.players[0].drones).toBe(DRONE_START_STOCK);
    advance(state, 1);
    expect(state.players[0].drones).toBe(DRONE_START_STOCK + 1);
    advance(state, DRONE_RENEW_TICKS);
    expect(state.players[0].drones).toBe(DRONE_START_STOCK + 2);
    advance(state, DRONE_RENEW_TICKS * 3);
    expect(state.players.map((p) => p.drones)).toEqual([
      DRONE_MAX_STOCK,
      DRONE_MAX_STOCK,
    ]);
  });

  it("spending from a full stock starts the clock from that moment", () => {
    const state = battlefield();
    state.players[0].drones = DRONE_MAX_STOCK;
    advance(state, 50);
    expect(submitCommand(state, launch(state, 30, 3)).ok).toBe(true);
    const launchTick = state.tick;
    step(state);
    expect(state.players[0].drones).toBe(DRONE_MAX_STOCK - 1);
    // One tick short of a full renewal period: still one down.
    advance(state, DRONE_RENEW_TICKS - 1);
    expect(state.tick).toBe(launchTick + DRONE_RENEW_TICKS);
    expect(state.players[0].drones).toBe(DRONE_MAX_STOCK - 1);
    advance(state, 1);
    expect(state.players[0].drones).toBe(DRONE_MAX_STOCK);
  });
});

describe("launching a strike drone", () => {
  it("validates the headquarters, the tile, extra fields and the stock, counting queued launches", () => {
    const state = battlefield();
    const order = launch(state, 20, 10);
    for (const changes of [
      { tileX: -1 },
      { tileX: state.map.width },
      { tileY: state.map.height },
      { tileX: 2.5 },
      { tileY: null },
      { headquartersId: headquarters(state, 1)!.id },
      { headquartersId: 999 },
      { damage: 500 },
    ])
      expect(submitCommand(state, { ...order, ...changes }).ok).toBe(false);
    expect(submitCommand(state, order)).toEqual({ ok: true });
    // The only drone is already committed by the queued launch.
    expect(dronesReady(state, 0)).toBe(0);
    expect(submitCommand(state, launch(state, 21, 10))).toEqual({
      ok: false,
      reason: "No strike drone ready.",
    });
    step(state);
    expect(state.players[0].drones).toBe(0);
    expect(state.drones).toHaveLength(1);
    expect(state.events.some((e) => e.type === "drone-launch")).toBe(true);
  });

  it("flies from the headquarters at a fixed speed and arrives in a few seconds", () => {
    const state = battlefield();
    const hq = headquarters(state, 0)!;
    const target = { x: 30, y: 13 };
    submitCommand(state, launch(state, target.x, target.y));
    step(state);
    // It leaves the headquarters and covers one step in its launch tick.
    const drone = state.drones[0]!;
    expect(Math.hypot(drone.x - hq.x, drone.y - hq.y)).toBeCloseTo(
      DRONE_SPEED,
      -1,
    );
    const center = tileCenter(target.x, target.y);
    const flight = untilLanded(state);
    const expected = Math.ceil(
      Math.hypot(center.x - hq.x, center.y - hq.y) / DRONE_SPEED,
    );
    expect(Math.abs(flight - expected)).toBeLessThanOrEqual(1);
    // About 3 to 5 seconds at 20 ticks per second for a cross-field strike.
    expect(flight).toBeGreaterThanOrEqual(60);
    expect(flight).toBeLessThanOrEqual(100);
    expect(state.events.some((e) => e.type === "strike-drone-impact")).toBe(
      true,
    );
  });
});

describe("the blast", () => {
  it("hits the target tile hard and the eight around it less, once each, and nothing farther", () => {
    const state = battlefield();
    const center = place(state, "tank", 1, 20, 10);
    const edge = place(state, "tank", 1, 21, 11);
    const outside = place(state, "tank", 1, 22, 10);
    submitCommand(state, launch(state, 20, 10));
    untilLanded(state);
    expect(center.maxHealth - center.health).toBe(DRONE_CENTER_DAMAGE);
    expect(edge.maxHealth - edge.health).toBe(DRONE_EDGE_DAMAGE);
    expect(outside.health).toBe(outside.maxHealth);
  });

  it("never damages a headquarters, but hits a building on any covered tile once", () => {
    const state = battlefield();
    const enemyHq = headquarters(state, 1)!;
    const turret = place(state, "turret", 1, 31, 15);
    turret.construction = 5; // Inactive, so it does not shoot the drone down.
    const tileX = Math.floor(enemyHq.x / 1000),
      tileY = Math.floor(enemyHq.y / 1000);
    state.players[0].drones = 2;
    submitCommand(state, launch(state, tileX, tileY));
    submitCommand(state, launch(state, 32, 15));
    untilLanded(state);
    expect(enemyHq.health).toBe(enemyHq.maxHealth);
    // The turret's single tile sits beside the second drone's target.
    expect(turret.maxHealth - turret.health).toBe(DRONE_EDGE_DAMAGE);
  });

  it("spares an Aircraft over the target, as an airstrike does", () => {
    const state = battlefield();
    const { x, y } = OPEN_TARGET;
    const flyer = place(state, "aircraft", 1, x, y);
    const edgeFlyer = place(state, "aircraft", 1, x + 1, y);
    const tank = place(state, "tank", 1, x, y - 1);
    submitCommand(state, launch(state, x, y));
    untilLanded(state);
    expect(state.events.some((e) => e.type === "strike-drone-impact")).toBe(
      true,
    );
    expect(flyer.health).toBe(flyer.maxHealth);
    expect(edgeFlyer.health).toBe(edgeFlyer.maxHealth);
    // The ground beside it is still hit.
    expect(tank.maxHealth - tank.health).toBe(DRONE_EDGE_DAMAGE);
  });

  it("hits your own units too, and shields absorb it first", () => {
    const state = battlefield();
    const own = place(state, "harvester", 0, 20, 10);
    // Both are the launcher's own: friendly fire is on.
    const shielded = place(state, "shielded-sentinel", 0, 20, 11);
    submitCommand(state, launch(state, 20, 10));
    untilLanded(state);
    expect(own.maxHealth - own.health).toBe(DRONE_CENTER_DAMAGE);
    expect(shielded.maxShield - shielded.shield).toBe(
      Math.min(shielded.maxShield, DRONE_EDGE_DAMAGE),
    );
    expect(shielded.maxHealth - shielded.health).toBe(
      Math.max(0, DRONE_EDGE_DAMAGE - shielded.maxShield),
    );
  });
});

describe("interception", () => {
  it("rifles in range shoot a drone down; it deals no damage and stays spent", () => {
    const state = battlefield();
    const target = place(state, "tank", 1, OPEN_TARGET.x, OPEN_TARGET.y);
    // Two turrets either side of the middle of the flight, ready to fire.
    const middle = alongFlight(state, 0, OPEN_TARGET, 0.5);
    place(state, "turret", 1, middle.x, middle.y - 1);
    place(state, "turret", 1, middle.x, middle.y + 1);
    submitCommand(state, launch(state, OPEN_TARGET.x, OPEN_TARGET.y));
    untilLanded(state);
    expect(state.events.some((e) => e.type === "drone-down")).toBe(true);
    expect(state.events.some((e) => e.type === "intercept")).toBe(true);
    expect(state.events.some((e) => e.type === "strike-drone-impact")).toBe(
      false,
    );
    expect(target.health).toBe(target.maxHealth);
    expect(state.players[0].drones).toBe(0);
  });

  it("an Aircraft's ground-only rifle cannot hit a drone", () => {
    const state = battlefield();
    const target = place(state, "tank", 1, OPEN_TARGET.x, OPEN_TARGET.y);
    // Two red Aircraft right beside the middle of the flight, guns ready.
    const middle = alongFlight(state, 0, OPEN_TARGET, 0.5);
    const flyers = [-1, 1].map((dy) =>
      place(state, "aircraft", 1, middle.x, middle.y + dy),
    );
    submitCommand(state, launch(state, OPEN_TARGET.x, OPEN_TARGET.y));
    untilLanded(state);
    expect(state.events.some((e) => e.type === "intercept")).toBe(false);
    expect(state.events.some((e) => e.type === "drone-down")).toBe(false);
    expect(target.maxHealth - target.health).toBe(DRONE_CENTER_DAMAGE);
    for (const flyer of flyers) expect(flyer.health).toBe(flyer.maxHealth);
  });

  it("cannons cannot hit a drone, so a Tank on the path does not stop it", () => {
    const state = battlefield();
    const target = place(state, "tank", 1, OPEN_TARGET.x, OPEN_TARGET.y);
    // Right under the middle of the flight.
    const middle = alongFlight(state, 0, OPEN_TARGET, 0.5);
    const guard = place(state, "tank", 1, middle.x, middle.y);
    submitCommand(state, launch(state, OPEN_TARGET.x, OPEN_TARGET.y));
    untilLanded(state);
    expect(state.events.some((e) => e.type === "drone-down")).toBe(false);
    expect(state.events.some((e) => e.entityId === guard.id)).toBe(false);
    expect(target.maxHealth - target.health).toBe(DRONE_CENTER_DAMAGE);
  });

  it("a squad of three Sentinels cannot stop a drone aimed at it; a fourth can", () => {
    const run = (guards: number) => {
      const state = battlefield();
      const squad = Array.from({ length: guards }, (_, i) =>
        place(state, "soldier", 1, OPEN_TARGET.x, OPEN_TARGET.y - 1 + i),
      );
      submitCommand(state, launch(state, OPEN_TARGET.x, OPEN_TARGET.y));
      untilLanded(state);
      return {
        down: state.events.some((e) => e.type === "drone-down"),
        hurt: squad.filter((u) => u.health < u.maxHealth).length,
      };
    };
    expect(run(3)).toEqual({ down: false, hurt: 3 });
    expect(run(4).down).toBe(true);
    expect(DRONE_HEALTH).toBeGreaterThan(3 * 13);
    expect(DRONE_HEALTH).toBeLessThanOrEqual(4 * 13);
  });
});

describe("counterplay and balance trials", () => {
  it("an army that moves out of the marker after launch takes no damage", () => {
    const state = battlefield();
    const { x, y } = OPEN_TARGET;
    const squad = [-1, 0, 1].map((dy) => place(state, "soldier", 1, x, y + dy));
    submitCommand(state, launch(state, x, y));
    step(state);
    // The defender sees the marker and moves off along open ground.
    submitCommand(state, {
      type: "move",
      tick: state.tick,
      playerId: 1,
      entityIds: squad.map((u) => u.id),
      destination: tileCenter(x + 5, y),
    });
    untilLanded(state);
    expect(state.events.some((e) => e.type === "strike-drone-impact")).toBe(
      true,
    );
    for (const unit of squad) expect(unit.health).toBe(unit.maxHealth);
  });

  it("an opening strike on a Harvester does not erase the economy", () => {
    const run = (strike: boolean) => {
      const state = createGame();
      const harvester = state.entities.find(
        (e) => e.owner === 1 && e.kind === "harvester",
      )!;
      const tileX = Math.floor(harvester.x / 1000),
        tileY = Math.floor(harvester.y / 1000);
      if (strike) {
        // Blue has scouted the red Harvester's crystal field, so the
        // strike is legal; the Harvester mines there through the flight.
        state.explored[0][tileY * state.map.width + tileX] = 1;
        expect(submitCommand(state, launch(state, tileX, tileY))).toEqual({
          ok: true,
        });
      }
      // Both runs play the same first minute with the red opponent active;
      // the Harvester's damage is read the tick the drone lands.
      const center = tileCenter(tileX, tileY);
      const ai = new SkirmishOpponent();
      let damage = 0,
        impacts = 0;
      for (let tick = 0; tick < 1200; tick++) {
        for (const command of ai.commands(state, 1))
          submitCommand(state, command);
        step(state);
        const landed = state.events.filter(
          (e) =>
            e.type === "strike-drone-impact" &&
            e.tick === state.tick - 1 &&
            e.to.x === center.x &&
            e.to.y === center.y,
        ).length;
        if (landed) damage = harvester.maxHealth - harvester.health;
        impacts += landed;
      }
      return {
        damage,
        impacts,
        gathered: state.players[1].gathered,
        harvesters: state.entities.filter(
          (e) => e.owner === 1 && e.kind === "harvester",
        ).length,
      };
    };
    const held = run(false),
      spent = run(true);
    // The strike really lands on the Harvester and deals its centre damage;
    // the held run has no strike.
    expect(held.impacts).toBe(0);
    expect(spent.impacts).toBe(1);
    expect(spent.damage).toBe(DRONE_CENTER_DAMAGE);
    // One drone cannot destroy a full-health Harvester: the economy keeps
    // running, and first-minute income stays within a fifth of the held case.
    expect(DRONE_CENTER_DAMAGE).toBeLessThan(280);
    expect(spent.harvesters).toBe(held.harvesters);
    expect(spent.gathered).toBeGreaterThanOrEqual(held.gathered * 0.8);
  });
});

describe("replay and snapshots", () => {
  function scripted(state: GameState) {
    place(state, "soldier", 1, 25, 13);
    place(state, "turret", 1, 15, 4);
    submitCommand(state, launch(state, 25, 13));
    advance(state, 40);
    submitCommand(state, launch(state, 16, 4, 1));
  }

  it("is deterministic, and a snapshot taken mid-flight continues identically", () => {
    const a = battlefield(),
      b = battlefield();
    scripted(a);
    scripted(b);
    expect(a.drones.length).toBeGreaterThan(0);
    const copy = restore(serialize(a));
    advance(a, 300);
    advance(b, 300);
    advance(copy, 300);
    expect(hashState(b)).toBe(hashState(a));
    expect(hashState(copy)).toBe(hashState(a));
  });

  it("restores snapshots made before drones with the opening stock", () => {
    const state = battlefield();
    advance(state, 100);
    const legacy = JSON.parse(serialize(state)) as Record<string, unknown> & {
      players: Record<string, unknown>[];
    };
    delete legacy.drones;
    for (const player of legacy.players) {
      delete player.drones;
      delete player.nextDroneTick;
    }
    const restored = restore(JSON.stringify(legacy));
    expect(restored.drones).toEqual([]);
    expect(restored.players.map((p) => p.drones)).toEqual([1, 1]);
    expect(restored.players[0].nextDroneTick).toBe(100 + DRONE_RENEW_TICKS);
    const corrupt = JSON.parse(serialize(state));
    corrupt.players[0].drones = DRONE_MAX_STOCK + 1;
    expect(() => restore(JSON.stringify(corrupt))).toThrow();
  });

  it("rejects a snapshot with a malformed drone in flight", () => {
    const state = battlefield();
    state.players[0].drones = 2;
    submitCommand(state, launch(state, 25, 13));
    submitCommand(state, launch(state, 26, 13));
    advance(state, 5);
    expect(state.drones).toHaveLength(2);
    const text = serialize(state);
    // The valid mid-flight snapshot restores as it was.
    expect(hashState(restore(text))).toBe(hashState(state));
    const { width, height } = state.map;
    const broken: [string, (flights: Record<string, unknown>[]) => void][] = [
      ["null member", (f) => (f[0] = null as never)],
      ["array member", (f) => (f[0] = [] as never)],
      ["missing health", (f) => delete f[0]!.health],
      ["no health left", (f) => (f[0]!.health = 0)],
      ["too much health", (f) => (f[0]!.health = DRONE_HEALTH + 1)],
      ["unknown owner", (f) => (f[0]!.owner = 2)],
      ["fractional owner", (f) => (f[0]!.owner = 0.5)],
      ["position off the field", (f) => (f[0]!.x = width * 1000 + 1)],
      ["negative position", (f) => (f[0]!.y = -1)],
      ["text position", (f) => (f[0]!.x = "1000")],
      ["target off the field", (f) => (f[0]!.tileY = height)],
      ["fractional target", (f) => (f[0]!.tileX = 2.5)],
      ["launched in the future", (f) => (f[0]!.launchTick = state.tick + 1)],
      ["id beyond the sequence", (f) => (f[0]!.id = state.nextId)],
      ["repeated id", (f) => (f[1]!.id = f[0]!.id)],
      ["bad headquarters id", (f) => (f[0]!.headquartersId = -1)],
    ];
    for (const [name, damage] of broken) {
      const snapshot = JSON.parse(text);
      damage(snapshot.drones);
      expect(() => restore(JSON.stringify(snapshot)), name).toThrow(
        /drone flight/,
      );
    }
  });
});

describe("the opponent's drone strategy", () => {
  const ai = new SkirmishOpponent();
  /** The opponent's launch this decision, if any. */
  const decision = (state: GameState) =>
    ai.commands(state, 1).find((c) => c.type === "launch-drone");
  /** A battlefield past the opening, the opponent holding `stock` drones. */
  function midgame(stock = 1): GameState {
    const state = battlefield();
    state.tick = FIRST_DRONE_TICK;
    state.players[1].drones = stock;
    // It has scouted the whole field; the fog case is tested on its own.
    state.explored[1].fill(1);
    return state;
  }

  it("never aims at enemies on ground it has not explored", () => {
    const state = midgame(DRONE_MAX_STOCK);
    state.explored[1].fill(0);
    for (const y of [12, 13, 14]) place(state, "soldier", 0, 24, y);
    place(state, "turret", 0, 12, 20);
    expect(decision(state)).toBeUndefined();
  });

  it("keeps its drone through the opening", () => {
    const state = battlefield();
    for (const y of [12, 13, 14]) place(state, "soldier", 0, 24, y);
    expect(decision(state)).toBeUndefined();
  });

  it("strikes a cluster of three through the same command, aimed at its middle", () => {
    const state = midgame();
    for (const y of [12, 13, 14]) place(state, "soldier", 0, 24, y);
    const commands = ai.commands(state, 1);
    // The middle of the column catches all three; an end tile only two.
    expect(commands.find((c) => c.type === "launch-drone")).toMatchObject({
      playerId: 1,
      tileX: 24,
      tileY: 13,
    });
    for (const command of commands)
      expect(submitCommand(state, command)).toEqual({ ok: true });
    untilLanded(state);
    expect(state.events.some((e) => e.type === "strike-drone-impact")).toBe(
      true,
    );
  });

  it("saves its drone for a pair far from its base, but strikes the same pair near it", () => {
    // The same pair of Sentinels, 6 tiles west of the red headquarters
    // (inside DEFENSE_RANGE) or 26 tiles west of it (outside).
    const redHq = headquarters(midgame(), 1)!;
    const pairAt = (tilesWest: number) => {
      const state = midgame();
      const x = Math.floor(redHq.x / 1000) - tilesWest,
        y = Math.floor(redHq.y / 1000);
      place(state, "soldier", 0, x, y);
      place(state, "soldier", 0, x, y + 1);
      return { state, x };
    };
    const far = pairAt(26);
    expect(Math.hypot(far.x * 1000 + 500 - redHq.x, 500)).toBeGreaterThan(
      DEFENSE_RANGE,
    );
    expect(decision(far.state)).toBeUndefined();
    const near = pairAt(6);
    expect(Math.hypot(near.x * 1000 + 500 - redHq.x, 1500)).toBeLessThan(
      DEFENSE_RANGE,
    );
    expect(decision(near.state)).toMatchObject({ tileX: near.x });
  });

  it("values only what the blast can damage, for both sides", () => {
    const { x, y } = OPEN_TARGET;
    for (const owner of [0, 1] as const) {
      const enemy = owner === 0 ? 1 : 0;
      /** The same scouted midgame for `owner`, holding `stock` drones. */
      const scene = (stock: number) => {
        const state = battlefield();
        state.tick = FIRST_DRONE_TICK;
        state.players[owner].drones = stock;
        return state;
      };
      const column = (state: GameState, kind: "aircraft" | "soldier") =>
        [-1, 0, 1].forEach((dy) => place(state, kind, enemy, x, y + dy));

      // Three Aircraft in a column would score 4, and a lone one 2 at full
      // stock, but the blast spares them: no strike.
      const flyers = scene(1);
      column(flyers, "aircraft");
      expect(droneTarget(flyers, owner)).toBeNull();
      const lone = scene(DRONE_MAX_STOCK);
      place(lone, "aircraft", enemy, x, y);
      expect(droneTarget(lone, owner)).toBeNull();

      // The same column of Sentinels is worth a drone, aimed at its middle.
      const ground = scene(1);
      column(ground, "soldier");
      expect(droneTarget(ground, owner)).toEqual({ tileX: x, tileY: y });

      // A pair scores 3, below a cluster; an Aircraft beside it adds no
      // value, so the drone is still saved.
      const mixed = scene(1);
      place(mixed, "soldier", enemy, x, y);
      place(mixed, "soldier", enemy, x, y + 1);
      place(mixed, "aircraft", enemy, x, y - 1);
      expect(droneTarget(mixed, owner)).toBeNull();

      // Its own Aircraft in the blast does not hold a strike back, since the
      // blast spares it; its own Sentinel does.
      const ownFlyer = scene(1);
      column(ownFlyer, "soldier");
      place(ownFlyer, "aircraft", owner, x + 1, y);
      expect(droneTarget(ownFlyer, owner)).toEqual({ tileX: x, tileY: y });
      const ownSentinel = scene(1);
      column(ownSentinel, "soldier");
      place(ownSentinel, "soldier", owner, x + 1, y);
      expect(droneTarget(ownSentinel, owner)).toBeNull();
    }
  });

  it("breaks a lone Turret or Sniper Tower with a drone", () => {
    const state = midgame();
    place(state, "turret", 0, 12, 20);
    expect(decision(state)).toMatchObject({ tileX: 12, tileY: 20 });
  });

  it("with a full stock it spends on any worthwhile target instead of wasting the renewal", () => {
    const saving = midgame(1);
    place(saving, "harvester", 0, 15, 8);
    expect(decision(saving)).toBeUndefined();
    const full = midgame(DRONE_MAX_STOCK);
    place(full, "harvester", 0, 15, 8);
    expect(decision(full)).toMatchObject({ tileX: 15, tileY: 8 });
  });

  it("never catches its own pieces, never aims at headquarters, and never doubles up on a tile", () => {
    const own = midgame(DRONE_MAX_STOCK);
    for (const y of [12, 13, 14]) place(own, "soldier", 0, 24, y);
    place(own, "soldier", 1, 25, 13);
    expect(decision(own)).toBeUndefined();

    const headquartersOnly = midgame(DRONE_MAX_STOCK);
    expect(decision(headquartersOnly)).toBeUndefined();

    const aimed = midgame(DRONE_MAX_STOCK);
    place(aimed, "turret", 0, 12, 20);
    aimed.drones.push({
      id: aimed.nextId++,
      owner: 1,
      headquartersId: headquarters(aimed, 1)!.id,
      x: 30000,
      y: 15000,
      tileX: 12,
      tileY: 20,
      health: DRONE_HEALTH,
      launchTick: aimed.tick,
    });
    expect(decision(aimed)).toBeUndefined();
  });

  it.each(["normal", "hard"] as const)(
    "in a full %s computer-versus-computer match both sides use drones legally",
    (difficulty) => {
      const state = createGame(undefined, undefined, undefined, difficulty);
      const launches = [0, 0];
      const both = new SkirmishOpponent();
      for (let i = 0; i < 9000 && state.outcome === "playing"; i++) {
        for (const playerId of [0, 1] as const)
          for (const command of both.commands(state, playerId)) {
            const result = submitCommand(state, command);
            if (command.type === "launch-drone") {
              expect(result).toEqual({ ok: true });
              launches[playerId]!++;
            }
          }
        step(state);
      }
      expect(launches[0]).toBeGreaterThan(0);
      expect(launches[1]).toBeGreaterThan(0);
    },
  );
});

describe("strike drones under fog of war", () => {
  it("the other side sees an enemy drone only over or aimed at explored ground, with no stock or hidden headquarters id", () => {
    const state = battlefield();
    // A target in the middle, out of sight of the red base; red's
    // exploration is cleared after the tick's vision, so red has seen none.
    submitCommand(state, launch(state, 20, 13));
    expect(state.drones.length + state.commands.length).toBe(1);
    step(state);
    state.explored[1].fill(0);
    const drone = state.drones[0]!;
    // Nothing of it reaches red while both the drone and its target are in
    // red's shroud, and blue's stock is private either way.
    expect(observe(state, 1).drones).toEqual([]);
    expect(observe(state, 1).players[0].drones).toBe(0);
    expect(observe(state, 0).drones).toHaveLength(1);
    // Red has seen the target tile: the drone and its marker appear, but
    // the unobserved blue headquarters is not named.
    state.explored[1][13 * state.map.width + 20] = 1;
    const seen = observe(state, 1).drones;
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ id: drone.id, tileX: 20, tileY: 13 });
    expect(seen[0]!.headquartersId).toBe(HIDDEN_SOURCE);
    // Once red can see the blue headquarters, its id is no secret.
    const blueHq = headquarters(state, 0)!;
    state.explored[1][
      Math.floor(blueHq.y / 1000) * state.map.width +
        Math.floor(blueHq.x / 1000)
    ] = 1;
    expect(observe(state, 1).drones[0]!.headquartersId).toBe(blueHq.id);
  });

  it("a drone explores the ground around it, so the strike shows what it hit", () => {
    const state = battlefield();
    const index = (x: number, y: number) => y * state.map.width + x;
    const target = { x: 30, y: 13 };
    // Blue has scouted the target tile itself, nothing around it and none
    // of the diagonal route from its headquarters at (8, 37).
    state.explored[0].fill(0);
    state.explored[0][index(target.x, target.y)] = 1;
    const enRoute = [0.3, 0.5, 0.7].map((share) =>
      alongFlight(state, 0, target, share),
    );
    for (const tile of enRoute)
      expect(state.explored[0][index(tile.x, tile.y)]).toBe(0);
    expect(submitCommand(state, launch(state, target.x, target.y))).toEqual({
      ok: true,
    });
    untilLanded(state);
    for (const { x, y } of [
      { x: target.x - 1, y: target.y - 1 },
      { x: target.x + 1, y: target.y + 1 },
      ...enRoute,
    ])
      expect(state.explored[0][index(x, y)]).toBe(1);
  });

  it("launches only at ground the launching side has explored, for both sides", () => {
    for (const owner of [0, 1] as const) {
      const state = battlefield();
      const { x, y } = OPEN_TARGET;
      state.explored[owner][y * state.map.width + x] = 0;
      expect(submitCommand(state, launch(state, x, y, owner))).toEqual({
        ok: false,
        reason: "Choose ground you have explored.",
      });
      // The authoritative launch also refuses a command that skipped
      // validation, and spends nothing.
      state.commands.push(launch(state, x, y, owner));
      step(state);
      expect(state.drones).toEqual([]);
      expect(state.players[owner].drones).toBe(DRONE_START_STOCK);
      // Explored ground nearby is a legal target.
      expect(submitCommand(state, launch(state, x + 1, y, owner))).toEqual({
        ok: true,
      });
    }
  });

  it("only a side that has explored the drone's tile can shoot it down", () => {
    const run = (blind: boolean) => {
      const state = battlefield();
      const middle = alongFlight(state, 0, OPEN_TARGET, 0.5);
      place(state, "turret", 1, middle.x, middle.y - 1);
      place(state, "turret", 1, middle.x, middle.y + 1);
      submitCommand(state, launch(state, OPEN_TARGET.x, OPEN_TARGET.y));
      for (let i = 0; i < 400 && (i === 0 || state.drones.length); i++) {
        // A blind defender: red's exploration is cleared before each tick,
        // so its turrets never observe the drone when it is their turn.
        if (blind) state.explored[1].fill(0);
        step(state);
      }
      return state.events.some((e) => e.type === "drone-down");
    };
    expect(run(false)).toBe(true);
    expect(run(true)).toBe(false);
  });
});
