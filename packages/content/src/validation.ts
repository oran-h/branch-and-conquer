import type { EntityKind, UnitDefinition } from "@bac/shared";
import { ARMOR_CLASSES, DAMAGE_PERCENT, WEAPON_CLASSES } from "./damage";

export function validateDefinitions(
  definitions: Record<EntityKind, UnitDefinition>,
  table: typeof DAMAGE_PERCENT = DAMAGE_PERCENT,
): void {
  validateDamageTable(table);
  for (const [kind, definition] of Object.entries(definitions)) {
    for (const key of [
      "health",
      "cost",
      "buildTicks",
      "speed",
      "radius",
      "damage",
      "range",
      "cooldown",
      "shield",
    ] as const) {
      const value = definition[key];
      if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value < 0 ||
        !Number.isInteger(value)
      ) {
        throw new Error(
          `Invalid ${kind}.${key}: expected a nonnegative integer`,
        );
      }
    }
    if (
      !definition.name ||
      !definition.description ||
      definition.health <= 0 ||
      definition.radius <= 0 ||
      !["unit", "building"].includes(definition.category) ||
      !["combat", "harvest", "stationary", "defense", "disarm"].includes(
        definition.behavior,
      )
    )
      throw new Error(`Invalid ${kind} definition`);
    if (
      definition.category === "unit" &&
      (definition.speed <= 0 || definition.buildTicks <= 0)
    )
      throw new Error(`Invalid ${kind} movement/production`);
    if (
      definition.behavior === "defense" &&
      (definition.category !== "building" ||
        definition.damage <= 0 ||
        definition.buildTicks <= 0)
    )
      throw new Error(`Invalid ${kind} defense`);
    if (
      definition.damage > 0 &&
      (definition.cooldown < 1 || definition.range < 1)
    )
      throw new Error(`Invalid ${kind} weapon`);
    validateClasses(kind, definition);
  }
}

/** Every weapon and armor pair needs a positive integer percentage. */
function validateDamageTable(table: typeof DAMAGE_PERCENT): void {
  for (const weapon of WEAPON_CLASSES)
    for (const armor of ARMOR_CLASSES) {
      const percent: unknown = table[weapon]?.[armor];
      if (
        typeof percent !== "number" ||
        !Number.isSafeInteger(percent) ||
        percent <= 0
      )
        throw new Error(
          `Invalid damage percent for ${weapon} against ${armor}: expected a positive integer`,
        );
    }
}

/** A known armor class, and a known weapon class exactly when armed. */
function validateClasses(kind: string, definition: UnitDefinition): void {
  if (!(ARMOR_CLASSES as readonly unknown[]).includes(definition.armor))
    throw new Error(`Invalid ${kind}.armor: expected a known armor class`);
  const weapon: unknown = definition.weapon;
  if (definition.damage > 0) {
    if (!(WEAPON_CLASSES as readonly unknown[]).includes(weapon))
      throw new Error(`Invalid ${kind}.weapon: expected a known weapon class`);
  } else if (weapon !== null)
    throw new Error(`Invalid ${kind}.weapon: an unarmed piece has no weapon`);
}
