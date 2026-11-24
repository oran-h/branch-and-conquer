import { describe, expect, it } from "vitest";
import {
  AIRSTRIKE_DAMAGE,
  ARMOR_LABELS,
  DAMAGE_PERCENT,
  DEFINITIONS,
  HEALERS,
  MINE_DAMAGE,
  WEAPON_LABELS,
  airstrikeDuration,
  tileCenter,
  validateDefinitions,
} from "@bac/content";
import type {
  ArmorClass,
  Entity,
  EntityKind,
  GameState,
  PlayerId,
  UnitDefinition,
  WeaponClass,
} from "@bac/shared";
import { TILE } from "@bac/shared";
import {
  createGame,
  hashState,
  headquarters,
  restore,
  serialize,
  shotDamage,
  spawnEntity,
  step,
  submitCommand,
  weaponDamage,
} from "@bac/simulation";
import type { DamageObserver } from "@bac/simulation";
import { exploreAll } from "./explore";
import { advance } from "./index";

/**
 * Armor and damage types (#146). Every shot from a unit or defense is scaled
 * by one integer percentage chosen by the attacker's weapon class and the
 * target's armor class, after research and before shields, rounded half up
 * once and never below 1. Mines and airstrikes are not scaled.
 *
 * The expected numbers below are written out by hand rather than derived from
 * the table, so a change to the table or to the rounding rule is a deliberate
 * decision that updates this file.
 */

const KINDS = Object.keys(DEFINITIONS) as EntityKind[];

const EXPECTED_CLASSES: Record<
  EntityKind,
  { weapon: WeaponClass | null; armor: ArmorClass }
> = {
  "anti-tank-drone": { weapon: null, armor: "light" },
  soldier: { weapon: "rifle", armor: "light" },
  "shielded-sentinel": { weapon: "rifle", armor: "light" },
  medic: { weapon: "rifle", armor: "light" },
  "rpg-soldier": { weapon: "cannon", armor: "light" },
  grenadier: { weapon: "explosive", armor: "light" },
  harvester: { weapon: null, armor: "light" },
  "robot-dog": { weapon: null, armor: "light" },
  bulldozer: { weapon: null, armor: "heavy" },
  "heavy-harvester": { weapon: null, armor: "heavy" },
  tank: { weapon: "cannon", armor: "heavy" },
  artillery: { weapon: "cannon", armor: "light" },
  // Rockets since the Attack Helicopter (#328): a tank hunter.
  aircraft: { weapon: "cannon", armor: "light" },
  turret: { weapon: "rifle", armor: "structure" },
  "sniper-tower": { weapon: "cannon", armor: "structure" },
  "iron-dome": { weapon: "cannon", armor: "structure" },
  "tunnel-entrance": { weapon: null, armor: "structure" },
  headquarters: { weapon: null, armor: "structure" },
  refinery: { weapon: null, armor: "structure" },
  port: { weapon: null, armor: "structure" },
  gunboat: { weapon: "cannon", armor: "light" },
};

const EXPECTED_PERCENT: Record<WeaponClass, Record<ArmorClass, number>> = {
  rifle: { light: 100, heavy: 50, structure: 100 },
  cannon: { light: 100, heavy: 125, structure: 100 },
  explosive: { light: 100, heavy: 50, structure: 100 },
};

/** Only both headquarters remain, far out of every fixture's reach. */
/**
 * Only the headquarters, on a battlefield both sides have scouted (fog of war
 * is not under test here), so units placed directly can see and attack.
 */
