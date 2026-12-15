import { pathToFileURL } from "node:url";
import { SkirmishOpponent } from "@bac/computer-ai";
import { DEFAULT_BATTLEFIELD, isBattlefieldId } from "@bac/content";
import {
  DEFAULT_DIFFICULTY,
  isDifficulty,
  OPENING_KINDS,
  TICKS_PER_SECOND,
  type BattlefieldId,
  type Difficulty,
  type OpeningKind,
} from "@bac/shared";
import { createGame, observe, step, submitCommand } from "@bac/simulation";

interface OpeningScenario {
  battlefield: BattlefieldId;
  seed: number;
  difficulty: Difficulty;
  opening: OpeningKind;
  seconds: number;
}

const players = [0, 1] as const;

export function reportOpening(scenario: OpeningScenario) {
  const { seed, battlefield, difficulty, opening, seconds } = scenario;
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new RangeError("Seed must be an unsigned 32-bit integer.");
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 600)
    throw new RangeError(
      "Duration must be a whole number from 0 to 600 seconds.",
    );

  const state = createGame(seed, battlefield, "skirmish", difficulty, opening);
  const opponent = new SkirmishOpponent();
  const report = players.map((player) => ({
    player,
    startingCredits: state.players[player].credits,
    firstDeliveryTick: null as number | null,
    firstProductionTick: null as number | null,
    firstContactTick: null as number | null,
  }));

  function sample() {
    for (const row of report) {
      const { player } = row;
      const { gathered, produced } = state.players[player];
      if (gathered > 0) row.firstDeliveryTick ??= state.tick;
      if (produced > 0) row.firstProductionTick ??= state.tick;
      // A finished match reveals all enemies. That reveal is not contact.
      if (
        row.firstContactTick === null &&
        state.outcome === "playing" &&
        observe(state, player).entities.some(
          (entity) => entity.owner !== player,
        )
      )
        row.firstContactTick = state.tick;
    }
  }

  sample();
  while (
    state.tick < seconds * TICKS_PER_SECOND &&
    state.outcome === "playing"
  ) {
    for (const player of players) {
      for (const command of opponent.commands(state, player))
        submitCommand(state, command);
    }
    step(state);
    sample();
  }
  return {
    ...scenario,
    endTick: state.tick,
    outcome: state.outcome,
    players: report,
  };
}

function main(args: string[]): void {
  const [
    battlefield = DEFAULT_BATTLEFIELD,
    seed = "2026",
    seconds = "120",
    difficulty = DEFAULT_DIFFICULTY,
  ] = args;
  if (
    args.length > 4 ||
    !isBattlefieldId(battlefield) ||
    !isDifficulty(difficulty)
  )
    throw new Error(
      "Expected [skirmish battlefield] [seed] [seconds] [difficulty].",
    );
  if (!/^\d+$/.test(seed) || !/^\d+$/.test(seconds))
    throw new Error("Seed and seconds must be decimal integers.");

  const reports = OPENING_KINDS.map((opening) =>
    reportOpening({
      battlefield,
      seed: Number(seed),
      seconds: Number(seconds),
      difficulty,
      opening,
    }),
  );
  console.log(
    JSON.stringify({ ticksPerSecond: TICKS_PER_SECOND, reports }, null, 2),
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
