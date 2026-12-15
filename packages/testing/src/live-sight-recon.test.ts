/**
 * Live sight (#358) with the systems that joined main alongside it: recon
 * drones (#370), strongpoints (#632) and the map scan. Each must lose an
 * enemy at the same boundary as everything else: when current sight of it
 * ends, not when exploration does. Both owners, so neither side is favoured.
 */
import { describe, expect, it } from "vitest";
import { RECON_HEALTH, SCAN_COST, SCAN_TICKS } from "@bac/content";
import type { Entity, GameState, PlayerId, ReconFlight } from "@bac/shared";
import {
  canObserve,
  createGame,
  headquarters,
  isVisible,
  observe,
  revealVision,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
} from "@bac/simulation";
import { advance } from "./index";
import { createLiveGame, exploreAll } from "./explore";

const other = (owner: PlayerId): PlayerId => (owner === 0 ? 1 : 0);

/**
 * Only the headquarters, every tile explored by both sides, and sight as
 * the headquarters give it: the middle of the map is explored but out of
 * sight for both. An idle enemy Tank stands there.
 */
function midfield(live: boolean, owner: PlayerId) {
  const state = exploreAll(live ? createLiveGame() : createGame());
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  revealVision(state);
  const [blue, red] = [headquarters(state, 0)!, headquarters(state, 1)!];
  const middle = {
    x: Math.round((blue.x + red.x) / 2),
    y: Math.round((blue.y + red.y) / 2),
  };
  const tank = spawnEntity(state, "tank", other(owner), middle);
  tank.order = { type: "idle" };
  const { tileX, tileY } = tileOf(tank);
  return { state, tank, tileX, tileY };
}

/** A recon drone of `owner` hovering over `at`, as if mid-route. */
function recon(state: GameState, owner: PlayerId, at: Entity): ReconFlight {
  const flight: ReconFlight = {
    id: state.nextId++,
    owner,
    headquartersId: headquarters(state, owner)!.id,
    x: at.x,
    y: at.y,
    route: [tileOf(at), tileOf(at)],
    leg: 1,
    health: RECON_HEALTH,
    launchTick: state.tick,
    endTick: state.tick + 100,
  };
  state.recons.push(flight);
  return flight;
}

describe("recon sight with live sight (#358, #370)", () => {
  it.each([0, 1] as const)(
    "shows an enemy on explored ground out of sight only while the drone sees it, and adds no sight (owner %i)",
    (owner) => {
      const { state, tank, tileX, tileY } = midfield(true, owner);
      // Explored is not enough with live sight.
      expect(isVisible(state, owner, tileX, tileY)).toBe(false);
      expect(canObserve(state, owner, tank)).toBe(false);
      expect(observe(state, owner).entities).not.toContainEqual(
        expect.objectContaining({ id: tank.id }),
      );

      const flight = recon(state, owner, tank);
      revealVision(state);
      expect(canObserve(state, owner, tank)).toBe(true);
      expect(observe(state, owner).entities.map((e) => e.id)).toContain(
        tank.id,
      );
      // The drone's sight is its own: no tile enters the player's sight.
      expect(isVisible(state, owner, tileX, tileY)).toBe(false);
      // Nor does it update what the player remembers there.
      expect(
        observe(state, owner).visible[owner][tileY * state.map.width + tileX],
      ).toBe(0);

      // Gone with the drone.
      state.recons = state.recons.filter((r) => r !== flight);
      revealVision(state);
      expect(canObserve(state, owner, tank)).toBe(false);
      expect(observe(state, owner).entities.map((e) => e.id)).not.toContain(
        tank.id,
      );
    },
  );

  it.each([0, 1] as const)(
    "shows an enemy recon drone only over ground in current sight, unlike Classic (owner %i)",
    (owner) => {
      for (const live of [true, false]) {
        const { state, tank } = midfield(live, owner);
        // The enemy flies over its own Tank, in the middle.
        recon(state, other(owner), tank);
        const seen = observe(state, owner).recons.length;
        expect(seen).toBe(live ? 0 : 1);
      }
    },
  );
});

describe("strongpoint attack orders with live sight (#358, #632)", () => {
  /** A Blue (or Red) Tank at home and an enemy-held strongpoint. */
  function strongpoint(live: boolean, owner: PlayerId) {
    const state = exploreAll(live ? createLiveGame(632) : createGame(632));
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const building = state.garrisons![0]!;
    building.owner = other(owner);
    const home = headquarters(state, owner)!;
    const tank = spawnEntity(state, "tank", owner, {
      x: home.x,
      y: home.y + 1000,
    });
    tank.order = { type: "idle" };
    revealVision(state);
    const order = () =>
      submitCommand(state, {
        type: "attack-garrison",
        playerId: owner,
        tick: state.tick,
        entityIds: [tank.id],
        garrisonId: building.id,
      });
    return { state, building, order };
  }

  it.each([0, 1] as const)(
    "refuses an order on a strongpoint out of current sight, as on one never seen (owner %i)",
    (owner) => {
      const live = strongpoint(true, owner);
      const { tileX, tileY } = tileOf(live.building);
      expect(isVisible(live.state, owner, tileX, tileY)).toBe(false);
      expect(live.order()).toEqual({
        ok: false,
        reason: "Choose an explored, intact strongpoint.",
      });
      // Once a unit sees it, the same order is accepted.
      spawnEntity(live.state, "soldier", owner, {
        x: live.building.x,
        y: live.building.y + 1500,
      }).order = { type: "idle" };
      revealVision(live.state);
      expect(live.order()).toEqual({ ok: true });

      // In Classic, explored ground stays in sight.
      expect(strongpoint(false, owner).order()).toEqual({ ok: true });
    },
  );
});

describe("a map scan with live sight", () => {
  it.each([0, 1] as const)(
    "shows the whole field to the scanning player only, then the live fog again (owner %i)",
    (owner) => {
      const { state, tank, tileX, tileY } = midfield(true, owner);
      state.players[owner].credits = SCAN_COST;
      expect(
        submitCommand(state, {
          type: "scan",
          playerId: owner,
          tick: state.tick,
          headquartersId: headquarters(state, owner)!.id,
        }).ok,
      ).toBe(true);
      step(state);
      const scanned = observe(state, owner);
      expect(scanned.entities.map((e) => e.id)).toContain(tank.id);
      expect(scanned.visible[owner].every((t) => t === 1)).toBe(true);
      expect(scanned.rememberedBuildings[owner]).toEqual([]);
      // The authoritative state gains nothing: weapons still cannot see it.
      expect(isVisible(state, owner, tileX, tileY)).toBe(false);
      expect(canObserve(state, owner, tank)).toBe(false);

      advance(state, SCAN_TICKS);
      expect(observe(state, owner).entities.map((e) => e.id)).not.toContain(
        tank.id,
      );
    },
  );
});
