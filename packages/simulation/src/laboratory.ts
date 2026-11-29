import {
  TERRAIN_OPEN,
  type GameCommand,
  type GameState,
  type LaboratorySetup,
  type UnitKind,
} from "@bac/shared";
import {
  DEFINITIONS,
  DEFAULT_BATTLEFIELD,
  isLaboratoryKind,
  LABORATORY_SQUAD_LIMIT,
  LABORATORY_TICK_LIMIT,
  laboratorySlot,
  laboratorySquadCost,
  tileCenter,
} from "@bac/content";
import { createGame } from "./create-game";
import { spawnEntity } from "./entities";
import { revealVision, unexplored } from "./systems/vision";
import { startTerritory } from "./systems/territory";

/**
 * Combat laboratory (issue #629). The arena is Verdant Divide's grid made
 * open and level, with no headquarters, deposits, economy or production:
 * only the two squads and the ordinary combat rules.
 */

/** The only commands a laboratory accepts: moving and fighting. */
export const LABORATORY_COMMANDS: ReadonlySet<GameCommand["type"]> = new Set([
  "move",
  "attack-move",
  "attack",
  "stop",
]);

/**
 * A copy of `input` if it is a valid setup: two squads of one to
 * LABORATORY_SQUAD_LIMIT laboratory kinds each, and nothing else.
 */
export function validateLaboratorySetup(input: unknown): LaboratorySetup {
  const squads =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as { squads?: unknown }).squads
      : undefined;
  if (
    !squads ||
    Object.keys(input as object).length !== 1 ||
    !Array.isArray(squads) ||
    squads.length !== 2 ||
    !squads.every(
      (squad) =>
        Array.isArray(squad) &&
        squad.length >= 1 &&
        squad.length <= LABORATORY_SQUAD_LIMIT &&
        squad.every(isLaboratoryKind),
    )
  )
    throw new RangeError("Invalid combat laboratory setup");
  const [blue, red] = squads as [UnitKind[], UnitKind[]];
  return { squads: [[...blue], [...red]] };
}

/** A new laboratory fight. The same setup always gives the same fight. */
export function createLaboratory(input: unknown): GameState {
  const setup = validateLaboratorySetup(input);
  // Start from an ordinary match so every field keeps its usual default.
  const state = createGame(undefined, DEFAULT_BATTLEFIELD);
  const { map } = state;
  map.terrain = Array<number>(map.width * map.height).fill(TERRAIN_OPEN);
  // The open arena has no bridge tiles, so no bridge spans (#594).
  state.bridges = [];
  map.elevation = Array<number>(map.width * map.height).fill(0);
  map.deposits = [];
  map.vantagePoints = [];
  delete map.cableCar;
  state.entities = [];
  state.garrisons = [];
  state.nextId = 1;
  state.mode = "laboratory";
  state.laboratory = { setup };
  for (const player of state.players) {
    player.credits = 0;
    player.drones = 0;
  }
  for (const owner of [0, 1] as const)
    setup.squads[owner].forEach((kind, index) => {
      const { tileX, tileY } = laboratorySlot(
        owner,
        index,
        map.width,
        map.height,
      );
      spawnEntity(state, kind, owner, tileCenter(tileX, tileY));
    });
  state.explored = unexplored(map);
  state.territory = startTerritory(state);
  revealVision(state);
  return state;
}

const squadAlive = (state: Readonly<GameState>, owner: 0 | 1): number =>
  state.entities.filter(
    (e) =>
      e.owner === owner &&
      e.health > 0 &&
      DEFINITIONS[e.kind].category === "unit",
  ).length;

/**
 * The laboratory's outcome once this tick's losses are removed: the side
 * with units left wins, and a fight still running at the tick limit, or
 * one where both squads fall together, is a draw.
 */
export function laboratoryOutcome(
  state: Readonly<GameState>,
): GameState["outcome"] {
  const blue = squadAlive(state, 0) > 0;
  const red = squadAlive(state, 1) > 0;
  if (blue && red)
    return state.tick + 1 >= LABORATORY_TICK_LIMIT ? "draw" : "playing";
  return blue ? "blue" : red ? "red" : "draw";
}

export interface LaboratorySide {
  /** Credit cost of the squad as set up. */
  cost: number;
  /** Units in the squad at the start. */
  fielded: number;
  /** Units still alive. */
  survivors: number;
}

export interface LaboratoryResult {
  outcome: GameState["outcome"];
  /** Simulation ticks played so far. */
  ticks: number;
  sides: [LaboratorySide, LaboratorySide];
}

/** What the fight shows so far; derived from the state, never stored. */
export function laboratoryResult(state: Readonly<GameState>): LaboratoryResult {
  const setup = state.laboratory?.setup;
  if (state.mode !== "laboratory" || !setup)
    throw new RangeError("Not a combat laboratory");
  const side = (owner: 0 | 1): LaboratorySide => ({
    cost: laboratorySquadCost(setup, owner),
    fielded: setup.squads[owner].length,
    survivors: squadAlive(state, owner),
  });
  return {
    outcome: state.outcome,
    ticks: state.tick,
    sides: [side(0), side(1)],
  };
}

/**
 * Validates restored laboratory data: the setup is present exactly in a
 * laboratory and is valid, and the arena holds nothing a laboratory cannot
 * create: only laboratory units, no queued command it would refuse, and no
 * mines, trenches, tunnels, airstrikes or supply crate.
 */
export function restoreLaboratory(state: GameState): void {
  const raw = state as { mode?: unknown; laboratory?: unknown };
  if (raw.mode !== "laboratory") {
    if (raw.laboratory !== undefined)
      throw new Error("Invalid combat laboratory snapshot");
    return;
  }
  const laboratory = raw.laboratory as { setup?: unknown } | undefined;
  if (
    !laboratory ||
    typeof laboratory !== "object" ||
    Object.keys(laboratory).length !== 1
  )
    throw new Error("Invalid combat laboratory snapshot");
  let setup: LaboratorySetup;
  try {
    setup = validateLaboratorySetup(laboratory.setup);
  } catch {
    throw new Error("Invalid combat laboratory snapshot");
  }
  // A fixed squad can lose units, but cannot gain units or exchange kinds.
  // Consume one starting slot per survivor; this also enforces the squad cap.
  for (const owner of [0, 1] as const) {
    const remaining = [...setup.squads[owner]];
    for (const entity of state.entities.filter((e) => e.owner === owner)) {
      const slot = remaining.indexOf(entity.kind as UnitKind);
      if (slot < 0) throw new Error("Invalid combat laboratory snapshot");
      remaining.splice(slot, 1);
    }
  }
  if (
    state.entities.some((e) => !isLaboratoryKind(e.kind)) ||
    state.commands.some((c) => !LABORATORY_COMMANDS.has(c.type)) ||
    state.mines.length > 0 ||
    state.trenches.length > 0 ||
    state.tunnels.length > 0 ||
    state.airstrikes.length > 0 ||
    state.supplyDrop !== null
  )
    throw new Error("Invalid combat laboratory snapshot");
}
