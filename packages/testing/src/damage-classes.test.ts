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
  bulldozer: { weapon: null, armor: "heavy" },
  "heavy-harvester": { weapon: null, armor: "heavy" },
  tank: { weapon: "cannon", armor: "heavy" },
  artillery: { weapon: "cannon", armor: "light" },
  // Rockets since the Attack Helicopter (#328): a tank hunter.
  aircraft: { weapon: "cannon", armor: "light" },
  turret: { weapon: "rifle", armor: "structure" },
  "sniper-tower": { weapon: "cannon", armor: "structure" },
  commander: { weapon: "rifle", armor: "light" },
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

it("keeps the damage table and its rows immutable", () => {
  expect(Object.isFrozen(DAMAGE_PERCENT)).toBe(true);
  for (const row of Object.values(DAMAGE_PERCENT))
    expect(Object.isFrozen(row)).toBe(true);
});
