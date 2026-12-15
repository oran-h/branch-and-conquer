import { describe, expect, it } from "vitest";
import { DEFINITIONS, tileCenter } from "@bac/content";
import {
  createGame,
  headquarters,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { advance } from "./index";
import { exploreAll } from "./explore";

const gun = DEFINITIONS.artillery;

describe("Artillery", () => {
  it("requires 2,500 credits and charges exactly that amount when produced", () => {
    const state = createGame();
    const order = {
      type: "produce",
      kind: "artillery",
      headquartersId: headquarters(state, 0)!.id,
      playerId: 0,
      tick: state.tick,
    } as const;
    state.players[0].credits = 2499;
    expect(submitCommand(state, order).ok).toBe(false);
    state.players[0].credits = 2500;
    expect(submitCommand(state, order).ok).toBe(true);
    step(state);
    expect(state.players[0].credits).toBe(0);
    advance(state, gun.buildTicks);
    expect(state.entities.filter((e) => e.kind === "artillery")).toHaveLength(
      1,
    );
  });

  it.each([0, 1] as const)(
    "shells the opposing headquarters from forward range, with a spotter near it, for owner %i",
    (owner) => {
      // Fog of war: the headquarters must be seen now by one of the owner's
      // units (see artillery-fog.test.ts), here a Sentinel five tiles away,
      // out of its own weapon range.
      const state = exploreAll(createGame());
      const target = headquarters(state, owner === 0 ? 1 : 0)!;
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      // Within 32-tile Artillery range of the target HQ (~27 tiles across mid-map).
      const position = owner === 0 ? tileCenter(38, 22) : tileCenter(33, 25);
      const artillery = spawnEntity(state, "artillery", owner, position);
      const targetX = Math.floor(target.x / 1000);
      const targetY = Math.floor(target.y / 1000);
      spawnEntity(
        state,
        "soldier",
        owner,
        tileCenter(targetX + (owner === 0 ? -5 : 5), targetY),
      );
      expect(
        submitCommand(state, {
          type: "attack",
          targetId: target.id,
          entityIds: [artillery.id],
          playerId: owner,
          tick: state.tick,
        }).ok,
      ).toBe(true);
      step(state);
      expect(target.health).toBe(target.maxHealth - gun.weapon!.damage);
      expect(artillery).toMatchObject(position);
      advance(state, gun.weapon!.cooldown - 1);
      expect(target.health).toBe(target.maxHealth - gun.weapon!.damage);
      step(state);
      expect(target.health).toBe(target.maxHealth - 2 * gun.weapon!.damage);
      expect(artillery).toMatchObject(position);
    },
  );
});
