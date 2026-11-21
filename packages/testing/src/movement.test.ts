import { describe, expect, it } from "vitest";
import {
  createGame,
  distance,
  findPath,
  spawnEntity,
  submitCommand,
  walkable,
} from "@bac/simulation";
import { tileCenter } from "@bac/content";
import { advance } from "./index";
describe("movement scenarios", () => {
  it("finishes a move to the nearest open tile when the destination is rock", () => {
    const state = createGame();
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: 0,
        entityIds: [3],
        destination: tileCenter(17, 11),
      }).ok,
    ).toBe(true);
    advance(state, 1000);
    const unit = state.entities.find((entity) => entity.id === 3)!;
    expect(unit.order.type).toBe("idle");
    expect(
      walkable(state, Math.floor(unit.x / 1000), Math.floor(unit.y / 1000)),
    ).toBe(true);
  });
  it("moves around rock obstacles and separates a group destination", () => {
    const state = createGame();
    const soldiers = state.entities.filter(
      (e) => e.owner === 0 && e.kind === "soldier",
    );
    const path = findPath(state, tileCenter(14, 21), tileCenter(20, 21));
    // Rocks block the straight row, so the path detours off it.
    expect(path.some((p) => Math.floor(p.y / 1000) !== 21)).toBe(true);
    for (const p of path)
      expect(
        walkable(state, Math.floor(p.x / 1000), Math.floor(p.y / 1000)),
      ).toBe(true);
    const target = tileCenter(14, 31);
    submitCommand(state, {
      type: "move",
      playerId: 0,
      tick: 0,
      entityIds: soldiers.map((e) => e.id),
      destination: target,
    });
    advance(state, 500);
    for (const soldier of soldiers)
      expect(distance(soldier, target)).toBeLessThan(1800);
    expect(new Set(soldiers.map((e) => `${e.x},${e.y}`)).size).toBe(3);
  });

  it("recovers from opposing friendly traffic in an ordinary corridor", () => {
    const state = createGame();
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const a = spawnEntity(state, "soldier", 0, tileCenter(10, 10)),
      b = spawnEntity(state, "soldier", 0, tileCenter(14, 10));
    submitCommand(state, {
      type: "move",
      playerId: 0,
      tick: 0,
      entityIds: [a.id],
      destination: tileCenter(14, 10),
    });
    submitCommand(state, {
      type: "move",
      playerId: 0,
      tick: 0,
      entityIds: [b.id],
      destination: tileCenter(10, 10),
    });
    advance(state, 400);
    expect(distance(a, tileCenter(14, 10))).toBeLessThan(200);
    expect(distance(b, tileCenter(10, 10))).toBeLessThan(200);
  });
});
