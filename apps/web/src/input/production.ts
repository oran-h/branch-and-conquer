import type { Entity, UnitKind } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { headquarters } from "@bac/simulation";
import { sound } from "../audio";
import { view, issue, refuse } from "../game/session";
import { productionShortcutDecision } from "./action-shortcuts";

export type BatchSize = 1 | 5;
export const BATCH_PRODUCTION_SIZE = 5;

let batchSize: BatchSize = 1;

export function productionBatchSize(): BatchSize {
  return batchSize;
}

export function setProductionBatchSize(size: BatchSize): void {
  batchSize = size;
}

export function resetProductionBatch(): void {
  batchSize = 1;
}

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
 * Queues up to `requested` units of `kind` at the active producer (headquarters
 * or selected Port) by submitting standard sequential `produce` commands so
 * existing credit reservation, dynamic Harvester pricing, queue limit, and
 * population limit apply identically to every item. Plays a single purchase
 * sound per batch action.
 */
export function produceUnits(kind: UnitKind, requested: number): number {
  const producer = activeProducer();
  if (!producer || requested < 1) return 0;
  const targetCount = Math.max(1, Math.min(BATCH_PRODUCTION_SIZE, requested));
  let queued = 0;
  let stopReason = "";
  for (let i = 0; i < targetCount; i++) {
    const ok = issue(
      { type: "produce", headquartersId: producer.id, kind },
      { silent: true },
    );
    if (!ok) {
      stopReason = view.message;
      break;
    }
    queued++;
  }
  if (queued > 0) {
    sound("purchase");
    const name = DEFINITIONS[kind].name;
    const label = queued === 1 ? name : `${queued} ${name}s`;
    view.message =
      targetCount > 1 && queued < targetCount && stopReason
        ? `Queued ${label} (${stopReason.replace(/\.$/, "")}).`
        : targetCount > 1
          ? `Queued ${label}.`
          : "Order acknowledged.";
  } else if (stopReason) {
    sound("error");
  }
  return queued;
}

/**
 * Queues units at the active producer using the active UI batch selector
 * (×1 or ×5), or ×5 whenever Shift is held. Shared by production buttons and
 * keyboard shortcuts.
 */
export function produceUnit(kind: UnitKind, shiftHeld = false): boolean {
  const count = shiftHeld ? BATCH_PRODUCTION_SIZE : batchSize;
  return produceUnits(kind, count) > 0;
}

/**
 * Keyboard production: queues `kind` only while the headquarters is selected
 * and its production button would be enabled. A blocked press with the
 * headquarters selected shows the same reason as the button.
 */
export function produceFromShortcut(
  kind: UnitKind,
  shiftHeld = false,
): boolean {
  const decision = productionShortcutDecision(view, kind);
  if (!decision.ok) {
    if (decision.reason) refuse(decision.reason);
    return false;
  }
  return produceUnit(kind, shiftHeld);
}
