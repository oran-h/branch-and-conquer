import { DEFINITIONS, DRONE_INTERCEPT_WEAPONS } from "@bac/content";

/** Static eligibility from systems/drones.ts; readiness and range still apply. */
export function droneCounterNames(): string[] {
  return Object.values(DEFINITIONS)
    .filter(
      (definition) =>
        (definition.behavior === "combat" ||
          definition.behavior === "defense") &&
        (definition.layer ?? "ground") === "ground" &&
        definition.weapon !== undefined &&
        definition.weapon.damage > 0 &&
        (definition.interceptsDrones ??
          DRONE_INTERCEPT_WEAPONS.includes(definition.weapon.class)),
    )
    .map((definition) => definition.name);
}
