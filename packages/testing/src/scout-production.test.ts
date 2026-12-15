import { describe, expect, it } from "vitest";
import { DEFINITIONS } from "@bac/content";
import { createGame, headquarters, step, submitCommand } from "@bac/simulation";
import { advance } from "./index";

describe("Scout production", () => {
  it.each([0, 1] as const)(
    "reserves one Scout across pending orders and the queue for player %i",
    (playerId) => {
      const state = createGame();
      for (const player of state.players)
        player.credits = 2 * DEFINITIONS.scout.cost;
      const hq = headquarters(state, playerId)!;
      const other = headquarters(state, playerId === 0 ? 1 : 0)!;
      const credits = state.players[playerId].credits;
      const command = {
        type: "produce",
        kind: "scout",
        playerId,
        headquartersId: hq.id,
        tick: state.tick,
      } as const;

      expect(submitCommand(state, command).ok).toBe(true);
      expect(submitCommand(state, command).ok).toBe(false);
      expect(state.players[playerId].credits).toBe(credits);
      expect(
        submitCommand(state, {
          ...command,
          playerId: other.owner,
          headquartersId: other.id,
        }).ok,
      ).toBe(true);
      step(state);
      expect(hq.queue.map((item) => item.kind)).toEqual(["scout"]);
      expect(other.queue.map((item) => item.kind)).toEqual(["scout"]);
      expect(state.players[playerId].credits).toBe(
        credits - DEFINITIONS.scout.cost,
      );
      expect(submitCommand(state, { ...command, tick: state.tick }).ok).toBe(
        false,
      );
      expect(
        submitCommand(state, {
          type: "cancel",
          playerId,
          headquartersId: hq.id,
          productionId: hq.queue[0]!.id,
          tick: state.tick,
        }).ok,
      ).toBe(true);
      step(state);
      expect(hq.queue).toHaveLength(0);
      expect(submitCommand(state, { ...command, tick: state.tick }).ok).toBe(
        true,
      );
    },
  );

  it("blocks duplicates after deployment and allows replacement after a loss", () => {
    const state = createGame();
    state.players[0].credits = 2 * DEFINITIONS.scout.cost;
    const hq = headquarters(state, 0)!;
    const command = {
      type: "produce",
      kind: "scout",
      playerId: 0,
      headquartersId: hq.id,
      tick: state.tick,
    } as const;
    expect(submitCommand(state, command).ok).toBe(true);
    advance(state, DEFINITIONS.scout.buildTicks + 1);
    expect(hq.queue).toHaveLength(0);
    const scout = state.entities.find((unit) => unit.kind === "scout")!;
    expect(scout.owner).toBe(0);
    expect(submitCommand(state, { ...command, tick: state.tick }).ok).toBe(
      false,
    );
    scout.health = 0;
    step(state);
    expect(submitCommand(state, { ...command, tick: state.tick }).ok).toBe(
      true,
    );
  });
});
