import { describe, expect, it } from "vitest";
import type { GameState } from "@bac/shared";
import { exploreAll } from "./explore";
import {
  DEFINITIONS,
  REPAIR_TICKS,
  TERRITORY,
  repairCost,
  tileCenter,
} from "@bac/content";
import {
  hashState,
  headquarters,
  productionRefund,
  restore,
  sellCheck,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  territoryOwner,
  tileOf,
  updateTerritory,
  vantageOwner,
} from "@bac/simulation";
import {
  battlefield,
  buildingOn,
  farTile,
  stageFlip,
} from "./building-capture-helpers";
import { entrant, tunnelGame } from "./tunnel-fixtures";

/**
 * Building capture (#365 phase 2): a building whose centre tile flips to the
 * enemy changes owner in the same territory update, keeping its id and
 * health. These tests drive `updateTerritory` directly with staged ground.
 */

describe("building capture", () => {
  it("captures a turret in the update that flips its centre tile", () => {
    const state = battlefield();
    const tile = farTile(state);
    const turret = buildingOn(state, "turret", 0, tile);
    const { id, health, shield } = turret;
    stageFlip(state, tile, 1);
    expect(turret.owner).toBe(0);
    updateTerritory(state);
    expect(territoryOwner(state, tile.x, tile.y)).toBe(1);
    expect(turret.owner).toBe(1);
    expect([turret.id, turret.health, turret.shield]).toEqual([
      id,
      health,
      shield,
    ]);
    expect(turret.facing).toBe(Math.PI);
  });

  it("keeps the building with its owner until the flip", () => {
    const state = battlefield();
    const tile = farTile(state);
    const turret = buildingOn(state, "turret", 0, tile);
    stageFlip(state, tile, 1);
    state.territory!.progress[tile.y * state.map.width + tile.x] = 0;
    updateTerritory(state);
    expect(territoryOwner(state, tile.x, tile.y)).toBe(0);
    expect(turret.owner).toBe(0);
  });

  it("never captures the headquarters", () => {
    const state = battlefield();
    const hq = headquarters(state, 0)!;
    const { tileX, tileY } = tileOf(hq);
    for (let n = 0; n < 6; n++)
      spawnEntity(state, "tank", 1, tileCenter(tileX, tileY));
    state.territory!.progress[tileY * state.map.width + tileX] = -(
      TERRITORY.enemyThreshold - 1
    );
    updateTerritory(state);
    expect(hq.owner).toBe(0);
    expect(territoryOwner(state, tileX, tileY)).toBe(0);
  });

  it("does not capture a building next to the flipped tile", () => {
    const state = battlefield();
    const tile = farTile(state);
    const neighbour = { x: tile.x + 1, y: tile.y };
    const turret = buildingOn(state, "turret", 0, neighbour);
    state.territory!.owner[tile.y * state.map.width + tile.x] = 0;
    stageFlip(state, tile, 1);
    updateTerritory(state);
    expect(territoryOwner(state, tile.x, tile.y)).toBe(1);
    expect(turret.owner).toBe(0);
  });

  it("leaves a building already on enemy ground alone", () => {
    const state = battlefield();
    const tile = farTile(state);
    const turret = buildingOn(state, "turret", 0, tile);
    state.territory!.owner[tile.y * state.map.width + tile.x] = 1;
    updateTerritory(state);
    expect(turret.owner).toBe(0);
  });

  it.each([0, 1] as const)(
    "player %i keeps both ends of a paid shared tunnel when ground flips",
    (owner) => {
      for (const ready of [false, true]) {
        const game = tunnelGame(owner, ready);
        const { s, t, end } = game;
        const previousCredits = s.players[owner].credits;
        const entrances = t.entrances.map((id) =>
          s.entities.find((e) => e.id === id)!,
        );
        stageFlip(s, { x: end.tileX, y: end.tileY }, owner === 0 ? 1 : 0);
        updateTerritory(s);
        expect(territoryOwner(s, end.tileX, end.tileY)).toBe(
          owner === 0 ? 1 : 0,
        );
        expect(s.tunnels).toHaveLength(1);
        expect(s.tunnels[0]!.owner).toBe(owner);
        expect(
          t.entrances.map((id) => s.entities.find((e) => e.id === id)),
        ).toEqual(entrances);
        expect(entrances.map((e) => e.owner)).toEqual([owner, owner]);
        expect(s.players[owner].credits).toBe(previousCredits);
        if (ready) {
          s.entities = s.entities.filter((e) => e.kind !== "tank");
          const traveller = entrant(game, owner === 0 ? 1 : 0, 0);
          expect(submitCommand(s, traveller.command)).toEqual({ ok: true });
          for (let tick = 0; tick < 140; tick++) step(s);
          expect(traveller.unit.tunnel).toBeUndefined();
          expect(
            Math.hypot(
              traveller.unit.x - tileCenter(end.tileX, end.tileY).x,
              traveller.unit.y - tileCenter(end.tileX, end.tileY).y,
            ),
          ).toBeLessThanOrEqual(1000);
        }
      }
    },
  );

  it("captures a completed Refinery and reroutes cargo by depot owner", () => {
    const state = battlefield();
    const tile = farTile(state);
    const refinery = buildingOn(state, "refinery", 0, tile);
    stageFlip(state, tile, 1);
    updateTerritory(state);
    expect(refinery.owner).toBe(1);
    state.entities = state.entities.filter(
      (e) => e.kind === "headquarters" || e === refinery,
    );
    const blue = spawnEntity(
      state,
      "harvester",
      0,
      tileCenter(tile.x + 2, tile.y),
    );
    const red = spawnEntity(
      state,
      "harvester",
      1,
      tileCenter(tile.x - 2, tile.y),
    );
    for (const worker of [blue, red]) {
      worker.cargo = 100;
      worker.order = { type: "harvest", depositId: null };
    }
    step(state);
    expect(blue.order.type).toBe("harvest");
    expect(red.order.type).toBe("harvest");
    if (blue.order.type === "harvest" && red.order.type === "harvest") {
      expect(blue.order.delivery?.buildingId).not.toBe(refinery.id);
      expect(red.order.delivery?.buildingId).toBe(refinery.id);
    }
  });
});

