import { describe, expect, it } from "vitest";
import { createGame, headquarters, step, submitCommand } from "@bac/simulation";
import { SkirmishOpponent } from "@bac/computer-ai";
import type { GameState } from "@bac/shared";
import {
  ECONOMY_GAP_RATIO,
  LOSSES_RATIO,
  matchTip,
  UNSPENT_CREDITS_MIN,
} from "../../../apps/web/src/ui/match-tip";
import { advance } from "./index";
import { fmt, outProduced } from "./match-tip-fixtures";

// Outcome scenarios: a bounded stretch of real play with legal commands, then
// a staged end (Blue's headquarters set to zero health), so they stay short
// enough for the unit deadline without whole matches (#528). The rule and
// threshold cases stay in match-tip.test.ts.

/** Staged defeat: the next step removes Blue's headquarters and ends the match. */
function stageDefeat(state: GameState): void {
  headquarters(state, 0)!.health = 0;
  step(state);
}

/**
 * Blue follows a fixed plan with legal commands against the skirmish
 * opponent for `ticks` ticks, then loses its headquarters (staged): first
 * `harvesters` extra Harvesters, then a Sentinel whenever one can be paid
 * for. With `attackEvery`, every Sentinel is sent to attack-move onto Red's
 * headquarters at that interval.
 */
function scriptedMatch(
  harvesters: number,
  ticks: number,
  attackEvery?: number,
): GameState {
  const state = createGame();
  const opponent = new SkirmishOpponent();
  const blueHq = headquarters(state, 0)!.id;
  const redHq = headquarters(state, 1)!;
  const target = { x: redHq.x, y: redHq.y };
  let ordered = 0;
  while (state.outcome === "playing" && state.tick < ticks) {
    if (state.tick % 20 === 0) {
      const kind = ordered < harvesters ? "harvester" : "soldier";
      const result = submitCommand(state, {
        type: "produce",
        playerId: 0,
        kind,
        headquartersId: blueHq,
        tick: state.tick,
      });
      if (result.ok && kind === "harvester") ordered++;
    }
    if (attackEvery && state.tick % attackEvery === 0) {
      const ids = state.entities
        .filter((e) => e.owner === 0 && e.kind === "soldier")
        .map((e) => e.id);
      if (ids.length)
        submitCommand(state, {
          type: "attack-move",
          playerId: 0,
          entityIds: ids,
          destination: target,
          tick: state.tick,
        });
    }
    for (const command of opponent.commands(state, 1))
      submitCommand(state, command);
    step(state);
  }
  stageDefeat(state);
  return state;
}

describe("match tip after a bounded match and a staged end", () => {
  it("economy loss: one Harvester against Red's economy", () => {
    // Blue spends every credit on Sentinels and never adds a Harvester, for
    // 1,800 ticks (90 seconds).
    const state = scriptedMatch(0, 1800);
    expect(state.outcome).toBe("red");
    const [you, red] = state.players;
    // Guard the fixture: production and spending kept up, income did not.
    expect(outProduced(you, red)).toBe(false);
    expect(you.credits).toBeLessThan(UNSPENT_CREDITS_MIN);
    expect(red.gathered).toBeGreaterThanOrEqual(
      ECONOMY_GAP_RATIO * you.gathered,
    );
    expect(matchTip(state)).toEqual({
      rule: "economy-gap",
      text: `Next match, train extra Harvesters early: Red gathered ${fmt(red.gathered)} credits to your ${fmt(you.gathered)}.`,
    });
  });

  it("army loss: Sentinels sent piecemeal into Red's base", () => {
    // Blue matches Red's economy, then sends its Sentinels to the front every
    // 100 ticks (5 seconds), so they arrive in small groups, for 3,000 ticks.
    const state = scriptedMatch(2, 3000, 100);
    expect(state.outcome).toBe("red");
    const [you, red] = state.players;
    // Guard the fixture: a banked reserve, but no production or income gap.
    expect(you.credits).toBeGreaterThanOrEqual(UNSPENT_CREDITS_MIN);
    expect(outProduced(you, red)).toBe(false);
    expect(red.gathered).toBeLessThan(ECONOMY_GAP_RATIO * you.gathered);
    expect(you.lost).toBeGreaterThanOrEqual(LOSSES_RATIO * red.lost);
    expect(matchTip(state)).toEqual({
      rule: "losses",
      text: `Next match, attack in groups and pull damaged units back: you lost ${fmt(you.lost)} units and buildings to Red's ${fmt(red.lost)}.`,
    });
  });

  it("idle defeat: Blue banks credits while Red out-produces it", () => {
    const state = createGame();
    advance(state, 1800, [1]);
    stageDefeat(state);
    expect(state.outcome).toBe("red");
    const [you, red] = state.players;
    expect(you.credits).toBeGreaterThanOrEqual(UNSPENT_CREDITS_MIN);
    expect(outProduced(you, red)).toBe(true);
    // Idle Blue never produces, so the tip names that in words.
    expect(you.produced).toBe(0);
    expect(matchTip(state)).toEqual({
      rule: "unspent-credits",
      text: `Next match, turn banked credits into units: you ended with ${fmt(you.credits)} credits while Red produced ${fmt(red.produced)} units and you produced none.`,
    });
  });
});
