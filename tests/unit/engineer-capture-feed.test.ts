import { describe, expect, it } from "vitest";
import type { PlayerId } from "../../packages/shared/src/index";
import { observe, step } from "../../packages/simulation/src/index";
import { EventFeed } from "../../apps/web/src/game/event-feed";
import { capture, field } from "../../packages/testing/src/engineer-helpers";

/**
 * The event feed after an Engineer's capture (#142): the same single line a
 * territory capture gives, derived only from what player 0 observes.
 */
function scene(capturer: PlayerId) {
  const { state, turret, engineers } = field(capturer);
  turret.health = Math.floor(turret.maxHealth / 2) - 1;
  const feed = new EventFeed();
  step(state);
  feed.record(observe(state, 0));
  capture(state, capturer, engineers, turret);
  for (let t = 0; t < 400 && turret.owner !== capturer; t++) {
    step(state);
    feed.record(observe(state, 0));
  }
  expect(turret.owner).toBe(capturer);
  return feed
    .visible(state.tick)
    .filter((l) => l.kind === "building-captured")
    .map((l) => l.text);
}

describe("the event feed after an Engineer's capture", () => {
  it("tells the player they captured an enemy building", () => {
    expect(scene(0)).toEqual(["Enemy Turret captured"]);
  });

  it("tells the player a building of theirs was captured", () => {
    expect(scene(1)).toEqual(["Turret captured by the enemy"]);
  });
});
