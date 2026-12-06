import type { Entity } from "@bac/shared";
import {
  DEFINITIONS,
  THIEF_STEAL_CAP,
  THIEF_STEAL_PERCENT,
} from "@bac/content";

const TRANSPORT = DEFINITIONS["troop-transport"];

/**
 * The control hint for the player's own unarmed specialists (#894): a
 * Thief, Engineer, Troop Transport or Scout has no weapon, so without this
 * the hint fell through to the empty-selection text. Checked in this order,
 * like the Harvester and Bulldozer hints; null when none of them is selected.
 */
export function unarmedUnitHint(selected: readonly Entity[]): string | null {
  const own = (kind: Entity["kind"]) =>
    selected.some((e) => e.owner === 0 && e.kind === kind);
  if (own("thief"))
    return `Right-click a completed enemy Refinery to steal ${THIEF_STEAL_PERCENT}% of their credits, up to ${THIEF_STEAL_CAP}. Right-click ground to move.`;
  if (own("engineer"))
    return "Right-click an enemy building below half health to capture it (not the headquarters or a tunnel entrance). Right-click ground to move.";
  if (own("troop-transport"))
    return `Select up to ${TRANSPORT.transport!.capacity} Sentinels and right-click this transport to board them; Unload puts them down. Right-click ground to move.`;
  if (own("scout"))
    return "Scouts explore on their own until you give them an order. Right-click ground to move.";
  return null;
}
