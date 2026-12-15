import { tileCenter } from "@bac/content";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import { headquarters, spawnEntity, submitCommand } from "@bac/simulation";
import { battlefield, buildingOn, farTile } from "./building-capture-helpers";

// Shared set-ups for the Engineer tests (#142).

export const OWNERS = [0, 1] as const;

export const other = (owner: PlayerId): PlayerId => (owner === 0 ? 1 : 0);

/**
 * Both headquarters, an enemy Turret on a far open tile, and `count` idle
 * Engineers of `owner` three tiles west of it, with the map explored by
 * both sides. The Turret holds its fire, so the fragile Engineers live
 * long enough to show the capture rules.
 */
export function field(owner: PlayerId, count = 1) {
  const state = battlefield();
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  const tile = farTile(state);
  const turret = buildingOn(state, "turret", other(owner), tile);
  turret.weapon!.nextAttack = 1_000_000;
  const engineers = Array.from({ length: count }, (_, i) => {
    const unit = spawnEntity(
      state,
      "engineer",
      owner,
      tileCenter(tile.x - 3, tile.y + i),
    );
    unit.order = { type: "idle" };
    return unit;
  });
  return { state, turret, engineers, tile };
}

/** Sends `units` to capture `building` for `owner`; returns the result. */
export function capture(
  state: GameState,
  owner: PlayerId,
  units: readonly Entity[],
  building: Entity,
) {
  return submitCommand(state, {
    type: "capture",
    playerId: owner,
    tick: state.tick,
    entityIds: units.map((u) => u.id),
    buildingId: building.id,
  });
}

/** `owner`'s headquarters. */
export const hqOf = (state: GameState, owner: PlayerId) =>
  headquarters(state, owner)!;
