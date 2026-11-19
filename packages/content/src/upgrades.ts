import type { EntityKind, UpgradeKind } from "@bac/shared";

/** One-time research bought at the headquarters. */
export interface UpgradeDefinition {
  name: string;
  description: string;
  /** Credits paid when the research starts. */
  cost: number;
  /** Ticks from the start of research until the upgrade takes effect. */
  researchTicks: number;
  /** Damage added to each shot of the affected kinds. */
  damageBonus: number;
  /** Kinds whose weapons the upgrade improves. */
  appliesTo: readonly EntityKind[];
}

export const UPGRADES: Readonly<Record<UpgradeKind, UpgradeDefinition>> =
  Object.freeze({
    "sentinel-weapons": Object.freeze({
      name: "Sentinel Weapons",
      description:
        "Sentinels and Shielded Sentinels deal more damage with every shot",
      cost: 150,
      researchTicks: 600,
      damageBonus: 3,
      appliesTo: Object.freeze(["soldier", "shielded-sentinel"] as const),
    }),
  });

export const UPGRADE_KINDS = Object.freeze(
  Object.keys(UPGRADES) as UpgradeKind[],
);

export function isUpgradeKind(value: unknown): value is UpgradeKind {
  return typeof value === "string" && Object.hasOwn(UPGRADES, value);
}
