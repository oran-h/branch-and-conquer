import type {
  Entity,
  EntityKind,
  GameState,
  PlayerId,
  Point,
} from "@bac/shared";
import {
  DEFINITIONS,
  STORM_CHARGE_TICKS,
  isHarvester,
  tileCenter,
} from "@bac/content";
import { distance } from "./geometry";
import { isUnit } from "./buildings/occupancy";

/**
 * Whether an entity can accept a Hold Position order.
 * Excludes non-combat units, underground units, and fixed-wing UAVs whose
 * loiter/rearm flight controller manages movement and munitions separately.
 */
export function canHoldPosition(entity: Entity): boolean {
  return (
    !entity.tunnel &&
    isUnit(entity) &&
    DEFINITIONS[entity.kind].behavior === "combat" &&
    !entity.uav
  );
}

/** Where a new building's units gather until the player sets a rally point. */
export function defaultRally(owner: PlayerId): Point {
  return tileCenter(owner === 0 ? 12 : 59, owner === 0 ? 36 : 11);
}

export function spawnEntity(
  state: GameState,
  kind: EntityKind,
  owner: PlayerId,
  position: Point,
): Entity {
  const def = DEFINITIONS[kind];
  const entity: Entity = {
    id: state.nextId++,
    kind,
    owner,
    x: position.x,
    y: position.y,
    health: def.health,
    maxHealth: def.health,
    shield: def.shield,
    maxShield: def.shield,
    order:
      def.behavior === "harvest"
        ? { type: "harvest", depositId: null }
        : { type: "idle" },
    waypoints: [],
    ...(def.movement && {
      movement: { path: [], pathGoal: "", blockedTicks: 0 },
    }),
    ...(def.weapon && { weapon: { nextAttack: 0 } }),
    facing: owner === 0 ? 0 : Math.PI,
    ...(def.directionalArmor && { hullFacing: owner === 0 ? 0 : Math.PI }),
    cargo: 0,
    harvestProgress: 0,
    queue: [],
    rally: defaultRally(owner),
    construction: 0,
    repair: null,
    nextRepairTick: 0,
    nextHealTick: 0,
    ...(def.behavior === "beacon" && { charge: STORM_CHARGE_TICKS }),
    camouflagedUntil: 0,
    camouflageProgress: 0,
    lastAttackerId: null,
    lastAttackedTick: -1,
    clearProgress: 0,
  };
  // A unit whose weapon needs setting up starts unset: it has just arrived.
  if (def.setupTicks) entity.movedAt = state.tick;
  if (def.munitions)
    entity.uav = {
      munitions: def.munitions.load,
      loiter: null,
      loiterStep: 0,
      returning: false,
      rearmUntil: null,
    };
  state.entities.push(entity);
  return entity;
}

/** Optional local observation of damage to a single player's own entities. */
export interface DamageObserver {
  owner: PlayerId;
  hit(victim: Readonly<Pick<Entity, "kind" | "x" | "y" | "health">>): void;
}

/** Applies damage to an entity's shield first, then carries overflow to health. */
export function applyDamage(
  entity: Entity,
  amount: number,
  observer?: DamageObserver,
): void {
  // Any hit gives a camouflaged unit away (#321).
  if (amount > 0) entity.camouflagedUntil = 0;
  // An Iron Curtain turns every hit into a harmless one (#810).
  if (entity.ironCurtain) return;
  const absorbed = Math.min(entity.shield, amount);
  entity.shield -= absorbed;
  entity.health -= amount - absorbed;
  if (amount > 0 && observer?.owner === entity.owner)
    observer.hit({
      kind: entity.kind,
      x: entity.x,
      y: entity.y,
      health: entity.health,
    });
}

export function headquarters(
  state: Readonly<GameState>,
  owner: PlayerId,
): Entity | undefined {
  return state.entities.find(
    (e) => e.owner === owner && e.kind === "headquarters",
  );
}

export function escortTarget(state: GameState, owner: PlayerId, id: unknown) {
  return state.entities.find(
    (entity) =>
      entity.id === id &&
      entity.owner === owner &&
      isHarvester(entity.kind) &&
      entity.health > 0,
  );
}

export function closestDeposit(state: GameState, position: Point) {
  return state.map.deposits
    .filter((d) => d.amount > 0 && !d.salvage)
    .sort(
      (a, b) => distance(a, position) - distance(b, position) || a.id - b.id,
    )[0];
}
