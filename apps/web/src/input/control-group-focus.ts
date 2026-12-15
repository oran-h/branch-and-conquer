import type { Point } from "@bac/shared";

/**
 * The battlefield's one double-click window, in milliseconds. Two presses of
 * the same control-group key within it centre the camera on the group (#438),
 * and two clicks on a unit within it select every visible unit of its type
 * (`BattlefieldInput`), so the two cannot drift apart.
 */
export const DOUBLE_PRESS_MS = 400;

/** One accepted recall of a group: which key, and when (milliseconds). */
export interface GroupPress {
  slot: number;
  at: number;
}

/**
 * Whether a recall of `slot` at `at` is the second press of a double press:
 * the previous recall was the same group, at most `DOUBLE_PRESS_MS` earlier.
 */
export function isDoublePress(
  previous: GroupPress | undefined,
  slot: number,
  at: number,
): boolean {
  if (!previous || previous.slot !== slot) return false;
  const elapsed = at - previous.at;
  return elapsed >= 0 && elapsed <= DOUBLE_PRESS_MS;
}

/**
 * Where the camera goes for a group: the member closest to the group's
 * average position (the lowest id on a tie). The average itself can be empty
 * ground when a group is spread out; a member never is. Undefined for no
 * members.
 */
export function groupFocus(
  members: readonly (Point & { id: number })[],
): Point | undefined {
  if (!members.length) return undefined;
  const average = {
    x: members.reduce((sum, e) => sum + e.x, 0) / members.length,
    y: members.reduce((sum, e) => sum + e.y, 0) / members.length,
  };
  const distance = (e: Point) => Math.hypot(e.x - average.x, e.y - average.y);
  const closest = [...members].sort(
    (a, b) => distance(a) - distance(b) || a.id - b.id,
  )[0]!;
  return { x: closest.x, y: closest.y };
}
