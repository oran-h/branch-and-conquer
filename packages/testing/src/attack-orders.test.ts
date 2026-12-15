import { describe, expect, it } from "vitest";
import { TARGET_RULES, tileCenter } from "@bac/content";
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
    expect(plan).toEqual({
      type: "attack",
      attackers: [sentinel, artillery],
      followers: [],
    });
  });

  it("sends only the units that can hit an enemy aircraft, so a mixed selection still attacks", () => {
    const s = battlefield();
    const flak = unit(s, "flak-truck", 0, 8, 12);
    const tank = unit(s, "tank", 0, 8, 14);
    const sentinel = unit(s, "soldier", 0, 8, 11);
    const plane = unit(s, "aircraft", 0, 8, 13);
    const enemyPlane = unit(s, "aircraft", 1, 20, 12);
    // General ground units (Tank, Sentinel) cannot hit a flyer (#429);
    // a Flak Truck and an Attack Helicopter (chin gun, #328 phase 2) can.
    expect(
      planEnemyClick([flak, tank, sentinel, plane], enemyPlane, 0),
    ).toEqual({
      type: "attack",
      attackers: [flak, plane],
      followers: [],
    });
  });

  it("is refused with a clear layer reason, not turned into a move, when armed units cannot hit it", () => {
    const s = battlefield();
    const enemyPlane = unit(s, "aircraft", 1, 30, 12);
    const enemyTank = unit(s, "tank", 1, 30, 14);
    // Ground-only units (Artillery, Sentinel, Tank) cannot hit an enemy flyer.
    const artillery = unit(s, "artillery", 0, 6, 12);
    const sentinel = unit(s, "soldier", 0, 7, 12);
    const tank = unit(s, "tank", 0, 8, 13);
    const flak = unit(s, "flak-truck", 0, 9, 12);
    expect(planEnemyClick([artillery], enemyPlane, 0)).toEqual({
      type: "refuse",
      reason: "Selected units cannot attack air targets.",
    });
    expect(planEnemyClick([sentinel], enemyPlane, 0)).toEqual({
      type: "refuse",
      reason: "Selected units cannot attack air targets.",
    });
    expect(planEnemyClick([tank], enemyPlane, 0)).toEqual({
      type: "refuse",
      reason: "Selected units cannot attack air targets.",
    });
    expect(planEnemyClick([artillery, sentinel, tank], enemyPlane, 0)).toEqual({
      type: "refuse",
      reason: "Selected units cannot attack air targets.",
    });
    // Air-only Flak Trucks refuse ground targets with a clear reason.
    expect(planEnemyClick([flak], enemyTank, 0)).toEqual({
      type: "refuse",
      reason: "Selected units can only attack air targets.",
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

  it("sends the RPG soldier along on an attack-move when its target rule refuses enemy infantry", () => {
    const s = battlefield();
    const sentinel = unit(s, "soldier", 0, 8, 12);
    const rpg = unit(s, "rpg-soldier", 0, 8, 13);
    const infantry = unit(s, "soldier", 1, 20, 12);
    expect(planEnemyClick([sentinel, rpg], infantry, 0)).toEqual({
      type: "attack",
      attackers: [sentinel],
      followers: [rpg],
    });
    // Alone, the RPG soldier is refused with its own reason.
    expect(planEnemyClick([rpg], infantry, 0)).toEqual({
      type: "refuse",
      reason: TARGET_RULES["rpg-soldier"]!.reason,
    });
  });

  it("composes the layer rule first: an RPG soldier never attacks or follows toward a flyer", () => {
    const s = battlefield();
    const flak = unit(s, "flak-truck", 0, 8, 12);
    const sentinel = unit(s, "soldier", 0, 8, 11);
    const rpg = unit(s, "rpg-soldier", 0, 8, 13);
    for (const kind of ["aircraft", "anti-tank-drone"] as const) {
      const flyer = unit(s, kind, 1, 20, 12);
      expect(planEnemyClick([flak, rpg], flyer, 0), kind).toEqual({
        type: "attack",
        attackers: [flak],
        followers: [],
      });
      expect(planEnemyClick([rpg], flyer, 0), kind).toEqual({
        type: "refuse",
        reason: "Selected units cannot attack air targets.",
      });
    }
    const tank = unit(s, "tank", 1, 22, 12);
    expect(planEnemyClick([sentinel, rpg], tank, 0)).toEqual({
      type: "attack",
      attackers: [sentinel, rpg],
      followers: [],
    });
  });
});
