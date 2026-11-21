import type { Entity, PlayerId } from "@bac/shared";
import { canTarget } from "@bac/simulation";

/** What a click on a unit asks of the selected armed units. */
export type EnemyClickPlan =
  /** Send an attack, but only to the units whose weapon can hit the target. */
  | { type: "attack"; attackers: Entity[] }
  /** Armed units are selected, yet none of them can hit this enemy. */
  | { type: "refuse" }
  /** Not an attack: the click is a move, an escort or a selection. */
  | { type: "none" };

/**
 * Decides how a click on `target` is answered by the selected armed units
 * (`armed`: those with a weapon). An attack order is refused if any unit in it
 * cannot hit the target, so it goes only to the units that can: a Sentinel and
 * an Aircraft selected together against an enemy Aircraft, the Sentinel
 * attacks. When armed units are selected but none can hit the enemy, the click
 * must not turn into a move: it would drive, for example, an Artillery into
 * the enemy base because the player clicked a flyer it cannot shoot. Units
 * without a weapon (Harvesters) are not armed, so they still move.
 */
export function planEnemyClick(
  armed: readonly Entity[],
  target: Entity | undefined,
  player: PlayerId,
): EnemyClickPlan {
  if (!target || target.owner === player || armed.length === 0)
    return { type: "none" };
  const attackers = armed.filter((unit) => canTarget(unit, target));
  return attackers.length > 0
    ? { type: "attack", attackers }
    : { type: "refuse" };
}
