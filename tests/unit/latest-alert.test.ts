import { describe, expect, it } from "vitest";
import {
  EventFeed,
  FEED_TTL_TICKS,
  type FeedKind,
  type FeedLine,
} from "../../apps/web/src/game/event-feed";
import { ALERT_KINDS, latestAlert } from "../../apps/web/src/game/latest-alert";

let nextId = 1;
function line(kind: FeedKind, tick: number): FeedLine {
  return { id: nextId++, tick, kind, text: kind, at: { x: tick, y: tick } };
}

/** Newest first, as `EventFeed.history()` returns lines. */
const newestFirst = (...lines: FeedLine[]) =>
  lines.sort((a, b) => b.tick - a.tick);

describe("latest alert (#641)", () => {
  it("finds nothing in an empty feed", () => {
    expect(latestAlert([], 100)).toBeUndefined();
  });

  it("picks the newest attack or loss", () => {
    const attack = line("under-attack", 40);
    const unit = line("unit-lost", 30);
    const building = line("building-lost", 20);
    expect(latestAlert(newestFirst(unit, attack, building), 50)).toBe(attack);
    expect(latestAlert(newestFirst(unit, building), 50)).toBe(unit);
    expect(latestAlert([building], 50)).toBe(building);
  });

  it("skips newer lines that are not alerts", () => {
    const lost = line("unit-lost", 10);
    const lines = newestFirst(
      lost,
      line("delivery", 20),
      line("unit-produced", 21),
      line("building-finished", 22),
      line("research", 23),
      line("enemy-destroyed", 24),
      // A capture may be ours or the enemy's, so it is not an alert.
      line("building-captured", 25),
    );
    expect(latestAlert(lines, 30)).toBe(lost);
  });

  it("counts only attacks on the player and what the player lost", () => {
    expect([...ALERT_KINDS].sort()).toEqual([
      "building-lost",
      "under-attack",
      "unit-lost",
    ]);
  });

  it("ignores alerts older than 30 seconds, as the sidebar fades them", () => {
    const lost = line("unit-lost", 100);
    expect(latestAlert([lost], 100 + FEED_TTL_TICKS - 1)).toBe(lost);
    expect(latestAlert([lost], 100 + FEED_TTL_TICKS)).toBeUndefined();
  });

  it("reads a real feed's history: the newest attack, where it happened", () => {
    const feed = new EventFeed();
    feed.attack({ x: 1000, y: 2000, kind: "soldier", health: 50 }, 10);
    feed.attack({ x: 9000, y: 9000, kind: "tank", health: 50 }, 20);
    expect(latestAlert(feed.history(), 30)).toMatchObject({
      kind: "under-attack",
      text: "Tank under attack",
      at: { x: 9000, y: 9000 },
    });
  });
});
