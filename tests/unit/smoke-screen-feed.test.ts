import { describe, expect, it } from "vitest";
import type { PlayerId } from "../../packages/shared/src/index";
import {
  headquarters,
  observe,
  step,
  submitCommand,
} from "../../packages/simulation/src/index";
import { EventFeed } from "../../apps/web/src/game/event-feed";
import { smokeGame } from "../../packages/testing/src/smoke-screen-helpers";

// What player 0's screen says about Smoke Screens (#630).

/** The feed lines after `owner` lays a Smoke Screen. */
function feedAfter(owner: PlayerId) {
  const state = smokeGame();
  const feed = new EventFeed();
  step(state);
  feed.record(observe(state, 0));
  submitCommand(state, {
    type: "smoke-screen",
    playerId: owner,
    tick: state.tick,
    headquartersId: headquarters(state, owner)!.id,
    tileX: 30,
    tileY: 20,
  });
  for (let i = 0; i < 3; i++) {
    step(state);
    feed.record(observe(state, 0));
  }
  return feed
    .visible(state.tick)
    .filter((l) => l.kind === "smoke-screen")
    .map((l) => l.text);
}

describe("Smoke Screens on the player's screen", () => {
  it("adds one feed line for the player's own cloud and one for the enemy's", () => {
    expect(feedAfter(0)).toEqual(["Smoke Screen laid"]);
    expect(feedAfter(1)).toEqual(["Enemy Smoke Screen laid"]);
  });
});
