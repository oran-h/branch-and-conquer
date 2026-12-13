import { describe, expect, it } from "vitest";
import { airstrikeDuration, tileCenter } from "@bac/content";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import { headquarters, step, submitCommand } from "@bac/simulation";
import { splashShot } from "../../simulation/src/systems/splash";
import {
  OWNERS,
  emptyCurtainGame,
  hurt,
  other,
  place,
  run,
} from "./iron-curtain-helpers";

// Every kind of damage stops at an Iron Curtain (#810), while an unprotected
// unit beside it is still hit. The flag is set directly here: how it is cast
// is covered in iron-curtain-protection.test.ts.

const protect = (...entities: Entity[]) => {
  for (const entity of entities) entity.ironCurtain = true;
};

/** Two Sentinels of `owner` side by side; only the first is protected. */
function pair(state: GameState, owner: PlayerId, tileX = 30, tileY = 20) {
  const shielded = place(state, "soldier", owner, tileCenter(tileX, tileY));
  const exposed = place(state, "soldier", owner, tileCenter(tileX + 1, tileY));
  protect(shielded);
  return { shielded, exposed };
}

describe("Iron Curtain against each damage source (#810)", () => {
  it.each(OWNERS)("splash from a shell (owner %i)", (owner) => {
    const state = emptyCurtainGame();
    const { shielded, exposed } = pair(state, owner);
    const gunner = place(state, "artillery", other(owner), tileCenter(30, 26));
    splashShot(
      state,
      gunner,
      { x: (shielded.x + exposed.x) / 2, y: shielded.y },
      {
        radius: 1500,
        reach: "body",
        primary: "included",
        percent: 100,
      },
    );
    expect(hurt(shielded)).toBe(false);
    expect(hurt(exposed)).toBe(true);
  });

  it.each(OWNERS)("an enemy airstrike (owner %i)", (owner) => {
    const state = emptyCurtainGame();
    const { shielded, exposed } = pair(state, owner, 9, 10);
    expect(
      submitCommand(state, {
        type: "airstrike",
        playerId: other(owner),
        tick: state.tick,
        headquartersId: headquarters(state, other(owner))!.id,
        tileX: 9,
        tileY: 10,
      }).ok,
    ).toBe(true);
    run(state, airstrikeDuration(state.map.width) + 1);
    expect(state.airstrikes).toEqual([]);
    expect(hurt(shielded)).toBe(false);
    expect(hurt(exposed)).toBe(true);
  });

  it.each(OWNERS)(
    "an enemy mine, which still goes off harmlessly (owner %i)",
    (owner) => {
      const state = emptyCurtainGame();
      const { shielded, exposed } = pair(state, owner);
      state.mines.push({ owner: other(owner), tileX: 30, tileY: 20 });
      step(state);
      expect(state.mines).toEqual([]);
      expect(hurt(shielded)).toBe(false);
      state.mines.push({ owner: other(owner), tileX: 31, tileY: 20 });
      step(state);
      expect(hurt(exposed)).toBe(true);
    },
  );

  it.each(OWNERS)(
    "a Flame Trooper's fire, which does not catch (owner %i)",
    (owner) => {
      const state = emptyCurtainGame();
      const { shielded, exposed } = pair(state, owner);
      const flamer = place(state, "flame-trooper", other(owner), {
        x: shielded.x,
        y: shielded.y + 1500,
      });
      flamer.order = { type: "attack", targetId: shielded.id };
      exposed.x = shielded.x + 400;
      exposed.weapon!.nextAttack = shielded.weapon!.nextAttack = 1_000_000;
      run(state, 30);
      expect(hurt(shielded)).toBe(false);
      expect(shielded.burn).toBeUndefined();
      expect(hurt(exposed)).toBe(true);
      expect(exposed.burn).toBeDefined();
    },
  );
});

/** Open, level ground around tile (20, 20) and its mirror, as in crushing.test.ts. */
function crushGame(owner: PlayerId) {
  const state = emptyCurtainGame();
  const { width, height } = state.map;
  for (let y = 14; y <= 28; y++)
    for (let x = 14; x <= 35; x++)
      for (const i of [
        y * width + x,
        (height - 1 - y) * width + width - 1 - x,
      ]) {
        state.map.terrain[i] = 0;
        state.map.elevation![i] = 1;
      }
  const tank = place(state, "tank", other(owner), tileCenter(20, 20));
  const victim = place(state, "soldier", owner, {
    x: tank.x + 500,
    y: tank.y,
  });
  for (const e of [tank, victim]) {
    if (other(owner) === 1) {
      e.x = width * 1000 - e.x;
      e.y = height * 1000 - e.y;
    }
    e.order = { type: "hold-position" };
    e.weapon!.nextAttack = 1000;
  }
  const direction = other(owner) === 0 ? 1 : -1;
  expect(
    submitCommand(state, {
      type: "move",
      playerId: tank.owner,
      tick: state.tick,
      entityIds: [tank.id],
      destination: { x: tank.x + direction * 4000, y: tank.y },
    }).ok,
  ).toBe(true);
  return { state, victim };
}

describe("Iron Curtain against a Tank's tracks (#810)", () => {
  it.each(OWNERS)(
    "a Tank cannot crush protected infantry, only unprotected (owner %i)",
    (owner) => {
      for (const shielded of [true, false]) {
        const { state, victim } = crushGame(owner);
        if (shielded) protect(victim);
        step(state);
        const crushed = state.events.some((e) => e.type === "crushed");
        expect(crushed).toBe(!shielded);
        expect(victim.health > 0).toBe(shielded);
      }
    },
  );
});
