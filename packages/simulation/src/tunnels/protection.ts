import type { Entity, GameState } from "@bac/shared";

/** Both sites stay protected from enemies until the entire connection finishes. */
export function protectedTunnel(
  state: Readonly<GameState>,
  target: Entity,
): boolean {
  if (target.kind !== "tunnel-entrance") return false;
  const connection = state.tunnels.find((t) => t.entrances.includes(target.id));
  if (!connection) return target.construction > 0;
  return (
    !connection.collapsed &&
    connection.entrances.some((id) =>
      state.entities.some((e) => e.id === id && e.construction > 0),
    )
  );
}
