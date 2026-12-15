import { describe, expect, it } from "vitest";
import {
  FREEZE_FLIGHT_TICKS,
  IRON_CURTAIN_COST,
  tileCenter,
} from "@bac/content";
import {
  createGame,
  ironCurtainTicksLeft,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import { advance } from "./index";

// The Iron Curtain's contract (#810): a covered unit or building takes no
// damage and cannot be taken over (capture), while pins, freezes and mine
// detonations deliberately still hold. The Thief (#830) landed the same
// day and was never reconciled with it: it robbed a protected Refinery
// (#862), although the manual groups the curtain with takeovers ("an
// Engineer or the border waits until the curtain ends").

/** Flat, fully explored Copper Spring with only the headquarters. */
function field(): GameState {
  const state = createGame(2026, "copper-spring");
  state.map.terrain.fill(0);
  state.map.elevation!.fill(0);
  state.map.vantagePoints = [];
  state.map.deposits = [];
  state.explored.forEach((tiles) => tiles.fill(1));
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

/** Casts a real iron-curtain command for `owner` on (tileX, tileY). */
function cast(
  state: GameState,
  owner: PlayerId,
  tileX: number,
  tileY: number,
): void {
  const hq = state.entities.find(
    (e) => e.kind === "headquarters" && e.owner === owner,
  )!;
  state.players[owner].credits += IRON_CURTAIN_COST;
  expect(
    submitCommand(state, {
      type: "iron-curtain",
      playerId: owner,
      tick: state.tick,
      headquartersId: hq.id,
      tileX,
      tileY,
    }),
  ).toEqual({ ok: true });
  step(state);
  expect(ironCurtainTicksLeft(state, owner)).toBeGreaterThan(0);
}

function unit(
  state: GameState,
  kind: Parameters<typeof spawnEntity>[1],
  owner: PlayerId,
  x: number,
  y: number,
): Entity {
  const entity = spawnEntity(state, kind, owner, tileCenter(x, y));
  entity.order = { type: "idle" };
  return entity;
}

describe("the Iron Curtain against the Thief (#862)", () => {
  function heist() {
    const state = field();
    const refinery = spawnEntity(state, "refinery", 1, tileCenter(20, 20));
    refinery.construction = 0;
    state.players[1].credits = 1000;
    state.players[0].credits = 1000;
    const thief = unit(state, "thief", 0, 24, 20);
    return { state, refinery, thief };
  }

  const infiltrate = (state: GameState, thief: Entity, refinery: Entity) =>
    submitCommand(state, {
      type: "infiltrate",
      playerId: 0,
      tick: state.tick,
      entityIds: [thief.id],
      refineryId: refinery.id,
    });

  it("refuses a new infiltrate order on a protected Refinery", () => {
    const { state, refinery, thief } = heist();
    cast(state, 1, 20, 20);
    expect(refinery.ironCurtain).toBe(true);
    expect(infiltrate(state, thief, refinery)).toEqual({
      ok: false,
      reason: "The Iron Curtain protects it.",
    });
  });

  it("makes a Thief already underway wait out the curtain, then steal", () => {
    const { state, refinery, thief } = heist();
    expect(infiltrate(state, thief, refinery)).toEqual({ ok: true });
    step(state);
    cast(state, 1, 20, 20);
    // The whole curtain passes: the thief stands beside the Refinery and
    // takes nothing while the protection lasts.
    while (ironCurtainTicksLeft(state, 1) > 0) {
      step(state);
      expect(state.players[1].credits).toBe(1000);
    }
    expect(state.entities.some((e) => e.id === thief.id)).toBe(true);
    // The curtain is down: the wait ends in an ordinary steal.
    advance(state, 20);
    expect(state.players[1].credits).toBe(600);
    expect(state.players[0].credits).toBe(1400);
    expect(state.entities.some((e) => e.id === thief.id)).toBe(false);
  });
});

describe("what deliberately pierces the curtain stays pinned down", () => {
  // The Field manual's #810 wording is explicit: "pins and freezes still
  // hold". They are the designed counterplay to a protected push, so this
  // PR must not broaden the immunity incidentally (#865, #864).
  it("Freeze Shot still pins a protected unit, dealing no damage", () => {
    const state = field();
    const cryo = unit(state, "cryo-trooper", 1, 21, 15);
    const target = unit(state, "soldier", 0, 20, 15);
    cast(state, 0, 20, 15);
    expect(target.ironCurtain).toBe(true);
    expect(
      submitCommand(state, {
        type: "freeze-shot",
        playerId: 1,
        tick: state.tick,
        trooperId: cryo.id,
        targetId: target.id,
      }),
    ).toEqual({ ok: true });
    advance(state, FREEZE_FLIGHT_TICKS + 2);
    expect((target.frozenUntil ?? 0) > state.tick).toBe(true);
    expect(target.health).toBe(target.maxHealth);
    expect(ironCurtainTicksLeft(state, 0)).toBeGreaterThan(0);
  });
});
