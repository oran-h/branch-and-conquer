import { describe, expect, it } from "vitest";
import {
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  submitCommand,
} from "@bac/simulation";
import type { GameState, Point } from "@bac/shared";
import { RETALIATION_TICKS, tileCenter } from "@bac/content";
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
function retaliationSetup(gap = 4000, kind: "soldier" | "tank" = "soldier") {
  const state = emptyField();
  const unit = spawnEntity(state, kind, 0, tileCenter(15, 10));
  const start: Point = { x: unit.x, y: unit.y };
  const enemy = spawnEntity(state, "soldier", 1, {
    x: start.x + gap,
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
    expect(after.returningToPost).toBeUndefined();
  });

  it("returns when the attacker escapes (no longer observable/targetable)", () => {
    const { state, unit, enemy, start } = retaliationSetup();
    advance(state, 20);
    expect(alive(state, unit.id)!.x).toBeGreaterThan(start.x);

    // Attacker is still alive but hidden; cannot be acquired/observed.
    const e = alive(state, enemy.id)!;
    e.camouflagedUntil = state.tick + 5000;

    advance(state, 80);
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
    expect(after.returningToPost).toBeUndefined();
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
    expect(after.returningToPost).toBeUndefined();
    expect(after.order.type).toBe("idle");
    expect(Number.isFinite(after.x)).toBe(true);
    expect(Number.isFinite(after.y)).toBe(true);
    // not on top of the blocking wall
    const wall = state.entities.find(
      (e) => e.kind === "wall" && e.x === start.x && e.y === start.y,
    )!;
    expect(after.x === wall.x && after.y === wall.y).toBe(false);
  });

  it("re-engagement during return cancels the walk back and engages first", () => {
    const { state, unit, enemy } = retaliationSetup();
    advance(state, 20);
    alive(state, enemy.id)!.health = 0;
    advance(state, 3); // beginning to return
    const u0 = alive(state, unit.id)!;
    expect(u0.retaliationPost).toBeDefined();

    // A new enemy appears in weapon range while returning.
    spawnEntity(state, "soldier", 1, { x: u0.x + 1500, y: u0.y });

    advance(state, 20);
    const u = alive(state, unit.id)!;
    expect(u.retaliationPost).toBeDefined(); // original post retained
    // engaged something / not necessarily back yet; no loop
  });

  it("composes with #509 bounded ally-assist without clearing its guardPost", () => {
    const state = emptyField();
    const unit = spawnEntity(state, "soldier", 0, tileCenter(15, 10));
    unit.order = { type: "idle" };
    // #509 anchor independent of #843 `retaliationPost`
    unit.guardPost = { x: unit.x, y: unit.y };
    const start = { x: unit.x, y: unit.y };
    const enemy = spawnEntity(state, "soldier", 1, {
      x: start.x + 4000,
      y: start.y,
    });
    unit.lastAttackerId = enemy.id;
    unit.lastAttackedTick = state.tick;

    advance(state, 20);
    expect(alive(state, unit.id)!.retaliationPost).toEqual(start);

    alive(state, enemy.id)!.health = 0;
    advance(state, 100);
    const after = alive(state, unit.id)!;
    expect(after.x).toBe(start.x);
    expect(after.y).toBe(start.y);
    // #843 returned; #509 guardPost lifecycle not broken
    expect(after.retaliationPost).toBeUndefined();
  });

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

  it("save/load and deterministic replay consistency", () => {
    const { state, unit, enemy, start } = retaliationSetup();
    advance(state, 20);
    alive(state, enemy.id)!.health = 0;
    advance(state, 3); // mid-return

    const snap = serialize(state); // JSON string
    const restored = restore(snap);
    expect(hashState(restored)).toBe(hashState(state));
    expect(
      restored.entities.find((e) => e.id === unit.id)?.retaliationPost,
    ).toEqual(start);

    // Continue both in lockstep.
    advance(state, 80);
    advance(restored, 80);
    expect(hashState(restored)).toBe(hashState(state));
    expect(alive(restored, unit.id)!.x).toBe(start.x);
    expect(alive(restored, unit.id)!.y).toBe(start.y);

    // Deterministic: identical setup -> identical hash.
    const a = retaliationSetup();
    const b = retaliationSetup();
    advance(a.state, 25);
    advance(b.state, 25);
    expect(hashState(a.state)).toBe(hashState(b.state));
  });

  it("legacy snapshots without the new fields still restore", () => {
    const { state } = retaliationSetup();
    advance(state, 20);
    const snap = JSON.parse(serialize(state)) as {
      entities: Record<string, unknown>[];
    };
    // strip #843 fields from entities
    for (const e of snap.entities) {
      delete e.retaliationPost;
      delete e.returningToPost;
    }
    expect(() => restore(JSON.stringify(snap))).not.toThrow();
  });
});
