import { DEFINITIONS, GARRISON, GARRISON_SITES } from "@bac/content";
import { TILE, type GameState } from "@bac/shared";

/** Validate membership across every off-field container before common entity checks. */
export function restoreGarrisons(state: GameState): void {
  const invalid = () => new Error("Invalid strongpoint membership in snapshot");
  if (!Object.hasOwn(state, "garrisons")) {
    if (
      state.entities.some(
        (unit) =>
          unit.order?.type === "enter-garrison" ||
          unit.order?.type === "attack-garrison",
      )
    )
      throw invalid();
    return;
  }
  if (
    !Array.isArray(state.garrisons) ||
    (state.garrisons.length !== 0 &&
      state.garrisons.length !== GARRISON_SITES.length)
  )
    throw invalid();
  if (
    state.garrisons.length &&
    (state.mode || (state.map.id ?? "verdant-divide") !== "verdant-divide")
  )
    throw invalid();
  const ids = new Set([
    ...state.entities.map((unit) => unit.id),
    ...state.entities
      .flatMap((unit) => unit.passengers ?? [])
      .map((unit) => unit.id),
    ...(state.cableCar?.journey?.passengers ?? []).map((unit) => unit.id),
    ...state.entities
      .flatMap((unit) => (unit.repairBay ? [unit.repairBay] : []))
      .map((unit) => unit.id),
  ]);
  const safe = (value: number, min = 0, max = Number.MAX_SAFE_INTEGER) =>
    Number.isSafeInteger(value) && value >= min && value <= max;
  for (const [index, building] of state.garrisons.entries()) {
    const site = GARRISON_SITES[index]!;
    if (
      !building ||
      Object.keys(building).length !== 7 ||
      building.id !== index + 1 ||
      building.x !== (site.tileX + 0.5) * TILE ||
      building.y !== (site.tileY + 0.5) * TILE ||
      !safe(building.health, 0, GARRISON.health) ||
      ![null, 0, 1].includes(building.owner) ||
      typeof building.exitBlocked !== "boolean" ||
      !Array.isArray(building.occupants) ||
      building.occupants.length > GARRISON.capacity ||
      (building.occupants.length === 0) !== (building.owner === null) ||
      (building.health === 0 && building.occupants.length > 0) ||
      (building.exitBlocked && building.occupants.length === 0)
    )
      throw invalid();
    for (const unit of building.occupants) {
      if (
        !unit ||
        unit.kind !== "soldier" ||
        unit.owner !== building.owner ||
        !safe(unit.id, 1, state.nextId - 1) ||
        ids.has(unit.id) ||
        unit.maxHealth !== DEFINITIONS.soldier.health ||
        !safe(unit.health, 1, unit.maxHealth) ||
        unit.maxShield !== DEFINITIONS.soldier.shield ||
        !safe(unit.shield, 0, unit.maxShield) ||
        !safe(unit.x, building.x - TILE, building.x + TILE) ||
        !safe(unit.y, building.y - TILE, building.y + TILE) ||
        !Number.isFinite(unit.facing) ||
        unit.tunnel ||
        unit.passengers ||
        unit.uav ||
        unit.order?.type !== "idle" ||
        !Array.isArray(unit.waypoints) ||
        unit.waypoints.length ||
        unit.cargo !== 0 ||
        unit.construction !== 0 ||
        unit.repair !== null ||
        unit.camouflagedUntil !== 0
      )
        throw invalid();
      ids.add(unit.id);
    }
  }
  for (const unit of state.entities) {
    if (
      unit.order?.type === "enter-garrison" ||
      unit.order?.type === "attack-garrison"
    )
      if (
        !safe(unit.order.garrisonId, 1, GARRISON_SITES.length) ||
        !state.garrisons.length ||
        unit.tunnel
      )
        throw invalid();
  }
}
