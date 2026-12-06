import { DEFINITIONS } from "@bac/content";
import type { Entity, GameState } from "@bac/shared";

/** A setup weapon may fire only after its unit has stood still long enough. */
export function isSetUp(
  state: Readonly<GameState>,
  entity: Readonly<Entity>,
): boolean {
  const setup = DEFINITIONS[entity.kind].setupTicks;
  return !setup || state.tick - (entity.movedAt ?? state.tick) >= setup;
}
