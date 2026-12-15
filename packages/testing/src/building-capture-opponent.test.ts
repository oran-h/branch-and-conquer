import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  MAX_SHIPS_PER_PORT,
  TERRAIN_WATER,
  tileCenter,
} from "@bac/content";
import type { GameCommand, GameState, PlayerId } from "@bac/shared";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  step,
  submitCommand,
  updateTerritory,
  validateCommand,
} from "@bac/simulation";
import {
  battlefield,
  buildingOn,
  farTile,
  stageFlip,
} from "./building-capture-helpers";
import { spawnEntity } from "@bac/simulation";

/**
 * The computer opponent and captured buildings (#365 phase 2): it uses a
 * captured Port or Turret like its own, and the side that lost one never
 * orders it, all through the ordinary commands and checks.
 */

/** Blue's `kind` on a far tile is captured by red; both sides see all. */
function captured(kind: "port" | "turret") {
  const state = battlefield();
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  state.tick = 3000;
  state.players[0].credits = 2000;
  state.players[1].credits = 2000;
  const tile = farTile(state);
  const building = buildingOn(state, kind, 0, tile);
  stageFlip(state, tile, 1);
  updateTerritory(state);
  state.entities = state.entities.filter((e) => e.kind !== "tank");
  expect(building.owner).toBe(1);
  return { state, building };
}

/** Runs `player`'s opponent, submitting every command, and returns them. */
function play(state: GameState, player: PlayerId, ticks: number) {
  const opponent = new SkirmishOpponent();
  const issued: GameCommand[] = [];
  for (let i = 0; i < ticks && state.outcome === "playing"; i++) {
    for (const command of opponent.commands(state, player)) {
      expect(validateCommand(state, command), command.type).toEqual({
        ok: true,
      });
      expect(submitCommand(state, command).ok).toBe(true);
      issued.push(command);
    }
    step(state);
  }
  return issued;
}

describe("the opponent with captured buildings", () => {
  it("a captured port trains ships for its new owner", () => {
    const { state, building } = captured("port");
    const issued = play(state, 1, 120);
    expect(
      issued.some(
        (c) =>
          c.type === "produce" &&
          c.headquartersId === building.id &&
          c.kind === "gunboat",
      ),
    ).toBe(true);
  });

  it("a captured port counts toward the new owner's ship limit", () => {
    const { state, building } = captured("port");
    // Ships stand on water, where their own orders are legal.
    const water = state.map.terrain
      .map((t, i) => (t === TERRAIN_WATER ? i : -1))
      .filter((i) => i >= 0)
      .slice(0, MAX_SHIPS_PER_PORT);
    expect(water).toHaveLength(MAX_SHIPS_PER_PORT);
    for (const i of water)
      spawnEntity(
        state,
        "gunboat",
        1,
        tileCenter(i % state.map.width, Math.floor(i / state.map.width)),
      );
    const issued = play(state, 1, 120);
    expect(
      issued.filter(
        (c) => c.type === "produce" && c.headquartersId === building.id,
      ),
    ).toEqual([]);
  });

  it("the previous owner never orders a port it lost", () => {
    const { state, building } = captured("port");
    const issued = play(state, 0, 120);
    expect(
      issued.filter(
        (c) => c.type === "produce" && c.headquartersId === building.id,
      ),
    ).toEqual([]);
  });

  it("both opponents issue only accepted commands around a captured turret", () => {
    for (const player of [0, 1] as const) {
      const { state } = captured("turret");
      expect(() => play(state, player, 300)).not.toThrow();
    }
    expect(DEFINITIONS.turret.behavior).toBe("defense");
  });
});
