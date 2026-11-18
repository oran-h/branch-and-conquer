import { describe, expect, it } from "vitest";
import { createGame } from "../../packages/simulation/src";
import type { Entity } from "../../packages/shared/src";
import {
  idleHarvesters,
  nextIdleHarvester,
} from "../../apps/web/src/input/idle-harvesters";

const template = createGame().entities.find(
  (entity) => entity.owner === 0 && entity.kind === "harvester",
)!;
const idle = (id: number): Entity => ({
  ...template,
  id,
  order: { type: "idle" },
});

describe("idle Harvesters", () => {
  it("counts only living friendly workers on a genuine idle order", () => {
    const units = [
      idle(12),
      { ...idle(30), health: 0 },
      { ...idle(3), owner: 1 },
      { ...idle(4), kind: "tank" },
      { ...idle(5), order: { type: "harvest", depositId: null } },
      { ...idle(6), order: { type: "move", destination: { x: 0, y: 0 } } },
      idle(8),
    ] satisfies Entity[];
    expect(idleHarvesters(units).map((unit) => unit.id)).toEqual([8, 12]);
  });

  it("cycles from the selected worker and skips workers that are no longer idle", () => {
    const first = idle(8),
      second = idle(12),
      third = idle(14);
    const workers = [first, second, third];
    expect(nextIdleHarvester(workers, [])).toBe(first);
    expect(nextIdleHarvester(workers, [8])).toBe(second);
    expect(nextIdleHarvester(workers, [14])).toBe(first);
    expect(nextIdleHarvester([first, third], [8])).toBe(third);
    expect(nextIdleHarvester(workers, [8, 14])).toBe(first);
    expect(nextIdleHarvester([], [8])).toBeUndefined();
  });
});
