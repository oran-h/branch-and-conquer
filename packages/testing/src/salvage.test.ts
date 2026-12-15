import { describe, expect, it } from "vitest";
import {
  DEFAULT_BATTLEFIELD,
  HARVEST_CAPACITY,
  tileCenter,
} from "@bac/content";
import type {
  Difficulty,
  Entity,
  GameState,
  PlayerId,
  SupplySite,
} from "@bac/shared";
import { DIFFICULTIES, TILE } from "@bac/shared";
import {
  closestDeposit,
  createGame,
  hashState,
  headquarters,
  nearestWalkable,
  observe,
  restore,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { SkirmishOpponent, chooseTurretSite } from "@bac/computer-ai";

/**
 * Only the two headquarters remain, and both players have explored the whole
 * map unless a test says otherwise, so visibility never hides a pile by
 * accident. `wreck` is open ground six tiles from the owner's headquarters,
 * towards the map's centre.
 */
function field(owner: PlayerId, difficulty: Difficulty = "normal") {
  const state = createGame(2026, DEFAULT_BATTLEFIELD, "skirmish", difficulty);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.explored = [
    state.explored[0].map(() => 1),
    state.explored[1].map(() => 1),
  ];
  const hq = headquarters(state, owner)!;
  const toward = Math.sign((state.map.width * TILE) / 2 - hq.x);
  const wreck = nearestWalkable(state, {
    x: hq.x + toward * 6 * TILE,
    y: hq.y,
  })!;
  return { state, hq, wreck };
}

function harvester(
  state: GameState,
  owner: PlayerId,
  at: { x: number; y: number },
  cargo: number,
): Entity {
  const unit = spawnEntity(state, "harvester", owner, { x: at.x, y: at.y });
  unit.cargo = cargo;
  unit.order = { type: "idle" };
  return unit;
}

/** Destroys a unit through the normal end-of-tick rule. */
function destroy(state: GameState, unit: Entity) {
  unit.health = 0;
  step(state);
}

const piles = (state: GameState) => state.map.deposits.filter((d) => d.salvage);

function harvest(state: GameState, unit: Entity, depositId: number) {
  return submitCommand(state, {
    type: "harvest",
    playerId: unit.owner,
    tick: state.tick,
    entityIds: [unit.id],
    depositId,
  });
}

function advance(state: GameState, ticks: number) {
  for (let i = 0; i < ticks; i++) step(state);
}

describe("salvage piles from destroyed Harvesters (#136)", () => {
  for (const owner of [0, 1] as PlayerId[]) {
    const team = owner === 0 ? "blue" : "red";

    it(`a ${team} Harvester leaves exactly its cargo at the wreck, and an empty one leaves nothing`, () => {
      const { state, wreck } = field(owner);
      const deposits = state.map.deposits.length;
      destroy(state, harvester(state, owner, wreck, 0));
      expect(state.map.deposits).toHaveLength(deposits);

      const loaded = harvester(state, owner, wreck, 35);
      const firstFreeId = state.nextId;
      destroy(state, loaded);
      expect(piles(state)).toEqual([
        {
          id: firstFreeId,
          x: Math.round(wreck.x),
          y: Math.round(wreck.y),
          amount: 35,
          salvage: true,
        },
      ]);
      // The pile's id is never reused by a later entity.
      expect(spawnEntity(state, "soldier", owner, wreck).id).toBe(
        firstFreeId + 1,
      );
    });

    it(`a ${team} collector at 90/100 takes 10 of 35 and is paid only on delivery`, () => {
      const { state, wreck } = field(owner);
      destroy(state, harvester(state, owner, wreck, 35));
      const pile = piles(state)[0]!;
      const collector = harvester(state, owner, wreck, 90);
      const credits = state.players[owner].credits;
      expect(harvest(state, collector, pile.id).ok).toBe(true);

      for (let i = 0; i < 600 && collector.cargo < HARVEST_CAPACITY; i++) {
        step(state);
        expect(state.players[owner].credits).toBe(credits);
      }
      expect(collector.cargo).toBe(100);
      expect(pile.amount).toBe(25);

      for (let i = 0; i < 600 && collector.cargo > 0; i++) step(state);
      expect(state.players[owner].credits).toBe(credits + 100);
      expect(piles(state)[0]!.amount).toBe(25);
    });

    it(`a full ${team} collector takes nothing from a pile`, () => {
      const { state, wreck } = field(owner);
      destroy(state, harvester(state, owner, wreck, 35));
      const pile = piles(state)[0]!;
      const full = harvester(state, owner, wreck, HARVEST_CAPACITY);
      expect(harvest(state, full, pile.id).ok).toBe(true);
      advance(state, 60);
      expect(pile.amount).toBe(35);
    });

    it(`an emptied ${team} pile disappears and its collector goes back to a crystal field`, () => {
      const { state, wreck } = field(owner);
      destroy(state, harvester(state, owner, wreck, 20));
      const pile = piles(state)[0]!;
      const collector = harvester(state, owner, wreck, 0);
      expect(harvest(state, collector, pile.id).ok).toBe(true);
      for (let i = 0; i < 300 && piles(state).length; i++) step(state);
      expect(piles(state)).toEqual([]);
      expect(collector.cargo).toBe(20);
      step(state);
      expect(collector.order).toMatchObject({ type: "harvest" });
      if (collector.order.type === "harvest")
        expect(collector.order.depositId).not.toBe(pile.id);
    });

    it(`a ${team} collector destroyed with salvage drops only what it carries`, () => {
      const { state, wreck } = field(owner);
      destroy(state, harvester(state, owner, wreck, 35));
      const first = piles(state)[0]!;
      const collector = harvester(state, owner, wreck, 0);
      expect(harvest(state, collector, first.id).ok).toBe(true);
      for (let i = 0; i < 300 && collector.cargo < 20; i++) step(state);
      expect(collector.cargo).toBe(20);
      destroy(state, collector);
      expect(piles(state).map((p) => p.amount)).toEqual([15, 20]);
    });

    it(`a ${team} Harvester destroyed by a falling helicopter wreck leaves its cargo, and the helicopter leaves none`, () => {
      const { state, wreck } = field(owner);
      const loaded = harvester(state, owner, wreck, 70);
      loaded.health = 40;
      // An enemy Attack Helicopter shot down right above it (#328).
      const heli = spawnEntity(state, "aircraft", owner === 0 ? 1 : 0, {
        x: wreck.x,
        y: wreck.y,
      });
      heli.order = { type: "idle" };
      destroy(state, heli);
      expect(state.wrecks.map((w) => w.id)).toEqual([heli.id]);
      expect(piles(state)).toEqual([]);

      // A snapshot taken while the wreck falls continues to the same pile.
      const restored = restore(serialize(state));
      const landTick = state.wrecks[0]!.landTick;
      advance(state, landTick - state.tick + 1);
      advance(restored, landTick - restored.tick + 1);
      expect(state.entities).not.toContain(loaded);
      expect(state.wrecks).toEqual([]);
      expect(
        piles(state).map((p) => ({
          x: p.x,
          y: p.y,
          amount: p.amount,
          salvage: p.salvage,
        })),
      ).toEqual([
        {
          x: Math.round(wreck.x),
          y: Math.round(wreck.y),
          amount: 70,
          salvage: true,
        },
      ]);
      expect(hashState(restored)).toBe(hashState(state));
    });
  }

  it("a destroyed Heavy Harvester leaves its larger load, which an ordinary Harvester can collect in part", () => {
    const { state, wreck } = field(0);
    const heavy = spawnEntity(state, "heavy-harvester", 0, wreck);
    heavy.cargo = 120;
    heavy.order = { type: "idle" };
    destroy(state, heavy);
    const pile = piles(state)[0]!;
    expect(pile.amount).toBe(120);

    const collector = harvester(state, 0, wreck, 0);
    expect(harvest(state, collector, pile.id).ok).toBe(true);
    for (let i = 0; i < 600 && collector.cargo < HARVEST_CAPACITY; i++)
      step(state);
    expect(collector.cargo).toBe(HARVEST_CAPACITY);
    expect(pile.amount).toBe(20);
  });

  it("two collectors on the same tick split at most the stock, the same way every time", () => {
    const run = () => {
      const { state, wreck } = field(0);
      destroy(state, harvester(state, 0, wreck, 15));
      const pile = piles(state)[0]!;
      const blue = harvester(state, 0, wreck, 0);
      const red = harvester(state, 1, wreck, 0);
      expect(harvest(state, blue, pile.id).ok).toBe(true);
      expect(harvest(state, red, pile.id).ok).toBe(true);
      for (let i = 0; i < 100 && piles(state).length; i++) step(state);
      return { state, taken: [blue.cargo, red.cargo] };
    };
    const first = run(),
      second = run();
    expect(first.taken[0]! + first.taken[1]!).toBe(15);
    expect(piles(first.state)).toEqual([]);
    expect(second.taken).toEqual(first.taken);
    expect(hashState(second.state)).toBe(hashState(first.state));
  });

  it.each(DIFFICULTIES)(
    "is never chosen automatically by a Harvester, while the %s computer opponent can explicitly harvest an observed pile (#912)",
    (difficulty) => {
      const { state, wreck } = field(1, difficulty);
      destroy(state, harvester(state, 1, wreck, 50));
      const pile = piles(state)[0]!;
      // Standing on the pile, the nearest deposit is still a crystal field.
      expect(closestDeposit(state, wreck)!.salvage).toBeUndefined();

      // A Harvester whose field has run out looks for another field, not the pile.
      const worker = harvester(state, 1, wreck, 0);
      worker.order = { type: "harvest", depositId: null };
      step(state);
      expect(worker.order).toMatchObject({ type: "harvest" });
      if (worker.order.type === "harvest")
        expect(worker.order.depositId).not.toBe(pile.id);

      // The opponent issues an explicit legal harvest order for an observed pile (#912).
      worker.order = { type: "idle" };
      while (state.tick % 20 !== 0) step(state);
      const orders = new SkirmishOpponent()
        .commands(state, 1)
        .filter((c) => c.type === "harvest");
      expect(orders.length).toBeGreaterThan(0);
      expect(
        orders.some((c) => c.type === "harvest" && c.depositId === pile.id),
      ).toBe(true);
    },
  );

  it("stays hidden from a player who has not explored it, and cannot be ordered there", () => {
    const { state, wreck } = field(0);
    state.explored[1] = state.explored[1].map(() => 0);
    destroy(state, harvester(state, 0, wreck, 40));
    const pile = piles(state)[0]!;
    expect(observe(state, 0).map.deposits).toContainEqual(pile);
    expect(observe(state, 1).map.deposits.some((d) => d.id === pile.id)).toBe(
      false,
    );

    const redHq = headquarters(state, 1)!;
    const red = harvester(state, 1, redHq, 0);
    red.x = redHq.x;
    red.y = redHq.y + 3 * TILE;
    expect(harvest(state, red, pile.id).ok).toBe(false);

    const { x, y } = {
      x: Math.floor(pile.x / TILE),
      y: Math.floor(pile.y / TILE),
    };
    state.explored[1][y * state.map.width + x] = 1;
    expect(observe(state, 1).map.deposits).toContainEqual(pile);
    expect(harvest(state, red, pile.id).ok).toBe(true);
  });

  it("continues identically after a snapshot taken mid-collection", () => {
    const { state, wreck } = field(0);
    destroy(state, harvester(state, 0, wreck, 60));
    const pile = piles(state)[0]!;
    const collector = harvester(state, 0, wreck, 0);
    expect(harvest(state, collector, pile.id).ok).toBe(true);
    advance(state, 20);
    expect(pile.amount).toBeGreaterThan(0);
    expect(pile.amount).toBeLessThan(60);

    const restored = restore(serialize(state));
    expect(piles(restored)).toEqual(piles(state));
    advance(state, 400);
    advance(restored, 400);
    expect(hashState(restored)).toBe(hashState(state));
  });
  it("never takes an id that a crystal field already uses", () => {
    // Crystal fields number their ids from 1, as entities do. A Survival match
    // starts with fewer entities than Verdant Divide has fields, so the next
    // free entity id is a field's id.
    const state = createGame(2026, DEFAULT_BATTLEFIELD, "survival");
    const fields = state.map.deposits.map((d) => d.id);
    const hq = headquarters(state, 0)!;
    const wreck = nearestWalkable(state, { x: hq.x + 6 * TILE, y: hq.y })!;
    const unit = harvester(state, 0, wreck, 30);
    expect(fields).toContain(state.nextId);
    destroy(state, unit);
    const pile = piles(state)[0]!;
    expect(fields).not.toContain(pile.id);
    expect(state.map.deposits.filter((d) => d.id === pile.id)).toEqual([pile]);
    expect(pile.id).toBeLessThan(state.nextId);
    expect(spawnEntity(state, "soldier", 0, wreck).id).toBeGreaterThan(pile.id);

    const collector = harvester(state, 0, wreck, 0);
    expect(harvest(state, collector, pile.id).ok).toBe(true);
    for (let i = 0; i < 300 && piles(state).length; i++) step(state);
    expect(collector.cargo).toBe(30);
    expect(state.map.deposits.map((d) => d.id)).toEqual(fields);
  });

  it("restores only valid piles: marked true, a positive whole amount, on the map, with an issued unique id", () => {
    const { state, wreck } = field(0);
    destroy(state, harvester(state, 0, wreck, 40));
    const snapshot = serialize(state);
    expect(piles(restore(snapshot))).toEqual(piles(state));

    const fieldId = state.map.deposits.find((d) => !d.salvage)!.id;
    const corrupt = (change: (pile: Record<string, unknown>) => void) => {
      const copy = JSON.parse(snapshot) as GameState;
      change(
        copy.map.deposits.find((d) => d.salvage) as unknown as Record<
          string,
          unknown
        >,
      );
      return () => restore(JSON.stringify(copy));
    };
    for (const change of [
      (p: Record<string, unknown>) => (p.salvage = "yes"),
      (p: Record<string, unknown>) => (p.salvage = false),
      (p: Record<string, unknown>) => (p.amount = -5),
      (p: Record<string, unknown>) => (p.amount = 2.5),
      (p: Record<string, unknown>) => (p.amount = 0),
      (p: Record<string, unknown>) => (p.amount = "40"),
      (p: Record<string, unknown>) => (p.id = state.nextId),
      (p: Record<string, unknown>) => (p.id = fieldId),
      (p: Record<string, unknown>) => (p.x = -1),
      (p: Record<string, unknown>) => (p.y = state.map.height * TILE),
    ])
      expect(corrupt(change)).toThrow("Invalid salvage pile");
  });

  it("does not stall the computer opponent's tower building when a pile lies on its chosen site", () => {
    const { state } = field(1, "hard");
    const hq = headquarters(state, 1)!;
    const enemy = headquarters(state, 0)!;
    const site = chooseTurretSite(state, 1, hq, enemy, [])!;
    expect(site).toBeDefined();

    destroy(state, harvester(state, 1, tileCenter(site.tileX, site.tileY), 25));
    expect(piles(state)).toHaveLength(1);
    expect(siteCheck(state, 1, "turret", site.tileX, site.tileY)).toEqual({
      ok: false,
      reason: "Crystals are in the way.",
    });
    const next = chooseTurretSite(state, 1, hq, enemy, [])!;
    expect(next).toBeDefined();
    expect(next).not.toEqual(site);
    expect(siteCheck(state, 1, "turret", next.tileX, next.tileY).ok).toBe(true);
  });
});

describe("salvage piles on a generated random map (#136, #299)", () => {
  const SEED = 424242;

  /**
   * Destroys a loaded `owner` Harvester through the normal outcome path on
   * `site`, an initial supply site, and returns the pile it leaves there.
   */
  function pileOnSite(state: GameState, owner: PlayerId, site: SupplySite) {
    const unit = harvester(
      state,
      owner,
      tileCenter(site.tileX, site.tileY),
      50,
    );
    destroy(state, unit);
    const pile = piles(state).find(
      (p) =>
        Math.floor(p.x / TILE) === site.tileX &&
        Math.floor(p.y / TILE) === site.tileY,
    );
    expect(pile?.amount).toBe(50);
    return pile!;
  }

  /** The catalogue a fresh match on this seed starts with. */
  const initialCatalogue = () =>
    JSON.stringify(createGame(SEED, "random").map.supplySites);

  for (const owner of [0, 1] as PlayerId[]) {
    const team = owner === 0 ? "blue" : "red";

    it(`a ${team} pile on an initial supply site saves and restores with no current crate`, () => {
      const state = createGame(SEED, "random");
      const region = state.map.supplySites!.region;
      // Each owner uses one of a mirrored pair of sites.
      const site = owner === 0 ? region[0]! : region[region.length - 1]!;
      pileOnSite(state, owner, site);
      expect(state.supplyDrop).toBeNull();

      const restored = restore(serialize(state));
      expect(restored.supplyDrop).toBeNull();
      expect(piles(restored)).toEqual(piles(state));
      expect(hashState(restored)).toBe(hashState(state));
      advance(state, 300);
      advance(restored, 300);
      expect(hashState(restored)).toBe(hashState(state));
      expect(JSON.stringify(state.map.supplySites)).toBe(initialCatalogue());
      expect(JSON.stringify(restored.map.supplySites)).toBe(initialCatalogue());
    });

    it(`a ${team} pile on the current crate's site saves and restores with that crate`, () => {
      const state = createGame(SEED, "random");
      while (!state.supplyDrop || state.tick < state.supplyDrop.landTick + 10)
        step(state);
      const crate = state.supplyDrop!;
      pileOnSite(state, owner, { tileX: crate.tileX, tileY: crate.tileY });
      expect(state.supplyDrop).not.toBeNull();

      const restored = restore(serialize(state));
      expect(restored.supplyDrop).toEqual(state.supplyDrop);
      expect(piles(restored)).toEqual(piles(state));
      expect(hashState(restored)).toBe(hashState(state));
      advance(state, 300);
      advance(restored, 300);
      expect(restored.supplyDrop).toEqual(state.supplyDrop);
      expect(hashState(restored)).toBe(hashState(state));
      expect(JSON.stringify(state.map.supplySites)).toBe(initialCatalogue());
      expect(JSON.stringify(restored.map.supplySites)).toBe(initialCatalogue());
    });
  }

  it("still rejects a catalogue that a real crystal field crowds, or that was edited", () => {
    const state = createGame(SEED, "random");
    const site = state.map.supplySites!.region[0]!;
    const pile = pileOnSite(state, 0, site);
    const snapshot = serialize(state);
    expect(() => restore(snapshot)).not.toThrow();

    // The same deposit without the salvage mark is a crystal field on the
    // site, which the initial catalogue could never have included.
    const field = JSON.parse(snapshot) as GameState;
    delete field.map.deposits.find((d) => d.id === pile.id)!.salvage;
    expect(() => restore(JSON.stringify(field))).toThrow(
      /Invalid battlefield in snapshot/,
    );

    const edited = JSON.parse(snapshot) as GameState;
    edited.map.supplySites!.region[0]!.tileX += 1;
    expect(() => restore(JSON.stringify(edited))).toThrow(
      /Invalid battlefield in snapshot/,
    );
  });
});
