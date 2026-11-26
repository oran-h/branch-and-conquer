import type { Entity, PlayerId } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import {
  canTarget,
  orderTargetCheck,
  targetLayerRefusal,
} from "@bac/simulation";

/** What a click on a unit asks of the selected armed units. */
export type EnemyClickPlan =
  /**
   * Send an attack, but only to the units whose weapon can hit the target.
   * `followers` reach its layer but a target rule refuses it (an RPG soldier
   * and enemy infantry): they walk along on an attack-move instead.
   */
  | { type: "attack"; attackers: Entity[]; followers: Entity[] }
  /**
   * Armed units are selected, yet none of them can hit this enemy. `reason`
   * is a restricted weapon's own explanation, when one refused it.
   */
  | { type: "refuse"; reason?: string }
  /** Not an attack: the click is a move, an escort or a selection. */
  | { type: "none" };

/**
 * Decides how a click on `target` is answered by the selected armed units
 * (`armed`: those with a weapon). Two shared rules decide, in this order:
 * `canTarget` (the weapon reaches the target's layer, #131) and
 * `orderTargetCheck` (a restricted weapon's target classes, #237). An attack
 * order is refused if any unit in it fails either, so it goes only to the
 * units that pass both: a Flak Truck, a Sentinel and an Attack Helicopter
 * selected together against an enemy helicopter, the Flak Truck attacks. Units that pass the
 * layer rule but not their target rule follow on an attack-move. When armed
 * units are selected but none can attack, the click must not turn into a move:
 * it would drive, for example, an Artillery into the enemy base because the
 * player clicked a flyer it cannot shoot. Units without a weapon (Harvesters)
 * are not armed, so they still move.
 */
export function planEnemyClick(
  armed: readonly Entity[],
  target: Entity | undefined,
  player: PlayerId,
): EnemyClickPlan {
  if (!target || target.owner === player || armed.length === 0)
    return { type: "none" };
  const reach = armed.filter((unit) => canTarget(unit, target));
  const attackers = reach.filter(
      (unit) => orderTargetCheck(unit.kind, target.kind).ok,
    ),
    followers = reach.filter((unit) => !attackers.includes(unit));
  if (attackers.length > 0) return { type: "attack", attackers, followers };
  const refusal = followers
    .map((unit) => orderTargetCheck(unit.kind, target.kind))
    .find((check) => !check.ok);
  if (refusal && !refusal.ok) return { type: "refuse", reason: refusal.reason };
  if (armed.every((unit) => DEFINITIONS[unit.kind].behavior === "intercept"))
    return { type: "refuse" };
  return { type: "refuse", reason: targetLayerRefusal(armed, target) };
}
