import { describe, expect, it } from "vitest";
import { DEFINITIONS, tileCenter } from "@bac/content";
import {
  createGame,
  hashState,
  restore,
  serialize,
  shotDamage,
  siegeStatus,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import { advance } from "./index";
import { exploreAll } from "./explore";

const gun = DEFINITIONS.artillery;
/** One Artillery shell's damage to the target, after its armor (#146). */
const shell = (state: GameState, from: Entity, to: Entity) =>
  shotDamage(state, from, to);

/**
 * A Blue (or mirrored Red) Artillery 17 tiles from an enemy Tank, on a map
 * both sides have explored: the Tank is observable, but nobody sees it now.
 */
function siege(owner: PlayerId) {
  const at = (x: number, y: number) =>
    owner === 0 ? tileCenter(x, y) : tileCenter(39 - x, 27 - y);
  const state = exploreAll(createGame());
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const enemy: PlayerId = owner === 0 ? 1 : 0;
  const artillery = spawnEntity(state, "artillery", owner, at(8, 13));
  const tank = spawnEntity(state, "tank", enemy, at(25, 13));
  const attack = () =>
    submitCommand(state, {
      type: "attack",
      targetId: tank.id,
      entityIds: [artillery.id],
      playerId: owner,
      tick: state.tick,
    });
  // A Sentinel four tiles from the Tank: outside the Tank's reach, so it is
  // not shot, but inside its own five-tile sight.
  const spot = () => spawnEntity(state, "soldier", owner, at(21, 13));
  return { state, at, artillery, tank, attack, spot };
}

describe("Artillery under fog of war: no spotter, no fire", () => {
  it.each([0, 1] as const)(
    "holds fire on an explored target nobody sees now (owner %i)",
    (owner) => {
      const { state, artillery, tank, attack } = siege(owner);
      expect(attack().ok).toBe(true);
      advance(state, gun.cooldown * 2);
      expect(tank.health).toBe(tank.maxHealth);
      expect(artillery.order).toEqual({ type: "attack", targetId: tank.id });
      expect(siegeStatus(state, artillery)).toBe("needs-spotter");
    },
  );

  it.each([0, 1] as const)(
    "fires once one of its owner's units sees the target, and an idle gun only picks spotted targets (owner %i)",
    (owner) => {
      const { state, artillery, tank, spot } = siege(owner);
      expect(artillery.order.type).toBe("idle");
      advance(state, 40);
      expect(tank.health).toBe(tank.maxHealth);
      spot();
      step(state);
      expect(tank.health).toBe(tank.maxHealth - shell(state, artillery, tank));
    },
  );

  it("an idle gun picks a spotted enemy over a nearer unspotted one", () => {
    const { state, at, artillery, tank, spot } = siege(0);
    const nearer = spawnEntity(state, "tank", 1, at(16, 20));
    spot();
    step(state);
    expect(nearer.health).toBe(nearer.maxHealth);
    expect(tank.health).toBe(tank.maxHealth - shell(state, artillery, tank));
  });

  it("stops firing as soon as the spotter stops seeing the target", () => {
    const { state, at, artillery, tank, attack, spot } = siege(0);
    attack();
    const spotter = spot();
    step(state);
    expect(tank.health).toBe(tank.maxHealth - shell(state, artillery, tank));
    expect(siegeStatus(state, artillery)).toBe("firing");
    Object.assign(spotter, at(9, 20));
    advance(state, gun.cooldown * 2);
    expect(tank.health).toBe(tank.maxHealth - shell(state, artillery, tank));
    expect(siegeStatus(state, artillery)).toBe("needs-spotter");
    // A spotter returns, and the gun fires again on the same order.
    Object.assign(spotter, at(21, 13));
    step(state);
    expect(tank.health).toBe(
      tank.maxHealth - 2 * shell(state, artillery, tank),
    );
  });

  it("counts a building's sight as spotting", () => {
    const { state, at, artillery, tank, attack } = siege(0);
    attack();
    // A Turret five tiles away: its sight reaches the Tank, its weapon not.
    spawnEntity(state, "turret", 0, at(20, 13));
    step(state);
    expect(tank.health).toBe(tank.maxHealth - shell(state, artillery, tank));
  });

  it("is spotted for only by sight: another Artillery's range does not count", () => {
    const { state, at, tank, attack } = siege(0);
    attack();
    // A second gun 10 tiles from the Tank: in range, but beyond its sight.
    const second = spawnEntity(state, "artillery", 0, at(15, 13));
    advance(state, gun.cooldown);
    expect(tank.health).toBe(tank.maxHealth);
    // Four tiles away, its own short sight spots the Tank for both guns.
    Object.assign(second, at(21, 13));
    step(state);
    expect(tank.health).toBeLessThan(tank.maxHealth);
  });

  it("continues identically from a snapshot taken while it holds fire", () => {
    const { state, at, attack } = siege(0);
    attack();
    advance(state, 30);
    const copy = restore(serialize(state));
    for (const s of [state, copy]) {
      spawnEntity(s, "soldier", 0, at(21, 13));
      advance(s, gun.cooldown * 2);
    }
    expect(hashState(copy)).toBe(hashState(state));
  });
});
