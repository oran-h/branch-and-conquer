import { describe, expect, it } from "vitest";
import type { EntityKind, GameState } from "@bac/shared";
import { tileCenter } from "@bac/content";
import { desiredDogCount } from "@bac/computer-ai";
import { createGame, spawnEntity } from "@bac/simulation";

// When the computer opponent buys Attack Dogs (#423).

const enemies = (kinds: EntityKind[]) => {
  const state: GameState = createGame();
  return kinds.map((kind, i) =>
    spawnEntity(state, kind, 0, tileCenter(10 + i, 10)),
  );
};

describe("the opponent's Attack Dogs (#423)", () => {
  it("wants none before its army has six fighters", () => {
    expect(desiredDogCount(5, enemies(Array(9).fill("soldier")))).toBe(0);
  });

  it("wants one dog per three enemy foot soldiers it sees, at most two", () => {
    expect(desiredDogCount(6, enemies(["soldier", "soldier"]))).toBe(0);
    expect(desiredDogCount(6, enemies(["soldier", "grenadier", "medic"]))).toBe(
      1,
    );
    expect(desiredDogCount(9, enemies(Array(12).fill("soldier")))).toBe(2);
  });

  it("wants none against vehicles alone", () => {
    expect(
      desiredDogCount(9, enemies(["tank", "tank", "tank", "artillery"])),
    ).toBe(0);
  });
});
