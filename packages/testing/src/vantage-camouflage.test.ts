import { describe, expect, it } from "vitest";
import { CAMOUFLAGE_TICKS, tileCenter } from "@bac/content";
import {
  createGame,
  hasVantageBonus,
  observe,
  revealVision,
  spawnEntity,
  step,
  submitCommand,
  vantageOwner,
} from "@bac/simulation";
import type { Entity, GameState } from "@bac/shared";

// #819: vantageOwner counted camouflaged units while observation removes
// them, so a hidden enemy could take away the range bonus while the player's
// screen still showed friendly control. The rule now is that a camouflaged
// unit neither holds nor contests a vantage point, which keeps the
// authoritative state and both players' observed states in agreement.

/**
 * Verdant Divide, seed 42, only the headquarters. Blue stands on vantage
 * point 3 and red 1.2 tiles beside it: both inside the 1500 control radius,
 * 1200 apart, which is outside the 1000 camouflage reveal distance.
 */
function contestedVantage() {
  const state = createGame(
    42,
    "verdant-divide",
    "skirmish",
    "normal",
    "standard",
    false,
    "disabled",
  );
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const vantage = state.map.vantagePoints!.find((vp) => vp.id === 3)!;
  const blue = spawnEntity(state, "soldier", 0, { x: vantage.x, y: vantage.y });
  const red = spawnEntity(state, "soldier", 1, {
    x: vantage.x + 1200,
    y: vantage.y,
  });
  blue.order = { type: "idle" };
  red.order = { type: "idle" };
  // Sight is computed during a step; compute it here so each side already
  // sees the other before the first assertion.
  revealVision(state);
  return { state, vantage, blue, red };
}

/** The issue's three views: authoritative, and what each player observes. */
function controlInAllViews(state: GameState, vantageId: number) {
  const views = [state, observe(state, 0), observe(state, 1)];
  return views.map((view) =>
    vantageOwner(
      view,
      view.map.vantagePoints!.find((vp) => vp.id === vantageId)!,
    ),
  );
}

const bonusFor = (view: GameState, unit: Entity) => {
  const seen = view.entities.find((e) => e.id === unit.id);
  return !!seen && hasVantageBonus(view, seen);
};

describe("camouflage and vantage control (#819)", () => {
  it("reproduces the issue's scenario through real commands and stays consistent", () => {
    const { state, vantage, blue, red } = contestedVantage();
    // Both sides aim an ambush at an empty area so nobody fires, as in the
    // issue's reproduction; combat would reveal the camouflage.
    submitCommand(state, {
      type: "set-ambush",
      playerId: 0,
      tick: state.tick,
      entityIds: [blue.id],
      center: tileCenter(6, 34),
    });
    submitCommand(state, {
      type: "set-ambush",
      playerId: 1,
      tick: state.tick,
      entityIds: [red.id],
      center: tileCenter(65, 13),
    });
    step(state);
    expect(controlInAllViews(state, vantage.id)).toEqual([null, null, null]);

    state.players[1].camouflage = 1;
    submitCommand(state, {
      type: "camouflage",
      playerId: 1,
      tick: state.tick,
      entityIds: [red.id],
    });
    step(state);
    // Red is hidden from blue, and stays hidden across these ticks.
    expect(observe(state, 0).entities.some((e) => e.id === red.id)).toBe(false);

    // Every view agrees: blue holds the point while the contester hides.
    expect(controlInAllViews(state, vantage.id)).toEqual([0, 0, 0]);
    expect(bonusFor(state, blue)).toBe(true);
    expect(bonusFor(observe(state, 0), blue)).toBe(true);
    expect(bonusFor(observe(state, 1), blue)).toBe(true);
  });

  it("contests again the moment the camouflage is revealed or runs out", () => {
    const { state, vantage, red } = contestedVantage();
    red.camouflagedUntil = state.tick + CAMOUFLAGE_TICKS;
    expect(controlInAllViews(state, vantage.id)).toEqual([0, 0, 0]);

    // Revealed (fired, was hit, or an enemy came close): contested in every
    // view, and the observed states show the same thing the combat rules use.
    red.camouflagedUntil = 0;
    expect(controlInAllViews(state, vantage.id)).toEqual([null, null, null]);

    // An expired timer is the same as no camouflage at all.
    red.camouflagedUntil = state.tick;
    expect(vantageOwner(state, vantage)).toBeNull();
  });

  it("does not let a lone hidden Sentinel hold a point for its owner", () => {
    const state = createGame(
      42,
      "verdant-divide",
      "skirmish",
      "normal",
      "standard",
      false,
      "disabled",
    );
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const vantage = state.map.vantagePoints!.find((vp) => vp.id === 3)!;
    const red = spawnEntity(state, "soldier", 1, vantage);
    red.order = { type: "idle" };
    revealVision(state);
    red.camouflagedUntil = state.tick + CAMOUFLAGE_TICKS;
    // Hiding on the point gives no control in any view...
    expect(controlInAllViews(state, vantage.id)).toEqual([null, null, null]);
    expect(hasVantageBonus(state, red)).toBe(false);
    // ...and stepping out of hiding takes it normally. Blue has no unit in
    // sight of the point, so blue's view keeps reporting nobody: that is
    // ordinary fog of war about an unseen enemy, not the #819 mismatch.
    red.camouflagedUntil = 0;
    expect(vantageOwner(state, vantage)).toBe(1);
    expect(controlInAllViews(state, vantage.id)).toEqual([1, null, 1]);
    expect(hasVantageBonus(state, red)).toBe(true);
  });
});
