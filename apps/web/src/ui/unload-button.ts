import { transportAvailableInMode } from "@bac/content";
import type { Entity } from "@bac/shared";
import { validateCommand } from "@bac/simulation";
import { issue, view } from "../game/session";
import { $ } from "./dom";
import { orderSymbol, UNLOAD_ART } from "./order-art";

/** Puts the Sentinels aboard the selected Troop Transports back on the field (#392). */
export function unloadButton(): string {
  return `<button id="unload" class="production-button order-tile" type="button" hidden disabled>${orderSymbol(UNLOAD_ART)}<strong>Unload</strong><span class="unit-meta"><span id="unload-detail" class="unit-time"></span></span></button>`;
}

const transportIds = () =>
  view.selected.filter((id) =>
    view.state.entities.some(
      (e) =>
        e.id === id &&
        e.owner === 0 &&
        transportAvailableInMode(e.kind, view.state.mode),
    ),
  );

export function bindUnloadButton(): void {
  $("unload").addEventListener("click", () => {
    const entityIds = transportIds();
    if (entityIds.length) issue({ type: "unload", entityIds });
  });
}

export function updateUnloadButton(selected: readonly Entity[]): void {
  const button = $<HTMLButtonElement>("unload");
  const jeeps = selected.filter(
    (e) => e.owner === 0 && transportAvailableInMode(e.kind, view.state.mode),
  );
  button.hidden = jeeps.length === 0 || jeeps.length !== selected.length;
  if (button.hidden) return;
  const result = validateCommand(view.state, {
    type: "unload",
    playerId: 0,
    tick: view.state.tick,
    entityIds: jeeps.map((e) => e.id),
  });
  const reason = view.paused ? "Match paused" : result.ok ? "" : result.reason;
  const aboard = jeeps.reduce((sum, e) => sum + (e.passengers?.length ?? 0), 0);
  const detail = reason || `${aboard} aboard`;
  button.disabled = !view.started || !!reason;
  button.title = reason || "Put the Sentinels aboard back on the field.";
  const label = $("unload-detail");
  if (label.textContent !== detail) label.textContent = detail;
}
