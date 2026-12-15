import type { EntityKind, UnitUpgradeKind } from "@bac/shared";

/**
 * A damage upgrade bought for individual units, on top of the army-wide
 * headquarters research in `upgrades.ts`. The bought unit keeps fighting while
 * it upgrades and deals `damageBonus` more per shot once it finishes.
 */
export interface UnitUpgradeDefinition {
  name: string;
  description: string;
  /** The one kind of unit this upgrade can be bought for. */
  appliesTo: EntityKind;
  /** Credits paid for each upgraded unit when the order is accepted. */
  cost: number;
  /** Ticks from the accepted order until the unit's bonus takes effect. */
  upgradeTicks: number;
  /** Damage added to each of the unit's shots once upgraded. */
  damageBonus: number;
}

export const UNIT_UPGRADES: Readonly<
  Record<UnitUpgradeKind, UnitUpgradeDefinition>
> = Object.freeze({
  "tank-cannon": Object.freeze({
    name: "Tank Cannon",
    description: "A heavier cannon: each shot deals more damage",
    appliesTo: "tank",
    cost: 100,
    upgradeTicks: 200,
    damageBonus: 15,
  }),
  "siege-shells": Object.freeze({
    name: "Siege Shells",
    description: "Heavier shells: each shot deals more damage",
    appliesTo: "artillery",
    cost: 500,
    upgradeTicks: 300,
    damageBonus: 25,
  }),
});

export const UNIT_UPGRADE_KINDS = Object.freeze(
  Object.keys(UNIT_UPGRADES) as UnitUpgradeKind[],
);

export function isUnitUpgradeKind(value: unknown): value is UnitUpgradeKind {
  return typeof value === "string" && Object.hasOwn(UNIT_UPGRADES, value);
}

/** The upgrade that can be bought for units of `kind`, if any. */
export function unitUpgradeFor(kind: EntityKind): UnitUpgradeKind | undefined {
  return UNIT_UPGRADE_KINDS.find((u) => UNIT_UPGRADES[u].appliesTo === kind);
}
