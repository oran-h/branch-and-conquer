import type { ArmorClass, WeaponClass } from "@bac/shared";

/**
 * Percentage of a shot's damage (base plus research) dealt by each weapon
 * class to each armor class. Integers only; the simulation rounds the scaled
 * shot once, half up, and never below 1. Mines and airstrikes are not scaled.
 */
export const DAMAGE_PERCENT: Readonly<
  Record<WeaponClass, Readonly<Record<ArmorClass, number>>>
> = Object.freeze({
  rifle: Object.freeze({ light: 100, heavy: 50, structure: 100 }),
  cannon: Object.freeze({ light: 100, heavy: 125, structure: 100 }),
  // Grenades (#393). Same percentages as rifle when introduced, so the
  // Grenadier's balance did not change; tune it here independently of rifles.
  explosive: Object.freeze({ light: 100, heavy: 50, structure: 100 }),
});

export const WEAPON_CLASSES = Object.freeze([
  "rifle",
  "cannon",
  "explosive",
] as const satisfies readonly WeaponClass[]);

export const ARMOR_CLASSES = Object.freeze([
  "light",
  "heavy",
  "structure",
] as const satisfies readonly ArmorClass[]);

/** Player-facing names of the weapon classes. */
export const WEAPON_LABELS: Readonly<Record<WeaponClass, string>> =
  Object.freeze({
    rifle: "Rifle",
    cannon: "Cannon",
    explosive: "Explosive",
  });

/** Player-facing names of the armor classes. */
export const ARMOR_LABELS: Readonly<Record<ArmorClass, string>> = Object.freeze(
  { light: "Light", heavy: "Heavy", structure: "Structure" },
);

/**
 * Directional armor arcs (#633), in degrees either side of the chassis
 * heading: the front is within FRONT_ARC_DEGREES of straight ahead, the rear
 * within REAR_ARC_DEGREES of straight behind, and the sides are the rest.
 * An angle exactly on a boundary counts as a side.
 */
export const FRONT_ARC_DEGREES = 60;
export const REAR_ARC_DEGREES = 45;
