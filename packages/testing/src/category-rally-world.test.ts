import { describe, expect, it } from "vitest";
import {
  hashState,
  observe,
  restore,
  serialize,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type GameState, type Point } from "@bac/shared";
import { hqOf, match, setRally } from "./category-rally-helpers";

// Per-category rally points (#544) in the rest of the game.

describe("building on a category's rally point (#544)", () => {
  it("is refused like building on the default rally point", () => {
    const { state, infantry } = match(0);
    setRally(state, 0, infantry, "infantry");
    step(state);
    expect(
      submitCommand(state, {
        type: "build",
        playerId: 0,
        tick: state.tick,
        buildingKind: "turret",
        tileX: Math.floor(infantry.x / TILE),
        tileY: Math.floor(infantry.y / TILE),
      }),
    ).toEqual({
      ok: false,
      reason: "Move the rally point before building here.",
    });
  });
});

describe("category rally points in views and snapshots (#544)", () => {
  it("hides the enemy's points but shows the player's own", () => {
    const { state, infantry } = match(0);
    setRally(state, 0, infantry, "infantry");
    step(state);
    const id = hqOf(state, 0).id;
    expect(
      observe(state, 0).entities.find((e) => e.id === id)?.rallyOverrides,
    ).toEqual({ infantry });
    const seen = observe(state, 1).entities.find((e) => e.id === id);
    expect(seen).toBeDefined();
    expect(seen!.rallyOverrides).toBeUndefined();
  });
});

describe("category rally points in snapshots (#544)", () => {
  it("survives a snapshot", () => {
    const { state, infantry, vehicles } = match(1);
    setRally(state, 1, infantry, "infantry");
    setRally(state, 1, vehicles, "vehicles");
    step(state);
    const copy = restore(serialize(state));
    expect(hqOf(copy, 1).rallyOverrides).toEqual({ infantry, vehicles });
    expect(hashState(copy)).toBe(hashState(state));
  });

  it("rejects points the game could not have set", () => {
    const { state, infantry } = match(0);
    setRally(state, 0, infantry, "infantry");
    step(state);
    const width = state.map.width * TILE;
    const tamper = (change: (s: GameState) => void) => {
      const copy = JSON.parse(serialize(state)) as GameState;
      change(copy);
      return () => restore(JSON.stringify(copy));
    };
    const hq = (s: GameState) =>
      s.entities.find((e) => e.kind === "headquarters" && e.owner === 0)!;
    const unit = (s: GameState) =>
      s.entities.find((e) => e.kind !== "headquarters")!;
    const cases: ((s: GameState) => void)[] = [
      (s) => (hq(s).rallyOverrides = {}),
      (s) =>
        ((hq(s) as unknown as Record<string, unknown>).rallyOverrides = null),
      (s) =>
        ((hq(s) as unknown as Record<string, unknown>).rallyOverrides = [
          infantry,
        ]),
      (s) => ((hq(s).rallyOverrides as Record<string, Point>).ships = infantry),
      (s) => (hq(s).rallyOverrides = { infantry: { x: width, y: 100 } }),
      (s) => (hq(s).rallyOverrides = { infantry: { x: -1, y: 100 } }),
      (s) => (hq(s).rallyOverrides = { infantry: { x: 100.5, y: 100 } }),
      (s) =>
        ((hq(s).rallyOverrides as Record<string, unknown>).vehicles = null),
      (s) => (unit(s).rallyOverrides = { infantry }),
    ];
    expect(tamper(() => {})).not.toThrow();
    for (const change of cases)
      expect(tamper(change)).toThrow("Invalid rally points in snapshot");
  });
});
