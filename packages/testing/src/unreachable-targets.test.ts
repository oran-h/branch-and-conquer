import { describe, expect, it } from "vitest";
import { tileCenter, findBridgeSpans } from "@bac/content";
import {
  TERRAIN_OPEN,
  TERRAIN_ROCK,
  type BattlefieldId,
  type Entity,
  type GameState,
  type Point,
  type UnitKind,
} from "@bac/shared";
import {
  createGame,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";

// #467: a unit that cannot reach any spot within weapon range of its target
// used to keep that target forever, so the order never ended.

function emptyMap(map: BattlefieldId): GameState {
  const state = createGame(1, map);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.explored[0]!.fill(1);
  for (const hq of state.entities) hq.health = hq.maxHealth = 1e9;
  return state;
}

function spawn(
  state: GameState,
  kind: UnitKind,
  owner: 0 | 1,
  [x, y]: [number, number],
): Entity {
  const entity = spawnEntity(state, kind, owner, tileCenter(x, y));
  entity.order = { type: "idle" };
  entity.health = entity.maxHealth = 1e9;
  return entity;
}

/** Alpine Spring with an enemy Gunboat in the middle of the lake, out of every land unit's reach. */
function lakeWithGunboat(): { state: GameState; boat: Entity } {
  const state = emptyMap("alpine-spring");
  return { state, boat: spawn(state, "gunboat", 1, [18, 13]) };
}

/** A flat field with an enemy Sentinel inside a closed ring of rock. */
function rockPocket(): { state: GameState; enemy: Entity } {
  const state = emptyMap("verdant-divide");
  const { width, terrain, elevation } = state.map;
  for (let y = 4; y <= 30; y++)
    for (let x = 4; x <= 40; x++) {
      terrain[y * width + x] = TERRAIN_OPEN;
      if (elevation) elevation[y * width + x] = 0;
    }
  // Rock two and three tiles from (24, 20): the nearest open tile outside is
  // four tiles away, beyond a Sentinel's or Tank's range.
  for (let y = 17; y <= 23; y++)
    for (let x = 21; x <= 27; x++)
      if (Math.max(Math.abs(x - 24), Math.abs(y - 20)) >= 2)
        terrain[y * width + x] = TERRAIN_ROCK;
  // The staged terrain decides which bridges exist (#594).
  state.bridges = findBridgeSpans(state.map);
  return { state, enemy: spawn(state, "soldier", 1, [24, 20]) };
}

/**
 * The rock pocket made two tiles thicker, with a one-tile gap in from the
 * west (tiles 19 to 22 of row 20). Two of player 0's idle Sentinels stand in
 * it, so a unit arriving behind them is close enough for an attack-move to
 * pick the enemy but has no route around them. The enemy keeps its huge
 * health until the test clears the gap.
 */
function gapFilledByIdleUnits(): {
  state: GameState;
  enemy: Entity;
  blockers: Entity[];
} {
  const { state, enemy } = rockPocket();
  const { width, terrain } = state.map;
  for (let y = 15; y <= 25; y++)
    for (let x = 19; x <= 29; x++)
      if (Math.max(Math.abs(x - 24), Math.abs(y - 20)) >= 2)
        terrain[y * width + x] = TERRAIN_ROCK;
  for (let x = 19; x <= 22; x++) terrain[20 * width + x] = TERRAIN_OPEN;
  return {
    state,
    enemy,
    blockers: [
      spawn(state, "soldier", 0, [21, 20]),
      spawn(state, "soldier", 0, [20, 20]),
    ],
  };
}

function order(
  state: GameState,
  unit: Entity,
  type: "move" | "attack-move",
  destination: Point,
): void {
  submitCommand(state, {
    type,
    playerId: 0,
    tick: state.tick,
    entityIds: [unit.id],
    destination,
  });
}

/** Steps until the unit is idle; returns the ticks taken, or -1. */
function untilIdle(state: GameState, unit: Entity, limit = 2000): number {
  for (let t = 1; t <= limit; t++) {
    step(state);
    if (unit.order.type === "idle") return t;
  }
  return -1;
}

describe("a target the unit can never reach (#467)", () => {
  for (const kind of ["soldier", "tank"] as const) {
    it(`a ${kind} on attack-move walks past an enemy Gunboat out on the lake`, () => {
      const { state } = lakeWithGunboat();
      const unit = spawn(state, kind, 0, [11, 12]);
      const destination = tileCenter(26, 8);
      order(state, unit, "attack-move", destination);
      // The north-shore route passes within acquisition range of the boat.
      expect(untilIdle(state, unit)).toBeGreaterThan(0);
      expect(
        Math.hypot(unit.x - destination.x, unit.y - destination.y),
      ).toBeLessThan(1500);
    });

    it(`a ${kind} ends its attack order on that Gunboat instead of waiting forever`, () => {
      const { state, boat } = lakeWithGunboat();
      const unit = spawn(state, kind, 0, [11, 12]);
      submitCommand(state, {
        type: "attack",
        playerId: 0,
        tick: state.tick,
        entityIds: [unit.id],
        targetId: boat.id,
      });
      const ticks = untilIdle(state, unit, 100);
      expect(ticks).toBeGreaterThan(0);
      expect(ticks).toBeLessThan(5);
    });
  }

  it("a queued waypoint after the lake still starts", () => {
    const { state } = lakeWithGunboat();
    const unit = spawn(state, "soldier", 0, [11, 12]);
    const second = tileCenter(26, 19);
    order(state, unit, "attack-move", tileCenter(18, 8));
    submitCommand(state, {
      type: "attack-move",
      playerId: 0,
      tick: state.tick,
      entityIds: [unit.id],
      destination: second,
      queued: true,
    });
    expect(untilIdle(state, unit, 3000)).toBeGreaterThan(0);
    expect(Math.hypot(unit.x - second.x, unit.y - second.y)).toBeLessThan(1500);
  });

  it("an attack-moving unit walks past an enemy enclosed by rock", () => {
    const { state } = rockPocket();
    const unit = spawn(state, "soldier", 0, [10, 15]);
    order(state, unit, "attack-move", tileCenter(36, 15));
    expect(untilIdle(state, unit)).toBeGreaterThan(0);
    expect(unit.x).toBeGreaterThan(35_000);
  });

  it("retries the unreachable target only on the 20-tick replan rhythm", () => {
    const { state } = rockPocket();
    const unit = spawn(state, "soldier", 0, [10, 15]);
    order(state, unit, "attack-move", tileCenter(36, 15));
    // A path search assigns a new path array; following a path only shifts it.
    let replans = 0;
    let ticks = 0;
    let path = unit.movement!.path;
    do {
      step(state);
      ticks++;
      if (unit.movement!.path !== path) replans++;
      path = unit.movement!.path;
    } while (unit.order.type !== "idle" && ticks < 2000);
    expect(unit.order.type).toBe("idle");
    // About 30 of the ~300 ticks are spent walking past the pocket. Searching
    // for a way to the enemy on each of them would replan about 35 times.
    expect(replans).toBeLessThanOrEqual(Math.ceil(ticks / 20) + 4);
  });

  it("plays out the same after a save and restore while walking past", () => {
    const { state } = rockPocket();
    const unit = spawn(state, "soldier", 0, [10, 15]);
    order(state, unit, "attack-move", tileCenter(36, 15));
    // The skipped enemy is remembered in the saved path goal.
    for (
      let t = 0;
      t < 1000 && !unit.movement!.pathGoal.includes("|past:");
      t++
    )
      step(state);
    expect(unit.movement!.pathGoal).toContain("|past:");
    const copy = restore(serialize(state));
    for (let t = 0; t < 300; t++) {
      step(state);
      step(copy);
    }
    expect(copy.entities.find((e) => e.id === unit.id)?.order.type).toBe(
      "idle",
    );
    expect(serialize(copy)).toBe(serialize(state));
  });

  for (const type of ["attack", "attack-move"] as const) {
    it(`an ${type} order keeps an enemy that only idle units stand in front of`, () => {
      const { state, enemy, blockers } = gapFilledByIdleUnits();
      const unit = spawn(state, "soldier", 0, [12, 20]);
      if (type === "attack")
        submitCommand(state, {
          type,
          playerId: 0,
          tick: state.tick,
          entityIds: [unit.id],
          targetId: enemy.id,
        });
      else order(state, unit, type, tileCenter(24, 20));
      // Units block the gap, not terrain, so the enemy is not unreachable:
      // the unit keeps its order and pushes up behind them instead of
      // dropping it or walking past. With no path search that ignores units
      // as a fallback, both cases fail here.
      let walkedPast = false;
      for (let t = 0; t < 200; t++) {
        step(state);
        walkedPast ||= unit.movement!.pathGoal.includes("|past:");
      }
      expect(unit.order.type).toBe(type);
      expect(walkedPast).toBe(false);
      expect(Math.hypot(unit.x - enemy.x, unit.y - enemy.y)).toBeLessThan(5000);
      // Once the gap clears, it destroys the enemy.
      const gone = new Set(blockers.map((b) => b.id));
      state.entities = state.entities.filter((e) => !gone.has(e.id));
      enemy.health = enemy.maxHealth = 110;
      for (let t = 0; t < 600 && state.entities.includes(enemy); t++)
        step(state);
      expect(state.entities).not.toContain(enemy);
    });
  }

  it("a plain move on the same route already arrived before the fix", () => {
    const { state } = lakeWithGunboat();
    const unit = spawn(state, "soldier", 0, [11, 12]);
    order(state, unit, "move", tileCenter(26, 8));
    expect(untilIdle(state, unit)).toBeGreaterThan(0);
  });
});
