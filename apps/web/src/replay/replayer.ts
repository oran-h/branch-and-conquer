import { createGame, hashState, step, submitCommand } from "@bac/simulation";
import type { GameState } from "@bac/shared";
import { formatMatchTime } from "../ui/match-summary";
import type { ReplayRecord } from "./record";

/**
 * Rebuilds a recorded match from its start by feeding the recorded commands
 * back to the engine at the ticks they were accepted. It never runs an
 * opponent, so it cannot make different decisions, and it checks itself
 * against the hashes taken during the match.
 */
export class Replayer {
  state: GameState;
  /** Why the replay stopped matching its record; null while it still does. */
  mismatch: string | null = null;
  private cursor = 0;
  private readonly checkpoints: Map<number, string>;

  constructor(readonly record: ReplayRecord) {
    this.checkpoints = new Map(record.checkpoints);
    this.state = this.fresh();
  }

  private fresh(): GameState {
    const { seed, battlefield, mode, difficulty, opening, liveSight } =
      this.record;
    return createGame(seed, battlefield, mode, difficulty, opening, liveSight);
  }

  get tick(): number {
    return this.state.tick;
  }

  /** Whether there is nothing more to play: the end or a mismatch. */
  get finished(): boolean {
    return (
      this.mismatch !== null ||
      this.state.outcome !== "playing" ||
      this.state.tick >= this.record.endTick
    );
  }

  /** Whether the whole record was played and ended exactly as recorded. */
  get verified(): boolean {
    return this.mismatch === null && this.finished;
  }

  /** Starts again from the first tick. */
  rewind(): void {
    this.state = this.fresh();
    this.cursor = 0;
    this.mismatch = null;
  }

  /**
   * Submits the commands recorded for the tick about to run, then checks the
   * state against the recorded hash when there is one. Call before `step`.
   */
  applyCommands(): void {
    const { commands } = this.record;
    const tick = this.state.tick;
    for (;;) {
      const next = commands[this.cursor];
      if (!next || next.tick > tick) break;
      this.cursor++;
      if (next.tick < tick) {
        this.fail(`An order is out of sequence at ${formatMatchTime(tick)}.`);
        return;
      }
      if (!submitCommand(this.state, structuredClone(next.command)).ok) {
        this.fail(`A recorded order was refused at ${formatMatchTime(tick)}.`);
        return;
      }
    }
    const expected = this.checkpoints.get(tick);
    if (expected !== undefined && hashState(this.state) !== expected)
      this.fail(
        `The match differs from its record at ${formatMatchTime(tick)}.`,
      );
  }

  /** Call after `step`: checks the final state when the end is reached. */
  afterStep(): void {
    if (this.mismatch !== null) return;
    const { endTick, outcome, endHash } = this.record;
    if (this.state.outcome === "playing" && this.state.tick < endTick) return;
    if (
      this.state.tick !== endTick ||
      this.state.outcome !== outcome ||
      hashState(this.state) !== endHash
    )
      this.fail("The replay ended differently from the recorded match.");
  }

  /** One tick without any display work; used to jump through the match. */
  stepSilently(): void {
    this.applyCommands();
    if (this.mismatch !== null) return;
    step(this.state);
    this.afterStep();
  }

  private fail(message: string): void {
    this.mismatch ??= message;
  }
}
