import { describe, expect, it } from "vitest";
import {
  createGame,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
} from "@bac/simulation";
import { DEFINITIONS, tileCenter } from "@bac/content";
import { TILE, type GameState, type PlayerId } from "@bac/shared";
import { advance } from "./index";

function setup(owner: PlayerId = 0) {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const hq = headquarters(state, owner)!;
  const { tileX, tileY } = tileOf(hq);
  const sign = owner === 0 ? 1 : -1;
  const position = (forward: number, down: number) =>
    tileCenter(tileX + sign * forward, tileY + sign * down);
  const terrain = (forward: number, down: number, blocked: boolean) => {
    state.map.terrain[
      (tileY + sign * down) * state.map.width + tileX + sign * forward
    ] = Number(blocked);
  };
  const ringTerrain = (blocked: boolean) => {
    for (let x = -4; x <= 4; x++)
      for (let y = -4; y <= 4; y++)
        if (Math.max(Math.abs(x), Math.abs(y)) >= 2) terrain(x, y, blocked);
  };
  const order = () => {
    expect(
      submitCommand(state, {
        type: "produce",
        tick: state.tick,
        playerId: owner,
        headquartersId: hq.id,
        kind: "soldier",
      }).ok,
    ).toBe(true);
  };
  return { state, hq, position, terrain, ringTerrain, order };
}

function produced(state: GameState) {
  return state.events.filter((e) => e.type === "produced");
}

describe("headquarters production exits", () => {
  it("uses even the last legal front exit before closer open side cells", () => {
    const { state, order, terrain, position, ringTerrain } = setup();
    ringTerrain(false);
    for (let ring = 2; ring <= 4; ring++)
      for (let y = -ring; y <= ring; y++) terrain(ring, y, true);
    terrain(4, 4, false);
    order();
    advance(state, DEFINITIONS.soldier.buildTicks);
    expect(produced(state).map((e) => e.to)).toEqual([position(4, 4)]);
  });

  it.each([0, 1] as const)(
    "deploys around a crowded front and follows owner %i's rally order",
    (owner) => {
      const { state, hq, order, position, ringTerrain } = setup(owner);
      ringTerrain(false);
      for (let ring = 2; ring <= 4; ring++)
        for (let y = -ring; y <= ring; y++)
          spawnEntity(state, "soldier", owner, position(ring, y));
      const nextId = state.nextId;
      order();
      advance(state, DEFINITIONS.soldier.buildTicks);
      expect(produced(state)).toMatchObject([
        { entityId: nextId, owner, to: position(1, -2) },
      ]);
      // The default rally flag sits inside the front exit clearance, so formation
      // placement shifts it one tile forward beyond the exits.
      expect(state.entities.find((e) => e.id === nextId)?.order).toEqual({
        type: "attack-move",
        destination: {
          x: hq.rally.x + (owner === 0 ? TILE : -TILE),
          y: hq.rally.y,
        },
      });
    },
  );

  it("finds the only southern opening on the outer perimeter", () => {
    const { state, order, position, terrain, ringTerrain } = setup();
    ringTerrain(true);
    terrain(0, 4, false);
    order();
    advance(state, DEFINITIONS.soldier.buildTicks);
    expect(produced(state).map((e) => e.to)).toEqual([position(0, 4)]);
  });

  it("uses the rear when a side opening intersects a unit radius and the other contains a building", () => {
    const { state, order, position, terrain, ringTerrain } = setup();
    ringTerrain(true);
    for (const [x, y] of [
      [1, -2],
      [1, 2],
      [-2, 0],
    ] as const)
      terrain(x, y, false);
    const north = position(1, -2);
    // The blocking Harvester's centre is offset, but the two radii overlap.
    const blocker = spawnEntity(state, "harvester", 0, {
      x: north.x + 300,
      y: north.y,
    });
    blocker.order = { type: "idle" };
    spawnEntity(state, "turret", 0, position(1, 2));
    order();
    advance(state, DEFINITIONS.soldier.buildTicks);
    expect(produced(state).map((e) => e.to)).toEqual([position(-2, 0)]);
  });

  it("retains paid queue order and IDs through encirclement and snapshot recovery", () => {
    const { state, hq, order, position, ringTerrain } = setup();
    ringTerrain(true);
    order();
    order();
    const nextId = state.nextId;
    const paidBalance = state.players[0].credits - 2 * DEFINITIONS.soldier.cost;
    advance(state, DEFINITIONS.soldier.buildTicks + 25);
    expect(hq.queue.map((p) => p.remaining)).toEqual([
      0,
      DEFINITIONS.soldier.buildTicks,
    ]);
    expect(state.nextId).toBe(nextId);
    expect(state.players[0]).toMatchObject({
      credits: paidBalance,
      produced: 0,
    });
    const copy = restore(serialize(state));
    const opening = position(-2, 0);
    const { tileX, tileY } = tileOf(opening);
    for (const match of [state, copy]) {
      match.map.terrain[tileY * match.map.width + tileX] = 0;
      step(match);
      expect(produced(match)).toMatchObject([
        { entityId: nextId, to: opening },
      ]);
      expect(headquarters(match, 0)!.queue).toHaveLength(1);
      expect(match.players[0]).toMatchObject({
        credits: paidBalance,
        produced: 1,
      });
      advance(match, 10);
      expect(match.nextId).toBe(nextId + 1);
    }
    expect(serialize(copy)).toBe(serialize(state));
  });
});
