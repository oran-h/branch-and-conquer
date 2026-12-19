import { describe, expect, it } from "vitest";
import type { PlayerId } from "../../packages/shared/src/index";
import {
  observe,
  step,
  transferBuilding,
} from "../../packages/simulation/src/index";
import { EventFeed } from "../../apps/web/src/game/event-feed";
import { spriteTexture } from "../../apps/web/src/rendering/sprite-texture";
import { exploreAll } from "../../packages/testing/src/explore";
import {
  battlefield,
  buildingOn,
  farTile,
} from "../../packages/testing/src/building-capture-helpers";

/**
 * What the player's screen shows when a building changes owner (#365 phase
 * 2): the sprite is redrawn in the new owner's colour and the event feed gets
 * one line, derived only from what player 0 observes.
 */

/** A turret of `owner` on a far tile, captured by the other player. */
function scene(owner: PlayerId) {
  const state = battlefield();
  exploreAll(state);
  const feed = new EventFeed();
  step(state);
  feed.record(observe(state, 0));
  const tile = farTile(state);
  const turret = buildingOn(state, "turret", owner, tile);
  step(state);
  feed.record(observe(state, 0));
  expect(transferBuilding(state, turret, owner === 0 ? 1 : 0)).toBe(true);
  step(state);
  feed.record(observe(state, 0));
  return { state, feed, turret };
}

describe("the screen after a capture", () => {
  it("draws a building in its owner's texture", () => {
    expect(spriteTexture("turret", 0)).not.toBe(spriteTexture("turret", 1));
    expect(spriteTexture("port", 0)).not.toBe(spriteTexture("port", 1));
  });

  it("tells the player a building of theirs was captured", () => {
    const { state, feed } = scene(0);
    const lines = feed
      .visible(state.tick)
      .filter((l) => l.kind === "building-captured");
    expect(lines.map((l) => l.text)).toEqual(["Turret captured by the enemy"]);
  });

  it("tells the player they captured an enemy building", () => {
    const { state, feed } = scene(1);
    const lines = feed
      .visible(state.tick)
      .filter((l) => l.kind === "building-captured");
    expect(lines.map((l) => l.text)).toEqual(["Enemy Turret captured"]);
  });

  it("adds no line for a building the player had never seen before the capture", () => {
    const state = battlefield();
    const feed = new EventFeed();
    const tile = farTile(state);
    const turret = buildingOn(state, "turret", 1, tile);
    expect(transferBuilding(state, turret, 0)).toBe(true);
    step(state);
    feed.record(observe(state, 0));
    expect(turret.owner).toBe(0);
    expect(
      feed.visible(state.tick).filter((l) => l.kind === "building-captured"),
    ).toEqual([]);
  });
});
