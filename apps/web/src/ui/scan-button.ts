import { TICKS_PER_SECOND, type Entity, type GameState } from "@bac/shared";
import { SCAN_COST, SCAN_TICKS } from "@bac/content";
import {
  scanActive,
  scanCheck,
  scanQueued,
  scanRemaining,
} from "@bac/simulation";
import { issue, view } from "../game/session";
import { $ } from "./dom";

const READY_TITLE = `Reveals the whole battlefield, including enemy units, for ${SCAN_TICKS / TICKS_PER_SECOND} s. Permanent exploration, hidden mines, enemy credits and research are unchanged; Artillery still needs its own spotter.`;

export interface ScanButtonView {
  hidden: boolean;
  disabled: boolean;
  status: string;
  title: string;
}

/** The Headquarters map-scan button for the current selection. */
export function scanButtonView(
  state: Readonly<GameState>,
  hqId: number | undefined,
  paused: boolean,
  started: boolean,
): ScanButtonView {
  const ownHq = state.entities.some(
    (entity) =>
      entity.id === hqId &&
      entity.kind === "headquarters" &&
      entity.owner === 0 &&
      entity.health > 0,
  );
  const check = scanCheck(state, 0, hqId);
  const active = scanActive(state, 0);
  const pending = scanQueued(state, 0);
  const ticksLeft = active ? scanRemaining(state, 0) : SCAN_TICKS;
  const status =
    active || pending
      ? `${Math.ceil(ticksLeft / TICKS_PER_SECOND)} s`
      : `◆ ${SCAN_COST}`;
  return {
    hidden: !ownHq,
    disabled: !started || paused || state.outcome !== "playing" || !check.ok,
    status,
    title: !check.ok
      ? check.reason
      : paused
        ? "Resume the match to scan."
        : READY_TITLE,
  };
}

/** The map-scan button shown with Headquarters selected. */
export function scanButton(): string {
  return `<button id="map-scan" hidden><span>Map scan</span><span id="map-scan-status">◆ ${SCAN_COST}</span></button>`;
}

export function bindScanButton(): void {
  $("map-scan").addEventListener("click", () => {
    const [headquartersId] = view.selected;
    if (
      view.selected.length === 1 &&
      headquartersId !== undefined &&
      issue({ type: "scan", headquartersId })
    )
      view.message = "Map scan ordered.";
  });
}

export function updateScanButton(selected: Entity[]): void {
  const button = $<HTMLButtonElement>("map-scan");
  const model = scanButtonView(
    view.state,
    selected.length === 1 ? selected[0]?.id : undefined,
    view.paused,
    view.started,
  );
  button.hidden = model.hidden;
  if (model.hidden) return;
  button.disabled = model.disabled;
  $("map-scan-status").textContent = model.status;
  button.title = model.title;
  button.setAttribute("aria-description", button.title);
}
