import type { Entity } from "@bac/shared";
import { CAMOUFLAGE_STOCK_LIMIT, CAMOUFLAGE_TICKS } from "@bac/content";
import { TICKS_PER_SECOND } from "@bac/shared";
import { isSentinel, validateCommand } from "@bac/simulation";
import { CAMOUFLAGE_SHORTCUT } from "../input/action-shortcuts";
import { issue, view } from "../game/session";
import { $ } from "./dom";
import { keyShortcuts } from "./key-hint";

/** A small leaf, the camouflage icon beside the side's stock (#321). */
const LEAF = `<svg class="camouflage-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 14C2 7 6 2 14 2c0 8-5 12-12 12Z" fill="currentColor"/><path d="M3 13 11 5" stroke="#1d2b22" stroke-width="1.4" fill="none"/></svg>`;

export function camouflageButton(): string {
  return `<button id="camouflage" type="button"${keyShortcuts(CAMOUFLAGE_SHORTCUT)} hidden disabled><span>Camouflage <kbd>${CAMOUFLAGE_SHORTCUT}</kbd></span><span id="camouflage-stock">${LEAF}<span id="camouflage-count">×0</span></span></button>`;
}

/** The player's selected Sentinels, the units camouflage applies to. */
function selectedSentinels(): number[] {
  return view.state.entities
    .filter(
      (e) => view.selected.includes(e.id) && e.owner === 0 && isSentinel(e),
    )
    .map((e) => e.id);
}

/**
 * Why camouflage can't be used now, or "" when it can. The same rule for the
 * button and the V key: the match must be running, and the command valid.
 */
export function camouflageBlocked(): string {
  if (!view.started || view.state.outcome !== "playing") return "";
  if (view.paused) return "Resume the match to use camouflage.";
  const result = validateCommand(view.state, {
    type: "camouflage",
    playerId: 0,
    tick: view.state.tick,
    entityIds: selectedSentinels(),
  });
  return result.ok ? "" : result.reason;
}

/** Hides up to three selected Sentinels: the button and the V key call this. */
export function useCamouflage(): void {
  if (!view.started || view.state.outcome !== "playing") return;
  const blocked = camouflageBlocked();
  if (blocked) {
    view.message = blocked;
    return;
  }
  if (issue({ type: "camouflage", entityIds: selectedSentinels() }))
    view.message = `Camouflaged for ${CAMOUFLAGE_TICKS / TICKS_PER_SECOND} seconds.`;
}

export function bindCamouflageButton(): void {
  $("camouflage").addEventListener("click", useCamouflage);
}

export function updateCamouflageButton(selected: readonly Entity[]): void {
  const button = $<HTMLButtonElement>("camouflage");
  button.hidden = !selected.some((e) => e.owner === 0 && isSentinel(e));
  const stock = view.state.players[0].camouflage;
  const count = $("camouflage-count");
  const text = `×${stock}`;
  if (count.textContent !== text) count.textContent = text;
  if (button.hidden) return;
  const blocked = camouflageBlocked();
  button.disabled = !view.started || !!blocked;
  button.title =
    blocked ||
    `Hide up to three selected Sentinels from the enemy for ${CAMOUFLAGE_TICKS / TICKS_PER_SECOND} seconds. Gather camouflage by standing idle beside a forest (${stock} of ${CAMOUFLAGE_STOCK_LIMIT}).`;
  button.setAttribute("aria-description", button.title);
}
