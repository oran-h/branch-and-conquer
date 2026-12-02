import type { EntityKind } from "@bac/shared";
import { DEFINITIONS } from "./units";
import { isInfantry } from "./units/anti-tank-drone";

/** What kind of target an entity is, for weapons that only hit some kinds. */
export type TargetClass = "infantry" | "vehicle" | "building" | "air";

/**
 * Mobile kinds that count as vehicles. A flying unit (`layer: "air"`, the
 * anti-tank drone) is air, every other mobile kind is infantry, and every
 * building kind is a building. Any unit with a target restriction
 * (`TARGET_RULES`) uses this one classification.
 */
export const VEHICLE_KINDS: ReadonlySet<EntityKind> = new Set<EntityKind>([
  "tank",
  "artillery",
  "flak-truck",
  "harvester",
  "heavy-harvester",
  "bulldozer",
  "pontoon-bridgelayer",
  "troop-transport",
  "attack-jeep",
  "gunboat",
  "jet-ski",
  "warship",
]);

export function targetClass(kind: EntityKind): TargetClass {
  if (DEFINITIONS[kind].category === "building") return "building";
  if (DEFINITIONS[kind].layer === "air") return "air";
  return VEHICLE_KINDS.has(kind) ? "vehicle" : "infantry";
}

/**
 * A weapon that only hits some target classes. `automatic` lists what the unit
 * picks by itself (idle, attack-move, escort); `ordered` what an explicit
 * attack order may name; `reason` explains a refused order to the player.
 */
export interface TargetRule {
  automatic: readonly TargetClass[];
  ordered: readonly TargetClass[];
  reason: string;
  acceptsKind?: (kind: EntityKind) => boolean;
}

/** Kinds whose weapons are restricted. Every other weapon hits any enemy. */
export const TARGET_RULES: Partial<Record<EntityKind, TargetRule>> = {
  "cryo-trooper": {
    automatic: [],
    ordered: ["infantry", "vehicle"],
    acceptsKind: () => false,
    reason: "Use Freeze Shot to target an enemy ground unit.",
  },
  "flame-trooper": {
    automatic: ["infantry"],
    ordered: ["infantry"],
    acceptsKind: isInfantry,
    reason: "Flame Troopers can only attack ground infantry.",
  },
  "rpg-soldier": {
    automatic: ["vehicle"],
    ordered: ["vehicle", "building"],
    reason: "RPG soldiers can only attack vehicles and buildings.",
  },
  "attack-jeep": {
    automatic: ["infantry"],
    ordered: ["infantry"],
    acceptsKind: isInfantry,
    reason: "Attack Jeeps can only fire at ground infantry.",
  },
  // The Attack Dog (#423) bites infantry only.
  "attack-dog": {
    automatic: ["infantry"],
    ordered: ["infantry"],
    reason: "Attack Dogs can only bite infantry.",
  },
  // The UAV (#589) never picks a target by itself: it fires only where its
  // player orders, so its 15 munitions are spent on the player's choices.
  uav: {
    automatic: [],
    ordered: ["infantry", "vehicle", "building"],
    reason: "The UAV strikes ground targets only.",
  },
};
