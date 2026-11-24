import type { Entity } from "@bac/shared";
import { DRONE_MAX_STOCK, DRONE_RENEW_TICKS } from "@bac/content";
import { droneAvailability, dronesReady } from "@bac/simulation";
import { TICKS_PER_SECOND } from "@bac/shared";
import { targetingDrone } from "../input/drone";
import { view } from "../game/session";
import { $ } from "./dom";

/** Shows the Strike drone button with the stock, for the headquarters. */
export function updateDroneButton(selected: Entity[]): void {
  const button = $<HTMLButtonElement>("strike-drone");
  const first = selected[0];
  button.hidden = selected.length !== 1 || first?.kind !== "headquarters";
  const targeting = targetingDrone();
  button.setAttribute("aria-pressed", String(targeting));
  button.classList.toggle("active", targeting);
  if (button.hidden || !first) return;
  const player = view.state.players[0];
  const ready = Math.max(0, dronesReady(view.state, 0));
  const stock = `${ready} / ${DRONE_MAX_STOCK} ready`;
  setText("drone-stock", stock);
  // The next drone: a countdown and a bar that fills toward it, so the
  // renewal is visible without opening a tooltip.
  const full = player.drones >= DRONE_MAX_STOCK;
  const left = Math.max(0, player.nextDroneTick - view.state.tick);
  const every = renewal();
  const next = full
    ? `Stock full · ${every}`
    : `Next drone in ${clock(left)} · ${every}`;
  setText("drone-next", next);
  const progress = full ? 1 : 1 - left / DRONE_RENEW_TICKS;
  const width = `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%`;
  const fill = $("drone-progress-fill");
  if (fill.style.width !== width) fill.style.width = width;
  fill.classList.toggle("full", full);
  const result = droneAvailability(view.state, 0, first.id);
  button.disabled =
    !view.started ||
    view.paused ||
    view.state.outcome !== "playing" ||
    (!targeting && !result.ok);
  button.title = result.ok
    ? `Launch at a tile: heavy damage there and around it (not headquarters). ${stock}. ${next}.`
    : `${result.reason} ${next}.`;
  button.setAttribute("aria-description", button.title);
}

function setText(id: string, text: string): void {
  const element = $(id);
  if (element.textContent !== text) element.textContent = text;
}

/** Ticks as m:ss. */
export function clock(ticks: number): string {
  const seconds = Math.ceil(ticks / TICKS_PER_SECOND);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** "one a minute", or "one every N min" for slower renewal. */
export function renewal(): string {
  const minutes = DRONE_RENEW_TICKS / TICKS_PER_SECOND / 60;
  return minutes === 1 ? "one a minute" : `one every ${minutes} min`;
}
