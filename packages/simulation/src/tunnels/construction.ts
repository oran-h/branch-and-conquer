import { availableInMode } from "@bac/content";
import {
  TILE,
  type CommandResult,
  type GameState,
  type PlayerId,
  type TunnelTile,
  type TunnelConnection,
} from "@bac/shared";
import {
  BUILD_COOLDOWN_TICKS,
  tunnelBuildTicks,
  TUNNEL_TILE_COST,
  tunnelRoute,
  tunnelCost,
  tunnelLength,
} from "@bac/content";
import { spawnEntity, headquarters } from "../entities";
import { availableCredits } from "../commands/available-credits";
import { keepsMapConnected, siteCheck } from "../buildings/placement";
import { redirectBlockedDestinations } from "../buildings/blocked-destinations";
import { clearEnemyMinesUnder } from "../buildings/enemy-mines";
import { evictFromFootprint } from "../buildings/footprint-eviction";

export function validTunnelTile(
  state: Readonly<GameState>,
  input: unknown,
): input is TunnelTile {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => key !== "tileX" && key !== "tileY")
  )
    return false;
  const p = input as TunnelTile;
  return (
    Number.isSafeInteger(p.tileX) &&
    Number.isSafeInteger(p.tileY) &&
    p.tileX >= 0 &&
    p.tileY >= 0 &&
    p.tileX < state.map.width &&
    p.tileY < state.map.height
  );
}

export function tunnelForEntrance(
  state: Readonly<GameState>,
  entranceId: number,
): TunnelConnection | undefined {
  return state.tunnels.find((t) => t.entrances.includes(entranceId));
}

export function tunnelReadiness(
  state: Readonly<GameState>,
  owner: PlayerId,
  includeQueued = true,
): CommandResult {
  if (!availableInMode("tunnel-entrance", state.mode))
    return { ok: false, reason: "Tunnels are unavailable in Naval Warfare." };
  if (!headquarters(state, owner))
    return { ok: false, reason: "Your headquarters is required." };
  if (state.tunnels.some((t) => t.owner === owner))
    return { ok: false, reason: "You already have a tunnel connection." };
  if (state.players[owner].nextBuildTick > state.tick)
    return { ok: false, reason: "Wait for the building cooldown." };
  if (
    includeQueued &&
    state.commands.some(
      (c) =>
        c.playerId === owner &&
        (c.type === "build" || c.type === "build-tunnel"),
    )
  )
    return { ok: false, reason: "Construction is already ordered." };
  const credits = includeQueued
    ? availableCredits(state as GameState, owner)
    : state.players[owner].credits;
  return credits >= TUNNEL_TILE_COST
    ? { ok: true }
    : { ok: false, reason: "Not enough credits." };
}

export function tunnelQuote(
  state: Readonly<GameState>,
  owner: PlayerId,
  start: unknown,
  end: unknown,
  includeQueued = true,
) {
  const ready = tunnelReadiness(state, owner, includeQueued);
  if (!ready.ok) return ready;
  if (!validTunnelTile(state, start) || !validTunnelTile(state, end))
    return {
      ok: false as const,
      reason: "Choose entrance tiles inside the battlefield.",
    };
  const route = tunnelRoute(start, end);
  if (!route.length)
    return {
      ok: false as const,
      reason: "Entrances must be 2 to 24 tile steps apart.",
    };
  const first = siteCheck(
    state,
    owner,
    "tunnel-entrance",
    start.tileX,
    start.tileY,
  );
  if (!first.ok) return first;
  const second = siteCheck(
    state,
    owner,
    "tunnel-entrance",
    end.tileX,
    end.tileY,
    { withinBuildRadius: false },
  );
  if (!second.ok) return second;
  if (
    !keepsMapConnected(
      state,
      [start, end].map((p) => ({ x: p.tileX, y: p.tileY })),
    )
  )
    return {
      ok: false as const,
      reason: "That pair would wall off part of the map.",
    };
  const cost = tunnelCost(route);
  const credits = includeQueued
    ? availableCredits(state as GameState, owner)
    : state.players[owner].credits;
  if (credits < cost)
    return {
      ok: false as const,
      reason: `Tunnel costs ${cost} credits. Not enough credits.`,
    };
  return {
    ok: true as const,
    route,
    cost,
    buildTicks: tunnelBuildTicks(route),
    tiles: route.length - 2,
    length: tunnelLength(route),
  };
}

export function buildTunnel(
  state: GameState,
  owner: PlayerId,
  start: TunnelTile,
  end: TunnelTile,
): void {
  const quote = tunnelQuote(state, owner, start, end, false);
  if (!quote.ok || !("route" in quote)) return;
  const a = spawnEntity(state, "tunnel-entrance", owner, quote.route[0]!);
  const b = spawnEntity(state, "tunnel-entrance", owner, quote.route.at(-1)!);
  a.construction = b.construction = quote.buildTicks;
  state.tunnels.push({
    id: state.nextId++,
    owner,
    entrances: [a.id, b.id],
    route: quote.route,
    cost: quote.cost,
    buildTicks: quote.buildTicks,
    collapsed: false,
  });
  state.players[owner].credits -= quote.cost;
  state.players[owner].nextBuildTick = state.tick + BUILD_COOLDOWN_TICKS;
  const tiles = [start, end];
  clearEnemyMinesUnder(state, owner, tiles);
  // An entrance may have been placed over a unit the builder couldn't see.
  evictFromFootprint(state, tiles);
  redirectBlockedDestinations(state, tiles);
  for (const e of state.entities)
    if (
      !e.tunnel &&
      e.movement?.path.some((p) =>
        tiles.some(
          (t) =>
            t.tileX === Math.floor(p.x / TILE) &&
            t.tileY === Math.floor(p.y / TILE),
        ),
      )
    )
      e.movement.path = [];
}

export function tunnelRefund(
  state: Readonly<GameState>,
  entranceId: number,
): number {
  const t = tunnelForEntrance(state, entranceId);
  const entrance = state.entities.find((e) => e.id === entranceId);
  return t && entrance
    ? Math.floor((t.cost * entrance.construction) / t.buildTicks)
    : 0;
}

export function cancelTunnel(
  state: GameState,
  owner: PlayerId,
  entranceId: number,
): void {
  const t = tunnelForEntrance(state, entranceId);
  const entrance = state.entities.find((e) => e.id === entranceId);
  if (
    !t ||
    t.owner !== owner ||
    !entrance ||
    entrance.construction <= 0 ||
    entrance.health <= 0
  )
    return;
  state.players[owner].credits += tunnelRefund(state, entranceId);
  state.entities = state.entities.filter((e) => !t.entrances.includes(e.id));
  state.tunnels = state.tunnels.filter((other) => other !== t);
}