function emptyField(): GameState {
  const state = exploreAll(createGame());
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

function other(owner: PlayerId): PlayerId {
  return owner === 0 ? 1 : 0;
}

/** A target that never fires back and never wanders off. */
function passive(
  state: GameState,
  kind: EntityKind,
  owner: PlayerId,
  x: number,
  y: number,
): Entity {
  const unit = spawnEntity(state, kind, owner, tileCenter(x, y));
  unit.order = { type: "idle" };
  unit.nextAttack = Number.MAX_SAFE_INTEGER;
  return unit;
}

function attack(state: GameState, attacker: Entity, target: Entity): void {
  // Defenses take no orders; they fire at the nearest enemy on their own.
  if (DEFINITIONS[attacker.kind].category === "building") return;
  expect(
    submitCommand(state, {
      type: "attack",
      playerId: attacker.owner,
      tick: state.tick,
      entityIds: [attacker.id],
      targetId: target.id,
    }),
  ).toEqual({ ok: true });
}

/** Buys Sentinel Weapons with a legal command and waits until it applies. */
function completeResearch(state: GameState, owner: PlayerId): void {
  expect(
    submitCommand(state, {
      type: "research",
      tick: state.tick,
      playerId: owner,
      headquartersId: headquarters(state, owner)!.id,
      upgrade: "sentinel-weapons",
    }),
  ).toEqual({ ok: true });
  advance(state, 600);
}

/**
 * Lets `attacker` shoot a passive `targetKind` until it is destroyed through
 * the normal step loop. Returns the shot count and the health and shield lost
 * on every shot, read from the target itself.
 */
function duel(
  attackerKind: EntityKind,
  targetKind: EntityKind,
  owner: PlayerId,
  options: { researched?: boolean; targetShield?: number } = {},
): { shots: number; hits: number[]; destroyed: boolean } {
  const state = emptyField();
  if (options.researched) completeResearch(state, owner);
  const attacker = spawnEntity(state, attackerKind, owner, tileCenter(18, 7));
  attacker.order = { type: "idle" };
  const target = passive(state, targetKind, other(owner), 20, 7);
  if (options.targetShield !== undefined) {
    target.shield = options.targetShield;
    target.maxShield = options.targetShield;
  }
  attack(state, attacker, target);
  const hits: number[] = [];
  let shots = 0;
  for (let i = 0; i < 20_000 && target.health > 0; i++) {
    const before = target.health + target.shield;
    step(state);
    const fired = state.events.filter(
      (e) =>
        e.type === "shot" &&
        e.entityId === attacker.id &&
        e.tick === state.tick - 1,
    ).length;
    shots += fired;
    if (fired) hits.push(before - (target.health + target.shield));
  }
  return {
    shots,
    hits,
    destroyed: !state.entities.some((e) => e.id === target.id),
  };
}

describe("armor and damage types: content", () => {
  it("gives every definition the approved weapon and armor class", () => {
    expect([...KINDS].sort()).toEqual(Object.keys(EXPECTED_CLASSES).sort());
    for (const kind of KINDS) {
      const def = DEFINITIONS[kind];
      expect({ kind, armor: def.armor, weapon: def.weapon }).toEqual({
        kind,
        ...EXPECTED_CLASSES[kind],
      });
      // An unarmed piece has no weapon class; an armed one always has one.
      expect(def.weapon === null).toBe(def.damage === 0);
    }
  });

  it("defines one frozen integer percentage table with the approved values", () => {
    expect(DAMAGE_PERCENT).toEqual(EXPECTED_PERCENT);
    expect(Object.isFrozen(DAMAGE_PERCENT)).toBe(true);
    for (const weapon of ["rifle", "cannon", "explosive"] as const)
      expect(Object.isFrozen(DAMAGE_PERCENT[weapon])).toBe(true);
  });

  it("names every class for players", () => {
    expect(WEAPON_LABELS).toEqual({
      rifle: "Rifle",
      cannon: "Cannon",
      explosive: "Explosive",
    });
    expect(ARMOR_LABELS).toEqual({
      light: "Light",
      heavy: "Heavy",
      structure: "Structure",
    });
  });

  it("leaves every other unit and building statistic unchanged", () => {
    // Scope excludes retuning: the classes are the only new knob.
    const stats = (def: UnitDefinition) => [
      def.health,
      def.shield,
      def.damage,
      def.range,
      def.cooldown,
      def.cost,
      def.buildTicks,
      def.speed,
      def.radius,
    ];
    expect(
      Object.fromEntries(KINDS.map((k) => [k, stats(DEFINITIONS[k])])),
    ).toEqual({
      headquarters: [2400, 0, 0, 0, 0, 0, 0, 0, 1350],
      refinery: [360, 0, 0, 0, 0, 300, 240, 0, 450],
      "tunnel-entrance": [350, 0, 0, 0, 0, 0, 40, 0, 400],
      soldier: [110, 0, 13, 3000, 15, 90, 100, 85, 185],
      artillery: [240, 0, 100, 32000, 160, 2500, 360, 55, 430],
      // Retuned as the Attack Helicopter (#328).
      aircraft: [350, 0, 50, 3200, 30, 550, 400, 150, 250],
      "anti-tank-drone": [90, 0, 0, 180, 1, 500, 150, 240, 180],
      tank: [450, 0, 60, 3500, 45, 300, 300, 55, 300],
      "shielded-sentinel": [110, 100, 13, 3000, 15, 150, 150, 70, 185],
      harvester: [280, 0, 0, 0, 0, 220, 180, 60, 290],
      "robot-dog": [75, 0, 0, 0, 0, 200, 50, 115, 175],
      "heavy-harvester": [420, 0, 0, 0, 0, 400, 300, 45, 300],
      turret: [400, 0, 12, 4000, 10, 270, 240, 0, 450],
      "sniper-tower": [300, 0, 60, 7000, 80, 300, 300, 0, 450],
      "iron-dome": [250, 0, 400, 6000, 30, 300, 280, 0, 450],
      medic: [130, 0, 5, 4000, 20, 120, 120, 85, 185],
      bulldozer: [200, 0, 0, 0, 0, 120, 100, 75, 295],
      "rpg-soldier": [130, 0, 120, 3700, 60, 150, 120, 75, 185],
      grenadier: [140, 0, 15, 3000, 20, 150, 120, 80, 185],
      port: [500, 0, 0, 0, 0, 300, 300, 0, 600],
      gunboat: [260, 0, 40, 4000, 30, 250, 300, 60, 420],
    });
  });
});

describe("armor and damage types: validation", () => {
  /** The real definitions with one field of one kind replaced. */
  const withTank = (changes: Record<string, unknown>) =>
    ({
      ...DEFINITIONS,
      tank: { ...DEFINITIONS.tank, ...changes },
    }) as unknown as Record<EntityKind, UnitDefinition>;
  const withHarvester = (changes: Record<string, unknown>) =>
    ({
      ...DEFINITIONS,
      harvester: { ...DEFINITIONS.harvester, ...changes },
    }) as unknown as Record<EntityKind, UnitDefinition>;
  /** The real definitions with one field of the Tank removed. */
  const tankWithout = (field: "armor" | "weapon") => {
    const tank: Record<string, unknown> = { ...DEFINITIONS.tank };
    delete tank[field];
    return { ...DEFINITIONS, tank } as unknown as Record<
      EntityKind,
      UnitDefinition
    >;
  };
  /** The real table with one cell replaced or removed. */
  const withCell = (value: unknown) => {
    const rifle: Record<string, unknown> = { ...DAMAGE_PERCENT.rifle };
    if (value === undefined) delete rifle.heavy;
    else rifle.heavy = value;
    return { ...DAMAGE_PERCENT, rifle } as unknown as typeof DAMAGE_PERCENT;
  };

  it("accepts the shipped definitions and table", () => {
    expect(() => validateDefinitions(DEFINITIONS)).not.toThrow();
    expect(() =>
      validateDefinitions(DEFINITIONS, DAMAGE_PERCENT),
    ).not.toThrow();
  });

  it("rejects a definition without an armor class", () => {
    expect(() => validateDefinitions(tankWithout("armor"))).toThrow(/tank/);
  });

  it("rejects an unknown armor class", () => {
    expect(() => validateDefinitions(withTank({ armor: "reactive" }))).toThrow(
      /tank/,
    );
  });

  it("rejects an armed definition without a known weapon class", () => {
    expect(() => validateDefinitions(withTank({ weapon: null }))).toThrow(
      /tank/,
    );
    expect(() => validateDefinitions(withTank({ weapon: "laser" }))).toThrow(
      /tank/,
    );
    expect(() => validateDefinitions(tankWithout("weapon"))).toThrow(/tank/);
  });

  it("rejects a weapon class on a definition that deals no damage", () => {
    expect(() =>
      validateDefinitions(withHarvester({ weapon: "rifle" })),
    ).toThrow(/harvester/);
  });

  it("rejects a missing table cell", () => {
    expect(() => validateDefinitions(DEFINITIONS, withCell(undefined))).toThrow(
      /rifle.*heavy|heavy.*rifle/,
    );
  });

  it("rejects a non-integer table cell", () => {
    expect(() => validateDefinitions(DEFINITIONS, withCell(50.5))).toThrow(
      /rifle.*heavy|heavy.*rifle/,
    );
    expect(() => validateDefinitions(DEFINITIONS, withCell("50"))).toThrow(
      /rifle.*heavy|heavy.*rifle/,
    );
  });

  it("rejects a zero or negative table cell", () => {
    expect(() => validateDefinitions(DEFINITIONS, withCell(0))).toThrow(
      /rifle.*heavy|heavy.*rifle/,
    );
    expect(() => validateDefinitions(DEFINITIONS, withCell(-50))).toThrow(
      /rifle.*heavy|heavy.*rifle/,
    );
  });
});

describe("armor and damage types: damage of one shot", () => {
  /** Shot damage between freshly spawned pieces, attacker owned by `owner`. */
  const shot = (
    attackerKind: EntityKind,
    targetKind: EntityKind,
    owner: PlayerId = 0,
    state = emptyField(),
  ) => {
    const attacker = spawnEntity(state, attackerKind, owner, tileCenter(18, 7));
    const target = spawnEntity(
      state,
      targetKind,
      other(owner),
      tileCenter(20, 7),
    );
    return shotDamage(state, attacker, target);
  };

  it.each([0, 1] as const)(
    "scales the approved pairs, rounding half up once (attacker player %i)",
    (owner) => {
      expect({
        sentinelTank: shot("soldier", "tank", owner),
        sentinelSentinel: shot("soldier", "soldier", owner),
        shieldedTank: shot("shielded-sentinel", "tank", owner),
        tankTank: shot("tank", "tank", owner),
        tankSentinel: shot("tank", "soldier", owner),
        artilleryTank: shot("artillery", "tank", owner),
        artillerySentinel: shot("artillery", "soldier", owner),
        turretTank: shot("turret", "tank", owner),
        turretSentinel: shot("turret", "soldier", owner),
        // 5 × 50% = 2.5 rounds up to 3.
        medicTank: shot("medic", "tank", owner),
        medicSentinel: shot("medic", "soldier", owner),
        sniperSentinel: shot("sniper-tower", "soldier", owner),
        sniperTank: shot("sniper-tower", "tank", owner),
      }).toEqual({
        sentinelTank: 7,
        sentinelSentinel: 13,
        shieldedTank: 7,
        tankTank: 75,
        tankSentinel: 60,
        artilleryTank: 125,
        artillerySentinel: 100,
        turretTank: 6,
        turretSentinel: 12,
        medicTank: 3,
        medicSentinel: 5,
        sniperSentinel: 60,
        sniperTank: 75,
      });
    },
  );

  it("deals unchanged damage to every structure and none from unarmed pieces", () => {
    for (const attacker of KINDS)
      for (const target of ["headquarters", "turret", "sniper-tower"] as const)
        expect({ attacker, target, damage: shot(attacker, target) }).toEqual({
          attacker,
          target,
          damage: DEFINITIONS[attacker].damage,
        });
    for (const target of KINDS) {
      expect(shot("harvester", target)).toBe(0);
      expect(shot("headquarters", target)).toBe(0);
    }
  });

  it("matches the table for every attacker and target pair", () => {
    for (const attacker of KINDS)
      for (const target of KINDS) {
        const def = DEFINITIONS[attacker];
        // A secondary anti-air gun (#328) scales the damage against a flyer
        // first, rounded half up, before the armor table.
        const damage =
          def.airDamagePercent !== undefined &&
          DEFINITIONS[target].layer === "air"
            ? Math.floor((def.damage * def.airDamagePercent + 50) / 100)
            : def.damage;
        const expected =
          damage === 0
            ? 0
            : Math.max(
                1,
                Math.floor(
                  (damage *
                    EXPECTED_PERCENT[EXPECTED_CLASSES[attacker].weapon!][
                      EXPECTED_CLASSES[target].armor
                    ] +
                    50) /
                    100,
                ),
              );
        expect({ attacker, target, damage: shot(attacker, target) }).toEqual({
          attacker,
          target,
          damage: expected,
        });
      }
  });

  it.each([0, 1] as const)(
    "applies the class after the research bonus, rounding once (player %i researched)",
    (owner) => {
      const state = emptyField();
      completeResearch(state, owner);
      const sentinel = spawnEntity(state, "soldier", owner, tileCenter(18, 7));
      expect(weaponDamage(state, sentinel)).toBe(16);
      // (13 + 3) × 50% = 8; scaling 13 first would round to 7 + 3 = 10.
      expect(shot("soldier", "tank", owner, state)).toBe(8);
      expect(shot("shielded-sentinel", "tank", owner, state)).toBe(8);
      expect(shot("soldier", "soldier", owner, state)).toBe(16);
      expect(shot("soldier", "turret", owner, state)).toBe(16);
      // The opponent did not research.
      expect(shot("soldier", "tank", other(owner), state)).toBe(7);
    },
  );
});

describe("armor and damage types: fights through the step loop", () => {
  it.each([0, 1] as const)(
    "a Sentinel needs 65 shots of 7 to destroy a passive Tank (player %i)",
    (owner) => {
      // Before #146: 35 shots of 13.
      const result = duel("soldier", "tank", owner);
      expect(result.destroyed).toBe(true);
      expect(result.shots).toBe(65);
      expect(result.hits.slice(0, -1).every((hit) => hit === 7)).toBe(true);
    },
  );

  it.each([0, 1] as const)(
    "a researched Sentinel hits a Tank for 8 and needs 57 shots (player %i)",
    (owner) => {
      const result = duel("soldier", "tank", owner, { researched: true });
      expect(result.destroyed).toBe(true);
      expect(result.shots).toBe(57);
      expect(result.hits.slice(0, -1).every((hit) => hit === 8)).toBe(true);
    },
  );

  it.each([0, 1] as const)(
    "a Tank destroys a Tank with 6 shells of 75 (player %i)",
    (owner) => {
      // Before #146: 8 shells of 60.
      const result = duel("tank", "tank", owner);
      expect(result.destroyed).toBe(true);
      expect(result.shots).toBe(6);
      expect(result.hits.slice(0, -1).every((hit) => hit === 75)).toBe(true);
    },
  );

  it.each([0, 1] as const)(
    "a Tank still destroys a Sentinel in two shells (player %i)",
    (owner) => {
      const result = duel("tank", "soldier", owner);
      expect(result.destroyed).toBe(true);
      expect(result.shots).toBe(2);
      expect(result.hits[0]).toBe(60);
    },
  );

  it.each([0, 1] as const)(
    "a Turret hits a Tank for 6 per shot and a Sentinel for 12 (player %i)",
    (owner) => {
      const tank = duel("turret", "tank", owner);
      expect(tank.destroyed).toBe(true);
      expect(tank.shots).toBe(75);
      expect(tank.hits.slice(0, -1).every((hit) => hit === 6)).toBe(true);
      const sentinel = duel("turret", "soldier", owner);
      expect(sentinel.shots).toBe(10);
      expect(sentinel.hits.slice(0, -1).every((hit) => hit === 12)).toBe(true);
    },
  );

  it.each([0, 1] as const)(
    "a Sniper Tower kills a Sentinel in two shots and a Tank in six (player %i)",
    (owner) => {
      expect(duel("sniper-tower", "soldier", owner).shots).toBe(2);
      const tank = duel("sniper-tower", "tank", owner);
      expect(tank.shots).toBe(6);
      expect(tank.hits[0]).toBe(75);
    },
  );

  it("Artillery hits a Tank for 125 and a Sentinel for 100", () => {
    expect(duel("artillery", "tank", 0).hits[0]).toBe(125);
    expect(duel("artillery", "soldier", 1).hits[0]).toBe(100);
  });

  it("damages structures exactly as before", () => {
    // Structures stay at 100% for every weapon: siege pacing is unchanged.
    const sentinel = duel("soldier", "turret", 0);
    expect(sentinel.shots).toBe(Math.ceil(400 / 13));
    expect(sentinel.hits.slice(0, -1).every((hit) => hit === 13)).toBe(true);
    const tank = duel("tank", "sniper-tower", 1);
    expect(tank.shots).toBe(5);
    expect(tank.hits.slice(0, -1).every((hit) => hit === 60)).toBe(true);
  });
});

describe("armor and damage types: shields", () => {
  it("drains a shield by the scaled amount before any health is lost", () => {
    // No shipped heavy piece has a shield; giving one to a Tank shows that the
    // class applies before the shield and not only to health.
    const rifle = duel("soldier", "tank", 0, { targetShield: 100 });
    expect(rifle.hits.slice(0, 20).every((hit) => hit === 7)).toBe(true);
    const cannon = duel("tank", "tank", 1, { targetShield: 100 });
    expect(cannon.hits.slice(0, -1).every((hit) => hit === 75)).toBe(true);
    // 450 health + 100 shield at 75 per shell.
    expect(cannon.shots).toBe(8);
  });

  it("a Shielded Sentinel hit by a Tank loses its shield first, carries overflow to health, and never refills", () => {
    const state = emptyField();
    const tank = spawnEntity(state, "tank", 1, tileCenter(20, 7));
    const shielded = passive(state, "shielded-sentinel", 0, 18, 7);
    attack(state, tank, shielded);
    const seen: { shield: number; health: number }[] = [];
    for (let i = 0; i < 200 && seen.length < 2; i++) {
      step(state);
      if (
        state.events.some(
          (e) =>
            e.type === "shot" &&
            e.entityId === tank.id &&
            e.tick === state.tick - 1,
        )
      )
        seen.push({ shield: shielded.shield, health: shielded.health });
    }
    expect(seen).toEqual([
      { shield: 40, health: 110 },
      { shield: 0, health: 90 },
    ]);
    // Stop the Tank and wait: a spent shield stays spent.
    tank.nextAttack = Number.MAX_SAFE_INTEGER;
    advance(state, 400);
    expect(shielded.shield).toBe(0);
    expect(shielded.health).toBe(90);
  });

  it("a Shielded Sentinel's own rifle hits a Tank for 7", () => {
    const result = duel("shielded-sentinel", "tank", 1);
    expect(result.hits[0]).toBe(7);
    expect(result.shots).toBe(65);
  });
});

describe("armor and damage types: mines and airstrikes stay unscaled", () => {
  it.each(["harvester", "soldier", "artillery", "tank"] as const)(
    "a mine deals exactly MINE_DAMAGE to a %s",
    (kind) => {
      const state = emptyField();
      const unit = passive(state, kind, 0, 12, 20);
      state.mines.push({
        owner: 1,
        tileX: Math.floor(unit.x / TILE),
        tileY: Math.floor(unit.y / TILE),
      });
      step(state);
      expect(state.mines).toEqual([]);
      expect(unit.maxHealth - unit.health).toBe(MINE_DAMAGE);
    },
  );

  it("a mine never triggers on a structure", () => {
    const state = emptyField();
    const turret = passive(state, "turret", 0, 12, 20);
    state.mines.push({ owner: 1, tileX: 12, tileY: 20 });
    advance(state, 5);
    expect(state.mines).toHaveLength(1);
    expect(turret.health).toBe(turret.maxHealth);
  });

  it.each(["turret", "sniper-tower"] as const)(
    "an airstrike deals exactly AIRSTRIKE_DAMAGE to light, heavy and structure targets (%s)",
    (structure) => {
      const state = emptyField();
      const targets = [
        passive(state, "harvester", 1, 19, 20),
        passive(state, "tank", 1, 20, 20),
        passive(state, structure, 1, 21, 20),
      ];
      expect(
        submitCommand(state, {
          type: "airstrike",
          tick: state.tick,
          playerId: 0,
          headquartersId: headquarters(state, 0)!.id,
          tileX: 20,
          tileY: 20,
        }),
      ).toEqual({ ok: true });
      advance(state, airstrikeDuration(state.map.width) + 2);
      expect(state.airstrikes).toEqual([]);
      expect(targets.map((t) => [t.kind, t.maxHealth - t.health])).toEqual(
        targets.map((t) => [t.kind, AIRSTRIKE_DAMAGE]),
      );
    },
  );
});

describe("armor and damage types: observer and Medic timing", () => {
  it.each([0, 1] as const)(
    "reports scaled hits to the victim's owner only (victim player %i)",
    (victimOwner) => {
      /** A Sentinel shooting a passive Tank for 40 ticks, seen by `observer`. */
      const run = (observerOwner: PlayerId) => {
        const state = emptyField();
        const tank = passive(state, "tank", victimOwner, 20, 7);
        const sentinel = spawnEntity(
          state,
          "soldier",
          other(victimOwner),
          tileCenter(18, 7),
        );
        attack(state, sentinel, tank);
        const hits: { kind: string; health: number }[] = [];
        const observer: DamageObserver = {
          owner: observerOwner,
          hit: (victim) =>
            hits.push({ kind: victim.kind, health: victim.health }),
        };
        for (let i = 0; i < 40; i++) step(state, observer);
        return { hits, hash: hashState(state) };
      };
      const victim = run(victimOwner);
      const attacker = run(other(victimOwner));
      expect(victim.hits.slice(0, 2)).toEqual([
        { kind: "tank", health: 443 },
        { kind: "tank", health: 436 },
      ]);
      expect(attacker.hits).toEqual([]);
      // Observing never changes the simulation.
      expect(attacker.hash).toBe(victim.hash);
    },
  );

  it("keeps the Medic's shot and heal-pulse ticks when its target is heavy", () => {
    /** Shot ticks, pulse ticks, damage per shot and ally health over 200 ticks. */
    const run = (targetKind: "harvester" | "tank") => {
      const state = emptyField();
      const medic = spawnEntity(state, "medic", 0, tileCenter(18, 7));
      // The wounded ally holds its fire, so only the Medic hits the target.
      const ally = passive(state, "soldier", 0, 18, 8);
      ally.health -= 60;
      const target = passive(state, targetKind, 1, 20, 7);
      target.health = target.maxHealth = 100_000;
      attack(state, medic, target);
      const hits: number[] = [];
      // `state.events` keeps only recent events, so collect them every tick.
      const events: { type: string; tick: number }[] = [];
      for (let i = 0; i < 200; i++) {
        const before = target.health;
        step(state);
        if (before !== target.health) hits.push(before - target.health);
        events.push(
          ...state.events.filter(
            (e) => e.entityId === medic.id && e.tick === state.tick - 1,
          ),
        );
      }
      const ticks = (type: string) =>
        events.filter((e) => e.type === type).map((e) => e.tick);
      return {
        shots: ticks("shot"),
        pulses: ticks("heal-pulse"),
        heals: ticks("heal"),
        hits,
        ally: ally.health,
      };
    };
    const light = run("harvester");
    const heavy = run("tank");
    expect(heavy.shots).toEqual(light.shots);
    expect(heavy.pulses).toEqual(light.pulses);
    expect(heavy.heals).toEqual(light.heals);
    expect(heavy.ally).toBe(light.ally);
    expect(light.shots.length).toBeGreaterThan(5);
    // Every shot pulses on the shot's own tick.
    expect(light.pulses).toEqual(light.shots);
    expect(light.heals.length).toBeGreaterThan(0);
    expect(light.ally).toBe(
      Math.min(110, 50 + light.heals.length * HEALERS.medic!.amount),
    );
    expect(new Set(light.hits)).toEqual(new Set([5]));
    expect(new Set(heavy.hits)).toEqual(new Set([3]));
  });
});

/**
 * The equal-credit trial requested on #146: 900 credits each side, 10
 * Sentinels against 3 Tanks, from fixed positions with both groups ordered to
 * attack-move onto each other at tick 0 (Tanks outrange Sentinels, so they
 * always fire first). Every layout is run with the Sentinels owned by blue and
 * by red; the red run uses the battlefield's point mirror, so both owners get
 * the same ground. Each runs with and without one Medic per side (+120).
 *
 * Note: Verdant Divide has no true choke: its rocks are isolated 2×2
 * blocks with open ground around them. The "rocks" layout makes both groups
 * meet across the diagonal gap between the central rocks at (17–18, 11–12)
 * and (21–22, 15–16), the narrowest passage on the map; `funneled` counts
 * the trial units that crossed the gap tiles, so the PR can show how much the
 * ground actually constrained the fight. Revisit when a map with a real choke
 * exists.
 *
 * `BAC_TRIAL_TABLE=1 pnpm exec vitest run --silent=false -t "three Tanks" packages/testing/src/damage-classes.test.ts`
 * prints the table for the PR, next to the outcome measured before #146.
 */
type Ground = "open" | "rocks";
type Spot = readonly [number, number];
interface TrialResult {
  ground: Ground;
  sentinels: "blue" | "red";
  medic: boolean;
  winner: "tanks" | "sentinels" | "none";
  sentinelsLeft: number;
  tanksLeft: number;
  ticks: number;
  funneled: number;
}

const LAYOUTS: Record<
  Ground,
  { sentinels: Spot[]; tanks: Spot[]; medics: [Spot, Spot] }
> = {
  open: {
    sentinels: [15, 16].flatMap((x) =>
      [35, 36, 37, 38, 39].map((y) => [x, y] as const),
    ),
    tanks: [
      [27, 35],
      [27, 37],
      [27, 39],
    ],
    medics: [
      [14, 37],
      [28, 37],
    ],
  },
  rocks: {
    sentinels: [
      ...[18, 19].flatMap((x) => [23, 24, 25].map((y) => [x, y] as const)),
      ...[22, 23, 24, 25].map((y) => [17, y] as const),
    ],
    tanks: [
      [33, 23],
      [33, 24],
      [33, 25],
    ],
    medics: [
      [16, 24],
      [34, 24],
    ],
  },
};

/**
 * Outcome measured on main with #227 (before #146, every shot at full
 * damage), with the same code as `trial`. Kept here so the PR can quote the
 * before/after table and so the Medic rows can assert the direction of the
 * change.
 */
const BEFORE: Record<string, Pick<TrialResult, "winner" | "sentinelsLeft">> = {
  "open/blue/-": { winner: "sentinels", sentinelsLeft: 6 },
  "open/blue/medic": { winner: "sentinels", sentinelsLeft: 5 },
  "open/red/-": { winner: "tanks", sentinelsLeft: 0 },
  "open/red/medic": { winner: "sentinels", sentinelsLeft: 4 },
  "rocks/blue/-": { winner: "sentinels", sentinelsLeft: 2 },
  "rocks/blue/medic": { winner: "sentinels", sentinelsLeft: 4 },
  "rocks/red/-": { winner: "tanks", sentinelsLeft: 0 },
  "rocks/red/medic": { winner: "tanks", sentinelsLeft: 0 },
};

const key = (r: Pick<TrialResult, "ground" | "sentinels" | "medic">) =>
  `${r.ground}/${r.sentinels}/${r.medic ? "medic" : "-"}`;

function trial(
  ground: Ground,
  sentinelOwner: PlayerId,
  medic: boolean,
): TrialResult {
  const state = emptyField();
  const tankOwner = other(sentinelOwner);
  const layout = LAYOUTS[ground];
  const at = ([x, y]: Spot) =>
    sentinelOwner === 0
      ? tileCenter(x, y)
      : tileCenter(state.map.width - 1 - x, state.map.height - 1 - y);
  const sentinels = layout.sentinels.map((p) =>
    spawnEntity(state, "soldier", sentinelOwner, at(p)),
  );
  const tanks = layout.tanks.map((p) =>
    spawnEntity(state, "tank", tankOwner, at(p)),
  );
  const sentinelSide = [...sentinels],
    tankSide = [...tanks];
  if (medic) {
    sentinelSide.push(
      spawnEntity(state, "medic", sentinelOwner, at(layout.medics[0])),
    );
    tankSide.push(spawnEntity(state, "medic", tankOwner, at(layout.medics[1])));
  }
  const centre = (group: Entity[]) => ({
    x: Math.round(group.reduce((sum, e) => sum + e.x, 0) / group.length),
    y: Math.round(group.reduce((sum, e) => sum + e.y, 0) / group.length),
  });
  for (const [group, destination] of [
    [sentinelSide, centre(tanks)],
    [tankSide, centre(sentinels)],
  ] as const)
    expect(
      submitCommand(state, {
        type: "attack-move",
        playerId: group[0]!.owner,
        tick: state.tick,
        entityIds: group.map((e) => e.id),
        destination,
      }),
    ).toEqual({ ok: true });
  const ids = new Set([...sentinelSide, ...tankSide].map((e) => e.id));
  const funneled = new Set<number>();
  const left = (group: Entity[]) =>
    group.filter((e) => state.entities.includes(e) && e.health > 0).length;
  let ticks = 0;
  while (left(sentinels) > 0 && left(tanks) > 0 && ticks < 4000) {
    step(state);
    ticks++;
    for (const e of state.entities) {
      if (!ids.has(e.id)) continue;
      const x = Math.floor(e.x / TILE),
        y = Math.floor(e.y / TILE);
      if (
        (x >= 25 && x <= 28 && y >= 23 && y <= 25) ||
        (x >= 43 && x <= 46 && y >= 22 && y <= 24)
      )
        funneled.add(e.id);
    }
  }
  // The fight stays away from both headquarters.
  for (const hq of state.entities.filter((e) => e.kind === "headquarters"))
    expect(hq.health).toBe(hq.maxHealth);
  const sentinelsLeft = left(sentinels),
    tanksLeft = left(tanks);
  return {
    ground,
    sentinels: sentinelOwner === 0 ? "blue" : "red",
    medic,
    winner:
      sentinelsLeft && !tanksLeft
        ? "sentinels"
        : tanksLeft && !sentinelsLeft
          ? "tanks"
          : "none",
    sentinelsLeft,
    tanksLeft,
    ticks,
    funneled: funneled.size,
  };
}

describe("armor and damage types: 900-credit trial", () => {
  const results = (["open", "rocks"] as const).flatMap((ground) =>
    ([0, 1] as const).flatMap((owner) =>
      [false, true].map((medic) => () => trial(ground, owner, medic)),
    ),
  );
  let table: TrialResult[] | undefined;
  const all = () => (table ??= results.map((run) => run()));

  it("spends equal credits on both sides", () => {
    expect(10 * DEFINITIONS.soldier.cost).toBe(900);
    expect(3 * DEFINITIONS.tank.cost).toBe(900);
  });

  it("three Tanks beat ten Sentinels on open ground and across the rocks, for both owners", () => {
    const rows = all();
    if (process.env.BAC_TRIAL_TABLE)
      console.table(
        rows.map((r) => ({
          case: key(r),
          before: `${BEFORE[key(r)]!.winner} (${BEFORE[key(r)]!.sentinelsLeft} Sentinels left)`,
          after: r.winner,
          sentinelsLeft: r.sentinelsLeft,
          tanksLeft: r.tanksLeft,
          ticks: r.ticks,
          funneled: r.funneled,
        })),
      );
    for (const row of rows.filter((r) => !r.medic)) {
      expect({ case: key(row), winner: row.winner }).toEqual({
        case: key(row),
        winner: "tanks",
      });
      expect(row.tanksLeft).toBeGreaterThanOrEqual(1);
      expect(row.sentinelsLeft).toBe(0);
    }
  });

  it("with one Medic per side, the counter shifts toward the Tanks in every case", () => {
    for (const row of all().filter((r) => r.medic)) {
      const before = BEFORE[key(row)]!;
      // Either the Tanks now win, or the Sentinels win with fewer survivors.
      expect({
        case: key(row),
        shifted:
          row.winner === "tanks" ||
          (before.winner === "sentinels" &&
            row.sentinelsLeft < before.sentinelsLeft),
      }).toEqual({ case: key(row), shifted: true });
    }
    // Tanks win at least one mirrored Medic assignment on each ground.
    for (const ground of ["open", "rocks"] as const)
      expect(
        all().some(
          (r) => r.ground === ground && r.medic && r.winner === "tanks",
        ),
      ).toBe(true);
  });

  it("the rocks layout actually sends units through the central gap", () => {
    const rocks = all().filter((r) => r.ground === "rocks");
    expect(Math.max(...rocks.map((r) => r.funneled))).toBeGreaterThanOrEqual(5);
  });

  it("replays every trial identically", () => {
    expect(trial("open", 0, true)).toEqual(trial("open", 0, true));
  });
});

describe("armor and damage types: snapshots", () => {
  /** Three Tanks against ten Sentinels, mid-fight. */
  function midFight(): GameState {
    const state = emptyField();
    const sentinels = [15, 16].flatMap((x) =>
      [17, 18, 19, 20, 21].map((y) =>
        spawnEntity(state, "soldier", 0, tileCenter(x, y)),
      ),
    );
    const tanks = [17, 19, 21].map((y) =>
      spawnEntity(state, "tank", 1, tileCenter(21, y)),
    );
    submitCommand(state, {
      type: "attack-move",
      playerId: 0,
      tick: 0,
      entityIds: sentinels.map((e) => e.id),
      destination: tileCenter(21, 19),
    });
    submitCommand(state, {
      type: "attack-move",
      playerId: 1,
      tick: 0,
      entityIds: tanks.map((e) => e.id),
      destination: tileCenter(16, 19),
    });
    advance(state, 60);
    return state;
  }

  it("continues a heavy-against-light fight from a snapshot to the same hash", () => {
    const state = midFight();
    const tankDamage = state.entities
      .filter((e) => e.kind === "tank")
      .map((e) => e.maxHealth - e.health);
    // Mid-fight: the Sentinels have landed hits, all multiples of 7.
    expect(tankDamage.some((d) => d > 0)).toBe(true);
    for (const d of tankDamage) expect(d % 7).toBe(0);
    const resumed = restore(serialize(state));
    expect(hashState(resumed)).toBe(hashState(state));
    advance(state, 400);
    advance(resumed, 400);
    expect(hashState(resumed)).toBe(hashState(state));
  });

  it("stores no class data in the state, so older snapshots load and use the classes", () => {
    const state = midFight();
    const snapshot = serialize(state);
    // The classes live in content, not in saved state.
    expect(snapshot).not.toMatch(/"armor"|"weapon"/);
    const legacy = restore(snapshot);
    const sentinel = legacy.entities.find(
      (e) => e.kind === "soldier" && e.owner === 0,
    )!;
    const tank = legacy.entities.find((e) => e.kind === "tank")!;
    expect(shotDamage(legacy, sentinel, tank)).toBe(7);
    expect(shotDamage(legacy, tank, sentinel)).toBe(60);
  });
});
