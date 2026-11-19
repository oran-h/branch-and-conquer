import { describe, expect, it } from "vitest";
import { tileCenter } from "../../packages/content/src/index";
import { createGame, spawnEntity } from "../../packages/simulation/src/index";
import { describeOrder } from "../../apps/web/src/ui/labels";
import { exploreAll } from "../../packages/testing/src/explore";

describe("siege weapon label", () => {
  it("says why an Artillery with an attack order is holding fire", () => {
    const state = exploreAll(createGame());
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const gun = spawnEntity(state, "artillery", 0, tileCenter(8, 13));
    const tank = spawnEntity(state, "tank", 1, tileCenter(25, 13));
    gun.order = { type: "attack", targetId: tank.id };
    expect(describeOrder(gun, state)).toBe("Holding fire · needs a spotter");
    spawnEntity(state, "soldier", 0, tileCenter(21, 13));
    expect(describeOrder(gun, state)).toBe("Engaging enemy");
    // Without the state, the label stays as before.
    expect(describeOrder(gun)).toBe("Engaging enemy");
  });
});
