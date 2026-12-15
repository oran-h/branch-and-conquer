import { TICKS_PER_SECOND, type GameState } from "@bac/shared";
import { SCAN_COST, SCAN_TICKS } from "@bac/content";
import {
  headquarters,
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

/** The Headquarters map-scan button for the given headquarters id. */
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

const SCAN_ART = `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="34" r="20" fill="none" stroke="#6ec6ff" stroke-width="1.6" stroke-dasharray="4 3" opacity="0.7"/><circle cx="32" cy="34" r="12" fill="none" stroke="#7dffea" stroke-width="1.6" opacity="0.85"/><path d="M32 34L48 22A20 20 0 0 0 32 14Z" fill="#7dffea" opacity="0.32"/><path d="M32 10v48M12 34h40" stroke="#6ec6ff" stroke-width="1.2" opacity="0.45"/><circle cx="32" cy="34" r="3" fill="#7dffea"/></svg>`;

/**
 * The map-scan button in the Abilities tab, shown while the player's own
 * headquarters is alive, with or without a selection (#943, as Airstrike #444).
 */
export function scanButton(): string {
  return `<button id="map-scan" class="production-button" hidden><span class="unit-symbol" aria-hidden="true">${SCAN_ART}</span><strong>Map scan</strong><span class="unit-meta"><span id="map-scan-status" class="unit-cost">◆ ${SCAN_COST}</span><span class="unit-time">Scan</span></span></button>`;
}

export function bindScanButton(): void {
  $("map-scan").addEventListener("click", () => {
    const headquartersId = headquarters(view.state, 0)?.id;
    if (headquartersId !== undefined && issue({ type: "scan", headquartersId }))
      view.message = "Map scan ordered.";
  });
}

export function updateScanButton(): void {
  const button = $<HTMLButtonElement>("map-scan");
  const model = scanButtonView(
    view.state,
    headquarters(view.state, 0)?.id,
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
