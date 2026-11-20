import { createGame, observe, submitCommand } from "@bac/simulation";
import type { GameState, PlayerCommand } from "@bac/shared";
import { sound } from "../audio";
import { recordCommand } from "../diagnostics";
export interface GameView {
  state: GameState;
  selected: number[];
  inspectingResult: boolean;
  paused: boolean;
  started: boolean;
  attackMode: boolean;
  patrolMode: boolean;
  message: string;
}
export const view: GameView = {
  state: createGame(),
  selected: [],
  inspectingResult: false,
  paused: false,
  started: false,
  attackMode: false,
  patrolMode: false,
  message: "Select your headquarters to produce units.",
};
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
  if (!view.started || view.paused || view.state.outcome !== "playing")
    return false;
  const input = {
    ...command,
    playerId: 0 as const,
    tick: view.state.tick,
  };
  const result = submitCommand(view.state, input);
  if (!result.ok) view.message = result.reason;
  else {
    recordCommand(input);
    view.message = "Order acknowledged.";
    sound("order");
  }
  return result.ok;
}
