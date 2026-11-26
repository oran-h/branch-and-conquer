import { describe, expect, it } from "vitest";
import { BRIDGE_HEALTH, tileCenter } from "@bac/content";
import type { GameState, PlayerId } from "@bac/shared";
import {
  HIDDEN_SOURCE,
  bridgeAt,
  createGame,
  observe,
  restore,
  seesBridge,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { exploreAll } from "./explore";

/** Terrain codes (content/src/maps/terrain.ts). */
const WATER = 2,
  BRIDGE = 3;

/**
 * Verdant Divide with only the headquarters, every tile explored by red
 * (player 1) and none by blue (player 0), and a red Tank west of the north
 * flank bridge (tiles x26-27, y7-8), out of blue's sight.
 */
function hiddenDemolition() {
  const state = exploreAll(createGame(1));
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.explored[0] = state.explored[0].map(() => 0);
  const span = bridgeAt(state, 26, 7)!;
  const tank = spawnEntity(state, "tank", 1, tileCenter(23, 7));
  const order = submitCommand(state, {
    type: "attack-bridge",
    playerId: 1,
    tick: state.tick,
    entityIds: [tank.id],
    bridgeId: span.id,
  });
  expect(order.ok).toBe(true);
  return { state, span, tank };
}

function stepUntil(state: GameState, done: () => boolean, limit: number) {
  for (let t = 0; t < limit && !done(); t++) step(state);
  expect(done(), `reached within ${limit} ticks`).toBe(true);
}

/** Everything about bridges `player` observes: spans, their tiles, events. */
function bridgeView(state: GameState, player: PlayerId) {
  const seen = observe(state, player);
  const tiles = seen.bridges.flatMap((s) => s.tiles);
  return {
    bridges: seen.bridges,
    terrain: tiles.map((t) => seen.map.terrain[t]),
    events: seen.events.filter(
      (e) => e.type === "bridge-destroyed" || e.bridgeId !== undefined,
    ),
    shots: seen.events.filter((e) => e.type === "shot"),
  };
}

describe("bridges under fog of war (#594)", () => {
  it("shows nothing of an enemy damaging and destroying a bridge on unexplored ground", () => {
    const { state, span } = hiddenDemolition();
    const before = structuredClone(bridgeView(state, 0));
    expect(before.bridges.every((s) => s.health === BRIDGE_HEALTH)).toBe(true);
    stepUntil(state, () => span.health < BRIDGE_HEALTH, 1500);
    expect(bridgeView(state, 0)).toEqual(before);
    stepUntil(
      state,
      () => {
        // Every tick of the demolition, including the collapse itself.
        expect(bridgeView(state, 0)).toEqual(before);
        return span.health === 0;
      },
      1500,
    );
    expect(bridgeView(state, 0)).toEqual(before);
    // It really fell, and red, who explored it, sees it fall.
    expect(state.map.terrain[span.tiles[0]!]).toBe(WATER);
    expect(seesBridge(state, 0, span)).toBe(false);
    const red = bridgeView(state, 1);
    expect(red.bridges.find((s) => s.id === span.id)!.health).toBe(0);
    expect(red.terrain).toContain(WATER);
    expect(red.events.map((e) => e.type)).toEqual(["bridge-destroyed"]);
    // A save keeps it hidden from blue.
    expect(bridgeView(restore(serialize(state)), 0)).toEqual(before);
    // So does the bridge deck the screen builds from blue's terrain.
    expect(
      span.tiles.every((t) => observe(state, 0).map.terrain[t] === BRIDGE),
    ).toBe(true);
  });

  it("shows a damaged bridge's current health once one of its tiles is explored", () => {
    const { state, span } = hiddenDemolition();
    stepUntil(state, () => span.health < BRIDGE_HEALTH, 1500);
    const health = span.health;
    expect(health).toBeGreaterThan(0);
    // Exploring a single tile of the span is enough, like a building.
    state.explored[0][span.tiles.at(-1)!] = 1;
    expect(seesBridge(state, 0, span)).toBe(true);
    const seen = bridgeView(state, 0);
    expect(seen.bridges.find((s) => s.id === span.id)!.health).toBe(health);
    expect(seen.terrain.every((t) => t === BRIDGE)).toBe(true);
  });

  it("shows a collapse found later as water, without announcing it", () => {
    const { state, span } = hiddenDemolition();
    stepUntil(state, () => span.health === 0, 3000);
    // Well after the collapse: its event has left the battle log.
    for (let t = 0; t < 40; t++) step(state);
    const scout = spawnEntity(state, "soldier", 0, tileCenter(27, 10));
    step(state);
    expect(seesBridge(state, 0, span)).toBe(true);
    const seen = bridgeView(state, 0);
    expect(seen.bridges.find((s) => s.id === span.id)!.health).toBe(0);
    for (const tile of span.tiles)
      expect(observe(state, 0).map.terrain[tile]).toBe(WATER);
    expect(seen.events).toEqual([]);
    expect(scout.health).toBeGreaterThan(0);
  });

  it("follows the entity event rule on explored ground: the collapse is announced, the hidden shooter is not named", () => {
    const { state, span, tank } = hiddenDemolition();
    // Blue has explored the bridge but not the Tank's tiles west of it.
    for (const tile of span.tiles) state.explored[0][tile] = 1;
    let shot = false;
    stepUntil(
      state,
      () => {
        for (const e of observe(state, 0).events) {
          if (e.type !== "shot") continue;
          shot = true;
          // Seen landing, from where it landed, by nobody in particular.
          expect(e.entityId).toBe(HIDDEN_SOURCE);
          expect(e.from).toEqual(e.to);
          expect(e.hit).toBeUndefined();
        }
        return span.health === 0;
      },
      1500,
    );
    expect(shot).toBe(true);
    expect(observe(state, 0).entities.some((e) => e.id === tank.id)).toBe(
      false,
    );
    expect(bridgeView(state, 0).events).toEqual([
      expect.objectContaining({ type: "bridge-destroyed", bridgeId: span.id }),
    ]);
  });
});
