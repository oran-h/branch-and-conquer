import {
  DEFAULT_DIFFICULTY,
  isDifficulty,
  type BattlefieldId,
  type Difficulty,
  type GameMode,
  type GameState,
} from "@bac/shared";
import {
  BATTLEFIELDS,
  DEFAULT_BATTLEFIELD,
  DRONE_RENEW_TICKS,
  DRONE_START_STOCK,
  tileCenter,
} from "@bac/content";
import { spawnEntity } from "./entities";
import { revealVision, unexplored } from "./systems/vision";

/**
 * A new match on the chosen battlefield. In Survival (issue #230) red keeps
 * only its headquarters, with no harvester, army or credits: its waves are
 * funded by the wave schedule instead.
 */
export function createGame(
  seed = 2026,
  battlefield: BattlefieldId = DEFAULT_BATTLEFIELD,
  mode: GameMode = "skirmish",
  difficulty: Difficulty = DEFAULT_DIFFICULTY,
): GameState {
  if (!isDifficulty(difficulty))
    throw new RangeError("Unsupported opponent difficulty");
  const player = () => ({
    credits: 360,
    gathered: 0,
    lost: 0,
    produced: 0,
    nextBuildTick: 0,
    drones: DRONE_START_STOCK,
    nextDroneTick: DRONE_RENEW_TICKS,
    upgrades: {},
    scanUntil: 0,
  });
  const layout = BATTLEFIELDS[battlefield];
  const map = layout.create();
  map.elevation ??= Array<number>(map.width * map.height).fill(0);
  map.vantagePoints ??= [];
  const state: GameState = {
    version: 1,
    seed: seed >>> 0,
    difficulty,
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
    drones: [],
    explored: unexplored(map),
    baseBlasts: [],
    supplyDrop: null,
  };
  const survival = mode === "survival";
  if (survival) {
    state.mode = "survival";
    state.survival = { credited: [], units: [] };
    state.players[1].credits = 0;
  }
  for (const owner of [0, 1] as const) {
    const [x, y] = layout.headquarters[owner];
    const base = spawnEntity(state, "headquarters", owner, tileCenter(x, y));
    const [rallyX, rallyY] = layout.rally[owner];
    base.rally = tileCenter(rallyX, rallyY);
    if (survival && owner === 1) continue;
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
