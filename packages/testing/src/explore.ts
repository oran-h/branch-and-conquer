import type { GameState } from "@bac/shared";
import { createGame } from "@bac/simulation";

/**
 * Marks every tile explored for both players. For isolated scenarios that
 * measure weapons, movement or balance rather than scouting: without it, an
 * order on a target the attacker has not explored is refused, and units and
 * defenses do not acquire enemies on unexplored ground (see fog-of-war.test.ts).
 *
 * It also puts every tile in sight, which matters only with live sight
 * (#358): it stands in for the sight of the first tick, since sight is
 * worked out at the end of each tick, after a scenario places its units.
 */
export function exploreAll(state: GameState): GameState {
  const all = () => state.map.terrain.map(() => 1);
  state.explored = [all(), all()];
  state.visible = [all(), all()];
  return state;
}

/** `createGame` with live sight on (#358), for the live-sight scenarios. */
export function createLiveGame(
  ...args: Partial<Parameters<typeof createGame>>
): GameState {
  const [seed, battlefield, mode, difficulty, opening] = args;
  return createGame(seed, battlefield, mode, difficulty, opening, true);
}
