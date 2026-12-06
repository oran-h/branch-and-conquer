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
  /** Headquarters job duration as a percentage of its base time. */
  productionDurationPercent?: number;
  headquartersHealthBonus?: number;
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
    fortification: Object.freeze({
      name: "Fortification",
      description:
        "Headquarters gains 600 maximum and current health once, preserving missing health",
      cost: 300,
      researchTicks: 600,
      damageBonus: 0,
      appliesTo: Object.freeze([]),
      headquartersHealthBonus: 600,
    }),
    "production-efficiency": Object.freeze({
      name: "Production Efficiency",
      description: "New headquarters production jobs take 20% less time",
      cost: 300,
      researchTicks: 600,
      damageBonus: 0,
      appliesTo: Object.freeze([]),
      productionDurationPercent: 80,
    }),
  });

export const UPGRADE_KINDS = Object.freeze(
  Object.keys(UPGRADES) as UpgradeKind[],
);

export function isUpgradeKind(value: unknown): value is UpgradeKind {
  return typeof value === "string" && Object.hasOwn(UPGRADES, value);
}
