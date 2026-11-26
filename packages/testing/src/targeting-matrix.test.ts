import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import { createGame, spawnEntity, step } from "@bac/simulation";

describe("healing is not a weapon", () => {
  it("lets a Medic heal a wounded friendly aircraft in its circle", () => {
    const s = createGame();
    s.entities = s.entities.filter((e) => e.kind === "headquarters");
    spawnEntity(s, "medic", 0, tileCenter(12, 12));
    const plane = spawnEntity(s, "aircraft", 0, tileCenter(12, 13));
    plane.order = { type: "idle" };
    plane.health = 50;
    for (let i = 0; i < 10; i++) step(s);
    expect(plane.health).toBeGreaterThan(50);
  });
});
