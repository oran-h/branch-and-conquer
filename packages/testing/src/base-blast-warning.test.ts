import { describe, expect, it } from "vitest";
import { BASE_BLAST_CHARGE_TICKS } from "@bac/content";
import { createGame, headquarters, step, submitCommand } from "@bac/simulation";
import type { GameState, PlayerId } from "@bac/shared";
import {
  baseBlastWarning,
  secondsUntilBaseBlast,
} from "../../../apps/web/src/ui/base-blast-warning";

function start(state: GameState, playerId: PlayerId) {
  const hq = headquarters(state, playerId)!;
  expect(
    submitCommand(state, {
      type: "base-blast",
      playerId,
      tick: state.tick,
      headquartersId: hq.id,
    }).ok,
  ).toBe(true);
  step(state);
}

describe("the Base Blast warning text", () => {
  it("is empty while no blast charges", () => {
    expect(baseBlastWarning(createGame())).toBe("");
  });

  it("counts whole seconds down to 1 and disappears when it goes off", () => {
    const state = createGame();
    start(state, 0);
    const startTick = state.baseBlasts[0]!.startTick;
    const seen: number[] = [];
    while (state.baseBlasts.length && baseBlastWarning(state)) {
      const seconds = secondsUntilBaseBlast(state, startTick);
      if (seen.at(-1) !== seconds) seen.push(seconds);
      step(state);
    }
    expect(seen).toEqual([4, 3, 2, 1]);
    expect(state.tick).toBe(startTick + BASE_BLAST_CHARGE_TICKS);
    expect(state.events.some((e) => e.type === "base-blast")).toBe(true);
  });

  it("names the viewer's own blast and an enemy one differently, own first", () => {
    const state = createGame();
    start(state, 1);
    expect(baseBlastWarning(state)).toBe(
      "Enemy Base Blast in 4 s: leave the zone, 6.5 tiles around its headquarters.",
    );
    start(state, 0);
    expect(baseBlastWarning(state)).toMatch(
      /^Your Base Blast in 4 s: units above ground within 6.5 tiles of your headquarters are hit, yours too\. Enemy Base Blast in 4 s/,
    );
  });
});
