import {
  createGame,
  hashState,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { tileCenter } from "@bac/content";
import type { GameState, PlayerCommand, PlayerId, UnitKind } from "@bac/shared";
import { advance } from "./index";
import { exploreAll } from "./explore";

/**
 * Fixed simulation workloads shared by the crowd benchmark and the
 * tick-by-tick equivalence test (#260). Each one is deterministic, so a change
 * that only makes the simulation faster must leave every tick's hash alone.
 */
export interface Scenario {
  name: string;
  ticks: number;
  setup: () => GameState;
  /** Advances one tick; scenarios with a computer opponent submit its orders. */
  tick: (state: GameState) => void;
}

function order(state: GameState, playerId: PlayerId, command: PlayerCommand) {
  const result = submitCommand(state, {
    ...command,
    playerId,
    tick: state.tick,
  });
  if (!result.ok) throw new Error(`${command.type} rejected: ${result.reason}`);
}

function emptyField(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

function block(
  state: GameState,
  kinds: readonly UnitKind[],
  owner: PlayerId,
  left: number,
  top: number,
  columns: number,
  count: number,
): number[] {
  const ids: number[] = [];
  for (let i = 0; i < count; i++)
    ids.push(
      spawnEntity(
        state,
        kinds[i % kinds.length]!,
        owner,
        tileCenter(left + (i % columns), top + Math.floor(i / columns)),
      ).id,
    );
  return ids;
}

/** 120 Sentinels in a 12×10 block walk to one tile through each other (#260). */
export const crowdMove: Scenario = {
  name: "crowd move",
  ticks: 600,
  setup: () => {
    const state = emptyField();
    const ids = block(state, ["soldier"], 0, 9, 5, 12, 120);
    order(state, 0, {
      type: "move",
      entityIds: ids,
      destination: tileCenter(30, 20),
    });
    return state;
  },
  tick: (state) => step(state),
};

/**
 * The same block and order within the normal population limit: 60 Sentinels
 * per side, alternating owners. Both sides walk to one tile through each
 * other, and units start fighting as they arrive and stop, so units also die
 * during the same sequential tick.
 */
export const legalCrowd: Scenario = {
  name: "60 + 60 crowd move",
  ticks: 600,
  setup: () => {
    const state = emptyField();
    const ids: Record<PlayerId, number[]> = { 0: [], 1: [] };
    for (let i = 0; i < 120; i++) {
      const owner: PlayerId = i % 2 === 0 ? 0 : 1;
      ids[owner].push(
        spawnEntity(
          state,
          "soldier",
          owner,
          tileCenter(9 + (i % 12), 5 + Math.floor(i / 12)),
        ).id,
      );
    }
    for (const owner of [0, 1] as const)
      order(state, owner, {
        type: "move",
        entityIds: ids[owner],
        destination: tileCenter(30, 20),
      });
    return state;
  },
  tick: (state) => step(state),
};

/** The `pnpm benchmark` workload: 200 Sentinels of both owners in melee. */
export const melee: Scenario = {
  name: "melee",
  ticks: 1000,
  setup: () => {
    const state = emptyField();
    for (let i = 0; i < 200; i++)
      spawnEntity(
        state,
        "soldier",
        i % 2 === 0 ? 0 : 1,
        tileCenter(9 + (i % 20), 5 + Math.floor(i / 20)),
      );
    return state;
  },
  tick: (state) => step(state),
};

const MIXED: readonly UnitKind[] = [
  "soldier",
  "shielded-sentinel",
  "medic",
  "tank",
  "artillery",
];

/**
 * Mixed unit kinds (every ground radius) in attack-move, attack and escort
 * orders, so units chase entity targets as well as walking to points.
 */
export const attackMove: Scenario = {
  name: "attack-move",
  ticks: 900,
  setup: () => {
    // Orders on an unexplored target are refused under fog of war (#103).
    const state = exploreAll(createGame());
    const blue = block(state, MIXED, 0, 8, 6, 8, 40);
    const red = block(state, MIXED, 1, 24, 16, 8, 40);
    order(state, 0, {
      type: "attack-move",
      entityIds: blue.slice(0, 30),
      destination: tileCenter(28, 18),
    });
    const redHarvester = state.entities.find(
      (e) => e.owner === 1 && e.kind === "harvester",
    )!;
    order(state, 1, {
      type: "escort",
      entityIds: red.slice(0, 10),
      targetId: redHarvester.id,
    });
    order(state, 0, {
      type: "attack",
      entityIds: blue.slice(30),
      targetId: red[20]!,
    });
    order(state, 1, {
      type: "move",
      entityIds: red.slice(25),
      destination: tileCenter(12, 8),
    });
    return state;
  },
  tick: (state) => step(state),
};

/** Both sides run the computer opponent: harvesting, production and raids. */
export const skirmish: Scenario = {
  name: "harvesting skirmish",
  ticks: 2500,
  setup: () => createGame(77),
  tick: (state) => advance(state, 1, [0, 1]),
};

export const SCENARIOS: readonly Scenario[] = [
  crowdMove,
  legalCrowd,
  melee,
  attackMove,
  skirmish,
];

/** Folds every tick's state hash into one digest, so any differing tick shows. */
export function runScenario(scenario: Scenario): {
  digest: string;
  final: string;
} {
  const state = scenario.setup();
  let digest = 2166136261;
  for (let i = 0; i < scenario.ticks; i++) {
    scenario.tick(state);
    for (const char of hashState(state))
      digest = Math.imul(digest ^ char.charCodeAt(0), 16777619) >>> 0;
  }
  return {
    digest: digest.toString(16).padStart(8, "0"),
    final: hashState(state),
  };
}

/** The state hash after every tick, so a mismatch names the first tick that differs. */
export function tickHashes(scenario: Scenario): string[] {
  const state = scenario.setup();
  const hashes: string[] = [];
  for (let i = 0; i < scenario.ticks; i++) {
    scenario.tick(state);
    hashes.push(hashState(state));
  }
  return hashes;
}