describe("a captured port", () => {
  const queued = (id: number, remaining: number) => ({
    id,
    kind: "gunboat" as const,
    price: DEFINITIONS.gunboat.cost,
    total: DEFINITIONS.gunboat.buildTicks,
    remaining,
  });

  it("cancels its queue and refunds the previous owner", () => {
    const state = battlefield();
    const tile = farTile(state);
    const port = buildingOn(state, "port", 0, tile);
    port.queue = [queued(1, 100), queued(2, DEFINITIONS.gunboat.buildTicks)];
    const refund = port.queue.reduce((sum, i) => sum + productionRefund(i), 0);
    expect(refund).toBeGreaterThan(0);
    const [blue, red] = [state.players[0].credits, state.players[1].credits];
    stageFlip(state, tile, 1);
    updateTerritory(state);
    expect(port.owner).toBe(1);
    expect(port.queue).toEqual([]);
    expect(state.players[0].credits).toBe(blue + refund);
    expect(state.players[1].credits).toBe(red);
  });

  it("refunds a finished item still waiting for a free exit", () => {
    const state = battlefield();
    const tile = farTile(state);
    const port = buildingOn(state, "port", 0, tile);
    port.queue = [queued(1, 0)];
    const blue = state.players[0].credits;
    const entities = state.entities.length;
    stageFlip(state, tile, 1);
    const tanks = state.entities.length - entities;
    updateTerritory(state);
    expect(port.queue).toEqual([]);
    expect(state.entities.length).toBe(entities + tanks);
    expect(state.players[0].credits).toBe(
      blue + productionRefund(queued(1, 0)),
    );
  });

  it("resets its rally for the new owner", () => {
    const state = battlefield();
    const tile = farTile(state);
    const port = buildingOn(state, "port", 0, tile);
    const fresh = spawnEntity(state, "port", 1, tileCenter(1, 1));
    port.rally = { x: 5, y: 5 };
    stageFlip(state, tile, 1);
    updateTerritory(state);
    expect(port.rally).toEqual(fresh.rally);
  });

  it("leaves the ships it built with their owner", () => {
    const state = battlefield();
    const tile = farTile(state);
    buildingOn(state, "port", 0, tile);
    const ship = spawnEntity(state, "gunboat", 0, tileCenter(tile.x, tile.y));
    stageFlip(state, tile, 1);
    updateTerritory(state);
    expect(ship.owner).toBe(0);
  });
});

