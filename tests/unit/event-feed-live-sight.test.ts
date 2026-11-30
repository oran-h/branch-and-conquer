/**
 * The scenarios of event-feed.test.ts that differ with live sight (#358),
 * every game created with it on (`createLiveGame`); event-feed.test.ts keeps
 * the permanent shroud's, unchanged. The ones live sight does not change run
 * there only.
 */
import { describe, expect, it } from "vitest";
import { tileCenter } from "../../packages/content/src/index";
import type { EntityKind, GameState } from "../../packages/shared/src/index";
import {
  observe,
  pointExplored,
  pointVisible,
  spawnEntity,
  step,
} from "../../packages/simulation/src/index";
import { EventFeed } from "../../apps/web/src/game/event-feed";
import { exploreAll, createLiveGame } from "../../packages/testing/src/explore";

/** One real tick, then what the browser does after it: record the observation. */
function tick(state: GameState, feed: EventFeed): void {
  step(state);
  feed.record(observe(state, 0));
}

/** A primed feed over a state with only the headquarters, so no fights start. */
function quiet(all = true) {
  const state = createLiveGame();
  if (all) exploreAll(state);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const feed = new EventFeed();
  tick(state, feed);
  return { state, feed };
}

function add(
  state: GameState,
  kind: EntityKind,
  owner: 0 | 1,
  x: number,
  y: number,
) {
  const entity = spawnEntity(state, kind, owner, tileCenter(x, y));
  entity.order = { type: "idle" };
  return entity;
}

describe("event feed and fog of war, with live sight", () => {
  /**
   * A red Sentinel far from everything blue has seen, primed then killed;
   * `watched` puts an unarmed blue Harvester beside it, so blue sees it.
   */
  function redDies(all: boolean, watched = false) {
    const { state, feed } = quiet(all);
    const enemy = add(state, "soldier", 1, 36, 3);
    const watcher = watched ? add(state, "harvester", 0, 33, 3) : null;
    tick(state, feed);
    enemy.health = 0;
    tick(state, feed);
    return { state, feed, enemy, watcher };
  }

  it("lists an enemy killed in sight", () => {
    const { state, feed, enemy } = redDies(true, true);
    expect(pointVisible(state, 0, enemy)).toBe(true);
    expect(feed.visible(state.tick)).toMatchObject([
      {
        kind: "enemy-destroyed",
        text: "Enemy Sentinel destroyed",
        at: { x: enemy.x, y: enemy.y },
      },
    ]);
  });

  it("lists nothing for the same kill on explored ground out of sight (#358)", () => {
    const { state, feed, enemy } = redDies(true);
    expect(pointExplored(state, 0, enemy)).toBe(true);
    expect(pointVisible(state, 0, enemy)).toBe(false);
    expect(state.players[1].lost).toBe(1);
    expect(feed.visible(state.tick)).toEqual([]);
  });
});
