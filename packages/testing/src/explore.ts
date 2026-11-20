import type { GameState } from "@bac/shared";

/**
 * Marks every tile explored for both players. For isolated scenarios that
 * measure weapons, movement or balance rather than scouting: without it, an
 * order on a target the attacker has not explored is refused, and units and
 * defenses do not acquire enemies on unexplored ground (see fog-of-war.test.ts).
 */
export function exploreAll(state: GameState): GameState {
  const all = () => state.map.terrain.map(() => 1);
  state.explored = [all(), all()];
  return state;
}
