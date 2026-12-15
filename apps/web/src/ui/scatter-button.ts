import type { Entity } from "@bac/shared";
import { canScatter, validateCommand } from "@bac/simulation";
import { SCATTER_SHORTCUT } from "../input/action-shortcuts";
import { issue, view } from "../game/session";
import { $ } from "./dom";
import { keyShortcuts } from "./key-hint";
import { orderHotkey, orderSymbol, SCATTER_ART } from "./order-art";

/** The Scatter order button (#756), shown while eligible infantry is selected. */
export function scatterButton(): string {
  return `<button id="scatter" class="production-button order-tile" type="button"${keyShortcuts(SCATTER_SHORTCUT)} hidden title="Scatter (${SCATTER_SHORTCUT}): spread the selected infantry apart, each at most two tiles from where it stands.">${orderHotkey(SCATTER_SHORTCUT)}${orderSymbol(SCATTER_ART)}<strong>Scatter</strong><span class="unit-meta" aria-hidden="true"><span class="unit-time">Spread</span></span></button>`;
}

/** The player's selected units a scatter command would consider. */
function selectedIds(): number[] {
  return view.state.entities
    .filter((e) => view.selected.includes(e.id) && e.owner === 0)
    .map((e) => e.id);
}

/**
 * Why Scatter can't be used now, or "" when it can. The same rule for the
 * button and the key: the match must be running, and the command valid.
 */
export function scatterBlocked(): string {
  if (!view.started || view.state.outcome !== "playing") return "";
  if (view.paused) return "Resume the match to scatter.";
  const ids = selectedIds();
  if (!ids.length) return "Select infantry that can scatter.";
  const result = validateCommand(view.state, {
    type: "scatter",
    playerId: 0,
    tick: view.state.tick,
    entityIds: ids,
  });
  return result.ok ? "" : result.reason;
}

/** Spreads the selected infantry apart: the button and the key call this. */
export function useScatter(): void {
  if (!view.started || view.state.outcome !== "playing") return;
  const blocked = scatterBlocked();
  if (blocked) {
    view.message = blocked;
    return;
  }
  if (issue({ type: "scatter", entityIds: selectedIds() }))
    view.message = "Scattering.";
}

export function bindScatterButton(): void {
  $("scatter").addEventListener("click", useScatter);
}

export function updateScatterButton(selected: readonly Entity[]): void {
  const button = $<HTMLButtonElement>("scatter");
  button.hidden = !selected.some(
    (e) => e.owner === 0 && canScatter(view.state, e),
  );
  if (button.hidden) return;
  button.disabled = !view.started || !!scatterBlocked();
}
