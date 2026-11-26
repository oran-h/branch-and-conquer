import type { GameState, PlayerId, UnitKind } from "@bac/shared";
import { UNIT_LIMIT } from "@bac/content";

/**
 * Whether `owner` already has the most units of `kind` allowed, counting
 * living units, headquarters queues and (during validation) produce
 * commands queued this tick, so repeated clicks cannot exceed the limit.
 */
export function unitLimitReached(
  state: Readonly<GameState>,
  owner: PlayerId,
  kind: UnitKind,
  includeQueued: boolean,
): boolean {
  const limit = UNIT_LIMIT[kind];
  if (limit === undefined) return false;
  let count = state.entities.filter(
    (e) => e.owner === owner && e.kind === kind && e.health > 0,
  ).length;
  for (const e of state.entities)
    if (e.owner === owner)
      count += e.queue.filter((item) => item.kind === kind).length;
  if (includeQueued)
    count += state.commands.filter(
      (c) => c.type === "produce" && c.playerId === owner && c.kind === kind,
    ).length;
  return count >= limit;
}
