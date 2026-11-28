import type { UnitDefinition, UnitKind } from "@bac/shared";
import {
  DEFINITIONS,
  HEALERS,
  UNIT_KINDS,
  VEHICLE_KINDS,
  isInfantry,
} from "@bac/content";

export type ProductionGroupId = "infantry" | "vehicles" | "support" | "ships";

export interface ProductionGroup {
  id: ProductionGroupId;
  label: string;
  kinds: UnitKind[];
  defaultExpanded: boolean;
}

const GROUP_ORDER: readonly { id: ProductionGroupId; label: string }[] = [
  { id: "infantry", label: "Infantry" },
  { id: "vehicles", label: "Vehicles & Siege" },
  { id: "support", label: "Support & Economy" },
  { id: "ships", label: "Ships" },
];

/** Classifies a trainable unit into its sidebar production category. */
export function productionGroupOf(
  kind: UnitKind,
  definition: Pick<
    UnitDefinition,
    "behavior" | "armor" | "weapon" | "layer" | "domain"
  > = DEFINITIONS[kind],
): ProductionGroupId {
  // Ships are trained at a port, so they have their own group.
  if (definition.domain === "water") return "ships";
  if (
    definition.behavior === "harvest" ||
    definition.behavior === "disarm" ||
    kind in HEALERS
  )
    return "support";
  // Foot soldiers are Infantry by role, whatever their weapon: the RPG
  // Soldier's rockets are a cannon weapon for armor damage (#556).
  // Healers are caught above, so the Medic (also infantry) stays in
  // Support; keep this check after that one.
  if (isInfantry(kind)) return "infantry";
  if (
    definition.layer === "air" ||
    definition.armor === "heavy" ||
    definition.weapon?.class === "cannon" ||
    VEHICLE_KINDS.has(kind)
  )
    return "vehicles";
  return "infantry";
}

/**
 * Groups trainable units into sidebar categories in a stable display order.
 * Only the category containing Sentinel (`soldier`) starts expanded so the
 * initial sidebar stays compact while keeping core infantry one click away.
 */
export function groupProductionUnits(
  kinds: readonly UnitKind[] = UNIT_KINDS,
): ProductionGroup[] {
  const buckets = new Map<ProductionGroupId, UnitKind[]>(
    GROUP_ORDER.map(({ id }) => [id, []]),
  );
  for (const kind of kinds) {
    buckets.get(productionGroupOf(kind))!.push(kind);
  }
  return GROUP_ORDER.flatMap(({ id, label }) => {
    const groupKinds = buckets.get(id)!;
    if (groupKinds.length === 0) return [];
    return [
      {
        id,
        label,
        kinds: groupKinds,
        // The ships are only listed while a port is selected: show them open.
        defaultExpanded: groupKinds.includes("soldier") || id === "ships",
      },
    ];
  });
}
