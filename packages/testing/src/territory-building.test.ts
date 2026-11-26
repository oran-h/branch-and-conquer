import { describe, expect, it } from "vitest";
import type { GameState } from "@bac/shared";
import { tileCenter } from "@bac/content";
import {
  connectedTerritory,
  createGame,
  headquarters,
  sellCheck,
  siteCheck,
  spawnEntity,
  tileOf,
} from "@bac/simulation";
import { navyPlan, portSite } from "../../computer-ai/src/navy";
import { ownCorridor } from "./territory-helpers";

/**
 * Building by territory (#365): a site is legal on the builder's own
 * territory connected to its headquarters, wherever that is. A held Vantage
 * Point keeps its forward build radius until its owner agrees otherwise.
 */

const OFF = {
  ok: false,
  reason: "Build on your territory, connected to your headquarters.",
};

/** Only both headquarters remain, so nothing moves the border. */
function battlefield(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

/** An open tile 20 tiles east of the blue headquarters' row, or nearby. */
function farTile(state: GameState) {
  const hq = tileOf(headquarters(state, 0)!);
  for (let dx = 20; dx < 30; dx++)
    for (const dy of [0, -1, 1, -2, 2]) {
      const x = hq.tileX + dx,
        y = hq.tileY + dy;
      if (state.map.terrain[y * state.map.width + x] === 0) return { x, y };
    }
  throw new Error("No open tile found");
}

describe("building by territory", () => {
  it("a turret can be built on connected territory far from the HQ", () => {
    const state = battlefield();
    const far = farTile(state);
    expect(siteCheck(state, 0, "turret", far.x, far.y)).toEqual(OFF);
    ownCorridor(state, 0, far.x, far.y);
    expect(siteCheck(state, 0, "turret", far.x, far.y)).toEqual({ ok: true });
  });

  it("a cut-off pocket cannot be built in, and can once reconnected", () => {
    const state = battlefield();
    const far = farTile(state);
    const path = ownCorridor(state, 0, far.x, far.y);
    const cut = path[Math.floor(path.length / 2)]!;
    const i = cut.y * state.map.width + cut.x;
    state.territory!.owner[i] = -1;
    expect(siteCheck(state, 0, "turret", far.x, far.y)).toEqual(OFF);
    state.territory!.owner[i] = 0;
    expect(siteCheck(state, 0, "turret", far.x, far.y)).toEqual({ ok: true });
  });

  it("neutral and enemy tiles are refused even within 8 tiles of the HQ", () => {
    const state = battlefield();
    const hq = tileOf(headquarters(state, 0)!);
    const x = hq.tileX + 6,
      y = hq.tileY;
    expect(siteCheck(state, 0, "turret", x, y)).toEqual({ ok: true });
    const i = y * state.map.width + x;
    for (const owner of [-1, 1]) {
      state.territory!.owner[i] = owner;
      expect(siteCheck(state, 0, "turret", x, y)).toEqual(OFF);
    }
  });

  it("a Port needs a connected bank", () => {
    const state = battlefield();
    const hq = tileOf(headquarters(state, 0)!);
    const { width, height, terrain } = state.map;
    // The nearest open bank tile to the blue headquarters.
    let bank = { x: -1, y: -1, d: Infinity };
    for (let y = 1; y < height - 1; y++)
      for (let x = 1; x < width - 1; x++) {
        if (terrain[y * width + x] !== 0) continue;
        const wet = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].some(([dx, dy]) => terrain[(y + dy!) * width + x + dx!] === 2);
        const d = (x - hq.tileX) ** 2 + (y - hq.tileY) ** 2;
        if (wet && d < bank.d) bank = { x, y, d };
      }
    state.explored[0].fill(1);
    expect(siteCheck(state, 0, "port", bank.x, bank.y)).toEqual(OFF);
    ownCorridor(state, 0, bank.x, bank.y);
    expect(siteCheck(state, 0, "port", bank.x, bank.y)).toEqual({ ok: true });
  });

  it("a held Vantage Point still allows building in its radius", () => {
    const state = battlefield();
    const vantage = state.map.vantagePoints!.find((vp) => vp.id === 3)!;
    expect(siteCheck(state, 0, "turret", 22, 21)).toEqual(OFF);
    spawnEntity(state, "soldier", 0, { x: vantage.x, y: vantage.y });
    expect(siteCheck(state, 0, "turret", 22, 21)).toEqual({ ok: true });
  });

  it("connectedTerritory follows only the player's own tiles from its HQ", () => {
    const state = battlefield();
    const far = farTile(state);
    ownCorridor(state, 0, far.x, far.y);
    const i = far.y * state.map.width + far.x;
    expect(connectedTerritory(state, 0)[i]).toBe(1);
    expect(connectedTerritory(state, 1)[i]).toBe(0);
    // Red owning the same corridor tiles would not connect them for blue.
    const red = tileOf(headquarters(state, 1)!);
    expect(
      connectedTerritory(state, 0)[red.tileY * state.map.width + red.tileX],
    ).toBe(0);
    expect(
      connectedTerritory(state, 1)[red.tileY * state.map.width + red.tileX],
    ).toBe(1);
  });
});

