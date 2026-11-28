import { describe, expect, it } from "vitest";
import type { Entity } from "../../packages/shared/src/index";
import {
  flagCloth,
  minimapRallyFlags,
  rallyFlags,
} from "../../apps/web/src/rendering/rally-flags";
import { createGame } from "../../packages/simulation/src/index";

const hq = (overrides?: Entity["rallyOverrides"]) =>
  ({
    kind: "headquarters",
    rally: { x: 1500, y: 2500 },
    ...(overrides ? { rallyOverrides: overrides } : {}),
  }) as Entity;

describe("rally flags (#544)", () => {
  it("shows only the default rally until a category point is set", () => {
    expect(rallyFlags(hq()).map((f) => [f.category, f.point])).toEqual([
      ["default", { x: 1500, y: 2500 }],
    ]);
  });

  it("adds each set category after the default, infantry first", () => {
    const flags = rallyFlags(
      hq({ vehicles: { x: 9500, y: 4500 }, infantry: { x: 7500, y: 1500 } }),
    );
    expect(flags.map((f) => [f.category, f.point])).toEqual([
      ["default", { x: 1500, y: 2500 }],
      ["infantry", { x: 7500, y: 1500 }],
      ["vehicles", { x: 9500, y: 4500 }],
    ]);
    expect(
      rallyFlags(hq({ vehicles: { x: 1, y: 1 } })).map((f) => f.category),
    ).toEqual(["default", "vehicles"]);
  });

  it("tells the three flags apart by shape as well as colour", () => {
    const flags = rallyFlags(
      hq({ infantry: { x: 1, y: 1 }, vehicles: { x: 2, y: 2 } }),
    );
    expect(new Set(flags.map((f) => f.color)).size).toBe(3);
    expect(new Set(flags.map((f) => f.shape)).size).toBe(3);
    expect(new Set(flags.map((f) => flagCloth(f.shape, 10).length)).size).toBe(
      3,
    );
  });

  it("puts only the player's own set category points on the minimap", () => {
    const state = createGame();
    expect(minimapRallyFlags(state)).toEqual([]);
    const own = state.entities.find(
      (e) => e.kind === "headquarters" && e.owner === 0,
    )!;
    const enemy = state.entities.find(
      (e) => e.kind === "headquarters" && e.owner === 1,
    )!;
    enemy.rallyOverrides = { infantry: { x: 60500, y: 9500 } };
    expect(minimapRallyFlags(state)).toEqual([]);
    own.rallyOverrides = { vehicles: { x: 14500, y: 40500 } };
    expect(minimapRallyFlags(state).map((f) => [f.category, f.point])).toEqual([
      ["vehicles", { x: 14500, y: 40500 }],
    ]);
  });
});
