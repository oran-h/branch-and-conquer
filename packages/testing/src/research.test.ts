import { describe, expect, it } from "vitest";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  AIRSTRIKE_COST,
  DEFINITIONS,
  UPGRADES,
  UPGRADE_KINDS,
  isUpgradeKind,
  tileCenter,
} from "@bac/content";
import type { Entity, EntityKind, GameState, PlayerId } from "@bac/shared";
import {
  createGame,
  hashState,
  headquarters,
  researchComplete,
  researchRemaining,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  weaponDamage,
} from "@bac/simulation";
import { exploreAll } from "./explore";
import { advance } from "./index";

const COST = 150;
const TICKS = 600;
const BASE = 13;
const UPGRADED = 16;

/**
 * Only both headquarters remain, so nothing else fights or earns credits, on a
 * battlefield both sides have scouted (fog of war is not under test here).
 */
function battlefield(): GameState {
  const state = exploreAll(createGame());
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

function other(owner: PlayerId): PlayerId {
  return owner === 0 ? 1 : 0;
}

function research(
  state: GameState,
  owner: PlayerId = 0,
  changes: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    type: "research",
    tick: state.tick,
    playerId: owner,
    headquartersId: headquarters(state, owner)!.id,
    upgrade: "sentinel-weapons",
    ...changes,
  };
}

function produce(state: GameState, owner: PlayerId, kind: EntityKind) {
  return {
    type: "produce",
    tick: state.tick,
    playerId: owner,
    headquartersId: headquarters(state, owner)!.id,
    kind,
  };
}

/** Buys the upgrade and steps until the first tick at which it applies. */
function completeResearch(state: GameState, owner: PlayerId): number {
  const start = state.tick;
  expect(submitCommand(state, research(state, owner))).toEqual({ ok: true });
  advance(state, TICKS);
  expect(state.tick).toBe(start + TICKS);
  expect(researchComplete(state, owner, "sentinel-weapons")).toBe(true);
  return start;
}

/** A target that never fires back. */
function dummy(
  state: GameState,
  kind: EntityKind,
  owner: PlayerId,
  x: number,
  y: number,
): Entity {
  const unit = spawnEntity(state, kind, owner, tileCenter(x, y));
  unit.nextAttack = Number.MAX_SAFE_INTEGER;
  return unit;
}

/**
 * Moves `shooter` to an isolated spot, lets it fire exactly one shot at a
 * fresh enemy Artillery two tiles away, and returns the damage dealt. The
 * shooter returns to its previous position afterwards.
 *
 * The target has light armor, which every weapon hits at 100% (#146), so the
 * measured shot is the research damage alone; armor scaling is covered in
 * damage-classes.test.ts.
 */
function measuredShot(state: GameState, shooter: Entity): number {
  const home = { x: shooter.x, y: shooter.y, order: shooter.order };
  const spot = tileCenter(20, 4);
  shooter.x = spot.x;
  shooter.y = spot.y;
  shooter.order = { type: "idle" };
  shooter.nextAttack = state.tick;
  const target = dummy(state, "artillery", other(shooter.owner), 22, 4);
  const before = target.health;
  step(state);
  const dealt = before - target.health;
  state.entities = state.entities.filter((e) => e.id !== target.id);
  shooter.x = home.x;
  shooter.y = home.y;
  shooter.order = home.order;
  return dealt;
}

/** Shots `attacker` needs to destroy a fresh, passive enemy Sentinel. */
function shotsToKill(state: GameState, attacker: Entity): number {
  const target = dummy(state, "soldier", other(attacker.owner), 12, 10);
  attacker.x = tileCenter(10, 10).x;
  attacker.y = tileCenter(10, 10).y;
  attacker.order = { type: "attack", targetId: target.id };
  attacker.nextAttack = state.tick;
  let shots = 0;
  for (let i = 0; i < 1000 && target.health > 0; i++) {
    step(state);
    shots += state.events.filter(
      (e) =>
        e.type === "shot" &&
        e.entityId === attacker.id &&
        e.tick === state.tick - 1,
    ).length;
  }
  expect(target.health).toBeLessThanOrEqual(0);
  expect(state.entities.some((e) => e.id === target.id)).toBe(false);
  return shots;
}

