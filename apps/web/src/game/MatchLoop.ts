import { TICKS_PER_SECOND } from "@bac/shared";
import {
  observe,
  step,
  submitCommand,
  type DamageObserver,
} from "@bac/simulation";
import {
  NavalOpponent,
  SkirmishOpponent,
  SurvivalOpponent,
  type Tutorial,
} from "@bac/computer-ai";
import {
  capturePositions,
  type PreviousPosition,
} from "../rendering/sentinel-stride";
import { crystalIncome } from "./crystal-income";
import { attackAlerts } from "./attack-alerts";
import { eventFeed } from "./event-feed";
import { supplyDropOutcomes } from "./supply-drop-outcome";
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
  private readonly navalOpponent = new NavalOpponent();
  private readonly survivalOpponent = new SurvivalOpponent();
  /** The guided first match being played, if any (#182). */
  tutorial: Tutorial | null = null;
  private readonly damageObserver: DamageObserver = {
    owner: 0,
    hit: (victim) => attackAlerts.record(victim, view.state.tick),
  };
  previousPositions = new Map<number, PreviousPosition>();
  /** Whether a tutorial step holds the battlefield still for an order. */
  get holding(): boolean {
    return this.tutorial?.holding(view.state) ?? false;
  }
  get interpolation(): number {
    if (view.paused || view.state.outcome !== "playing" || this.holding)
      return 1;
    return this.accumulator / (1000 / TICKS_PER_SECOND);
  }

  /** One simulation tick, shared by real-time play and synthetic stepping. */
  private tick(): void {
    this.previousPositions = capturePositions(
      view.state.entities,
      this.previousPositions,
    );
    // During a tutorial the opponent only does what the tutorial asks; once
    // it is complete, the opponent plays as in any skirmish. Survival uses
    // its wave controller instead (#230).
    const opponent =
      this.tutorial && this.tutorial.step !== null
        ? this.tutorial.commands(view.state)
        : view.state.mode === "survival"
          ? this.survivalOpponent.commands(view.state, 1)
          : view.state.mode === "naval"
            ? this.navalOpponent.commands(view.state, 1)
            : this.opponent.commands(view.state, 1);
    for (const command of opponent) {
      if (submitCommand(view.state, command).ok) recordCommand(command);
    }
    const drop = view.state.supplyDrop;
    const tick = view.state.tick;
    step(view.state, this.damageObserver);
    if (
      view.state.events.some(
        (event) =>
          event.tick === tick &&
          event.owner === 0 &&
          event.type === "clear-unreachable",
      )
    )
      view.message =
        "The Bulldozer cannot reach this rock. Clear order cancelled.";
    eventFeed.record(observe(view.state, 0));
    supplyDropOutcomes.observe(drop, view.state.supplyDrop, view.state.tick);
    this.tutorial?.update(view.state);
    crystalIncome.sample(view.state.tick, view.state.players[0].gathered);
  }

  /**
   * Real-time play: runs as many ticks as the elapsed frame time allows.
   * `speed` scales how much game time that frame time is worth (0.5 runs
   * half as many ticks, 1.5 half again as many); every tick is unchanged.
   * A tutorial's fast-forward multiplies it.
   */
  advance(delta: number, speed = 1): boolean {
    if (view.started && !view.paused && view.state.outcome === "playing") {
      if (document.hidden) {
        this.accumulator = 0;
        return false;
      }
      const factor = Number.isFinite(speed) && speed > 0 ? speed : 1;
      // A tutorial fast-forwards its waits for training, construction and the
      // enemy's approach on top of the chosen game speed (Fast × 4 = 6×).
      this.accumulator +=
        Math.min(delta, 250) * factor * (this.tutorial?.speed ?? 1);
      while (
        this.accumulator >= 1000 / TICKS_PER_SECOND &&
        view.state.outcome === "playing"
      ) {
        if (this.holding) {
          this.accumulator = 0;
          break;
        }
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
   * before the match starts, and stops at the tick where the match ends or
   * where a tutorial step starts holding for the player's order.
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
      view.state.outcome === "playing" &&
      !this.holding
    ) {
      this.tick();
      advanced++;
    }
    return { advanced, tick: view.state.tick, outcome: view.state.outcome };
  }

  /** Starts a new match: a tutorial when one is given, else a skirmish. */
  reset(tutorial: Tutorial | null = null): void {
    this.tutorial = tutorial;
    this.accumulator = 0;
    this.previousPositions.clear();
    attackAlerts.reset();
    eventFeed.reset();
    supplyDropOutcomes.reset();
    crystalIncome.reset();
  }
}
