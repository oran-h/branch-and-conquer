import { describe, expect, it } from "vitest";
import { TILE, type GameState, type PlayerId } from "@bac/shared";
import { CAMOUFLAGE_TICKS, DEFINITIONS, tileCenter } from "@bac/content";
import {
  canObserve,
  createGame,
  footprintTiles,
  restore,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { advance } from "./index";
import { createTunnelTestGame } from "./tunnel-fixtures";

const tileOf = (unit: { x: number; y: number }) => ({
  x: Math.floor(unit.x / TILE),
  y: Math.floor(unit.y / TILE),
});

function hiddenSentinel(
  state: GameState,
  x: number,
  y: number,
  owner: PlayerId = 1,
) {
  const unit = spawnEntity(state, "soldier", owner, tileCenter(x, y));
  unit.order = { type: "idle" };
  // The longest camouflage the ability gives, so a snapshot can restore it.
  unit.camouflagedUntil = state.tick + CAMOUFLAGE_TICKS;
  expect(canObserve(state, (1 - owner) as PlayerId, unit)).toBe(false);
  return unit;
}

function refinerySite(state: GameState, builder: PlayerId = 0) {
  for (let y = 0; y < state.map.height; y++)
    for (let x = 0; x < state.map.width; x++)
      if (siteCheck(state, builder, "refinery", x, y).ok) return { x, y };
  throw new Error("no refinery site");
}

function buildRefinery(
  state: GameState,
  builder: PlayerId,
  site: { x: number; y: number },
) {
  expect(
    submitCommand(state, {
      type: "build",
      playerId: builder,
      tick: state.tick,
      buildingKind: "refinery",
      tileX: site.x,
      tileY: site.y,
    }),
  ).toEqual({ ok: true });
  step(state);
}

function inFootprint(
  site: { x: number; y: number },
  unit: { x: number; y: number },
) {
  const at = tileOf(unit);
  return footprintTiles("refinery", site.x, site.y).some(
    ({ x, y }) => x === at.x && y === at.y,
  );
}

const bodies = (a: { kind: string }, b: { kind: string }) =>
  DEFINITIONS[a.kind as "soldier"].radius +
  DEFINITIONS[b.kind as "soldier"].radius;

function refineryGame(builder: PlayerId) {
  const state = createGame(1);
  state.explored.forEach((tiles) => tiles.fill(1));
  state.players[builder].credits = 5000;
  return state;
}

describe("building over a hidden enemy unit (#828)", () => {
  it("moves a camouflaged unit out of a new Refinery and lets it walk away", () => {
    const state = createGame(1);
    state.explored.forEach((tiles) => tiles.fill(1));
    state.players[0].credits = 5000;
    const site = refinerySite(state);
    const unit = hiddenSentinel(state, site.x, site.y);
    expect(
      submitCommand(state, {
        type: "build",
        playerId: 0,
        tick: state.tick,
        buildingKind: "refinery",
        tileX: site.x,
        tileY: site.y,
      }),
    ).toEqual({ ok: true });
    step(state);
    const footprint = footprintTiles("refinery", site.x, site.y);
    const at = tileOf(unit);
    expect(footprint.some(({ x, y }) => x === at.x && y === at.y)).toBe(false);
    const start = { x: unit.x, y: unit.y };
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 1,
        tick: state.tick,
        entityIds: [unit.id],
        destination: tileCenter(at.x, at.y + 4),
      }).ok,
    ).toBe(true);
    advance(state, 200);
    expect(Math.hypot(unit.x - start.x, unit.y - start.y)).toBeGreaterThan(
      TILE,
    );
  });

  it("moves a camouflaged unit off a new Tunnel Entrance tile", () => {
    const state = createTunnelTestGame();
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    state.players[0].credits = 2000;
    const end = { tileX: 15, tileY: 16 };
    const unit = hiddenSentinel(state, end.tileX, end.tileY);
    expect(
      submitCommand(state, {
        type: "build-tunnel",
        playerId: 0,
        tick: state.tick,
        start: { tileX: 9, tileY: 16 },
        end,
      }).ok,
    ).toBe(true);
    step(state);
    expect(state.tunnels).toHaveLength(1);
    const at = tileOf(unit);
    expect(at.x !== end.tileX || at.y !== end.tileY).toBe(true);
    expect(Math.abs(at.x - end.tileX) + Math.abs(at.y - end.tileY)).toBe(1);
  });

  it("still refuses a site with a visible unit on it", () => {
    const state = createGame(1);
    state.explored.forEach((tiles) => tiles.fill(1));
    state.players[0].credits = 5000;
    const site = refinerySite(state);
    const unit = spawnEntity(state, "soldier", 1, tileCenter(site.x, site.y));
    unit.order = { type: "idle" };
    expect(siteCheck(state, 0, "refinery", site.x, site.y)).toEqual({
      ok: false,
      reason: "Units are in the way.",
    });
  });

  it.each([0, 1] as const)(
    "does not put the unit on a unit already beside the site (builder %i)",
    (builder) => {
      const hiddenOwner = (1 - builder) as PlayerId;
      const state = refineryGame(builder);
      const site = refinerySite(state, builder);
      const unit = hiddenSentinel(state, site.x, site.y, hiddenOwner);

      // Learn where the unit lands when nothing is in the way.
      const probe = restore(serialize(state));
      buildRefinery(probe, builder, site);
      const landing = probe.entities.find((e) => e.id === unit.id)!;
      expect(inFootprint(site, landing)).toBe(false);

      const blocker = spawnEntity(state, "soldier", hiddenOwner, {
        x: landing.x + 100,
        y: landing.y,
      });
      blocker.order = { type: "hold-position" };
      const blockerAt = { x: blocker.x, y: blocker.y };
      buildRefinery(state, builder, site);

      expect(state.entities).toContain(unit);
      expect(inFootprint(site, unit)).toBe(false);
      expect(
        Math.hypot(unit.x - blocker.x, unit.y - blocker.y),
      ).toBeGreaterThanOrEqual(bodies(unit, blocker));
      expect({ x: blocker.x, y: blocker.y }).toEqual(blockerAt);
      expect(blocker.order).toEqual({ type: "hold-position" });
      expect(unit.order).toEqual({ type: "idle" });
    },
  );

  it.each([0, 1] as const)(
    "moves two hidden units in one site to separate tiles (builder %i)",
    (builder) => {
      const hiddenOwner = (1 - builder) as PlayerId;
      const state = refineryGame(builder);
      const site = refinerySite(state, builder);
      const a = hiddenSentinel(state, site.x, site.y, hiddenOwner);
      const b = hiddenSentinel(state, site.x, site.y, hiddenOwner);
      b.x += 300;
      expect(inFootprint(site, b)).toBe(true);
      buildRefinery(state, builder, site);

      for (const unit of [a, b]) expect(inFootprint(site, unit)).toBe(false);
      const atA = tileOf(a),
        atB = tileOf(b);
      expect(atA.x !== atB.x || atA.y !== atB.y).toBe(true);
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(
        bodies(a, b),
      );
    },
  );
});
