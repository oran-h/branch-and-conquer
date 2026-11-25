import type { Entity } from "@bac/shared";
import { RECON_COST } from "@bac/content";
import { reconAvailability } from "@bac/simulation";
import { planningRecon } from "../input/recon";
import { view } from "../game/session";
import { $ } from "./dom";

/** Shows the Recon drone button for the headquarters, with why it is off. */
export function updateReconButton(selected: Entity[]): void {
  const button = $<HTMLButtonElement>("recon-drone");
  const first = selected[0];
  button.hidden = selected.length !== 1 || first?.kind !== "headquarters";
  const planning = planningRecon();
  button.setAttribute("aria-pressed", String(planning));
  button.classList.toggle("active", planning);
  if (button.hidden || !first) return;
  const result = reconAvailability(view.state, 0, first.id);
  button.disabled =
    !planning &&
    (!view.started ||
      view.paused ||
      view.state.outcome !== "playing" ||
      !result.ok);
  const title = planning
    ? "Planning a recon route. Enter launches, Escape cancels."
    : result.ok
      ? `Fly one recon pass along 2–4 waypoints for ◆ ${RECON_COST}. It shows enemies near it through the fog while it flies.`
      : result.reason;
  if (button.title !== title) {
    button.title = title;
    button.setAttribute("aria-description", title);
  }
}
