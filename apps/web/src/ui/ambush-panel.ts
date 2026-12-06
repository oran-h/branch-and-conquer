import type { Entity } from "@bac/shared";
import { canAmbush } from "@bac/simulation";
import { view } from "../game/session";
import {
  cancelAmbushTargeting,
  cancelSelectedAmbush,
  checkAmbushSelection,
  targetingAmbush,
  toggleAmbush,
} from "../input/ambush";
import { $ } from "./dom";
import { AMBUSH_ART, CANCEL_AMBUSH_ART, orderSymbol } from "./order-art";

export function ambushButtons(): string {
  return `<button id="set-ambush" class="production-button order-tile" type="button" aria-pressed="false" hidden>${orderSymbol(AMBUSH_ART)}<strong>Set ambush</strong><span class="unit-meta"><span class="unit-time">Trap</span></span></button><button id="cancel-ambush" class="production-button order-tile" type="button" hidden>${orderSymbol(CANCEL_AMBUSH_ART)}<strong>Cancel ambush</strong><span class="unit-meta"><span class="unit-time">Stand down</span></span></button>`;
}

export function bindAmbushButtons(): void {
  $("set-ambush").addEventListener("click", toggleAmbush);
  $("cancel-ambush").addEventListener("click", cancelSelectedAmbush);
}

export function updateAmbushPanel(selected: Entity[]): void {
  checkAmbushSelection();
  const eligible = selected.filter(
    (entity) => entity.owner === 0 && canAmbush(entity),
  );
  const armed = eligible.filter((entity) => entity.ambush).length;
  const active =
    view.started && !view.paused && view.state.outcome === "playing";
  const set = $<HTMLButtonElement>("set-ambush");
  set.hidden = eligible.length === 0;
  set.disabled = !active || eligible.length !== selected.length;
  if (
    eligible.length !== selected.length ||
    !view.started ||
    view.state.outcome !== "playing"
  )
    cancelAmbushTargeting();
  set.setAttribute("aria-pressed", String(targetingAmbush()));
  set.classList.toggle("active", targetingAmbush());
  set.title =
    "Hold position and fire until a visible legal enemy enters the two-tile zone. Each weapon keeps its normal range and cooldown.";
  const cancel = $<HTMLButtonElement>("cancel-ambush");
  cancel.hidden = armed === 0;
  cancel.disabled = !active;
  const status = $("ambush-status");
  const released = view.state.events.some(
    (event) => event.type === "ambush-triggered" && event.owner === 0,
  );
  status.hidden =
    eligible.length === 0 || (!armed && !targetingAmbush() && !released);
  status.dataset.state = targetingAmbush()
    ? "targeting"
    : armed
      ? "armed"
      : "triggered";
  status.textContent = targetingAmbush()
    ? "Mark a two-tile zone · Esc / right click cancels"
    : armed
      ? `${armed} / ${eligible.length} armed · holding position and fire`
      : "Ambush triggered · squad released";
}
