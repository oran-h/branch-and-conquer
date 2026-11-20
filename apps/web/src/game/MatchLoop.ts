import { TICKS_PER_SECOND } from "@bac/shared";
import { step, submitCommand, type DamageObserver } from "@bac/simulation";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  capturePositions,
  type PreviousPosition,
} from "../rendering/sentinel-stride";
import { crystalIncome } from "./crystal-income";
import { attackAlerts } from "./attack-alerts";
import { view } from "./session";
import { recordCommand } from "../diagnostics";

/** Largest synthetic advance in one call: ten minutes of game time. */
export const MAX_STEP_TICKS = 10 * 60 * TICKS_PER_SECOND;

export interface StepResult {
  advanced: number;
  tick: number;
  outcome: typeof view.state.outcome;
}

export class MatchLoop {
  private accumulator = 0;
  private readonly opponent = new SkirmishOpponent();
  private readonly damageObserver: DamageObserver = {
    owner: 0,
    hit: (victim) => attackAlerts.record(victim, view.state.tick),
  };
  previousPositions = new Map<number, PreviousPosition>();
  get interpolation(): number {
    if (view.paused || view.state.outcome !== "playing") return 1;
    return this.accumulator / (1000 / TICKS_PER_SECOND);
  }

  /** One simulation tick, shared by real-time play and synthetic stepping. */
  private tick(): void {
    this.previousPositions = capturePositions(
      view.state.entities,
      this.previousPositions,
    );
    for (const command of this.opponent.commands(view.state, 1)) {
      if (submitCommand(view.state, command).ok) recordCommand(command);
    }
    step(view.state, this.damageObserver);
    crystalIncome.sample(view.state.tick, view.state.players[0].gathered);
  }

  /**
   * Real-time play: runs as many ticks as the elapsed frame time allows.
   * `speed` scales how much game time that frame time is worth (0.5 runs
   * half as many ticks, 1.5 half again as many); every tick is unchanged.
   */
  advance(delta: number, speed = 1): boolean {
    if (view.started && !view.paused && view.state.outcome === "playing") {
      if (document.hidden) {
        this.accumulator = 0;
        return false;
      }
      const factor = Number.isFinite(speed) && speed > 0 ? speed : 1;
      this.accumulator += Math.min(delta, 250) * factor;
      while (
        this.accumulator >= 1000 / TICKS_PER_SECOND &&
        view.state.outcome === "playing"
      ) {
        this.tick();
        this.accumulator -= 1000 / TICKS_PER_SECOND;
      }
    }
    return true;
  }

  /**
   * Synthetic stepping for development tests. Runs exactly `count` ticks
   * through the same path as real-time play, independent of frame timing.
   * Works while paused (pause only stops the real-time clock), does nothing
   * before the match starts, and stops at the tick where the match ends.
   */
  stepTicks(count: number): StepResult {
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_STEP_TICKS)
      throw new RangeError(
        `ticks must be an integer from 1 to ${MAX_STEP_TICKS}`,
      );
    let advanced = 0;
    while (
      advanced < count &&
      view.started &&
      view.state.outcome === "playing"
    ) {
      this.tick();
      advanced++;
    }
    return { advanced, tick: view.state.tick, outcome: view.state.outcome };
  }

  reset(): void {
    this.accumulator = 0;
    this.previousPositions.clear();
    attackAlerts.reset();
    crystalIncome.reset();
  }
}
