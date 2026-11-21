import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import { createGame, spawnEntity } from "@bac/simulation";
import { planEnemyClick } from "../../../apps/web/src/input/attack-orders";

function battlefield(): GameState {
  const s = createGame();
  s.entities = s.entities.filter((e) => e.kind === "headquarters");
  return s;
}

const unit = (
  s: GameState,
  kind: Parameters<typeof spawnEntity>[1],
  owner: PlayerId,
  x: number,
  y: number,
): Entity => spawnEntity(s, kind, owner, tileCenter(x, y));

describe("a click on an enemy", () => {
  it("attacks with every selected unit that can hit it", () => {
    const s = battlefield();
    const sentinel = unit(s, "soldier", 0, 8, 12);
    const artillery = unit(s, "artillery", 0, 6, 12);
    const enemy = unit(s, "harvester", 1, 20, 12);
    const plan = planEnemyClick([sentinel, artillery], enemy, 0);
    expect(plan).toEqual({ type: "attack", attackers: [sentinel, artillery] });
  });

  it("sends only the units that can hit an enemy aircraft, so a mixed selection still attacks", () => {
    const s = battlefield();
    const sentinel = unit(s, "soldier", 0, 8, 12);
    const plane = unit(s, "aircraft", 0, 8, 13);
    const enemyPlane = unit(s, "aircraft", 1, 20, 12);
    expect(planEnemyClick([sentinel, plane], enemyPlane, 0)).toEqual({
      type: "attack",
      attackers: [sentinel],
    });
  });

  it("is refused, not turned into a move, when armed units are selected but none can hit it", () => {
    const s = battlefield();
    const enemyPlane = unit(s, "aircraft", 1, 30, 12);
    // An Artillery (ground-only) and an Aircraft (cannot hit aircraft) would
    // otherwise be driven or flown toward the enemy flyer.
    const artillery = unit(s, "artillery", 0, 6, 12);
    const plane = unit(s, "aircraft", 0, 8, 13);
    expect(planEnemyClick([artillery], enemyPlane, 0)).toEqual({
      type: "refuse",
    });
    expect(planEnemyClick([plane], enemyPlane, 0)).toEqual({ type: "refuse" });
    expect(planEnemyClick([artillery, plane], enemyPlane, 0)).toEqual({
      type: "refuse",
    });
  });

  it("is not an attack when no armed unit is selected, so a Harvester still moves", () => {
    const s = battlefield();
    const enemy = unit(s, "soldier", 1, 20, 12);
    expect(planEnemyClick([], enemy, 0)).toEqual({ type: "none" });
  });

  it("is not an attack on nothing or on a friendly unit", () => {
    const s = battlefield();
    const sentinel = unit(s, "soldier", 0, 8, 12);
    const friend = unit(s, "harvester", 0, 9, 12);
    expect(planEnemyClick([sentinel], undefined, 0)).toEqual({ type: "none" });
    expect(planEnemyClick([sentinel], friend, 0)).toEqual({ type: "none" });
  });
});
