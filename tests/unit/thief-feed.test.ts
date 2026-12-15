import { describe, expect, it } from "vitest";
import type { PlayerId } from "../../packages/shared/src/index";
import { tileCenter, thiefTake } from "../../packages/content/src/index";
import {
  observe,
  spawnEntity,
  step,
} from "../../packages/simulation/src/index";
import { EventFeed } from "../../apps/web/src/game/event-feed";
import { exploreAll } from "../../packages/testing/src/explore";
import {
  battlefield,
  buildingOn,
  farTile,
} from "../../packages/testing/src/building-capture-helpers";

/**
 * The event feed line for a theft (#830), read only from what player 0
 * observes, for the thief's side and for the robbed side.
 */
function theft(thiefOwner: PlayerId) {
  const state = battlefield();
  exploreAll(state);
  const victim: PlayerId = thiefOwner === 0 ? 1 : 0;
  const tile = farTile(state);
  const refinery = buildingOn(state, "refinery", victim, tile);
  refinery.construction = 0;
  const thief = spawnEntity(
    state,
    "thief",
    thiefOwner,
    tileCenter(tile.x - 3, tile.y),
  );
  state.players[victim].credits = 500;
  const feed = new EventFeed();
  step(state);
  feed.record(observe(state, 0));
  state.commands.push({
    type: "infiltrate",
    playerId: thiefOwner,
    tick: state.tick,
    entityIds: [thief.id],
    refineryId: refinery.id,
  });
  for (let t = 0; t < 400 && state.entities.includes(thief); t++) {
    step(state);
    feed.record(observe(state, 0));
  }
  expect(state.entities).not.toContain(thief);
  const lines = feed
    .visible(state.tick)
    .filter((l) => l.kind === "credits-stolen");
  return lines.map((l) => l.text);
}

describe("the feed after a theft", () => {
  const amount = thiefTake(500);

  it("tells the thief's side what it took", () => {
    expect(theft(0)).toEqual([`Thief stole ${amount} credits`]);
  });

  it("tells the robbed side about its Refinery", () => {
    expect(theft(1)).toEqual([
      `A Thief stole ${amount} credits from your Refinery`,
    ]);
  });
});
