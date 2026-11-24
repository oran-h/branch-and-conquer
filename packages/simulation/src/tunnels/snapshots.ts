import { TILE, type GameState } from "@bac/shared";
import { tunnelCost, tunnelLength, TUNNEL_MAX_STEPS } from "@bac/content";
import { tunnelEligible } from "../layers";

/** Same-version continuation plus migration of older snapshots without tunnels. */
export function restoreTunnels(state: GameState): void {
  if (!Object.hasOwn(state, "tunnels")) state.tunnels = [];
  if (!Array.isArray(state.tunnels)) throw new Error("Invalid tunnel list");
  const ids = new Set<number>();
  const invalid = () => new Error("Invalid tunnel state in snapshot");
  for (const t of state.tunnels) {
    // Snapshots from the original tunnel implementation used a fixed ten seconds.
    // Retain their bought duration so progress/refunds do not change on restore.
    if (t && !Object.hasOwn(t, "buildTicks")) t.buildTicks = 200;
    if (
      !t ||
      !Number.isSafeInteger(t.buildTicks) ||
      t.buildTicks <= 0 ||
      !Number.isSafeInteger(t.id) ||
      t.id <= 0 ||
      t.id >= state.nextId ||
      ids.has(t.id) ||
      (t.owner !== 0 && t.owner !== 1) ||
      typeof t.collapsed !== "boolean" ||
      !Array.isArray(t.entrances) ||
      t.entrances.length !== 2 ||
      t.entrances[0] === t.entrances[1] ||
      t.entrances.some(
        (id) => !Number.isSafeInteger(id) || id <= 0 || id >= state.nextId,
      ) ||
      !Array.isArray(t.route) ||
      t.route.length < 3 ||
      t.route.length > TUNNEL_MAX_STEPS + 1
    )
      throw invalid();
    ids.add(t.id);
    for (let i = 0; i < t.route.length; i++) {
      const p = t.route[i]!;
      if (
        !p ||
        !Number.isSafeInteger(p.x) ||
        !Number.isSafeInteger(p.y) ||
        p.x < 0 ||
        p.y < 0 ||
        p.x >= state.map.width * TILE ||
        p.y >= state.map.height * TILE ||
        p.x % TILE !== TILE / 2 ||
        p.y % TILE !== TILE / 2
      )
        throw invalid();
      const previous = t.route[i - 1];
      if (
        previous &&
        Math.abs(p.x - previous.x) + Math.abs(p.y - previous.y) !== TILE
      )
        throw invalid();
    }
    if (t.cost !== tunnelCost(t.route)) throw invalid();
    if (
      !t.collapsed &&
      t.entrances.some(
        (id, i) =>
          !state.entities.some(
            (e) =>
              e.id === id &&
              e.kind === "tunnel-entrance" &&
              Number.isSafeInteger(e.construction) &&
              e.construction >= 0 &&
              e.construction <= t.buildTicks &&
              e.owner === t.owner &&
              e.x === t.route[i === 0 ? 0 : t.route.length - 1]!.x &&
              e.y === t.route[i === 0 ? 0 : t.route.length - 1]!.y,
          ),
      )
    )
      throw invalid();
  }
  for (const e of state.entities)
    if (e.tunnel) {
      const t = state.tunnels.find((t) => t.id === e.tunnel!.id);
      if (
        !t ||
        !tunnelEligible(e) ||
        (e.tunnel.entry !== 0 && e.tunnel.entry !== 1) ||
        !Number.isSafeInteger(e.tunnel.progress) ||
        e.tunnel.progress < 0 ||
        e.tunnel.progress > tunnelLength(t.route)
      )
        throw invalid();
    }
}
