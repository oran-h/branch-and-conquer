import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  UNIT_UPGRADES,
  UNIT_UPGRADE_KINDS,
  isUnitUpgradeKind,
  tileCenter,
  unitUpgradeFor,
} from "@bac/content";
import type {
  Entity,
  EntityKind,
  GameState,
  PlayerId,
  UnitUpgradeKind,
} from "@bac/shared";
import {
  createGame,
  hashState,
  observe,
  restore,
  serialize,
  shotDamage,
  spawnEntity,
  step,
  submitCommand,
  unitUpgradeBonus,
  unitUpgradeComplete,
  unitUpgradeRemaining,
  unitUpgradeSummary,
  weaponDamage,
} from "@bac/simulation";
import { exploreAll } from "./explore";
import { advance } from "./index";

const TANK_COST = 100;
const TANK_TICKS = 200;
const SHELL_COST = 500;
const SHELL_TICKS = 300;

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

function unit(
  state: GameState,
  kind: EntityKind,
  owner: PlayerId,
  x: number,
  y: number,
): Entity {
  return spawnEntity(state, kind, owner, tileCenter(x, y));
}

function upgrade(
  state: GameState,
  owner: PlayerId,
  ids: number[],
  which: UnitUpgradeKind = "tank-cannon",
  changes: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    type: "upgrade-unit",
    tick: state.tick,
    playerId: owner,
    upgrade: which,
    entityIds: ids,
    ...changes,
  };
}

/** Buys the upgrade and steps until the first tick at which it applies. */
function completeUpgrade(
  state: GameState,
  owner: PlayerId,
  entity: Entity,
  which: UnitUpgradeKind = "tank-cannon",
): void {
  expect(
    submitCommand(state, upgrade(state, owner, [entity.id], which)),
  ).toEqual({ ok: true });
  advance(state, UNIT_UPGRADES[which].upgradeTicks + 1);
  expect(unitUpgradeComplete(state, entity)).toBe(true);
}

/** A target that never fires back. */
function dummy(
  state: GameState,
  kind: EntityKind,
  owner: PlayerId,
  x: number,
  y: number,
): Entity {
  const target = spawnEntity(state, kind, owner, tileCenter(x, y));
  target.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
  return target;
}

/**
 * Moves `shooter` to an isolated spot, lets it fire exactly one shot at a
 * fresh enemy Artillery two tiles away, and returns the damage dealt. Light
 * armor takes every weapon at 100% (#146), so this is the raw weapon damage.
 * Every other unit is silenced for the step (Artillery reaches across the
 * whole map), so only the shooter's shot is measured.
 */
function measuredShot(state: GameState, shooter: Entity): number {
  const home = { x: shooter.x, y: shooter.y, order: shooter.order };
  const spot = tileCenter(20, 4);
  shooter.x = spot.x;
  shooter.y = spot.y;
  shooter.order = { type: "idle" };
  shooter.weapon!.nextAttack = state.tick;
  const target = dummy(state, "artillery", other(shooter.owner), 22, 4);
  const others = state.entities.filter(
    (e) => e.id !== shooter.id && e.id !== target.id && e.weapon !== undefined,
  );
  const readiness = others.map((e) => e.weapon!.nextAttack);
  for (const e of others) e.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
  const before = target.health;
  step(state);
  const dealt = before - target.health;
  others.forEach((e, i) => (e.weapon!.nextAttack = readiness[i]!));
  state.entities = state.entities.filter((e) => e.id !== target.id);
  shooter.x = home.x;
  shooter.y = home.y;
  shooter.order = home.order;
  return dealt;
}

