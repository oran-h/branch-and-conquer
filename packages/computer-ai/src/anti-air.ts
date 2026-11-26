import {
  TILE,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import {
  canTarget,
  distance,
  isAirborne,
  nearestWalkable,
} from "@bac/simulation";
import { DEFENSE_RADIUS, HARVESTER_GUARD_RADIUS } from "./profiles";

const AIR_INTERCEPT_RADIUS = 12 * TILE;

export interface HomeAirThreat {
  kind: "base" | "harvester";
  asset: Entity;
  threat: Entity;
}

/** Observed living enemy airborne units in `seen` (strictly fog-of-war legal). */
export function observedAirThreats(
  seen: Readonly<GameState>,
  playerId: PlayerId,
): Entity[] {
  return seen.entities
    .filter(
      (entity) =>
        entity.owner !== playerId && entity.health > 0 && isAirborne(entity),
    )
    .sort((a, b) => a.id - b.id);
}

/**
 * Target number of Flak Trucks to maintain when enemy air units have been
 * observed. Zero when no enemy flyers are observed so ground-only matches
 * keep their standard army composition.
 */
export function desiredFlakCount(
  fightersCount: number,
  observedAirCount: number,
): number {
  if (observedAirCount <= 0) return 0;
  const maxShare = Math.max(2, Math.floor((fightersCount + 2) / 2));
  return Math.min(4, Math.max(2, observedAirCount * 2), maxShare);
}

/** Nearest observed enemy air unit threatening HQ or any friendly Harvester. */
export function homeAirThreat(
  hq: Entity,
  harvesters: readonly Entity[],
  airThreats: readonly Entity[],
): HomeAirThreat | undefined {
  const hqAir = airThreats
    .filter((enemy) => distance(enemy, hq) <= DEFENSE_RADIUS)
    .sort((a, b) => distance(a, hq) - distance(b, hq) || a.id - b.id)[0];
  if (hqAir) return { kind: "base", asset: hq, threat: hqAir };

  for (const harvester of harvesters) {
    const raider = airThreats
      .filter((enemy) => distance(enemy, harvester) <= HARVESTER_GUARD_RADIUS)
      .sort(
        (a, b) =>
          distance(a, harvester) - distance(b, harvester) || a.id - b.id,
      )[0];
    if (raider) return { kind: "harvester", asset: harvester, threat: raider };
  }
  return undefined;
}

/**
 * Scrambles nearby air-capable fighters (e.g. Flak Trucks) with bounded
 * defensive orders (`escort` for a threatened Harvester, or `attack-move` to a
 * walkable point inside HQ's defense radius) so they engage raiders without
 * chasing retreating flyers across the map. Never orders ground-only units to
 * chase a flyer they cannot shoot.
 */
export function planAirDefense(
  seen: Readonly<GameState>,
  airThreat: HomeAirThreat,
  fighters: readonly Entity[],
  playerId: PlayerId,
  tick: number,
): { guards: Entity[]; commands: GameCommand[] } {
  const { asset, kind, threat } = airThreat;
  const guards = fighters
    .filter(
      (unit) =>
        canTarget(unit, threat) &&
        distance(unit, threat) <= AIR_INTERCEPT_RADIUS,
    )
    .sort((a, b) => distance(a, threat) - distance(b, threat) || a.id - b.id)
    .slice(0, 3);
  if (kind === "harvester") {
    const needsEscort = guards.filter(
      (unit) =>
        unit.order.type !== "escort" || unit.order.targetId !== asset.id,
    );
    const commands: GameCommand[] = needsEscort.length
      ? [
          {
            type: "escort",
            playerId,
            tick,
            entityIds: needsEscort.map((unit) => unit.id),
            targetId: asset.id,
          },
        ]
      : [];
    return { guards, commands };
  }
  const candidate = nearestWalkable(seen as GameState, threat);
  const anchor =
    candidate && distance(candidate, asset) <= DEFENSE_RADIUS
      ? candidate
      : asset.rally;
  const needsOrder = guards.filter(
    (unit) =>
      !(unit.order.type === "idle" && distance(unit, anchor) <= 1.5 * TILE) &&
      !(
        unit.order.type === "attack-move" &&
        distance(unit.order.destination, anchor) <= 1.5 * TILE
      ),
  );
  const commands: GameCommand[] = needsOrder.length
    ? [
        {
          type: "attack-move",
          playerId,
          tick,
          entityIds: needsOrder.map((unit) => unit.id),
          destination: { x: anchor.x, y: anchor.y },
        },
      ]
    : [];
  return { guards, commands };
}
