import type { Entity } from "@bac/shared";
import { validateCommand } from "@bac/simulation";
import { issue, view } from "../game/session";
import { $ } from "./dom";
import { orderSymbol, REARM_ART } from "./order-art";

/** Sends the selected UAVs home to rearm before they run out (#589). */
export function rearmButton(): string {
  return `<button id="rearm" class="production-button order-tile" type="button" hidden disabled>${orderSymbol(REARM_ART)}<strong>Rearm</strong><span class="unit-meta"><span id="rearm-detail" class="unit-time"></span></span></button>`;
}

const uavIds = () =>
  view.selected.filter((id) =>
    view.state.entities.some((e) => e.id === id && e.owner === 0 && e.uav),
  );

export function bindRearmButton(): void {
  $("rearm").addEventListener("click", () => {
    const entityIds = uavIds();
    if (entityIds.length) issue({ type: "rearm", entityIds });
  });
}

export function updateRearmButton(selected: readonly Entity[]): void {
  const button = $<HTMLButtonElement>("rearm");
  const uavs = selected.filter((e) => e.uav && e.owner === 0);
  button.hidden = uavs.length === 0 || uavs.length !== selected.length;
  if (button.hidden) return;
  const result = validateCommand(view.state, {
    type: "rearm",
    playerId: 0,
    tick: view.state.tick,
    entityIds: uavs.map((e) => e.id),
  });
  const reason = view.paused ? "Match paused" : result.ok ? "" : result.reason;
  const left = uavs.reduce((sum, e) => sum + e.uav!.munitions, 0);
  const detail = reason || `${left} munitions left`;
  button.disabled = !view.started || !!reason;
  button.title =
    reason || "Fly home to the headquarters, rearm to a full load and return.";
  const label = $("rearm-detail");
  if (label.textContent !== detail) label.textContent = detail;
}
