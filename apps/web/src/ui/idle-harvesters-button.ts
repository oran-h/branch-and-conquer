import type { Entity } from "@bac/shared";
import type { BattlefieldCamera } from "../camera/BattlefieldCamera";
import { setSelection, view } from "../game/session";
import { targetingAirstrike } from "../input/airstrike";
import { placingBuilding } from "../input/building";
import { idleHarvesters, nextIdleHarvester } from "../input/idle-harvesters";
import { $ } from "./dom";

export function idleHarvestersButton(): string {
  return `<button id="idle-harvesters" class="small-button" type="button" title="Select the next idle Harvester" hidden disabled>Idle Harvesters <span id="idle-harvester-count">0</span></button>`;
}

function canSelect(): boolean {
  return (
    view.started &&
    !view.paused &&
    view.state.outcome === "playing" &&
    !view.attackMode &&
    !placingBuilding() &&
    !targetingAirstrike()
  );
}

export function updateIdleHarvestersButton(units: readonly Entity[]): void {
  const button = $<HTMLButtonElement>("idle-harvesters");
  button.hidden = !view.started || view.state.outcome !== "playing";
  if (button.hidden) return;
  const count = idleHarvesters(units).length;
  const label = $("idle-harvester-count");
  if (label.textContent !== String(count)) label.textContent = String(count);
  button.disabled = count === 0 || !canSelect();
}

export function bindIdleHarvestersButton(
  camera: () => BattlefieldCamera,
): void {
  $("idle-harvesters").addEventListener("click", () => {
    if (!canSelect()) return;
    const unit = nextIdleHarvester(
      idleHarvesters(view.state.entities),
      view.selected,
    );
    if (!unit) return;
    setSelection([unit.id]);
    camera().centerOnWorld(unit);
  });
}
