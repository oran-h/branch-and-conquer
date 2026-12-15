import { describe, expect, it } from "vitest";
import {
  createGame,
  distance,
  hashState,
  restore,
  serialize,
  spawnEntity,
  submitCommand,
} from "@bac/simulation";
import { TILE, type GameState, type PlayerId, type Point } from "@bac/shared";
import { DEFINITIONS, RETALIATION_TICKS, tileCenter } from "@bac/content";
import { advance } from "./index";
import { exploreAll } from "./explore";

/** Headquarters only, map explored: isolate retaliation, not scouting. */
function emptyField(): GameState {
  const state = createGame(1);
  exploreAll(state);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

const alive = (state: GameState, id: number) =>
  state.entities.find((e) => e.id === id);

/** An idle combat unit `unit`, a start tile, and an observed enemy `gap` away. */
function retaliationSetup(owner: PlayerId = 0) {
  const state = emptyField();
  const unit = spawnEntity(state, "soldier", owner, tileCenter(15, 10));
  const start: Point = { x: unit.x, y: unit.y };
  const enemy = spawnEntity(state, "soldier", owner === 0 ? 1 : 0, {
    x: start.x + 4000,
    y: start.y,
  });
  unit.order = { type: "idle" };
  unit.lastAttackerId = enemy.id;
  unit.lastAttackedTick = state.tick;
  return { state, unit, enemy, start };
}

describe("return to post after retaliation (#843)", () => {
  it("an idle combat unit pulled off its post returns to its original tile when the attacker dies", () => {
    const { state, unit, enemy, start } = retaliationSetup();

    advance(state, 20);
    const chasing = alive(state, unit.id)!;
    expect(chasing.x).toBeGreaterThan(start.x); // retaliation pulled it off
    expect(chasing.retaliationPost).toEqual(start);

    alive(state, enemy.id)!.health = 0; // attacker dies

    advance(state, 80);
    const after = alive(state, unit.id)!;
    expect(after.x).toBe(start.x);
    expect(after.y).toBe(start.y);
    expect(after.order.type).toBe("idle");
    expect(after.retaliationPost).toBeUndefined();
  });

  it("returns when the attacker escapes (no longer observable/targetable)", () => {
    const { state, unit, enemy, start } = retaliationSetup();
    advance(state, 20);
    expect(alive(state, unit.id)!.x).toBeGreaterThan(start.x);

    // The attacker leaves under camouflage. Moving prevents it from
    // firing and revealing itself again while the Sentinel is returning.
    enemy.camouflagedUntil = state.tick + 5000;
    expect(
      submitCommand(state, {
        type: "move",
        playerId: enemy.owner,
        tick: state.tick,
        entityIds: [enemy.id],
        destination: { x: enemy.x + 4000, y: enemy.y },
      }).ok,
    ).toBe(true);
    advance(state, 80);
    expect(enemy.health).toBeGreaterThan(0);
    const after = alive(state, unit.id)!;
    expect(after.x).toBe(start.x);
    expect(after.y).toBe(start.y);
    expect(after.retaliationPost).toBeUndefined();
  });

  it("returns when retaliation expires (RETALIATION_TICKS)", () => {
    const { state, unit, enemy, start } = retaliationSetup();
    unit.maxHealth = 1_000_000; // survive any incidental contact
    unit.health = 1_000_000;
    // attacker never shoots (outside its range); let memory expire
    advance(state, 20);
    expect(alive(state, unit.id)!.x).toBeGreaterThan(start.x);
    expect(alive(state, enemy.id)!.health).toBeGreaterThan(0);

    advance(state, RETALIATION_TICKS + 100);
    const after = alive(state, unit.id)!;
    expect(after.x).toBe(start.x);
    expect(after.y).toBe(start.y);
    expect(after.retaliationPost).toBeUndefined();
  });

  it("an aircraft can fly back to its exact post above terrain", () => {
    const state = emptyField();
    const post = { x: 15537, y: 10500 };
    const unit = spawnEntity(state, "aircraft", 0, post);
    const attacker = spawnEntity(state, "turret", 1, { x: 19900, y: post.y });
    unit.lastAttackerId = attacker.id;
    unit.lastAttackedTick = state.tick;

    advance(state, 5);
    expect(unit.x).toBeGreaterThan(post.x);
    expect(unit.retaliationPost).toEqual(post);

    attacker.health = 0;
    advance(state, 15);
    expect(unit).toMatchObject(post);
    expect(unit.retaliationPost).toBeUndefined();
  });

  it("a player order during retaliation cancels return-to-post and is honored", () => {
    const { state, unit, enemy, start } = retaliationSetup();
    advance(state, 20);
    expect(alive(state, unit.id)!.retaliationPost).toBeDefined();

    const ordered = submitCommand(state, {
      type: "move",
      playerId: unit.owner,
      tick: state.tick,
      entityIds: [unit.id],
      destination: { x: start.x, y: start.y - 4000 },
    });
    expect(ordered.ok).toBe(true);

    const e = alive(state, enemy.id);
    if (e) e.health = 0;

    advance(state, 80);
    const after = alive(state, unit.id)!;
    // not forced back to `start`; player's move wins
    expect(after.retaliationPost).toBeUndefined();
    expect(after.lastAttackerId).toBeNull();
    expect(after.x === start.x && after.y === start.y).toBe(false);
  });

  it("a player Stop order during return cancels automatic return", () => {
    const { state, unit, enemy, start } = retaliationSetup();
    advance(state, 20);
    alive(state, enemy.id)!.health = 0;
    advance(state, 3); // partway back
    const at = { x: alive(state, unit.id)!.x, y: alive(state, unit.id)!.y };

    expect(
      submitCommand(state, {
        type: "stop",
        playerId: unit.owner,
        tick: state.tick,
        entityIds: [unit.id],
      }).ok,
    ).toBe(true);

    advance(state, 60);
    const after = alive(state, unit.id)!;
    expect(after.retaliationPost).toBeUndefined();
    expect(after.x).toBe(at.x); // stays where ordered; not dragged to `start`
    expect(after.x === start.x && after.y === start.y).toBe(false);
  });

  it("inaccessible original position falls back without stalling or looping", () => {
    const { state, unit, enemy, start } = retaliationSetup();
    advance(state, 20);
    alive(state, enemy.id)!.health = 0;

    // Original tile becomes blocked by a structure placed there.
    spawnEntity(state, "wall", unit.owner, start);

    advance(state, 800);
    const after = alive(state, unit.id)!;
    expect(after.retaliationPost).toBeUndefined(); // cleared (fallback)
    expect(after.order.type).toBe("idle");
    expect(Number.isFinite(after.x)).toBe(true);
    expect(Number.isFinite(after.y)).toBe(true);
    // not on top of the blocking wall
    const wall = state.entities.find(
      (e) => e.kind === "wall" && e.x === start.x && e.y === start.y,
    )!;
    expect(after.x === wall.x && after.y === wall.y).toBe(false);
  });

  it.each([0, 1] as const)(
    "never overlaps a friendly Sentinel 300 units from the post (owner %i)",
    (owner) => {
      const { state, unit, enemy, start } = retaliationSetup(owner);
      advance(state, 20);
      expect(unit.x).toBeGreaterThan(start.x);
      enemy.health = 0;
      const heldAt = { x: start.x - 300, y: start.y };
      const blocker = spawnEntity(state, "soldier", owner, heldAt);
      blocker.order = { type: "hold-position" };

      const spacing = 2 * DEFINITIONS.soldier.radius;
      for (let tick = 0; tick < 80; tick++) {
        advance(state, 1);
        expect(distance(unit, blocker)).toBeGreaterThanOrEqual(spacing);
      }
      expect(blocker).toMatchObject(heldAt);
    },
  );

  it.each([0, 1] as const)(
    "abandons the return at an occupied post despite replanning (owner %i)",
    (owner) => {
      const { state, unit, enemy, start } = retaliationSetup(owner);
      advance(state, 20);
      expect(unit.retaliationPost).toEqual(start);
      enemy.health = 0;
      const heldAt = { x: start.x - 100, y: start.y };
      const blocker = spawnEntity(state, "soldier", owner, heldAt);
      blocker.order = { type: "hold-position" };

      advance(state, 599);
      expect(unit.retaliationPost).toEqual({ ...start, returnTicks: 599 });
      const restored = restore(serialize(state));

      advance(restored, 1);
      advance(state, 1);
      expect(hashState(restored)).toBe(hashState(state));
      expect(unit.retaliationPost).toBeUndefined();
      expect(unit.order.type).toBe("idle");
      expect(distance(unit, blocker)).toBeGreaterThanOrEqual(
        2 * DEFINITIONS.soldier.radius,
      );
      expect(blocker).toMatchObject(heldAt);
      const stopped = { x: unit.x, y: unit.y };
      advance(state, 400);
      expect(unit).toMatchObject(stopped);
    },
  );

  it("fires instead of returning while a new enemy is in range", () => {
    const { state, unit, enemy, start } = retaliationSetup();
    advance(state, 20);
    enemy.health = 0;
    advance(state, 3);
    const returningFrom = { x: unit.x, y: unit.y };
    expect(unit.retaliationPost).toEqual({ ...start, returnTicks: 3 });

    const newEnemy = spawnEntity(state, "soldier", enemy.owner, {
      x: unit.x + 1500,
      y: unit.y,
    });
    newEnemy.order = { type: "hold-position" };
    unit.weapon!.nextAttack = state.tick;
    advance(state, 1);

    expect(newEnemy.health).toBeLessThan(newEnemy.maxHealth);
    expect(unit).toMatchObject(returningFrom);
    expect(unit.retaliationPost).toEqual({ ...start, returnTicks: 3 });

    newEnemy.health = 0;
    advance(state, 80);
    expect(unit).toMatchObject(start);
    expect(unit.retaliationPost).toBeUndefined();
  });

  it.each([0, 1] as const)(
    "stays at its original post after assisting an ally mid-return (owner %i)",
    (owner) => {
      const { state, unit, enemy, start } = retaliationSetup(owner);
      advance(state, 20);
      enemy.health = 0;
      advance(state, 3);

      const ally = spawnEntity(state, "soldier", unit.owner, {
        x: unit.x + 2500,
        y: unit.y,
      });
      ally.order = { type: "hold-position" };
      const attacker = spawnEntity(state, "soldier", enemy.owner, {
        x: unit.x + 4400,
        y: unit.y,
      });
      attacker.order = { type: "hold-position" };
      advance(state, 1);
      expect(ally.health).toBeLessThan(ally.maxHealth);
      const interruptedAt = unit.x;

      advance(state, 1);
      expect(unit.x).toBeGreaterThan(interruptedAt);
      expect(unit.retaliationPost).toEqual({ ...start, returnTicks: 4 });

      const restored = restore(serialize(state));
      attacker.health = 0;
      alive(restored, attacker.id)!.health = 0;
      for (let tick = 0; tick < 40 && unit.retaliationPost; tick++) {
        advance(state, 1);
        advance(restored, 1);
      }
      expect(unit.retaliationPost).toBeUndefined();
      expect(unit).toMatchObject(start);

      // A stale assist anchor would send the unit back out on the next tick.
      for (let tick = 0; tick < 40; tick++) {
        advance(state, 1);
        advance(restored, 1);
        expect(unit).toMatchObject(start);
      }
      expect(unit.order.type).toBe("idle");
      expect(hashState(restored)).toBe(hashState(state));
    },
  );

  it("hold-position is unchanged: it never chases and gains no retaliationPost", () => {
    const { state, unit, start } = retaliationSetup();
    expect(
      submitCommand(state, {
        type: "hold-position",
        playerId: unit.owner,
        tick: state.tick,
        entityIds: [unit.id],
      }).ok,
    ).toBe(true);
    unit.lastAttackerId = null; // hold-position clears memory
    advance(state, 60);
    const after = alive(state, unit.id)!;
    expect(after.order.type).toBe("hold-position");
    expect(after.x).toBe(start.x);
    expect(after.y).toBe(start.y);
    expect(after.retaliationPost).toBeUndefined();
  });

  it("patrol and attack-move are unchanged and get no return-to-post", () => {
    // patrol
    {
      const { state, unit, enemy } = retaliationSetup();
      expect(
        submitCommand(state, {
          type: "patrol",
          playerId: unit.owner,
          tick: state.tick,
          entityIds: [unit.id],
          destination: { x: unit.x + 4000, y: unit.y },
        }).ok,
      ).toBe(true);
      unit.lastAttackerId = enemy.id;
      unit.lastAttackedTick = state.tick;
      advance(state, 30);
      const after = alive(state, unit.id)!;
      expect(after.order.type).toBe("patrol");
      expect(after.retaliationPost).toBeUndefined(); // only idle gets #843
      if (alive(state, enemy.id)) alive(state, enemy.id)!.health = 0;
    }
    // attack-move
    {
      const { state, unit, enemy } = retaliationSetup();
      expect(
        submitCommand(state, {
          type: "attack-move",
          playerId: unit.owner,
          tick: state.tick,
          entityIds: [unit.id],
          destination: { x: unit.x + 8000, y: unit.y },
        }).ok,
      ).toBe(true);
      unit.lastAttackerId = enemy.id;
      unit.lastAttackedTick = state.tick;
      advance(state, 30);
      const after = alive(state, unit.id)!;
      expect(after.order.type).toBe("attack-move");
      expect(after.retaliationPost).toBeUndefined();
    }
  });

  it("continues through snapshots taken during chase and exact return", () => {
    const { state, unit, enemy } = retaliationSetup();
    unit.x -= 23;
    unit.y += 17;
    const post = { x: unit.x, y: unit.y };
    advance(state, 20);
    const chased = restore(serialize(state));
    expect(hashState(chased)).toBe(hashState(state));

    enemy.health = 0;
    alive(chased, enemy.id)!.health = 0;
    advance(state, 3);
    advance(chased, 3);
    expect(hashState(chased)).toBe(hashState(state));

    const returning = restore(serialize(state));
    expect(alive(returning, unit.id)!.retaliationPost).toEqual({
      ...post,
      returnTicks: 3,
    });
    for (let tick = 0; tick < 30; tick++) {
      advance(returning, 1);
      advance(state, 1);
      expect(hashState(returning)).toBe(hashState(state));
    }
    expect(unit).toMatchObject(post);
    expect(unit.retaliationPost).toBeUndefined();
  });

  it("restores snapshots without a retaliation post", () => {
    const { state } = retaliationSetup();
    expect(hashState(restore(serialize(state)))).toBe(hashState(state));
  });

  it.each([
    { x: -1, y: 0 },
    { x: 1.5, y: 0 },
    { x: 0, y: 0, returnTicks: -1 },
    { x: 0, y: 0, returnTicks: 600 },
    { x: 0, y: 0, returnTicks: "10" },
    null,
  ])("rejects an invalid retaliation post (%j)", (post) => {
    const { state, unit } = retaliationSetup();
    Object.assign(unit, { retaliationPost: post });
    expect(() => restore(serialize(state))).toThrow(
      "Invalid retaliation post in snapshot",
    );
  });

  it("rejects a retaliation post outside the map or on a unit under orders", () => {
    const { state, unit } = retaliationSetup();
    unit.retaliationPost = { x: state.map.width * TILE, y: 0 };
    expect(() => restore(serialize(state))).toThrow(
      "Invalid retaliation post in snapshot",
    );
    unit.retaliationPost = { x: unit.x, y: unit.y };
    unit.order = { type: "hold-position" };
    expect(() => restore(serialize(state))).toThrow(
      "Invalid retaliation post in snapshot",
    );
  });
});
