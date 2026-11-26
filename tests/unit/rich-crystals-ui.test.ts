import { describe, expect, it } from "vitest";
import { createGame, spawnEntity } from "../../packages/simulation/src/index";
import { describeOrder } from "../../apps/web/src/ui/labels";

describe("Rich crystal cargo labels (#300)", () => {
  it("omits credit note for standard 1:1 cargo and shows exact credit value for rich/mixed loads", () => {
    const state = createGame(2026, "verdant-divide", "skirmish", "normal");
    const harv = spawnEntity(state, "harvester", 0, { x: 10000, y: 34000 });

    harv.order = { type: "harvest", depositId: 1 };
    harv.cargo = 50;
    harv.cargoValue = 50;
    expect(describeOrder(harv, state)).toBe("Harvesting · 50/100 carried");

    harv.cargo = 50;
    harv.cargoValue = 75;
    expect(describeOrder(harv, state)).toBe(
      "Harvesting · 50/100 carried (75 cr)",
    );

    harv.cargo = 100;
    harv.cargoValue = 125;
    expect(describeOrder(harv, state)).toBe(
      "Returning resources · 100/100 carried (125 cr)",
    );

    harv.order = { type: "return-cargo", depositId: 3 };
    harv.cargo = 100;
    harv.cargoValue = 150;
    expect(describeOrder(harv, state)).toBe(
      "Returning to headquarters · 100/100 carried (150 cr)",
    );
  });
});
