import { describe, expect, it } from "vitest";
import { TERRITORY, tileCenter } from "@bac/content";
import { TILE, type Entity, type GameState } from "@bac/shared";
import {
  createGame,
  headquarters,
  nearestWalkable,
  restore,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
  updateTerritory,
} from "@bac/simulation";
import { exploreAll } from "./explore";
import { stageFlip } from "./building-capture-helpers";
import { curtain } from "./iron-curtain-helpers";

// The Iron Curtain and the Repair Depot (#810, #747): driving in leaves the
// field and ends the curtain, and a protected Depot is not captured, so its
// vehicle stays inside.

/** Verdant Divide with only the headquarters, a finished blue Depot and a Tank beside it. */
function depotGame() {
  const state = createGame(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  exploreAll(state);
  state.players[0].credits = 5000;
  const hq = headquarters(state, 0)!;
  const hx = Math.floor(hq.x / TILE),
    hy = Math.floor(hq.y / TILE);
  let site: { x: number; y: number } | undefined;
  for (let r = 5; r <= 7 && !site; r++)
    for (let dy = -r; dy <= r && !site; dy++)
      for (let dx = -r; dx <= r && !site; dx++)
        if (
          Math.max(Math.abs(dx), Math.abs(dy)) === r &&
          siteCheck(state, 0, "repair-depot", hx + dx, hy + dy).ok
        )
          site = { x: hx + dx, y: hy + dy };
  const depot = spawnEntity(
    state,
    "repair-depot",
    0,
    tileCenter(site!.x, site!.y),
  );
  depot.construction = 0;
  const at = nearestWalkable(state, { x: depot.x + 3 * TILE, y: depot.y })!;
  const tank = spawnEntity(state, "tank", 0, at);
  tank.order = { type: "idle" };
  tank.health = tank.maxHealth - 100;
  return { state, depot, tank };
}

const tileOf = (e: Entity) => ({
  x: Math.floor(e.x / TILE),
  y: Math.floor(e.y / TILE),
});

/** Drives `tank` into `depot`, stepping until it is inside. */
function driveIn(state: GameState, depot: Entity, tank: Entity) {
  expect(
    submitCommand(state, {
      type: "enter-repair-depot",
      playerId: 0,
      tick: state.tick,
      entityIds: [tank.id],
      depotId: depot.id,
    }).ok,
  ).toBe(true);
  for (let i = 0; i < 400 && depot.repairBay?.id !== tank.id; i++) step(state);
  expect(depot.repairBay?.id).toBe(tank.id);
}

describe("the Iron Curtain and the Repair Depot (#810)", () => {
  it("ends for a protected vehicle that drives into a Depot", () => {
    const { state, depot, tank } = depotGame();
    const t = tileOf(tank);
    expect(curtain(state, 0, t.x, t.y)).toEqual({ ok: true });
    step(state);
    expect(tank.ironCurtain).toBe(true);
    driveIn(state, depot, tank);
    expect(tank.ironCurtain).toBeUndefined();
  });

  it("rejects a snapshot whose Depot holds a protected vehicle", () => {
    const { state, depot, tank } = depotGame();
    driveIn(state, depot, tank);
    // A curtain of blue's in force, so only the vehicle's place is wrong.
    state.ironCurtains = [
      { owner: 0, tileX: 10, tileY: 10, startTick: state.tick - 1 },
    ];
    expect(() => restore(serialize(state))).not.toThrow();
    depot.repairBay!.ironCurtain = true;
    expect(() => restore(serialize(state))).toThrow(
      "Invalid Iron Curtain in snapshot",
    );
  });

  it("keeps a protected Depot and its vehicle from capture until the curtain ends", () => {
    const { state, depot, tank } = depotGame();
    driveIn(state, depot, tank);
    depot.ironCurtain = true;
    const c = tileOf(depot);
    const i = c.y * state.map.width + c.x;
    state.territory!.owner[i] = 0;
    stageFlip(state, c, 1);
    updateTerritory(state);
    expect(depot.owner).toBe(0);
    expect(depot.repairBay?.id).toBe(tank.id);
    expect(state.territory!.progress[i]).toBe(-(TERRITORY.enemyThreshold - 1));
    // Once it ends, the next update takes the Depot; the vehicle gets out, still blue's.
    delete depot.ironCurtain;
    updateTerritory(state);
    expect(depot.owner).toBe(1);
    expect(depot.repairBay).toBeUndefined();
    expect(state.entities).toContain(tank);
    expect(tank.owner).toBe(0);
  });
});
