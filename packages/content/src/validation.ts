import type { EntityKind, UnitDefinition } from "@bac/shared";

export function validateDefinitions(
  definitions: Record<EntityKind, UnitDefinition>,
): void {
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
  }
}
