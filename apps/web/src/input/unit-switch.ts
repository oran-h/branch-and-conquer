import type { Entity, GameState, Point } from "@bac/shared";
import { actionableCombatUnits } from "./combat-selection";

/** Visible battlefield rectangle in simulation-space coordinates. */
export interface ViewportBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SwitchDirection = "next" | "previous";

export interface UnitSwitchResult {
  entity: Entity;
  /** Whether the chosen unit was already inside the viewport before switching. */
  visible: boolean;
}

/** True when a simulation-space point lies inside the visible viewport. */
export function isPointInViewport(
  point: Point,
  viewport: ViewportBounds,
): boolean {
  return (
    point.x >= viewport.x &&
    point.x <= viewport.x + viewport.width &&
    point.y >= viewport.y &&
    point.y <= viewport.y + viewport.height
  );
}

/**
 * Friendly combat units currently above ground on the battlefield, matching
 * the eligibility of Select combat units (`selectArmy`).
 */
export function eligibleCombatUnits(state: GameState): Entity[] {
  return actionableCombatUnits(state.entities);
}

function compareByPositionThenId(a: Entity, b: Entity): number {
  return a.x - b.x || a.y - b.y || a.id - b.id;
}

/**
 * Stateful single-unit switcher (#468).
 *
 * Cycle rule:
 * - Prefers eligible friendly combat units currently inside the viewport,
 *   falling back to all friendly combat units when none are visible.
 * - Orders candidates deterministically left-to-right, top-to-bottom, then by
 *   entity id, and snapshots that order for consecutive presses so `Shift+N`
 *   reliably undoes an overshoot even while units are moving.
 * - Automatically skips units that are destroyed or enter a tunnel between
 *   presses—including when the currently selected unit dies and `view.selected`
 *   is emptied by the renderer.
 */
export class UnitSwitcher {
  private cycleOrder: number[] = [];
  private lastId: number | null = null;

  reset(): void {
    this.cycleOrder = [];
    this.lastId = null;
  }

  switchUnit(
    state: GameState,
    selected: readonly number[],
    viewport: ViewportBounds,
    direction: SwitchDirection,
  ): UnitSwitchResult | null {
    const all = eligibleCombatUnits(state);
    if (all.length === 0) {
      this.reset();
      return null;
    }

    const byId = new Map<number, Entity>(all.map((u) => [u.id, u]));
    const visible = all
      .filter((u) => isPointInViewport(u, viewport))
      .sort(compareByPositionThenId);
    const pool =
      visible.length > 0 ? visible : [...all].sort(compareByPositionThenId);

    const lastGone = this.lastId !== null && !byId.has(this.lastId);
    const continuing =
      this.cycleOrder.length > 0 &&
      this.lastId !== null &&
      ((selected.length === 1 && selected[0] === this.lastId) ||
        (selected.length === 0 && lastGone));

    let order: number[];
    let nextIndex: number;

    if (continuing) {
      // Keep surviving units in their established cycle order, and append any
      // newly eligible units from the active pool at the end.
      const surviving = this.cycleOrder.filter((id) => byId.has(id));
      const seen = new Set(surviving);
      for (const unit of pool) {
        if (!seen.has(unit.id)) surviving.push(unit.id);
      }
      order = surviving;

      const currentIdx = order.indexOf(this.lastId!);
      if (currentIdx !== -1) {
        nextIndex =
          direction === "next"
            ? (currentIdx + 1) % order.length
            : (currentIdx - 1 + order.length) % order.length;
      } else {
        // The previously switched-to unit died or entered a tunnel: count how
        // many surviving units preceded it in the ring so next/previous step
        // directly to its surviving neighbor.
        const prevPos = this.cycleOrder.indexOf(this.lastId!);
        let survivingBefore = 0;
        for (let i = 0; i < prevPos; i++) {
          if (byId.has(this.cycleOrder[i]!)) survivingBefore++;
        }
        nextIndex =
          direction === "next"
            ? survivingBefore % order.length
            : (survivingBefore - 1 + order.length) % order.length;
      }
    } else {
      order = pool.map((u) => u.id);
      const currentSingle =
        selected.length === 1 ? order.indexOf(selected[0]!) : -1;
      if (currentSingle !== -1) {
        nextIndex =
          direction === "next"
            ? (currentSingle + 1) % order.length
            : (currentSingle - 1 + order.length) % order.length;
      } else {
        nextIndex = direction === "next" ? 0 : order.length - 1;
      }
    }

    const chosen = byId.get(order[nextIndex]!)!;
    this.cycleOrder = order;
    this.lastId = chosen.id;

    return {
      entity: chosen,
      visible: isPointInViewport(chosen, viewport),
    };
  }
}
