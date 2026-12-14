import { DOUBLE_PRESS_MS } from "./control-group-focus";

/**
 * Two clicks on the same unit closer together than this form a double-click:
 * the battlefield's one shared double-press window (see `control-group-focus`).
 */
export const DOUBLE_CLICK_MS = DOUBLE_PRESS_MS;

/** What the first click of a possible double-click left behind. */
export interface UnitClick {
  /** The unit that was clicked. */
  readonly id: number;
  /** When it was clicked, in milliseconds. */
  readonly time: number;
  /** The `view.selectionVersion` produced by that click (#565). */
  readonly selectionVersion: number;
}

/** Remembers a unit click together with the selection version it produced. */
export function rememberUnitClick(
  id: number,
  time: number,
  selectionVersion: number,
): UnitClick {
  return { id, time, selectionVersion };
}

/**
 * Whether a click on `id` completes a double-click.
 *
 * The first click only counts while its selection version is still current.
 * Escape, a control group, Select army, unit death, or clear-and-restore all
 * advance `view.selectionVersion`, ending the double-click automatically (#565).
 */
export function completesDoubleClick(
  previous: UnitClick | null,
  id: number,
  time: number,
  selectionVersion: number,
): boolean {
  if (previous === null || previous.id !== id) return false;
  if (time - previous.time > DOUBLE_CLICK_MS) return false;
  return previous.selectionVersion === selectionVersion;
}
