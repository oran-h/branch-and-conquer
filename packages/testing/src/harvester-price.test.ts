import { describe, expect, it } from "vitest";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  BASE_PRICE_HARVESTERS,
  DEFINITIONS,
  HARVESTER_PRICE_STEP,
  UPGRADES,
  harvestPrice,
  isHarvester,
} from "@bac/content";
import {
  createGame,
  harvestUnits,
  hashState,
  headquarters,
  productionPrice,
  productionRefund,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import type { GameState, PlayerId, UnitKind } from "@bac/shared";
import { advance } from "./index";
import { exploreAll } from "./explore";

// Issue #278: the first two harvest units (Harvester or Heavy Harvester, alive
// plus queued) cost their base price; each further one costs 100 more. Most
// scenarios below measure the rule through legal commands and credits only, so
// they fail on main with an assertion rather than with a missing symbol.
const HARVESTER = 220;
const HEAVY = 400;
const STEP = 100;
const SOLDIER = 90;
const OWNERS = [0, 1] as const;
/** Blue headquarters stands on tile (8, 37); (13, 37) is open ground. */
const TURRET_SITE = { x: 13, y: 37 };

/**
 * A battlefield where `owner` has exactly the harvest units in `kinds`,
 * parked idle beside its headquarters so nothing earns credits, and a fixed
 * credit balance. Everything else is the normal start.
 */
function field(owner: PlayerId, kinds: UnitKind[], credits = 5000) {
  const state = exploreAll(createGame());
  state.entities = state.entities.filter(
    (e) => !(e.owner === owner && isHarvester(e.kind)),
  );
  const hq = headquarters(state, owner)!;
  const side = owner === 0 ? 1 : -1;
  const workers = kinds.map((kind, i) => {
    const worker = spawnEntity(state, kind, owner, {
      x: hq.x + side * 2500,
      y: hq.y - side * (1500 - i * 700),
    });
    worker.order = { type: "idle" };
    return worker;
  });
  state.players[owner].credits = credits;
  return { state, hq, workers };
}

/** The owner's living harvest units, counted from the state directly. */
const harvestCount = (state: GameState, owner: PlayerId) =>
  state.entities.filter((e) => e.owner === owner && isHarvester(e.kind)).length;

const harvesters = (count: number): UnitKind[] =>
  Array.from({ length: count }, () => "harvester");

function produce(
  state: GameState,
  owner: PlayerId,
  kind: UnitKind,
  tick = state.tick,
) {
  return submitCommand(state, {
    type: "produce",
    playerId: owner,
    tick,
    headquartersId: headquarters(state, owner)!.id,
    kind,
  });
}

function cancel(state: GameState, owner: PlayerId, productionId: number) {
  return submitCommand(state, {
    type: "cancel",
    playerId: owner,
    tick: state.tick,
    headquartersId: headquarters(state, owner)!.id,
    productionId,
  });
}

/** Credits taken by one accepted `produce` order once it is applied. */
function charge(state: GameState, owner: PlayerId, kind: UnitKind): number {
  const before = state.players[owner].credits;
  expect(produce(state, owner, kind)).toEqual({ ok: true });
  step(state);
  return before - state.players[owner].credits;
}

/** Credits returned by cancelling `productionId` on the next tick. */
function refund(state: GameState, owner: PlayerId, productionId: number) {
  const before = state.players[owner].credits;
  expect(cancel(state, owner, productionId)).toEqual({ ok: true });
  step(state);
  return state.players[owner].credits - before;
}

const NOT_ENOUGH = { ok: false, reason: "Not enough credits." };

describe("escalating Harvester price (#278)", () => {
  describe.each(OWNERS)("owner %i", (owner) => {
    it.each([
      [0, HARVESTER],
      [1, HARVESTER],
      [2, HARVESTER + STEP],
      [3, HARVESTER + 2 * STEP],
      [4, HARVESTER + 3 * STEP],
      [5, HARVESTER + 4 * STEP],
    ])(
      "with %i Harvesters owned the next one costs %i and the queue stores it",
      (owned, price) => {
        const { state, hq } = field(owner, harvesters(owned));
        expect(charge(state, owner, "harvester")).toBe(price);
        expect(hq.queue).toHaveLength(1);
        expect(hq.queue[0]!.price).toBe(price);
      },
    );

    it("counts and surcharges the Heavy Harvester by the same step", () => {
      expect(
        charge(field(owner, ["harvester"]).state, owner, "heavy-harvester"),
      ).toBe(HEAVY);
      // One Harvester and one Heavy are two harvest units.
      expect(
        charge(
          field(owner, ["harvester", "heavy-harvester"]).state,
          owner,
          "harvester",
        ),
      ).toBe(HARVESTER + STEP);
      expect(
        charge(
          field(owner, ["harvester", "heavy-harvester"]).state,
          owner,
          "heavy-harvester",
        ),
      ).toBe(HEAVY + STEP);
      expect(
        charge(
          field(owner, [
            "heavy-harvester",
            "heavy-harvester",
            "heavy-harvester",
          ]).state,
          owner,
          "harvester",
        ),
      ).toBe(HARVESTER + 2 * STEP);
    });

    it("counts queued harvest units, including a queued Heavy", () => {
      const { state, hq } = field(owner, ["harvester"]);
      expect(charge(state, owner, "heavy-harvester")).toBe(HEAVY);
      expect(charge(state, owner, "harvester")).toBe(HARVESTER + STEP);
      expect(hq.queue.map((item) => item.price)).toEqual([
        HEAVY,
        HARVESTER + STEP,
      ]);
    });

    it("leaves every other unit at its flat cost however many Harvesters there are", () => {
      const { state, hq } = field(owner, harvesters(5));
      expect(charge(state, owner, "soldier")).toBe(SOLDIER);
      expect(charge(state, owner, "tank")).toBe(DEFINITIONS.tank.cost);
      expect(hq.queue.map((item) => item.price)).toEqual([
        SOLDIER,
        DEFINITIONS.tank.cost,
      ]);
    });

    it("lowers the next price when a harvest unit is destroyed or sold", () => {
      // Control: three owned, nothing lost.
      expect(
        charge(field(owner, harvesters(3)).state, owner, "harvester"),
      ).toBe(HARVESTER + 2 * STEP);

      const killed = field(owner, harvesters(3));
      killed.workers[0]!.health = 0;
      step(killed.state);
      expect(killed.state.entities).not.toContain(killed.workers[0]);
      expect(charge(killed.state, owner, "harvester")).toBe(HARVESTER + STEP);

      const sold = field(owner, harvesters(3));
      expect(
        submitCommand(sold.state, {
          type: "sell",
          playerId: owner,
          tick: sold.state.tick,
          entityIds: [sold.workers[0]!.id],
        }),
      ).toEqual({ ok: true });
      step(sold.state);
      expect(sold.state.entities).not.toContain(sold.workers[0]);
      expect(charge(sold.state, owner, "harvester")).toBe(HARVESTER + STEP);

      // A raid that leaves one Harvester restores the base price.
      const raided = field(owner, harvesters(3));
      raided.workers[0]!.health = 0;
      raided.workers[1]!.health = 0;
      step(raided.state);
      expect(charge(raided.state, owner, "harvester")).toBe(HARVESTER);
    });

    it("prices two Harvester orders in the same tick one after the other", () => {
      const { state, hq } = field(owner, ["harvester"], 1000);
      expect(produce(state, owner, "harvester")).toEqual({ ok: true });
      expect(produce(state, owner, "harvester")).toEqual({ ok: true });
      step(state);
      expect(state.players[owner].credits).toBe(
        1000 - HARVESTER - (HARVESTER + STEP),
      );
      expect(hq.queue.map((item) => item.price)).toEqual([
        HARVESTER,
        HARVESTER + STEP,
      ]);
    });

    it("rejects the second same-tick order when credits cover only the first two base prices", () => {
      const { state, hq } = field(owner, ["harvester"], 2 * HARVESTER + 99);
      expect(produce(state, owner, "harvester")).toEqual({ ok: true });
      // 319 remain after the first reservation, the second costs 320.
      expect(produce(state, owner, "harvester")).toEqual(NOT_ENOUGH);
      step(state);
      expect(hq.queue).toHaveLength(1);
      expect(state.players[owner].credits).toBe(HARVESTER + 99);
    });

    it("reserves the escalated price of pending Harvesters before research", () => {
      const cost = UPGRADES["sentinel-weapons"].cost;
      const research = (state: GameState) =>
        submitCommand(state, {
          type: "research",
          tick: state.tick,
          playerId: owner,
          headquartersId: headquarters(state, owner)!.id,
          upgrade: "sentinel-weapons",
        });
      const short = field(
        owner,
        ["harvester"],
        2 * HARVESTER + STEP + cost - 1,
      );
      expect(produce(short.state, owner, "harvester")).toEqual({ ok: true });
      expect(produce(short.state, owner, "harvester")).toEqual({ ok: true });
      expect(research(short.state)).toEqual(NOT_ENOUGH);

      const exact = field(owner, ["harvester"], 2 * HARVESTER + STEP + cost);
      expect(produce(exact.state, owner, "harvester")).toEqual({ ok: true });
      expect(produce(exact.state, owner, "harvester")).toEqual({ ok: true });
      expect(research(exact.state)).toEqual({ ok: true });
      step(exact.state);
      expect(exact.state.players[owner].credits).toBe(0);

      // Research first: the reservation still prices the Harvesters in order.
      const first = field(
        owner,
        ["harvester"],
        cost + 2 * HARVESTER + STEP - 1,
      );
      expect(research(first.state)).toEqual({ ok: true });
      expect(produce(first.state, owner, "harvester")).toEqual({ ok: true });
      expect(produce(first.state, owner, "harvester")).toEqual(NOT_ENOUGH);
    });

    it("rechecks the price when the order is applied", () => {
      // Accepted at 220 for a later tick; a second Harvester appears before
      // it runs, so the order now costs 320 and the 300 credits do not cover it.
      const { state, hq } = field(owner, ["harvester"], 300);
      expect(produce(state, owner, "harvester", state.tick + 3)).toEqual({
        ok: true,
      });
      const side = owner === 0 ? 1 : -1;
      spawnEntity(state, "harvester", owner, {
        x: hq.x + side * 2500,
        y: hq.y + side * 1500,
      }).order = { type: "idle" };
      advance(state, 5);
      expect(hq.queue).toHaveLength(0);
      expect(state.players[owner].credits).toBe(300);

      // With enough credits the applied order pays the price at apply time.
      const rich = field(owner, ["harvester"], 400);
      expect(
        produce(rich.state, owner, "harvester", rich.state.tick + 3),
      ).toEqual({ ok: true });
      spawnEntity(rich.state, "harvester", owner, {
        x: rich.hq.x + side * 2500,
        y: rich.hq.y + side * 1500,
      }).order = { type: "idle" };
      advance(rich.state, 5);
      expect(rich.hq.queue.map((item) => item.price)).toEqual([
        HARVESTER + STEP,
      ]);
      expect(rich.state.players[owner].credits).toBe(400 - HARVESTER - STEP);
    });
  });

  it("reserves the escalated price of pending Harvesters before a building", () => {
    const turret = DEFINITIONS.turret.cost;
    const build = (state: GameState) =>
      submitCommand(state, {
        type: "build",
        playerId: 0,
        tick: state.tick,
        buildingKind: "turret",
        tileX: TURRET_SITE.x,
        tileY: TURRET_SITE.y,
      });
    const short = field(0, ["harvester"], 2 * HARVESTER + STEP + turret - 1);
    expect(produce(short.state, 0, "harvester")).toEqual({ ok: true });
    expect(produce(short.state, 0, "harvester")).toEqual({ ok: true });
    expect(build(short.state)).toEqual(NOT_ENOUGH);

    const exact = field(0, ["harvester"], 2 * HARVESTER + STEP + turret);
    expect(produce(exact.state, 0, "harvester")).toEqual({ ok: true });
    expect(produce(exact.state, 0, "harvester")).toEqual({ ok: true });
    expect(build(exact.state)).toEqual({ ok: true });
    step(exact.state);
    expect(exact.state.players[0].credits).toBe(0);
  });

  describe("regression: two owned and 220 <= credits < 320", () => {
    it.each(OWNERS.flatMap((owner) => [220, 260, 319].map((c) => [owner, c])))(
      "owner %i with %i credits is refused a third Harvester",
      (owner, credits) => {
        const { state, hq } = field(owner as PlayerId, harvesters(2), credits);
        expect(produce(state, owner as PlayerId, "harvester")).toEqual(
          NOT_ENOUGH,
        );
        step(state);
        expect(hq.queue).toHaveLength(0);
        expect(state.players[owner as PlayerId].credits).toBe(credits);
      },
    );

    it.each(OWNERS)(
      "owner %i: one owned and one queued counts as two",
      (owner) => {
        const { state } = field(owner, ["harvester"], HARVESTER + 319);
        expect(charge(state, owner, "harvester")).toBe(HARVESTER);
        expect(produce(state, owner, "harvester")).toEqual(NOT_ENOUGH);
      },
    );

    it.each(OWNERS)("owner %i: exactly 320 is accepted", (owner) => {
      const { state } = field(owner, harvesters(2), 320);
      expect(charge(state, owner, "harvester")).toBe(320);
      expect(state.players[owner].credits).toBe(0);
    });
  });

  describe("cancelling refunds the stored price", () => {
    /** One owned Harvester plus two queued: prices 220 and 320. */
    function pair(owner: PlayerId) {
      const setup = field(owner, ["harvester"], 1000);
      expect(produce(setup.state, owner, "harvester")).toEqual({ ok: true });
      expect(produce(setup.state, owner, "harvester")).toEqual({ ok: true });
      step(setup.state);
      // The charge is asserted by the same-tick scenario above; each case
      // here checks only the credits a cancel returns.
      const [first, second] = setup.hq.queue;
      return { ...setup, first: first!, second: second! };
    }

    it.each(OWNERS)(
      "owner %i: after the item ahead of it completed",
      (owner) => {
        const { state, hq, second } = pair(owner);
        for (let i = 0; i < 400 && hq.queue.length > 1; i++) step(state);
        expect(hq.queue.map((item) => item.id)).toEqual([second.id]);
        // The finished Harvester makes the next price 320 either way; the
        // waiting item still returns what it was charged.
        const expected = Math.floor(
          ((HARVESTER + STEP) * second.remaining) / second.total,
        );
        expect(refund(state, owner, second.id)).toBe(expected);
        expect(expected).toBeGreaterThan(HARVESTER);
      },
    );

    it.each(OWNERS)("owner %i: after a Harvester died", (owner) => {
      const { state, workers, second } = pair(owner);
      workers[0]!.health = 0;
      step(state);
      expect(state.entities).not.toContain(workers[0]);
      expect(second.remaining).toBe(second.total);
      expect(refund(state, owner, second.id)).toBe(HARVESTER + STEP);
    });

    it.each(OWNERS)("owner %i: after a Harvester was sold", (owner) => {
      const { state, workers, second } = pair(owner);
      expect(
        submitCommand(state, {
          type: "sell",
          playerId: owner,
          tick: state.tick,
          entityIds: [workers[0]!.id],
        }),
      ).toEqual({ ok: true });
      step(state);
      expect(state.entities).not.toContain(workers[0]);
      expect(refund(state, owner, second.id)).toBe(HARVESTER + STEP);
    });

    it.each(OWNERS)(
      "owner %i: after the queue array was reordered",
      (owner) => {
        const { state, hq, first, second } = pair(owner);
        hq.queue.reverse();
        advance(state, 30);
        expect(hq.queue[0]!.id).toBe(second.id);
        const expected = Math.floor(
          ((HARVESTER + STEP) * second.remaining) / second.total,
        );
        expect(second.remaining).toBeLessThan(second.total);
        expect(refund(state, owner, second.id)).toBe(expected);
        // The cheaper order is now first; it had started before the reorder
        // (the queueing tick also runs production) and returns the unbuilt
        // share of its own 220, not of 320.
        expect(hq.queue.map((item) => item.id)).toEqual([first.id]);
        const own = Math.floor((HARVESTER * first.remaining) / first.total);
        expect(first.remaining).toBeLessThan(first.total);
        expect(own).toBeLessThan(
          Math.floor(((HARVESTER + STEP) * first.remaining) / first.total),
        );
        expect(refund(state, owner, first.id)).toBe(own);
      },
    );

    it.each(OWNERS)(
      "owner %i: refunds the unbuilt share of a partly built escalated order",
      (owner) => {
        const { state, hq } = field(owner, harvesters(2), 1000);
        expect(charge(state, owner, "harvester")).toBe(HARVESTER + STEP);
        advance(state, 90);
        const item = hq.queue[0]!;
        expect(item.remaining).toBeGreaterThan(0);
        expect(item.remaining).toBeLessThan(item.total);
        const expected = Math.floor(
          ((HARVESTER + STEP) * item.remaining) / item.total,
        );
        expect(productionRefund(item)).toBe(expected);
        expect(refund(state, owner, item.id)).toBe(expected);
      },
    );

    it("productionRefund reads the stored price, not the definition cost", () => {
      expect(
        productionRefund({
          id: 1,
          kind: "harvester",
          total: 180,
          remaining: 90,
          price: HARVESTER + 2 * STEP,
        }),
      ).toBe(210);
      expect(
        productionRefund({
          id: 2,
          kind: "heavy-harvester",
          total: 300,
          remaining: 300,
          price: HEAVY + STEP,
        }),
      ).toBe(HEAVY + STEP);
    });
  });

  describe("computer opponent", () => {
    it.each(OWNERS)(
      "owner %i: does not order a Harvester it cannot afford at the escalated price",
      (owner) => {
        // The opponent's policy counts Harvesters only, so with one Harvester
        // and one Heavy it still wants a second Harvester, which costs 320.
        const poor = field(owner, ["harvester", "heavy-harvester"], 300);
        const harvesterOrders = (state: GameState) =>
          new SkirmishOpponent()
            .commands(state, owner)
            .filter((c) => c.type === "produce" && c.kind === "harvester");
        expect(poor.state.tick % 20).toBe(0);
        expect(harvesterOrders(poor.state)).toEqual([]);
        const rich = field(owner, ["harvester", "heavy-harvester"], 320);
        expect(harvesterOrders(rich.state)).toHaveLength(1);
      },
    );

    it("still builds exactly two Harvesters per side in an AI match", () => {
      const state = createGame();
      const ai = new SkirmishOpponent();
      const peak = [0, 0];
      const units = (owner: PlayerId) =>
        state.entities.filter((e) => e.owner === owner && isHarvester(e.kind))
          .length +
        headquarters(state, owner)!.queue.filter((p) => isHarvester(p.kind))
          .length;
      const prices = new Set<number | undefined>();
      for (let i = 0; i < 2400 && state.outcome === "playing"; i++) {
        for (const owner of OWNERS)
          for (const command of ai.commands(state, owner))
            submitCommand(state, command);
        step(state);
        for (const owner of OWNERS) {
          peak[owner] = Math.max(peak[owner]!, units(owner));
          for (const item of headquarters(state, owner)?.queue ?? [])
            if (isHarvester(item.kind)) prices.add(item.price);
        }
      }
      expect(peak).toEqual([2, 2]);
      // It never pays the escalated price.
      expect([...prices]).toEqual([HARVESTER]);
    });
  });

  it("restores stored prices and continues identically", () => {
    // Blue has one idle Harvester; red keeps its normal starting Harvester.
    const { state, hq } = field(0, ["harvester"], 1000);
    state.players[1].credits = 1000;
    expect(harvestCount(state, 1)).toBe(1);
    for (const owner of OWNERS) {
      expect(produce(state, owner, "harvester")).toEqual({ ok: true });
      expect(produce(state, owner, "harvester")).toEqual({ ok: true });
    }
    step(state);
    advance(state, 20);
    const saved = restore(serialize(state));
    for (const owner of OWNERS)
      expect(
        headquarters(saved, owner)!.queue.map((item) => item.price),
      ).toEqual([HARVESTER, HARVESTER + STEP]);

    const script = (game: GameState) => {
      for (const owner of OWNERS) {
        const second = headquarters(game, owner)!.queue[1]!;
        expect(cancel(game, owner, second.id)).toEqual({ ok: true });
      }
      advance(game, 1);
      for (const owner of OWNERS)
        expect(produce(game, owner, "heavy-harvester")).toEqual({ ok: true });
      advance(game, 400);
    };
    script(state);
    script(saved);
    expect(hashState(saved)).toBe(hashState(state));
    expect(serialize(saved)).toBe(serialize(state));
    // Cancelling the 320 order brought the count back to two, so the Heavy
    // was priced at 500.
    expect(hq.queue.map((item) => item.price)).toEqual([HEAVY + STEP]);
  });
});

describe("shared price rule API (#278)", () => {
  it("exposes the tunable rule constants", () => {
    expect(BASE_PRICE_HARVESTERS).toBe(2);
    expect(HARVESTER_PRICE_STEP).toBe(STEP);
  });

  it("prices harvest kinds by the number already owned or queued", () => {
    expect([0, 1, 2, 3, 4, 5].map((n) => harvestPrice("harvester", n))).toEqual(
      [220, 220, 320, 420, 520, 620],
    );
    expect([0, 1, 2, 3].map((n) => harvestPrice("heavy-harvester", n))).toEqual(
      [400, 400, 500, 600],
    );
    for (const n of [0, 2, 10])
      expect(harvestPrice("soldier", n)).toBe(DEFINITIONS.soldier.cost);
  });

  it.each(OWNERS)(
    "owner %i: counts living and queued harvest units of that owner only",
    (owner) => {
      const { state } = field(owner, ["harvester", "heavy-harvester"], 5000);
      expect(harvestUnits(state, owner)).toBe(2);
      expect(productionPrice(state, owner, "harvester")).toBe(HARVESTER + STEP);
      expect(productionPrice(state, owner, "harvester", 1)).toBe(
        HARVESTER + 2 * STEP,
      );
      expect(productionPrice(state, owner, "soldier", 3)).toBe(SOLDIER);
      const enemy: PlayerId = owner === 0 ? 1 : 0;
      expect(harvestUnits(state, enemy)).toBe(1);
      expect(charge(state, owner, "soldier")).toBe(SOLDIER);
      expect(produce(state, owner, "harvester")).toEqual({ ok: true });
      step(state);
      expect(harvestUnits(state, owner)).toBe(3);
      expect(productionPrice(state, owner, "heavy-harvester")).toBe(
        HEAVY + 2 * STEP,
      );
    },
  );
});