describe("work in progress on a captured building", () => {
  it("cancels construction and refunds the previous owner", () => {
    const state = battlefield();
    const tile = farTile(state);
    const site = buildingOn(state, "turret", 0, tile);
    const def = DEFINITIONS.turret;
    site.construction = Math.floor(def.buildTicks / 2);
    const refund = Math.floor((def.cost * site.construction) / def.buildTicks);
    expect(refund).toBeGreaterThan(0);
    const [blue, red] = [state.players[0].credits, state.players[1].credits];
    stageFlip(state, tile, 1);
    updateTerritory(state);
    expect(state.entities).not.toContain(site);
    expect(state.players[0].credits).toBe(blue + refund);
    expect(state.players[1].credits).toBe(red);
  });

  it("cancels a repair and refunds the share not yet restored", () => {
    const state = battlefield();
    const tile = farTile(state);
    const turret = buildingOn(state, "turret", 0, tile);
    turret.health = turret.maxHealth - 100;
    turret.repair = { remaining: REPAIR_TICKS / 4, amount: 100 };
    turret.nextRepairTick = state.tick + 500;
    const refund = Math.floor(
      (repairCost("turret", 100) * (REPAIR_TICKS / 4)) / REPAIR_TICKS,
    );
    expect(refund).toBeGreaterThan(0);
    const [blue, red, health] = [
      state.players[0].credits,
      state.players[1].credits,
      turret.health,
    ];
    stageFlip(state, tile, 1);
    updateTerritory(state);
    expect(turret.owner).toBe(1);
    expect(turret.repair).toBeNull();
    expect(turret.nextRepairTick).toBe(0);
    expect(turret.health).toBe(health);
    expect(state.players[0].credits).toBe(blue + refund);
    expect(state.players[1].credits).toBe(red);
  });

  it("refunds nothing when no repair is running", () => {
    const state = battlefield();
    const tile = farTile(state);
    buildingOn(state, "turret", 0, tile);
    const blue = state.players[0].credits;
    stageFlip(state, tile, 1);
    updateTerritory(state);
    expect(state.players[0].credits).toBe(blue);
  });
});

describe("capture is deterministic", () => {
  it("a snapshot taken just before and just after a capture continues identically", () => {
    const state = battlefield();
    const tile = farTile(state);
    const turret = buildingOn(state, "turret", 0, tile);
    stageFlip(state, tile, 1);
    const before = restore(serialize(state));
    step(state);
    expect(turret.owner).toBe(1);
    const after = restore(serialize(state));
    step(before);
    expect(hashState(before)).toBe(hashState(state));
    for (let t = 0; t < 100; t++) {
      step(state);
      step(before);
      step(after);
    }
    expect(hashState(before)).toBe(hashState(state));
    expect(hashState(after)).toBe(hashState(state));
  });

  it("capturing several buildings in one update ignores entity order", () => {
    const build = () => {
      const state = battlefield();
      const [a, b] = [farTile(state, 0), farTile(state, 4)];
      buildingOn(state, "turret", 0, a);
      buildingOn(state, "port", 0, b);
      stageFlip(state, a, 1);
      stageFlip(state, b, 1);
      return state;
    };
    const forward = build(),
      reversed = build();
    reversed.entities.reverse();
    updateTerritory(forward);
    updateTerritory(reversed);
    const owners = (state: GameState) =>
      state.entities.map((e) => [e.id, e.owner]).sort((x, y) => x[0]! - y[0]!);
    expect(owners(reversed)).toEqual(owners(forward));
    const captured = forward.entities.filter((e) =>
      ["turret", "port"].includes(e.kind),
    );
    expect(captured.map((e) => e.owner)).toEqual([1, 1]);
  });
});

