import type { EntityKind, UnitDefinition } from "@bac/shared";
import { tankDefinition } from "./tank";

export const ANTI_TANK_DRONE_IMPACT_FRACTION = 0.5;

export const DRONE_INFANTRY_IMPACT = {
  directFraction: 0.75,
  splashFraction: 0.5,
  tileRadius: 1,
  maxNeighbors: 3,
} as const;

/**
 * Foot soldiers: the Drone's infantry targets (75% of maximum health on the
 * primary target, 50% on up to three observed infantry neighbours). Every new
 * infantry kind belongs here; the Grenadier (#192), the RPG soldier (#237)
 * and the Machine Gunner (#253) are infantry. The production menu also uses
 * it to list a unit under Infantry (#556).
 */
export function isInfantry(kind: EntityKind): boolean {
  return (
    kind === "soldier" ||
    kind === "shielded-sentinel" ||
    kind === "medic" ||
    kind === "grenadier" ||
    kind === "rpg-soldier" ||
    kind === "machine-gunner"
  );
}

export function isDroneTarget(kind: EntityKind): boolean {
  return kind === "tank" || isInfantry(kind);
}

export const antiTankDroneDefinition: UnitDefinition = {
  name: "Anti-Tank Drone",
  description: "Single-use interceptor against Tanks and infantry",
  category: "unit",
  layer: "air",
  armor: "light",
  weapon: null,
  behavior: "intercept",
  health: 90,
  cost: 500,
  buildTicks: Math.ceil(tankDefinition.buildTicks / 2),
  speed: 240,
  vision: 5000,
  radius: 180,
  // Impact damage is calculated from the target’s maximum health.
  damage: 0,
  range: 180,
  cooldown: 1,
  shield: 0,
};
