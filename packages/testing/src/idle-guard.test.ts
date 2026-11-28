import { describe, expect, it } from "vitest";
import { DEFINITIONS, tileCenter } from "@bac/content";
import { TILE, type Entity, type GameState, type PlayerId } from "@bac/shared";
import {
  IDLE_GUARD_LEASH,
  createGame,
  distance,
  hashState,
  other,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
} from "@bac/simulation";
import { exploreAll } from "./explore";

function advance(state: GameState, ticks: number): void {
  for (let i = 0; i < ticks; i++) step(state);
}

function emptyField(explore = true): GameState {
  const base = createGame(2026, "alpine-spring", "skirmish", "normal");
  const state = explore ? exploreAll(base) : base;
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

const idle = (e: Entity): Entity => {
  e.order = { type: "idle" };
  return e;
};

/** Stages a front ally under fire and a rear idle ally 1.5 tiles behind it (outside weapon range). */
function stageAssist(state: GameState, owner: PlayerId) {
  const enemyOwner = other(owner);
  const dir = owner === 0 ? 1 : -1;
  const origin = tileCenter(20, 20);
  const range = DEFINITIONS.soldier.weapon!.range;

  const front = idle(spawnEntity(state, "soldier", owner, origin));
  const rearPost = {
    x: origin.x - dir * Math.round(1.5 * TILE),
    y: origin.y,
  };
  const rear = idle(spawnEntity(state, "soldier", owner, rearPost));
  const attacker = idle(
    spawnEntity(state, "soldier", enemyOwner, {
      x: origin.x + dir * (range - 200),
      y: origin.y,
    }),
  );
  return { front, rear, rearPost, attacker, dir, enemyOwner };
}

describe("Idle combat unit bounded ally-assist (#509)", () => {
  it.each([0, 1] as const)(
    "idle ally 1.5 tiles behind a friendly unit under fire steps up and engages the attacker (owner %i)",
    (owner: PlayerId) => {
      const state = emptyField();
      const { front, rear, attacker } = stageAssist(state, owner);

      advance(state, 40);

      const rearShots = state.events.filter(
        (e) => e.type === "shot" && e.entityId === rear.id,
      );
      expect(rearShots.length).toBeGreaterThan(0);
      expect(front.health).toBeGreaterThan(0);
      expect(attacker.health).toBeLessThan(attacker.maxHealth);
    },
  );

  it.each([0, 1] as const)(
    "lone idle unit with no ally under fire holds position (owner %i)",
    (owner: PlayerId) => {
      const state = emptyField();
      const enemyOwner = other(owner);
      const dir = owner === 0 ? 1 : -1;
      const post = tileCenter(20, 20);
      const range = DEFINITIONS.soldier.weapon!.range;

      const lone = idle(spawnEntity(state, "soldier", owner, post));
      idle(
        spawnEntity(state, "soldier", enemyOwner, {
          x: post.x + dir * (range + Math.round(1.5 * TILE)),
          y: post.y,
        }),
      );

      advance(state, 30);

      expect(lone.guardPost).toBeUndefined();
      expect(distance(lone, post)).toBe(0);
    },
  );

  it.each([0, 1] as const)(
    "breaks off and returns to guardPost when the attacker retreats beyond the leash (owner %i)",
    (owner: PlayerId) => {
      const state = emptyField();
      const { rear, rearPost, attacker, dir, enemyOwner } = stageAssist(
        state,
        owner,
      );

      // Attacker fires at front ally; rear steps out and records guardPost.
      advance(state, 6);
      expect(rear.guardPost).toEqual(rearPost);
      expect(distance(rear, rearPost)).toBeGreaterThan(0);

      // Attacker retreats 12 tiles away across explored ground.
      expect(
        submitCommand(state, {
          type: "move",
          playerId: enemyOwner,
          tick: state.tick,
          entityIds: [attacker.id],
          destination: { x: rearPost.x + dir * 12 * TILE, y: rearPost.y },
        }),
      ).toEqual({ ok: true });

      advance(state, 120);

      expect(distance(rear, rearPost)).toBeLessThanOrEqual(TILE);
      expect(rear.guardPost).toBeUndefined();
      expect(distance(rear, attacker)).toBeGreaterThan(IDLE_GUARD_LEASH * 2);
    },
  );

  it.each([0, 1] as const)(
    "entrenched idle ally stays in its trench instead of stepping out (owner %i)",
    (owner: PlayerId) => {
      const state = emptyField();
      const { rear, rearPost } = stageAssist(state, owner);
      const t = tileOf(rearPost);
      state.trenches.push({ owner, tileX: t.tileX, tileY: t.tileY });

      advance(state, 30);

      expect(rear.guardPost).toBeUndefined();
      expect(distance(rear, rearPost)).toBe(0);
    },
  );

  it.each([0, 1] as const)(
    "explicit move order clears guardPost and is never overridden (owner %i)",
    (owner: PlayerId) => {
      const state = emptyField();
      const { rear, rearPost } = stageAssist(state, owner);

      advance(state, 6);
      expect(rear.guardPost).toEqual(rearPost);

      const retreatTo = tileCenter(12, 20);
      expect(
        submitCommand(state, {
          type: "move",
          playerId: owner,
          tick: state.tick,
          entityIds: [rear.id],
          destination: retreatTo,
        }),
      ).toEqual({ ok: true });
      step(state);
      expect(rear.guardPost).toBeUndefined();
      expect(rear.order.type).toBe("move");
    },
  );

  it.each([0, 1] as const)(
    "continues identically from a snapshot taken mid-assist and rejects invalid guardPost (owner %i)",
    (owner: PlayerId) => {
      const setup = () => {
        const s = emptyField();
        stageAssist(s, owner);
        return s;
      };

      const continuous = setup();
      advance(continuous, 80);

      const split = setup();
      advance(split, 6);
      const restored = restore(serialize(split));
      advance(restored, 74);

      expect(hashState(restored)).toBe(hashState(continuous));

      const bad = JSON.parse(serialize(split));
      const u = bad.entities.find((e: Entity) => e.guardPost !== undefined);
      expect(u).toBeDefined();
      u.guardPost = { x: -100, y: 500 };
      expect(() => restore(JSON.stringify(bad))).toThrow(
        "Unsupported or invalid snapshot",
      );
    },
  );

  it.each([0, 1] as const)(
    "prioritizes self-retaliation (#273) over nearby-ally assist (#509) when both apply (owner %i)",
    (owner: PlayerId) => {
      const state = emptyField();
      const { rear, rearPost, attacker, dir, enemyOwner } = stageAssist(
        state,
        owner,
      );
      // A longer-ranged enemy Tank behind `rear` shoots `rear` from beyond
      // Sentinel range (3000 + tank radius 300 = 3300) while `attacker` shoots
      // `front` ahead.
      const selfAttacker = idle(
        spawnEntity(state, "tank", enemyOwner, {
          x: rearPost.x - dir * Math.round(3.5 * TILE),
          y: rearPost.y,
        }),
      );
      const startDistToSelf = distance(rear, selfAttacker);
      const startDistToAllyAttacker = distance(rear, attacker);

      advance(state, 10);

      expect(rear.lastAttackerId).toBe(selfAttacker.id);
      expect(rear.guardPost).toBeUndefined();
      expect(distance(rear, selfAttacker)).toBeLessThan(startDistToSelf);
      expect(distance(rear, attacker)).toBeGreaterThan(startDistToAllyAttacker);
    },
  );

  it.each([0, 1] as const)(
    "reuses autoAcquirable so an idle ground unit does not step out against an Aircraft attacking a nearby ally (owner %i)",
    (owner: PlayerId) => {
      const state = emptyField();
      const enemyOwner = other(owner);
      const dir = owner === 0 ? 1 : -1;
      const origin = tileCenter(20, 20);
      const rearPost = {
        x: origin.x - dir * Math.round(1.5 * TILE),
        y: origin.y,
      };

      idle(spawnEntity(state, "soldier", owner, origin));
      const rear = idle(spawnEntity(state, "soldier", owner, rearPost));
      const flyer = idle(
        spawnEntity(state, "aircraft", enemyOwner, {
          x: origin.x + dir * (DEFINITIONS.aircraft.weapon!.range - 200),
          y: origin.y,
        }),
      );

      advance(state, 30);

      const flyerShots = state.events.filter(
        (e) => e.type === "shot" && e.entityId === flyer.id,
      );
      expect(flyerShots.length).toBeGreaterThan(0);
      expect(rear.guardPost).toBeUndefined();
      expect(distance(rear, rearPost)).toBe(0);
    },
  );
});