describe("unit upgrade definitions", () => {
  it("defines two frozen upgrades with the proposed numbers", () => {
    expect(UNIT_UPGRADE_KINDS).toEqual(["tank-cannon", "siege-shells"]);
    expect(UNIT_UPGRADES["tank-cannon"]).toMatchObject({
      appliesTo: "tank",
      cost: TANK_COST,
      upgradeTicks: TANK_TICKS,
      damageBonus: 15,
    });
    expect(UNIT_UPGRADES["siege-shells"]).toMatchObject({
      appliesTo: "artillery",
      cost: SHELL_COST,
      upgradeTicks: SHELL_TICKS,
      damageBonus: 25,
    });
    expect(Object.isFrozen(UNIT_UPGRADES)).toBe(true);
    for (const kind of UNIT_UPGRADE_KINDS)
      expect(Object.isFrozen(UNIT_UPGRADES[kind])).toBe(true);
    expect(DEFINITIONS.tank.weapon!.damage).toBe(60);
    expect(DEFINITIONS.artillery.weapon!.damage).toBe(100);
  });

  it("maps each upgrade to exactly one kind and rejects everything else", () => {
    expect(unitUpgradeFor("tank")).toBe("tank-cannon");
    expect(unitUpgradeFor("artillery")).toBe("siege-shells");
    expect(unitUpgradeFor("soldier")).toBeUndefined();
    expect(isUnitUpgradeKind("tank-cannon")).toBe(true);
    for (const value of ["laser", "", null, undefined, 1, {}, "toString"])
      expect(isUnitUpgradeKind(value)).toBe(false);
  });
});

describe("buying a unit upgrade", () => {
  it.each([0, 1] as const)(
    "charges once when the order runs and finishes %i ticks later for player %i",
    (owner) => {
      const state = battlefield();
      const tank = unit(state, "tank", owner, 10, 10);
      advance(state, 7);
      const start = state.tick;
      const credits = state.players[owner].credits;
      expect(submitCommand(state, upgrade(state, owner, [tank.id])).ok).toBe(
        true,
      );
      // Queued, not yet paid or started.
      expect(state.players[owner].credits).toBe(credits);
      expect(tank.upgradeReadyTick).toBeUndefined();
      step(state);
      expect(state.players[owner].credits).toBe(credits - TANK_COST);
      expect(tank.upgradeReadyTick).toBe(start + TANK_TICKS);
      // Nothing is charged again while it upgrades or after it finishes.
      advance(state, TANK_TICKS + 20);
      expect(state.players[owner].credits).toBe(credits - TANK_COST);
    },
  );

  it("fires the old damage on the last installing tick, the new on the next", () => {
    const state = battlefield();
    const tank = unit(state, "tank", 0, 10, 10);
    submitCommand(state, upgrade(state, 0, [tank.id]));
    step(state);
    const ready = tank.upgradeReadyTick!;
    advance(state, ready - 1 - state.tick);
    expect(state.tick).toBe(ready - 1);
    expect(unitUpgradeRemaining(state, tank)).toBe(1);
    expect(unitUpgradeBonus(state, tank)).toBe(0);
    expect(measuredShot(state, tank)).toBe(60);
    expect(state.tick).toBe(ready);
    expect(unitUpgradeRemaining(state, tank)).toBe(0);
    expect(measuredShot(state, tank)).toBe(75);
  });

  it("raises a Tank shot from 60 to 75 and an Artillery shot from 100 to 125", () => {
    const state = battlefield();
    state.players[0].credits = 2000;
    const tank = unit(state, "tank", 0, 10, 10);
    const gun = unit(state, "artillery", 0, 12, 10);
    expect(measuredShot(state, tank)).toBe(60);
    expect(measuredShot(state, gun)).toBe(100);
    completeUpgrade(state, 0, tank, "tank-cannon");
    completeUpgrade(state, 0, gun, "siege-shells");
    expect(measuredShot(state, tank)).toBe(75);
    expect(measuredShot(state, gun)).toBe(125);
  });

  it("still scales the upgraded shot by weapon and armor class", () => {
    const state = battlefield();
    const tank = unit(state, "tank", 0, 10, 10);
    const heavy = unit(state, "tank", 1, 14, 10);
    const light = unit(state, "artillery", 1, 16, 10);
    const base = shotDamage(state, tank, heavy);
    expect(base).toBe(75); // 60 * 125% cannon against heavy armor
    completeUpgrade(state, 0, tank);
    expect(shotDamage(state, tank, heavy)).toBe(94); // 75 * 125%, rounded
    expect(shotDamage(state, tank, light)).toBe(75); // light armor: 100%
  });

  it("upgrades only the units named, not the player's other Tanks or the opponent's", () => {
    const state = battlefield();
    const mine = unit(state, "tank", 0, 10, 10);
    const second = unit(state, "tank", 0, 10, 12);
    const enemy = unit(state, "tank", 1, 30, 10);
    completeUpgrade(state, 0, mine);
    expect(weaponDamage(state, mine)).toBe(75);
    expect(weaponDamage(state, second)).toBe(60);
    expect(weaponDamage(state, enemy)).toBe(60);
    expect(second.upgradeReadyTick).toBeUndefined();
    expect(enemy.upgradeReadyTick).toBeUndefined();
  });

  it("charges once for an accepted set of several units", () => {
    const state = battlefield();
    const tanks = [10, 12, 14].map((y) => unit(state, "tank", 0, 10, y));
    state.players[0].credits = 1000;
    expect(
      submitCommand(
        state,
        upgrade(
          state,
          0,
          tanks.map((t) => t.id),
        ),
      ).ok,
    ).toBe(true);
    step(state);
    expect(state.players[0].credits).toBe(1000 - 3 * TANK_COST);
    expect(new Set(tanks.map((t) => t.upgradeReadyTick)).size).toBe(1);
  });
});

