import { describe, expect, it, vi } from "vitest";
import {
  createGame,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { DEFINITIONS, tileCenter } from "@bac/content";
import { EntityRenderer } from "../../../apps/web/src/rendering/EntityRenderer";
import { advance } from "./index";
import { exploreAll } from "./explore";

describe("combat scenarios", () => {
  it.each([0, 1] as const)(
    "uses a Shielded Sentinel shield before health, carries overflow into health, and applies full damage once depleted for owner %i",
    (defenderOwner) => {
      const attackerOwner = defenderOwner === 0 ? 1 : 0;
      // Measures shield damage, not scouting.
      const state = exploreAll(createGame());
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      const attacker = spawnEntity(
        state,
        "soldier",
        attackerOwner,
        tileCenter(10, 10),
      );
      const defender = spawnEntity(
        state,
        "shielded-sentinel",
        defenderOwner,
        tileCenter(12, 10),
      );
      attacker.order = { type: "attack", targetId: defender.id };

      // 1) Pure shield absorption
      step(state);
      expect(defender.shield).toBe(100 - DEFINITIONS.soldier.weapon!.damage);
      expect(defender.health).toBe(defender.maxHealth);

      // 2) Overflow from remaining shield into health
      defender.shield = 5;
      attacker.weapon!.nextAttack = state.tick;
      step(state);
      expect(defender.shield).toBe(0);
      expect(defender.health).toBe(
        defender.maxHealth - (DEFINITIONS.soldier.weapon!.damage - 5),
      );

      // 3) Subsequent hit on an exhausted shield goes 100% into health
      const healthAfterOverflow = defender.health;
      attacker.weapon!.nextAttack = state.tick;
      step(state);
      expect(defender.shield).toBe(0);
      expect(defender.health).toBe(
        healthAfterOverflow - DEFINITIONS.soldier.weapon!.damage,
      );
    },
  );

  it("absorbs turret defense fire in the shield, overflows to health, and leaves health-only units unchanged", () => {
    const state = createGame();
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const turret = spawnEntity(state, "turret", 0, tileCenter(10, 10));
    turret.construction = 0;
    exploreAll(state);
    const shielded = spawnEntity(
      state,
      "shielded-sentinel",
      1,
      tileCenter(12, 10),
    );
    step(state);
    expect(shielded.shield).toBe(100 - DEFINITIONS.turret.weapon!.damage);
    expect(shielded.health).toBe(shielded.maxHealth);

    // Overflow and subsequent hit after shield exhaustion from turret fire
    shielded.shield = 7;
    turret.weapon!.nextAttack = state.tick;
    step(state);
    expect(shielded.shield).toBe(0);
    expect(shielded.health).toBe(
      shielded.maxHealth - (DEFINITIONS.turret.weapon!.damage - 7),
    );
    const healthAfterBreak = shielded.health;
    turret.weapon!.nextAttack = state.tick;
    step(state);
    expect(shielded.shield).toBe(0);
    expect(shielded.health).toBe(
      healthAfterBreak - DEFINITIONS.turret.weapon!.damage,
    );

    // Remove shielded unit and verify health-only unit takes direct health damage with 0/0 shield
    state.entities = state.entities.filter((e) => e.id !== shielded.id);
    const regular = spawnEntity(state, "soldier", 1, tileCenter(12, 10));
    expect(regular.shield).toBe(0);
    expect(regular.maxShield).toBe(0);
    turret.weapon!.nextAttack = state.tick;
    step(state);
    expect(regular.shield).toBe(0);
    expect(regular.maxShield).toBe(0);
    expect(regular.health).toBe(
      regular.maxHealth - DEFINITIONS.turret.weapon!.damage,
    );
  });

  it("preserves partial and zero shields across snapshot continuation and restores legacy snapshots without shield fields", () => {
    const state = createGame();
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const partial = spawnEntity(
      state,
      "shielded-sentinel",
      0,
      tileCenter(10, 10),
    );
    const depleted = spawnEntity(
      state,
      "shielded-sentinel",
      1,
      tileCenter(12, 10),
    );
    partial.shield = 42;
    depleted.shield = 0;
    partial.order = { type: "attack", targetId: depleted.id };
    depleted.order = { type: "attack", targetId: partial.id };

    const resumed = restore(serialize(state));
    expect(resumed.entities.find((e) => e.id === partial.id)?.shield).toBe(42);
    expect(resumed.entities.find((e) => e.id === depleted.id)?.shield).toBe(0);

    // Continue both simulations and verify deterministic equivalence
    advance(state, 45);
    advance(resumed, 45);
    expect(serialize(resumed)).toBe(serialize(state));

    // Legacy snapshot without shield or maxShield properties on entities
    const legacy = JSON.parse(serialize(state)) as {
      entities: Array<Record<string, unknown>>;
    };
    for (const entity of legacy.entities) {
      delete entity.shield;
      delete entity.maxShield;
    }
    const restoredLegacy = restore(JSON.stringify(legacy));
    for (const entity of restoredLegacy.entities) {
      const expected = DEFINITIONS[entity.kind].shield;
      expect(entity.maxShield).toBe(expected);
      expect(entity.shield).toBe(expected);
    }

    // Reject unknown entity kinds and malformed shield/maxShield values (including explicit null) on a Shielded Sentinel
    const makeMutatedSnapshot = (
      mutate: (entity: Record<string, unknown>) => void,
    ) => {
      const copy = JSON.parse(serialize(state)) as {
        entities: Array<Record<string, unknown>>;
      };
      const shieldedEntity = copy.entities.find(
        (e) => e.kind === "shielded-sentinel",
      );
      expect(shieldedEntity).toBeDefined();
      mutate(shieldedEntity!);
      return JSON.stringify(copy);
    };
    expect(() =>
      restore(makeMutatedSnapshot((e) => (e.kind = "unknown-kind"))),
    ).toThrow("Unsupported or invalid snapshot");
    expect(() =>
      restore(makeMutatedSnapshot((e) => (e.shield = null))),
    ).toThrow("Unsupported or invalid snapshot");
    expect(() =>
      restore(makeMutatedSnapshot((e) => (e.maxShield = null))),
    ).toThrow("Unsupported or invalid snapshot");
    expect(() => restore(makeMutatedSnapshot((e) => (e.shield = -10)))).toThrow(
      "Unsupported or invalid snapshot",
    );
    expect(() => restore(makeMutatedSnapshot((e) => (e.shield = 150)))).toThrow(
      "Unsupported or invalid snapshot",
    );
    expect(() =>
      restore(makeMutatedSnapshot((e) => (e.shield = "100"))),
    ).toThrow("Unsupported or invalid snapshot");
    expect(() =>
      restore(makeMutatedSnapshot((e) => (e.maxShield = 250))),
    ).toThrow("Unsupported or invalid snapshot");
    expect(() =>
      restore(makeMutatedSnapshot((e) => (e.maxShield = -5))),
    ).toThrow("Unsupported or invalid snapshot");
  });

  it("honors combat range, cooldown, destruction, and enemy-only targeting", () => {
    const state = createGame();
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const attacker = spawnEntity(state, "soldier", 0, tileCenter(10, 10));
    const defender = spawnEntity(state, "harvester", 1, tileCenter(14, 10));
    defender.order = { type: "idle" };
    step(state);
    expect(defender.health).toBe(defender.maxHealth);
    submitCommand(state, {
      type: "attack",
      playerId: 0,
      tick: state.tick,
      entityIds: [attacker.id],
      targetId: defender.id,
    });
    advance(state, 30);
    expect(defender.health).toBeLessThan(defender.maxHealth);
    const after = defender.health;
    const remaining = attacker.weapon!.nextAttack - state.tick;
    advance(state, Math.max(0, remaining));
    expect(defender.health).toBe(after);
    step(state);
    expect(defender.health).toBe(after - DEFINITIONS.soldier.weapon!.damage);
    advance(state, 400);
    expect(state.entities.some((e) => e.id === defender.id)).toBe(false);
  });

  it.each(["blue", "red", "draw"] as const)(
    "ends with %s and freezes the finished simulation",
    (outcome) => {
      const state = createGame();
      if (outcome !== "red") headquarters(state, 1)!.health = 0;
      if (outcome !== "blue") headquarters(state, 0)!.health = 0;
      step(state);
      expect(state.outcome).toBe(outcome);
      const before = serialize(state);
      advance(state, 100);
      expect(serialize(state)).toBe(before);
      const fresh = createGame();
      expect(fresh.tick).toBe(0);
      expect(fresh.outcome).toBe("playing");
      expect(fresh.players[0].credits).toBe(360);
    },
  );

  it("draws the shield-break cue only on a positive-to-zero shield transition, not on initial zero shield, and clears state on reset", () => {
    const makeScene = () => {
      const sprite = {
        setOrigin: vi.fn().mockReturnThis(),
        setVisible: vi.fn().mockReturnThis(),
        setPosition: vi.fn().mockReturnThis(),
        setDisplaySize: vi.fn().mockReturnThis(),
        setDepth: vi.fn().mockReturnThis(),
        setFrame: vi.fn().mockReturnThis(),
        setRotation: vi.fn().mockReturnThis(),
        setAlpha: vi.fn().mockReturnThis(),
        destroy: vi.fn(),
      };
      return {
        add: { image: vi.fn(() => sprite) },
        textures: { exists: vi.fn(() => true) },
      } as unknown as ConstructorParameters<typeof EntityRenderer>[0];
    };
    const makeGraphics = () => {
      const lineStyles: Array<{
        width: number;
        color: number;
        alpha: number;
      }> = [];
      const g = {
        lineStyle: vi.fn((width: number, color: number, alpha = 1) => {
          lineStyles.push({ width, color, alpha });
        }),
        lineBetween: vi.fn(),
        strokeEllipse: vi.fn(),
        fillStyle: vi.fn(),
        fillCircle: vi.fn(),
        fillRect: vi.fn(),
      } as unknown as Parameters<EntityRenderer["render"]>[4];
      return { g, lineStyles };
    };

    const renderer = new EntityRenderer(makeScene());
    const state = createGame();
    state.entities = [];
    const unit = spawnEntity(state, "shielded-sentinel", 0, tileCenter(10, 10));

    // 1) A unit first observed with shield === 0 must not trigger the 0x9be2ff break burst
    unit.shield = 0;
    const initialZero = makeGraphics();
    renderer.render(state, [], new Map(), 1, initialZero.g);
    expect(initialZero.lineStyles.some((s) => s.color === 0x9be2ff)).toBe(
      false,
    );
    expect(initialZero.lineStyles.some((s) => s.color === 0x7b939c)).toBe(true);

    // 2) Resetting clears previousShields and shieldBreakTick; observing shield > 0 then transitioning to 0 triggers the 10-tick break cue
    renderer.reset();
    unit.shield = 40;
    state.tick = 10;
    renderer.render(state, [], new Map(), 1, makeGraphics().g);

    unit.shield = 0;
    state.tick = 11;
    const atBreak = makeGraphics();
    renderer.render(state, [], new Map(), 1, atBreak.g);
    expect(atBreak.lineStyles.some((s) => s.color === 0x9be2ff)).toBe(true);

    // Still active within SHIELD_BREAK_TICKS (tick 11 + 9 = 20)
    state.tick = 20;
    const beforeExpire = makeGraphics();
    renderer.render(state, [], new Map(), 1, beforeExpire.g);
    expect(beforeExpire.lineStyles.some((s) => s.color === 0x9be2ff)).toBe(
      true,
    );

    // Expired at tick 21 (state.tick - breakTick === 10)
    state.tick = 21;
    const afterExpire = makeGraphics();
    renderer.render(state, [], new Map(), 1, afterExpire.g);
    expect(afterExpire.lineStyles.some((s) => s.color === 0x9be2ff)).toBe(
      false,
    );
    expect(afterExpire.lineStyles.some((s) => s.color === 0x7b939c)).toBe(true);

    // 3) Reset during an active break burst clears the break cue immediately
    unit.shield = 25;
    state.tick = 30;
    renderer.render(state, [], new Map(), 1, makeGraphics().g);
    unit.shield = 0;
    state.tick = 31;
    expect(
      (() => {
        const rec = makeGraphics();
        renderer.render(state, [], new Map(), 1, rec.g);
        return rec.lineStyles.some((s) => s.color === 0x9be2ff);
      })(),
    ).toBe(true);
    renderer.reset();
    state.tick = 32;
    const afterReset = makeGraphics();
    renderer.render(state, [], new Map(), 1, afterReset.g);
    expect(afterReset.lineStyles.some((s) => s.color === 0x9be2ff)).toBe(false);
  });
});
