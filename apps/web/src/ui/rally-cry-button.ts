import { TICKS_PER_SECOND, type Entity } from "@bac/shared";
import { RALLY_CRY_RELOAD_PERCENT, RALLY_CRY_TICKS } from "@bac/content";
import { rallyCryCheck, rallyCryRemaining } from "@bac/simulation";
import { issue, view } from "../game/session";
import { $ } from "./dom";

const TITLE = `Nearby troops reload ${100 - RALLY_CRY_RELOAD_PERCENT}% faster for ${RALLY_CRY_TICKS / TICKS_PER_SECOND} s.`;

export function rallyCryButton(): string {
  return `<button id="rally-cry" hidden><span>Rally Cry</span><span id="rally-cry-status"></span></button>`;
}

export function bindRallyCryButton(): void {
  $("rally-cry").addEventListener("click", () => {
    const [commanderId] = view.selected;
    if (
      view.selected.length === 1 &&
      commanderId !== undefined &&
      issue({ type: "rally-cry", commanderId })
    )
      view.message = "Rally Cry! Nearby troops fire faster.";
  });
}

export function updateRallyCryButton(selected: Entity[]): void {
  const button = $<HTMLButtonElement>("rally-cry");
  const commander =
    selected.length === 1 &&
    selected[0]?.kind === "commander" &&
    selected[0].owner === 0
      ? selected[0]
      : undefined;
  button.hidden = !commander;
  if (!commander) return;
  const check = rallyCryCheck(view.state, 0, commander.id);
  const wait = rallyCryRemaining(view.state, commander);
  button.disabled =
    !view.started ||
    view.paused ||
    view.state.outcome !== "playing" ||
    !check.ok;
  $("rally-cry-status").textContent = wait
    ? `${Math.ceil(wait / TICKS_PER_SECOND)} s`
    : "Ready";
  button.title = check.ok ? TITLE : check.reason;
  button.setAttribute("aria-description", button.title);
}