describe("unit upgrade commands that must change nothing", () => {
  function untouched(state: GameState, command: Record<string, unknown>) {
    const credits = state.players.map((p) => p.credits);
    const result = submitCommand(state, command);
    expect(result.ok).toBe(false);
    step(state);
    expect(state.players.map((p) => p.credits)).toEqual(credits);
    expect(state.entities.some((e) => e.upgradeReadyTick !== undefined)).toBe(
      false,
    );
    return result;
  }

  it("rejects another player's units", () => {
    const state = battlefield();
    const enemy = unit(state, "tank", 1, 30, 10);
    untouched(state, upgrade(state, 0, [enemy.id]));
  });

  it("rejects a kind the upgrade is not for", () => {
    const state = battlefield();
    state.players[0].credits = 2000;
    const soldier = unit(state, "soldier", 0, 10, 10);
    const tank = unit(state, "tank", 0, 12, 10);
    const gun = unit(state, "artillery", 0, 14, 10);
    untouched(state, upgrade(state, 0, [soldier.id]));
    untouched(state, upgrade(state, 0, [gun.id], "tank-cannon"));
    untouched(state, upgrade(state, 0, [tank.id], "siege-shells"));
  });

  it("rejects the whole order when one named unit is ineligible", () => {
    const state = battlefield();
    const tank = unit(state, "tank", 0, 10, 10);
    const enemy = unit(state, "tank", 1, 30, 10);
    untouched(state, upgrade(state, 0, [tank.id, enemy.id]));
  });

  it.each([
    ["empty list", []],
    ["duplicate ids", "dup"],
    ["fractional id", [1.5]],
    ["string id", ["3"]],
    ["missing entity", [999999]],
    ["not a list", 5],
  ])("rejects malformed ids: %s", (_name, ids) => {
    const state = battlefield();
    const tank = unit(state, "tank", 0, 10, 10);
    const entityIds = ids === "dup" ? [tank.id, tank.id] : ids;
    untouched(state, upgrade(state, 0, [], "tank-cannon", { entityIds }));
  });

  it("rejects an unknown upgrade, unexpected fields and a finished match", () => {
    const state = battlefield();
    const tank = unit(state, "tank", 0, 10, 10);
    untouched(state, upgrade(state, 0, [tank.id], "laser" as UnitUpgradeKind));
    untouched(state, upgrade(state, 0, [tank.id], "tank-cannon", { cost: 0 }));
    state.outcome = "red";
    untouched(state, upgrade(state, 0, [tank.id]));
  });

  it("rejects a dead unit", () => {
    const state = battlefield();
    const tank = unit(state, "tank", 0, 10, 10);
    tank.health = 0;
    untouched(state, upgrade(state, 0, [tank.id]));
  });

  it("rejects when credits cannot cover the whole order, spending nothing", () => {
    const state = battlefield();
    const tanks = [10, 12].map((y) => unit(state, "tank", 0, 10, y));
    state.players[0].credits = TANK_COST + 50;
    const result = untouched(
      state,
      upgrade(
        state,
        0,
        tanks.map((t) => t.id),
      ),
    );
    expect(result).toEqual({ ok: false, reason: "Not enough credits." });
  });

  it("reserves credits for orders already queued this tick", () => {
    const state = battlefield();
    const [a, b] = [10, 12].map((y) => unit(state, "tank", 0, 10, y));
    state.players[0].credits = 150;
    expect(submitCommand(state, upgrade(state, 0, [a!.id])).ok).toBe(true);
    expect(submitCommand(state, upgrade(state, 0, [b!.id]))).toEqual({
      ok: false,
      reason: "Not enough credits.",
    });
    step(state);
    expect(state.players[0].credits).toBe(50);
    expect(b!.upgradeReadyTick).toBeUndefined();
  });

  it("rejects a unit already named in a queued order, reserving it once", () => {
    const state = battlefield();
    const [a, b] = [10, 12].map((y) => unit(state, "tank", 0, 10, y));
    state.players[0].credits = 2 * TANK_COST;
    expect(submitCommand(state, upgrade(state, 0, [a!.id])).ok).toBe(true);
    for (const ids of [[a!.id], [b!.id, a!.id]])
      expect(submitCommand(state, upgrade(state, 0, ids))).toEqual({
        ok: false,
        reason: "Tank Cannon is already ordered.",
      });
    // The refused orders reserved nothing, so the other Tank is affordable.
    expect(submitCommand(state, upgrade(state, 0, [b!.id])).ok).toBe(true);
    step(state);
    expect(state.players[0].credits).toBe(0);
    expect(a!.upgradeReadyTick).toBeDefined();
    expect(b!.upgradeReadyTick).toBeDefined();
  });

  it("rejects a unit named in an order scheduled for a later tick", () => {
    const state = battlefield();
    const tank = unit(state, "tank", 0, 10, 10);
    const later = { tick: state.tick + 50 };
    submitCommand(state, upgrade(state, 0, [tank.id], "tank-cannon", later));
    expect(submitCommand(state, upgrade(state, 0, [tank.id])).ok).toBe(false);
    advance(state, 51);
    expect(tank.upgradeReadyTick).toBeDefined();
  });

  it("rejects a unit that is already upgrading or upgraded, with a reason", () => {
    const state = battlefield();
    const tank = unit(state, "tank", 0, 10, 10);
    submitCommand(state, upgrade(state, 0, [tank.id]));
    step(state);
    const credits = state.players[0].credits;
    expect(submitCommand(state, upgrade(state, 0, [tank.id]))).toEqual({
      ok: false,
      reason: "Tank Cannon is already being installed.",
    });
    advance(state, TANK_TICKS + 1);
    expect(submitCommand(state, upgrade(state, 0, [tank.id]))).toEqual({
      ok: false,
      reason: "Tank Cannon is already installed.",
    });
    expect(state.players[0].credits).toBe(credits);
  });
});

