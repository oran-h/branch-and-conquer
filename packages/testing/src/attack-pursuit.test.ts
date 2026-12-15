import { describe, expect, it } from "vitest";
import { DEFINITIONS, tileCenter } from "@bac/content";
import { TILE, type Entity, type GameState, type PlayerId } from "@bac/shared";
import { createGame, spawnEntity, step, submitCommand } from "@bac/simulation";

/**
 * #905: after #473, Attack treated navigate()'s soft empty-path wait
 * ("unreachable" on non-replan ticks) like a hard no-route and cancelled
 * pursuit while the target was still observed and pathable.
 */

function bare(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.map.terrain.fill(0);
  if (state.map.elevation) state.map.elevation.fill(0);
  state.explored[0]!.fill(1);
  state.explored[1]!.fill(1);
  return state;
}

function spawnIdle(
  state: GameState,
  owner: PlayerId,
  [x, y]: [number, number],
): Entity {
  const unit = spawnEntity(state, "soldier", owner, tileCenter(x, y));
  unit.order = { type: "idle" };
  unit.weapon!.nextAttack = 1e9;
  unit.health = unit.maxHealth = 1e9;
  return unit;
}

function fireKey(target: Entity): string {
  return `fire:${target.id}:${Math.floor(target.x / TILE)},${Math.floor(target.y / TILE)}`;
}

describe("explicit Attack pursuit across soft unreachable wait (#905)", () => {
  for (const owner of [0, 1] as const) {
    const enemy = (1 - owner) as PlayerId;

    it(`keeps Attack while waiting to replan an empty area path (owner ${owner})`, () => {
      const state = bare();
      const attacker = spawnIdle(state, owner, [10, 10]);
      const prey = spawnIdle(state, enemy, [14, 10]);
      step(state);
      expect(
        submitCommand(state, {
          type: "attack",
          playerId: owner,
          tick: state.tick,
          entityIds: [attacker.id],
          targetId: prey.id,
        }).ok,
      ).toBe(true);

      // First combat tick plans into weapon range (prey starts 4 tiles away).
      step(state);
      expect(attacker.order).toEqual({ type: "attack", targetId: prey.id });
      expect(attacker.movement?.pathGoal).toBe(fireKey(prey));
      expect(attacker.movement!.path.length).toBeGreaterThan(0);

      // Empty path + same fire key is the soft wait: before the fix,
      // non-replan ticks returned "unreachable" and cancelled Attack.
      attacker.movement!.path = [];
      while ((state.tick + 1 + attacker.id) % 20 === 0) {
        step(state);
        expect(attacker.order).toEqual({ type: "attack", targetId: prey.id });
        attacker.movement!.path = [];
        attacker.movement!.pathGoal = fireKey(prey);
      }
      step(state);
      expect(attacker.order).toEqual({ type: "attack", targetId: prey.id });

      prey.health = prey.maxHealth = 110;
      attacker.weapon!.nextAttack = 0;
      const before = prey.health;
      for (let i = 0; i < 200 && prey.health === before; i++) step(state);
      expect(attacker.order.type).toBe("attack");
      expect(prey.health).toBeLessThan(before);
      expect(
        Math.hypot(attacker.x - prey.x, attacker.y - prey.y),
      ).toBeLessThanOrEqual(
        DEFINITIONS.soldier.weapon!.range + DEFINITIONS.soldier.radius,
      );
    });

    it(`still ends Attack on a hard-unreachable lake target (owner ${owner})`, () => {
      const state = createGame(1, "alpine-spring");
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      state.explored[0]!.fill(1);
      state.explored[1]!.fill(1);
      for (const hq of state.entities) hq.health = hq.maxHealth = 1e9;
      const attacker = spawnIdle(
        state,
        owner,
        owner === 0 ? [11, 12] : [26, 12],
      );
      const boat = spawnEntity(state, "gunboat", enemy, tileCenter(18, 13));
      boat.order = { type: "idle" };
      boat.health = boat.maxHealth = 1e9;
      step(state);
      expect(
        submitCommand(state, {
          type: "attack",
          playerId: owner,
          tick: state.tick,
          entityIds: [attacker.id],
          targetId: boat.id,
        }).ok,
      ).toBe(true);
      let ticks = -1;
      for (let t = 1; t <= 100; t++) {
        step(state);
        if (attacker.order.type === "idle") {
          ticks = t;
          break;
        }
      }
      expect(ticks).toBeGreaterThan(0);
      expect(ticks).toBeLessThan(5);
    });
  }

  it("keeps chasing a continuously moving observed enemy under Classic fog", () => {
    const state = bare();
    const attacker = spawnIdle(state, 0, [10, 10]);
    const prey = spawnIdle(state, 1, [13, 10]);
    step(state);
    expect(
      submitCommand(state, {
        type: "attack",
        playerId: 0,
        tick: state.tick,
        entityIds: [attacker.id],
        targetId: prey.id,
      }).ok,
    ).toBe(true);
    for (let i = 0; i < 120; i++) {
      // Stay inside vision (5 tiles) and keep a land route.
      if (prey.x < attacker.x + 4500) prey.x += 70;
      step(state);
      expect(attacker.order).toEqual({ type: "attack", targetId: prey.id });
    }
    expect(
      Math.hypot(attacker.x - prey.x, attacker.y - prey.y),
    ).toBeLessThanOrEqual(
      DEFINITIONS.soldier.weapon!.range + DEFINITIONS.soldier.radius + 500,
    );
  });
});
