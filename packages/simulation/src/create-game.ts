import {
  DEFAULT_DIFFICULTY,
  isDifficulty,
  isOpeningKind,
  isStrategicObjectivesSetting,
  type OpeningKind,
  type BattlefieldId,
  type Difficulty,
  type GameMode,
  type GameState,
  type StrategicObjectivesSetting,
} from "@bac/shared";
import {
  BATTLEFIELDS,
  OPENINGS,
  openingCredits,
  NAVAL_BATTLEFIELD,
  DEFAULT_BATTLEFIELD,
  DRONE_RENEW_TICKS,
  DRONE_START_STOCK,
  isBattlefieldId,
  tileCenter,
} from "@bac/content";
import { spawnEntity } from "./entities";
import { revealVision, unexplored } from "./systems/vision";
import { startTerritory } from "./systems/territory";
import { startObjectives } from "./systems/objectives";
import { createGarrisons } from "./garrisons/state";

/**
 * A new match on the chosen battlefield. In Survival (issue #230) red keeps
 * only its headquarters, with no harvester, army or credits: its waves are
 * funded by the wave schedule instead. `liveSight` turns on live sight
 * (#358) for both players; without it the shroud is permanent.
 */
export function createGame(
  seed = 2026,
  battlefield?: BattlefieldId,
  mode: GameMode = "skirmish",
  difficulty: Difficulty = DEFAULT_DIFFICULTY,
  opening: OpeningKind = "standard",
  liveSight = false,
  objectivesSetting: StrategicObjectivesSetting = "recommended",
): GameState {
  if (!isDifficulty(difficulty))
    throw new RangeError("Unsupported opponent difficulty");
  if (!isOpeningKind(opening))
    throw new RangeError("Unsupported Skirmish opening");
  if (!isStrategicObjectivesSetting(objectivesSetting))
    throw new RangeError("Unsupported Strategic Objectives setting");
  if (mode !== "skirmish" && opening !== "standard")
    throw new RangeError("Custom openings require Skirmish");
  if (!["skirmish", "survival", "naval"].includes(mode))
    throw new RangeError("Unsupported game mode");
  if (battlefield === undefined)
    battlefield = mode === "naval" ? NAVAL_BATTLEFIELD : DEFAULT_BATTLEFIELD;
  if (!isBattlefieldId(battlefield))
    throw new Error(`Unknown battlefield: ${String(battlefield)}`);
  if ((mode === "naval") !== (battlefield === NAVAL_BATTLEFIELD))
    throw new RangeError("Tidal Reach requires Naval Warfare");
  const player = () => ({
    credits: openingCredits(opening),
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
    airstrikes: [],
    storms: [],
    smokeScreens: [],
    ironCurtains: [],
    wrecks: [],
    tunnels: [],
    drones: [],
    recons: [],
    explored: unexplored(map),
    baseBlasts: [],
    visible: unexplored(map),
    rememberedBuildings: [[], []],
    // The map is public, so every crystal field starts known.
    rememberedDeposits: [
      map.deposits.map(({ id, amount }) => ({ id, amount })),
      map.deposits.map(({ id, amount }) => ({ id, amount })),
    ],
    supplyDrop: null,
  };
  if (opening !== "standard") state.opening = opening;
  if (liveSight) state.liveSight = true;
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
    // Reuse the four existing clear deployment slots, mirrored by owner.
    // Standard retains its original entity IDs, order and exact positions.
    for (const [index, kind] of OPENINGS[opening].units.entries())
      spawnEntity(
        state,
        kind,
        owner,
        index === 0
          ? tileCenter(x + facing * 2, y - facing * 2)
          : tileCenter(x + facing * 3, y + facing * (index - 2)),
      );
  }
  state.territory = startTerritory(state);
  const objectives = startObjectives(state, objectivesSetting);
  if (objectives) {
    state.objectives = objectives;
    if (liveSight) {
      const initMemory = (): Record<string, 0 | 1 | null> =>
        Object.fromEntries(objectives.map((o) => [o.id, null]));
      state.rememberedObjectives = [initMemory(), initMemory()];
    }
  }
  state.garrisons = createGarrisons(state);
  // Live sight remembers the border as last seen; the starting territory is
  // public, since it follows from where the headquarters stand (#365).
  if (liveSight)
    state.rememberedTerritory = [
      [...state.territory.owner],
      [...state.territory.owner],
    ];
  revealVision(state);
  return state;
}
