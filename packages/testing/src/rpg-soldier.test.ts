import { describe, expect, it } from "vitest";
import type { Entity, EntityKind, GameState, PlayerId } from "@bac/shared";
import { TILE } from "@bac/shared";
import {
  DEFINITIONS,
  TARGET_RULES,
  targetClass,
  tileCenter,
  validateTargetRules,
} from "@bac/content";
import {
  autoTargetable,
  canTarget,
  createGame,
  hashState,
  orderTargetCheck,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { advance } from "./index";
import { exploreAll } from "./explore";

const rpg = DEFINITIONS["rpg-soldier"];
const reason = TARGET_RULES["rpg-soldier"]!.reason;
// Rockets are a cannon weapon: 125% against a Tank's heavy armor (#146),
// full damage against Artillery and Harvesters (light armor).
const ROCKET_VS_TANK = 150;
const other = (owner: PlayerId): PlayerId => (owner === 0 ? 1 : 0);

/**
 * A field with only the two headquarters and an RPG soldier for `owner`, on a
 * battlefield both sides have scouted (fog of war is not what is measured).
 */
function field(owner: PlayerId = 0) {
  const state = exploreAll(createGame());
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const launcher = spawnEntity(state, "rpg-soldier", owner, tileCenter(12, 6));
  return { state, launcher };
}

function spawnNear(
  state: GameState,
  kind: EntityKind,
  owner: PlayerId,
  from: Entity,
  dx: number,
  dy = 0,
): Entity {
  return spawnEntity(state, kind, owner, { x: from.x + dx, y: from.y + dy });
}

function order(
  state: GameState,
  playerId: PlayerId,
  entityIds: number[],
  targetId: number,
) {
  return submitCommand(state, {
    type: "attack",
    entityIds,
    targetId,
    playerId,
    tick: state.tick,
  });
}

describe("RPG soldier", () => {
  it("costs its price at the headquarters and joins the army after its build time", () => {
    const state = createGame();
    const produce = {
      type: "produce",
      kind: "rpg-soldier",
      headquartersId: headquarters(state, 0)!.id,
      playerId: 0,
      tick: state.tick,
    } as const;
    state.players[0].credits = rpg.cost - 1;
    expect(submitCommand(state, produce).ok).toBe(false);
    state.players[0].credits = rpg.cost;
    expect(submitCommand(state, produce).ok).toBe(true);
    step(state);
    expect(state.players[0].credits).toBe(0);
    advance(state, rpg.buildTicks);
    expect(state.entities.filter((e) => e.kind === "rpg-soldier")).toHaveLength(
      1,
    );
  });

  it("fires a cannon weapon with light armor, so a rocket deals 150 to a Tank", () => {
    expect(rpg.weapon).toBe("cannon");
    expect(rpg.armor).toBe("light");
    expect(Math.floor((rpg.damage * 125 + 50) / 100)).toBe(ROCKET_VS_TANK);
  });

  it("classifies Tanks, Artillery and Harvesters as vehicles, other units as infantry", () => {
    expect(
      ["tank", "artillery", "harvester"].map((k) =>
        targetClass(k as EntityKind),
      ),
    ).toEqual(["vehicle", "vehicle", "vehicle"]);
    expect(
      ["soldier", "shielded-sentinel", "medic", "rpg-soldier"].map((k) =>
        targetClass(k as EntityKind),
      ),
    ).toEqual(["infantry", "infantry", "infantry", "infantry"]);
    expect(
      ["headquarters", "turret", "sniper-tower"].map((k) =>
        targetClass(k as EntityKind),
      ),
    ).toEqual(["building", "building", "building"]);
  });

  it.each([0, 1] as const)(
    "picks the vehicle over nearer infantry by itself, for owner %i",
    (owner) => {
      const { state, launcher } = field(owner);
      const sentinel = spawnNear(
        state,
        "soldier",
        other(owner),
        launcher,
        1500,
      );
      const tank = spawnNear(state, "tank", other(owner), launcher, 3000);
      for (const e of [sentinel, tank]) e.nextAttack = 1_000_000;
      step(state);
      expect(tank.health).toBe(tank.maxHealth - ROCKET_VS_TANK);
      expect(sentinel.health).toBe(sentinel.maxHealth);
    },
  );

  it.each(["tank", "artillery", "harvester"] as const)(
    "fires by itself at an enemy %s in range",
    (kind) => {
      const { state, launcher } = field();
      const vehicle = spawnNear(state, kind, 1, launcher, 3000);
      vehicle.nextAttack = 1_000_000;
      step(state);
      expect(vehicle.health).toBe(
        vehicle.maxHealth - (kind === "tank" ? ROCKET_VS_TANK : rpg.damage),
      );
    },
  );

  it.each([0, 1] as const)(
    "never fires at enemy infantry by itself, even while they shoot it, for owner %i",
    (owner) => {
      const { state, launcher } = field(owner);
      const sentinel = spawnNear(
        state,
        "soldier",
        other(owner),
        launcher,
        2000,
      );
      for (let i = 0; i < 120 && launcher.health > 0; i++) step(state);
      expect(launcher.health).toBeLessThan(launcher.maxHealth);
      expect(sentinel.health).toBe(sentinel.maxHealth);
      expect(
        state.events.some(
          (e) => e.type === "shot" && e.entityId === launcher.id,
        ),
      ).toBe(false);
    },
  );

  it("does not pick buildings by itself", () => {
    const { state, launcher } = field();
    const turret = spawnEntity(state, "turret", 1, tileCenter(15, 6));
    turret.nextAttack = 1_000_000;
    for (let i = 0; i < 80; i++) step(state);
    expect(turret.health).toBe(turret.maxHealth);
    expect(launcher.order.type).toBe("idle");
  });

  it.each([0, 1] as const)(
    "accepts an attack order on an enemy building and fires at it, for owner %i",
    (owner) => {
      const { state, launcher } = field(owner);
      const turret = spawnNear(state, "turret", other(owner), launcher, 3000);
      turret.nextAttack = 1_000_000;
      expect(order(state, owner, [launcher.id], turret.id)).toEqual({
        ok: true,
      });
      step(state);
      step(state);
      expect(turret.health).toBe(turret.maxHealth - rpg.damage);
    },
  );

  it.each([0, 1] as const)(
    "refuses an attack order on enemy infantry with a reason, for owner %i",
    (owner) => {
      const { state, launcher } = field(owner);
      const sentinel = spawnNear(
        state,
        "soldier",
        other(owner),
        launcher,
        2000,
      );
      expect(order(state, owner, [launcher.id], sentinel.id)).toEqual({
        ok: false,
        reason,
      });
      // A selection that mixes it with Sentinels is refused as a whole too;
      // the browser splits such a selection before sending orders.
      const ally = spawnNear(state, "soldier", owner, launcher, 0, 600);
      expect(order(state, owner, [launcher.id, ally.id], sentinel.id)).toEqual({
        ok: false,
        reason,
      });
      expect(order(state, owner, [ally.id], sentinel.id)).toEqual({ ok: true });
    },
  );

  it("reaches a Tank from a distance at which the Tank cannot reach it", () => {
    const reach = rpg.range + DEFINITIONS.tank.radius;
    const tankReach = DEFINITIONS.tank.range + rpg.radius;
    expect(reach).toBeGreaterThan(tankReach);
    for (const [gap, hits] of [
      [reach, true],
      [reach + 1, false],
    ] as const) {
      const { state, launcher } = field();
      const tank = spawnNear(state, "tank", 1, launcher, gap);
      for (let i = 0; i < 30; i++) step(state);
      expect(tank.health < tank.maxHealth).toBe(hits);
      // The Tank, holding position, never fires back from this distance.
      expect(launcher.health).toBe(launcher.maxHealth);
    }
  });

  it("sees, under fog of war, a Tank at the edge of its reach and fires at it", () => {
    // Its sight covers any target its rockets can legally reach.
    const largest = Math.max(
      ...Object.values(DEFINITIONS)
        .filter((d) => d.category === "unit")
        .map((d) => d.radius),
    );
    expect(rpg.vision).toBeGreaterThanOrEqual(
      rpg.range + largest + Math.ceil((TILE * Math.SQRT2) / 2),
    );
    // On a battlefield nobody has scouted, the RPG soldier's own sight reveals
    // a Tank standing at the farthest distance its rockets reach.
    for (const owner of [0, 1] as const) {
      const state = createGame();
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      const launcher = spawnEntity(
        state,
        "rpg-soldier",
        owner,
        tileCenter(owner === 0 ? 30 : 41, owner === 0 ? 41 : 6),
      );
      const tank = spawnNear(
        state,
        "tank",
        other(owner),
        launcher,
        (owner === 0 ? 1 : -1) * (rpg.range + DEFINITIONS.tank.radius),
      );
      tank.nextAttack = 1_000_000;
      for (let i = 0; i < 30; i++) step(state);
      expect(tank.health, `owner ${owner}`).toBe(
        tank.maxHealth - ROCKET_VS_TANK,
      );
    }
  });

  it("cannot be ordered at an enemy vehicle hidden by fog of war", () => {
    for (const owner of [0, 1] as const) {
      const state = createGame();
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      // Beside its own headquarters; the enemy's base is unexplored at the start.
      const launcher = spawnEntity(
        state,
        "rpg-soldier",
        owner,
        tileCenter(owner === 0 ? 12 : 59, owner === 0 ? 37 : 10),
      );
      const tank = spawnEntity(
        state,
        "tank",
        other(owner),
        tileCenter(owner === 0 ? 59 : 12, owner === 0 ? 10 : 37),
      );
      // The same refusal as for a missing target, so the order reveals nothing.
      expect(order(state, owner, [launcher.id], tank.id)).toEqual({
        ok: false,
        reason: "Choose an enemy target.",
      });
    }
  });

  it("never fires at a flying unit (aircraft or drone), by itself or when ordered", () => {
    for (const kind of ["aircraft", "anti-tank-drone"] as const) {
      expect(targetClass(kind)).toBe("air");
      for (const owner of [0, 1] as const) {
        const { state, launcher } = field(owner);
        const flyer = spawnNear(state, kind, other(owner), launcher, 2000);
        flyer.order = { type: "idle" };
        flyer.nextAttack = 1_000_000;
        // The layer rule (#131) refuses it before the RPG's own rule.
        expect(order(state, owner, [launcher.id], flyer.id)).toEqual({
          ok: false,
          reason: "Selected units cannot hit that target.",
        });
        for (let i = 0; i < 30; i++) step(state);
        expect(flyer.health, `${kind}, owner ${owner}`).toBe(flyer.maxHealth);
      }
    }
  });

  it("escorting a Harvester, it engages only vehicles", () => {
    const { state, launcher } = field();
    const harvester = spawnNear(state, "harvester", 0, launcher, 0, 1000);
    harvester.order = { type: "idle" };
    const sentinel = spawnNear(state, "soldier", 1, launcher, 1500);
    sentinel.nextAttack = 1_000_000;
    expect(
      submitCommand(state, {
        type: "escort",
        entityIds: [launcher.id],
        targetId: harvester.id,
        playerId: 0,
        tick: state.tick,
      }).ok,
    ).toBe(true);
    for (let i = 0; i < 40; i++) step(state);
    expect(sentinel.health).toBe(sentinel.maxHealth);
    const tank = spawnNear(state, "tank", 1, launcher, 2500, -500);
    tank.nextAttack = 1_000_000;
    for (let i = 0; i < 2; i++) step(state);
    expect(tank.health).toBe(tank.maxHealth - ROCKET_VS_TANK);
  });

  it("continues identically from a snapshot taken mid-fight", () => {
    const setup = () => {
      const { state, launcher } = field();
      spawnNear(state, "tank", 1, launcher, 3500);
      spawnNear(state, "soldier", 1, launcher, 2500, 500);
      return state;
    };
    const continuous = setup();
    for (let i = 0; i < 90; i++) step(continuous);
    const resumed = setup();
    for (let i = 0; i < 40; i++) step(resumed);
    const restored = restore(serialize(resumed));
    for (let i = 40; i < 90; i++) step(restored);
    expect(hashState(restored)).toBe(hashState(continuous));
  });

  it("decides every kind as a target, by itself and when ordered, from one complete table", () => {
    // Typed over EntityKind, so a new kind fails the typecheck until it has a
    // row. Both shared rules decide: the layer rule (#131) and TARGET_RULES.
    const TABLE: Record<EntityKind, { auto: boolean; ordered: boolean }> = {
      "tunnel-entrance": { auto: false, ordered: true },
      tank: { auto: true, ordered: true },
      artillery: { auto: true, ordered: true },
      harvester: { auto: true, ordered: true },
      "heavy-harvester": { auto: true, ordered: true },
      bulldozer: { auto: true, ordered: true },
      gunboat: { auto: true, ordered: true },
      refinery: { auto: false, ordered: true },
      port: { auto: false, ordered: true },
      headquarters: { auto: false, ordered: true },
      turret: { auto: false, ordered: true },
      "sniper-tower": { auto: false, ordered: true },
      "iron-dome": { auto: false, ordered: true },
      soldier: { auto: false, ordered: false },
      "shielded-sentinel": { auto: false, ordered: false },
      medic: { auto: false, ordered: false },
      "robot-dog": { auto: false, ordered: false },
      grenadier: { auto: false, ordered: false },
      "rpg-soldier": { auto: false, ordered: false },
      aircraft: { auto: false, ordered: false },
      "anti-tank-drone": { auto: false, ordered: false },
    };
    expect(Object.keys(TABLE).sort()).toEqual(
      (Object.keys(DEFINITIONS) as EntityKind[]).sort(),
    );
    for (const [kind, row] of Object.entries(TABLE) as [
      EntityKind,
      { auto: boolean; ordered: boolean },
    ][]) {
      const layer = canTarget({ kind: "rpg-soldier" }, { kind });
      expect(layer && autoTargetable("rpg-soldier", kind), kind).toBe(row.auto);
      expect(layer && orderTargetCheck("rpg-soldier", kind).ok, kind).toBe(
        row.ordered,
      );
    }
  });

  it("rejects target rules without a weapon, a reason, or with automatic targets that cannot be ordered", () => {
    const valid = TARGET_RULES["rpg-soldier"]!;
    expect(() =>
      validateTargetRules(DEFINITIONS, { harvester: valid }),
    ).toThrow();
    expect(() =>
      validateTargetRules(DEFINITIONS, {
        "rpg-soldier": { ...valid, reason: "" },
      }),
    ).toThrow();
    expect(() =>
      validateTargetRules(DEFINITIONS, {
        "rpg-soldier": { ...valid, ordered: ["building"] },
      }),
    ).toThrow();
    expect(() => validateTargetRules(DEFINITIONS, TARGET_RULES)).not.toThrow();
  });
});
