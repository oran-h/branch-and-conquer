import { DAMAGE_PERCENT, DEFINITIONS } from "@bac/content";
import type { Entity, GameState, Garrison } from "@bac/shared";
import { weaponDamage } from "../research";
import { effectiveAttackDamage } from "../topography";

/** A shell has structure armor; there is no second occupant damage multiplier. */
export function garrisonShotDamage(
  state: GameState,
  attacker: Entity,
  building: Garrison,
): number {
  const weapon = DEFINITIONS[attacker.kind].weapon;
  if (!weapon) return 0;
  const raw = weaponDamage(state, attacker);
  if (raw <= 0) return 0;
  return effectiveAttackDamage(
    state,
    attacker,
    building,
    Math.max(
      1,
      Math.floor((raw * DAMAGE_PERCENT[weapon.class].structure + 50) / 100),
    ),
  );
}

/** Called once per hit, independently of occupant count. Collapse resolves once. */
export function damageGarrison(
  state: GameState,
  building: Garrison,
  damage: number,
): void {
  if (building.health <= 0 || damage <= 0) return;
  building.health = Math.max(0, building.health - damage);
  if (building.health > 0) return;
  // Sentinels have no cargo, passengers or crash effect. Their death consumes
  // their existing identities and charges each original owner's ordinary lost
  // statistic once. Hidden identities are not emitted as public death events.
  for (const unit of building.occupants) {
    unit.health = 0;
    state.players[unit.owner].lost++;
  }
  building.occupants = [];
  building.owner = null;
  building.exitBlocked = false;
  for (const unit of state.entities) {
    if (!unit.movement) continue;
    unit.movement.path = [];
    unit.movement.pathGoal = "";
  }
}
