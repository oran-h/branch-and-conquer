import type { GameState } from "@bac/shared";
import type { ReplayRecord } from "./record";
import { Replayer } from "./replayer";

export const REPLAY_SPEEDS = [1, 2, 4] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

/**
 * A replay being watched: the recorded match being rebuilt, the viewer's
 * controls, and the finished live match to return to when it is closed.
 */
export class ReplayPlayback {
  readonly replayer: Replayer;
  paused = false;
  speed: ReplaySpeed = 1;
  /** The tick a seek is heading for, or null when not seeking. */
  seekTarget: number | null = null;

  constructor(
    readonly record: ReplayRecord,
    /**
     * The state shown again when the replay is closed: the finished live
     * match, or the main menu's idle match for a replay opened from a file.
     */
    readonly live: GameState,
    /** Where the replay was opened, and so where closing it returns to. */
    readonly origin: "results" | "file" = "results",
  ) {
    this.replayer = new Replayer(record);
  }

  get state(): GameState {
    return this.replayer.state;
  }
  get tick(): number {
    return this.replayer.tick;
  }
  get length(): number {
    return this.record.endTick;
  }
  get seeking(): boolean {
    return this.seekTarget !== null;
  }
  /** Nothing more to play: the match ended, or the replay stopped matching. */
  get ended(): boolean {
    return this.replayer.finished;
  }
  get problem(): string | null {
    return this.replayer.mismatch;
  }

  /** Asks to jump to a tick; the match loop does the work over a few frames. */
  seek(tick: number): void {
    this.seekTarget = Math.max(0, Math.min(this.length, Math.round(tick)));
  }
}
