import { TICKS_PER_SECOND, type GameCommand, type PlayerId } from "@bac/shared";
import {
  observe,
  step,
  submitCommand,
  type DamageObserver,
  sandboxOpponentActive,
} from "@bac/simulation";
import {
  LaboratoryPolicy,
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
import { resetVoice, voiceHit, voiceTick } from "../voice/voice-announcer";
import type { ReplayPlayback } from "../replay/playback";
import { matchRecorder } from "../replay/record";

/** Largest synthetic advance in one call: ten minutes of game time. */
export const MAX_STEP_TICKS = 10 * 60 * TICKS_PER_SECOND;
/** Whether a modal dialog is open; those pause the match while they are. */
const pausingDialogOpen = (): boolean =>
  document.querySelector("dialog[open]") !== null;
/** Longest a frame spends jumping through a replay before drawing again. */
const SEEK_BUDGET_MS = 40;
/**
 * Maximum wall-clock time a single real-time frame spends running simulation
 * ticks before yielding to draw and process input. At least one tick still runs
 * when enough game time has accumulated, so ticks are never skipped.
 */
export const FRAME_SIM_BUDGET_MS = 40;
const defaultFrameBudget = (): number =>
  typeof requestAnimationFrame === "function" ? FRAME_SIM_BUDGET_MS : Infinity;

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
  private readonly laboratoryPolicy = new LaboratoryPolicy();
  /** The guided first match being played, if any (#182). */
  tutorial: Tutorial | null = null;
  private completionAcknowledged = false;
  private readonly damageObserver: DamageObserver = {
    owner: 0,
    hit: (victim) => {
      attackAlerts.record(victim, view.state.tick);
      voiceHit(victim);
      eventFeed.attack(victim, view.state.tick);
    },
  };
  previousPositions = new Map<number, PreviousPosition>();
  /** Whether a tutorial step holds the battlefield still for an order. */
  get holding(): boolean {
    return (
      this.tutorial !== null &&
      (this.tutorial.step === null
        ? !this.completionAcknowledged
        : this.tutorial.holding(view.state))
    );
  }
  continueTutorial(): void {
    if (this.tutorial?.step === null) {
      this.completionAcknowledged = true;
      view.tutorialCompletionHold = false;
    }
  }
  /**
   * Called when a replay jumps to a new state, so the view can drop what it
   * drew for the old one.
   */
  onReplayJump: (() => void) | null = null;
  get interpolation(): number {
    const frozen = view.replay
      ? view.replay.paused || view.replay.seeking || pausingDialogOpen()
      : view.paused;
    if (frozen || view.state.outcome !== "playing" || this.holding) return 1;
    return this.accumulator / (1000 / TICKS_PER_SECOND);
  }

  /** One simulation tick, shared by real-time play and synthetic stepping. */
  private tick(): void {
    this.previousPositions = capturePositions(
      view.state.entities,
      this.previousPositions,
    );
    const replay = view.replay;
    if (replay) {
      // A replay feeds back what both sides did; nothing decides anew.
      replay.replayer.applyCommands();
    } else {
      // During a tutorial the opponent only does what the tutorial asks; once
      // it is complete, the opponent plays as in any skirmish. Survival uses
      // its wave controller instead (#230). In a combat laboratory (#629) the
      // policy plays both squads, blue first, exactly as `playLaboratory`
      // does headless, so the fight on screen is the same fight.
      const deciders: (() => GameCommand[])[] =
        this.tutorial && this.tutorial.step !== null
          ? [() => this.tutorial!.commands(view.state)]
          : view.state.mode === "laboratory"
            ? [0, 1].map(
                (side) => () =>
                  this.laboratoryPolicy.commands(view.state, side as PlayerId),
              )
            : view.state.mode === "sandbox"
              ? // Sandbox (#725): red plans only when its opponent is Active.
                sandboxOpponentActive(view.state)
                ? [() => this.opponent.commands(view.state, 1)]
                : []
              : view.state.mode === "survival"
                ? [() => this.survivalOpponent.commands(view.state, 1)]
                : view.state.mode === "naval"
                  ? [() => this.navalOpponent.commands(view.state, 1)]
                  : [() => this.opponent.commands(view.state, 1)];
      for (const decide of deciders)
        for (const command of decide()) {
          if (submitCommand(view.state, command).ok) {
            recordCommand(command);
            matchRecorder.add(view.state.tick, command);
          }
        }
      matchRecorder.checkpoint(view.state);
    }
    const drop = view.state.supplyDrop;
    const tick = view.state.tick;
    step(view.state, this.damageObserver);
    if (replay) replay.replayer.afterStep();
    else matchRecorder.finish(view.state);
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
    const seen = observe(view.state, 0);
    eventFeed.record(seen);
    voiceTick(seen);
    supplyDropOutcomes.observe(drop, view.state.supplyDrop, view.state.tick);
    this.tutorial?.update(view.state);
    if (this.tutorial?.step === null && !this.completionAcknowledged)
      view.tutorialCompletionHold = true;
    crystalIncome.sample(view.state.tick, view.state.players[0].gathered);
  }

  /**
   * Real-time play: runs as many ticks as the elapsed frame time allows.
   * `speed` scales how much game time that frame time is worth (0.5 runs
   * half as many ticks, 1.5 half again as many); every tick is unchanged.
   * A tutorial's fast-forward multiplies it.
   */
  advance(
    delta: number,
    speed = 1,
    budgetMs: number = defaultFrameBudget(),
  ): boolean {
    if (view.replay) {
      this.advanceReplay(view.replay, delta, budgetMs);
      return true;
    }
    if (view.started && !view.paused && view.state.outcome === "playing") {
      if (document.hidden) {
        this.accumulator = 0;
        return false;
      }
      const factor = Number.isFinite(speed) && speed > 0 ? speed : 1;
      const tickMs = 1000 / TICKS_PER_SECOND;
      const maxAccumulated = 250 * factor * (this.tutorial?.speed ?? 1);
      // A tutorial fast-forwards its waits for training, construction and the
      // enemy's approach on top of the chosen game speed (Fast × 4 = 6×).
      this.accumulator = Math.min(
        this.accumulator +
          Math.min(delta, 250) * factor * (this.tutorial?.speed ?? 1),
        maxAccumulated,
      );
      const deadline = Number.isFinite(budgetMs)
        ? performance.now() + budgetMs
        : Infinity;
      let ran = 0;
      while (this.accumulator >= tickMs && view.state.outcome === "playing") {
        if (this.holding) {
          this.accumulator = 0;
          break;
        }
        this.tick();
        this.accumulator -= tickMs;
        ran++;
        if (ran > 0 && performance.now() >= deadline) break;
      }
    }
    return true;
  }

  /**
   * Plays the replay in real time at its own speed (1×, 2× or 4×), or works
   * towards the tick a seek asked for. Every tick goes through `tick`, so the
   * feed, alerts and effects behave as in the match.
   */
  private advanceReplay(
    replay: ReplayPlayback,
    delta: number,
    budgetMs: number,
  ): void {
    if (document.hidden || pausingDialogOpen()) {
      // A dialog that pauses the match (Field manual, Settings, Almanac) holds
      // the replay too; it carries on from the same tick when the dialog closes,
      // and whether the replay was paused is left as the player set it.
      this.accumulator = 0;
      return;
    }
    if (replay.seekTarget !== null) {
      this.seekReplay(replay, replay.seekTarget);
      return;
    }
    if (replay.paused || replay.ended) {
      this.accumulator = 0;
      return;
    }
    const tickMs = 1000 / TICKS_PER_SECOND;
    const maxAccumulated = 250 * replay.speed;
    this.accumulator = Math.min(
      this.accumulator + Math.min(delta, 250) * replay.speed,
      maxAccumulated,
    );
    const deadline = Number.isFinite(budgetMs)
      ? performance.now() + budgetMs
      : Infinity;
    while (this.accumulator >= tickMs && !replay.ended) {
      this.tick();
      this.accumulator -= tickMs;
      if (performance.now() >= deadline) break;
    }
    if (replay.ended) this.accumulator = 0;
  }

  /**
   * Jumps through the replay without drawing, for at most a few milliseconds
   * a frame so the page stays responsive. A target behind the current tick
   * starts again from the first tick; that is the whole cost of seeking.
   */
  private seekReplay(replay: ReplayPlayback, target: number): void {
    const { replayer } = replay;
    if (target < replayer.tick) {
      replayer.rewind();
      view.state = replayer.state;
      this.clearDisplayState();
      this.onReplayJump?.();
    }
    const deadline = performance.now() + SEEK_BUDGET_MS;
    while (replayer.tick < target && !replayer.finished) {
      replayer.stepSilently();
      if (performance.now() >= deadline) break;
    }
    if (replayer.tick >= target || replayer.finished) {
      replay.seekTarget = null;
      this.clearDisplayState();
      this.onReplayJump?.();
    }
  }

  /** Forgets what the feed, alerts and income meter saw of another state. */
  clearDisplayState(): void {
    this.accumulator = 0;
    this.previousPositions.clear();
    attackAlerts.reset();
    eventFeed.reset();
    resetVoice();
    supplyDropOutcomes.reset();
    crystalIncome.reset();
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
    this.completionAcknowledged = false;
    view.tutorialCompletionHold = false;
    this.clearDisplayState();
  }
}
