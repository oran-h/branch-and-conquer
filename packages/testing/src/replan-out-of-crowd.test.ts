import { describe, expect, it } from "vitest";
import { tileCenter, findBridgeSpans } from "@bac/content";
import {
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  submitCommand,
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

// Regression scenarios for #409: a unit pushed back into a row of idle units
// replanned around units from its own tile, which the row also occupies, so
// every new path led one step straight back into the row and it never arrived.

/** Ticks after which a unit that walks around the row has long arrived. */
const ENOUGH_TICKS = 600;

/**
 * A tile of the scenario for `owner`. The second player's scenario is the
 * half-turn mirror of the first player's, like the battlefield itself, so
 * both sides are held to the same rule (#343).
 */
function at(state: GameState, owner: PlayerId, x: number, y: number) {
  return owner === 0
    ? tileCenter(x, y)
    : tileCenter(state.map.width - 1 - x, state.map.height - 1 - y);
}

/**
 * Only the two headquarters, on open, level ground around both sides'
 * scenarios, so the tests pin the replan and not one battlefield's art.
 */
function emptyMatch(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const { map } = state;
  for (let y = 4; y <= 30; y++)
    for (let x = 4; x <= 30; x++)
      for (const index of [
        y * map.width + x,
        (map.height - 1 - y) * map.width + (map.width - 1 - x),
      ]) {
        map.terrain[index] = 0;
        if (map.elevation) map.elevation[index] = 0;
      }
  // The staged terrain decides which bridges exist (#594).
  state.bridges = findBridgeSpans(state.map);
  for (const hq of state.entities) hq.health = hq.maxHealth = 1_000_000;
  return state;
}

/** An idle unit of `owner` at `point` (a new Harvester would start harvesting). */
function spawnIdle(
  state: GameState,
  kind: UnitKind,
  owner: PlayerId,
  point: Point,
): Entity {
  const unit = spawnEntity(state, kind, owner, point);
  unit.order = { type: "idle" };
  // Nobody dies: an armed row would otherwise shoot the mover.
  unit.health = unit.maxHealth = 1_000_000_000;
  return unit;
}

/**
 * The reported scenario: seven idle enemy units in a row on tiles (13..19,
 * 10), the mover two tiles behind the middle of the row, sent straight
 * across it to (16, 8). The tiles are its owner's (mirrored for Red).
 */
function acrossTheRow(
  moverKind: UnitKind,
  rowKind: UnitKind,
  owner: PlayerId = 0,
): { state: GameState; mover: Entity } {
  const state = emptyMatch();
  const enemy: PlayerId = owner === 0 ? 1 : 0;
  // Every tile is on the mover's side, the enemy row's included.
  for (let x = 13; x <= 19; x++)
    spawnIdle(state, rowKind, enemy, at(state, owner, x, 10));
  const mover = spawnIdle(state, moverKind, owner, at(state, owner, 16, 12));
  expect(
    submitCommand(state, {
      type: "move",
      playerId: owner,
      tick: state.tick,
      entityIds: [mover.id],
      destination: at(state, owner, 16, 8),
    }).ok,
  ).toBe(true);
  return { state, mover };
}

/** The tick on which `mover` ends its move order, or -1 if it never does. */
function arrivalTick(state: GameState, mover: Entity, ticks: number): number {
  for (let i = 0; i < ticks; i++) {
    advance(state, 1);
    if (mover.order.type !== "move") return state.tick;
  }
  return -1;
}

describe("replanning out of a row of idle units (#409)", () => {
  it.each<[PlayerId, string]>([
    [0, "Blue"],
    [1, "Red"],
  ])(
    "walks a Tank around a row of idle enemy Harvesters instead of back into it (%s, %s)",
    (owner) => {
      const { state, mover } = acrossTheRow("tank", "harvester", owner);
      expect(arrivalTick(state, mover, ENOUGH_TICKS)).toBeGreaterThan(0);
      expect(mover.order.type).toBe("idle");
      // It went around the row: it now stands on the far side of it.
      const destination = at(state, owner, 16, 8);
      expect(Math.floor(mover.y / TILE)).toBe(Math.floor(destination.y / TILE));
    },
  );

  it("frees both sides the same way: the Red run is the Blue run's mirror", () => {
    const blue = acrossTheRow("tank", "harvester", 0);
    const red = acrossTheRow("tank", "harvester", 1);
    const { width, height } = blue.state.map;
    for (let i = 0; i < ENOUGH_TICKS; i++) {
      advance(blue.state, 1);
      advance(red.state, 1);
      expect([width * TILE - red.mover.x, height * TILE - red.mover.y]).toEqual(
        [blue.mover.x, blue.mover.y],
      );
    }
  });

  it.each<[UnitKind, UnitKind]>([
    ["soldier", "harvester"],
    ["soldier", "soldier"],
    ["tank", "soldier"],
  ])(
    "still lets a %s arrive across a row of idle %s units",
    (moverKind, rowKind) => {
      const { state, mover } = acrossTheRow(moverKind, rowKind);
      expect(arrivalTick(state, mover, ENOUGH_TICKS)).toBeGreaterThan(0);
    },
  );

  it("continues identically from a snapshot taken while the Tank is blocked", () => {
    const { state, mover } = acrossTheRow("tank", "harvester");
    // Blocked against the row, just before its first replan around units.
    advance(state, 40);
    expect(mover.order.type).toBe("move");
    expect(mover.movement!.blockedTicks).toBeGreaterThan(0);
    const copy = restore(serialize(state));
    advance(state, ENOUGH_TICKS);
    advance(copy, ENOUGH_TICKS);
    expect(hashState(copy)).toBe(hashState(state));
  });
});
