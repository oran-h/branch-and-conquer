import type { Entity } from "@bac/shared";
import { isHarvester } from "@bac/content";
import { carriedCreditValue, validateCommand } from "@bac/simulation";
import { issue, view } from "../game/session";
import { $ } from "./dom";

export function returnCargoButton(): string {
  return `<button id="return-cargo" type="button" hidden disabled><span>Return cargo</span><span id="return-cargo-detail"></span></button>`;
}

export function bindReturnCargoButton(): void {
  $("return-cargo").addEventListener("click", () => {
    const [harvesterId] = view.selected;
    if (view.selected.length === 1 && harvesterId !== undefined)
      issue({ type: "return-cargo", harvesterId });
  });
}

export function updateReturnCargoButton(selected: readonly Entity[]): void {
  const button = $<HTMLButtonElement>("return-cargo");
  const [unit] = selected;
  button.hidden =
    selected.length !== 1 ||
    !unit ||
    !isHarvester(unit.kind) ||
    unit.owner !== 0;
  if (button.hidden || !unit) return;
  const result = validateCommand(view.state, {
    type: "return-cargo",
    playerId: 0,
    tick: view.state.tick,
    harvesterId: unit.id,
  });
  const reason = view.paused ? "Match paused" : result.ok ? "" : result.reason;
  const value = carriedCreditValue(unit);
  const cargoText =
    value > unit.cargo
      ? `${unit.cargo} crystals (${value} cr)`
      : `${unit.cargo} crystals`;
  const detail = reason || cargoText;
  button.disabled = !view.started || !!reason;
  button.title = reason || "Deliver the current load and resume harvesting.";
  const label = $("return-cargo-detail");
  if (label.textContent !== detail) label.textContent = detail;
}
