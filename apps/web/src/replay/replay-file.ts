import { isBattlefieldId } from "@bac/content";
import { createGame } from "@bac/simulation";
import {
  isDifficulty,
  isOpeningKind,
  type GameMode,
  type GameState,
} from "@bac/shared";
import { MAX_COMMAND_LEAD, rulesFingerprint } from "../saved-game";
import { commandShapeOk } from "../saved-command-shape";
import {
  CHECKPOINT_TICKS,
  MAX_RECORDED_COMMANDS,
  type RecordedCommand,
  type ReplayRecord,
} from "./record";

/**
 * Replay files (#740): a finished match's `ReplayRecord` saved to disk and
 * opened again later. The file is an untrusted boundary, like the save slot
 * (#147): nothing reaches the replay viewer until `parseReplayFile` accepts
 * it. The parser checks the envelope, sizes, ordering and bounds; what each
 * command means against the match (ownership, affordability, fog) is left to
 * the engine's own `submitCommand`, which checks every recorded command again
 * as the replay plays, exactly as it checked it live.
 */

/** Identifies the file type, so an unrelated JSON file is refused early. */
export const REPLAY_FILE_KIND = "branch-and-conquer-replay";
/** Bumped when the envelope or the meaning of its fields changes. */
export const REPLAY_FILE_FORMAT = 1;
export const REPLAY_FILE_EXTENSION = ".bacreplay";
/**
 * Largest accepted file, in bytes and in characters. Measured recordings
 * average about 115 characters a command, so `MAX_RECORDED_COMMANDS` fits
 * in about 12 MB; this leaves room for larger orders.
 */
export const MAX_REPLAY_FILE_SIZE = 20_000_000;
/**
 * Longest accepted match: one hour of game time. Seeking backward simulates
 * from the first tick; a measured 20-minute match takes about 12 s to play
 * through without drawing, so a longer limit would make a jump too slow.
 */
export const MAX_REPLAY_TICKS = 60 * 60 * 20;

/** Builds that cannot be told apart from another build of the same name. */
const UNKNOWN_BUILDS = new Set(["", "unknown", "local"]);
const REPLAYABLE_MODES: readonly GameMode[] = ["skirmish", "survival", "naval"];
const HASH = /^[0-9a-f]{8}$/;

export interface ReplayFile {
  kind: typeof REPLAY_FILE_KIND;
  format: typeof REPLAY_FILE_FORMAT;
  /** The game data the match was played under; see `rulesFingerprint`. */
  rules: string;
  record: ReplayRecord;
}

export type ReplayFileResult =
  { ok: true; record: ReplayRecord } | { ok: false; reason: string };

const fail = (reason: string): ReplayFileResult => ({ ok: false, reason });
const DAMAGED = "This replay file is damaged or not a replay.";

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const isTick = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isUint32 = (value: unknown): value is number =>
  isTick(value) && value <= 0xffffffff;

/** Whether a build identity names one specific build. */
export function knownBuild(build: string): boolean {
  return !UNKNOWN_BUILDS.has(build);
}

const serializedSizeCache = new WeakMap<ReplayRecord, number>();

function serializedReplaySize(record: ReplayRecord): number {
  let size = serializedSizeCache.get(record);
  if (size === undefined) {
    size = serializeReplayFile(record).length;
    serializedSizeCache.set(record, size);
  }
  return size;
}

/** Whether a finished recording can be offered as a file at all. */
export function canExportReplay(
  record: ReplayRecord | null,
  build: string,
  maxSize: number = MAX_REPLAY_FILE_SIZE,
): record is ReplayRecord {
  return (
    record !== null &&
    record.build === build &&
    knownBuild(record.build) &&
    record.endTick <= MAX_REPLAY_TICKS &&
    serializedReplaySize(record) <= maxSize
  );
}

/** The text of a replay file for a finished recording. */
export function serializeReplayFile(record: ReplayRecord): string {
  const file: ReplayFile = {
    kind: REPLAY_FILE_KIND,
    format: REPLAY_FILE_FORMAT,
    rules: rulesFingerprint(),
    record,
  };
  return JSON.stringify(file);
}

/** A file name that says what the match was, for the download. */
export function replayFileName(record: ReplayRecord, now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `branch-and-conquer-${record.mode}-${record.battlefield}-${date}${REPLAY_FILE_EXTENSION}`;
}

/**
 * Checks the match settings and returns the game they start, or null when
 * the engine would refuse them. `createGame` holds the rules for which
 * battlefield, mode, difficulty and opening go together.
 */
function startOf(record: Record<string, unknown>): GameState | null {
  const { seed, battlefield, mode, difficulty, opening, liveSight } = record;
  if (
    !isUint32(seed) ||
    !isBattlefieldId(battlefield) ||
    !REPLAYABLE_MODES.includes(mode as GameMode) ||
    !isDifficulty(difficulty) ||
    (opening !== undefined && !isOpeningKind(opening)) ||
    (liveSight !== undefined && liveSight !== true)
  )
    return null;
  try {
    return createGame(
      seed,
      battlefield,
      mode as GameMode,
      difficulty,
      opening,
      liveSight,
    );
  } catch {
    return null;
  }
}