describe("what a capture changes for the rest of the game", () => {
  /** Captures a blue `kind` and removes the capturing tanks. */
  function captured(kind: "turret" | "port", at = 0) {
    const state = battlefield();
    const tile = farTile(state, at);
    const building = buildingOn(state, kind, 0, tile);
    stageFlip(state, tile, 1);
    updateTerritory(state);
    state.entities = state.entities.filter((e) => e.kind !== "tank");
    return { state, tile, building };
  }

  it("the new owner may sell it and the old owner may not", () => {
    const { state, building } = captured("turret");
    expect(sellCheck(state, 1, building.id).ok).toBe(true);
    expect(sellCheck(state, 0, building.id).ok).toBe(false);
  });

  it("a captured turret shoots its old owner's units and spares the new owner's", () => {
    const { state, tile, building } = captured("turret");
    const own = spawnEntity(
      state,
      "soldier",
      1,
      tileCenter(tile.x, tile.y + 2),
    );
    const enemy = spawnEntity(
      state,
      "soldier",
      0,
      tileCenter(tile.x + 2, tile.y),
    );
    for (let t = 0; t < 60; t++) step(state);
    expect(enemy.health).toBeLessThan(enemy.maxHealth);
    expect(own.health).toBe(own.maxHealth);
    expect(building.owner).toBe(1);
  });

  it("a captured building explores for its new owner", () => {
    const { state, tile } = captured("turret");
    const sight = tile.x + 3;
    const i = tile.y * state.map.width + sight;
    expect(state.explored[1][i]).toBe(0);
    step(state);
    expect(state.explored[1][i]).toBe(1);
  });

  it("a captured port takes the new owner's orders and not the old owner's", () => {
    const { state, building } = captured("port");
    const command = (playerId: 0 | 1) => ({
      type: "produce" as const,
      playerId,
      tick: state.tick,
      headquartersId: building.id,
      kind: "gunboat" as const,
    });
    state.commands.push(command(0));
    step(state);
    expect(building.queue).toHaveLength(0);
    state.commands.push(command(1));
    step(state);
    expect(building.queue).toHaveLength(1);
    expect(state.players[1].credits).toBeLessThan(createGameCredits());
  });

  it("a captured building near a Vantage Point decides who controls it", () => {
    const state = battlefield();
    const vp = state.map.vantagePoints![0]!;
    const tile = { x: vp.tileX, y: vp.tileY };
    buildingOn(state, "turret", 0, tile);
    expect(vantageOwner(state, vp)).toBe(0);
    stageFlip(state, tile, 1);
    updateTerritory(state);
    state.entities = state.entities.filter((e) => e.kind !== "tank");
    expect(vantageOwner(state, vp)).toBe(1);
  });

  it("a captured turret fires at the previous owner's strike drones", () => {
    const flight = (capture: boolean) => {
      const state = battlefield();
      exploreAll(state);
      const hq = headquarters(state, 0)!;
      const target = tileCenter(30, 37);
      // An open tile under the flight, as near its middle as possible.
      const along = (share: number) => ({
        x: Math.floor((hq.x + (target.x - hq.x) * share) / 1000),
        y: Math.floor((hq.y + (target.y - hq.y) * share) / 1000),
      });
      const tile = [0.5, 0.4, 0.6, 0.3, 0.7]
        .map(along)
        .find((p) => state.map.terrain[p.y * state.map.width + p.x] === 0)!;
      const turret = buildingOn(state, "turret", 0, tile);
      if (capture) {
        stageFlip(state, tile, 1);
        updateTerritory(state);
        state.entities = state.entities.filter((e) => e.kind !== "tank");
        expect(turret.owner).toBe(1);
      }
      submitCommand(state, {
        type: "launch-drone",
        tick: state.tick,
        playerId: 0,
        headquartersId: hq.id,
        tileX: 30,
        tileY: 37,
      });
      for (let t = 0; t < 400 && (t === 0 || state.drones.length); t++)
        step(state);
      return state.events.some(
        (e) => e.type === "intercept" && e.entityId === turret.id,
      );
    };
    expect(flight(false)).toBe(false);
    expect(flight(true)).toBe(true);
  });

  it("capturing a side's last non-headquarters building does not end the match", () => {
    const { state } = captured("turret");
    step(state);
    expect(state.outcome).toBe("playing");
  });
});

