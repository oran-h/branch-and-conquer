import { DEFINITIONS, tileCenter } from "@bac/content";
import { MIN_FIGHTERS_FOR_CAMOUFLAGE } from "@bac/computer-ai";
import {
  createGame,
  headquarters,
  observe,
  spawnEntity,
  tileOf,
} from "@bac/simulation";
import type { GameState, PlayerId } from "@bac/shared";

// Shared set-ups for the opponent's camouflage tests (#600).

export const OWNERS = [0, 1] as const;

export const other = (owner: PlayerId): PlayerId => (owner === 0 ? 1 : 0);

/**
 * `owner`'s headquarters alone on Verdant Divide (forest about four tiles
 * from each headquarters), with `count` idle Sentinels beside it and its
 * whole map explored.
 */
export function home(owner: PlayerId, count = MIN_FIGHTERS_FOR_CAMOUFLAGE) {
  const state = createGame(2026, "verdant-divide", "skirmish", "hard");
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.explored[owner]!.fill(1);
  const hq = headquarters(state, owner)!;
  const { tileX, tileY } = tileOf(hq);
  const side = owner === 0 ? 1 : -1;
  const sentinels = Array.from({ length: count }, (_, i) => {
    const unit = spawnEntity(
      state,
      "soldier",
      owner,
      tileCenter(tileX + 2 * side, tileY + 2 + (i % 3)),
    );
    unit.order = { type: "idle" };
    return unit;
  });
  return { state, hq, sentinels };
}

/** What the opponent sees, and its own ground fighters, as in its loop. */
export function view(state: GameState, owner: PlayerId) {
  const seen = observe(state, owner);
  const fighters = seen.entities.filter(
    (e) => e.owner === owner && DEFINITIONS[e.kind].behavior === "combat",
  );
  return { seen, fighters, hq: headquarters(seen, owner)! };
}
