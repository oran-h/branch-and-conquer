import type { GameState } from "@bac/shared";
import { createBattlefield, tileCenter } from "@bac/content";
import { spawnEntity } from "./entities";
import { revealVision, unexplored } from "./systems/vision";

export function createGame(seed = 2026): GameState {
  const player = () => ({
    credits: 360,
    gathered: 0,
    lost: 0,
    produced: 0,
    nextBuildTick: 0,
    upgrades: {},
  });
  const map = createBattlefield();
  const state: GameState = {
    version: 1,
    seed: seed >>> 0,
    randomState: seed >>> 0 || 1,
    tick: 0,
    nextId: 1,
    nextProductionId: 1,
    map,
    entities: [],
    players: [player(), player()],
    commands: [],
    events: [],
    outcome: "playing",
    mines: [],
    airstrikes: [],
    explored: unexplored(map),
  };
  for (const owner of [0, 1] as const) {
    const x = owner === 0 ? 8 : 63,
      y = owner === 0 ? 37 : 10;
    spawnEntity(state, "headquarters", owner, tileCenter(x, y));
    spawnEntity(
      state,
      "harvester",
      owner,
      tileCenter(x + (owner === 0 ? 2 : -2), owner === 0 ? y - 2 : y + 2),
    );
    for (let i = 0; i < 3; i++)
      spawnEntity(
        state,
        "soldier",
        owner,
        tileCenter(x + (owner === 0 ? 3 : -3), y - 1 + i),
      );
  }
  revealVision(state);
  return state;
}
