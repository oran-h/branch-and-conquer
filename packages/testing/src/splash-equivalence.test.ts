import { describe, expect, it } from "vitest";
import { DEFINITIONS, FOOTPRINT, tileCenter } from "@bac/content";
import {
  TILE,
  type Entity,
  type EntityKind,
  type GameState,
  type Garrison,
  type Layer,
  type PlayerId,
  type Point,
} from "@bac/shared";
import {
  createGame,
  hashState,
  headquarters,
  protectedTunnel,
  restore,
  serialize,
  shotDamage,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import {
  applyDamage,
  type DamageObserver,
} from "../../simulation/src/entities";
import { isBuilding, tileOf } from "../../simulation/src/buildings/occupancy";
import { distance } from "../../simulation/src/geometry";
import { canTarget, isAirborne, layerOf } from "../../simulation/src/targeting";
import { effectiveAttackDamage } from "../../simulation/src/topography";
import {
  damageGarrison,
  garrisonShotDamage,
} from "../../simulation/src/garrisons/damage";
import { garrisonDistance } from "../../simulation/src/garrisons/state";
import { attackGarrison } from "../../simulation/src/garrisons/combat";
import { event } from "../../simulation/src/events";
import { reveal } from "../../simulation/src/systems/camouflage";
import { fireShot, isSetUp } from "../../simulation/src/systems/combat";
import { weaponCooldown } from "../../simulation/src/systems/combat-stim";
import { spotted } from "../../simulation/src/systems/siege";
import {
  smokeBlocks,
  smokeBlocksPoint,
} from "../../simulation/src/systems/smoke";
import { pointVisible } from "../../simulation/src/systems/sight-memory";
import { exploreAll } from "./explore";

// Legacy (pre-#375) Grenadier and Attack Helicopter splash parameters and rules.
const LEGACY_GRENADIER_RADIUS = 750;
const LEGACY_HELI_SPLASH = { percent: 50, tileRadius: 1, maxTargets: 3 };

function legacyBlastReaches(
  entity: Entity,
  center: Point,
  radius: number,
): boolean {
  if (isBuilding(entity)) {
    const { tileX, tileY } = tileOf(entity);
    const half = FOOTPRINT[entity.kind];
    const left = (tileX - half) * TILE,
      right = (tileX + half + 1) * TILE,
      top = (tileY - half) * TILE,
      bottom = (tileY + half + 1) * TILE;
    const dx = center.x - Math.max(left, Math.min(center.x, right)),
      dy = center.y - Math.max(top, Math.min(center.y, bottom));
    return dx * dx + dy * dy <= radius * radius;
  }
  const reach = radius + DEFINITIONS[entity.kind].radius;
  const dx = entity.x - center.x,
    dy = entity.y - center.y;
  return dx * dx + dy * dy <= reach * reach;
}

function legacyExplode(
  state: GameState,
  shooter: Entity,
  center: Point,
  radius: number,
  observer?: DamageObserver,
): void {
  if (
    !shooter.tunnel &&
    (DEFINITIONS[shooter.kind].targets ?? ["ground", "air"]).includes("ground")
  )
    for (const building of state.garrisons ?? [])
      if (
        building.owner !== shooter.owner &&
        building.health > 0 &&
        garrisonDistance(building, center) <= radius
      )
        damageGarrison(
          state,
          building,
          garrisonShotDamage(state, shooter, building),
        );
  for (const entity of state.entities)
    if (
      entity.owner !== shooter.owner &&
      entity.health > 0 &&
      !protectedTunnel(state, entity) &&
      canTarget(shooter, entity) &&
      legacyBlastReaches(entity, center, radius)
    )
      applyDamage(
        entity,
        effectiveAttackDamage(
          state,
          shooter,
          entity,
          shotDamage(state, shooter, entity),
        ),
        observer,
      );
}

function legacyWeaponSplash(
  state: GameState,
  attacker: Entity,
  center: Point,
  layer: Layer,
  splash: { percent: number; tileRadius: number; maxTargets: number },
  excluded: { entityId?: number; garrisonId?: number },
  observer?: DamageObserver,
): void {
  type Victim =
    { type: "entity"; value: Entity } | { type: "shell"; value: Garrison };
  const victims: Victim[] = state.entities
    .filter(
      (unit) =>
        unit.id !== excluded.entityId &&
        unit.owner !== attacker.owner &&
        unit.health > 0 &&
        layerOf(unit.kind) === layer &&
        canTarget(attacker, unit) &&
        !protectedTunnel(state, unit) &&
        distance(unit, center) <= splash.tileRadius * TILE,
    )
    .map((value) => ({ type: "entity", value }));
  if (layer === "ground" && !attacker.tunnel)
    for (const building of state.garrisons ?? [])
      if (
        building.id !== excluded.garrisonId &&
        building.owner !== attacker.owner &&
        building.health > 0 &&
        garrisonDistance(building, center) <= splash.tileRadius * TILE
      )
        victims.push({ type: "shell", value: building });
  const gap = (victim: Victim) =>
    victim.type === "shell"
      ? garrisonDistance(victim.value, center)
      : distance(victim.value, center);
  victims.sort(
    (a, b) =>
      gap(a) - gap(b) ||
      a.value.id - b.value.id ||
      (a.type === b.type ? 0 : a.type === "entity" ? -1 : 1),
  );
  for (const victim of victims.slice(0, splash.maxTargets)) {
    const direct =
      victim.type === "shell"
        ? garrisonShotDamage(state, attacker, victim.value)
        : effectiveAttackDamage(
            state,
            attacker,
            victim.value,
            shotDamage(state, attacker, victim.value),
          );
    const damage = Math.max(
      1,
      Math.floor((direct * splash.percent + 50) / 100),
    );
    if (victim.type === "shell") damageGarrison(state, victim.value, damage);
    else applyDamage(victim.value, damage, observer);
    state.events.push({
      tick: state.tick,
      type: "splash-hit",
      entityId: attacker.id,
      owner: attacker.owner,
      from: { x: center.x, y: center.y },
      to: { x: victim.value.x, y: victim.value.y },
    });
  }
}

function legacyFireShot(
  state: GameState,
  attacker: Entity,
  target: Entity,
  observer?: DamageObserver,
): void {
  const def = DEFINITIONS[attacker.kind];
  const weapon = def.weapon!;
  const weaponState = attacker.weapon!;
  if (
    weapon.burst &&
    (!spotted(state, attacker.owner, target) ||
      smokeBlocks(state, attacker, target))
  )
    return;
  const shield = target.shield;
  reveal(attacker);
  if (attacker.kind === "grenadier") {
    legacyExplode(
      state,
      attacker,
      { x: target.x, y: target.y },
      LEGACY_GRENADIER_RADIUS,
      observer,
    );
  } else {
    applyDamage(
      target,
      effectiveAttackDamage(
        state,
        attacker,
        target,
        shotDamage(state, attacker, target, true),
      ),
      observer,
    );
  }
  target.lastAttackerId = attacker.id;
  target.lastAttackedTick = state.tick;
  weaponState.nextAttack = state.tick + weaponCooldown(state, attacker);
  event(state, "shot", attacker, target, {
    shooterKind: attacker.kind,
    targetId: target.id,
    targetKind: target.kind,
    shield:
      shield === target.shield
        ? "none"
        : target.shield > 0
          ? "absorbed"
          : "broken",
  });
  if (attacker.kind === "aircraft" && !isAirborne(target)) {
    legacyWeaponSplash(
      state,
      attacker,
      target,
      layerOf(target.kind),
      LEGACY_HELI_SPLASH,
      { entityId: target.id },
      observer,
    );
  }
}

function legacyAttackGarrison(
  state: GameState,
  unit: Entity,
  building: Garrison,
  observer?: DamageObserver,
): void {
  const def = DEFINITIONS[unit.kind];
  const reload = unit.weapon!;
  if (
    reload.nextAttack > state.tick ||
    !isSetUp(state, unit) ||
    smokeBlocksPoint(state, unit, building) ||
    def.needsSpotter ||
    !pointVisible(state, unit.owner, building)
  )
    return;
  unit.facing = Math.atan2(building.y - unit.y, building.x - unit.x);
  reveal(unit);
  if (unit.kind === "grenadier")
    legacyExplode(state, unit, building, LEGACY_GRENADIER_RADIUS, observer);
  else
    damageGarrison(state, building, garrisonShotDamage(state, unit, building));
  if (unit.kind === "aircraft")
    legacyWeaponSplash(
      state,
      unit,
      building,
      "ground",
      LEGACY_HELI_SPLASH,
      { garrisonId: building.id },
      observer,
    );
  reload.nextAttack = state.tick + weaponCooldown(state, unit);
  state.events.push({
    tick: state.tick,
    type: "shot",
    entityId: unit.id,
    owner: unit.owner,
    from: { x: unit.x, y: unit.y },
    to: { x: building.x, y: building.y },
  });
}

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s;
  };
}

