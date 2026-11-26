import { pathToFileURL } from "node:url";
import { economyTable, runEconomyExperiment } from "./territory-economy";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  BATTLEFIELDS,
  TERRITORY,
  tileCenter,
  type TerritoryRules,
} from "@bac/content";
import type {
  BattlefieldId,
  EntityKind,
  GameState,
  PlayerId,
} from "@bac/shared";
import {
  createGame,
  depositOpenTo,
  headquarters,
  isOwnable,
  spawnEntity,
  step,
  submitCommand,
  territoryOwner,
  tileOf,
} from "@bac/simulation";

/**
 * The corridor experiment for the territory border (#365). It asks the
 * maintainer's question: once one side wins the first fight, can the other
 * side still come back, or does territory let the winner grow for good?
 *
 * Two scenarios, each on Verdant Divide and Copper Spring under two rule variants.
 * Alpine Spring and generated maps are not covered by this corridor fixture:
 *
 * - `scripted`: only the headquarters remain. Blue opens with a bigger army;
 *   red gets fixed reinforcement waves and blue none. Both attack-move to
 *   the midline tile.
 * - `opponents`: a normal match with the computer opponent on both sides;
 *   blue starts with `handicap` extra Sentinels.
 *
 * `distance` uses the shipped rules; `flat` ignores the distance to the
 * headquarters (`distanceStrength: 0`). Red is the weaker side in both.
 * Run with `pnpm experiment:territory`.
 */

export type Condition = "distance" | "flat";

export interface ExperimentRow {
  scenario: "scripted" | "opponents";
  map: BattlefieldId;
  condition: Condition;
  handicap: number;
  winner: GameState["outcome"];
  endTick: number;
  /** First tick at which red owns the midline tile after blue has owned it, or null. */
  midlineRetakenTick: number | null;
  /** Percent of map tiles each player owned, at most during the run and at the end. */
  peakShare: [number, number];
  finalShare: [number, number];
  /** Deposits with crystals left that each player may harvest, at the end. */
  openDeposits: [number, number];
}

const CONDITIONS: Record<Condition, TerritoryRules> = {
  distance: TERRITORY,
  flat: { ...TERRITORY, distanceStrength: 0 },
};

const MAPS: readonly BattlefieldId[] = ["verdant-divide", "copper-spring"];
const SAMPLE_TICKS = 200;
const WAVE_TICKS = 600;

/** The ownable tile whose distances to the two headquarters differ the least. */
export function midlineTile(state: Readonly<GameState>): {
  x: number;
  y: number;
} {
  const blue = tileOf(headquarters(state, 0)!),
    red = tileOf(headquarters(state, 1)!);
  let best = { x: 0, y: 0 },
    bestGap = Infinity;
  for (let y = 0; y < state.map.height; y++)
    for (let x = 0; x < state.map.width; x++) {
      if (!isOwnable(state, x, y)) continue;
      const gap = Math.abs(
        Math.sqrt((x - blue.tileX) ** 2 + (y - blue.tileY) ** 2) -
          Math.sqrt((x - red.tileX) ** 2 + (y - red.tileY) ** 2),
      );
      if (gap < bestGap) [best, bestGap] = [{ x, y }, gap];
    }
  return best;
}

function shares(state: Readonly<GameState>): [number, number] {
  const owner = state.territory!.owner;
  const percent = (p: PlayerId) =>
    Math.round((owner.filter((o) => o === p).length * 1000) / owner.length) /
    10;
  return [percent(0), percent(1)];
}

function openDeposits(state: Readonly<GameState>): [number, number] {
  const count = (p: PlayerId) =>
    state.map.deposits.filter((d) => d.amount > 0 && depositOpenTo(state, p, d))
      .length;
  return [count(0), count(1)];
}

/** Spawns units in a small block around the player's rally tile. */
function spawnGroup(
  state: GameState,
  owner: PlayerId,
  kinds: EntityKind[],
): number[] {
  const map = state.map.id ?? "verdant-divide";
  const [rx, ry] = BATTLEFIELDS[map].rally[owner];
  const side = owner === 0 ? 1 : -1;
  return kinds.map(
    (kind, i) =>
      spawnEntity(
        state,
        kind,
        owner,
        tileCenter(rx + side * (i % 3), ry + Math.floor(i / 3) - 1),
      ).id,
  );
}

