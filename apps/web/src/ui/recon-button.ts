import { RECON_COST } from "@bac/content";
import { headquarters, reconAvailability } from "@bac/simulation";
import { planningRecon } from "../input/recon";
import { view } from "../game/session";
import { $ } from "./dom";

/**
 * Shows the Recon drone button while the player's own headquarters is alive,
 * with or without a selection (#943, as Airstrike #444), with why it is off.
 */
export function updateReconButton(): void {
  const button = $<HTMLButtonElement>("recon-drone");
  const hq = headquarters(view.state, 0);
  button.hidden = !hq;
  const planning = planningRecon();
  button.setAttribute("aria-pressed", String(planning));
  button.classList.toggle("active", planning);
  if (!hq) return;
  const result = reconAvailability(view.state, 0, hq.id);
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
