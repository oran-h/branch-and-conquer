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
  NAVAL_BATTLEFIELD,
  DEFAULT_BATTLEFIELD,
  DRONE_RENEW_TICKS,
  DRONE_START_STOCK,
  findBridgeSpans,
  isBattlefieldId,
  tileCenter,
} from "@bac/content";
import { spawnEntity } from "./entities";
import { revealVision, unexplored } from "./systems/vision";
import { startTerritory } from "./systems/territory";

/**
 * A new match on the chosen battlefield. In Survival (issue #230) red keeps
 * only its headquarters, with no harvester, army or credits: its waves are
 * funded by the wave schedule instead.
 */
export function createGame(
  seed = 2026,
  battlefield?: BattlefieldId,
  mode: GameMode = "skirmish",
  difficulty: Difficulty = DEFAULT_DIFFICULTY,
): GameState {
  if (!isDifficulty(difficulty))
    throw new RangeError("Unsupported opponent difficulty");
  if (!["skirmish", "survival", "naval"].includes(mode))
    throw new RangeError("Unsupported game mode");
  if (battlefield === undefined)
    battlefield = mode === "naval" ? NAVAL_BATTLEFIELD : DEFAULT_BATTLEFIELD;
  if (!isBattlefieldId(battlefield))
    throw new Error(`Unknown battlefield: ${String(battlefield)}`);
  if ((mode === "naval") !== (battlefield === NAVAL_BATTLEFIELD))
    throw new RangeError("Tidal Reach requires Naval Warfare");
  const player = () => ({
    credits: 360,
    gathered: 0,
    lost: 0,
    produced: 0,
    nextBuildTick: 0,
    camouflage: 0,
    drones: DRONE_START_STOCK,
    nextDroneTick: DRONE_RENEW_TICKS,
    upgrades: {},
    scanUntil: 0,
  });
  const normalizedSeed = seed >>> 0;
  const layout = BATTLEFIELDS[battlefield];
  const map = layout.create(normalizedSeed);
  map.elevation ??= Array<number>(map.width * map.height).fill(0);
  map.vantagePoints ??= [];
  const state: GameState = {
    version: 1,
    seed: normalizedSeed,
    difficulty,
    randomState: normalizedSeed || 1,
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
    trenches: [],
    bridges: findBridgeSpans(map),
    airstrikes: [],
    wrecks: [],
    tunnels: [],
    drones: [],
    recons: [],
    explored: unexplored(map),
    baseBlasts: [],
    supplyDrop: null,
  };
  if (mode === "naval") state.mode = "naval";
  const survival = mode === "survival";
  if (survival) {
    state.mode = "survival";
    state.survival = { credited: [], units: [] };
    state.players[1].credits = 0;
  }
  for (const owner of [0, 1] as const) {
    const [x, y] = layout.headquarters[owner];
    const facing = owner === 0 ? 1 : -1;
    const base = spawnEntity(state, "headquarters", owner, tileCenter(x, y));
    const [rallyX, rallyY] = layout.rally[owner];
    base.rally = tileCenter(rallyX, rallyY);
    if (survival && owner === 1) continue;
    spawnEntity(
      state,
      "harvester",
      owner,
      tileCenter(x + facing * 2, y - facing * 2),
    );
    // Red's column is listed in the mirrored order (half-turn symmetry,
    // #343), so each side's first Sentinel is the other's twin.
    for (let i = 0; i < 3; i++)
      spawnEntity(
        state,
        "soldier",
        owner,
        tileCenter(x + facing * 3, y + facing * (i - 1)),
      );
  }
  state.territory = startTerritory(state);
  revealVision(state);
  return state;
}