/** The credits a fresh match starts each player with. */
function createGameCredits(): number {
  return battlefield().players[1].credits;
}

describe("commands the previous owner had queued", () => {
  /** A blue port with a queued item, captured in the step at tick 100. */
  function pending() {
    const state = battlefield();
    const tile = farTile(state);
    const port = buildingOn(state, "port", 0, tile);
    port.queue = [
      {
        id: 1,
        kind: "gunboat",
        price: DEFINITIONS.gunboat.cost,
        total: DEFINITIONS.gunboat.buildTicks,
        remaining: 100,
      },
    ];
    state.tick = 100; // a territory update tick: the flip happens in this step
    stageFlip(state, tile, 1);
    return { state, port, tile };
  }
  const later = (state: GameState) => state.tick + 1;

  it("rejects an order for the captured port, and spends and refunds nothing more", () => {
    const { state, port } = pending();
    // The captured step trains first (100 → 99 ticks left), then flips.
    const refund = productionRefund({ ...port.queue[0]!, remaining: 99 });
    const blue = state.players[0].credits;
    for (const command of [
      {
        type: "produce" as const,
        kind: "gunboat" as const,
        headquartersId: port.id,
      },
      { type: "cancel" as const, headquartersId: port.id },
    ])
      expect(
        submitCommand(state, {
          ...command,
          playerId: 0,
          tick: later(state),
        }).ok,
      ).toBe(true);
    step(state); // captures: queue cancelled, refunded once
    expect(port.owner).toBe(1);
    expect(state.players[0].credits).toBe(blue + refund);
    step(state); // the queued orders run now and are refused
    expect(port.queue).toEqual([]);
    expect(state.players[0].credits).toBe(blue + refund);
  });

  it("does not sell, repair or cancel a building it no longer owns", () => {
    const state = battlefield();
    const tile = farTile(state);
    const turret = buildingOn(state, "turret", 0, tile);
    turret.health = turret.maxHealth - 100;
    state.tick = 100;
    stageFlip(state, tile, 1);
    const blue = state.players[0].credits;
    for (const command of [
      { type: "sell" as const, entityIds: [turret.id] },
      { type: "repair" as const, buildingId: turret.id },
    ])
      submitCommand(state, { ...command, playerId: 0, tick: later(state) });
    step(state); // captured
    const health = turret.health;
    step(state); // the old owner's orders run and are refused
    expect(state.entities).toContain(turret);
    expect(turret.owner).toBe(1);
    expect(turret.repair).toBeNull();
    expect(state.players[0].credits).toBe(blue);
    expect(turret.health).toBeLessThanOrEqual(health);
  });

  it("refunds a cancelled queue once, even when the port changes hands again", () => {
    const { state, port, tile } = pending();
    // The captured step trains first (100 → 99 ticks left), then flips.
    const refund = productionRefund({ ...port.queue[0]!, remaining: 99 });
    const blue = state.players[0].credits;
    step(state);
    expect(state.players[0].credits).toBe(blue + refund);
    // Blue takes it back: nothing is left to refund to red, or to blue again.
    state.entities = state.entities.filter((e) => e.kind !== "tank");
    state.tick = 200;
    const red = state.players[1].credits;
    stageFlip(state, tile, 0);
    step(state);
    expect(port.owner).toBe(0);
    expect(state.players[0].credits).toBe(blue + refund);
    expect(state.players[1].credits).toBe(red);
  });
});