/** Why the recorded commands are malformed, or null when they are not. */
function commandsProblem(
  commands: unknown,
  endTick: number,
  start: GameState,
): string | null {
  if (!Array.isArray(commands)) return DAMAGED;
  if (commands.length > MAX_RECORDED_COMMANDS)
    return "This replay holds more orders than a replay can.";
  let previous = 0;
  for (const entry of commands as unknown[]) {
    if (!isObject(entry)) return DAMAGED;
    const { tick, command } = entry;
    // Commands were recorded while their tick was being processed, before
    // the step, so none belongs to the end tick or after it.
    if (!isTick(tick) || tick < previous || tick >= endTick) return DAMAGED;
    previous = tick;
    if (!isObject(command) || !commandShapeOk(start, command)) return DAMAGED;
    const { playerId, tick: runsAt } = command;
    // The engine schedules a command from the tick it was submitted on
    // through MAX_COMMAND_LEAD ticks later (`validateCommand`).
    if (
      (playerId !== 0 && playerId !== 1) ||
      !isTick(runsAt) ||
      runsAt < tick ||
      runsAt > tick + MAX_COMMAND_LEAD
    )
      return DAMAGED;
  }
  return null;
}

/**
 * Checkpoint hashes: on checkpoint ticks only, in order, within the match,
 * which also bounds how many there can be.
 */
function checkpointsOk(checkpoints: unknown, endTick: number): boolean {
  if (!Array.isArray(checkpoints)) return false;
  let previous = -1;
  for (const checkpoint of checkpoints as unknown[]) {
    if (!Array.isArray(checkpoint) || checkpoint.length !== 2) return false;
    const [tick, hash] = checkpoint as unknown[];
    if (
      !isTick(tick) ||
      tick <= previous ||
      tick >= endTick ||
      tick % CHECKPOINT_TICKS !== 0 ||
      typeof hash !== "string" ||
      !HASH.test(hash)
    )
      return false;
    previous = tick;
  }
  return true;
}

/**
 * Checks a replay file's text and returns its record, or why it was refused.
 * Never throws. Passing means the file is well formed and was made by this
 * build under these rules, not that it reproduces its match: the replay
 * viewer proves that by reaching the recorded end with the recorded hash.
 */
export function parseReplayFile(
  text: string,
  build: string,
  rules: string = rulesFingerprint(),
): ReplayFileResult {
  if (text.length > MAX_REPLAY_FILE_SIZE)
    return fail("This replay file is too large.");
  // Reject non-replay JSON payloads before running a multi-megabyte JSON.parse.
  const lead = text.slice(0, 512).trimStart();
  if (!lead.startsWith("{") || !lead.includes(REPLAY_FILE_KIND))
    return fail(DAMAGED);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return fail(DAMAGED);
  }
  if (!isObject(value) || value.kind !== REPLAY_FILE_KIND) return fail(DAMAGED);
  if (value.format !== REPLAY_FILE_FORMAT || !isObject(value.record))
    return fail("This replay file was made by an unsupported version.");
  const record = value.record;
  if (record.formatVersion !== 1)
    return fail("This replay file was made by an unsupported version.");
  if (
    typeof record.build !== "string" ||
    !knownBuild(record.build) ||
    record.build !== build ||
    !knownBuild(build)
  )
    return fail(
      "This replay was recorded by a different version of the game and cannot be played here.",
    );
  if (value.rules !== rules)
    return fail(
      "This replay was recorded with different game rules and cannot be played here.",
    );
  const { endTick, outcome, endHash } = record;
  if (
    !isTick(endTick) ||
    endTick < 1 ||
    endTick > MAX_REPLAY_TICKS ||
    (outcome !== "blue" && outcome !== "red" && outcome !== "draw") ||
    typeof endHash !== "string" ||
    !HASH.test(endHash)
  )
    return fail(DAMAGED);
  const start = startOf(record);
  if (!start) return fail(DAMAGED);
  if (!checkpointsOk(record.checkpoints, endTick)) return fail(DAMAGED);
  const problem = commandsProblem(record.commands, endTick, start);
  if (problem) return fail(problem);
  const commands = record.commands as RecordedCommand[];
  return {
    ok: true,
    record: {
      formatVersion: 1,
      build: record.build,
      seed: record.seed as number,
      battlefield: record.battlefield as ReplayRecord["battlefield"],
      mode: record.mode as ReplayRecord["mode"],
      difficulty: record.difficulty as ReplayRecord["difficulty"],
      ...(record.opening === undefined
        ? {}
        : { opening: record.opening as NonNullable<ReplayRecord["opening"]> }),
      ...(record.liveSight === true ? { liveSight: true } : {}),
      commands,
      checkpoints: record.checkpoints as [number, string][],
      endTick,
      outcome,
      endHash,
    },
  };
}
