import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import {
  countCableCarPassengers,
  observe,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { applyCommand } from "../../simulation/src/commands/apply-command";
import { advance } from "./index";
import { entrant, tunnelGame } from "./tunnel-fixtures";

function transportGame() {
  const g = tunnelGame();
  const stations = [
    tileCenter(g.start.tileX, g.start.tileY - 2),
    tileCenter(g.end.tileX, g.end.tileY - 2),
  ] as const;
  g.s.map.cableCar = { stations: [...stations] };
  return { ...g, stations };
}

describe("shared tunnels and cable car transport", () => {
  it.each([0, 1] as const)(
    "rejects player %i's underground boarding and ignores an earlier accepted boarding command",
    (owner) => {
      const g = transportGame();
      const a = entrant(g, owner, 0);
      const board = {
        type: "board-cable-car" as const,
        playerId: owner,
        tick: g.s.tick,
        station: 0 as const,
        entityIds: [a.unit.id],
      };
      // A surface command can become stale before it executes.
      expect(submitCommand(g.s, board).ok).toBe(true);
      g.s.commands = [];
      expect(submitCommand(g.s, a.command).ok).toBe(true);
      step(g.s);
      expect(a.unit.tunnel?.id).toBe(g.t.id);
      const before = serialize(g.s);
      expect(submitCommand(g.s, { ...board, tick: g.s.tick }).ok).toBe(false);
      expect(serialize(g.s)).toBe(before);
      applyCommand(g.s, board);
      expect(serialize(g.s)).toBe(before);
      expect(a.unit.order.type).toBe("enter-tunnel");
    },
  );

  it("continues simultaneous independent journeys and owner-only passenger observations after restoring", () => {
    const g = transportGame();
    const a = entrant(g, 0, 0);
    expect(submitCommand(g.s, a.command).ok).toBe(true);
    const rider = spawnEntity(g.s, "medic", 0, g.stations[0]);
    expect(
      submitCommand(g.s, {
        type: "board-cable-car",
        playerId: 0,
        tick: g.s.tick,
        station: 0,
        entityIds: [rider.id],
      }).ok,
    ).toBe(true);
    step(g.s);
    expect(a.unit.tunnel?.id).toBe(g.t.id);
    expect(countCableCarPassengers(g.s, 0)).toBe(1);
    expect(g.s.entities.some(({ id }) => id === rider.id)).toBe(false);
    expect(observe(g.s, 0).cableCar?.journey?.passengers).toHaveLength(1);
    expect(observe(g.s, 1).cableCar?.journey?.passengers).toEqual([]);
    const copy = restore(serialize(g.s));
    advance(g.s, 220);
    advance(copy, 220);
    expect(serialize(copy)).toBe(serialize(g.s));
    expect(g.s.cableCar?.journey).toBeUndefined();
    expect(g.s.entities.find(({ id }) => id === rider.id)).toMatchObject({
      ...g.stations[1],
      order: { type: "idle" },
    });
    expect(a.unit.tunnel).toBeUndefined();
    expect(a.unit.health).toBe(a.unit.maxHealth);
  });

  it("rejects snapshots that place a cable car passenger underground simultaneously", () => {
    const g = transportGame();
    const rider = spawnEntity(g.s, "soldier", 0, g.stations[0]);
    expect(
      submitCommand(g.s, {
        type: "board-cable-car",
        playerId: 0,
        tick: g.s.tick,
        station: 0,
        entityIds: [rider.id],
      }).ok,
    ).toBe(true);
    step(g.s);
    expect(g.s.cableCar?.journey?.passengers).toEqual([rider]);
    rider.tunnel = { id: g.t.id, entry: 0, progress: 0 };
    expect(() => restore(serialize(g.s))).toThrow("Invalid cable car");
  });
});
