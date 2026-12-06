import type {
  BattlefieldId,
  Difficulty,
  GameCommand,
  GameMode,
  GameState,
  OpeningKind,
} from "@bac/shared";
import { DEFAULT_BATTLEFIELD } from "@bac/content";
import { hashState } from "@bac/simulation";

/**
 * Ticks between the state hashes a replay checks itself against (5 minutes).
 * Hashing the whole state took about 35 ms on a mid-match state, so it is done
 * rarely during play; the end hash checks the rest.
 */
export const CHECKPOINT_TICKS = 6000;
/** A match that accepts more commands than this is not recorded. */
export const MAX_RECORDED_COMMANDS = 100_000;

/** An accepted command and the tick it was submitted on. */
export interface RecordedCommand {
  /** The tick being processed when the engine accepted the command. */
  tick: number;
  command: GameCommand;
}

/**
 * What a replay needs to rebuild a finished match: the way it started, every
 * command the engine accepted from both sides, and how it ended. The engine
 * is deterministic, so these inputs reproduce the match exactly.
 */
export interface ReplayRecord {
  formatVersion: 1;
  /** The build that played the match; kept for future replay files. */
  build: string;
  seed: number;
  battlefield: BattlefieldId;
  mode: GameMode;
  difficulty: Difficulty;
  /** Omitted for Standard, including recordings made before opening metadata. */
  opening?: OpeningKind;
  /** Omitted for Classic fog, including recordings made before Live Sight. */
  liveSight?: true;
  commands: RecordedCommand[];
  /** State hashes taken just before the step of a few ticks, as [tick, hash]. */
  checkpoints: [number, string][];
  endTick: number;
  outcome: GameState["outcome"];
  endHash: string;
}

type Draft = Omit<ReplayRecord, "endTick" | "outcome" | "endHash">;

/**
 * Records the match being played so the result screen can offer a replay.
 * It lives in memory for this page visit only, and holds at most one match.
 */
export class MatchRecorder {
  private draft: Draft | null = null;
  private finished: ReplayRecord | null = null;

  /**
   * Starts recording a match that has just begun. A match that cannot be
   * rebuilt from its start (the tutorial, or one not at tick 0) is not
   * recorded. `build` names the build that plays it, for future replay files.
   */
  begin(
    state: Readonly<GameState>,
    recordable = true,
    build = "unknown",
  ): void {
    this.finished = null;
    this.draft =
      recordable && state.tick === 0 && state.outcome === "playing"
        ? {
            formatVersion: 1,
            build,
            seed: state.seed,
            battlefield: state.map.id ?? DEFAULT_BATTLEFIELD,
            mode: state.mode ?? "skirmish",
            difficulty: state.difficulty,
            ...(state.opening === undefined ? {} : { opening: state.opening }),
            ...(state.liveSight ? { liveSight: true as const } : {}),
            commands: [],
            checkpoints: [],
          }
        : null;
  }

  /** Forgets any recording, for a match that cannot be replayed from its start. */
  clear(): void {
    this.draft = null;
    this.finished = null;
  }

  /** Records a command the engine accepted while `tick` was processed. */
  add(tick: number, command: GameCommand): void {
    const draft = this.draft;
    if (!draft) return;
    if (draft.commands.length >= MAX_RECORDED_COMMANDS) {
      this.draft = null;
      return;
    }
    draft.commands.push({ tick, command: structuredClone(command) });
  }

  /**
   * Takes a state hash on checkpoint ticks. Call after the tick's commands
   * were accepted and before the step, the same moment a replay checks it.
   */
  checkpoint(state: Readonly<GameState>): void {
    if (this.draft && state.tick % CHECKPOINT_TICKS === 0)
      this.draft.checkpoints.push([state.tick, hashState(state)]);
  }

  /** Completes the record once the match has an outcome. */
  finish(state: Readonly<GameState>): void {
    if (!this.draft || state.outcome === "playing") return;
    this.finished = {
      ...this.draft,
      endTick: state.tick,
      outcome: state.outcome,
      endHash: hashState(state),
    };
    this.draft = null;
  }

  /** The finished match, or null when none was recorded. */
  record(): ReplayRecord | null {
    return this.finished;
  }
}

export const matchRecorder = new MatchRecorder();
