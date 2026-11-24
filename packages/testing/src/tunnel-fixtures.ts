import type { EntityKind, PlayerId } from "@bac/shared";
import { tileCenter } from "@bac/content";
import { createGame, spawnEntity, step, submitCommand } from "@bac/simulation";
import { advance } from "./index";

/** Small, flat rule fixture; native browser scenarios use the current battlefield. */
export function createTunnelTestGame() {
  const s = createGame(2026, "copper-spring");
  s.map.terrain.fill(0);
  s.map.elevation!.fill(0);
  s.map.vantagePoints = [];
  s.map.deposits = [];
  s.explored.forEach((tiles) => tiles.fill(1));
  return s;
}

export function tunnelGame(owner: PlayerId = 0, ready = true, blocks = 5) {
  const s = createTunnelTestGame();
  s.entities = s.entities.filter((e) => e.kind === "headquarters");
  s.players[owner].credits = 2000;
  const start =
    owner === 0 ? { tileX: 9, tileY: 16 } : { tileX: 30, tileY: 11 };
  const end = {
    tileX: start.tileX + (owner === 0 ? 1 : -1) * (blocks + 1),
    tileY: start.tileY,
  };
  const build = {
    type: "build-tunnel" as const,
    playerId: owner,
    tick: s.tick,
    start,
    end,
  };
  const result = submitCommand(s, build);
  if (!result.ok) throw new Error(result.reason);
  step(s);
  const t = s.tunnels[0]!;
  if (ready) advance(s, t.buildTicks - 1);
  return { s, t, start, end };
}

export function entrant(
  game: ReturnType<typeof tunnelGame>,
  owner: PlayerId,
  entry: 0 | 1,
  kind: EntityKind = "soldier",
) {
  const tile = entry === 0 ? game.start : game.end;
  const unit = spawnEntity(
    game.s,
    kind,
    owner,
    tileCenter(tile.tileX, tile.tileY + 1),
  );
  unit.order = { type: "idle" };
  const command = {
    type: "enter-tunnel" as const,
    playerId: owner,
    tick: game.s.tick,
    entityIds: [unit.id],
    entranceId: game.t.entrances[entry],
  };
  return { unit, command };
}
