import type { Entity, PlayerId } from "@bac/shared";

/**
 * The selected Thieves a right click on `target` sends to steal from it
 * (#830): all of them when the target is another player's completed
 * Refinery, none otherwise. The infiltrate command checks the rest (that
 * the Refinery is seen), and other units in the same selection keep their
 * ordinary right click; Engineers still capture.
 */
export function thievesToInfiltrate(
  units: readonly Entity[],
  target: Entity | undefined,
  player: PlayerId,
): Entity[] {
  if (
    !target ||
    target.owner === player ||
    target.kind !== "refinery" ||
    target.construction > 0 ||
    target.health <= 0
  )
    return [];
  return units.filter((unit) => unit.kind === "thief");
}
