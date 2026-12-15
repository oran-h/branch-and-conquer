import {
  TILE,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import { canAttack, DEFINITIONS, isInfantry } from "@bac/content";
import {
  distance,
  findPath,
  isExplored,
  seesTile,
  walkable,
} from "@bac/simulation";

const DEFENSE_RADIUS = 6.5 * TILE;
const ESCORT_RADIUS = 5 * TILE;
const RESERVE_RADIUS = 8 * TILE;

export function enemyCombatants(
  entities: readonly Entity[],
  owner: PlayerId,
): Entity[] {
  return entities.filter(
    (entity) =>
      entity.owner !== owner && entity.health > 0 && canAttack(entity.kind),
  );
}

export function desiredTankCount(
  fighters: number,
  observedEnemies: readonly Entity[],
): number {
  const standard = Math.floor(fighters / 4);
  if (fighters < 3) return standard;
  // Heavy armor calls for Tanks; flyers are answered by Flak Trucks (#429) and
  // helicopters (#328) rather than ground-only Tanks.
  const heavy = observedEnemies.filter(
    (entity) => DEFINITIONS[entity.kind].armor === "heavy",
  ).length;
  return Math.max(standard, Math.min(heavy, Math.ceil(fighters / 2)));
}

/**
 * Attack Dogs (#423) answer enemy infantry: once the army has six fighters,
 * one dog for every three observed enemy foot soldiers, at most two. Never
 * before infantry is seen, so an all-vehicle enemy draws no dogs.
 */
export function desiredDogCount(
  fighters: number,
  observedEnemies: readonly Entity[],
): number {
  if (fighters < 6) return 0;
  const infantry = observedEnemies.filter((e) => isInfantry(e.kind)).length;
  return Math.min(2, Math.floor(infantry / 3));
}

type ThreatenedAsset = { kind: "base" | "harvester"; asset: Entity };

export function threatenedAsset(
  hq: Entity,
  harvesters: readonly Entity[],
  enemies: readonly Entity[],
): ThreatenedAsset | undefined {
  if (enemies.some((enemy) => distance(enemy, hq) <= DEFENSE_RADIUS))
    return { kind: "base", asset: hq };
  const worker = harvesters.find((unit) =>
    enemies.some((enemy) => distance(enemy, unit) <= ESCORT_RADIUS),
  );
  if (worker) return { kind: "harvester", asset: worker };
}

/** Guard a friendly position or unit without giving a persistent chase order. */
export function planDefense(
  threat: ThreatenedAsset,
  fighters: readonly Entity[],
  playerId: PlayerId,
  tick: number,
): { guards: Entity[]; commands: GameCommand[] } {
  const { asset, kind } = threat;
  const anchor = kind === "base" ? asset.rally : asset;
  const guards = fighters
    .filter((unit) => distance(unit, anchor) <= RESERVE_RADIUS)
    .sort((a, b) => distance(a, anchor) - distance(b, anchor) || a.id - b.id)
    .slice(0, 2);
  if (kind === "harvester") {
    const newGuards = guards.filter(
      (unit) =>
        unit.order.type !== "escort" || unit.order.targetId !== asset.id,
    );
    const commands: GameCommand[] = newGuards.length
      ? [
          {
            type: "escort",
            playerId,
            tick,
            targetId: asset.id,
            entityIds: newGuards.map((unit) => unit.id),
          },
        ]
      : [];
    return { guards, commands };
  }
  const returningGuards = guards.filter(
    (unit) =>
      !(unit.order.type === "idle" && distance(unit, anchor) <= 1.5 * TILE) &&
      !(
        unit.order.type === "move" &&
        distance(unit.order.destination, anchor) <= TILE
      ),
  );
  const commands: GameCommand[] = returningGuards.length
    ? [
        {
          type: "move",
          playerId,
          tick,
          entityIds: returningGuards.map((unit) => unit.id),
          destination: { x: anchor.x, y: anchor.y },
        },
      ]
    : [];
  return { guards, commands };
}

/** A weak flank needs positive scouting evidence and a route the assault force can reach. */
export function scoutedApproach(
  seen: GameState,
  playerId: PlayerId,
  scout: Entity,
  force: Entity,
  enemyBase: Entity,
  enemies: readonly Entity[],
): { x: number; y: number } | undefined {
  const tileX = Math.floor(enemyBase.x / TILE);
  const tileY = Math.floor(enemyBase.y / TILE);
  const offsets = [
    [0, -3],
    [3, 0],
    [0, 3],
    [-3, 0],
  ] as const;
  const candidates = offsets.flatMap(([dx, dy]) => {
    const x = tileX + dx,
      y = tileY + dy;
    if (
      !walkable(seen, x, y) ||
      !isExplored(seen, playerId, x, y) ||
      !seesTile(scout, x, y)
    )
      return [];
    const point = { x: x * TILE + TILE / 2, y: y * TILE + TILE / 2 };
    if (
      enemies.filter((enemy) => distance(enemy, point) <= 4 * TILE).length > 1
    )
      return [];
    const path = findPath(seen, force, point);
    return path.length ? [{ point, length: path.length }] : [];
  });
  return candidates.sort((a, b) => a.length - b.length)[0]?.point;
}
