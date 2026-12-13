import { TICKS_PER_SECOND } from "@bac/shared";
import type { SellSummary } from "@bac/simulation";

/**
 * Asks for a second, deliberate click before a costly sale (#776): selling
 * more than one entity, or anything that throws away Harvester cargo. Selling
 * one entity without cargo stays a single click, as it was (#119).
 *
 * The first click arms the button for the exact sale it showed; the second
 * sells only if the live sale is still that one. Browser presentation state
 * only: it never touches the match, a snapshot or a replay.
 */
export function sellNeedsConfirmation(summary: SellSummary): boolean {
  return summary.ids.length > 1 || summary.cargoLost > 0;
}

/** How long an armed Sell waits for its confirming click, in match time. */
export const SELL_CONFIRM_TICKS = 5 * TICKS_PER_SECOND;

interface ArmedSale {
  /** Sorted, so the same entities in another order are the same sale. */
  readonly ids: readonly number[];
  /** The most this sale may pay: the refund shown when it was armed. */
  readonly refund: number;
  readonly cargoLost: number;
  /** The selection the sale was shown for. */
  readonly selected: readonly number[];
  readonly tick: number;
}

const selectionKey = (selection: readonly number[]) =>
  [...selection].sort((a, b) => a - b).join(",");

/** What one click on Sell should do. */
export type SellClick = "sell" | "arm" | "ignore";

export class SellConfirmation {
  private armed: ArmedSale | null = null;

  get isArmed(): boolean {
    return this.armed !== null;
  }

  /**
   * Decides a click on Sell from the live summary. `repeat` is the second
   * click of a double-click, which belongs to the first gesture and must
   * never sell.
   */
  click(
    summary: SellSummary,
    tick: number,
    selection: readonly number[],
    repeat = false,
  ): SellClick {
    if (!summary.ids.length) {
      this.disarm();
      return "ignore";
    }
    // Before anything that can sell: a repeat never does, armed or not.
    if (repeat) return "ignore";
    if (this.armed && !this.inWindow(this.armed, tick)) this.disarm();
    if (
      this.armed
        ? this.confirms(summary, tick, selection)
        : !sellNeedsConfirmation(summary)
    ) {
      this.disarm();
      return "sell";
    }
    // Not armed yet, or the sale changed since it was shown (another
    // selection, a unit died, the refund rose): show the new sale
    // and ask again, even if the new one is cheap. The first click was for a
    // different sale, so it gives this one no permission (#796 review).
    this.armed = {
      ids: [...summary.ids].sort((a, b) => a - b),
      refund: summary.refund,
      cargoLost: summary.cargoLost,
      selected: [...selection],
      tick,
    };
    return "arm";
  }

  /**
   * Drops an arming the player has moved away from: another selection, the
   * match paused or ended, or the confirm window ran out. A selection that
   * only lost members keeps it: the game drops dead units by itself, and the
   * next click must then ask again rather than count as a fresh cheap sale.
   */
  expire(tick: number, selection: readonly number[], active: boolean): boolean {
    const armed = this.armed;
    if (!armed) return false;
    if (
      active &&
      selection.length > 0 &&
      selection.every((id) => armed.selected.includes(id)) &&
      this.inWindow(armed, tick)
    )
      return false;
    this.disarm();
    return true;
  }

  disarm(): void {
    this.armed = null;
  }

  private inWindow(armed: ArmedSale, tick: number): boolean {
    return tick >= armed.tick && tick - armed.tick <= SELL_CONFIRM_TICKS;
  }

  /**
   * Whether a click now would confirm the sale that was shown: the same
   * entities, selection and lost cargo, for no more than the refund first
   * shown. Damage lowers the refund all the time under fire, and that is still
   * the same sale (#796 review); the button shows the live refund, which is
   * what the player gets. A higher refund asks again.
   */
  confirms(
    summary: SellSummary,
    tick: number,
    selection: readonly number[],
  ): boolean {
    const armed = this.armed;
    if (!armed) return false;
    const ids = [...summary.ids].sort((a, b) => a - b);
    return (
      selectionKey(armed.selected) === selectionKey(selection) &&
      this.inWindow(armed, tick) &&
      summary.refund <= armed.refund &&
      armed.cargoLost === summary.cargoLost &&
      armed.ids.length === ids.length &&
      armed.ids.every((id, i) => id === ids[i])
    );
  }
}
