import { describe, expect, it } from "vitest";
import {
  TILE,
  type Entity,
  type EntityKind,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { DEFINITIONS, FOOTPRINT, UNIT_KINDS, tileCenter } from "@bac/content";
import {
  canTarget,
  createGame,
  distance,
  effectiveAttackDamage,
  hashState,
  isAirborne,
  layerOf,
  protectedTunnel,
  restore,
  serialize,
  shotDamage,
  spawnEntity,
  step,
} from "@bac/simulation";
import {
  applyDamage,
  type DamageObserver,
} from "../../simulation/src/entities";
import { isBuilding, tileOf } from "../../simulation/src/buildings/occupancy";
import { event } from "../../simulation/src/events";
import { reveal } from "../../simulation/src/systems/camouflage";
import { fireShot } from "../../simulation/src/systems/combat";
import { exploreAll } from "./explore";
import { tunnelGame } from "./tunnel-fixtures";

/*
 * #375 replaced two area-damage mechanisms (the Grenadier's `SPLASH` blast
 * and the Attack Helicopter's `splash` rule) with one profile and one
 * function. This file keeps a faithful copy of the two mechanisms as they
 * were on main before the change, and checks that the live `fireShot` gives
 * exactly the same state, events and observer hits on many staged shots.
 */

// Both mechanisms' parameters, in their pre-#375 form, read from today's
// profiles: a later balance change moves both sides and keeps the comparison
// about the rules. Values on main before #375: radius 750; 50%, 1 tile, 3.
const GRENADE = DEFINITIONS.grenadier.splash!;
const ROCKETS = DEFINITIONS.aircraft.splash!;
const LEGACY_BLAST = { grenadier: { radius: GRENADE.radius } } as const;
const LEGACY_HELI = {
  percent: ROCKETS.percent,
  tileRadius: ROCKETS.radius / TILE,
  maxTargets: ROCKETS.maxTargets!,
} as const;

function legacyBlastReaches(entity: Entity, center: Point, radius: number) {
  if (isBuilding(entity)) {
    const { tileX, tileY } = tileOf(entity);
    const half = FOOTPRINT[entity.kind as keyof typeof FOOTPRINT];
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
) {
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

function legacySplashShot(
  state: GameState,
  attacker: Entity,
  target: Entity,
  observer?: DamageObserver,
) {
  const layer = layerOf(target.kind);
  const victims = state.entities
    .filter(
      (e) =>
        e.id !== target.id &&
        e.owner !== attacker.owner &&
        e.health > 0 &&
        layerOf(e.kind) === layer &&
        canTarget(attacker, e) &&
        !protectedTunnel(state, e) &&
        distance(e, target) <= LEGACY_HELI.tileRadius * TILE,
    )
    .sort((a, b) => distance(a, target) - distance(b, target) || a.id - b.id)
    .slice(0, LEGACY_HELI.maxTargets);
  for (const victim of victims) {
    const direct = effectiveAttackDamage(
      state,
      attacker,
      victim,
      shotDamage(state, attacker, victim),
    );
    applyDamage(
      victim,
      Math.max(1, Math.floor((direct * LEGACY_HELI.percent + 50) / 100)),
      observer,
    );
    state.events.push({
      tick: state.tick,
      type: "splash-hit",
      entityId: attacker.id,
      from: { x: target.x, y: target.y },
      to: { x: victim.x, y: victim.y },
      owner: attacker.owner,
    });
  }
}

/** `fireShot` as it was before #375 (with #321's reveal, merged meanwhile). */
function legacyFireShot(
  state: GameState,
  attacker: Entity,
  target: Entity,
  observer?: DamageObserver,
) {
  const def = DEFINITIONS[attacker.kind];
  const shield = target.shield;
  reveal(attacker);
  const blast = LEGACY_BLAST[attacker.kind as keyof typeof LEGACY_BLAST];
  if (blast)
    legacyExplode(
      state,
      attacker,
      { x: target.x, y: target.y },
      blast.radius,
      observer,
    );
  else
    applyDamage(
      target,
      effectiveAttackDamage(
        state,
        attacker,
        target,
        shotDamage(state, attacker, target),
      ),
      observer,
    );
  target.lastAttackerId = attacker.id;
  target.lastAttackedTick = state.tick;
  attacker.nextAttack = state.tick + def.cooldown;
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
  if (
    attacker.kind === "aircraft" &&
    !(def.airDamagePercent !== undefined && isAirborne(target))
  )
    legacySplashShot(state, attacker, target, observer);
}

/** A small deterministic generator, so every run stages the same shots. */
function generator(seed: number) {
  let value = seed >>> 0;
  const next = () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 2 ** 32;
  };
  return {
    int: (min: number, max: number) =>
      min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: readonly T[]): T =>
      items[Math.floor(next() * items.length)]!,
  };
}

const BUILDINGS: EntityKind[] = [
  "turret",
  "sniper-tower",
  "iron-dome",
  "refinery",
  "headquarters",
];
const KINDS: EntityKind[] = [...UNIT_KINDS, ...BUILDINGS];

interface Shot {
  state: GameState;
  shooterId: number;
  targetId: number;
}

/**
 * A battlefield with a shooter, a legal target and a crowd of both sides'
 * units and buildings around it: mixed armor, shields, flyers, damaged
 * pieces and the hill near tile (21, 21), so height applies to some victims.
 */
function stage(
  seed: number,
  shooterKind: "grenadier" | "aircraft",
): Shot | undefined {
  const random = generator(seed);
  const state = exploreAll(createGame());
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const owner = random.pick([0, 1] as const) as PlayerId;
  const enemy = (1 - owner) as PlayerId;
  const centre = tileCenter(random.int(16, 27), random.int(17, 26));
  const near = (spread: number) => ({
    x: centre.x + random.int(-spread, spread),
    y: centre.y + random.int(-spread, spread),
  });
  const spawn = (kind: EntityKind, side: PlayerId, at: Point) => {
    const entity = spawnEntity(state, kind, side, at);
    entity.order = { type: "idle" };
    // Some pieces are already wounded or have lost part of their shield, and
    // some were destroyed earlier this tick and are not yet removed.
    if (random.int(0, 2) === 0) entity.health = random.int(0, entity.maxHealth);
    if (entity.shield > 0) entity.shield = random.int(0, entity.shield);
    return entity;
  };

  const target = spawn(random.pick(KINDS), enemy, near(400));
  target.health = Math.max(1, target.health);
  const shooter = spawnEntity(state, shooterKind, owner, {
    x: target.x + random.int(-2500, 2500),
    y: target.y + random.int(-2500, 2500),
  });
  if (!canTarget(shooter, target)) return undefined;
  const crowd = random.int(3, 12);
  for (let i = 0; i < crowd; i++)
    spawn(random.pick(KINDS), random.pick([0, 1] as const), near(1800));
  // Enemies at exactly the same distance from the target, so the order among
  // equally near victims (and which ones a capped splash leaves out) counts.
  const ring = random.int(0, 4) * 200 + 300;
  for (const [dx, dy] of [
    [ring, 0],
    [-ring, 0],
    [0, ring],
    [0, -ring],
  ] as const)
    if (random.int(0, 1) === 1)
      spawn(random.pick(UNIT_KINDS), enemy, {
        x: target.x + dx,
        y: target.y + dy,
      });
  return { state, shooterId: shooter.id, targetId: target.id };
}

/**
 * Fires the staged shot on a copy of the state, once with each side's damage
 * observer (an observer reports hits on one side only), and returns the
 * resulting state and the hits each side's observer saw, in order.
 */
function fire(shot: Shot, shoot: typeof fireShot) {
  const results = ([0, 1] as const).map((owner) => {
    const state = structuredClone(shot.state);
    const hits: unknown[] = [];
    const at = (id: number) => state.entities.find((e) => e.id === id)!;
    shoot(state, at(shot.shooterId), at(shot.targetId), {
      owner,
      hit: (h) => hits.push(h),
    });
    return { state, hits };
  });
  return {
    state: results[0]!.state,
    hits: results.map((r) => r.hits),
  };
}

describe("one splash profile (#375) matches the two mechanisms it replaced", () => {
  for (const shooterKind of ["grenadier", "aircraft"] as const)
    it(`${shooterKind}: same victims, damage, events and observer hits on 200 staged shots`, () => {
      let staged = 0,
        splashed = 0;
      for (let seed = 1; staged < 200; seed++) {
        const shot = stage(
          seed * 7919 + (shooterKind === "aircraft" ? 1 : 0),
          shooterKind,
        );
        if (!shot) continue;
        staged++;
        const live = fire(shot, fireShot);
        const legacy = fire(shot, legacyFireShot);
        expect(live.state, `seed ${seed}`).toEqual(legacy.state);
        expect(live.hits, `seed ${seed}`).toEqual(legacy.hits);
        const before = shot.state.entities.filter(
          (e) => e.id !== shot.targetId,
        );
        const damaged = before.filter((e) => {
          const after = live.state.entities.find((a) => a.id === e.id)!;
          return after.health !== e.health || after.shield !== e.shield;
        });
        if (damaged.length > 0) splashed++;
      }
      // The staging really exercises the splash, not only direct hits.
      expect(splashed).toBeGreaterThan(50);
    });
});

describe("splash in a running fight", () => {
  it("continues identically from a snapshot taken mid-fight with Grenadiers and helicopters", () => {
    const state = exploreAll(createGame());
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const place = (kind: EntityKind, owner: PlayerId, x: number, y: number) => {
      const entity = spawnEntity(state, kind, owner, tileCenter(x, y));
      entity.order = { type: "idle" };
    };
    // Packed red infantry and Tanks, and blue Grenadiers and helicopters in
    // range of them: both kinds of splash fire from the first ticks.
    for (const [x, y] of [
      [24, 20],
      [25, 20],
      [24, 21],
      [25, 21],
      [26, 20],
    ])
      place("soldier", 1, x!, y!);
    place("tank", 1, 25, 22);
    place("tank", 1, 26, 21);
    for (const [x, y] of [
      [21, 20],
      [21, 21],
      [21, 22],
    ])
      place("grenadier", 0, x!, y!);
    place("aircraft", 0, 22, 19);
    place("aircraft", 0, 22, 23);

    const splashes = { grenade: 0, rockets: 0 };
    // `step` stamps a tick's events before advancing `state.tick`.
    const count = () => {
      for (const e of state.events)
        if (e.tick === state.tick - 1 && e.type === "splash-hit")
          splashes.rockets++;
        else if (
          e.tick === state.tick - 1 &&
          e.type === "shot" &&
          e.hit?.shooterKind === "grenadier"
        )
          splashes.grenade++;
    };
    for (let i = 0; i < 60; i++) {
      step(state);
      count();
    }
    const copy = restore(serialize(state));
    for (let i = 0; i < 120; i++) {
      step(state);
      step(copy);
      count();
    }
    expect(hashState(copy)).toBe(hashState(state));
    expect(splashes.grenade).toBeGreaterThan(0);
    expect(splashes.rockets).toBeGreaterThan(0);
  });
});

/**
 * Small direct fixtures for the boundaries a random crowd rarely hits
 * (suggested on #375): a victim exactly on each kind's reach and one unit
 * past it, a 3x3 headquarters whose footprint but not centre is in reach, and
 * an unfinished enemy tunnel entrance, for both owners. Each compares the
 * whole state (health, shields and ordered events) with the old mechanisms
 * and also states the expected outcome.
 */
describe("splash boundaries match the old mechanisms", () => {
  const SHOOTERS = ["grenadier", "aircraft"] as const;
  const OWNERS = [0, 1] as const;

  function emptyField(): GameState {
    const state = exploreAll(createGame());
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    return state;
  }

  function still(
    state: GameState,
    kind: EntityKind,
    owner: PlayerId,
    at: Point,
  ) {
    const entity = spawnEntity(state, kind, owner, at);
    entity.order = { type: "idle" };
    return entity;
  }

  /** Fires live and old code on copies, expects identical results, returns live. */
  function same(state: GameState, shooter: Entity, target: Entity): GameState {
    const shot = { state, shooterId: shooter.id, targetId: target.id };
    const live = fire(shot, fireShot);
    const legacy = fire(shot, legacyFireShot);
    expect(live.state).toEqual(legacy.state);
    expect(live.hits).toEqual(legacy.hits);
    return live.state;
  }

  const healthOf = (state: GameState, entity: Entity) =>
    state.entities.find((e) => e.id === entity.id)!.health;

  /** Reach of each kind's splash from the target's centre to a Sentinel's centre. */
  const sentinelReach = (kind: (typeof SHOOTERS)[number]) => {
    const splash = DEFINITIONS[kind].splash!;
    return splash.reach === "body"
      ? splash.radius + DEFINITIONS.soldier.radius
      : splash.radius;
  };

  for (const kind of SHOOTERS)
    for (const owner of OWNERS) {
      const enemy = (1 - owner) as PlayerId;

      it(`${kind}, owner ${owner}: hits a victim exactly at its reach, not one unit past it`, () => {
        const state = emptyField();
        const centre = tileCenter(24, 22);
        const target = still(state, "soldier", enemy, centre);
        const reach = sentinelReach(kind);
        const onEdge = still(state, "soldier", enemy, {
          x: centre.x + reach,
          y: centre.y,
        });
        const past = still(state, "soldier", enemy, {
          x: centre.x,
          y: centre.y + reach + 1,
        });
        const shooter = still(state, kind, owner, {
          x: centre.x - 2000,
          y: centre.y,
        });
        const after = same(state, shooter, target);
        expect(healthOf(after, onEdge)).toBeLessThan(onEdge.health);
        expect(healthOf(after, past)).toBe(past.health);
      });

      it(`${kind}, owner ${owner}: a headquarters footprint in reach counts only for a body blast`, () => {
        const state = emptyField();
        const hq = state.entities.find(
          (e) => e.kind === "headquarters" && e.owner === enemy,
        )!;
        const half = FOOTPRINT.headquarters;
        const { tileX, tileY } = tileOf(hq);
        // A Sentinel just outside the footprint's right edge: the grenade's
        // blast touches the footprint, while the HQ's centre is 1.5 tiles
        // plus that gap away, beyond the rockets' one tile.
        const edge = (tileX + half + 1) * TILE;
        const target = still(state, "soldier", enemy, {
          x: edge + 300,
          y: (tileY + 0.5) * TILE,
        });
        const shooter = still(state, kind, owner, {
          x: target.x + 2000,
          y: target.y,
        });
        const after = same(state, shooter, target);
        const hit = healthOf(after, hq) < hq.health;
        expect(hit).toBe(DEFINITIONS[kind].splash!.reach === "body");
      });

      it(`${kind}, owner ${owner}: an unfinished enemy tunnel entrance takes no splash`, () => {
        const g = tunnelGame(enemy, false);
        const entrance = g.s.entities.find((e) => e.id === g.t.entrances[0])!;
        expect(protectedTunnel(g.s, entrance)).toBe(true);
        const target = still(g.s, "soldier", enemy, {
          x: entrance.x + 300,
          y: entrance.y,
        });
        const shooter = still(g.s, kind, owner, {
          x: target.x,
          y: target.y + 2000,
        });
        const after = same(g.s, shooter, target);
        expect(healthOf(after, entrance)).toBe(entrance.health);
        expect(healthOf(after, target)).toBeLessThan(target.health);
      });
    }
});
