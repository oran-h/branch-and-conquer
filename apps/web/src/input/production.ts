import type { UnitKind } from "@bac/shared";
import { headquarters } from "@bac/simulation";
import { view, issue } from "../game/session";
import { productionShortcutDecision } from "./action-shortcuts";

/**
 * Queues one unit at the player's headquarters. The production buttons and
 * the production shortcuts both call this, so they issue the same command.
 */
export function produceUnit(kind: UnitKind): boolean {
  const hq = headquarters(view.state, 0);
  return hq ? issue({ type: "produce", headquartersId: hq.id, kind }) : false;
}

/**
 * Keyboard production: queues `kind` only while the headquarters is selected
 * and its production button would be enabled. A blocked press with the
 * headquarters selected shows the same reason as the button.
 */
export function produceFromShortcut(kind: UnitKind): boolean {
  const decision = productionShortcutDecision(view, kind);
  if (!decision.ok) {
    if (decision.reason) view.message = decision.reason;
    return false;
  }
  return produceUnit(kind);
}