describe("unit upgrade orders that go stale before they run", () => {
  /** Queues one order for two Tanks, then lets `spoil` change the game. */
  function spoiledOrder(spoil: (state: GameState, tanks: Entity[]) => void) {
    const state = battlefield();
    const tanks = [10, 12].map((y) => unit(state, "tank", 0, 10, y));
    const ids = tanks.map((t) => t.id);
    expect(submitCommand(state, upgrade(state, 0, ids)).ok).toBe(true);
    spoil(state, tanks);
    const credits = state.players[0].credits;
    step(state);
    expect(state.players[0].credits).toBe(credits);
    expect(tanks.map((t) => t.upgradeReadyTick)).toEqual([
      undefined,
      undefined,
    ]);
  }

  it("does nothing and charges nothing when one named unit died", () => {
    spoiledOrder((_state, tanks) => {
      tanks[1]!.health = 0;
    });
  });

  it("does nothing when the credits no longer cover the whole order", () => {
    spoiledOrder((state) => {
      state.players[0].credits = TANK_COST + 50;
    });
  });

  it("does nothing when a queued order names a unit twice", () => {
    // Submission refuses this; only an edited snapshot could hold it.
    spoiledOrder((state, tanks) => {
      const queued = state.commands[0] as unknown as { entityIds: number[] };
      queued.entityIds = [tanks[0]!.id, tanks[0]!.id];
    });
  });

  it("keeps the price when an upgrading unit is destroyed (no refund)", () => {
    const state = battlefield();
    const tank = unit(state, "tank", 0, 10, 10);
    const credits = state.players[0].credits;
    submitCommand(state, upgrade(state, 0, [tank.id]));
    step(state);
    tank.health = 0;
    advance(state, 5);
    expect(state.entities.some((e) => e.id === tank.id)).toBe(false);
    expect(state.players[0].credits).toBe(credits - TANK_COST);
  });
});

