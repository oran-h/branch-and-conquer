import type { Entity } from "@bac/shared";
import {
  BUILD_RADIUS_TILES,
  PORT_RADIUS_TILES,
  SELL_REFUND_RATIO,
} from "@bac/content";
import { sellSummary } from "@bac/simulation";
import { issue, view } from "../game/session";
import { $ } from "./dom";
import { sellButtonText, sellMessage } from "./sell-text";

/**
 * Sells the sellable part of the selection, named on the left with its refund
 * on the right like the other orders; a second line warns about lost
 * cargo, or explains why nothing can be sold.
 */
export function sellButton(): string {
  return `<button id="sell" hidden><span id="sell-label"></span><span id="sell-refund" hidden></span><span id="sell-cargo" hidden></span><span id="sell-reason" hidden></span></button>`;
}

export function bindSellButton(): void {
  $("sell").addEventListener("click", () => {
    // Recomputed from the live state, so only what is sellable now is sent.
    const summary = sellSummary(view.state, 0, view.selected);
    if (!summary.ids.length) {
      view.message = summary.reason ?? "Nothing to sell.";
      return;
    }
    // Named before issuing, while the sold entities are still in the state.
    const message = sellMessage(view.state, summary);
    if (issue({ type: "sell", entityIds: summary.ids })) view.message = message;
  });
}

export function updateSellButton(selected: Entity[]): void {
  const button = $<HTMLButtonElement>("sell");
  // Construction sites alone offer Cancel construction instead.
  button.hidden = !selected.some(
    (e) => e.owner === 0 && e.kind !== "headquarters" && e.construction === 0,
  );
  if (button.hidden) return;
  const summary = sellSummary(
    view.state,
    0,
    selected.map((e) => e.id),
  );
  const sellable = summary.ids.length > 0;
  const active =
    view.started && !view.paused && view.state.outcome === "playing";
  button.disabled = !active || !sellable;
  const text = sellButtonText(view.state, summary);
  $("sell-label").textContent = text.label;
  const refund = $("sell-refund");
  refund.hidden = text.refund === null;
  refund.textContent = text.refund ?? "";
  const cargo = $("sell-cargo");
  cargo.hidden = !sellable || summary.cargoLost <= 0;
  cargo.textContent = `${summary.cargoLost} crystals lost`;
  const reason = $("sell-reason");
  reason.hidden = sellable;
  reason.textContent = sellable ? "" : (summary.reason ?? "Nothing to sell.");
  button.title = !sellable
    ? (summary.reason ?? "Nothing to sell.")
    : !view.started
      ? "Start the match to sell."
      : view.state.outcome !== "playing"
        ? "The match is over."
        : view.paused
          ? "Resume the match to sell."
          : `Return ${SELL_REFUND_RATIO * 100}% of the base price, scaled by remaining health and shield. Only units and buildings within ${BUILD_RADIUS_TILES} tiles of your headquarters (${PORT_RADIUS_TILES} for a Port, any distance for a Refinery) can be sold.`;
  button.setAttribute("aria-description", button.title);
}
