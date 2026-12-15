import { describe, expect, it } from "vitest";
import { PORT_RADIUS_TILES, tileCenter } from "@bac/content";
import {
  createGame,
  hashState,
  headquarters,
  restore,
  serialize,
  siteCheck,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type GameState } from "@bac/shared";
import { advance } from "./index";
import { exploreAll } from "./explore";
import { ownEverything } from "./territory-helpers";
import { createTunnelTestGame } from "./tunnel-fixtures";

// #831: a Port or Tunnel Entrance may be placed on a hidden enemy mine (so the
// build does not reveal it). The mine has to go, like under a Refinery,
// otherwise it sits under the structure forever and keeps a mine slot.

const WATER = 2;

/** Verdant Divide with only the headquarters, all explored and owned by blue. */
function portField(): GameState {
  const state = createGame(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  exploreAll(state);
  ownEverything(state, 0);
  state.players[0].credits = 5000;
  return state;
}

/** The nearest open bank tile that blue may build a Port on. */
function portSite(state: GameState): { x: number; y: number } {
  const { width, height, terrain } = state.map;
  const hq = headquarters(state, 0)!;
  const home = { x: Math.floor(hq.x / TILE), y: Math.floor(hq.y / TILE) };
  const wet = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < width &&
    y < height &&
    terrain[y * width + x] === WATER;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (
        terrain[y * width + x] === 0 &&
        (wet(x + 1, y) || wet(x - 1, y) || wet(x, y + 1) || wet(x, y - 1)) &&
        Math.hypot(x - home.x, y - home.y) <= PORT_RADIUS_TILES &&
        siteCheck(state, 0, "port", x, y).ok
      )
        return { x, y };
  throw new Error("No Port site on this map");
}

const buildPort = (state: GameState, site: { x: number; y: number }) =>
  submitCommand(state, {
    type: "build",
    playerId: 0,
    tick: state.tick,
    buildingKind: "port",
    tileX: site.x,
    tileY: site.y,
  });

const TUNNEL = {
  type: "build-tunnel" as const,
  playerId: 0 as const,
  tick: 0,
  start: { tileX: 9, tileY: 16 },
  end: { tileX: 15, tileY: 16 },
};

describe("enemy mines under a new Port or Tunnel Entrance (#831)", () => {
  it("removes a hidden enemy mine under a new Port", () => {
    const state = portField();
    const site = portSite(state);
    const mine = { owner: 1 as const, tileX: site.x, tileY: site.y };
    state.mines.push(mine);
    // The site still looks free to blue, so the mine stays secret.
    expect(siteCheck(state, 0, "port", site.x, site.y)).toEqual({ ok: true });
    expect(buildPort(state, site)).toEqual({ ok: true });
    const restored = restore(serialize(state));
    expect(restored.mines).toContainEqual(mine);
    for (const s of [state, restored]) {
      step(s);
      expect(s.entities).toContainEqual(
        expect.objectContaining({
          kind: "port",
          owner: 0,
          ...tileCenter(site.x, site.y),
        }),
      );
      expect(s.mines).toEqual([]);
    }
    expect(hashState(restored)).toBe(hashState(state));
  });

  it("removes enemy mines under both ends of a new tunnel", () => {
    const state = createTunnelTestGame();
    state.players[0].credits = 2000;
    state.mines.push(
      { owner: 1, tileX: TUNNEL.start.tileX, tileY: TUNNEL.start.tileY },
      { owner: 1, tileX: TUNNEL.end.tileX, tileY: TUNNEL.end.tileY },
    );
    expect(submitCommand(state, TUNNEL).ok).toBe(true);
    step(state);
    expect(state.tunnels).toHaveLength(1);
    expect(state.mines).toEqual([]);
    // The mine is not hidden under the finished entrance either.
    advance(state, state.tunnels[0]!.buildTicks);
    expect(state.mines).toEqual([]);
  });

  it("keeps enemy mines that are not under the new entrances", () => {
    const state = createTunnelTestGame();
    state.players[0].credits = 2000;
    const nearby = { owner: 1 as const, tileX: 15, tileY: 18 };
    state.mines.push(nearby);
    expect(submitCommand(state, TUNNEL).ok).toBe(true);
    step(state);
    expect(state.mines).toEqual([nearby]);
  });

  it("still refuses a site on the builder's own mine", () => {
    const state = createTunnelTestGame();
    state.players[0].credits = 2000;
    state.mines.push({ owner: 0, tileX: 15, tileY: 16 });
    expect(submitCommand(state, TUNNEL)).toEqual({
      ok: false,
      reason: "Mine occupies this tile.",
    });

    const port = portField();
    const site = portSite(port);
    port.mines.push({ owner: 0, tileX: site.x, tileY: site.y });
    expect(buildPort(port, site)).toEqual({
      ok: false,
      reason: "Mine occupies this tile.",
    });
  });
});