describe("unit upgrade summary (what the buttons show)", () => {
  it("lists the eligible ids and the total price for a mixed selection", () => {
    const state = battlefield();
    const tank = unit(state, "tank", 0, 10, 10);
    const second = unit(state, "tank", 0, 10, 12);
    const soldier = unit(state, "soldier", 0, 10, 14);
    const enemy = unit(state, "tank", 1, 30, 10);
    const summary = unitUpgradeSummary(state, 0, "tank-cannon", [
      tank.id,
      second.id,
      second.id,
      soldier.id,
      enemy.id,
    ]);
    expect(summary).toMatchObject({
      ids: [tank.id, second.id],
      cost: 2 * TANK_COST,
      alreadyBought: 0,
    });
    expect(summary.reason).toBeUndefined();
  });

  it("leaves out units whose order is still queued", () => {
    const state = battlefield();
    const [a, b] = [10, 12].map((y) => unit(state, "tank", 0, 10, y));
    submitCommand(state, upgrade(state, 0, [a!.id]));
    expect(
      unitUpgradeSummary(state, 0, "tank-cannon", [a!.id, b!.id]),
    ).toMatchObject({ ids: [b!.id], cost: TANK_COST, alreadyBought: 1 });
    expect(unitUpgradeSummary(state, 0, "tank-cannon", [a!.id]).reason).toBe(
      "Tank Cannon is already ordered.",
    );
  });

  it("explains why nothing can be bought", () => {
    const state = battlefield();
    const tank = unit(state, "tank", 0, 10, 10);
    const soldier = unit(state, "soldier", 0, 10, 12);
    expect(
      unitUpgradeSummary(state, 0, "tank-cannon", [soldier.id]).reason,
    ).toBe("Select your own Tanks.");
    submitCommand(state, upgrade(state, 0, [tank.id]));
    step(state);
    const done = unitUpgradeSummary(state, 0, "tank-cannon", [tank.id]);
    expect(done.ids).toEqual([]);
    expect(done.alreadyBought).toBe(1);
    expect(done.reason).toBe("Tank Cannon is already being installed.");
  });
});

