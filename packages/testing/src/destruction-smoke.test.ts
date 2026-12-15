import { describe, expect, it } from "vitest";
import type { BattleEvent, Entity, GameState } from "@bac/shared";
import {
  PLUME_TICKS,
  PUFF_TICKS,
  SMOKE_LIMIT,
  SmokeTracker,
} from "../../../apps/web/src/rendering/smoke";

type View = Pick<GameState, "tick" | "entities" | "events">;

const entity = (id: number, kind: Entity["kind"]) =>
  ({ id, kind, x: id * 1000, y: 2000 }) as Entity;

// Plain positional events only: a delivery carries its own presentation
// fields, so it is not built by this factory.
type PositionalEvent = Exclude<
  BattleEvent["type"],
  "delivered" | "credits-stolen"
>;

const happened = (
  type: PositionalEvent,
  id: number,
  tick: number,
): BattleEvent => ({
  tick,
  type,
  entityId: id,
  owner: 0,
  from: { x: id * 1000, y: 2000 },
  to: { x: id * 1000, y: 2000 },
});

/** Renders `frames` frames, one per tick, as the game loop would. */
function play(tracker: SmokeTracker, view: View, frames: number) {
  for (let frame = 0; frame < frames; frame++) {
    view.tick++;
    // Like step(): the simulation keeps events for 40 ticks only.
    view.events = view.events.filter((e) => view.tick - e.tick <= 40);
    tracker.update(view);
  }
}

function match(): { tracker: SmokeTracker; view: View } {
  const tracker = new SmokeTracker(),
    view: View = {
      tick: 1,
      entities: [
        entity(1, "soldier"),
        entity(2, "tank"),
        entity(3, "turret"),
        entity(4, "headquarters"),
        entity(5, "sniper-tower"),
        entity(6, "harvester"),
        entity(7, "artillery"),
        entity(8, "medic"),
        entity(9, "iron-dome"),
      ],
      events: [],
    };
  tracker.update(view);
  return { tracker, view };
}

describe("smoke", () => {
  it("comes from destroyed vehicles and buildings, not infantry", () => {
    const { tracker, view } = match();
    // The destroyed entities have already left the state.
    view.entities = [];
    view.events = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((id) =>
      happened("destroyed", id, view.tick),
    );
    play(tracker, view, 1);
    expect(tracker.active().map((s) => [s.kind, s.x / 1000])).toEqual([
      ["plume", 2],
      ["plume", 3],
      ["plume", 4],
      ["plume", 5],
      ["plume", 6],
      ["plume", 7],
      ["plume", 9],
    ]);
  });

  it("comes from each airstrike impact, and not from shots", () => {
    const { tracker, view } = match();
    view.events = [
      happened("airstrike-impact", 4, view.tick),
      { ...happened("airstrike-impact", 4, view.tick), to: { x: 9000, y: 1 } },
      happened("shot", 2, view.tick),
    ];
    play(tracker, view, 1);
    expect(tracker.active().map((s) => s.kind)).toEqual(["puff", "puff"]);
  });

  it("records each event once although it is seen on many frames", () => {
    const { tracker, view } = match();
    view.events = [happened("destroyed", 2, view.tick)];
    play(tracker, view, 30);
    expect(tracker.active()).toHaveLength(1);
  });

  it("outlasts the 40-tick event window, then disappears", () => {
    const { tracker, view } = match();
    const start = view.tick;
    view.events = [
      happened("destroyed", 2, start),
      happened("airstrike-impact", 4, start),
    ];
    play(tracker, view, 45);
    expect(view.events).toEqual([]);
    expect(tracker.active().map((s) => s.kind)).toEqual(["plume"]);
    expect(PUFF_TICKS).toBeLessThan(45);
    play(tracker, view, PLUME_TICKS - 45);
    expect(tracker.active()).toEqual([]);
  });

  it(`keeps at most ${SMOKE_LIMIT} sources, dropping the oldest`, () => {
    const { tracker, view } = match();
    view.events = Array.from({ length: SMOKE_LIMIT + 6 }, (_, i) => ({
      ...happened("airstrike-impact", 4, view.tick),
      to: { x: i * 1000, y: 0 },
    }));
    play(tracker, view, 1);
    expect(tracker.active()).toHaveLength(SMOKE_LIMIT);
    expect(tracker.active()[0]!.x).toBe(6000);
  });

  it("is cleared by reset and by a new match starting from tick 0", () => {
    const { tracker, view } = match();
    view.events = [happened("destroyed", 2, view.tick)];
    play(tracker, view, 2);
    tracker.reset();
    expect(tracker.active()).toEqual([]);

    view.events = [happened("destroyed", 3, view.tick)];
    play(tracker, view, 2);
    expect(tracker.active()).toHaveLength(1);
    // A new match: the tick starts again and the old smoke is gone.
    tracker.update({ tick: 0, entities: [], events: [] });
    expect(tracker.active()).toEqual([]);
  });
});
