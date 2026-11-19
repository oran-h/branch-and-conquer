import { TILE, type EntityKind, type UnitDefinition } from "@bac/shared";
import { ARMOR_CLASSES, DAMAGE_PERCENT, WEAPON_CLASSES } from "./damage";

/** The farthest a point can be from the centre of the tile it stands on. */
const HALF_TILE_DIAGONAL = Math.ceil((TILE * Math.SQRT2) / 2);

export function validateDefinitions(
  definitions: Record<EntityKind, UnitDefinition>,
  table: typeof DAMAGE_PERCENT = DAMAGE_PERCENT,
): void {
  // A target is observed when the tile it stands on is explored, and a
  // weapon reaches a target's edge. A unit can stand anywhere on its tile, up
  // to half a tile's diagonal from the tile's centre, so sight of at least
  // range + the largest unit radius + that half diagonal always covers it.
  const largestUnit = Math.max(
    0,
    ...Object.values(definitions)
      .filter((d) => d.category === "unit")
      .map((d) => d.radius),
  );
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
      "vision",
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
      ![
        "combat",
        "harvest",
        "stationary",
        "defense",
        "intercept",
        "disarm",
      ].includes(definition.behavior)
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
    if (definition.vision < 1)
      throw new Error(`Invalid ${kind}.vision: expected a positive sight`);
    const sight = definition.range + largestUnit + HALF_TILE_DIAGONAL;
    if (
      definition.needsSpotter !== undefined &&
      (typeof definition.needsSpotter !== "boolean" || definition.damage <= 0)
    )
      throw new Error(`Invalid ${kind}.needsSpotter`);
    if (
      definition.damage > 0 &&
      !definition.needsSpotter &&
      definition.vision < sight
    )
      throw new Error(
        `Invalid ${kind}.vision: must see any unit its weapon can reach`,
      );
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
