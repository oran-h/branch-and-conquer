import { describe, expect, it } from "vitest";
import { hashState, step } from "@bac/simulation";
import {
  clearRally,
  destinationOf,
  match,
  near,
  produce,
  setRally,
} from "./category-rally-helpers";

// Per-category rally points (#544): where produced units gather.

describe("where produced units gather (#544)", () => {
  it.each([0, 1] as const)(
    "sends infantry and vehicles to their own points and aircraft to the default (owner %i)",
    (owner) => {
      const { state, hq, infantry, vehicles } = match(owner);
      setRally(state, owner, infantry, "infantry");
      setRally(state, owner, vehicles, "vehicles");
      step(state);
      const sentinel = produce(state, owner, "soldier");
      expect(near(destinationOf(sentinel), infantry)).toBe(true);
      const tank = produce(state, owner, "tank");
      expect(near(destinationOf(tank), vehicles)).toBe(true);
      const plane = produce(state, owner, "aircraft");
      expect(near(destinationOf(plane), hq.rally)).toBe(true);
    },
  );

  it.each([0, 1] as const)(
    "uses the default for a category with no point, and again after clearing (owner %i)",
    (owner) => {
      const { state, hq, infantry } = match(owner);
      setRally(state, owner, infantry, "infantry");
      step(state);
      const tank = produce(state, owner, "tank");
      expect(near(destinationOf(tank), hq.rally)).toBe(true);
      clearRally(state, owner, "infantry");
      step(state);
      const sentinel = produce(state, owner, "soldier");
      expect(near(destinationOf(sentinel), hq.rally)).toBe(true);
    },
  );

  it("keeps a Harvester's economy orders", () => {
    const { state, infantry, vehicles } = match(0);
    setRally(state, 0, infantry, "infantry");
    setRally(state, 0, vehicles, "vehicles");
    step(state);
    const harvester = produce(state, 0, "harvester");
    expect(["harvest", "return-cargo", "idle"]).toContain(harvester.order.type);
  });

  it("replays to the same state", () => {
    const run = () => {
      const { state, infantry, vehicles } = match(0);
      setRally(state, 0, infantry, "infantry");
      setRally(state, 0, vehicles, "vehicles");
      step(state);
      produce(state, 0, "soldier");
      produce(state, 0, "tank");
      for (let i = 0; i < 200; i++) step(state);
      return hashState(state);
    };
    expect(run()).toBe(run());
  });
});
