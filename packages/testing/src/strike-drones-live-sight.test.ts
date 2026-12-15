/**
 * The scenarios of strike-drones.test.ts that differ with live sight (#358),
 * every game created with it on (`createLiveGame`); strike-drones.test.ts
 * keeps the permanent shroud's, unchanged. The ones live sight does not
 * change run there only.
 */
import { describe, expect, it } from "vitest";
import { DRONE_MAX_STOCK, tileCenter } from "@bac/content";
import { TILE } from "@bac/shared";
import type { Entity, GameState, PlayerId, UnitKind } from "@bac/shared";
import {
  headquarters,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { SkirmishOpponent } from "@bac/computer-ai";
import { FIRST_DRONE_TICK } from "../../computer-ai/src/drone-target";
import { HIDDEN_SOURCE, observe } from "@bac/simulation";
import { createLiveGame } from "./explore";

// Strike drones (#159): a renewable stock launched from the headquarters at
// a tile, exploding there for heavy, local damage. Headquarters are immune,
// friendly fire is on, and rifles in range shoot drones down in flight.

/**
 * The battlefield with only the two headquarters, already scouted by both
 * sides: drones may only be aimed at explored ground, and these scenarios
 * are about the blast, flight and interception, not about fog.
 */
function battlefield(): GameState {
  const state = createLiveGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  scout(state, 0);
  scout(state, 1);
  return state;
}

/** Marks every tile explored for `owner`. */
function scout(state: GameState, owner: PlayerId): void {
  state.explored[owner].fill(1);
}

function launch(
  state: GameState,
  tileX: number,
  tileY: number,
  owner: PlayerId = 0,
) {
  return {
    type: "launch-drone" as const,
    tick: state.tick,
    playerId: owner,
    headquartersId: headquarters(state, owner)!.id,
    tileX,
    tileY,
  };
}

function place(
  state: GameState,
  kind: UnitKind | "turret",
  owner: PlayerId,
  tileX: number,
  tileY: number,
): Entity {
  const entity = spawnEntity(state, kind, owner, tileCenter(tileX, tileY));
  entity.order = { type: "idle" };
  return entity;
}

/**
 * An open stretch east of the blue headquarters on the current map: the
 * target used by the flight, interception and counterplay scenarios.
 */
const OPEN_TARGET = { x: 30, y: 37 };

/** The tile `share` of the way along `owner`'s flight to a target tile. */
function alongFlight(
  state: GameState,
  owner: PlayerId,
  target: { x: number; y: number },
  share: number,
): { x: number; y: number } {
  const hq = headquarters(state, owner)!;
  const to = tileCenter(target.x, target.y);
  return {
    x: Math.floor((hq.x + (to.x - hq.x) * share) / 1000),
    y: Math.floor((hq.y + (to.y - hq.y) * share) / 1000),
  };
}

/** Steps until no drone is in flight (or `limit` ticks pass). */
function untilLanded(state: GameState, limit = 400): number {
  let ticks = 0;
  do {
    step(state);
    ticks++;
  } while (state.drones.length && ticks < limit);
  return ticks;
}

describe("the opponent's drone strategy, with live sight", () => {
  const ai = new SkirmishOpponent();
  /** The opponent's launch this decision, if any. */
  const decision = (state: GameState) =>
    ai.commands(state, 1).find((c) => c.type === "launch-drone");
  /** A battlefield past the opening, the opponent holding `stock` drones. */
  function midgame(stock = 1): GameState {
    const state = battlefield();
    state.tick = FIRST_DRONE_TICK;
    state.players[1].drones = stock;
    // It has scouted the whole field and sees it now; the fog case is
    // tested on its own.
    state.explored[1].fill(1);
    state.visible[1].fill(1);
    return state;
  }

  it("never aims at enemies on ground it has not explored", () => {
    const state = midgame(DRONE_MAX_STOCK);
    state.explored[1].fill(0);
    state.visible[1].fill(0);
    for (const y of [12, 13, 14]) place(state, "soldier", 0, 24, y);
    place(state, "turret", 0, 12, 20);
    expect(decision(state)).toBeUndefined();
  });
});

describe("strike drones under fog of war, with live sight", () => {
  it("the other side sees an enemy drone only over or aimed at ground in sight, with no stock or hidden headquarters id", () => {
    const state = battlefield();
    // A target in the middle, out of sight of the red base; red's
    // exploration is cleared after the tick's vision, so red has seen none.
    submitCommand(state, launch(state, 20, 13));
    expect(state.drones.length + state.commands.length).toBe(1);
    step(state);
    state.explored[1].fill(0);
    state.visible[1].fill(0);
    const drone = state.drones[0]!;
    // Nothing of it reaches red while both the drone and its target are in
    // red's shroud, and blue's stock is private either way.
    expect(observe(state, 1).drones).toEqual([]);
    expect(observe(state, 1).players[0].drones).toBe(0);
    expect(observe(state, 0).drones).toHaveLength(1);
    // Red sees the target tile (#358): the drone and its marker appear, but
    // the unobserved blue headquarters is not named.
    state.visible[1][13 * state.map.width + 20] = 1;
    const seen = observe(state, 1).drones;
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ id: drone.id, tileX: 20, tileY: 13 });
    expect(seen[0]!.headquartersId).toBe(HIDDEN_SOURCE);
    // Once red can see the blue headquarters, its id is no secret.
    const blueHq = headquarters(state, 0)!;
    state.visible[1][
      Math.floor(blueHq.y / 1000) * state.map.width +
        Math.floor(blueHq.x / 1000)
    ] = 1;
    expect(observe(state, 1).drones[0]!.headquartersId).toBe(blueHq.id);
  });

  it("a drone in flight sees the ground under it only while it is there (#358)", () => {
    const state = battlefield();
    const index = (x: number, y: number) => y * state.map.width + x;
    const target = { x: 30, y: 13 };
    const middle = alongFlight(state, 0, target, 0.5);
    step(state);
    expect(state.visible[0][index(middle.x, middle.y)]).toBe(0);
    expect(submitCommand(state, launch(state, target.x, target.y))).toEqual({
      ok: true,
    });
    let overhead = false;
    for (let i = 0; i < 400 && !overhead; i++) {
      step(state);
      const drone = state.drones[0];
      overhead =
        !!drone &&
        Math.floor(drone.x / TILE) === middle.x &&
        Math.floor(drone.y / TILE) === middle.y;
    }
    expect(overhead).toBe(true);
    expect(state.visible[0][index(middle.x, middle.y)]).toBe(1);
    // Red's sight is its own: the blue drone shows red nothing.
    expect(state.visible[1][index(middle.x, middle.y)]).toBe(0);
    untilLanded(state);
    step(state);
    // Gone from sight once it has flown on, but explored for good.
    expect(state.visible[0][index(middle.x, middle.y)]).toBe(0);
    expect(state.explored[0][index(middle.x, middle.y)]).toBe(1);
  });

  it("only a side that sees the drone's tile can shoot it down", () => {
    const run = (blind: boolean) => {
      const state = battlefield();
      const middle = alongFlight(state, 0, OPEN_TARGET, 0.5);
      place(state, "turret", 1, middle.x, middle.y - 1);
      place(state, "turret", 1, middle.x, middle.y + 1);
      submitCommand(state, launch(state, OPEN_TARGET.x, OPEN_TARGET.y));
      for (let i = 0; i < 400 && (i === 0 || state.drones.length); i++) {
        // A blind defender: red's sight is cleared before each tick (#358),
        // so its turrets never observe the drone when it is their turn.
        if (blind) state.visible[1].fill(0);
        step(state);
      }
      return state.events.some((e) => e.type === "drone-down");
    };
    expect(run(false)).toBe(true);
    expect(run(true)).toBe(false);
  });
});