describe("Sentinel Weapons research", () => {
  it("retains the frozen Sentinel upgrade alongside Production Efficiency", () => {
    expect(UPGRADE_KINDS).toEqual([
      "sentinel-weapons",
      "production-efficiency",
    ]);
    expect(UPGRADES["sentinel-weapons"]).toMatchObject({
      name: "Sentinel Weapons",
      cost: COST,
      researchTicks: TICKS,
      damageBonus: UPGRADED - BASE,
      appliesTo: ["soldier", "shielded-sentinel"],
    });
    expect(Object.isFrozen(UPGRADES)).toBe(true);
    expect(isUpgradeKind("sentinel-weapons")).toBe(true);
    for (const value of ["laser", "", null, undefined, 1, {}])
      expect(isUpgradeKind(value)).toBe(false);
    for (const kind of ["soldier", "shielded-sentinel"] as const)
      expect(DEFINITIONS[kind].damage).toBe(BASE);
  });

  it.each([0, 1] as const)(
    "cuts the shots needed to destroy a Sentinel from 9 to 7 for player %i",
    (owner) => {
      const plain = battlefield();
      const plainAttacker = spawnEntity(
        plain,
        "soldier",
        owner,
        tileCenter(10, 10),
      );
      expect(shotsToKill(plain, plainAttacker)).toBe(9);

      const upgraded = battlefield();
      completeResearch(upgraded, owner);
      const attacker = spawnEntity(
        upgraded,
        "soldier",
        owner,
        tileCenter(10, 10),
      );
      expect(shotsToKill(upgraded, attacker)).toBe(7);
    },
  );

  it.each([0, 1] as const)(
    "pins completion to the tick the research was applied plus 600 for player %i",
    (owner) => {
      const state = battlefield();
      advance(state, 7);
      const start = state.tick;
      expect(submitCommand(state, research(state, owner)).ok).toBe(true);
      // Queued, not yet paid or started.
      expect(state.players[owner].credits).toBe(360);
      expect(state.players[owner].upgrades).toEqual({});
      step(state);
      expect(state.players[owner].credits).toBe(360 - COST);
      expect(state.players[owner].upgrades).toEqual({
        "sentinel-weapons": start + TICKS,
      });
      expect(state.players[other(owner)].upgrades).toEqual({});
      expect(state.players[other(owner)].credits).toBe(360);
      expect(researchRemaining(state, owner, "sentinel-weapons")).toBe(
        TICKS - 1,
      );

      advance(state, start + TICKS - 1 - state.tick);
      expect(state.tick).toBe(start + TICKS - 1);
      expect(researchComplete(state, owner, "sentinel-weapons")).toBe(false);
      expect(researchRemaining(state, owner, "sentinel-weapons")).toBe(1);
      const shooter = spawnEntity(state, "soldier", owner, tileCenter(10, 10));
      expect(weaponDamage(state, shooter)).toBe(BASE);
      expect(measuredShot(state, shooter)).toBe(BASE);

      expect(state.tick).toBe(start + TICKS);
      expect(researchComplete(state, owner, "sentinel-weapons")).toBe(true);
      expect(researchRemaining(state, owner, "sentinel-weapons")).toBe(0);
      expect(weaponDamage(state, shooter)).toBe(UPGRADED);
      expect(measuredShot(state, shooter)).toBe(UPGRADED);

      advance(state, 100);
      expect(state.players[owner].credits).toBe(360 - COST);
      expect(state.players[owner].upgrades).toEqual({
        "sentinel-weapons": start + TICKS,
      });
    },
  );

  it.each([0, 1] as const)(
    "upgrades existing and future Sentinels of both kinds for player %i only",
    (owner) => {
      const state = battlefield();
      const enemy = other(owner);
      const existing = [
        spawnEntity(state, "soldier", owner, tileCenter(9, 20)),
        spawnEntity(state, "shielded-sentinel", owner, tileCenter(10, 21)),
      ];
      const enemySoldier = spawnEntity(
        state,
        "soldier",
        enemy,
        tileCenter(30, 22),
      );
      state.players[owner].credits = 2000;
      completeResearch(state, owner);

      // A unit trained through the normal production path after completion.
      expect(submitCommand(state, produce(state, owner, "soldier")).ok).toBe(
        true,
      );
      advance(state, DEFINITIONS.soldier.buildTicks + 2);
      const trained = state.entities.find(
        (e) =>
          e.owner === owner &&
          e.kind === "soldier" &&
          !existing.includes(e) &&
          e.id > enemySoldier.id,
      )!;
      expect(trained).toBeDefined();
      const future = spawnEntity(
        state,
        "shielded-sentinel",
        owner,
        tileCenter(9, 24),
      );
      for (const unit of [...existing, trained, future]) {
        expect(weaponDamage(state, unit)).toBe(UPGRADED);
        expect(measuredShot(state, unit)).toBe(UPGRADED);
      }

      const tank = spawnEntity(state, "tank", owner, tileCenter(12, 24));
      const medic = spawnEntity(state, "medic", owner, tileCenter(13, 25));
      const turret = spawnEntity(state, "turret", owner, tileCenter(14, 26));
      turret.construction = 0;
      const sniper = spawnEntity(
        state,
        "sniper-tower",
        owner,
        tileCenter(15, 22),
      );
      sniper.construction = 0;
      const artillery = spawnEntity(
        state,
        "artillery",
        owner,
        tileCenter(11, 22),
      );
      // Its 32-tile reach covers the measuring spot, and under fog of war
      // (#51) it fires at whatever another unit spots there: hold its fire
      // until its own measurement.
      artillery.nextAttack = Number.MAX_SAFE_INTEGER;
      for (const unit of [tank, medic, turret, sniper, artillery]) {
        expect(weaponDamage(state, unit)).toBe(DEFINITIONS[unit.kind].damage);
        expect(measuredShot(state, unit)).toBe(DEFINITIONS[unit.kind].damage);
      }
      for (const kind of ["harvester", "headquarters"] as const) {
        const unit = state.entities.find(
          (e) => e.owner === owner && e.kind === kind,
        );
        if (unit) expect(weaponDamage(state, unit)).toBe(0);
      }
      const enemyShielded = spawnEntity(
        state,
        "shielded-sentinel",
        enemy,
        tileCenter(30, 24),
      );
      for (const unit of [enemySoldier, enemyShielded]) {
        expect(weaponDamage(state, unit)).toBe(BASE);
        expect(measuredShot(state, unit)).toBe(BASE);
      }
      expect(DEFINITIONS.soldier.damage).toBe(BASE);
      expect(DEFINITIONS["shielded-sentinel"].damage).toBe(BASE);
    },
  );

  it("keeps health and shields unchanged at completion and an upgraded shot drains a shield by 16", () => {
    const state = battlefield();
    const fresh = spawnEntity(state, "shielded-sentinel", 0, tileCenter(8, 20));
    const spent = spawnEntity(state, "shielded-sentinel", 0, tileCenter(9, 22));
    spent.shield = 0;
    const wounded = spawnEntity(state, "soldier", 0, tileCenter(10, 24));
    wounded.health = 50;
    const vitals = () =>
      [fresh, spent, wounded].map((e) => ({
        health: e.health,
        maxHealth: e.maxHealth,
        shield: e.shield,
        maxShield: e.maxShield,
      }));
    const before = vitals();
    expect(submitCommand(state, research(state))).toEqual({ ok: true });
    advance(state, TICKS - 1);
    expect(researchComplete(state, 0, "sentinel-weapons")).toBe(false);
    expect(vitals()).toEqual(before);
    step(state);
    expect(researchComplete(state, 0, "sentinel-weapons")).toBe(true);
    expect(vitals()).toEqual(before);
    step(state);
    expect(vitals()).toEqual(before);

    const target = dummy(state, "shielded-sentinel", 1, 12, 10);
    const shooter = spawnEntity(state, "soldier", 0, tileCenter(10, 10));
    shooter.order = { type: "attack", targetId: target.id };
    step(state);
    expect(target.shield).toBe(100 - UPGRADED);
    expect(target.health).toBe(target.maxHealth);
  });

  it("researches alongside production without delaying it, even with a full queue", () => {
    const control = battlefield();
    const state = battlefield();
    for (const game of [control, state])
      expect(submitCommand(game, produce(game, 0, "soldier")).ok).toBe(true);
    expect(submitCommand(state, research(state))).toEqual({ ok: true });
    step(control);
    step(state);
    expect(state.players[0].credits).toBe(360 - COST - 90);
    expect(headquarters(state, 0)!.queue).toEqual(
      headquarters(control, 0)!.queue,
    );
    expect(state.players[0].upgrades["sentinel-weapons"]).toBe(TICKS);
    for (let i = 0; i < 200; i++) {
      step(control);
      step(state);
      expect(headquarters(state, 0)!.queue).toEqual(
        headquarters(control, 0)!.queue,
      );
      expect(state.players[0].produced).toBe(control.players[0].produced);
    }
    expect(state.players[0].produced).toBe(1);

    const full = battlefield();
    full.players[0].credits = 5 * 90 + COST;
    for (let i = 0; i < 5; i++)
      expect(submitCommand(full, produce(full, 0, "soldier")).ok).toBe(true);
    step(full);
    expect(headquarters(full, 0)!.queue).toHaveLength(5);
    expect(submitCommand(full, produce(full, 0, "soldier"))).toEqual({
      ok: false,
      reason: "Production queue is full.",
    });
    expect(submitCommand(full, research(full))).toEqual({ ok: true });
    step(full);
    expect(full.players[0].credits).toBe(0);
    expect(full.players[0].upgrades["sentinel-weapons"]).toBe(1 + TICKS);
    expect(headquarters(full, 0)!.queue).toHaveLength(5);
  });

  it("rejects invalid, duplicate, unaffordable and late research with exact reasons", () => {
    const state = battlefield();
    const reject = (input: unknown, reason: string) => {
      const queued = structuredClone(state.commands);
      expect(submitCommand(state, input)).toEqual({ ok: false, reason });
      expect(state.commands).toEqual(queued);
    };
    const soldier = spawnEntity(state, "soldier", 0, tileCenter(9, 20));
    const enemyHq = headquarters(state, 1)!;
    const noUpgrade = research(state);
    delete noUpgrade.upgrade;
    const noHeadquarters = research(state);
    delete noHeadquarters.headquartersId;

    reject(research(state, 0, { upgrade: "laser" }), "Unknown upgrade.");
    reject(noUpgrade, "Unknown upgrade.");
    reject(
      research(state, 0, { damage: 99 }),
      "Unknown command or unexpected fields.",
    );
    reject(noHeadquarters, "Select your headquarters.");
    reject(
      research(state, 0, { headquartersId: enemyHq.id }),
      "Select your headquarters.",
    );
    // The headquarters check comes before the upgrade check.
    reject(
      research(state, 0, { headquartersId: enemyHq.id, upgrade: "laser" }),
      "Select your headquarters.",
    );
    reject(
      research(state, 0, { headquartersId: soldier.id }),
      "Select your headquarters.",
    );
    reject(
      research(state, 0, { headquartersId: 999 }),
      "Select your headquarters.",
    );

    state.players[0].credits = COST - 1;
    reject(research(state), "Not enough credits.");
    state.players[0].credits = COST;

    const ownHq = headquarters(state, 0)!;
    ownHq.health = 0;
    reject(research(state), "Select your headquarters.");
    ownHq.health = ownHq.maxHealth;

    expect(submitCommand(state, research(state))).toEqual({ ok: true });
    reject(research(state), "Research is already underway.");
    step(state);
    expect(state.players[0].credits).toBe(0);
    state.players[0].credits = 1000;
    reject(research(state), "Research is already underway.");
    state.players[0].credits = 0;
    // Underway is reported before the credit check.
    reject(research(state), "Research is already underway.");
    advance(state, TICKS - 1);
    expect(researchComplete(state, 0, "sentinel-weapons")).toBe(true);
    reject(research(state), "Sentinel Weapons is already researched.");
    state.players[0].credits = 1000;
    reject(research(state), "Sentinel Weapons is already researched.");
    expect(state.players[0].credits).toBe(1000);

    // The other team is unaffected and can still research.
    expect(submitCommand(state, research(state, 1))).toEqual({ ok: true });
    state.commands = [];
    state.outcome = "red";
    reject(research(state, 1), "The match has ended.");
  });

  it.each([true, false])(
    "reserves credits between research and production (research first: %s)",
    (researchFirst) => {
      const state = battlefield();
      state.players[0].credits = COST;
      const order = research(state);
      const unit = produce(state, 0, "soldier");
      const [first, second] = researchFirst ? [order, unit] : [unit, order];
      expect(submitCommand(state, first)).toEqual({ ok: true });
      expect(submitCommand(state, second)).toEqual({
        ok: false,
        reason: "Not enough credits.",
      });
      expect(state.commands).toHaveLength(1);
      step(state);
      if (researchFirst) {
        expect(state.players[0].credits).toBe(0);
        expect(state.players[0].upgrades).toEqual({
          "sentinel-weapons": TICKS,
        });
        expect(headquarters(state, 0)!.queue).toHaveLength(0);
      } else {
        expect(state.players[0].credits).toBe(COST - 90);
        expect(state.players[0].upgrades).toEqual({});
        expect(headquarters(state, 0)!.queue).toHaveLength(1);
      }
    },
  );

  it("shares the last credits with an airstrike", () => {
    const state = battlefield();
    state.players[0].credits = COST + AIRSTRIKE_COST - 1;
    expect(submitCommand(state, research(state))).toEqual({ ok: true });
    expect(
      submitCommand(state, {
        type: "airstrike",
        tick: state.tick,
        playerId: 0,
        headquartersId: headquarters(state, 0)!.id,
        tileX: 20,
        tileY: 8,
      }),
    ).toEqual({ ok: false, reason: "Not enough credits." });
  });

  it("re-checks credits and progress when the command is applied", () => {
    const poor = battlefield();
    poor.players[0].credits = 100;
    poor.commands.push(research(poor) as never);
    step(poor);
    expect(poor.players[0].credits).toBe(100);
    expect(poor.players[0].upgrades).toEqual({});

    const twice = battlefield();
    twice.players[0].credits = 1000;
    twice.commands.push(research(twice) as never, research(twice) as never);
    step(twice);
    expect(twice.players[0].credits).toBe(1000 - COST);
    expect(twice.players[0].upgrades).toEqual({ "sentinel-weapons": TICKS });
    twice.commands.push(research(twice) as never);
    step(twice);
    expect(twice.players[0].credits).toBe(1000 - COST);
    expect(twice.players[0].upgrades).toEqual({ "sentinel-weapons": TICKS });
    advance(twice, TICKS);
    twice.commands.push(research(twice) as never);
    step(twice);
    expect(twice.players[0].credits).toBe(1000 - COST);
    expect(twice.players[0].upgrades).toEqual({ "sentinel-weapons": TICKS });
  });

  describe("snapshot continuation", () => {
    const START = 10;
    const END = START + 800;

    /** A live match plus passive enemy Tanks that player 0's Sentinels shoot through completion. */
    function match(): GameState {
      const state = createGame();
      for (let i = 0; i < 8; i++)
        dummy(state, "tank", 1, 13 + Math.floor(i / 4), 34 + (i % 4));
      state.players[0].credits = 1000;
      return state;
    }

    function play(state: GameState, until: number, withResearch = true) {
      while (state.tick < until && state.outcome === "playing") {
        if (
          withResearch &&
          state.tick === START &&
          !state.commands.some((c) => c.type === "research") &&
          state.players[0].upgrades["sentinel-weapons"] === undefined
        )
          expect(submitCommand(state, research(state))).toEqual({ ok: true });
        step(state);
      }
    }

    it("continues identically from snapshots before, during and after research", () => {
      const reference = match();
      const snapshots: string[] = [];
      play(reference, START);
      snapshots.push(serialize(reference)); // before submit
      expect(submitCommand(reference, research(reference))).toEqual({
        ok: true,
      });
      snapshots.push(serialize(reference)); // pending
      for (const tick of [
        START + 1,
        START + 300,
        START + TICKS - 1,
        START + TICKS,
        START + 700,
      ]) {
        play(reference, tick);
        expect(reference.tick).toBe(tick);
        snapshots.push(serialize(reference));
      }
      play(reference, END);
      expect(reference.players[0].upgrades).toEqual({
        "sentinel-weapons": START + TICKS,
      });
      const expected = hashState(reference);

      for (const snapshot of snapshots) {
        const copy = restore(snapshot);
        play(copy, END);
        expect(hashState(copy)).toBe(expected);
      }

      // Control: the upgrade measurably changes the fight.
      const control = match();
      play(control, END, false);
      expect(hashState(control)).not.toBe(expected);
      const tankHealth = (s: GameState) =>
        s.entities
          .filter((e) => e.owner === 1 && e.kind === "tank")
          .reduce((sum, e) => sum + e.health, 0);
      expect(tankHealth(reference)).toBeLessThan(tankHealth(control));
    });

    it("restores legacy snapshots without upgrades as unresearched", () => {
      const original = createGame();
      advance(original, 50);
      const legacy = JSON.parse(serialize(original)) as GameState;
      for (const player of legacy.players)
        delete (player as Partial<GameState["players"][number]>).upgrades;
      const restored = restore(JSON.stringify(legacy));
      for (const player of restored.players)
        expect(player.upgrades).toEqual({});
      expect(hashState(restored)).toBe(hashState(original));
      advance(original, 200);
      advance(restored, 200);
      expect(hashState(restored)).toBe(hashState(original));
      expect(submitCommand(restored, research(restored))).toEqual({
        ok: true,
      });
    });

    it.each([
      ["null", null],
      ["array", []],
      ["string", "x"],
      ["negative tick", { "sentinel-weapons": -1 }],
      ["fractional tick", { "sentinel-weapons": 1.5 }],
      ["string tick", { "sentinel-weapons": "600" }],
      ["tick before any research could finish", { "sentinel-weapons": 599 }],
      ["research started now", { "sentinel-weapons": 100 + TICKS }],
      ["research started in the future", { "sentinel-weapons": 900 }],
      ["unsafe tick", { "sentinel-weapons": Number.MAX_SAFE_INTEGER + 2 }],
      ["unknown upgrade", { laser: 700 }],
      ["unknown and valid upgrades", { "sentinel-weapons": 650, laser: 700 }],
    ])("rejects present but invalid research data: %s", (_name, value) => {
      const state = createGame();
      advance(state, 100);
      for (const owner of [0, 1] as const) {
        const data = JSON.parse(serialize(state)) as {
          players: Record<string, unknown>[];
        };
        data.players[owner]!.upgrades = value;
        expect(() => restore(JSON.stringify(data))).toThrow(
          "Invalid research state",
        );
      }
    });

    it("rejects a pending research command for an unknown upgrade on restore", () => {
      const state = createGame();
      advance(state, 100);
      const hq = state.entities.find(
        (e) => e.owner === 0 && e.kind === "headquarters",
      )!;
      const data = JSON.parse(serialize(state)) as {
        commands: Record<string, unknown>[];
      };
      data.commands.push({
        type: "research",
        playerId: 0,
        tick: state.tick + 5,
        headquartersId: hq.id,
        upgrade: "laser",
      });
      expect(() => restore(JSON.stringify(data))).toThrow(
        "Invalid research command",
      );
    });

    it("accepts valid in-progress and completed research on restore", () => {
      const state = createGame();
      advance(state, TICKS + 100); // tick 700: a 600-tick research can be done
      const data = JSON.parse(serialize(state)) as {
        players: Record<string, unknown>[];
      };
      // Started at tick 699 (in progress) and at tick 0 (complete at 600).
      data.players[0]!.upgrades = { "sentinel-weapons": TICKS + 99 + TICKS };
      data.players[1]!.upgrades = { "sentinel-weapons": TICKS };
      const restored = restore(JSON.stringify(data));
      expect(researchComplete(restored, 0, "sentinel-weapons")).toBe(false);
      expect(researchRemaining(restored, 0, "sentinel-weapons")).toBe(
        TICKS - 1,
      );
      expect(researchComplete(restored, 1, "sentinel-weapons")).toBe(true);
    });
  });

  it("the computer opponent never researches", () => {
    const state = createGame();
    state.players[1].credits = 5000;
    const ai = new SkirmishOpponent();
    const issued: string[] = [];
    for (let i = 0; i < 3000 && state.outcome === "playing"; i++) {
      for (const command of ai.commands(state, 1)) {
        issued.push(command.type);
        submitCommand(state, command);
      }
      step(state);
    }
    expect(issued.length).toBeGreaterThan(0);
    expect(issued).not.toContain("research");
    expect(state.players[1].upgrades).toEqual({});
  });
});
