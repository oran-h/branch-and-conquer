import type { GameState, PlayerId } from "@bac/shared";
import { createGame, headquarters, submitCommand } from "@bac/simulation";

// Shared set-ups for the Smoke Screen tests (#630).

export const OWNERS = [0, 1] as const;

export const other = (owner: PlayerId): PlayerId => (owner === 0 ? 1 : 0);

/** A fresh game with both sides' maps explored and credits to spare. */
export function smokeGame(): GameState {
  const state = createGame();
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  state.players[0].credits = 2000;
  state.players[1].credits = 2000;
  return state;
}

/** Lays `owner`'s Smoke Screen on a tile; returns the command's result. */
export function smoke(
  state: GameState,
  owner: PlayerId,
  tileX: number,
  tileY: number,
) {
  return submitCommand(state, {
    type: "smoke-screen",
    playerId: owner,
    tick: state.tick,
    headquartersId: headquarters(state, owner)!.id,
    tileX,
    tileY,
  });
}
