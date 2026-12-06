import type { EntityKind } from "@bac/shared";
import { VEHICLE_KINDS } from "./targets";
import { domainOf, isHarvester } from "./units";

/**
 * A ground combat vehicle below this share of its maximum health is
 * crippled (#829). The check is strict, so a vehicle at exactly 25% still
 * moves at full speed.
 */
export const CRIPPLED_HEALTH_PERCENT = 25;
/**
 * A crippled vehicle moves at this percentage of its speed until repaired.
 * In a same-speed chase, 90% cut a damaged Tank's escapes from 9/12 to 3/12,
 * while 85% and lower left it no way out (0/12).
 */
export const CRIPPLED_SPEED_PERCENT = 90;

/**
 * Tanks, Artillery, trucks, Jeeps, Transports and Bulldozers. Ships stay
 * out (water has no terrain slowdown either), and so do Harvesters, so a
 * damaged Harvester doesn't quietly slow the economy.
 */
export function canBeCrippled(kind: EntityKind): boolean {
  return (
    VEHICLE_KINDS.has(kind) && domainOf(kind) === "ground" && !isHarvester(kind)
  );
}

/** Whether a living vehicle is below the crippled health threshold. */
export function isCrippled(entity: {
  kind: EntityKind;
  health: number;
  maxHealth: number;
}): boolean {
  return (
    canBeCrippled(entity.kind) &&
    entity.health > 0 &&
    entity.health * 100 < entity.maxHealth * CRIPPLED_HEALTH_PERCENT
  );
}
