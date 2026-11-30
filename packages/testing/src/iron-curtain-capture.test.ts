import { describe, expect, it } from "vitest";
import { IRON_CURTAIN_TICKS } from "@bac/content";
import type { PlayerId } from "@bac/shared";
import { step, territoryOwner, updateTerritory } from "@bac/simulation";
import {
  battlefield,
  buildingOn,
  farTile,
  stageFlip,
} from "./building-capture-helpers";
import { OWNERS, capture, field, other } from "./engineer-helpers";
import { curtain } from "./iron-curtain-helpers";

// A building under an Iron Curtain cannot be captured (#810): the capture
// waits and completes once the curtain has ended.

/** Casts `owner`'s curtain on a tile, with the credits and vision for it. */
function castOn(
  state: ReturnType<typeof battlefield>,
  owner: PlayerId,
  tile: { x: number; y: number },
) {
  state.explored[owner].fill(1);
  state.players[owner].credits = 2000;
  expect(curtain(state, owner, tile.x, tile.y)).toEqual({ ok: true });
  step(state);
}

describe("an Iron Curtain against capture (#810)", () => {
  it.each(OWNERS)(
    "an Engineer waits beside a protected building, then takes it after the curtain (Engineer owner %i)",
    (owner) => {
      const { state, turret, engineers, tile } = field(owner);
      const [engineer] = engineers;
      turret.health = Math.floor(turret.maxHealth / 2) - 1;
      castOn(state, other(owner), tile);
      expect(turret.ironCurtain).toBe(true);
      expect(capture(state, owner, engineers, turret)).toEqual({ ok: true });
      const end = state.ironCurtains[0]!.startTick + IRON_CURTAIN_TICKS;
      while (state.tick < end) {
        step(state);
        expect(turret.owner).toBe(other(owner));
      }
      // It reached the Turret and waited there, keeping its order.
      expect(engineer!.order).toEqual({
        type: "capture",
        buildingId: turret.id,
      });
      expect(state.entities).toContain(engineer);
      step(state);
      expect(turret.owner).toBe(owner);
      expect(state.entities).not.toContain(engineer);
    },
  );

  it.each(OWNERS)(
    "territory leaves a protected building's tile one step short, then flips it with the building (defender %i)",
    (defender) => {
      const state = battlefield();
      const tile = farTile(state);
      const turret = buildingOn(state, "turret", defender, tile);
      castOn(state, defender, tile);
      const challenger = other(defender);
      stageFlip(state, tile, challenger);
      const i = tile.y * state.map.width + tile.x;
      const staged = state.territory!.progress[i];
      updateTerritory(state);
      expect(territoryOwner(state, tile.x, tile.y)).toBe(defender);
      expect(turret.owner).toBe(defender);
      expect(state.territory!.progress[i]).toBe(staged);
      // Once the curtain ends, the next update takes tile and building.
      delete turret.ironCurtain;
      updateTerritory(state);
      expect(territoryOwner(state, tile.x, tile.y)).toBe(challenger);
      expect(turret.owner).toBe(challenger);
    },
  );

  it.each(OWNERS)(
    "territory does not cancel a protected building site (defender %i)",
    (defender) => {
      const state = battlefield();
      const tile = farTile(state);
      const site = buildingOn(state, "turret", defender, tile);
      site.construction = 100;
      castOn(state, defender, tile);
      stageFlip(state, tile, other(defender));
      updateTerritory(state);
      expect(state.entities).toContain(site);
      expect(site.owner).toBe(defender);
      expect(territoryOwner(state, tile.x, tile.y)).toBe(defender);
    },
  );
});
