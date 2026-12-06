import { describe, expect, it } from "vitest";
import { step, submitCommand } from "@bac/simulation";
import { TILE } from "@bac/shared";
import {
  clearRally,
  hqOf,
  match,
  openPoint,
  setRally,
} from "./category-rally-helpers";

// Per-category rally points (#544): setting and clearing them.

describe("setting a category's rally point (#544)", () => {
  it.each([0, 1] as const)(
    "stores each category apart from the default (owner %i)",
    (owner) => {
      const { state, hq, infantry, vehicles } = match(owner);
      const fallback = { ...hq.rally };
      expect(setRally(state, owner, infantry, "infantry")).toEqual({
        ok: true,
      });
      expect(setRally(state, owner, vehicles, "vehicles")).toEqual({
        ok: true,
      });
      step(state);
      expect(hq.rallyOverrides).toEqual({ infantry, vehicles });
      expect(hq.rally).toEqual(fallback);
      // The default rally still moves on its own.
      const moved = openPoint(
        state,
        Math.floor(fallback.x / TILE),
        Math.floor(fallback.y / TILE) + 1,
        [fallback],
      );
      expect(setRally(state, owner, moved)).toEqual({ ok: true });
      step(state);
      expect(hq.rally).toEqual(moved);
      expect(hq.rallyOverrides).toEqual({ infantry, vehicles });
    },
  );

  it("refuses a bad category, unexplored ground, blocked ground or another player's headquarters", () => {
    const { state, infantry } = match(0);
    expect(setRally(state, 0, infantry, "ships")).toEqual({
      ok: false,
      reason: "Choose infantry or vehicles.",
    });
    expect(setRally(state, 0, infantry, null)).toEqual({
      ok: false,
      reason: "Choose infantry or vehicles.",
    });
    expect(setRally(state, 0, infantry, "infantry", hqOf(state, 1).id)).toEqual(
      { ok: false, reason: "Select your headquarters." },
    );
    // The headquarters footprint is not walkable.
    expect(setRally(state, 0, { ...hqOf(state, 0) }, "vehicles")).toEqual({
      ok: false,
      reason: "Units cannot rally there.",
    });
    state.explored[0] = state.explored[0]!.map(() => 0);
    expect(setRally(state, 0, infantry, "infantry")).toEqual({
      ok: false,
      reason: "Choose explored ground.",
    });
    state.explored[0] = state.explored[0]!.map(() => 1);
    step(state);
    expect(hqOf(state, 0).rallyOverrides).toBeUndefined();
  });
});

describe("clearing a category's rally point (#544)", () => {
  it.each([0, 1] as const)(
    "drops only that category, then the field once none is left (owner %i)",
    (owner) => {
      const { state, hq, infantry, vehicles } = match(owner);
      setRally(state, owner, infantry, "infantry");
      setRally(state, owner, vehicles, "vehicles");
      step(state);
      expect(clearRally(state, owner, "infantry")).toEqual({ ok: true });
      step(state);
      expect(hq.rallyOverrides).toEqual({ vehicles });
      expect(clearRally(state, owner, "vehicles")).toEqual({ ok: true });
      step(state);
      expect(Object.hasOwn(hq, "rallyOverrides")).toBe(false);
    },
  );

  it("refuses a category that is not set, a bad category or another player's headquarters", () => {
    const { state, infantry } = match(0);
    expect(clearRally(state, 0, "infantry")).toEqual({
      ok: false,
      reason: "That rally point is not set.",
    });
    expect(clearRally(state, 0, "air")).toEqual({
      ok: false,
      reason: "Choose infantry or vehicles.",
    });
    setRally(state, 0, infantry, "infantry");
    step(state);
    expect(clearRally(state, 1, "infantry", hqOf(state, 0).id)).toEqual({
      ok: false,
      reason: "Select your headquarters.",
    });
    expect(
      submitCommand(state, {
        type: "clear-rally",
        playerId: 0,
        tick: state.tick,
        headquartersId: hqOf(state, 0).id,
      }),
    ).toEqual({ ok: false, reason: "Choose infantry or vehicles." });
    expect(hqOf(state, 0).rallyOverrides).toEqual({ infantry });
  });
});
