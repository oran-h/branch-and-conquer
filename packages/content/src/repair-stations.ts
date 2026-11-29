import type { EntityKind, UnitDefinition } from "@bac/shared";

/**
 * A finished building that repairs its owner's units around it, for free and
 * on a fixed rhythm, while they stay in range (#743). It shares the Medic
 * heal lockout (`nextHealTick`), so repair sources never stack on a unit.
 */
export interface RepairStationProfile {
  /** Which friendly units it repairs: `ships` are units of the water domain. */
  serves: "ships";
  /** Reach from the building's centre to the unit's centre, in world units. */
  radius: number;
  /** One repair pulse every this many ticks, on ticks divisible by it. */
  intervalTicks: number;
  /** Share of each unit's maximum health restored per pulse, rounded up. */
  percent: number;
}

/**
 * Buildings that repair nearby units. First balance guess, to be tuned by
 * playing: a Port brings a ship from wrecked to full in about 34 seconds.
 */
export const REPAIR_STATIONS: Partial<
  Record<EntityKind, RepairStationProfile>
> = {
  port: { serves: "ships", radius: 3000, intervalTicks: 20, percent: 3 },
};

/** Health one pulse of `profile` restores to a unit of `maxHealth`. */
export function repairStationAmount(
  profile: RepairStationProfile,
  maxHealth: number,
): number {
  return Math.ceil((maxHealth * profile.percent) / 100);
}

/** A repair station is a building with a positive whole reach and rhythm. */
export function validateRepairStations(
  definitions: Record<EntityKind, UnitDefinition>,
  stations: Partial<Record<EntityKind, RepairStationProfile>>,
): void {
  for (const [kind, profile] of Object.entries(stations)) {
    if (!profile) continue;
    if (
      !(kind in definitions) ||
      definitions[kind as EntityKind].category !== "building"
    )
      throw new Error(`Invalid ${kind} repair station: not a building`);
    for (const field of ["radius", "intervalTicks"] as const) {
      const value = profile[field];
      if (!Number.isInteger(value) || value <= 0)
        throw new Error(
          `Invalid ${kind} repair station: ${field} must be a positive integer`,
        );
    }
    if (
      !Number.isInteger(profile.percent) ||
      profile.percent < 1 ||
      profile.percent > 100
    )
      throw new Error(
        `Invalid ${kind} repair station: percent must be a whole number from 1 to 100`,
      );
  }
}