function occupyGarrison(state: GameState, garrison: Garrison, owner: PlayerId) {
  const occ = spawnEntity(state, "soldier", owner, {
    x: garrison.x,
    y: garrison.y,
  });
  state.entities = state.entities.filter((e) => e.id !== occ.id);
  garrison.owner = owner;
  garrison.occupants = [occ];
}

describe("unified splash equivalence against pre-#375 behavior (#375)", () => {
  it("matches pre-#375 explode and weaponSplash bit-for-bit across 400 staged shots", () => {
    const rand = lcg(375_2026);
    const victimKinds: EntityKind[] = [
      "soldier",
      "tank",
      "artillery",
      "harvester",
      "shielded-sentinel",
      "aircraft",
      "anti-tank-drone",
      "uav",
      "turret",
      "tunnel-entrance",
    ];

    for (let i = 0; i < 400; i++) {
      const shooterKind: EntityKind = i < 200 ? "grenadier" : "aircraft";
      const owner: PlayerId = (i % 2) as PlayerId;
      const enemy: PlayerId = owner === 0 ? 1 : 0;
      const base = exploreAll(createGame(42));
      base.tick = 120;
      const garrison = base.garrisons![0]!;

      // Mix hill (21,21)->(21,24) topography, open center, and beside a legal garrison shell.
      const center =
        i % 4 === 0
          ? { x: garrison.x, y: garrison.y - TILE }
          : tileCenter(i % 3 === 0 ? 21 : 30, i % 3 === 0 ? 21 : 12);

      const attacker = spawnEntity(base, shooterKind, owner, {
        x: center.x + ((rand() % 3) - 1) * TILE,
        y: center.y + ((rand() % 3) - 1) * TILE,
      });

      const primaryTarget =
        shooterKind === "aircraft" && i % 5 === 0
          ? spawnEntity(base, i % 10 === 0 ? "uav" : "aircraft", enemy, {
              x: center.x + TILE,
              y: center.y,
            })
          : spawnEntity(
              base,
              i % 4 === 1 ? "shielded-sentinel" : "tank",
              enemy,
              {
                x: center.x + TILE,
                y: center.y,
              },
            );
      if (primaryTarget.maxShield > 0 && rand() % 4 === 0)
        primaryTarget.shield = Math.min(primaryTarget.maxShield, 25);

      // Crowded ring including equidistant pairs, unfinished tunnels, buildings, iron curtains, and friendlies.
      for (let k = 0; k < 8; k++) {
        const kind = victimKinds[(rand() + k) % victimKinds.length]!;
        const vOwner: PlayerId = k === 7 ? owner : enemy;
        const offsetX = ((rand() % 5) - 2) * 500;
        const offsetY = ((rand() % 5) - 2) * 500;
        const unit = spawnEntity(base, kind, vOwner, {
          x: primaryTarget.x + offsetX,
          y: primaryTarget.y + offsetY,
        });
        if (rand() % 5 === 0) {
          unit.ironCurtain = true;
          if (!base.ironCurtains.some((c) => c.owner === vOwner)) {
            base.ironCurtains.push({
              owner: vOwner,
              tileX: Math.floor(unit.x / TILE),
              tileY: Math.floor(unit.y / TILE),
              startTick: base.tick,
            });
          }
        }
        if (unit.maxShield > 0 && rand() % 3 === 0)
          unit.shield = Math.max(1, unit.maxShield - 15);
        if (kind === "tunnel-entrance" && rand() % 2 === 0) {
          unit.construction = 100;
        }
        if (rand() % 6 === 0) unit.health = 0;
      }

      if (i % 4 === 0) occupyGarrison(base, garrison, enemy);

      const legacyState = restore(serialize(base));
      const newState = restore(serialize(base));
      const legacyAttacker = legacyState.entities.find(
        (e) => e.id === attacker.id,
      )!;
      const newAttacker = newState.entities.find((e) => e.id === attacker.id)!;
      const legacyTarget = legacyState.entities.find(
        (e) => e.id === primaryTarget.id,
      )!;
      const newTarget = newState.entities.find(
        (e) => e.id === primaryTarget.id,
      )!;

      const legacyHits: unknown[] = [];
      const newHits: unknown[] = [];
      legacyFireShot(legacyState, legacyAttacker, legacyTarget, {
        owner: enemy,
        hit: (v) => legacyHits.push(v),
      });
      fireShot(newState, newAttacker, newTarget, {
        owner: enemy,
        hit: (v) => newHits.push(v),
      });

      expect(newHits, `shot ${i} (${shooterKind}) observer hits`).toEqual(
        legacyHits,
      );
      expect(newState.events, `shot ${i} (${shooterKind}) events`).toEqual(
        legacyState.events,
      );
      expect(hashState(newState), `shot ${i} (${shooterKind}) hash`).toBe(
        hashState(legacyState),
      );
      expect(serialize(newState), `shot ${i} (${shooterKind}) serialized`).toBe(
        serialize(legacyState),
      );
    }
  }, 30_000);

  it("matches pre-#375 garrison direct/splash hits for Grenadier and Attack Helicopter", () => {
    for (const shooterKind of ["grenadier", "aircraft"] as const) {
      for (const owner of [0, 1] as const) {
        const enemy: PlayerId = owner === 0 ? 1 : 0;
        const base = exploreAll(createGame(77));
        const shell = base.garrisons![0]!;
        occupyGarrison(base, shell, enemy);
        const attacker = spawnEntity(base, shooterKind, owner, {
          x: shell.x + TILE,
          y: shell.y,
        });
        // Equidistant sentinel + closer tank to verify slot cap & shell exclusion.
        spawnEntity(base, "soldier", enemy, {
          x: shell.x + TILE,
          y: shell.y,
        });
        spawnEntity(base, "tank", enemy, {
          x: shell.x,
          y: shell.y + TILE,
        });

        const legacyState = restore(serialize(base));
        const newState = restore(serialize(base));
        const legacyHits: unknown[] = [];
        const newHits: unknown[] = [];
        legacyAttackGarrison(
          legacyState,
          legacyState.entities.find((e) => e.id === attacker.id)!,
          legacyState.garrisons![0]!,
          { owner: enemy, hit: (v) => legacyHits.push(v) },
        );
        attackGarrison(
          newState,
          newState.entities.find((e) => e.id === attacker.id)!,
          newState.garrisons![0]!,
          { owner: enemy, hit: (v) => newHits.push(v) },
        );

        expect(newHits).toEqual(legacyHits);
        expect(newState.events).toEqual(legacyState.events);
        expect(hashState(newState)).toBe(hashState(legacyState));
      }
    }
  });

  it.each([0, 1] as const)(
    "preserves exact body, footprint, centre reach edges, and anti-air no-splash rule for owner %i",
    (owner) => {
      const enemy: PlayerId = owner === 0 ? 1 : 0;

      // 1. Grenadier body reach against HQ footprint (edge vs 1 world unit past edge).
      const footprintState = exploreAll(createGame(13));
      const enemyHq = headquarters(footprintState, enemy)!;
      const grenadier = spawnEntity(
        footprintState,
        "grenadier",
        owner,
        tileCenter(10, 10),
      );
      const radius = DEFINITIONS.grenadier.splash!.radius;
      const rightEdge = (Math.floor(enemyHq.x / TILE) + 2) * TILE;
      const touchingFootprint = spawnEntity(footprintState, "soldier", enemy, {
        x: rightEdge + radius,
        y: enemyHq.y,
      });
      const beforeHq = enemyHq.health;
      fireShot(footprintState, grenadier, touchingFootprint);
      expect(enemyHq.health).toBeLessThan(beforeHq);

      const missState = exploreAll(createGame(14));
      const missHq = headquarters(missState, enemy)!;
      const missGrenadier = spawnEntity(
        missState,
        "grenadier",
        owner,
        tileCenter(10, 10),
      );
      const missEdge = (Math.floor(missHq.x / TILE) + 2) * TILE;
      const pastFootprint = spawnEntity(missState, "soldier", enemy, {
        x: missEdge + radius + 1,
        y: missHq.y,
      });
      const beforeMissHq = missHq.health;
      fireShot(missState, missGrenadier, pastFootprint);
      expect(missHq.health).toBe(beforeMissHq);

      // 2. Attack Helicopter centre reach (exact TILE hit vs TILE + 1 miss) and air no-splash.
      const heliState = exploreAll(createGame(15));
      const heli = spawnEntity(
        heliState,
        "aircraft",
        owner,
        tileCenter(12, 12),
      );
      const primary = spawnEntity(
        heliState,
        "harvester",
        enemy,
        tileCenter(16, 12),
      );
      const exactEdge = spawnEntity(heliState, "soldier", enemy, {
        x: primary.x + TILE,
        y: primary.y,
      });
      const outsideEdge = spawnEntity(heliState, "soldier", enemy, {
        x: primary.x + TILE + 1,
        y: primary.y,
      });
      fireShot(heliState, heli, primary);
      expect(exactEdge.health).toBeLessThan(exactEdge.maxHealth);
      expect(outsideEdge.health).toBe(outsideEdge.maxHealth);
      expect(
        heliState.events.filter((e) => e.type === "splash-hit"),
      ).toHaveLength(1);

      const enemyFlyer = spawnEntity(heliState, "aircraft", enemy, {
        x: heli.x + TILE,
        y: heli.y,
      });
      const bystanderFlyer = spawnEntity(heliState, "aircraft", enemy, {
        x: enemyFlyer.x + 200,
        y: enemyFlyer.y,
      });
      heli.weapon!.nextAttack = 0;
      const eventsBeforeAir = heliState.events.length;
      fireShot(heliState, heli, enemyFlyer);
      expect(bystanderFlyer.health).toBe(bystanderFlyer.maxHealth);
      expect(
        heliState.events
          .slice(eventsBeforeAir)
          .some((e) => e.type === "splash-hit"),
      ).toBe(false);
    },
  );

  it("continues identically from a mid-fight snapshot while Grenadiers and Helicopters splash", () => {
    const state = exploreAll(createGame(91));
    const g0 = spawnEntity(state, "grenadier", 0, tileCenter(28, 22));
    const h0 = spawnEntity(state, "aircraft", 0, tileCenter(28, 25));
    const t1 = spawnEntity(state, "tank", 1, tileCenter(30, 22));
    const s1 = spawnEntity(state, "soldier", 1, tileCenter(31, 22));
    const s2 = spawnEntity(state, "soldier", 1, tileCenter(30, 25));
    submitCommand(state, {
      type: "attack-move",
      playerId: 0,
      entityIds: [g0.id, h0.id],
      destination: tileCenter(31, 22),
    });
    submitCommand(state, {
      type: "attack-move",
      playerId: 1,
      entityIds: [t1.id, s1.id, s2.id],
      destination: tileCenter(28, 22),
    });

    for (let t = 0; t < 35; t++) step(state);
    const continued = restore(serialize(state));
    for (let t = 0; t < 45; t++) {
      step(state);
      step(continued);
      expect(hashState(continued)).toBe(hashState(state));
    }
  });
});
