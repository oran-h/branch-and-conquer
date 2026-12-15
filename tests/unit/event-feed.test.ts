import { describe, expect, it } from "vitest";
import {
  HARVEST_AMOUNT,
  HARVEST_CAPACITY,
  HARVEST_TICKS,
  tileCenter,
} from "../../packages/content/src/index";
import type {
  BattleEvent,
  EntityKind,
  GameState,
} from "../../packages/shared/src/index";
import {
  createGame,
  observe,
  pointExplored,
  spawnEntity,
  step,
} from "../../packages/simulation/src/index";
import {
  DELIVERY_MERGE_TICKS,
  EventFeed,
  FEED_KEEP,
  FEED_TTL_TICKS,
  FEED_VISIBLE,
  feedLabel,
} from "../../apps/web/src/game/event-feed";
import { exploreAll } from "../../packages/testing/src/explore";

/** One real tick, then what the browser does after it: record the observation. */
function tick(state: GameState, feed: EventFeed): void {
  step(state);
  feed.record(observe(state, 0));
}

/** A primed feed over a state with only the headquarters, so no fights start. */
function quiet(all = true) {
  const state = createGame();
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

/** The observed state a bare tick would leave, with chosen events on tick `at`. */
function synthetic(at: number, events: BattleEvent[] = []): GameState {
  const state = createGame();
  state.tick = at + 1;
  state.events = events;
  return state;
}

const delivery = (
  tick: number,
  amount: number,
  owner: 0 | 1 = 0,
): BattleEvent => ({
  tick,
  type: "delivered",
  owner,
  entityId: 2,
  from: { x: 5000, y: 5000 },
  to: { x: 6000, y: 6000 },
  amount,
  receiverKind: "headquarters",
});

describe("event feed lines", () => {
  it("lists the loss of an own unit with its name and where it died", () => {
    const { state, feed } = quiet();
    const victim = add(state, "soldier", 0, 15, 12);
    tick(state, feed);
    expect(feed.visible(state.tick)).toEqual([]);
    victim.health = 0;
    tick(state, feed);
    expect(feed.visible(state.tick)).toMatchObject([
      {
        kind: "unit-lost",
        text: "Sentinel lost",
        at: { x: victim.x, y: victim.y },
      },
    ]);
  });

  it("calls a destroyed own building destroyed, not lost", () => {
    const { state, feed } = quiet();
    const tower = add(state, "turret", 0, 15, 12);
    tick(state, feed);
    tower.health = 0;
    tick(state, feed);
    expect(feed.visible(state.tick).map((l) => l.text)).toEqual([
      "Turret destroyed",
    ]);
  });

  it("lists a building the tick its construction finishes, not before", () => {
    const { state, feed } = quiet();
    const site = add(state, "turret", 0, 15, 12);
    site.construction = 3;
    tick(state, feed);
    tick(state, feed);
    expect(feed.visible(state.tick)).toEqual([]);
    tick(state, feed);
    expect(site.construction).toBe(0);
    expect(feed.visible(state.tick)).toMatchObject([
      { kind: "building-finished", text: "Turret finished" },
    ]);
  });

  it("does not list a construction site that is cancelled", () => {
    const { state, feed } = quiet();
    const site = add(state, "turret", 0, 15, 12);
    site.construction = 3;
    tick(state, feed);
    state.entities = state.entities.filter((e) => e !== site);
    tick(state, feed);
    tick(state, feed);
    expect(feed.visible(state.tick)).toEqual([]);
  });

  it("lists research when it takes effect, at the headquarters", () => {
    const { state, feed } = quiet();
    state.players[0].upgrades["sentinel-weapons"] = state.tick + 2;
    tick(state, feed);
    expect(feed.visible(state.tick)).toEqual([]);
    tick(state, feed);
    const hq = state.entities.find(
      (e) => e.owner === 0 && e.kind === "headquarters",
    )!;
    expect(feed.visible(state.tick)).toMatchObject([
      {
        kind: "research",
        text: "Sentinel Weapons researched",
        at: { x: hq.x, y: hq.y },
      },
    ]);
    tick(state, feed);
    expect(feed.visible(state.tick)).toHaveLength(1);
  });

  it("merges Harvester deliveries within ten seconds into one line", () => {
    const feed = new EventFeed();
    feed.record(synthetic(0));
    feed.record(synthetic(10, [delivery(10, 100)]));
    feed.record(synthetic(20, [delivery(20, 100)]));
    expect(feed.visible(21)).toMatchObject([
      { text: "Harvester delivered ◆200 ×2", count: 2, tick: 20 },
    ]);
    // Past the merge window the next delivery starts a new line.
    const later = 20 + DELIVERY_MERGE_TICKS;
    feed.record(synthetic(later, [delivery(later, 50)]));
    expect(feed.visible(later + 1).map((l) => l.text)).toEqual([
      "Harvester delivered ◆50",
      "Harvester delivered ◆200 ×2",
    ]);
  });

  it("records produced units for the player but not the enemy", () => {
    const feed = new EventFeed();
    const state = synthetic(0);
    feed.record(state);
    const unit = state.entities.find(
      (entity) => entity.owner === 0 && entity.kind === "soldier",
    )!;
    const created: BattleEvent = {
      tick: 5,
      type: "produced",
      owner: 0,
      entityId: unit.id,
      from: unit,
      to: unit,
    };
    state.tick = 6;
    state.events = [created, { ...created, owner: 1 }];
    feed.record(state);
    expect(feed.history()).toMatchObject([
      { kind: "unit-produced", text: "Sentinel produced" },
    ]);
    expect(feed.history()).toHaveLength(1);
  });

  it("records victim-only attack warnings without flooding the history", () => {
    const feed = new EventFeed();
    const victim = { x: 4000, y: 5000, kind: "soldier" as const, health: 100 };
    feed.attack(victim, 10);
    feed.attack(victim, 11);
    feed.attack({ ...victim, health: 0 }, 12);
    expect(feed.history()).toMatchObject([
      {
        kind: "under-attack",
        text: "Sentinel under attack",
        at: { x: 4000, y: 5000 },
      },
    ]);
    feed.attack(victim, 10 + DELIVERY_MERGE_TICKS);
    expect(feed.history()).toHaveLength(2);
  });

  it("lists only the player's own deliveries", () => {
    const feed = new EventFeed();
    feed.record(synthetic(0));
    feed.record(synthetic(5, [delivery(5, 100, 1)]));
    expect(feed.visible(6)).toEqual([]);
  });

  it("shows four lines, newest first, and keeps twenty", () => {
    const { state, feed } = quiet();
    for (let i = 0; i < FEED_KEEP + 5; i++) {
      const unit = add(state, "soldier", 0, 15, 12);
      tick(state, feed);
      unit.health = 0;
      tick(state, feed);
    }
    const shown = feed.visible(state.tick);
    expect(shown).toHaveLength(FEED_VISIBLE);
    expect(feed.history()).toHaveLength(FEED_KEEP);
    expect(feed.history()[0]?.id).toBe(shown[0]?.id);
    expect(shown.map((l) => l.tick)).toEqual(
      [...shown.map((l) => l.tick)].sort((a, b) => b - a),
    );
    expect(new Set(shown.map((l) => l.id)).size).toBe(FEED_VISIBLE);
  });

  it("fades a line after thirty seconds of game time", () => {
    const feed = new EventFeed();
    feed.record(synthetic(0));
    feed.record(synthetic(10, [delivery(10, 100)]));
    expect(feed.visible(10 + FEED_TTL_TICKS - 1)).toHaveLength(1);
    expect(feed.visible(10 + FEED_TTL_TICKS)).toHaveLength(0);
    expect(feed.history()).toHaveLength(1);
  });

  it("clears on reset", () => {
    const feed = new EventFeed();
    feed.record(synthetic(0));
    feed.record(synthetic(10, [delivery(10, 100)]));
    feed.reset();
    expect(feed.visible(11)).toEqual([]);
    expect(feed.history()).toEqual([]);
  });

  it("adds nothing once the match has ended, when observe reveals everything", () => {
    const feed = new EventFeed();
    feed.record(synthetic(0));
    const ended = synthetic(10, [delivery(10, 100)]);
    ended.outcome = "blue";
    feed.record(ended);
    expect(feed.visible(11)).toEqual([]);
  });

  it("labels a line with the match clock", () => {
    expect(feedLabel({ tick: 20 * 65, text: "Sentinel lost" })).toBe(
      "01:05 Sentinel lost",
    );
    expect(feedLabel({ tick: 0, text: "Turret finished" })).toBe(
      "00:00 Turret finished",
    );
  });
});

describe("event feed and fog of war", () => {
  /** A red Sentinel far from everything blue has seen, primed then killed. */
  function redDies(all: boolean) {
    const { state, feed } = quiet(all);
    const enemy = add(state, "soldier", 1, 36, 3);
    tick(state, feed);
    enemy.health = 0;
    tick(state, feed);
    return { state, feed, enemy };
  }

  it("lists an enemy killed on explored ground", () => {
    const { state, feed, enemy } = redDies(true);
    expect(pointExplored(state, 0, enemy)).toBe(true);
    expect(feed.visible(state.tick)).toMatchObject([
      {
        kind: "enemy-destroyed",
        text: "Enemy Sentinel destroyed",
        at: { x: enemy.x, y: enemy.y },
      },
    ]);
  });

  it("lists nothing for the same kill on ground the player has not explored", () => {
    const { state, feed, enemy } = redDies(false);
    // The kill really happened and was counted, but the player never saw it.
    expect(pointExplored(state, 0, enemy)).toBe(false);
    expect(state.players[1].lost).toBe(1);
    expect(
      state.events.some((e) => e.type === "destroyed" && e.owner === 1),
    ).toBe(true);
    expect(feed.visible(state.tick)).toEqual([]);
  });

  it("never lists an enemy delivery or construction", () => {
    const { state, feed } = quiet(true);
    const site = add(state, "turret", 1, 36, 3);
    site.construction = 2;
    tick(state, feed);
    tick(state, feed);
    expect(site.construction).toBe(0);
    expect(feed.visible(state.tick)).toEqual([]);
  });
});

describe("low crystal notices", () => {
  it("warns at two loads remaining after a real pickup, once per feed session", () => {
    const { state, feed } = quiet();
    const deposit = state.map.deposits[0]!;
    const harvester = spawnEntity(state, "harvester", 0, deposit);
    harvester.order = { type: "harvest", depositId: deposit.id };
    deposit.amount = 2 * HARVEST_CAPACITY + 2 * HARVEST_AMOUNT;

    const pickup = () => {
      harvester.harvestProgress = HARVEST_TICKS - 1;
      tick(state, feed);
    };

    pickup();
    expect(feed.history()).toEqual([]);
    pickup();
    expect(deposit.amount).toBe(2 * HARVEST_CAPACITY);
    expect(feed.history()).toMatchObject([
      {
        kind: "crystal-low",
        text: "Crystal patch nearly depleted",
        at: { x: deposit.x, y: deposit.y },
      },
    ]);
    pickup();
    expect(feed.history()).toHaveLength(1);

    feed.reset();
    tick(state, feed);
    pickup();
    expect(feed.history()).toHaveLength(1);
  });

  it.each(["enemy", "hidden", "empty", "salvage", "no pickup"] as const)(
    "does not warn for %s",
    (scenario) => {
      const { state, feed } = quiet(scenario !== "hidden");
      const deposit = state.map.deposits.find((deposit) =>
        scenario === "hidden"
          ? !pointExplored(state, 0, deposit)
          : pointExplored(state, 0, deposit),
      )!;
      const source = state.entities.find((entity) => entity.owner === 0)!;
      deposit.amount = scenario === "empty" ? 0 : HARVEST_AMOUNT;
      if (scenario === "salvage") deposit.salvage = true;
      if (scenario !== "no pickup") {
        state.events = [
          {
            type: "crystal-pickup",
            tick: state.tick - 1,
            owner: scenario === "enemy" ? 1 : 0,
            entityId: source.id,
            from: source,
            to: deposit,
          },
        ];
      }
      feed.record(observe(state, 0));
      expect(feed.history()).toEqual([]);
    },
  );
});
