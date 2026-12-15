import {
  ANTI_TANK_DRONE_IMPACT_FRACTION,
  AIRSTRIKE_DAMAGE,
  DEFINITIONS,
  MINE_DAMAGE,
} from "@bac/content";
import type { EntityKind } from "@bac/shared";

export function pieceAbilityStat(kind: EntityKind) {
  if (kind === "anti-tank-drone")
    return {
      label: "Impact damage",
      value: `${ANTI_TANK_DRONE_IMPACT_FRACTION * 100}% of Tank max health`,
    };
  if (kind === "headquarters")
    return { label: "Airstrike damage", value: String(AIRSTRIKE_DAMAGE) };
  if (kind === "soldier" || kind === "shielded-sentinel")
    return { label: "Mine damage", value: String(MINE_DAMAGE) };
}

export function pieceStats(kind: EntityKind) {
  const def = DEFINITIONS[kind];
  const stats = [{ label: "Health", value: String(def.health) }];
  if (def.behavior !== "intercept")
    stats.push({
      label: "Base damage per shot",
      value: def.weapon ? String(def.weapon.damage) : "No attack",
    });
  const ability = pieceAbilityStat(kind);
  if (ability) stats.push(ability);
  return stats;
}

export function pieceStatsText(kind: EntityKind): string {
  return pieceStats(kind)
    .map(
      (stat) =>
        `${stat.label === "Health" ? "Max health" : stat.label}: ${stat.value}`,
    )
    .join(" · ");
}
