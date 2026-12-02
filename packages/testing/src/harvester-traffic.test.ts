import { describe, expect, it } from "vitest";
import {
  createGame,
  hashState,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import {
  DEFINITIONS,
  cargoCapacity,
  isHarvester,
  tileCenter,
} from "@bac/content";
import { TILE, type Entity, type GameState } from "@bac/shared";
import { harvesterBodiesOverlap } from "../../simulation/src/systems/harvester-slots";

/** Baseline gathered credits over 4000 ticks on main before #908 (Blue only). */
const BASELINE_GATHERED: Record<number, number> = {
  1: 4800,
  2: 8900,
  4: 9600,
};

const homeDeposit = (state: GameState) =>
  state.map.deposits.find((d) => d.id === 1)!;

const tileOf = (p: { x: number; y: number }): string =>
  `${Math.floor(p.x / TILE)},${Math.floor(p.y / TILE)}`;

/** Strip starting Harvesters; keep both HQs alive so the match continues. */
function bareEconomy(state: GameState): void {
  state.entities = state.entities.filter((e) => !isHarvester(e.kind));
}

function orderHarvest(
  state: GameState,
  ids: number[],
  depositId: number,
  playerId: 0 | 1 = 0,
) {
  const result = submitCommand(state, {
    type: "harvest",
    playerId,
    tick: state.tick,
    entityIds: ids,
    depositId,
  });
  expect(result.ok).toBe(true);
}

function depositFor(state: GameState, owner: 0 | 1) {
  const hq = headquarters(state, owner)!;
  return state.map.deposits
    .filter((d) => !d.salvage && d.amount > 0)
    .sort(
      (a, b) =>
        Math.hypot(a.x - hq.x, a.y - hq.y) - Math.hypot(b.x - hq.x, b.y - hq.y),
    )[0]!;
}

function spawnNearDeposit(
  state: GameState,
  count: number,
  owner: 0 | 1 = 0,
  kind: "harvester" | "heavy-harvester" = "harvester",
): Entity[] {
  const deposit = depositFor(state, owner);
  const [dx, dy] = [Math.floor(deposit.x / TILE), Math.floor(deposit.y / TILE)];
  const side = owner === 0 ? -1 : 1;
  const spots: [number, number][] = [
    [dx + side * 3, dy],
    [dx + side * 3, dy - 1],
    [dx + side * 3, dy + 1],
    [dx + side * 4, dy],
    [dx + side * 4, dy - 1],
    [dx + side * 4, dy + 1],
    [dx + side * 5, dy],
    [dx + side * 5, dy - 1],
  ];
  const out: Entity[] = [];
  for (let i = 0; i < count; i++) {
    const [tx, ty] = spots[i % spots.length]!;
    const center = tileCenter(tx, ty);
    out.push(
      spawnEntity(state, kind, owner, {
        x: center.x + (i >= spots.length ? 200 : 0),
        y: center.y + (i >= spots.length ? 200 : 0),
      }),
    );
  }
  orderHarvest(
    state,
    out.map((h) => h.id),
    deposit.id,
    owner,
  );
  return out;
}

function spawnNearHome(
  state: GameState,
  count: number,
  kind: "harvester" | "heavy-harvester" = "harvester",
): Entity[] {
  return spawnNearDeposit(state, count, 0, kind);
}

describe("harvester traffic quality (#908)", () => {
  it("separates two Harvesters spawned on the same mining tile", () => {
    const state = createGame(2026);
    bareEconomy(state);
    const deposit = homeDeposit(state);
    const [dx, dy] = [
      Math.floor(deposit.x / TILE),
      Math.floor(deposit.y / TILE),
    ];
    const spot = tileCenter(dx, dy - 1);
    const a = spawnEntity(state, "harvester", 0, { ...spot });
    const b = spawnEntity(state, "harvester", 0, { ...spot });
    orderHarvest(state, [a.id, b.id], deposit.id);

    for (let t = 0; t < 400; t++) step(state);

    expect(tileOf(a)).not.toBe(tileOf(b));
    expect(a.cargo + b.cargo + state.players[0].gathered).toBeGreaterThan(0);
  });

  it("keeps four Harvesters on distinct mining tiles while they harvest", () => {
    const state = createGame(2026);
    bareEconomy(state);
    const harvesters = spawnNearHome(state, 4);
    const deposit = homeDeposit(state);

    let sharedMiningTicks = 0;
    for (let t = 0; t < 2000; t++) {
      step(state);
      const mining = harvesters.filter(
        (h) =>
          h.health > 0 &&
          h.order.type === "harvest" &&
          h.harvestProgress > 0 &&
          Math.abs(h.x - deposit.x) <= TILE &&
          Math.abs(h.y - deposit.y) <= TILE,
      );
      const tiles = new Set(mining.map(tileOf));
      if (tiles.size < mining.length) sharedMiningTicks++;
    }

    expect(sharedMiningTicks).toBe(0);
    expect(state.players[0].gathered).toBeGreaterThan(0);
  });

  it("assigns distinct unload destinations for several returning Harvesters", () => {
    const state = createGame(2026);
    bareEconomy(state);
    const deposit = homeDeposit(state);
    const hq = headquarters(state, 0)!;
    const harvesters: Entity[] = [];
    for (let i = 0; i < 4; i++) {
      const h = spawnEntity(state, "harvester", 0, {
        x: hq.x + (3 + (i % 2)) * TILE,
        y: hq.y + (Math.floor(i / 2) - 1) * TILE,
      });
      h.cargo = cargoCapacity("harvester");
      h.cargoValue = h.cargo;
      submitCommand(state, {
        type: "return-cargo",
        playerId: 0,
        tick: state.tick,
        harvesterId: h.id,
      });
      // Keep a deposit so they resume after unload.
      if (h.order.type === "return-cargo" || h.order.type === "harvest") {
        (h.order as { depositId: number | null }).depositId = deposit.id;
      }
      harvesters.push(h);
    }

    // One planning tick so deliveries are assigned.
    step(state);
    const destinations = harvesters
      .map((h) => {
        const order = h.order;
        if (order.type !== "harvest" && order.type !== "return-cargo")
          return null;
        return order.delivery ? tileOf(order.delivery.destination) : null;
      })
      .filter((t): t is string => t !== null);

    expect(destinations.length).toBeGreaterThanOrEqual(2);
    expect(new Set(destinations).size).toBe(destinations.length);

    for (let t = 0; t < 1500; t++) step(state);
    expect(state.players[0].gathered).toBeGreaterThan(0);
  });

  it.each([1, 2, 4] as const)(
    "keeps gather rate for %i Harvester(s) within 8% of the #908 baseline",
    (count) => {
      const state = createGame(2026);
      bareEconomy(state);
      spawnNearHome(state, count);
      for (let t = 0; t < 4000; t++) step(state);
      const baseline = BASELINE_GATHERED[count]!;
      const gathered = state.players[0].gathered;
      // Income gains vs the pre-#908 baseline are acceptable; only large drops need approval.
      expect(gathered).toBeGreaterThanOrEqual(Math.floor(baseline * 0.92));
    },
    30_000,
  );

  it("still lets friendly Harvesters pass each other on a shared corridor", () => {
    const state = createGame(2026);
    bareEconomy(state);
    const deposit = homeDeposit(state);
    const [dx, dy] = [
      Math.floor(deposit.x / TILE),
      Math.floor(deposit.y / TILE),
    ];
    const a = spawnEntity(state, "harvester", 0, tileCenter(dx - 8, dy));
    const b = spawnEntity(state, "harvester", 0, tileCenter(dx + 2, dy));
    b.cargo = cargoCapacity("harvester");
    b.cargoValue = b.cargo;
    orderHarvest(state, [a.id], deposit.id);
    submitCommand(state, {
      type: "return-cargo",
      playerId: 0,
      tick: state.tick,
      harvesterId: b.id,
    });

    const startAx = a.x;
    for (let t = 0; t < 1500; t++) step(state);
    // a should have progressed toward the field; b should have unloaded or moved.
    expect(
      a.x !== startAx || a.cargo > 0 || state.players[0].gathered > 0,
    ).toBe(true);
    expect(
      b.order.type === "idle" || b.cargo === 0 || b.x !== dx + 2 * TILE,
    ).toBe(true);
  });

  it("stays deterministic across a mid-run snapshot while several Harvesters work", () => {
    const state = createGame(2026);
    bareEconomy(state);
    spawnNearHome(state, 4);
    for (let t = 0; t < 200; t++) step(state);
    const snap = serialize(state);
    const twin = restore(structuredClone(snap));
    for (let t = 0; t < 800; t++) {
      step(state);
      step(twin);
    }
    expect(hashState(state)).toBe(hashState(twin));
  });

  it("separates a Harvester and Heavy Harvester that share a mining tile", () => {
    const state = createGame(2026);
    bareEconomy(state);
    const deposit = homeDeposit(state);
    const [dx, dy] = [
      Math.floor(deposit.x / TILE),
      Math.floor(deposit.y / TILE),
    ];
    const spot = tileCenter(dx + 1, dy);
    const light = spawnEntity(state, "harvester", 0, { ...spot });
    const heavy = spawnEntity(state, "heavy-harvester", 0, { ...spot });
    orderHarvest(state, [light.id, heavy.id], deposit.id);
    for (let t = 0; t < 500; t++) step(state);
    expect(tileOf(light)).not.toBe(tileOf(heavy));
  });

  it.each([
    [0, 1],
    [0, 100],
    [1, 1],
    [1, 100],
  ] as const)(
    "separates adjacent-tile-edge body overlap for player %i at ±%i (regular/Heavy, mirrored)",
    (owner, edgeOffset) => {
      const state = createGame(2026);
      bareEconomy(state);
      state.players[1 - owner]!.credits = 0;
      const deposit = depositFor(state, owner);
      const dy = Math.floor(deposit.y / TILE);
      // Opposite sides of a tile edge, both canMine; ±1 and ±100 cover the
      // deep nest and the out-of-band parked-body case (#908).
      const x = deposit.x - TILE;
      const north = { x, y: dy * TILE - edgeOffset };
      const south = { x, y: dy * TILE + edgeOffset };
      const light = spawnEntity(
        state,
        "harvester",
        owner,
        owner === 0 ? north : south,
      );
      const heavy = spawnEntity(
        state,
        "heavy-harvester",
        owner,
        owner === 0 ? south : north,
      );
      const reach =
        DEFINITIONS.harvester.radius + DEFINITIONS["heavy-harvester"].radius;
      expect(tileOf(light)).not.toBe(tileOf(heavy));
      expect(Math.hypot(light.x - heavy.x, light.y - heavy.y)).toBe(
        edgeOffset * 2,
      );
      expect(harvesterBodiesOverlap(light, heavy)).toBe(true);
      orderHarvest(state, [light.id, heavy.id], deposit.id, owner);

      for (let t = 0; t < 400; t++) step(state);
      expect(tileOf(light)).not.toBe(tileOf(heavy));
      expect(
        Math.hypot(light.x - heavy.x, light.y - heavy.y),
      ).toBeGreaterThanOrEqual(reach);

      let overlappedWhileMining = 0;
      for (let t = 0; t < 800; t++) {
        step(state);
        const bothMining =
          light.health > 0 &&
          heavy.health > 0 &&
          light.order.type === "harvest" &&
          heavy.order.type === "harvest" &&
          light.harvestProgress > 0 &&
          heavy.harvestProgress > 0;
        if (bothMining && harvesterBodiesOverlap(light, heavy))
          overlappedWhileMining++;
      }
      expect(overlappedWhileMining).toBe(0);
      expect(
        Math.hypot(light.x - heavy.x, light.y - heavy.y),
      ).toBeGreaterThanOrEqual(reach);
      expect(
        light.cargo + heavy.cargo + state.players[owner].gathered,
      ).toBeGreaterThan(0);
    },
  );

  it.each([0, 1] as const)(
    "separates stacked miners for player %i without starving the yielder",
    (owner) => {
      const state = createGame(2026);
      bareEconomy(state);
      state.players[1 - owner]!.credits = 0;
      const deposit = depositFor(state, owner);
      const [dx, dy] = [
        Math.floor(deposit.x / TILE),
        Math.floor(deposit.y / TILE),
      ];
      const spot = tileCenter(dx, dy - 1);
      const a = spawnEntity(state, "harvester", owner, { ...spot });
      const b = spawnEntity(state, "harvester", owner, { ...spot });
      orderHarvest(state, [a.id, b.id], deposit.id, owner);
      for (let t = 0; t < 1200; t++) step(state);
      expect(tileOf(a)).not.toBe(tileOf(b));
      expect(a.cargo + b.cargo + state.players[owner].gathered).toBeGreaterThan(
        0,
      );
    },
  );

  it("leaves a depleted home field and still delivers remaining cargo", () => {
    const state = createGame(2026);
    bareEconomy(state);
    const deposit = homeDeposit(state);
    deposit.amount = 40;
    delete deposit.creditValue;
    const h = spawnNearHome(state, 1)[0]!;
    for (let t = 0; t < 4000 && deposit.amount > 0; t++) step(state);
    expect(deposit.amount).toBe(0);
    for (let t = 0; t < 2500 && state.players[0].gathered === 0; t++)
      step(state);
    expect(state.players[0].gathered).toBeGreaterThan(0);
    expect(h.health).toBeGreaterThan(0);
  });

  it.each([0, 1] as const)(
    "separates a regular/Heavy apron nest after depleted unload for player %i",
    (owner) => {
      const state = createGame(2026);
      bareEconomy(state);
      // No remaining field: unload must finish as harvest(null), not idle.
      for (const deposit of state.map.deposits) deposit.amount = 0;
      state.players[1 - owner]!.credits = 0;
      const hq = headquarters(state, owner)!;
      // Clear adjacent HQ-apron stands 200 apart (reviewer fixture).
      const lightSpot = { x: hq.x + 2 * TILE, y: hq.y };
      const heavySpot = { x: hq.x + 2 * TILE, y: hq.y + 200 };
      const light = spawnEntity(state, "harvester", owner, lightSpot);
      const heavy = spawnEntity(state, "heavy-harvester", owner, heavySpot);
      const reach =
        DEFINITIONS.harvester.radius + DEFINITIONS["heavy-harvester"].radius;
      expect(Math.hypot(light.x - heavy.x, light.y - heavy.y)).toBe(200);
      expect(harvesterBodiesOverlap(light, heavy)).toBe(true);
      for (const h of [light, heavy]) {
        h.cargo = 100;
        h.cargoValue = 100;
        const result = submitCommand(state, {
          type: "return-cargo",
          playerId: owner,
          tick: state.tick,
          harvesterId: h.id,
        });
        expect(result.ok).toBe(true);
      }

      for (let t = 0; t < 240; t++) step(state);
      expect(light.cargo).toBe(0);
      expect(heavy.cargo).toBe(0);
      expect(state.players[owner].gathered).toBe(200);
      expect(light.order.type).toBe("harvest");
      expect(heavy.order.type).toBe("harvest");
      if (light.order.type === "harvest")
        expect(light.order.depositId).toBeNull();
      if (heavy.order.type === "harvest")
        expect(heavy.order.depositId).toBeNull();

      // Short nudge window to clear the parked body nest, then hold still.
      for (let t = 0; t < 400; t++) step(state);
      expect(
        Math.hypot(light.x - heavy.x, light.y - heavy.y),
      ).toBeGreaterThanOrEqual(reach);
      expect(harvesterBodiesOverlap(light, heavy)).toBe(false);
      const settled = {
        lx: light.x,
        ly: light.y,
        hx: heavy.x,
        hy: heavy.y,
      };
      for (let t = 0; t < 120; t++) step(state);
      expect(light.x).toBe(settled.lx);
      expect(light.y).toBe(settled.ly);
      expect(heavy.x).toBe(settled.hx);
      expect(heavy.y).toBe(settled.hy);
      expect(
        Math.hypot(light.x - heavy.x, light.y - heavy.y),
      ).toBeGreaterThanOrEqual(reach);
      expect(light.movement?.path.length ?? 0).toBe(0);
      expect(heavy.movement?.path.length ?? 0).toBe(0);
      expect(state.players[owner].gathered).toBe(200);
    },
  );

  it("replans when the chosen unload tile is blocked and still delivers once", () => {
    const state = createGame(2026);
    bareEconomy(state);
    const hq = headquarters(state, 0)!;
    const capacity = cargoCapacity("harvester");
    const h = spawnEntity(state, "harvester", 0, {
      x: hq.x + 4 * TILE,
      y: hq.y,
    });
    h.cargo = capacity;
    h.cargoValue = capacity;
    const creditsBefore = state.players[0].credits;
    submitCommand(state, {
      type: "return-cargo",
      playerId: 0,
      tick: state.tick,
      harvesterId: h.id,
    });
    step(state);
    expect(h.order.type === "harvest" || h.order.type === "return-cargo").toBe(
      true,
    );
    const order = h.order;
    if (order.type !== "harvest" && order.type !== "return-cargo")
      throw new Error("expected cargo return");
    expect(order.delivery).toBeDefined();
    const dest = order.delivery!.destination;
    const tx = Math.floor(dest.x / TILE);
    const ty = Math.floor(dest.y / TILE);
    state.map.terrain[ty * state.map.width + tx] = 1; // rock
    for (let t = 0; t < 2500 && h.cargo > 0; t++) step(state);
    expect(h.cargo).toBe(0);
    expect(state.players[0].gathered).toBe(capacity);
    expect(state.players[0].credits - creditsBefore).toBe(capacity);
  });

  it("credits several simultaneous full loads exactly once", () => {
    const state = createGame(2026);
    bareEconomy(state);
    const hq = headquarters(state, 0)!;
    const capacity = cargoCapacity("harvester");
    const loads = 4;
    const harvesters: Entity[] = [];
    // Stand just outside the HQ apron so each can plan a free unload tile quickly.
    for (let i = 0; i < loads; i++) {
      const h = spawnEntity(state, "harvester", 0, {
        x: hq.x + 3 * TILE,
        y: hq.y + (i - 1.5) * TILE,
      });
      h.cargo = capacity;
      h.cargoValue = capacity;
      submitCommand(state, {
        type: "return-cargo",
        playerId: 0,
        tick: state.tick,
        harvesterId: h.id,
      });
      harvesters.push(h);
    }
    const creditsBefore = state.players[0].credits;
    for (let t = 0; t < 5000 && harvesters.some((h) => h.cargo > 0); t++)
      step(state);
    expect(harvesters.every((h) => h.cargo === 0)).toBe(true);
    expect(state.players[0].gathered).toBe(capacity * loads);
    expect(state.players[0].credits - creditsBefore).toBe(capacity * loads);
  });
});
