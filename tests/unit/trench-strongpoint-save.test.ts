import { describe, expect, it } from "vitest";
import { TRENCH_COST } from "../../packages/content/src";
import { TERRAIN_ROCK, type GameState } from "../../packages/shared/src";
import {
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
  tileOf,
} from "../../packages/simulation/src";
import {
  loadSavedGame,
  parseSavedGame,
  rulesFingerprint,
  SAVE_BEHAVIOR_VERSION,
  SAVE_FORMAT,
  saveGame,
  type SavedGame,
} from "../../apps/web/src/saved-game";

/** #818 changes placement code, not the format, content or map fingerprint. */
function envelope(state: GameState): string {
  const saved: SavedGame = {
    format: SAVE_FORMAT,
    behaviorVersion: SAVE_BEHAVIOR_VERSION,
    rules: rulesFingerprint(),
    battlefield: "verdant-divide",
    mode: "skirmish",
    tick: state.tick,
    savedAt: 1,
    snapshot: serialize(state),
  };
  return JSON.stringify(saved);
}

describe("loading a pre-#818 strongpoint trench save", () => {
  it.each([0, 1] as const)(
    "keeps player %i's existing trench and payment through the real save loader",
    (owner) => {
      const state = createGame(42);
      const strongpoint = state.garrisons![0]!;
      const { tileX, tileY } = tileOf(strongpoint);
      // Keep the authored map: the web loader also checks the map layout.
      expect(parseSavedGame(envelope(state)).ok).toBe(true);
      expect(state.map.terrain[tileY * state.map.width + tileX]).toBe(0);

      // Reconstruct a formerly legal completed dig and its paid cost. The
      // prior rules allowed this record; the new command must remain refused.
      state.players[owner].credits = 1000 - TRENCH_COST;
      state.trenches.push({ owner, tileX, tileY });
      const text = envelope(state);
      const store = {
        getItem: () => text,
        setItem: () => {
          throw new Error("Loading must not rewrite the saved slot");
        },
        removeItem: () => {
          throw new Error("Loading must not delete the saved slot");
        },
      };
      const loaded = loadSavedGame(store);

      expect(loaded.ok).toBe(true);
      if (!loaded.ok) throw new Error(loaded.reason);
      expect(loaded.state.trenches).toEqual(state.trenches);
      expect(loaded.state.players[owner].credits).toBe(1000 - TRENCH_COST);
      expect(loaded.state.tick).toBe(state.tick);
      expect(loaded.state.garrisons).toEqual(state.garrisons);

      // The legacy exception must survive a new save as well: there is no
      // version marker that disappears after the first successful load.
      let savedAgain: string | null = null;
      const nextSlot = {
        getItem: () => savedAgain,
        setItem: (_key: string, value: string) => {
          savedAgain = value;
        },
        removeItem: () => {
          savedAgain = null;
        },
      };
      expect(saveGame(loaded.state, nextSlot, 2)).toBe(true);
      const reloaded = loadSavedGame(nextSlot);
      expect(reloaded.ok).toBe(true);
      if (!reloaded.ok) throw new Error(reloaded.reason);
      expect(hashState(reloaded.state)).toBe(hashState(loaded.state));
      for (let tick = 0; tick < 40; tick++) {
        step(loaded.state);
        step(reloaded.state);
        expect(hashState(reloaded.state)).toBe(hashState(loaded.state));
      }
      expect(reloaded.state.trenches).toEqual(state.trenches);
      expect(reloaded.state.players[owner].credits).toBe(1000 - TRENCH_COST);
    },
  );

  it.each([0, 1] as const)(
    "still rejects invalid terrain and ordinary building overlaps for player %i",
    (owner) => {
      for (const obstacle of ["terrain", "building"] as const) {
        const state = createGame(42);
        const point = state.garrisons![0]!;
        const { tileX, tileY } = tileOf(point);
        state.trenches.push({ owner, tileX, tileY });
        if (obstacle === "terrain")
          state.map.terrain[tileY * state.map.width + tileX] = TERRAIN_ROCK;
        else spawnEntity(state, "wall", owner, point);

        // Check restore directly too: invalid terrain must fail the trench
        // rule, not merely the web loader's later authored-map comparison.
        expect(() => restore(serialize(state))).toThrow("Invalid trench site");
        expect(parseSavedGame(envelope(state))).toEqual({
          ok: false,
          reason: "The saved game is damaged.",
        });
      }
    },
  );
});
