import { describe, expect, it } from "vitest";
import {
  IRON_CURTAIN_COOLDOWN_TICKS,
  IRON_CURTAIN_COST,
  IRON_CURTAIN_TICKS,
} from "@bac/content";
import {
  availableCredits,
  headquarters,
  ironCurtainActive,
  step,
  validateCommand,
} from "@bac/simulation";
import { OWNERS, curtain, curtainGame, other } from "./iron-curtain-helpers";

// Casting an Iron Curtain from the headquarters (#810).

const at = { x: 30, y: 20 };

describe("casting an Iron Curtain (#810)", () => {
  it.each(OWNERS)(
    "pays for a curtain that lasts its time, then recharges (owner %i)",
    (owner) => {
      const state = curtainGame();
      const credits = state.players[owner].credits;
      expect(curtain(state, owner, at.x, at.y)).toEqual({ ok: true });
      // The queued cast already holds its credits back.
      expect(availableCredits(state, owner)).toBe(credits - IRON_CURTAIN_COST);
      step(state);
      expect(state.players[owner].credits).toBe(credits - IRON_CURTAIN_COST);
      const [cast] = state.ironCurtains;
      expect(cast).toEqual({
        owner,
        tileX: at.x,
        tileY: at.y,
        startTick: state.tick - 1,
      });
      // It protects for exactly its time.
      while (state.tick < cast!.startTick + IRON_CURTAIN_TICKS - 1) step(state);
      expect(ironCurtainActive(state, cast!)).toBe(true);
      step(state);
      expect(ironCurtainActive(state, cast!)).toBe(false);
      // Recharging until the cooldown ends, then free again.
      expect(curtain(state, owner, at.x, at.y)).toEqual({
        ok: false,
        reason: "The Iron Curtain is recharging.",
      });
      while (state.tick < cast!.startTick + IRON_CURTAIN_COOLDOWN_TICKS - 1)
        step(state);
      expect(curtain(state, owner, at.x, at.y).ok).toBe(false);
      step(state);
      expect(curtain(state, owner, at.x, at.y)).toEqual({ ok: true });
      step(state);
      expect(state.ironCurtains).toHaveLength(1);
      expect(state.ironCurtains[0]!.startTick).toBe(state.tick - 1);
    },
  );

  it.each(OWNERS)(
    "refuses unexplored or off-map ground, another's headquarters, a second queued one or too few credits (owner %i)",
    (owner) => {
      const state = curtainGame();
      const check = (
        tileX: number,
        tileY: number,
        hq = headquarters(state, owner)!.id,
      ) =>
        validateCommand(state, {
          type: "iron-curtain",
          playerId: owner,
          tick: state.tick,
          headquartersId: hq,
          tileX,
          tileY,
        });
      expect(check(-1, at.y).ok).toBe(false);
      expect(check(at.x, state.map.height).ok).toBe(false);
      expect(check(at.x, at.y, headquarters(state, other(owner))!.id)).toEqual({
        ok: false,
        reason: "Select your headquarters.",
      });
      state.explored[owner].fill(0);
      expect(check(at.x, at.y)).toEqual({
        ok: false,
        reason: "Choose ground you have explored.",
      });
      state.explored[owner].fill(1);
      state.players[owner].credits = IRON_CURTAIN_COST - 1;
      expect(check(at.x, at.y)).toEqual({
        ok: false,
        reason: "Not enough credits.",
      });
      state.players[owner].credits = 2000;
      expect(curtain(state, owner, at.x, at.y)).toEqual({ ok: true });
      expect(check(at.x + 4, at.y)).toEqual({
        ok: false,
        reason: "The Iron Curtain is recharging.",
      });
    },
  );

  it("does not cast, or charge, when the credits are spent before it runs", () => {
    const state = curtainGame();
    expect(curtain(state, 0, at.x, at.y)).toEqual({ ok: true });
    state.players[0].credits = IRON_CURTAIN_COST - 1;
    step(state);
    expect(state.ironCurtains).toEqual([]);
    expect(state.players[0].credits).toBe(IRON_CURTAIN_COST - 1);
  });

  it("gives each side its own cooldown", () => {
    const state = curtainGame();
    expect(curtain(state, 0, at.x, at.y)).toEqual({ ok: true });
    expect(curtain(state, 1, at.x + 5, at.y)).toEqual({ ok: true });
    step(state);
    expect(state.ironCurtains.map((c) => c.owner).sort()).toEqual([0, 1]);
    expect(curtain(state, 1, at.x, at.y).ok).toBe(false);
  });
});
