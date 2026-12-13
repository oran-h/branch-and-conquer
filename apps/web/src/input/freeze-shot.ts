import { FREEZE_RANGE } from "@bac/content";
import { TICKS_PER_SECOND, type Entity } from "@bac/shared";
import { issue, view } from "../game/session";
import { enterTargeting, registerTargeting } from "./targeting";

let armed: number | undefined;

export function freezeAimRing(entities: readonly Entity[]) {
  const unit = entities.find((entity) => entity.id === armed);
  return unit && { x: unit.x, y: unit.y, range: FREEZE_RANGE };
}

export function targetingFreezeShot(): boolean {
  return armed !== undefined;
}

export function cancelFreezeShot(): boolean {
  if (armed === undefined) return false;
  armed = undefined;
  view.message = "Freeze Shot cancelled.";
  return true;
}

registerTargeting("freeze-shot", cancelFreezeShot, targetingFreezeShot);

export function toggleFreezeShot(): void {
  if (cancelFreezeShot()) return;
  const unit = view.state.entities.find(
    (entity) =>
      entity.kind === "cryo-trooper" &&
      entity.owner === 0 &&
      entity.health > 0 &&
      view.selected.includes(entity.id),
  );
  if (!unit) return;
  enterTargeting("freeze-shot");
  armed = unit.id;
  view.message =
    "Click an enemy ground unit in the blue ring to stop and fire. Esc cancels.";
}

export function fireFreezeShotAt(target: Entity | undefined): boolean {
  if (armed === undefined) return false;
  if (
    target &&
    issue({ type: "freeze-shot", trooperId: armed, targetId: target.id })
  ) {
    cancelFreezeShot();
    view.message = "Freeze Shot launched.";
  } else if (!target) view.message = "Choose a visible enemy ground unit.";
  return true;
}

export function refreshFreezeShotButton(selected: readonly Entity[]): void {
  const button = document.querySelector<HTMLButtonElement>("#freeze-shot")!;
  const unit =
    selected.length === 1 && selected[0]?.kind === "cryo-trooper"
      ? selected[0]
      : undefined;
  const left = Math.max(0, (unit?.weapon?.nextAttack ?? 0) - view.state.tick);
  button.hidden = !unit || view.state.mode === "laboratory";
  button.disabled =
    !unit ||
    view.paused ||
    !view.started ||
    view.state.outcome !== "playing" ||
    left > 0 ||
    !!unit.tunnel ||
    (unit.frozenUntil ?? 0) > view.state.tick;
  if (button.hidden || button.disabled || unit?.id !== armed)
    cancelFreezeShot();
  button.setAttribute("aria-pressed", String(armed !== undefined));
  const label = left
    ? `Freeze Shot · ${Math.ceil(left / TICKS_PER_SECOND)}s`
    : "Freeze Shot";
  if (button.textContent !== label) button.textContent = label;
}
