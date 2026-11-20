import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import {
  createGame,
  headquarters,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type PlayerId } from "@bac/shared";

// Eight approach directions, five tiles from the headquarters' tile.
const DIRECTIONS = [
  ["north-west", -5, -5],
  ["north", 0, -5],
  ["north-east", 5, -5],
  ["west", -5, 0],
  ["east", 5, 0],
  ["south-west", -5, 5],
  ["south", 0, 5],
  ["south-east", 5, 5],
] as const;

function soloHarvester(owner: PlayerId, dx: number, dy: number) {
  const state = createGame();
  // Only the two headquarters remain, so nothing else moves or earns.
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const hq = headquarters(state, owner)!;
  const hqTileX = Math.floor(hq.x / TILE),
    hqTileY = Math.floor(hq.y / TILE);
  // Ensure the 5-tile approach ring around the headquarters is open ground
  // regardless of map perimeter forests while preserving corner obstacle tests.
  for (let y = hqTileY - 5; y <= hqTileY + 5; y++)
    for (let x = hqTileX - 5; x <= hqTileX + 5; x++)
      if (x >= 0 && y >= 0 && x < state.map.width && y < state.map.height)
        state.map.terrain[y * state.map.width + x] = 0;
  const harvester = spawnEntity(
    state,
    "harvester",
    owner,
    tileCenter(hqTileX + dx, hqTileY + dy),
  );
  harvester.cargo = 100;
  return { state, hq, hqTileX, hqTileY, harvester };
}

describe("harvester delivery (#88)", () => {
  for (const owner of [0, 1] as PlayerId[])
    it.each(DIRECTIONS)(
      `a full ${owner === 0 ? "blue" : "red"} Harvester delivers when approaching from the %s`,
      (_name, dx, dy) => {
        const { state, harvester } = soloHarvester(owner, dx, dy);
        const credits = state.players[owner].credits;

        for (let tick = 0; tick < 600 && harvester.cargo > 0; tick++)
          step(state);

        expect(harvester.cargo).toBe(0);
        expect(state.players[owner].credits).toBe(credits + 100);
      },
    );

  it("delivers beside the headquarters when its usual corner tile is blocked by rock", () => {
    const { state, hqTileX, hqTileY, harvester } = soloHarvester(0, -5, 0);
    // The corner that pathing normally picks (two tiles up and left).
    state.map.terrain[(hqTileY - 2) * state.map.width + hqTileX - 2] = 1;
    const credits = state.players[0].credits;

    for (let tick = 0; tick < 600 && harvester.cargo > 0; tick++) step(state);

    expect(harvester.cargo).toBe(0);
    expect(state.players[0].credits).toBe(credits + 100);
  });

  it("waits behind a temporary crowd, then delivers exactly once and resumes harvesting", () => {
    const { state, hq, harvester } = soloHarvester(0, -5, 0);
    // A dense ring of enemy Harvesters, half a tile apart, seals off the
    // headquarters. They are unarmed, and a Harvester passes through its own
    // side's units (#221), so the crowd must be the other side's to block it.
    const crowd = [];
    for (let ox = -2.25; ox <= 2.25; ox += 0.5)
      for (let oy = -2.25; oy <= 2.25; oy += 0.5)
        if (Math.abs(ox) > 1.5 || Math.abs(oy) > 1.5)
          crowd.push(
            spawnEntity(state, "harvester", 1, {
              x: hq.x + ox * TILE,
              y: hq.y + oy * TILE,
            }),
          );
    // They stand still until moved below, instead of going off to mine.
    for (const unit of crowd) unit.order = { type: "idle" };
    const credits = state.players[0].credits;

    for (let tick = 0; tick < 300; tick++) step(state);
    // Still blocked: nothing delivered and nothing lost.
    expect(harvester.cargo).toBe(100);
    expect(state.players[0].credits).toBe(credits);

    submitCommand(state, {
      type: "move",
      playerId: 1,
      tick: state.tick,
      entityIds: crowd.map((e) => e.id),
      destination: { x: hq.x + 6 * TILE, y: hq.y + 9 * TILE },
    });
    for (let tick = 0; tick < 600 && harvester.cargo > 0; tick++) step(state);
    expect(harvester.cargo).toBe(0);
    expect(state.players[0].credits).toBe(credits + 100);

    // Credited once only, and the Harvester goes back to its crystals.
    for (let tick = 0; tick < 20; tick++) step(state);
    expect(state.players[0].credits).toBe(credits + 100);
    expect(harvester.order.type).toBe("harvest");
    for (let tick = 0; tick < 300 && harvester.cargo === 0; tick++) step(state);
    expect(harvester.cargo).toBeGreaterThan(0);
  });
});
