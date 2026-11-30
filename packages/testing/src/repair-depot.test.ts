import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  ELEVATION_HIGH_GROUND,
  ELEVATION_PLAIN,
  FOOTPRINT,
  HARVESTER_PRICE_STEP,
  REPAIR_DEPOT,
  TERRAIN_RAMP,
  TERRITORY,
  tileCenter,
} from "@bac/content";
import {
  countRepairDepotOccupants,
  createGame,
  hashState,
  headquarters,
  nearestWalkable,
  observe,
  productionPrice,
  repairDepotAmount,
  restore,
  sellCheck,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
  updateTerritory,
  validateCommand,
  walkable,
} from "@bac/simulation";
import {
  TILE,
  type Entity,
  type EntityKind,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import { exploreAll } from "./explore";
import { stageFlip } from "./building-capture-helpers";

const PULSE = REPAIR_DEPOT.intervalTicks;

/** Verdant Divide with only the headquarters, everything explored. */
function field(): GameState {
  const state = createGame(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  exploreAll(state);
  state.players[0].credits = 5000;
  return state;
}

/** The first centre tile 5 to 7 tiles from blue's headquarters a depot may use. */
function depotSite(state: GameState): { x: number; y: number } {
  const hq = headquarters(state, 0)!;
  const hx = Math.floor(hq.x / TILE),
    hy = Math.floor(hq.y / TILE);
  for (let r = 5; r <= 7; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++)
        if (
          Math.max(Math.abs(dx), Math.abs(dy)) === r &&
          siteCheck(state, 0, "repair-depot", hx + dx, hy + dy).ok
        )
          return { x: hx + dx, y: hy + dy };
  throw new Error("no depot site");
}

function finishedDepot(state: GameState, owner: PlayerId = 0): Entity {
  const site = depotSite(state);
  const depot = spawnEntity(
    state,
    "repair-depot",
    owner,
    tileCenter(site.x, site.y),
  );
  depot.construction = 0;
  return depot;
}

/** An idle unit on walkable ground about `tiles` east of `from`. */
function idle(
  state: GameState,
  kind: EntityKind,
  from: Entity,
  tiles: number,
  owner: PlayerId = 0,
): Entity {
  const at = nearestWalkable(state, { x: from.x + tiles * TILE, y: from.y })!;
  const unit = spawnEntity(state, kind, owner, at);
  unit.order = { type: "idle" };
  return unit;
}

const enter = (
  state: GameState,
  units: Entity[],
  depot: Entity,
  playerId: PlayerId = 0,
) => ({
  playerId,
  tick: state.tick,
  type: "enter-repair-depot" as const,
  entityIds: units.map((u) => u.id),
  depotId: depot.id,
});

/** Steps until `done` holds, at most `limit` ticks; returns the ticks taken. */
function until(state: GameState, done: () => boolean, limit = 2000): number {
  for (let i = 0; i < limit; i++) {
    if (done()) return i;
    step(state);
  }
  throw new Error("condition not reached");
}

const inside = (depot: Entity, unit: Entity) => depot.repairBay?.id === unit.id;

describe("the Repair Depot building (#747)", () => {
  it("is built from the headquarters on its own territory for its price", () => {
    const state = field();
    const site = depotSite(state);
    const credits = state.players[0].credits;
    expect(
      submitCommand(state, {
        playerId: 0,
        tick: state.tick,
        type: "build",
        buildingKind: "repair-depot",
        tileX: site.x,
        tileY: site.y,
      }),
    ).toEqual({ ok: true });
    for (let i = 0; i <= DEFINITIONS["repair-depot"].buildTicks + 1; i++)
      step(state);
    const depot = state.entities.find((e) => e.kind === "repair-depot")!;
    expect(depot.construction).toBe(0);
    expect(state.players[0].credits).toBe(
      credits - DEFINITIONS["repair-depot"].cost,
    );
  });
});

describe("vehicles drive into a Repair Depot to be repaired (#747)", () => {
  it("hides a damaged Tank inside, repairs it 5% per second for free, and lets it out whole", () => {
    const state = field();
    const depot = finishedDepot(state);
    const tank = idle(state, "tank", depot, 6);
    tank.health = 100;
    const credits = state.players[0].credits;
    expect(submitCommand(state, enter(state, [tank], depot))).toEqual({
      ok: true,
    });
    until(state, () => inside(depot, tank));
    // Hidden: off the field and out of the enemy's sight.
    expect(state.entities).not.toContain(tank);
    expect(tank.order).toEqual({ type: "idle" });
    // Repaired on every pulse by 5% of its maximum health, rounded up.
    until(state, () => state.tick % PULSE === 1);
    const before = tank.health;
    for (let i = 0; i < PULSE; i++) step(state);
    expect(tank.health - before).toBe(repairDepotAmount(tank.maxHealth));
    expect(repairDepotAmount(tank.maxHealth)).toBe(23);
    // Out once whole, on a free tile just outside the 3×3 hangar, idle and
    // at full health.
    until(state, () => !depot.repairBay);
    expect(state.entities).toContain(tank);
    expect(tank.health).toBe(tank.maxHealth);
    expect(tank.order).toEqual({ type: "idle" });
    const ring = Math.max(
      Math.abs(Math.floor(tank.x / TILE) - Math.floor(depot.x / TILE)),
      Math.abs(Math.floor(tank.y / TILE) - Math.floor(depot.y / TILE)),
    );
    expect(ring).toBeGreaterThanOrEqual(2);
    expect(ring).toBeLessThanOrEqual(3);
    expect(state.players[0].credits).toBe(credits);
  });

  it("has a vehicle waiting beside a busy depot fire at an enemy in range without leaving its place", () => {
    const state = field();
    const depot = finishedDepot(state);
    const first = idle(state, "tank", depot, 4);
    const waiting = idle(state, "tank", depot, 7);
    first.health = 60;
    waiting.health = waiting.maxHealth - 40;
    submitCommand(state, enter(state, [first, waiting], depot));
    until(state, () => inside(depot, first));
    const reach = DEFINITIONS["repair-depot"].radius + TILE;
    until(
      state,
      () => Math.hypot(waiting.x - depot.x, waiting.y - depot.y) <= reach,
    );
    for (let i = 0; i < 10; i++) step(state);
    const spot = { x: waiting.x, y: waiting.y };
    // An unarmed enemy Tank just inside the waiting Tank's range, farther
    // from the depot, so only the waiting Tank can shoot.
    const range = DEFINITIONS.tank.weapon!.range;
    const away = Math.atan2(spot.y - depot.y, spot.x - depot.x);
    const enemy = spawnEntity(
      state,
      "tank",
      1,
      nearestWalkable(state, {
        x: spot.x + Math.cos(away) * (range - TILE),
        y: spot.y + Math.sin(away) * (range - TILE),
      })!,
    );
    enemy.order = { type: "idle" };
    enemy.weapon = undefined;
    expect(Math.hypot(enemy.x - spot.x, enemy.y - spot.y)).toBeLessThan(range);
    for (let i = 0; i < 3 * PULSE; i++) step(state);
    expect(enemy.health).toBeLessThan(enemy.maxHealth);
    expect(waiting.order).toEqual({
      type: "enter-repair-depot",
      depotId: depot.id,
    });
    expect(Math.hypot(waiting.x - spot.x, waiting.y - spot.y)).toBeLessThan(50);
    until(state, () => inside(depot, waiting));
  });

  it("makes a second vehicle wait beside a busy depot, then take its turn", () => {
    const state = field();
    const depot = finishedDepot(state);
    const first = idle(state, "tank", depot, 4);
    const second = idle(state, "attack-jeep", depot, 7);
    first.health = 60;
    second.health = 40;
    submitCommand(state, enter(state, [first, second], depot));
    until(state, () => inside(depot, first));
    // The second one waits beside it, keeping its order.
    until(
      state,
      () =>
        Math.hypot(second.x - depot.x, second.y - depot.y) <=
        DEFINITIONS["repair-depot"].radius + TILE,
    );
    for (let i = 0; i < 2 * PULSE; i++) step(state);
    expect(state.entities).toContain(second);
    expect(second.order).toEqual({
      type: "enter-repair-depot",
      depotId: depot.id,
    });
    // Its turn comes once the first drives out.
    until(state, () => inside(depot, second));
    expect(state.entities).toContain(first);
    expect(first.health).toBe(first.maxHealth);
  });

  it("repairs every ground vehicle kind, including an empty Troop Transport", () => {
    for (const kind of [
      "tank",
      "attack-jeep",
      "artillery",
      "flak-truck",
      "harvester",
      "heavy-harvester",
      "bulldozer",
      "troop-transport",
    ] as const) {
      const state = field();
      const depot = finishedDepot(state);
      const unit = idle(state, kind, depot, 5);
      unit.health = 1;
      expect(validateCommand(state, enter(state, [unit], depot)), kind).toEqual(
        { ok: true },
      );
    }
  });

  it("is a 3×3 hangar that takes in, repairs and lets out the largest vehicle, the Artillery", () => {
    const state = field();
    const depot = finishedDepot(state);
    const largest = (
      [
        "tank",
        "attack-jeep",
        "artillery",
        "flak-truck",
        "harvester",
        "heavy-harvester",
        "bulldozer",
        "troop-transport",
      ] as const
    ).reduce((a, b) => (DEFINITIONS[b].radius > DEFINITIONS[a].radius ? b : a));
    expect(largest).toBe("artillery");
    expect(FOOTPRINT["repair-depot"]).toBe(1);
    const artillery = idle(state, "artillery", depot, 6);
    artillery.health = 40;
    expect(submitCommand(state, enter(state, [artillery], depot))).toEqual({
      ok: true,
    });
    until(state, () => inside(depot, artillery));
    until(state, () => !depot.repairBay);
    expect(state.entities).toContain(artillery);
    expect(artillery.health).toBe(artillery.maxHealth);
  });

  it("refuses infantry, ships, aircraft, whole vehicles, a loaded Troop Transport, and an unfinished or enemy depot", () => {
    const state = field();
    const depot = finishedDepot(state);
    const refused = (units: Entity[], target = depot) =>
      validateCommand(state, enter(state, units, target));
    const soldier = idle(state, "soldier", depot, 4);
    soldier.health = 10;
    expect(refused([soldier])).toEqual({
      ok: false,
      reason: "Only ground vehicles can enter the Repair Depot.",
    });
    for (const kind of ["gunboat", "aircraft"] as const) {
      const unit = spawnEntity(state, kind, 0, { x: depot.x, y: depot.y });
      unit.health = 10;
      expect(refused([unit]), kind).toEqual({
        ok: false,
        reason: "Only ground vehicles can enter the Repair Depot.",
      });
    }
    const whole = idle(state, "tank", depot, 5);
    expect(refused([whole])).toEqual({
      ok: false,
      reason: "Already at full health.",
    });
    const transport = idle(state, "troop-transport", depot, 6);
    transport.health = 10;
    transport.passengers = [spawnEntity(state, "soldier", 0, depot)];
    state.entities = state.entities.filter(
      (e) => e !== transport.passengers![0],
    );
    expect(refused([transport])).toEqual({
      ok: false,
      reason: "Unload the Troop Transport before repairs.",
    });
    const tank = idle(state, "tank", depot, 7);
    tank.health = 10;
    depot.construction = 10;
    expect(refused([tank])).toEqual({
      ok: false,
      reason: "Select your finished Repair Depot.",
    });
    depot.construction = 0;
    depot.owner = 1;
    expect(refused([tank])).toEqual({
      ok: false,
      reason: "Select your finished Repair Depot.",
    });
  });
});

const centre = (depot: Entity) => ({
  x: Math.floor(depot.x / TILE),
  y: Math.floor(depot.y / TILE),
});
/** Tiles exactly `r` tiles (Chebyshev) from the depot's centre tile. */
const ring = (depot: Entity, r: number) => {
  const c = centre(depot);
  const tiles: { x: number; y: number }[] = [];
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++)
      if (Math.max(Math.abs(dx), Math.abs(dy)) === r)
        tiles.push({ x: c.x + dx, y: c.y + dy });
  return tiles;
};
/** A whole Tank inside the depot, so it tries to leave on the next tick. */
function wholeInside(state: GameState, depot: Entity): Entity {
  const tank = spawnEntity(state, "tank", 0, { x: depot.x, y: depot.y });
  tank.order = { type: "idle" };
  state.entities = state.entities.filter((e) => e !== tank);
  depot.repairBay = tank;
  return tank;
}
/** Walls on every walkable tile of the ring just outside the footprint but `gap`. */
function sealWithWalls(
  state: GameState,
  depot: Entity,
  gap?: { x: number; y: number },
) {
  for (const t of ring(depot, FOOTPRINT["repair-depot"] + 1))
    if (walkable(state, t.x, t.y) && !(gap && t.x === gap.x && t.y === gap.y))
      spawnEntity(state, "wall", 0, tileCenter(t.x, t.y)).construction = 0;
}
const tileOfUnit = (unit: Entity) => ({
  x: Math.floor(unit.x / TILE),
  y: Math.floor(unit.y / TILE),
});

describe("a repaired vehicle leaves the Repair Depot only by a legal ground exit (#747)", () => {
  it("keeps it inside when walls seal the ring around the depot, even with free ground beyond", () => {
    const state = field();
    const depot = finishedDepot(state);
    sealWithWalls(state, depot);
    // Free ground one ring further out, where the old search would exit.
    expect(
      ring(depot, FOOTPRINT["repair-depot"] + 2).some((t) =>
        walkable(state, t.x, t.y),
      ),
    ).toBe(true);
    const tank = wholeInside(state, depot);
    for (let i = 0; i < 3 * PULSE; i++) step(state);
    expect(depot.repairBay?.id).toBe(tank.id);
    expect(state.entities).not.toContain(tank);
  });

  it("lets it out through the one gap in the walls (control)", () => {
    const state = field();
    const depot = finishedDepot(state);
    const c = centre(depot);
    const gap = ring(depot, FOOTPRINT["repair-depot"] + 1).find(
      (t) => t.y === c.y + 2 && walkable(state, t.x, t.y),
    )!;
    expect(gap).toBeDefined();
    sealWithWalls(state, depot, gap);
    const tank = wholeInside(state, depot);
    step(state);
    expect(depot.repairBay).toBeUndefined();
    expect(state.entities).toContain(tank);
    expect(tileOfUnit(tank)).toEqual(gap);
  });

  it("does not drop it off a cliff around the depot, but uses a ramp (control)", () => {
    const state = field();
    const depot = finishedDepot(state);
    const { width, height } = state.map;
    const elevation = (state.map.elevation ??= new Array<number>(
      width * height,
    ).fill(ELEVATION_PLAIN));
    const c = centre(depot);
    const floor = elevation[c.y * width + c.x]!;
    const cliff = floor === ELEVATION_HIGH_GROUND ? floor - 1 : floor + 1;
    const half = FOOTPRINT["repair-depot"];
    // The hangar floor on one level, everything around it one level away.
    for (let r = 0; r <= half + 3; r++)
      for (const t of r === 0 ? [c] : ring(depot, r))
        elevation[t.y * width + t.x] = r <= half ? floor : cliff;
    const tank = wholeInside(state, depot);
    for (let i = 0; i < 3 * PULSE; i++) step(state);
    expect(depot.repairBay?.id).toBe(tank.id);

    // A ramp on the ring just outside joins the two levels.
    const ramp = { x: c.x, y: c.y + half + 1 };
    expect(walkable(state, ramp.x, ramp.y)).toBe(true);
    state.map.terrain[ramp.y * width + ramp.x] = TERRAIN_RAMP;
    step(state);
    expect(depot.repairBay).toBeUndefined();
    expect(tileOfUnit(tank)).toEqual(ramp);
  });
});

describe("Harvester pricing with a Harvester in a Repair Depot (#747)", () => {
  it("keeps the escalating price while a Harvester is inside, and charges and refunds a purchase queued meanwhile at that price", () => {
    const state = field();
    const depot = finishedDepot(state);
    const hq = headquarters(state, 0)!;
    const worker = idle(state, "harvester", depot, 5);
    idle(state, "heavy-harvester", depot, 7);
    worker.health = 50;
    const cost = DEFINITIONS.harvester.cost;
    const price = () => productionPrice(state, 0, "harvester");
    // Two harvest units: the next Harvester costs one step more.
    const before = price();
    expect(before).toBe(cost + HARVESTER_PRICE_STEP);

    submitCommand(state, enter(state, [worker], depot));
    until(state, () => inside(depot, worker));
    expect(state.entities).not.toContain(worker);
    // Inside the depot it still counts: the price does not fall.
    expect(price()).toBe(before);

    // A purchase made meanwhile pays that price and is refunded exactly it.
    // A Tank keeps the headquarters busy, so the Harvester waits unstarted.
    expect(
      submitCommand(state, {
        type: "produce",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq.id,
        kind: "tank",
      }),
    ).toEqual({ ok: true });
    step(state);
    const credits = state.players[0].credits;
    expect(
      submitCommand(state, {
        type: "produce",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq.id,
        kind: "harvester",
      }),
    ).toEqual({ ok: true });
    step(state);
    const item = hq.queue.at(-1)!;
    expect(item.price).toBe(before);
    expect(state.players[0].credits).toBe(credits - before);
    expect(price()).toBe(before + HARVESTER_PRICE_STEP);
    expect(
      submitCommand(state, {
        type: "cancel",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq.id,
        productionId: item.id,
      }),
    ).toEqual({ ok: true });
    step(state);
    expect(state.players[0].credits).toBe(credits);

    // Out again, the price is the same as before it went in.
    until(state, () => !depot.repairBay);
    expect(state.entities).toContain(worker);
    expect(price()).toBe(before);
  });
});

describe("a Repair Depot with a vehicle inside (#747)", () => {
  function occupied(): { state: GameState; depot: Entity; tank: Entity } {
    const state = field();
    const depot = finishedDepot(state);
    const tank = idle(state, "tank", depot, 5);
    tank.health = 50;
    submitCommand(state, enter(state, [tank], depot));
    until(state, () => inside(depot, tank));
    return { state, depot, tank };
  }

  it("loses the vehicle with it when destroyed, counting both as lost", () => {
    const { state, depot, tank } = occupied();
    const lost = state.players[0].lost;
    depot.health = 0;
    step(state);
    expect(state.entities).not.toContain(depot);
    expect(state.entities).not.toContain(tank);
    expect(state.players[0].lost).toBe(lost + 2);
  });

  it("cannot be sold until the vehicle inside is repaired", () => {
    const { state, depot } = occupied();
    expect(sellCheck(state, 0, depot.id)).toEqual({
      ok: false,
      reason: "Wait until the vehicle inside is repaired before selling.",
    });
  });

  it("lets its vehicle out, still its owner's, when an Engineer captures it", () => {
    const { state, depot, tank } = occupied();
    depot.health = 100;
    const engineer = idle(state, "engineer", depot, 3, 1);
    engineer.order = { type: "capture", buildingId: depot.id };
    until(state, () => depot.owner === 1);
    expect(depot.repairBay).toBeUndefined();
    expect(state.entities).toContain(tank);
    expect(tank.owner).toBe(0);
  });

  /**
   * A whole vehicle inside a depot whose only legal exit is one tile on the
   * ring just outside it, with walls beyond, so whoever stands on that tile
   * blocks the last way out. Returns the exit tile and the wall to clear.
   */
  function lastExit(state: GameState, depot: Entity) {
    const c = centre(depot);
    const edge = FOOTPRINT["repair-depot"] + 1;
    const [dx, dy] = (
      [
        [0, 1],
        [-1, 0],
        [1, 0],
        [0, -1],
      ] as const
    ).find(
      ([sx, sy]) =>
        walkable(state, c.x + sx * edge, c.y + sy * edge) &&
        walkable(state, c.x + sx * (edge + 1), c.y + sy * (edge + 1)),
    )!;
    const gap = { x: c.x + dx * edge, y: c.y + dy * edge };
    sealWithWalls(state, depot, gap);
    const plug = spawnEntity(
      state,
      "wall",
      0,
      tileCenter(c.x + dx * (edge + 1), c.y + dy * (edge + 1)),
    );
    plug.construction = 0;
    return { gap, plug, tank: wholeInside(state, depot) };
  }

  it("makes an Engineer wait instead of capturing it while its vehicle cannot get out, then capture once it can", () => {
    const state = field();
    const depot = finishedDepot(state);
    const { gap, plug, tank } = lastExit(state, depot);
    depot.health = 100;
    // The Engineer stands on the last free exit tile.
    const engineer = spawnEntity(
      state,
      "engineer",
      1,
      tileCenter(gap.x, gap.y),
    );
    engineer.order = { type: "capture", buildingId: depot.id };
    const lost = () => [state.players[0].lost, state.players[1].lost];
    const lostBefore = lost();
    for (let i = 0; i < 3 * PULSE; i++) step(state);
    expect(depot.owner).toBe(0);
    expect(state.entities).toContain(engineer);
    expect(engineer.order).toEqual({ type: "capture", buildingId: depot.id });
    expect(depot.repairBay?.id).toBe(tank.id);
    expect(tank.owner).toBe(0);
    expect(lost()).toEqual(lostBefore);
    // Clearing the wall beyond opens a legal exit: the vehicle comes out,
    // still blue's, and the capture completes.
    state.entities = state.entities.filter((e) => e !== plug);
    until(state, () => depot.owner === 1, 200);
    expect(depot.repairBay).toBeUndefined();
    expect(state.entities).toContain(tank);
    expect(tank.owner).toBe(0);
    expect(lost()).toEqual(lostBefore);
  });

  it("keeps its tile one step short of flipping instead of capturing it while its vehicle cannot get out, then capture once it can", () => {
    const state = field();
    const depot = finishedDepot(state);
    sealWithWalls(state, depot);
    const tank = wholeInside(state, depot);
    const c = centre(depot);
    const i = c.y * state.map.width + c.x;
    state.territory!.owner[i] = 0;
    stageFlip(state, c, 1);
    const lost = () => [state.players[0].lost, state.players[1].lost];
    const lostBefore = lost();
    updateTerritory(state);
    expect(depot.owner).toBe(0);
    expect(state.territory!.owner[i]).toBe(0);
    expect(state.territory!.progress[i]).toBe(-(TERRITORY.enemyThreshold - 1));
    expect(depot.repairBay?.id).toBe(tank.id);
    expect(lost()).toEqual(lostBefore);
    // A save taken while it waits is valid and continues the same way.
    expect(hashState(restore(serialize(state)))).toBe(hashState(state));
    // Without the walls the vehicle can get out: the next update captures.
    state.entities = state.entities.filter((e) => e.kind !== "wall");
    updateTerritory(state);
    expect(depot.owner).toBe(1);
    expect(state.territory!.owner[i]).toBe(1);
    expect(state.entities).toContain(tank);
    expect(tank.owner).toBe(0);
    expect(lost()).toEqual(lostBefore);
  });

  it("hides the vehicle from the enemy but counts it against its owner's unit limit", () => {
    const { state, depot, tank } = occupied();
    const enemyView = observe(state, 1);
    const seenDepot = enemyView.entities.find((e) => e.id === depot.id)!;
    expect(seenDepot).toBeDefined();
    expect(seenDepot.repairBay).toBeUndefined();
    expect(JSON.stringify(enemyView.entities)).not.toContain(
      `"id":${tank.id},`,
    );
    expect(
      observe(state, 0).entities.find((e) => e.id === depot.id)!.repairBay?.id,
    ).toBe(tank.id);
    expect(countRepairDepotOccupants(state, 0)).toBe(1);
  });

  it("continues identically after saving and restoring mid-repair", () => {
    const { state } = occupied();
    for (let i = 0; i < PULSE / 2 + 3; i++) step(state);
    const copy = restore(serialize(state));
    for (let i = 0; i < 20 * PULSE; i++) {
      step(state);
      step(copy);
    }
    expect(hashState(copy)).toBe(hashState(state));
  });

  it("rejects a snapshot with something inside that could not have entered", () => {
    const { state, depot, tank } = occupied();
    const soldier = idle(state, "soldier", depot, 8);
    state.entities = state.entities.filter((e) => e !== soldier);
    depot.repairBay = soldier;
    expect(() => restore(serialize(state))).toThrow(
      "Invalid Repair Depot occupant in snapshot",
    );
    depot.repairBay = tank;
    tank.owner = 1;
    expect(() => restore(serialize(state))).toThrow(
      "Invalid Repair Depot occupant in snapshot",
    );
  });
});