function attackMove(state: GameState, owner: PlayerId, ids: number[]): void {
  const { x, y } = midlineTile(state);
  submitCommand(state, {
    type: "attack-move",
    playerId: owner,
    tick: state.tick,
    entityIds: ids,
    destination: tileCenter(x, y),
  });
}

const repeat = (kind: EntityKind, n: number): EntityKind[] =>
  Array<EntityKind>(n).fill(kind);

/** Runs one match and samples territory until it ends or `maxTicks` passes. */
function measure(
  state: GameState,
  rules: TerritoryRules,
  maxTicks: number,
  beforeStep: (state: GameState) => void,
): Omit<ExperimentRow, "scenario" | "map" | "condition" | "handicap"> {
  const mid = midlineTile(state);
  let blueHeldMid = false,
    retaken: number | null = null;
  const peak: [number, number] = [0, 0];
  const sample = () => {
    const [blue, red] = shares(state);
    peak[0] = Math.max(peak[0], blue);
    peak[1] = Math.max(peak[1], red);
  };
  sample();
  while (state.tick < maxTicks && state.outcome === "playing") {
    beforeStep(state);
    step(state, undefined, rules);
    const holder = territoryOwner(state, mid.x, mid.y);
    if (holder === 0) blueHeldMid = true;
    if (holder === 1 && blueHeldMid && retaken === null) retaken = state.tick;
    if (state.tick % SAMPLE_TICKS === 0) sample();
  }
  sample();
  return {
    winner: state.outcome,
    endTick: state.tick,
    midlineRetakenTick: retaken,
    peakShare: peak,
    finalShare: shares(state),
    openDeposits: openDeposits(state),
  };
}

function scripted(
  map: BattlefieldId,
  rules: TerritoryRules,
  handicap: number,
  maxTicks: number,
) {
  const state = createGame(2026, map);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const blue = spawnGroup(state, 0, [
    ...repeat("soldier", 8 + handicap),
    ...repeat("tank", 2),
  ]);
  const red = spawnGroup(state, 1, repeat("soldier", 4));
  attackMove(state, 0, blue);
  attackMove(state, 1, red);
  return measure(state, rules, maxTicks, (s) => {
    if (s.tick > 0 && s.tick % WAVE_TICKS === 0)
      attackMove(s, 1, spawnGroup(s, 1, [...repeat("soldier", 4), "tank"]));
  });
}

function opponents(
  map: BattlefieldId,
  rules: TerritoryRules,
  handicap: number,
  maxTicks: number,
) {
  const state = createGame(2026, map);
  spawnGroup(state, 0, repeat("soldier", handicap));
  const ai = new SkirmishOpponent();
  return measure(state, rules, maxTicks, (s) => {
    for (const player of [0, 1] as const)
      for (const command of ai.commands(s, player)) submitCommand(s, command);
  });
}

export function runExperiment(
  options: { maxTicks?: number; handicaps?: number[] } = {},
): ExperimentRow[] {
  const handicaps = options.handicaps ?? [0, 2, 4];
  const rows: ExperimentRow[] = [];
  for (const scenario of ["scripted", "opponents"] as const) {
    const maxTicks =
      options.maxTicks ?? (scenario === "scripted" ? 6000 : 36000);
    const run = scenario === "scripted" ? scripted : opponents;
    for (const map of MAPS)
      for (const condition of Object.keys(CONDITIONS) as Condition[])
        for (const handicap of handicaps)
          rows.push({
            scenario,
            map,
            condition,
            handicap,
            ...run(map, CONDITIONS[condition], handicap, maxTicks),
          });
  }
  return rows;
}

function table(rows: ExperimentRow[]): string {
  const header =
    "| Scenario | Map | Rule | Handicap | Winner | End tick | Red retakes midline | Peak share blue/red | Final share blue/red | Open deposits blue/red |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |";
  const lines = rows.map(
    (r) =>
      `| ${r.scenario} | ${r.map} | ${r.condition} | ${r.handicap} | ${r.winner} | ${r.endTick} | ${r.midlineRetakenTick ?? "never"} | ${r.peakShare.join(" / ")} | ${r.finalShare.join(" / ")} | ${r.openDeposits.join(" / ")} |`,
  );
  return [header, ...lines].join("\n");
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const rows = runExperiment();
  console.log(JSON.stringify(rows, null, 2));
  console.log(table(rows));
  // The paired economic validation (#365).
  const economy = runEconomyExperiment();
  console.log(JSON.stringify(economy, null, 2));
  console.log(economyTable(economy));
}
