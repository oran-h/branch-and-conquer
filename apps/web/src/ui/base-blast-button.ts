import type { Entity } from "@bac/shared";
import {
  BASE_BLAST_CHARGE_TICKS,
  BASE_BLAST_DAMAGE,
  BASE_BLAST_RADIUS,
} from "@bac/content";
import { TICKS_PER_SECOND, TILE } from "@bac/shared";
import { baseBlastAvailability, chargingBaseBlasts } from "@bac/simulation";
import { issue, view } from "../game/session";
import { $ } from "./dom";
import { secondsUntilBaseBlast } from "./base-blast-warning";

/** A first click arms the button; a second one within this time fires… */
const CONFIRM_MS = 3000;
/**
 * …but not sooner than this, so a fast double click (or a repeated key)
 * only arms it and can never be the confirmation.
 */
export const CONFIRM_DELAY_MS = 500;

let armedFor: number | undefined;
let armedAt = 0;

const RULE = `${BASE_BLAST_DAMAGE} damage to every unit above ground within ${BASE_BLAST_RADIUS / TILE} tiles, yours too, after ${BASE_BLAST_CHARGE_TICKS / TICKS_PER_SECOND} seconds. The headquarters loses a quarter of its health.`;

export function baseBlastButton(): string {
  return `<button id="base-blast" class="base-blast" type="button" hidden><span id="base-blast-label">Base Blast</span><span>Once</span></button>`;
}

/** The emergency blast needs two clicks, so it is never started by accident. */
export function bindBaseBlastButton(): void {
  $("base-blast").addEventListener("click", () => {
    const id = view.selected[0];
    if (id === undefined) return;
    const now = performance.now(),
      since = now - armedAt;
    if (armedFor === id && since < CONFIRM_MS) {
      // Too soon after arming: the same double click, not a confirmation.
      if (since < CONFIRM_DELAY_MS) return;
      armedFor = undefined;
      issue({ type: "base-blast", headquartersId: id });
    } else {
      armedFor = id;
      armedAt = now;
    }
  });
}

/** Shows the button for the player's own selected headquarters. */
export function updateBaseBlastButton(selected: readonly Entity[]): void {
  const button = $<HTMLButtonElement>("base-blast"),
    first = selected[0],
    hq =
      selected.length === 1 &&
      first?.kind === "headquarters" &&
      first.owner === 0
        ? first
        : undefined;
  button.hidden = !hq;
  if (!hq) {
    armedFor = undefined;
    return;
  }
  const ready = baseBlastAvailability(view.state, 0, hq.id),
    charging = chargingBaseBlasts(view.state).find(
      (blast) => blast.headquartersId === hq.id,
    ),
    armed = armedFor === hq.id && performance.now() - armedAt < CONFIRM_MS;
  if (!armed) armedFor = undefined;
  button.disabled =
    !view.started ||
    view.paused ||
    view.state.outcome !== "playing" ||
    !ready.ok;
  button.classList.toggle("armed", armed);
  $("base-blast-label").textContent = charging
    ? `Base Blast in ${secondsUntilBaseBlast(view.state, charging.startTick)} s`
    : armed
      ? "Confirm Base Blast"
      : "Base Blast";
  button.title = !ready.ok
    ? ready.reason
    : armed
      ? `Click again to start: ${RULE}`
      : `Once per match: ${RULE}`;
  button.setAttribute("aria-description", button.title);
}
