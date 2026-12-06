import { describe, expect, it } from "vitest";
import {
  createGame,
  createLaboratory,
  hashState,
  restore,
  serialize,
  submitCommand,
} from "../../packages/simulation/src";
import { tileCenter } from "../../packages/content/src";
import type { GameState } from "../../packages/shared/src";
import { advance } from "../../packages/testing/src/index";
import {
  loadedSaveUnchanged,
  saveCheckpoint,
} from "../../apps/web/src/save-checkpoint";
import {
  loadSavedGame,
  saveGame,
  type SaveStore,
} from "../../apps/web/src/saved-game";

// #722: Save in the pause menu stores a checkpoint and keeps the player in
// the same match. Saving must not touch the live match, a refused write must
// keep the previous save, and a checkpoint must survive the end of a match
// that was resumed from the same slot.

function memoryStore(initial?: string): SaveStore & { text: string | null } {
  const store = {
    text: initial ?? null,
    getItem: () => store.text,
    setItem: (_key: string, value: string) => {
      store.text = value;
    },
    removeItem: () => {
      store.text = null;
    },
  };
  return store;
}

/** Before a battle: the opening has run and an attack order is pending. */
function beforeBattle(): GameState {
  const state = createGame(77);
  advance(state, 400, [1]);
  submitCommand(state, {
    type: "attack-move",
    playerId: 0,
    tick: state.tick,
    entityIds: [3, 4, 5],
    destination: tileCenter(30, 20),
  });
  return state;
}

describe("saving a checkpoint without leaving", () => {
  it("stores the match and leaves the live match exactly as it was", () => {
    const state = beforeBattle();
    const untouched = restore(serialize(state));
    const store = memoryStore();
    const result = saveCheckpoint(state, false, store, 5);
    expect(result).toEqual({ ok: true, contents: store.text, tick: 400 });
    expect(hashState(state)).toBe(hashState(untouched));
    // Playing on after the save matches a match that never saved.
    advance(state, 300, [1]);
    advance(untouched, 300, [1]);
    expect(hashState(state)).toBe(hashState(untouched));
  });

  it("reloads the pre-battle state after the match has moved on", () => {
    const state = beforeBattle();
    const atSave = hashState(state);
    const store = memoryStore();
    expect(saveCheckpoint(state, false, store).ok).toBe(true);
    advance(state, 600, [1]);
    expect(hashState(state)).not.toBe(atSave);
    const reloaded = loadSavedGame(store);
    expect(reloaded.ok).toBe(true);
    if (reloaded.ok) {
      expect(reloaded.state.tick).toBe(400);
      expect(hashState(reloaded.state)).toBe(atSave);
    }
  });

  it("keeps the previous save when storage refuses the write", () => {
    const store = memoryStore();
    saveGame(createGame(3), store, 1);
    const previous = store.text;
    const full: SaveStore = {
      ...store,
      setItem: () => {
        throw new DOMException("quota", "QuotaExceededError");
      },
    };
    const state = beforeBattle();
    const before = hashState(state);
    expect(saveCheckpoint(state, false, full)).toEqual({ ok: false });
    expect(saveCheckpoint(state, false, undefined)).toEqual({ ok: false });
    expect(store.text).toBe(previous);
    expect(hashState(state)).toBe(before);
  });

  it("refuses a tutorial run, a laboratory fight and a finished match", () => {
    const store = memoryStore("previous");
    const lab = createLaboratory({ squads: [["soldier"], ["soldier"]] });
    const finished = createGame(1);
    finished.outcome = "blue";
    expect(saveCheckpoint(createGame(1), true, store).ok).toBe(false);
    expect(saveCheckpoint(lab, false, store).ok).toBe(false);
    expect(saveCheckpoint(finished, false, store).ok).toBe(false);
    expect(store.text).toBe("previous");
  });
});

describe("ending a match resumed from a slot", () => {
  it("clears the slot it was loaded from while that save is unchanged", () => {
    const store = memoryStore("loaded save");
    expect(loadedSaveUnchanged({ contents: "loaded save" }, store)).toBe(true);
  });

  it("keeps a checkpoint saved over that slot during the match", () => {
    const state = beforeBattle();
    const store = memoryStore();
    saveGame(state, store, 1);
    const loaded = { contents: store.text! };
    advance(state, 100, [1]);
    const checkpoint = saveCheckpoint(state, false, store, 2);
    expect(checkpoint.ok).toBe(true);
    expect(loadedSaveUnchanged(loaded, store)).toBe(false);
    expect(store.text).toBe(checkpoint.ok ? checkpoint.contents : "");
  });

  it("leaves an emptied slot and unavailable storage alone", () => {
    expect(loadedSaveUnchanged({ contents: "x" }, memoryStore())).toBe(false);
    expect(loadedSaveUnchanged({ contents: "x" }, undefined)).toBe(false);
    const blocked: SaveStore = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {},
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadedSaveUnchanged({ contents: "x" }, blocked)).toBe(false);
  });
});
