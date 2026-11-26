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
  /** The selection that click produced, as a copy. */
  readonly selected: readonly number[];
}

/** Remembers a unit click together with the selection it produced. */
export function rememberUnitClick(
  id: number,
  time: number,
  selected: readonly number[],
): UnitClick {
  return { id, time, selected: [...selected] };
}

/**
 * Whether a click on `id` completes a double-click.
 *
 * The first click only counts while its selection is still in place. Escape,
 * a control group, Select army and similar changes replace the selection
 * without a click, so they end the double-click without every one of them
 * having to reset the memory (#527).
 */
export function completesDoubleClick(
  previous: UnitClick | null,
  id: number,
  time: number,
  selected: readonly number[],
): boolean {
  if (previous === null || previous.id !== id) return false;
  if (time - previous.time > DOUBLE_CLICK_MS) return false;
  return (
    previous.selected.length === selected.length &&
    previous.selected.every((selectedId, i) => selectedId === selected[i])
  );
}
