import { describe, expect, it } from "vitest";
import { tileCenter } from "../../packages/content/src/index";
import { createGame, spawnEntity } from "../../packages/simulation/src/index";
import { describeOrder } from "../../apps/web/src/ui/labels";

describe("harvester status label", () => {
  it("keeps the carried count visible for an ordinary Harvester", () => {
    const state = createGame();
    const h = spawnEntity(state, "harvester", 0, tileCenter(8, 13));
    h.order = { type: "harvest", depositId: null };
    h.cargo = 70;
    expect(describeOrder(h)).toBe("Harvesting · 70/100 carried");
    h.cargo = 100;
    expect(describeOrder(h)).toBe("Returning resources · 100/100 carried");
  });

  it("uses the Heavy Harvester's own capacity", () => {
    const state = createGame();
    const h = spawnEntity(state, "heavy-harvester", 0, tileCenter(8, 13));
    h.order = { type: "harvest", depositId: null };
    h.cargo = 200;
    expect(describeOrder(h)).toBe("Harvesting · 200/300 carried");
    h.cargo = 300;
    expect(describeOrder(h)).toBe("Returning resources · 300/300 carried");
  });
});
