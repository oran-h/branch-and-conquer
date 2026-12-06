import { STIM_TICKS } from "@bac/content";
import type { Entity, GameState } from "@bac/shared";
import {
  isStimmed,
  stimPrice,
  stimTargets,
  validateCommand,
} from "@bac/simulation";
import { TICKS_PER_SECOND } from "@bac/shared";
import { issue, view } from "../game/session";
import { hasActiveTargeting } from "./targeting";

/**
 * Combat Stim (#349) for the player's selection: a shortcut and a small
 * button drawn on the battlefield above the selected squad. The button shows
 * after a new selection that has units to boost and hides on the next click
 * anywhere, or once nothing in the selection can be boosted.
 */

/** Where the button is drawn, in battlefield render pixels. */
export interface ChipRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

let shownFor = "";
let open = false;
let rect: ChipRect | null = null;

const selectionKey = (ids: readonly number[]) =>
  [...ids].sort((a, b) => a - b).join(",");

/** The player's own selected units, the ones a boost is offered for. */
function squad(state: Readonly<GameState>): Entity[] {
  return state.entities.filter(
    (e) => view.selected.includes(e.id) && e.owner === 0 && !e.tunnel,
  );
}

/** What boosting the current selection would boost and cost now. */
export function stimOffer(state: Readonly<GameState> = view.state): {
  count: number;
  price: number;
} {
  const units = stimTargets(state, 0, view.selected, true);
  return { count: units.length, price: stimPrice(units) };
}

/**
 * Seconds left on the boost that ends first among the selected squad, or
 * null when none of it is boosted.
 */
export function stimSecondsLeft(
  state: Readonly<GameState> = view.state,
): number | null {
  const left = squad(state)
    .filter((e) => isStimmed(state, e))
    .map((e) => e.stimUntil! - state.tick);
  if (!left.length) return null;
  return Math.ceil(Math.min(...left, STIM_TICKS) / TICKS_PER_SECOND);
}

/**
 * Called once per frame: a selection that differs from the last one opens
 * the button again if it has something to boost.
 */
export function refreshStimButton(state: Readonly<GameState> = view.state): {
  open: boolean;
} {
  const key = selectionKey(view.selected);
  if (key !== shownFor) {
    shownFor = key;
    open = stimOffer(state).count > 0;
  }
  if (open && stimOffer(state).count === 0) open = false;
  return { open: open && !hasActiveTargeting() };
}

/** The renderer reports where it drew the button, for clicks. */
export function setStimButtonRect(next: ChipRect | null): void {
  rect = open ? next : null;
}

/** Any click hides the button until the selection changes. */
export function closeStimButton(): void {
  open = false;
  rect = null;
}

/** Whether a click lands on the button while targeting is inactive. */
export function stimButtonHit(x: number, y: number): boolean {
  return (
    !!rect &&
    open &&
    !hasActiveTargeting() &&
    x >= rect.x &&
    x <= rect.x + rect.width &&
    y >= rect.y &&
    y <= rect.y + rect.height
  );
}

/** Boosts the selected squad, saying why when it cannot. */
export function stimSelected(): void {
  const ids = squad(view.state).map((e) => e.id);
  if (!ids.length) {
    view.message = "Select your units to boost them.";
    return;
  }
  const command = { type: "combat-stim" as const, entityIds: ids };
  const check = validateCommand(view.state, {
    ...command,
    playerId: 0,
    tick: view.state.tick,
  });
  if (!check.ok) {
    view.message = check.reason;
    return;
  }
  const { count } = stimOffer();
  if (issue(command))
    view.message = `Combat Stim: ${count} unit${count === 1 ? "" : "s"} fire faster for ${STIM_TICKS / TICKS_PER_SECOND} s.`;
  closeStimButton();
}
