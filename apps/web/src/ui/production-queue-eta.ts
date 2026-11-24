import { TICKS_PER_SECOND, type Production } from "@bac/shared";

/**
 * Estimated completion times for an ordered production queue.
 * Waiting items use their full duration; only the active item counts down.
 * A finished item waiting for an exit blocks later production.
 */
export function productionQueueStatuses(
  items: readonly Production[],
): string[] {
  let remainingTicks = 0;
  let exitBlocked = false;
  return items.map((item, index) => {
    if (exitBlocked) return "Waiting for exit";
    if (index === 0 && item.remaining === 0) {
      exitBlocked = true;
      return "Exit blocked";
    }
    remainingTicks += index === 0 || item.started ? item.remaining : item.total;
    return `${Math.ceil(remainingTicks / TICKS_PER_SECOND)}s`;
  });
}
