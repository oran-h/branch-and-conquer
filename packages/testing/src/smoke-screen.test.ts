import { describe, expect, it } from "vitest";
import {
  SMOKE_SCREEN_COOLDOWN_TICKS,
  SMOKE_SCREEN_COST,
  SMOKE_SCREEN_TICKS,
} from "@bac/content";
import {
  headquarters,
  smokeActive,
  step,
  submitCommand,
  validateCommand,
} from "@bac/simulation";
import { OWNERS, other, smoke, smokeGame } from "./smoke-screen-helpers";

// Laying a Smoke Screen from the headquarters (#630).

const at = { x: 30, y: 20 };

describe("laying a Smoke Screen (#630)", () => {
  it.each(OWNERS)(
    "pays for a public cloud that lasts its time, then recharges (owner %i)",
    (owner) => {
      const state = smokeGame();
      const credits = state.players[owner].credits;
      expect(smoke(state, owner, at.x, at.y)).toEqual({ ok: true });
      step(state);
      expect(state.players[owner].credits).toBe(credits - SMOKE_SCREEN_COST);
      const [screen] = state.smokeScreens;
      expect(screen).toEqual({
        owner,
        tileX: at.x,
        tileY: at.y,
        startTick: state.tick - 1,
      });
      // The cloud lasts exactly its time.
      while (state.tick < screen!.startTick + SMOKE_SCREEN_TICKS - 1)
        step(state);
      expect(smokeActive(state, screen!)).toBe(true);
      step(state);
      expect(smokeActive(state, screen!)).toBe(false);
      // Recharging until the cooldown ends, then free again.
      expect(smoke(state, owner, at.x, at.y)).toEqual({
        ok: false,
        reason: "The Smoke Screen is recharging.",
      });
      while (state.tick < screen!.startTick + SMOKE_SCREEN_COOLDOWN_TICKS - 1)
        step(state);
      expect(smoke(state, owner, at.x, at.y).ok).toBe(false);
      step(state);
      expect(smoke(state, owner, at.x, at.y)).toEqual({ ok: true });
      step(state);
      expect(state.smokeScreens).toHaveLength(1);
      expect(state.smokeScreens[0]!.startTick).toBe(state.tick - 1);
    },
  );

  it.each(OWNERS)(
    "refuses unexplored or off-map ground, another's headquarters, a second queued one or too few credits (owner %i)",
    (owner) => {
      const state = smokeGame();
      const check = (
        tileX: number,
        tileY: number,
        hq = headquarters(state, owner)!.id,
      ) =>
        validateCommand(state, {
          type: "smoke-screen",
          playerId: owner,
          tick: state.tick,
          headquartersId: hq,
          tileX,
          tileY,
        });
      expect(check(-1, at.y).ok).toBe(false);
      expect(check(at.x, state.map.height).ok).toBe(false);
      expect(check(at.x, at.y, headquarters(state, other(owner))!.id).ok).toBe(
        false,
      );
      state.explored[owner].fill(0);
      expect(check(at.x, at.y)).toEqual({
        ok: false,
        reason: "Choose ground you have explored.",
      });
      state.explored[owner].fill(1);
      state.players[owner].credits = SMOKE_SCREEN_COST - 1;
      expect(check(at.x, at.y)).toEqual({
        ok: false,
        reason: "Not enough credits.",
      });
      state.players[owner].credits = 2000;
      expect(smoke(state, owner, at.x, at.y)).toEqual({ ok: true });
      expect(check(at.x + 4, at.y).ok).toBe(false);
    },
  );

  it("gives each side its own cooldown", () => {
    const state = smokeGame();
    expect(smoke(state, 0, at.x, at.y)).toEqual({ ok: true });
    expect(smoke(state, 1, at.x + 5, at.y)).toEqual({ ok: true });
    step(state);
    expect(state.smokeScreens.map((s) => s.owner).sort()).toEqual([0, 1]);
    expect(
      submitCommand(state, {
        type: "smoke-screen",
        playerId: 1,
        tick: state.tick,
        headquartersId: headquarters(state, 1)!.id,
        tileX: at.x,
        tileY: at.y,
      }).ok,
    ).toBe(false);
  });
});
