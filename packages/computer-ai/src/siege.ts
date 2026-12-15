import {
  TILE,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { canTarget, distance, orderTargetCheck } from "@bac/simulation";

/** Radius around enemy HQ used to gauge the enemy's home defensive posture. */
const ENEMY_HOME_RADIUS = 11 * TILE;

export interface TurtleAssessment {
  /** Number of visible enemy defensive towers (Turrets + Sniper Towers). */
  enemyTowers: number;
  /** Number of visible enemy combat units staged near enemy HQ. */
  enemyHomeDefenders: number;
  /** Whether the opponent is fortifying behind static defensive towers. */
  enemyTurtling: boolean;
}

/** Evaluates whether the opponent is turtling behind defensive towers using visible state only. */
export function assessEnemyTurtle(
  state: Readonly<GameState>,
  playerId: PlayerId,
  enemyBase: Point,
): TurtleAssessment {
  let enemyTowers = 0;
  let enemyHomeDefenders = 0;

  for (const entity of state.entities) {
    if (entity.owner === playerId || entity.health <= 0) continue;
    if (entity.kind === "turret" || entity.kind === "sniper-tower") {
      enemyTowers++;
    } else if (
      DEFINITIONS[entity.kind].behavior === "combat" &&
      distance(entity, enemyBase) <= ENEMY_HOME_RADIUS
    ) {
      enemyHomeDefenders++;
    }
  }

  return {
    enemyTowers,
    enemyHomeDefenders,
    enemyTurtling: enemyTowers > 0,
  };
}

function artilleryTargetPriority(target: Entity, hq: Entity): number {
  let tier = 5;
  switch (target.kind) {
    case "artillery":
      tier = 0;
      break;
    case "sniper-tower":
      tier = 1;
      break;
    case "turret":
      tier = 2;
      break;
    case "medic":
      tier = 3;
      break;
    case "tank":
      tier = 3;
      break;
    case "headquarters":
      tier = 4;
      break;
    default:
      tier = 5;
  }
  // Prefer closer threats within the same tier, then lowest remaining HP.
  return (
    tier * 100_000 +
    Math.floor(distance(target, hq) / 200) * 10 +
    Math.min(999, target.health + target.shield)
  );
}

/**
 * Directs friendly Artillery to bombard high-value targets from maximum
 * standoff range without marching into close-range combat. Targets already in
 * range are prioritized first; on larger maps, Artillery advances only until
 * it enters its 32-tile standoff range.
 */
export function planArtilleryOrders(
  state: Readonly<GameState>,
  base: { playerId: PlayerId; tick: number },
  hq: Entity,
  artilleryUnits: readonly Entity[],
): GameCommand[] {
  if (artilleryUnits.length === 0) return [];
  const enemies = state.entities.filter(
    (e) => e.owner !== base.playerId && e.health > 0,
  );
  if (enemies.length === 0) return [];

  const range = DEFINITIONS.artillery.weapon!.range;
  const grouped = new Map<number, number[]>();

  for (const gun of artilleryUnits) {
    const eligible = enemies.filter(
      (e) => canTarget(gun, e) && orderTargetCheck(gun.kind, e.kind).ok,
    );
    if (eligible.length === 0) continue;
    const byPriority = (a: Entity, b: Entity) =>
      artilleryTargetPriority(a, hq) - artilleryTargetPriority(b, hq) ||
      a.id - b.id;
    const inReach = eligible
      .filter((e) => distance(gun, e) <= range + DEFINITIONS[e.kind].radius)
      .sort(byPriority);
    const target = inReach[0] ?? [...eligible].sort(byPriority)[0];
    if (!target) continue;
    if (gun.order.type === "attack" && gun.order.targetId === target.id)
      continue;
    const bucket = grouped.get(target.id);
    if (bucket) bucket.push(gun.id);
    else grouped.set(target.id, [gun.id]);
  }

  const commands: GameCommand[] = [];
  for (const [targetId, entityIds] of grouped) {
    commands.push({
      ...base,
      type: "attack",
      entityIds,
      targetId,
    });
  }
  return commands;
}
