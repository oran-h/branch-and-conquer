import {
  commandCost,
  createGame,
  observe,
  submitCommand,
} from "@bac/simulation";
import type { Battlefield, GameState, PlayerCommand } from "@bac/shared";
import { sound } from "../audio";
import { recordCommand } from "../diagnostics";
import type { ReplayPlayback } from "../replay/playback";
import { matchRecorder } from "../replay/record";
import { matchSeed } from "./match-seed";
export interface GameView {
  state: GameState;
  selected: number[];
  /** Monotonic UI counter incremented only when `selected` changes (#565). */
  readonly selectionVersion: number;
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
let selectedIds: number[] = [];
let selectionVersion = 0;

/**
 * Replaces the UI selection only when its ordered IDs actually change (#565).
 * Returns true when `view.selected` changed and `view.selectionVersion` rose.
 */
export function setSelection(ids: readonly number[]): boolean {
  if (
    ids.length === selectedIds.length &&
    ids.every((id, index) => id === selectedIds[index])
  )
    return false;
  selectedIds = [...ids];
  selectionVersion += 1;
  return true;
}

/**
 * Clears the UI selection and unconditionally advances `view.selectionVersion`
 * so match resets and replay transitions invalidate cached selection state.
 */
export function resetSelection(): void {
  selectedIds = [];
  selectionVersion += 1;
}

export const view: GameView = {
  state: createGame(matchSeed()),
  get selected(): number[] {
    return selectedIds;
  },
  set selected(ids: number[]) {
    setSelection(ids);
  },
  get selectionVersion(): number {
    return selectionVersion;
  },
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
  // The combat laboratory is watched, not played (#629): the spectator sees
  // both squads and the whole arena. Only the drawing changes; the squads'
  // own decisions still go through `observe` in their policy.
  if (view.state.mode === "laboratory") return spectated(view.state);
  return observe(view.state, 0);
}
type RefusalListener = (reason: string) => void;
const refusalListeners = new Set<RefusalListener>();

/**
 * Shows why the player's action was refused (a rejected command, or a check
 * the interface runs before submitting one) and tells listeners such as the
 * voice announcer.
 */
export function refuse(reason: string): void {
  view.message = reason;
  for (const listener of refusalListeners) listener(reason);
}

/** Calls `listener` with every refusal reason; returns an unsubscribe. */
export function onRefusal(listener: RefusalListener): () => void {
  refusalListeners.add(listener);
  return () => refusalListeners.delete(listener);
}

let openArena: { tiles: number; explored: GameState["explored"] } | null = null;
/** The state with every arena tile explored by both sides, for drawing only. */
function spectated(state: GameState): GameState {
  const tiles = state.map.width * state.map.height;
  if (openArena?.tiles !== tiles) {
    const all = Array<number>(tiles).fill(1);
    openArena = { tiles, explored: [all, all] };
  }
  return { ...state, map: drawnMap(state), explored: openArena.explored };
}

const arenaMaps = new WeakMap<Battlefield, Battlefield>();
/**
 * The map as drawn. A laboratory arena is Verdant Divide's grid made open and
 * level, so Verdant Divide's painted backdrop and scenery would not match it:
 * it is drawn like a generated map instead, from its own open terrain (#629).
 */
export function drawnMap(state: Pick<GameState, "mode" | "map">): Battlefield {
  if (state.mode !== "laboratory") return state.map;
  let arena = arenaMaps.get(state.map);
  if (!arena) {
    arena = { ...state.map, id: "random" };
    arenaMaps.set(state.map, arena);
  }
  return arena;
}
/** Submits a player command; returns whether it was accepted. */
export function issue(
  command: PlayerCommand,
  options?: { silent?: boolean },
): boolean {
  if (
    view.replay ||
    !view.started ||
    view.paused ||
    view.tutorialCompletionHold ||
    view.state.outcome !== "playing"
  )
    return false;
  // Both laboratory squads play themselves, so a rerun is the same fight.
  if (view.state.mode === "laboratory") {
    view.message =
      "Combat laboratory: both squads fight on their own. Use Rerun to compare.";
    sound("error");
    return false;
  }
  const input = {
    ...command,
    playerId: 0 as const,
    tick: view.state.tick,
  };
  // Priced before submitting: a repair's price depends on the damage now.
  const spends = commandCost(view.state, command) > 0;
  const result = submitCommand(view.state, input);
  if (!result.ok) {
    refuse(result.reason);
    if (!options?.silent) sound("error");
  } else {
    recordCommand(input);
    matchRecorder.add(view.state.tick, input);
    view.message = "Order acknowledged.";
    // The cash register for anything that spends credits; a beep otherwise.
    if (!options?.silent)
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
