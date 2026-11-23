import { describe, expect, it } from "vitest";
import { DEFINITIONS, tileCenter, tunnelCost, tunnelRoute } from "@bac/content";
import {
  hashState,
  spawnEntity,
  step,
  submitCommand,
  tunnelQuote,
} from "@bac/simulation";
import { advance } from "./index";
import { createTunnelTestGame, entrant, tunnelGame } from "./tunnel-fixtures";

describe("shared tunnel construction", () => {
  it("quotes the actual cardinal route, counts underground blocks only, and grows with distance", () => {
    const a = { tileX: 9, tileY: 16 },
      b = { tileX: 12, tileY: 18 };
    const path = tunnelRoute(a, b);
    expect(path).toEqual(
      [
        [9, 16],
        [10, 16],
        [11, 16],
        [12, 16],
        [12, 17],
        [12, 18],
      ].map(([x, y]) => tileCenter(x!, y!)),
    );
    expect(tunnelCost(path)).toBe(80);
    expect(tunnelCost(tunnelRoute(a, { tileX: 13, tileY: 18 }))).toBe(100);
    expect(tunnelRoute(a, a)).toEqual([]);
    expect(tunnelRoute(a, { tileX: 35, tileY: 16 })).toEqual([]);
  });

  it.each([0, 1] as const)(
    "owner %i pays once for both entrances; opponent pays nothing",
    (owner) => {
      const { s, t } = tunnelGame(owner, false);
      expect(t.cost).toBe(100);
      expect(s.players[owner].credits).toBe(1900);
      expect(s.players[owner === 0 ? 1 : 0].credits).toBe(360);
      expect(
        t.entrances.map(
          (id) => s.entities.find((e) => e.id === id)!.construction,
        ),
      ).toEqual([t.buildTicks - 1, t.buildTicks - 1]);
      expect(
        submitCommand(s, {
          type: "build",
          playerId: owner,
          tick: s.tick,
          buildingKind: "tunnel-entrance",
          tileX: 10,
          tileY: 16,
        }).ok,
      ).toBe(false);
    },
  );

  it("reserves a queued tunnel's entire quote against same-tick production and construction", () => {
    const s = createTunnelTestGame();
    s.players[0].credits = 150;
    const command = {
      type: "build-tunnel" as const,
      playerId: 0 as const,
      tick: 0,
      start: { tileX: 9, tileY: 16 },
      end: { tileX: 15, tileY: 16 },
    };
    expect(submitCommand(s, command).ok).toBe(true);
    const before = hashState(s);
    expect(
      submitCommand(s, { ...command, end: { tileX: 16, tileY: 16 } }).ok,
    ).toBe(false);
    expect(
      submitCommand(s, {
        type: "produce",
        playerId: 0,
        tick: 0,
        headquartersId: 1,
        kind: "soldier",
      }).ok,
    ).toBe(false);
    expect(hashState(s)).toBe(before);
    step(s);
    expect(s.players[0].credits).toBe(50);
    expect(s.tunnels).toHaveLength(1);
  });

  it("rechecks queued endpoint occupancy before spending or spawning either entrance", () => {
    const s = createTunnelTestGame();
    const command = {
      type: "build-tunnel" as const,
      playerId: 0 as const,
      tick: 0,
      start: { tileX: 9, tileY: 16 },
      end: { tileX: 15, tileY: 16 },
    };
    expect(submitCommand(s, command).ok).toBe(true);
    spawnEntity(s, "soldier", 1, tileCenter(15, 16));
    const credits = s.players[0].credits;
    step(s);
    expect(s.tunnels).toHaveLength(0);
    expect(s.entities.some((e) => e.kind === "tunnel-entrance")).toBe(false);
    expect(s.players[0].credits).toBe(credits);
  });

  it("rechecks a queued endpoint for a newly placed mine", () => {
    const s = createTunnelTestGame();
    expect(
      submitCommand(s, {
        type: "build-tunnel",
        playerId: 0,
        tick: 0,
        start: { tileX: 9, tileY: 16 },
        end: { tileX: 15, tileY: 16 },
      }).ok,
    ).toBe(true);
    s.mines.push({ owner: 0, tileX: 15, tileY: 16 });
    step(s);
    expect(s.tunnels).toHaveLength(0);
    expect(s.players[0].credits).toBe(360);
  });

  it.each([
    null,
    { tileX: NaN, tileY: 16 },
    { tileX: 9.5, tileY: 16 },
    { tileX: -1, tileY: 16 },
    { tileX: 40, tileY: 16 },
  ])("rejects malformed endpoint %j without changing state", (end) => {
    const s = createTunnelTestGame(),
      before = hashState(s);
    expect(
      submitCommand(s, {
        type: "build-tunnel",
        playerId: 0,
        tick: 0,
        start: { tileX: 9, tileY: 16 },
        end,
      }).ok,
    ).toBe(false);
    expect(hashState(s)).toBe(before);
  });

  it("respects surface ground, headquarters clearance and start build radius; underground terrain is allowed", () => {
    const s = createTunnelTestGame();
    s.map.terrain[11 * s.map.width + 17] = 1;
    s.entities = s.entities.filter((e) => e.kind === "headquarters");
    s.players[0].credits = 2000;
    expect(
      tunnelQuote(s, 0, { tileX: 5, tileY: 13 }, { tileX: 15, tileY: 16 }).ok,
    ).toBe(false);
    expect(
      tunnelQuote(s, 0, { tileX: 20, tileY: 16 }, { tileX: 25, tileY: 16 }).ok,
    ).toBe(false);
    expect(
      tunnelQuote(s, 0, { tileX: 9, tileY: 16 }, { tileX: 17, tileY: 11 }).ok,
    ).toBe(false);
    expect(
      tunnelQuote(s, 0, { tileX: 9, tileY: 16 }, { tileX: 20, tileY: 11 }).ok,
    ).toBe(true);
  });

  it("does not permit a pair to jointly cut a narrow surface passage", () => {
    const s = createTunnelTestGame();
    s.entities = s.entities.filter((e) => e.kind === "headquarters");
    s.players[0].credits = 2000;
    for (let y = 0; y < s.map.height; y++)
      if (y !== 15 && y !== 16) s.map.terrain[y * s.map.width + 10] = 1;
    expect(
      tunnelQuote(s, 0, { tileX: 10, tileY: 15 }, { tileX: 10, tileY: 16 }).ok,
    ).toBe(false); // too short
    // Two separated openings, each individually harmless, are blocked together.
    s.map.terrain[15 * s.map.width + 10] = 1;
    s.map.terrain[14 * s.map.width + 10] = 0;
    expect(
      tunnelQuote(s, 0, { tileX: 10, tileY: 14 }, { tileX: 10, tileY: 16 }).ok,
    ).toBe(false);
  });

  it("requires both entrances to finish before either side can enter", () => {
    const g = tunnelGame(0, false),
      a = entrant(g, 1, 1);
    expect(submitCommand(g.s, a.command).ok).toBe(false);
    advance(g.s, g.t.buildTicks - 1);
    expect(submitCommand(g.s, { ...a.command, tick: g.s.tick }).ok).toBe(true);
  });

  it("cancels the whole pair once and refunds its unbuilt fraction", () => {
    const { s, t } = tunnelGame(0, false);
    advance(s, 99);
    expect(
      submitCommand(s, {
        type: "cancel-build",
        playerId: 1,
        tick: s.tick,
        buildingId: t.entrances[0],
      }).ok,
    ).toBe(false);
    expect(
      submitCommand(s, {
        type: "cancel-build",
        playerId: 0,
        tick: s.tick,
        buildingId: t.entrances[0],
      }).ok,
    ).toBe(true);
    step(s);
    expect(s.tunnels).toHaveLength(0);
    expect(s.players[0].credits).toBe(1950);
    expect(s.entities.filter((e) => e.kind === "tunnel-entrance")).toHaveLength(
      0,
    );
    expect(s.players[0].nextBuildTick).toBe(400);
    expect(
      submitCommand(s, {
        type: "cancel-build",
        playerId: 0,
        tick: s.tick,
        buildingId: t.entrances[1],
      }).ok,
    ).toBe(false);
  });

  it("prevents selling a completed tunnel or repairing its entrances", () => {
    const { s, t } = tunnelGame();
    for (const type of ["sell", "repair"] as const)
      expect(
        submitCommand(
          s,
          type === "sell"
            ? { type, playerId: 0, tick: s.tick, entityIds: [t.entrances[0]] }
            : { type, playerId: 0, tick: s.tick, buildingId: t.entrances[0] },
        ).ok,
      ).toBe(false);
    expect(DEFINITIONS["tunnel-entrance"].category).toBe("building");
  });
});