describe("selling by territory", () => {
  it("a unit or building on own territory can be sold, and not on neutral or enemy ground", () => {
    const state = battlefield();
    const far = farTile(state);
    const soldier = spawnEntity(state, "soldier", 0, tileCenter(far.x, far.y));
    const turret = spawnEntity(
      state,
      "turret",
      0,
      tileCenter(far.x, far.y + 1),
    );
    turret.construction = 0;
    const NOT = {
      ok: false,
      reason: "Only units and buildings on your territory can be sold.",
    };
    expect(sellCheck(state, 0, soldier.id)).toEqual(NOT);
    expect(sellCheck(state, 0, turret.id)).toEqual(NOT);
    const { width } = state.map;
    state.territory!.owner[far.y * width + far.x] = 0;
    state.territory!.owner[(far.y + 1) * width + far.x] = 0;
    // Owned but cut off from the HQ: selling only asks for ownership.
    expect(sellCheck(state, 0, soldier.id)).toEqual({ ok: true });
    expect(sellCheck(state, 0, turret.id)).toEqual({ ok: true });
    state.territory!.owner[far.y * width + far.x] = 1;
    expect(sellCheck(state, 0, soldier.id)).toEqual(NOT);
  });
});

describe("the opponent's Port site", () => {
  /** Red has explored everything and fights well enough to want a Port. */
  function readyRed(): GameState {
    const state = battlefield();
    state.explored[1].fill(1);
    state.tick = 3000;
    state.players[1].credits = 5000;
    return state;
  }

  it("picks a Port site only on its connected territory", () => {
    const state = readyRed();
    const hq = headquarters(state, 1)!;
    expect(portSite(state, 1, hq)).toBeUndefined();
    const site = nearestBank(state, 1);
    ownCorridor(state, 1, site.x, site.y);
    expect(portSite(state, 1, hq)).toEqual({ tileX: site.x, tileY: site.y });
  });

  it("does not hold back credits for a Port while it has no legal bank", () => {
    const state = readyRed();
    const hq = headquarters(state, 1)!;
    const at = { x: hq.x, y: hq.y };
    for (let i = 0; i < 5; i++) spawnEntity(state, "soldier", 1, at);
    for (let i = 0; i < 2; i++) spawnEntity(state, "harvester", 1, at);
    state.players[1].credits = 100;
    // Between Port attempts (it tries every 100 ticks), where saving used to
    // be reported without looking for a legal bank.
    state.tick = 3020;
    const units = state.entities.filter((e) => e.owner === 1);
    expect(navyPlan(state, 1, hq, units, 5, { x: 0, y: 0 }).saving).toBe(false);
    const site = nearestBank(state, 1);
    ownCorridor(state, 1, site.x, site.y);
    expect(navyPlan(state, 1, hq, units, 5, { x: 0, y: 0 }).saving).toBe(true);
  });
});

/** The open bank tile nearest to `player`'s headquarters. */
function nearestBank(state: GameState, player: 0 | 1) {
  const hq = tileOf(headquarters(state, player)!);
  const { width, height, terrain } = state.map;
  let bank = { x: -1, y: -1, d: Infinity };
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      if (terrain[y * width + x] !== 0) continue;
      const wet = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => terrain[(y + dy!) * width + x + dx!] === 2);
      const d = (x - hq.tileX) ** 2 + (y - hq.tileY) ** 2;
      if (wet && d < bank.d) bank = { x, y, d };
    }
  return bank;
}
