import { describe, expect, it } from "vitest";
import {
  CURTAIN_ENGAGED_FIGHTERS,
  CURTAIN_HQ_HEALTH_SHARE,
  CURTAIN_RECENT_TICKS,
  SkirmishOpponent,
  ironCurtainTactic,
} from "@bac/computer-ai";
import { IRON_CURTAIN_COST, tileCenter } from "@bac/content";
import { DIFFICULTIES, type GameState, type PlayerId } from "@bac/shared";
import {
  headquarters,
  observe,
  revealVision,
  step,
  submitCommand,
} from "@bac/simulation";
import { OWNERS, emptyCurtainGame, other, place } from "./iron-curtain-helpers";

// The computer opponent's Iron Curtain (#810): kept for an emergency, cast
// with the same legal command as the player, from what it can see.

/**
 * `count` Sentinels of `owner` in a tight group, each just shot by a visible
 * enemy Sentinel; `age` is how many ticks ago.
 */
function fight(owner: PlayerId, count: number, age = 0) {
  const state = emptyCurtainGame();
  state.tick = 400;
  const enemy = place(state, "soldier", other(owner), tileCenter(34, 20));
  const group = Array.from({ length: count }, (_, i) =>
    place(state, "soldier", owner, tileCenter(30 + (i % 2), 19 + (i >> 1))),
  );
  for (const unit of group) {
    unit.lastAttackerId = enemy.id;
    unit.lastAttackedTick = state.tick - age;
  }
  revealVision(state);
  return { state, group, enemy };
}

const decide = (state: GameState, owner: PlayerId) =>
  ironCurtainTactic(observe(state, owner), owner);

describe("the opponent's Iron Curtain (#810)", () => {
  it.each(OWNERS)(
    "casts on a big fight at every difficulty, covering the group, as a legal command (owner %i)",
    (owner) => {
      for (const difficulty of DIFFICULTIES) {
        const { state, group } = fight(owner, CURTAIN_ENGAGED_FIGHTERS + 1);
        state.difficulty = difficulty;
        const command = new SkirmishOpponent()
          .commands(state, owner)
          .find((c) => c.type === "iron-curtain");
        expect(command, difficulty).toBeDefined();
        expect(submitCommand(state, command!)).toEqual({ ok: true });
        step(state);
        const covered = group.filter((u) => u.ironCurtain).length;
        expect(covered).toBeGreaterThanOrEqual(CURTAIN_ENGAGED_FIGHTERS);
      }
    },
  );

  it.each(OWNERS)(
    "holds it for a smaller fight, or once the hits are old (owner %i)",
    (owner) => {
      expect(
        decide(fight(owner, CURTAIN_ENGAGED_FIGHTERS - 1).state, owner),
      ).toBeUndefined();
      const old = fight(owner, 6, CURTAIN_RECENT_TICKS + 1).state;
      expect(decide(old, owner)).toBeUndefined();
      const fresh = fight(owner, 6, CURTAIN_RECENT_TICKS).state;
      expect(decide(fresh, owner)?.type).toBe("iron-curtain");
    },
  );

  it.each(OWNERS)(
    "ignores hits from an attacker it cannot see (owner %i)",
    (owner) => {
      const { state, group, enemy } = fight(owner, 6);
      // Deep in the shroud on the far side of the map.
      enemy.x = state.map.width * 1000 - enemy.x;
      enemy.y = state.map.height * 1000 - enemy.y;
      state.explored[owner].fill(0);
      revealVision(state);
      expect(group.every((u) => u.lastAttackerId === enemy.id)).toBe(true);
      expect(decide(state, owner)).toBeUndefined();
    },
  );

  it.each(OWNERS)(
    "casts on its headquarters once it is hit at or below the threshold (owner %i)",
    (owner) => {
      const state = emptyCurtainGame();
      state.tick = 400;
      const hq = headquarters(state, owner)!;
      hq.lastAttackedTick = state.tick;
      hq.health = Math.floor(hq.maxHealth * CURTAIN_HQ_HEALTH_SHARE) + 1;
      expect(decide(state, owner)).toBeUndefined();
      hq.health = Math.floor(hq.maxHealth * CURTAIN_HQ_HEALTH_SHARE);
      const command = decide(state, owner)!;
      expect(command).toMatchObject({
        type: "iron-curtain",
        headquartersId: hq.id,
        tileX: Math.floor(hq.x / 1000),
        tileY: Math.floor(hq.y / 1000),
      });
      expect(submitCommand(state, command)).toEqual({ ok: true });
      step(state);
      expect(hq.ironCurtain).toBe(true);
    },
  );

  it.each(OWNERS)(
    "does not try while recharging or short of credits (owner %i)",
    (owner) => {
      const recharging = fight(owner, 6).state;
      recharging.ironCurtains.push({
        owner,
        tileX: 10,
        tileY: 10,
        startTick: recharging.tick - 1000,
      });
      expect(decide(recharging, owner)).toBeUndefined();
      const poor = fight(owner, 6).state;
      poor.players[owner].credits = IRON_CURTAIN_COST - 1;
      expect(decide(poor, owner)).toBeUndefined();
    },
  );
});
