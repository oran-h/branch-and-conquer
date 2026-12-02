import { describe, expect, it } from "vitest";
import { TERRITORY, tileCenter, tunnelPoint } from "@bac/content";
import {
  hashState,
  restore,
  revealVision,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  territoryOwner,
  tunnelQuote,
  updateTerritory,
} from "@bac/simulation";
import { createTunnelTestGame, entrant, tunnelGame } from "./tunnel-fixtures";

const FLAT = { ...TERRITORY, distanceStrength: 0 };

describe("territory and shared tunnels", () => {
  it.each([0, 1] as const)(
    "player %i's underground infantry neither take nor defend surface territory",
    (owner) => {
      const g = tunnelGame(0, true, 20);
      const { unit, command } = entrant(g, owner, 0);
      expect(submitCommand(g.s, command).ok).toBe(true);
      step(g.s);
      expect(unit.tunnel).toBeDefined();
      unit.tunnel!.progress = 11000;
      Object.assign(unit, tunnelPoint(g.t.route, unit.tunnel!.progress));
      const x = 20,
        y = 16,
        index = y * g.s.map.width + x;
      g.s.territory!.owner[index] = -1;
      g.s.territory!.progress[index] = 0;
      g.s.explored[owner][index] = 0;
      revealVision(g.s);
      expect(g.s.explored[owner][index]).toBe(0);
      for (let i = 0; i < 8; i++) updateTerritory(g.s, FLAT);
      expect(territoryOwner(g.s, x, y)).toBeNull();
      expect(g.s.territory!.progress[index]).toBe(0);

      // The underground opponent must not cancel a surface fighter's pressure.
      const opponent = owner === 0 ? 1 : 0;
      spawnEntity(g.s, "soldier", opponent, tileCenter(x, y));
      for (let i = 0; i < 2; i++) updateTerritory(g.s, FLAT);
      expect(territoryOwner(g.s, x, y)).toBe(opponent);

      // A snapshot during transit keeps the same territory continuation.
      const copy = restore(serialize(g.s));
      for (let i = 0; i < 20; i++) {
        step(g.s);
        step(copy);
      }
      expect(hashState(copy)).toBe(hashState(g.s));
    },
  );

  it("a completed entrance pushes the border, an unfinished entrance does not", () => {
    const g = tunnelGame(0, false, 16);
    const x = 26,
      y = 16;
    for (let i = 0; i < 8; i++) updateTerritory(g.s, FLAT);
    expect(territoryOwner(g.s, x, y)).toBeNull();
    for (const e of g.s.entities) e.construction = 0;
    for (let i = 0; i < 2; i++) updateTerritory(g.s, FLAT);
    expect(territoryOwner(g.s, x, y)).toBe(0);
    expect(g.s.entities.find((e) => e.id === g.t.entrances[1])!.owner).toBe(0);
  });

  it("uses connected territory for the first entrance and keeps the explored remote-exit exception", () => {
    const s = createTunnelTestGame();
    s.entities = s.entities.filter((e) => e.kind === "headquarters");
    s.players[0].credits = 2000;
    const start = { tileX: 16, tileY: 16 },
      end = { tileX: 25, tileY: 16 };
    // First entrance beyond the old HQ radius, reached by a blue corridor.
    for (let x = 9; x <= start.tileX; x++)
      s.territory!.owner[start.tileY * s.map.width + x] = 0;
    expect(territoryOwner(s, end.tileX, end.tileY)).toBeNull();
    expect(tunnelQuote(s, 0, start, end).ok).toBe(true);
    s.territory!.owner[start.tileY * s.map.width + 14] = 1;
    expect(tunnelQuote(s, 0, start, end)).toEqual({
      ok: false,
      reason: "Build on your territory, connected to your headquarters.",
    });
    s.territory!.owner[start.tileY * s.map.width + 14] = 0;
    s.explored[0][end.tileY * s.map.width + end.tileX] = 0;
    expect(tunnelQuote(s, 0, start, end)).toEqual({
      ok: false,
      reason: "Explore that ground first.",
    });
  });
});
