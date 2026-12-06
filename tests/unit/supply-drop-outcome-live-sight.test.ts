/**
 * The crate message where live sight (#358) changes it, every game created
 * with it on (`createLiveGame`): Red is named only while Blue sees the
 * crate's tile. The outcome reducer has no sight-mode input, so its tests
 * stay in supply-drop-outcome.test.ts only (#551/#561).
 */
import { describe, expect, it } from "vitest";
import { SUPPLY_DROP } from "../../packages/content/src/index";
import {
  isVisible,
  observe,
  supplyDropSite,
} from "../../packages/simulation/src/index";
import { supplyOutcomeText } from "../../apps/web/src/game/supply-drop-outcome";
import { createLiveGame } from "../../packages/testing/src/explore";

const LAND = SUPPLY_DROP.firstLandTick;
const EXPIRY = LAND + SUPPLY_DROP.lifetimeTicks;

/**
 * The message for an outcome, from Blue's observation (fog of war, #103):
 * Blue's own capture names the reward; Red's capture names Red only if Blue
 * sees the crate's tile (#358), otherwise the crate was just "claimed".
 * Expected API: `supplyOutcomeText(outcome, observed)` in
 * `apps/web/src/game/supply-drop-outcome.ts`, where `observed` is
 * `observe(state, 0)`.
 */
describe("supplyOutcomeText, with live sight", () => {
  const site = supplyDropSite(7, 0);
  const captured = (owner: 0 | 1) =>
    ({ kind: "captured", owner, tick: LAND + 150, ...site }) as const;

  it("names Red only when Blue sees the crate's tile", () => {
    const state = createLiveGame(7);
    const tile = site.tileY * state.map.width + site.tileX;
    expect(isVisible(state, 0, site.tileX, site.tileY)).toBe(false);
    expect(supplyOutcomeText(captured(1), observe(state, 0))).toBe(
      "Supply crate claimed",
    );
    // Explored alone is not enough any more.
    state.explored[0][tile] = 1;
    expect(supplyOutcomeText(captured(1), observe(state, 0))).toBe(
      "Supply crate claimed",
    );
    state.visible[0][tile] = 1;
    expect(supplyOutcomeText(captured(1), observe(state, 0))).toBe(
      "Red captured the supply crate",
    );
  });

  it("reports Blue's own capture and expiry whatever Blue sees", () => {
    const state = createLiveGame(7);
    expect(supplyOutcomeText(captured(0), observe(state, 0))).toBe(
      `Supply captured: +${SUPPLY_DROP.reward}`,
    );
    expect(
      supplyOutcomeText(
        { kind: "expired", tick: EXPIRY + 1 },
        observe(state, 0),
      ),
    ).toBe("Supply crate expired");
    state.visible[0][site.tileY * state.map.width + site.tileX] = 1;
    expect(supplyOutcomeText(captured(0), observe(state, 0))).toBe(
      `Supply captured: +${SUPPLY_DROP.reward}`,
    );
  });
});
