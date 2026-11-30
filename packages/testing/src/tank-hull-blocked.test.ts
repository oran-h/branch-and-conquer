import { describe, expect, it } from "vitest";
import { DEFINITIONS, tileCenter } from "@bac/content";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import { armorArc, createGame, spawnEntity, step } from "@bac/simulation";

// A Tank's chassis heading (#633) follows its forward steps only. A sidestep
// or backoff in traffic moves the Tank but must not turn its chassis, or a
// Tank yielding head-on would show its rear armor to what it was facing.

const OWNERS = [0, 1] as const;
const other = (owner: PlayerId): PlayerId => (owner === 0 ? 1 : 0);

/** Only both headquarters on open, flat, explored ground. */
function field(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  // No strongpoints (#632) either: one stands on the second player's row,
  // and a straight route (#288) heads diagonally around it from the start.
  state.garrisons = [];
  state.map.terrain.fill(0);
  state.map.elevation?.fill(0);
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  return state;
}

/** Two Tank radii: the closest two Tanks may stand. */
const CONTACT = 2 * DEFINITIONS.tank.radius;

/**
 * A Tank of `owner` heading along the row: east for the first player, west
 * (the mirrored way) for the second. Its chassis and facing start pointing
 * the way it heads.
 */
function headingTank(state: GameState, owner: PlayerId) {
  const dir = owner === 0 ? 1 : -1;
  const start = owner === 0 ? tileCenter(30, 20) : tileCenter(50, 40);
  const tank = spawnEntity(state, "tank", owner, start);
  const heading = owner === 0 ? 0 : Math.PI;
  tank.facing = heading;
  tank.hullFacing = heading;
  tank.order = {
    type: "move",
    destination: { x: start.x + dir * 12_000, y: start.y },
  };
  return { tank, dir, start, heading };
}

/** An idle friendly Tank standing at (x, y). */
function blocker(state: GameState, owner: PlayerId, x: number, y: number) {
  const e = spawnEntity(state, "tank", owner, { x, y });
  e.order = { type: "idle" };
  return e;
}

/** Steps until `tank` first moves; returns its displacement on that tick. */
function firstStep(state: GameState, tank: Entity) {
  for (let i = 0; i < 10; i++) {
    const before = { x: tank.x, y: tank.y };
    const hullBefore = tank.hullFacing;
    step(state);
    if (tank.x !== before.x || tank.y !== before.y)
      return { dx: tank.x - before.x, dy: tank.y - before.y, hullBefore };
  }
  throw new Error("the Tank never moved");
}

describe("a Tank's chassis in traffic (#633)", () => {
  it.each(OWNERS)(
    "keeps its heading when it sidesteps a Tank blocking its way (owner %i)",
    (owner) => {
      const state = field();
      const { tank, dir, start, heading } = headingTank(state, owner);
      blocker(state, owner, start.x + dir * CONTACT, start.y);
      const moved = firstStep(state, tank);
      // A sidestep: straight across the heading, not along it.
      expect(moved.dx).toBe(0);
      expect(moved.dy).not.toBe(0);
      expect(Math.abs(Math.sin(tank.facing))).toBeCloseTo(1, 5);
      expect(moved.hullBefore).toBe(heading);
      expect(tank.hullFacing).toBe(heading);
    },
  );

  it.each(OWNERS)(
    "keeps its heading when it backs off, walled in ahead and on both sides (owner %i)",
    (owner) => {
      const state = field();
      const { tank, dir, start, heading } = headingTank(state, owner);
      blocker(state, owner, start.x + dir * CONTACT, start.y);
      blocker(state, owner, start.x, start.y + CONTACT);
      blocker(state, owner, start.x, start.y - CONTACT);
      const moved = firstStep(state, tank);
      // A backoff: straight back against the heading.
      expect(Math.sign(moved.dx)).toBe(-dir);
      expect(moved.dy).toBe(0);
      expect(tank.hullFacing).toBe(heading);
    },
  );

  it.each(OWNERS)(
    "still turns with an ordinary unblocked step (owner %i)",
    (owner) => {
      const state = field();
      const tank = spawnEntity(
        state,
        "tank",
        owner,
        owner === 0 ? tileCenter(30, 20) : tileCenter(50, 40),
      );
      tank.facing = 0;
      tank.hullFacing = 0;
      // Due south (+y) for the first player, due north for the second.
      const dir = owner === 0 ? 1 : -1;
      tank.order = {
        type: "move",
        destination: { x: tank.x, y: tank.y + dir * 8000 },
      };
      const moved = firstStep(state, tank);
      expect(Math.sign(moved.dy)).toBe(dir);
      expect(tank.hullFacing).toBe(Math.atan2(moved.dy, moved.dx));
      expect(tank.hullFacing).toBe(tank.facing);
    },
  );

  it.each(OWNERS)(
    "keeps its front armor toward an enemy ahead while it backs off (owner %i)",
    (owner) => {
      const state = field();
      const { tank, dir, start } = headingTank(state, owner);
      blocker(state, owner, start.x + dir * CONTACT, start.y);
      blocker(state, owner, start.x, start.y + CONTACT);
      blocker(state, owner, start.x, start.y - CONTACT);
      const enemy = spawnEntity(state, "tank", other(owner), {
        x: start.x + dir * 5000,
        y: start.y,
      });
      enemy.order = { type: "idle" };
      expect(armorArc(tank, enemy)).toBe("front");
      const moved = firstStep(state, tank);
      expect(Math.sign(moved.dx)).toBe(-dir);
      expect(armorArc(tank, enemy)).toBe("front");
    },
  );
});
