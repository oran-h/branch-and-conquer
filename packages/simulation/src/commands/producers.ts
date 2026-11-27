import type { Entity, GameState, PlayerId } from "@bac/shared";

/** The kinds of building that train units. */
const PRODUCERS = ["headquarters", "port"] as const;

/** Whether `entity` is a building that trains units. */
export function isProducer(entity: Entity): boolean {
  return (PRODUCERS as readonly string[]).includes(entity.kind);
}

/**
 * The finished headquarters or port of `owner` with this id, if any. The
 * command field is still called `headquartersId` so saved games and the
 * existing commands keep their shape.
 */
export function producerOf(
  state: Readonly<GameState>,
  owner: PlayerId,
  id: unknown,
): Entity | undefined {
  return state.entities.find(
    (e) =>
      e.id === id &&
      e.owner === owner &&
      isProducer(e) &&
      e.health > 0 &&
      e.construction === 0,
  );
}

/** Every unit waiting in any production queue of `owner`. */
export function queuedUnits(
  state: Readonly<GameState>,
  owner: PlayerId,
): number {
  return state.entities
    .filter((e) => e.owner === owner && isProducer(e))
    .reduce((sum, e) => sum + e.queue.length, 0);
}

/** Accepted production commands still waiting to enter a producer's queue. */
export function pendingProduction(state: Readonly<GameState>, owner: PlayerId) {
  return state.commands.filter(
    (command) => command.type === "produce" && command.playerId === owner,
  );
}
