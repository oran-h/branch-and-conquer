import type { GameState, PlayerId } from "@bac/shared";
import { isProducer } from "./producers";

export const SCOUT_LIMIT_REASON = "You can have only one Scout at a time.";

/** Accepted pending commands are checked separately, before entering a queue. */
export function hasScout(state: Readonly<GameState>, owner: PlayerId): boolean {
  return (
    state.entities.some(
      (entity) =>
        entity.owner === owner &&
        entity.health > 0 &&
        (entity.kind === "scout" ||
          (isProducer(entity) &&
            entity.queue.some((item) => item.kind === "scout"))),
    ) ||
    (state.cableCar?.journey?.passengers.some(
      (unit) =>
        unit.owner === owner && unit.kind === "scout" && unit.health > 0,
    ) ??
      false)
  );
}
