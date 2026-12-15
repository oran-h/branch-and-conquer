import type { Entity } from "@bac/shared";
import { SELL_REFUND_RATIO } from "@bac/content";
import { sellSummary } from "@bac/simulation";
import { issue, view } from "../game/session";
import { $ } from "./dom";
import { orderSymbol, SELL_ART } from "./order-art";
import { SellConfirmation } from "./sell-confirmation";
import { sellButtonText, sellMessage, sellNoun } from "./sell-text";

/**
 * Sells the sellable part of the selection, named on the left with its refund
 * on the right like the other orders; a second line warns about lost
 * cargo, or explains why nothing can be sold.
 */
export function sellButton(): string {
  return `<button id="sell" class="production-button order-tile" type="button" hidden>${orderSymbol(SELL_ART)}<strong id="sell-label"></strong><span class="unit-meta"><span id="sell-refund" class="unit-cost" hidden></span><span id="sell-cargo" class="unit-time" hidden></span></span><small id="sell-reason" class="production-reason" hidden></small></button>`;
}

/** Costly sales take a second click (#776); see `sell-confirmation.ts`. */
const confirmation = new SellConfirmation();
/** True from an Escape that disarmed until that key is released. */
let swallowingEscape = false;

const ARMED_HINT =
  "Click Sell again to confirm at the refund on the button; Escape keeps them.";

function disarmSell(): void {
  if (!confirmation.isArmed) return;
  confirmation.disarm();
  $("sell").classList.remove("armed");
}

export function bindSellButton(): void {
  const button = $<HTMLButtonElement>("sell");
  button.addEventListener("click", (event) => {
    // Recomputed from the live state, so only what is sellable now is sent.
    const summary = sellSummary(view.state, 0, view.selected);
    if (!summary.ids.length) {
      disarmSell();
      view.message = summary.reason ?? "Nothing to sell.";
      return;
    }
    const decision = confirmation.click(
      summary,
      view.state.tick,
      view.selected,
      event.detail > 1,
    );
    if (decision === "ignore") return;
    if (decision === "arm") {
      button.classList.add("armed");
      // The status line is a live region: the sale is announced once here,
      // without the refund, which can fall with every hit. The button shows it.
      view.message = `Sell ${sellNoun(view.state, summary.ids)}${summary.cargoLost > 0 ? `, losing ${summary.cargoLost} crystals` : ""}? ${ARMED_HINT}`;
      return;
    }
    button.classList.remove("armed");
    // Named before issuing, while the sold entities are still in the state.
    const message = sellMessage(view.state, summary);
    if (issue({ type: "sell", entityIds: summary.ids })) view.message = message;
  });
  button.addEventListener("keydown", (event) => {
    // Chromium activates a button on every repeated Enter keydown: one held
    // press must not both arm and confirm.
    if (event.key === "Enter" && event.repeat) event.preventDefault();
  });
  // No focusout disarm: a pointer activation releases focus right away
  // (focused-control.ts), which would cancel every sale it just armed.
  // A press anywhere else (the battlefield, another order) keeps the sale.
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (event.target instanceof Node && button.contains(event.target)) return;
      disarmSell();
    },
    true,
  );
  // Capture phase, so the Escape that cancels the sale does not also clear
  // the selection on the battlefield; its held repeats are swallowed too.
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape") return;
      if (!event.repeat) swallowingEscape = false;
      if (confirmation.isArmed) {
        disarmSell();
        view.message = "Sale cancelled.";
        swallowingEscape = true;
      } else if (!(swallowingEscape && event.repeat)) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );
  document.addEventListener(
    "keyup",
    (event) => {
      if (event.key === "Escape") swallowingEscape = false;
    },
    true,
  );
}

export function updateSellButton(selected: Entity[]): void {
  const button = $<HTMLButtonElement>("sell");
  // Construction sites alone offer Cancel construction instead.
  button.hidden = !selected.some(
    (e) => e.owner === 0 && e.kind !== "headquarters" && e.construction === 0,
  );
  const active =
    view.started && !view.paused && view.state.outcome === "playing";
  if (
    confirmation.expire(
      view.state.tick,
      view.selected,
      active && !button.hidden,
    )
  )
    button.classList.remove("armed");
  if (button.hidden) return;
  const summary = sellSummary(
    view.state,
    0,
    selected.map((e) => e.id),
  );
  const sellable = summary.ids.length > 0;
  button.disabled = !active || !sellable;
  const text = sellButtonText(view.state, summary);
  // Only while a click would confirm the sale the button shows.
  const armed = confirmation.confirms(summary, view.state.tick, view.selected);
  button.classList.toggle("armed", armed);
  $("sell-label").textContent = armed
    ? `Confirm ${text.label.charAt(0).toLowerCase()}${text.label.slice(1)}`
    : text.label;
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
          : armed
            ? ARMED_HINT
            : `Return ${SELL_REFUND_RATIO * 100}% of the base price, scaled by remaining health and shield. Only units and buildings on your territory can be sold.`;
  button.setAttribute("aria-description", button.title);
}
