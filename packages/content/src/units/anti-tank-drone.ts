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
 * the Machine Gunner (#253), the Engineer (#142) and the Thief (#830) are infantry. The production menu also uses
 * it to list a unit under Infantry (#556).
 */
export function isInfantry(kind: EntityKind): boolean {
  return (
    kind === "soldier" ||
    kind === "scout" ||
    kind === "shielded-sentinel" ||
    kind === "medic" ||
    kind === "grenadier" ||
    kind === "cryo-trooper" ||
    kind === "flame-trooper" ||
    kind === "rpg-soldier" ||
    kind === "machine-gunner" ||
    kind === "engineer" ||
    kind === "thief"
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
  behavior: "intercept",
  health: 90,
  cost: 500,
  buildTicks: Math.ceil(tankDefinition.buildTicks / 2),
  movement: { speed: 240 },
  vision: 5000,
  radius: 180,
  shield: 0,
};