describe("unit upgrades and saved games", () => {
  it("continues identically from a snapshot taken mid-upgrade", () => {
    const state = battlefield();
    const tank = unit(state, "tank", 0, 10, 10);
    submitCommand(state, upgrade(state, 0, [tank.id]));
    advance(state, 60);
    const copy = restore(serialize(state));
    advance(state, 300);
    advance(copy, 300);
    expect(hashState(copy)).toBe(hashState(state));
    const restored = copy.entities.find((e) => e.id === tank.id)!;
    expect(weaponDamage(copy, restored)).toBe(75);
  });

  it("continues identically from a snapshot taken with the order still queued", () => {
    const state = battlefield();
    const tank = unit(state, "tank", 0, 10, 10);
    submitCommand(state, upgrade(state, 0, [tank.id]));
    const copy = restore(serialize(state));
    advance(state, 250);
    advance(copy, 250);
    expect(hashState(copy)).toBe(hashState(state));
  });

  it("loads snapshots made before unit upgrades existed", () => {
    const state = battlefield();
    unit(state, "tank", 0, 10, 10);
    const copy = restore(serialize(state));
    expect(copy.entities.every((e) => e.upgradeReadyTick === undefined)).toBe(
      true,
    );
  });

  it.each([
    ["a non-integer tick", 1.5],
    ["a negative tick", -5],
    ["a tick no purchase could produce", 3],
    ["a string", "soon"],
  ])("rejects a snapshot with %s as upgrade progress", (_name, value) => {
    const state = battlefield();
    const tank = unit(state, "tank", 0, 10, 10);
    advance(state, 5);
    (tank as unknown as Record<string, unknown>).upgradeReadyTick = value;
    expect(() => restore(serialize(state))).toThrow(
      "Invalid unit upgrade state",
    );
  });

  it("rejects upgrade progress on a kind that has no upgrade", () => {
    const state = battlefield();
    const soldier = unit(state, "soldier", 0, 10, 10);
    advance(state, TANK_TICKS + 10);
    soldier.upgradeReadyTick = TANK_TICKS + 5;
    expect(() => restore(serialize(state))).toThrow(
      "Invalid unit upgrade state",
    );
  });

  it("rejects a queued upgrade order with an unknown upgrade", () => {
    const state = battlefield();
    const tank = unit(state, "tank", 0, 10, 10);
    submitCommand(state, upgrade(state, 0, [tank.id]));
    (state.commands[0] as unknown as Record<string, unknown>).upgrade = "laser";
    expect(() => restore(serialize(state))).toThrow(
      "Invalid unit upgrade command",
    );
  });
});

describe("unit upgrades and fog of war", () => {
  const observed = (state: GameState, entity: Entity) =>
    observe(state, 0).entities.find((e) => e.id === entity.id)!;

  it("shows an enemy's upgrade phase but not when it was bought", () => {
    const state = battlefield();
    state.players[1].credits = 1000;
    const [early, late] = [10, 12].map((y) => unit(state, "tank", 1, 30, y));
    submitCommand(state, upgrade(state, 1, [early!.id]));
    advance(state, 40);
    submitCommand(state, upgrade(state, 1, [late!.id]));
    step(state);
    const real = early!.upgradeReadyTick;

    const a = observed(state, early!);
    const b = observed(state, late!);
    expect(unitUpgradeComplete(state, a)).toBe(false);
    expect(a.upgradeReadyTick).toBe(b.upgradeReadyTick);
    expect(a.upgradeReadyTick).not.toBe(real);
    // Looking changes nothing, and the owner still sees the real timing.
    expect(early!.upgradeReadyTick).toBe(real);
    expect(
      observe(state, 1).entities.find((e) => e.id === early!.id)!
        .upgradeReadyTick,
    ).toBe(real);

    advance(state, TANK_TICKS);
    const done = observed(state, early!);
    expect(unitUpgradeComplete(state, done)).toBe(true);
    expect(done.upgradeReadyTick).toBe(observed(state, late!).upgradeReadyTick);
    expect(weaponDamage(state, done)).toBe(75);
  });

  it("gives an observed enemy values a snapshot would accept", () => {
    const state = battlefield();
    const red = unit(state, "tank", 1, 30, 10);
    submitCommand(state, upgrade(state, 1, [red.id]));
    for (const ticks of [1, TANK_TICKS]) {
      advance(state, ticks);
      const copy = {
        ...state,
        entities: state.entities.map((e) =>
          e.id === red.id ? observed(state, red) : e,
        ),
      };
      expect(() => restore(serialize(copy))).not.toThrow();
    }
  });

  it("leaves an enemy unit without an upgrade as it is", () => {
    const state = battlefield();
    const red = unit(state, "tank", 1, 30, 10);
    expect(observed(state, red).upgradeReadyTick).toBeUndefined();
  });
});
