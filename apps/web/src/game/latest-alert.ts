import { FEED_TTL_TICKS, type FeedKind, type FeedLine } from "./event-feed";

/**
 * Feed lines U can jump to (#641): attacks on the player and what they lost.
 * An allow-list, so a new feed kind is not an alert until someone decides it
 * is. Captures are left out because the same kind covers capturing an enemy
 * building as well as losing one.
 */
export const ALERT_KINDS: ReadonlySet<FeedKind> = new Set<FeedKind>([
  "under-attack",
  "unit-lost",
  "building-lost",
]);

/**
 * The newest alert at most 30 seconds old at `tick` (the same window in
 * which the sidebar shows a line), or undefined. `lines` is newest first, as
 * `EventFeed.history()` returns it.
 */
export function latestAlert(
  lines: readonly FeedLine[],
  tick: number,
): FeedLine | undefined {
  return lines.find(
    (line) => ALERT_KINDS.has(line.kind) && tick - line.tick < FEED_TTL_TICKS,
  );
}
