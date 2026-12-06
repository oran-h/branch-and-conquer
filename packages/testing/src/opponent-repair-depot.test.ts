import { describe, expect, it } from "vitest";
import {
  DEPOT_CALM_TICKS,
  DEPOT_DANGER_RADIUS,
  REPAIR_DEPOT_FROM_TICK,
  SkirmishOpponent,
  planDepotVisits,
  planRepairDepot,
} from "@bac/computer-ai";
import { tileCenter } from "@bac/content";
import {
  createGame,
  headquarters,
  nearestWalkable,
  observe,
  placementCheck,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type Entity, type GameState } from "@bac/shared";
import { advance } from "./index";
import { exploreAll } from "./explore";

/** Verdant Divide with only the headquarters, the red side (the AI) rich. */
function field(): GameState {
  const state = createGame(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  exploreAll(state);
  state.players[1].credits = 5000;
  return state;
}

const redHq = (state: GameState) => headquarters(state, 1)!;
const blueHq = (state: GameState) => headquarters(state, 0)!;

/** An idle red unit on walkable ground `tiles` west of the red headquarters. */
function redUnit(state: GameState, kind: "tank" | "attack-jeep", tiles = 4) {
  const hq = redHq(state);
  const at = nearestWalkable(state, { x: hq.x - tiles * TILE, y: hq.y })!;
  const unit = spawnEntity(state, kind, 1, at);
  unit.order = { type: "idle" };
  return unit;
}

/** A finished red Repair Depot on the first site its rules accept. */
function redDepot(state: GameState): Entity {
  const hq = redHq(state);
  const hx = Math.floor(hq.x / TILE),
    hy = Math.floor(hq.y / TILE);
  for (let r = 5; r <= 7; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++)
        if (
          Math.max(Math.abs(dx), Math.abs(dy)) === r &&
          placementCheck(state, 1, "repair-depot", hx + dx, hy + dy).ok
        ) {
          const depot = spawnEntity(
            state,
            "repair-depot",
            1,
            tileCenter(hx + dx, hy + dy),
          );
          depot.construction = 0;
          return depot;
        }
  throw new Error("no depot site");
}

const plan = (state: GameState, building = false) =>
  planRepairDepot(
    observe(state, 1),
    1,
    redHq(state),
    blueHq(state),
    state.players[1].credits,
    building,
  );

describe("the computer opponent builds a Repair Depot (#747)", () => {
  it("builds one, its 3×3 footprint 5 to 7 tiles from its headquarters, on the side away from the enemy", () => {
    const state = field();
    redUnit(state, "tank", 3);
    redUnit(state, "attack-jeep", 5);
    state.tick = REPAIR_DEPOT_FROM_TICK;
    const [command] = plan(state);
    expect(command).toMatchObject({
      type: "build",
      buildingKind: "repair-depot",
    });
    if (command?.type !== "build") throw new Error("no build");
    const hq = redHq(state);
    const ring = Math.max(
      Math.abs(command.tileX - Math.floor(hq.x / TILE)),
      Math.abs(command.tileY - Math.floor(hq.y / TILE)),
    );
    expect(ring).toBeGreaterThanOrEqual(5);
    expect(ring).toBeLessThanOrEqual(7);
    // Farther from the enemy headquarters than its own headquarters is.
    const site = tileCenter(command.tileX, command.tileY);
    const enemy = blueHq(state);
    expect(Math.hypot(site.x - enemy.x, site.y - enemy.y)).toBeGreaterThan(
      Math.hypot(hq.x - enemy.x, hq.y - enemy.y),
    );
  });

  it("waits for the opening, two vehicles, spare credits and a free build slot, and builds only one", () => {
    const early = field();
    redUnit(early, "tank", 3);
    redUnit(early, "attack-jeep", 5);
    early.tick = REPAIR_DEPOT_FROM_TICK - 100;
    expect(plan(early)).toEqual([]);

    const fewVehicles = field();
    redUnit(fewVehicles, "tank");
    fewVehicles.tick = REPAIR_DEPOT_FROM_TICK;
    expect(plan(fewVehicles)).toEqual([]);

    const poor = field();
    redUnit(poor, "tank", 3);
    redUnit(poor, "attack-jeep", 5);
    poor.players[1].credits = 500;
    poor.tick = REPAIR_DEPOT_FROM_TICK;
    expect(plan(poor)).toEqual([]);

    const busy = field();
    redUnit(busy, "tank", 3);
    redUnit(busy, "attack-jeep", 5);
    busy.tick = REPAIR_DEPOT_FROM_TICK;
    expect(plan(busy, true)).toEqual([]);

    const owned = field();
    redUnit(owned, "tank", 3);
    redUnit(owned, "attack-jeep", 5);
    redDepot(owned);
    owned.tick = REPAIR_DEPOT_FROM_TICK;
    expect(plan(owned)).toEqual([]);
  });
});

describe("the computer opponent sends damaged vehicles to its Repair Depot between fights (#747)", () => {
  const visits = (state: GameState) =>
    planDepotVisits(observe(state, 1), 1, redHq(state));

  it("sends a badly damaged vehicle that is out of the fight", () => {
    const state = field();
    const depot = redDepot(state);
    const tank = redUnit(state, "tank");
    tank.health = 100;
    state.tick = 400;
    expect(visits(state)).toEqual([
      expect.objectContaining({
        type: "enter-repair-depot",
        entityIds: [tank.id],
        depotId: depot.id,
      }),
    ]);
  });

  it("leaves vehicles above half health in the field", () => {
    const state = field();
    redDepot(state);
    const tank = redUnit(state, "tank");
    tank.health = Math.ceil(tank.maxHealth / 2);
    state.tick = 400;
    expect(visits(state)).toEqual([]);
  });

  it("keeps a vehicle fighting while it was hit within the last 5 seconds", () => {
    const state = field();
    redDepot(state);
    const tank = redUnit(state, "tank");
    tank.health = 100;
    state.tick = 400;
    tank.lastAttackedTick = state.tick - DEPOT_CALM_TICKS + 10;
    expect(visits(state)).toEqual([]);
    tank.lastAttackedTick = state.tick - DEPOT_CALM_TICKS - 1;
    expect(visits(state)).toHaveLength(1);
  });

  it("keeps a vehicle fighting while an enemy fighter is within 8 tiles of it", () => {
    const state = field();
    redDepot(state);
    const tank = redUnit(state, "tank", 9);
    tank.health = 100;
    state.tick = 400;
    const near = nearestWalkable(state, {
      x: tank.x - DEPOT_DANGER_RADIUS + TILE,
      y: tank.y,
    })!;
    const enemy = spawnEntity(state, "soldier", 0, near);
    enemy.order = { type: "idle" };
    expect(visits(state)).toEqual([]);
  });

  it("sends nobody while its base is under attack, so everyone defends", () => {
    const state = field();
    redDepot(state);
    const tank = redUnit(state, "tank", 12);
    tank.health = 100;
    state.tick = 400;
    const hq = redHq(state);
    const raider = spawnEntity(
      state,
      "soldier",
      0,
      nearestWalkable(state, { x: hq.x + 2 * TILE, y: hq.y })!,
    );
    raider.order = { type: "idle" };
    expect(visits(state)).toEqual([]);
  });

  it("sends the most damaged first and keeps at most two in or on their way", () => {
    const state = field();
    const depot = redDepot(state);
    const tanks = [3, 5, 7].map((tiles) => redUnit(state, "tank", tiles));
    tanks[0]!.health = 200;
    tanks[1]!.health = 60;
    tanks[2]!.health = 120;
    state.tick = 400;
    expect(visits(state)).toEqual([
      expect.objectContaining({ entityIds: [tanks[1]!.id, tanks[2]!.id] }),
    ]);
    // One already inside leaves a single place on the way.
    const inside = redUnit(state, "attack-jeep", 9);
    inside.health = 50;
    state.entities = state.entities.filter((e) => e !== inside);
    depot.repairBay = inside;
    expect(visits(state)).toEqual([
      expect.objectContaining({ entityIds: [tanks[1]!.id] }),
    ]);
  });

  /** Red vehicles inside `depot` plus those ordered into it. */
  const committed = (state: GameState, depot: Entity) =>
    (depot.repairBay ? 1 : 0) +
    state.entities.filter(
      (e) =>
        e.owner === 1 &&
        e.order.type === "enter-repair-depot" &&
        e.order.depotId === depot.id,
    ).length;

  it("does not send a newly more damaged vehicle when one is inside and an eligible one is already on its way", () => {
    const state = field();
    const depot = redDepot(state);
    const inside = redUnit(state, "attack-jeep", 9);
    inside.health = 50;
    state.entities = state.entities.filter((e) => e !== inside);
    depot.repairBay = inside;
    // Still below half health and calm, so still a candidate.
    const onTheWay = redUnit(state, "tank", 4);
    onTheWay.health = 200;
    onTheWay.order = { type: "enter-repair-depot", depotId: depot.id };
    const worse = redUnit(state, "tank", 6);
    worse.health = 60;
    state.tick = 400;
    for (const command of visits(state))
      expect(submitCommand(state, command)).toEqual({ ok: true });
    step(state);
    expect(committed(state, depot)).toBeLessThanOrEqual(2);
    expect(onTheWay.order).toEqual({
      type: "enter-repair-depot",
      depotId: depot.id,
    });
    expect(worse.order.type).not.toBe("enter-repair-depot");
  });

  it("keeps the vehicles inside and on their way within one plus one over repeated decisions", () => {
    const state = field();
    state.difficulty = "hard";
    const depot = redDepot(state);
    const tanks = [3, 5, 7, 9].map((tiles) => redUnit(state, "tank", tiles));
    const ai = new SkirmishOpponent();
    let worst = 0;
    for (let t = 0; t < 1600; t++) {
      // Every 4 seconds another Tank is hurt worse than the last, so each
      // new one outranks the vehicles already sent.
      if (t % 80 === 0) {
        const k = t / 80;
        const tank = tanks[k % tanks.length]!;
        if (state.entities.includes(tank))
          tank.health = Math.min(tank.health, Math.max(20, 200 - k * 15));
      }
      for (const command of ai.commands(state, 1))
        submitCommand(state, command);
      step(state);
      worst = Math.max(worst, committed(state, depot));
    }
    expect(worst).toBeLessThanOrEqual(2);
    // The limit is actually reached, so the run exercises it.
    expect(worst).toBe(2);
  });

  for (const difficulty of ["normal", "hard"] as const)
    it(`on ${difficulty}, a damaged vehicle near its depot comes back repaired`, () => {
      const state = field();
      state.difficulty = difficulty;
      redDepot(state);
      const tank = redUnit(state, "tank");
      tank.health = 100;
      let wentIn = false;
      for (let i = 0; i < 60 && tank.health < tank.maxHealth; i++) {
        advance(state, 20, [1]);
        wentIn ||= state.entities.some((e) => e.repairBay?.id === tank.id);
      }
      expect(wentIn).toBe(true);
      expect(tank.health).toBe(tank.maxHealth);
      expect(state.entities).toContain(tank);
    });
});
