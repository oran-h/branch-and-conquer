import type { GameState } from "@bac/shared";
import {
  SAVE_KEY,
  canSave,
  saveGame,
  type SaveStore,
  type SavedControlGroups,
} from "./saved-game";

/**
 * Save without leaving (#722): stores the match in a slot and keeps playing.
 * `saveGame` only serializes, so the live match is untouched, and a refused
 * write leaves the slot's previous text. Returns the stored text so the
 * session can recognise its own checkpoint later.
 */
export function saveCheckpoint(
  state: GameState,
  practice: boolean,
  store: SaveStore | undefined,
  now: number = Date.now(),
  controlGroups?: SavedControlGroups,
): { ok: true; contents: string; tick: number } | { ok: false } {
  if (!canSave(state, practice) || !saveGame(state, store, now, controlGroups))
    return { ok: false };
  try {
    const contents = store?.getItem(SAVE_KEY);
    if (contents) return { ok: true, contents, tick: state.tick };
  } catch {
    // Stored, but cannot be read back: report it as not saved.
  }
  return { ok: false };
}

/**
 * When a match resumed from a slot ends, that slot is cleared so Continue
 * never offers a finished match, but only while it still holds the exact
 * text that was loaded. A checkpoint saved over it during the match, or
 * anything else written there since, is kept. Unreadable storage keeps it.
 */
export function loadedSaveUnchanged(
  loaded: { contents: string },
  store: SaveStore | undefined,
): boolean {
  try {
    return !!store && store.getItem(SAVE_KEY) === loaded.contents;
  } catch {
    return false;
  }
}
