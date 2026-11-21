import type { Entity, UnitKind } from "@bac/shared";
import { headquarters } from "@bac/simulation";
import { view, issue } from "../game/session";
import { productionShortcutDecision } from "./action-shortcuts";

/**
 * The building that trains units now: the finished Port of the player that
 * is the only thing selected, otherwise the headquarters.
 */
export function activeProducer(): Entity | undefined {
  const [id] = view.selected;
  const port =
    view.selected.length === 1
      ? view.state.entities.find(
          (e) =>
            e.id === id &&
            e.owner === 0 &&
            e.kind === "port" &&
            e.construction === 0,
        )
      : undefined;
  return port ?? headquarters(view.state, 0);
}

/**
 * Queues one unit at the active producer (the headquarters, or a selected
 * Port). The production buttons and the production shortcuts both call this,
 * so they issue the same command.
 */
export function produceUnit(kind: UnitKind): boolean {
  const producer = activeProducer();
  return producer
    ? issue({ type: "produce", headquartersId: producer.id, kind })
    : false;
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
