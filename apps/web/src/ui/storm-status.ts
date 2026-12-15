import {
  TICKS_PER_SECOND,
  type Entity,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { stormAvailability, stormClocks } from "@bac/simulation";
import { view } from "../game/session";
import { toggleStorm, targetingStorm } from "../input/storm";
import { $ } from "./dom";
import { orderSymbol, STORM_ART } from "./order-art";

/** m:ss for a tick count, rounded up so "0:00" only shows when ready. */
export function formatCharge(ticks: number): string {
  const seconds = Math.ceil(ticks / TICKS_PER_SECOND);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** What a beacon is doing, for its header chip and selection panel. */
export function beaconStatus(beacon: {
  construction: number;
  charge?: number;
}): string {
  if (beacon.construction > 0) {
    const total = DEFINITIONS["storm-beacon"].buildTicks;
    return `Building ${Math.floor(((total - beacon.construction) / total) * 100)}%`;
  }
  return (beacon.charge ?? 0) > 0
    ? `Charging ${formatCharge(beacon.charge ?? 0)}`
    : "Storm ready";
}

/** The same status in a few characters, for the compact header chip. */
function shortStatus(beacon: {
  construction: number;
  charge?: number;
}): string {
  if (beacon.construction > 0) {
    const total = DEFINITIONS["storm-beacon"].buildTicks;
    return `${Math.floor(((total - beacon.construction) / total) * 100)}%`;
  }
  return (beacon.charge ?? 0) > 0 ? formatCharge(beacon.charge ?? 0) : "Ready";
}

/**
 * Header chips for each side's Storm Beacon. Both players see both clocks,
 * a deliberate fog exception: they come from `stormClocks`, which carries
 * only the owner and the countdown, never the beacon's id or position.
 * `text` is the full wording (accessible name and tooltip); `short` is what
 * the chip shows, so both clocks fit the 1366-wide header.
 */
export function stormChips(state: Readonly<GameState>): {
  owner: PlayerId;
  text: string;
  short: string;
  ready: boolean;
}[] {
  return stormClocks(state).map((clock) => ({
    owner: clock.owner,
    text: `${clock.owner === 0 ? "Your" : "Enemy"} storm · ${beaconStatus(clock)}`,
    short: `${clock.owner === 0 ? "You" : "Enemy"} · ${shortStatus(clock)}`,
    ready: clock.construction === 0 && clock.charge === 0,
  }));
}

export function stormButton(): string {
  return `<button id="call-storm" class="production-button order-tile" type="button" aria-pressed="false" hidden>${orderSymbol(STORM_ART)}<strong>Call storm</strong><span class="unit-meta"><span id="call-storm-status" class="unit-time"></span></span></button>`;
}

export function bindStormButton(): void {
  $("call-storm").addEventListener("click", toggleStorm);
}

let lastChips = "";

export function updateStormStatus(selected: Entity[]): void {
  const chips = stormChips(view.state);
  const key = JSON.stringify(chips);
  if (key !== lastChips) {
    lastChips = key;
    const holder = $("storm-status");
    holder.hidden = chips.length === 0;
    holder.replaceChildren(
      ...chips.map((chip) => {
        const element = document.createElement("span");
        element.className = `storm-chip owner-${chip.owner}${chip.ready ? " ready" : ""}`;
        element.title = chip.text;
        // The short label is what sighted players read; the full wording is
        // kept, visually hidden, for screen readers and text queries.
        const visible = document.createElement("span");
        visible.setAttribute("aria-hidden", "true");
        visible.textContent = `ϟ ${chip.short}`;
        const full = document.createElement("span");
        full.className = "storm-chip-full";
        full.textContent = chip.text;
        element.replaceChildren(visible, full);
        return element;
      }),
    );
  }

  const button = $<HTMLButtonElement>("call-storm");
  const beacon =
    selected.length === 1 &&
    selected[0]?.kind === "storm-beacon" &&
    selected[0].owner === 0
      ? selected[0]
      : undefined;
  button.hidden = !beacon;
  if (!beacon) return;
  const check = stormAvailability(view.state, 0, beacon.id);
  const aiming = targetingStorm();
  button.disabled =
    !view.started ||
    view.paused ||
    view.state.outcome !== "playing" ||
    (!aiming && !check.ok);
  button.setAttribute("aria-pressed", String(aiming));
  button.classList.toggle("active", aiming);
  $("call-storm-status").textContent = aiming ? "Aiming" : beaconStatus(beacon);
  button.title = check.ok
    ? "Strike a 3×3 square anywhere on the map after a 3 second warning."
    : check.reason;
  button.setAttribute("aria-description", button.title);
}
