import { DEFINITIONS, domainOf } from "@bac/content";
import type { CommandResult, Entity, GameState, Point } from "@bac/shared";
import { tileOf } from "../buildings/occupancy";
import { forgetLastAttacker, setOrder } from "../orders";
import { canStand, findPath } from "../pathfinding";
import { isAirborne } from "../targeting";

function patrolUnits(units: (Entity | undefined)[]): Entity[] {
  return units.filter(
    (unit): unit is Entity =>
      !!unit && unit.health > 0 && DEFINITIONS[unit.kind].behavior === "combat",
  );
}

function needsPatrol(unit: Entity, destination: Point): boolean {
  const origin = tileOf(unit);
  const end = tileOf(destination);
  return origin.tileX !== end.tileX || origin.tileY !== end.tileY;
}

function canReach(
  state: GameState,
  units: Entity[],
  destination: Point,
): boolean {
  // A flyer ignores terrain and keeps no path, so only ground units need a
  // walkable destination they can route to (as with a move order).
  const ground = units.filter((unit) => !isAirborne(unit));
  if (!ground.length) return true;
  const { tileX, tileY } = tileOf(destination);
  return ground.every((unit) => {
    const domain = domainOf(unit.kind);
    return (
      // Pass the unit so its own side's trenches count as standable (#494).
      canStand(state, domain, tileX, tileY, unit) &&
      findPath(state, unit, destination, undefined, domain).length > 0
    );
  });
}

export function validatePatrol(
  state: GameState,
  selected: (Entity | undefined)[],
  destination: Point,
): CommandResult {
  const units = patrolUnits(selected);
  if (!units.length)
    return { ok: false, reason: "Select combat units to patrol." };
  const travelers = units.filter((unit) => needsPatrol(unit, destination));
  if (!travelers.length)
    return { ok: false, reason: "Choose a different tile to patrol." };
  if (!canReach(state, travelers, destination))
    return { ok: false, reason: "Choose a reachable patrol destination." };
  return { ok: true };
}

export function applyPatrol(
  state: GameState,
  selected: Entity[],
  destination: Point,
): void {
  const units = patrolUnits(selected);
  const travelers = units.filter((unit) => needsPatrol(unit, destination));
  if (!travelers.length || !canReach(state, travelers, destination)) return;
  for (const unit of units) {
    forgetLastAttacker(unit);
    if (!needsPatrol(unit, destination)) {
      setOrder(unit, { type: "idle" });
      continue;
    }
    setOrder(unit, {
      type: "patrol",
      origin: { x: unit.x, y: unit.y },
      destination,
      returning: false,
    });
  }
}
