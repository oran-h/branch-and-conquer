import {
  commandCost,
  createGame,
  observe,
  submitCommand,
} from "@bac/simulation";
import type { GameState, PlayerCommand } from "@bac/shared";
import { sound } from "../audio";
import { recordCommand } from "../diagnostics";
import type { ReplayPlayback } from "../replay/playback";
import { matchRecorder } from "../replay/record";
import { matchSeed } from "./match-seed";
export interface GameView {
  state: GameState;
  selected: number[];
  inspectingResult: boolean;
  paused: boolean;
  tutorialCompletionHold: boolean;
  started: boolean;
  attackMode: boolean;
  patrolMode: boolean;
  message: string;
  /**
   * The match began as the tutorial (#182), with its unlimited money and
   * passive opponent. It stays so for the whole run, through the tutorial's
   * restart and "Keep playing this match", and keeps the result out of
   * personal bests; only a new ordinary match clears it.
   */
  practice: boolean;
  /**
   * The replay of the finished match being watched, or null. While it is set,
   * `state` is the replay's own state and `paused` stays true, so every
   * control that waits for an unpaused match refuses orders.
   */
  replay: ReplayPlayback | null;
  /**
   * The match was continued from the save slot (#147). The slot is cleared
   * when this match ends, so Continue never replays a finished match.
   */
  resumedFromSave: boolean;
}
export const view: GameView = {
  state: createGame(matchSeed()),
  selected: [],
  inspectingResult: false,
  paused: false,
  tutorialCompletionHold: false,
  started: false,
  attackMode: false,
  patrolMode: false,
  message: "Select your headquarters to produce units.",
  practice: false,
  replay: null,
  resumedFromSave: false,
};

/** Pauses or resumes the match, or the replay being watched. */
export function togglePause(): void {
  if (view.replay) view.replay.paused = !view.replay.paused;
  else if (view.started && view.state.outcome === "playing")
    view.paused = !view.paused;
}
/**
 * What the player may see: the battlefield through their own exploration.
 * Everything drawn or clickable reads this rather than the full state, so the
 * screen never shows more than the opponent is allowed to know.
 */
export function observed(): GameState {
  return observe(view.state, 0);
}
/** Submits a player command; returns whether it was accepted. */
export function issue(command: PlayerCommand): boolean {
  if (
    view.replay ||
    !view.started ||
    view.paused ||
    view.tutorialCompletionHold ||
    view.state.outcome !== "playing"
  )
    return false;
  const input = {
    ...command,
    playerId: 0 as const,
    tick: view.state.tick,
  };
  // Priced before submitting: a repair's price depends on the damage now.
  const spends = commandCost(view.state, command) > 0;
  const result = submitCommand(view.state, input);
  if (!result.ok) {
    view.message = result.reason;
    sound("error");
  } else {
    recordCommand(input);
    matchRecorder.add(view.state.tick, input);
    view.message = "Order acknowledged.";
    // The cash register for anything that spends credits; a beep otherwise.
    sound(
      command.type === "build"
        ? "deploy"
        : command.type === "cancel" || command.type === "cancel-build"
          ? "cancel"
          : spends
            ? "purchase"
            : "order",
    );
  }
  return result.ok;
}
