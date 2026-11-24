import {
  TILE,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { TUNNEL_SPEED_PERCENT, tunnelLength } from "@bac/content";
import {
  distance,
  findPath,
  tunnelEligible,
  tunnelOpen,
  validateTunnelEntry,
} from "@bac/simulation";

function walkingDistance(
  state: Readonly<GameState>,
  from: Point,
  to: Point,
): number {
  const path = findPath(state as GameState, from, to);
  if (!path.length)
    return distance(from, to) < TILE ? distance(from, to) : Infinity;
  let total = 0,
    previous = from;
  for (const next of path) {
    total += distance(previous, next);
    previous = next;
  }
  return total;
}

/** A slower tunnel is useful only when the complete approach beats walking. */
export function tunnelAssault(
  state: Readonly<GameState>,
  owner: PlayerId,
  fighters: Entity[],
  destination: Point,
): GameCommand[] {
  const groups = new Map<number, number[]>();
  const ground: number[] = [];
  const open = state.tunnels.filter((t) => tunnelOpen(state, t));
  for (const unit of fighters) {
    let entranceId: number | undefined;
    if (tunnelEligible(unit) && open.length) {
      let best = walkingDistance(state, unit, destination);
      for (const t of open)
        for (const [entry, exit] of [
          [0, 1],
          [1, 0],
        ] as const) {
          const score =
            walkingDistance(
              state,
              unit,
              t.route[entry === 0 ? 0 : t.route.length - 1]!,
            ) +
            (tunnelLength(t.route) * 100) / TUNNEL_SPEED_PERCENT +
            walkingDistance(
              state,
              t.route[exit === 0 ? 0 : t.route.length - 1]!,
              destination,
            );
          if (
            score + TILE < best &&
            validateTunnelEntry(state, owner, [unit.id], t.entrances[entry]).ok
          ) {
            best = score;
            entranceId = t.entrances[entry];
          }
        }
    }
    if (entranceId === undefined) ground.push(unit.id);
    else groups.set(entranceId, [...(groups.get(entranceId) ?? []), unit.id]);
  }
  const base = { playerId: owner, tick: state.tick };
  const result: GameCommand[] = [...groups].map(([entranceId, entityIds]) => ({
    ...base,
    type: "enter-tunnel",
    entranceId,
    entityIds,
  }));
  if (ground.length)
    result.push({
      ...base,
      type: "attack-move",
      entityIds: ground,
      destination: { x: destination.x, y: destination.y },
    });
  return result;
}
