import { describe, expect, it } from "vitest";
import {
  CONSTRUCTIBLE_KINDS,
  DEFINITIONS,
  REPAIR_TICKS,
  SELL_REFUND_RATIO,
  repairCost,
  tileCenter,
} from "@bac/content";
import {
  createGame,
  hashState,
  restore,
  sellCheck,
  sellRefund,
  sellSummary,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  type DamageObserver,
} from "@bac/simulation";
import type { EntityKind, GameState, PlayerId } from "@bac/shared";
import { advance } from "./index";
import { exploreAll } from "./explore";

// Blue headquarters (id 1) stands on tile (8, 37); red (id 6) on (63, 10).
const BLUE_HQ = 1;
const RED_HQ = 6;
const SELLABLE_KINDS = (Object.keys(DEFINITIONS) as EntityKind[]).filter(
  (kind) => kind !== "headquarters",
);

/** A battlefield with only the two headquarters, for isolated scenarios. */
function emptyGame(): GameState {
  const s = createGame();
  s.entities = s.entities.filter((e) => e.kind === "headquarters");
  // Selling measures refunds, not scouting.
  return exploreAll(s);
}

const sell = (
  s: GameState,
  entityIds: unknown,
  playerId: PlayerId = 0,
  tick = s.tick,
) => submitCommand(s, { type: "sell", playerId, tick, entityIds });

/** Spawns an idle entity of `kind` on a tile, so it does not wander off. */
function idle(
  s: GameState,
  kind: EntityKind,
  tileX: number,
  tileY: number,
  owner: PlayerId = 0,
) {
  const entity = spawnEntity(s, kind, owner, tileCenter(tileX, tileY));
  entity.order = { type: "idle" };
  return entity;
}

const exists = (s: GameState, id: number) =>
  s.entities.some((e) => e.id === id);

/** The issue's formula, written independently of the implementation. */
const expectedRefund = (
  kind: EntityKind,
  health: number,
  shield = DEFINITIONS[kind].shield,
) => {
  const def = DEFINITIONS[kind];
  return Math.floor(
    (def.cost * (health + shield)) / (2 * (def.health + def.shield)),
  );
};

describe("sell refunds (AC2)", () => {
  it("uses a single 50% tuning constant", () => {
    expect(SELL_REFUND_RATIO).toBe(0.5);
  });

  it("refunds half the price scaled by remaining durability for every sellable kind", () => {
    const s = emptyGame();
    SELLABLE_KINDS.forEach((kind, i) => {
      const e = idle(s, kind, 11 + (i % 3), 39 + Math.floor(i / 3));
      expect(sellRefund(e), `${kind} full`).toBe(
        Math.floor(DEFINITIONS[kind].cost / 2),
      );
      for (const health of [1, Math.floor(e.maxHealth / 3), e.maxHealth - 1]) {
        e.health = health;
        expect(sellRefund(e), `${kind} at ${health}`).toBe(
          expectedRefund(kind, health),
        );
      }
    });
  });

  it("matches the issue's examples: Tank 150/75, Shielded Sentinel 75/39", () => {
    const s = emptyGame();
    const tank = idle(s, "tank", 12, 39);
    expect(sellRefund(tank)).toBe(150);
    tank.health = tank.maxHealth / 2;
    expect(sellRefund(tank)).toBe(75);
    const shielded = idle(s, "shielded-sentinel", 12, 35);
    expect(sellRefund(shielded)).toBe(75);
    shielded.shield = 0;
    expect(sellRefund(shielded)).toBe(39);
  });

  it("credits exactly the refund only when the command runs, removes the entity and leaves no queued command", () => {
    const s = emptyGame();
    const tank = idle(s, "tank", 12, 39);
    tank.health = 225;
    const credits = s.players[0].credits;
    expect(sell(s, [tank.id])).toEqual({ ok: true });
    // Admission reserves nothing: credits move only when the command runs.
    expect(s.players[0].credits).toBe(credits);
    step(s);
    expect(s.players[0].credits).toBe(credits + 75);
    expect(exists(s, tank.id)).toBe(false);
    expect(s.commands).toEqual([]);
  });
});

describe("sell radius (AC3)", () => {
  it("allows a tile exactly 8 tiles from the headquarters and refuses one just outside", () => {
    const s = emptyGame();
    const edge = idle(s, "soldier", 16, 37); // hypot(8, 0) = 8
    const outside = idle(s, "soldier", 16, 38); // hypot(8, 1) > 8
    const diagonalIn = idle(s, "soldier", 13, 43); // hypot(5, 6) < 8
    const diagonalOut = idle(s, "soldier", 14, 43); // hypot(6, 6) > 8
    expect(sellCheck(s, 0, edge.id)).toEqual({ ok: true });
    expect(sellCheck(s, 0, diagonalIn.id)).toEqual({ ok: true });
    const far = {
      ok: false,
      reason:
        "Units can only be sold within your headquarters perimeter or a controlled objective zone.",
    };
    expect(sellCheck(s, 0, outside.id)).toEqual(far);
    expect(sellCheck(s, 0, diagonalOut.id)).toEqual(far);
    // The tile, not the exact position, decides: the last point of tile 16
    // is in range, the first point of tile 17 is not.
    edge.x = 16 * 1000 + 999;
    expect(sellCheck(s, 0, edge.id)).toEqual({ ok: true });
    edge.x = 17 * 1000;
    expect(sellCheck(s, 0, edge.id)).toEqual(far);
    edge.x = 16 * 1000 + 500;

    const before = serialize(s);
    expect(sell(s, [outside.id])).toEqual(far);
    expect(serialize(s)).toBe(before);
    expect(sell(s, [edge.id])).toEqual({ ok: true });
    step(s);
    expect(exists(s, edge.id)).toBe(false);
    expect(exists(s, outside.id)).toBe(true);
  });

  it("summarises only the in-range part of a mixed selection, and explains when none is", () => {
    const s = emptyGame();
    const near = idle(s, "soldier", 12, 39);
    const far = idle(s, "soldier", 19, 37);
    const tank = idle(s, "tank", 12, 35);
    const summary = sellSummary(s, 0, [near.id, far.id, BLUE_HQ, tank.id]);
    expect(summary.ids).toEqual([near.id, tank.id]);
    expect(summary.refund).toBe(45 + 150);
    expect(summary.cargoLost).toBe(0);
    const none = sellSummary(s, 0, [far.id]);
    expect(none.ids).toEqual([]);
    expect(none.refund).toBe(0);
    expect(none.reason).toBe(
      "Units can only be sold within your headquarters perimeter or a controlled objective zone.",
    );
    // The UI submits exactly the summarised ids, and only those are sold.
    const credits = s.players[0].credits;
    expect(sell(s, summary.ids)).toEqual({ ok: true });
    step(s);
    expect(s.players[0].credits).toBe(credits + summary.refund);
    expect(exists(s, far.id)).toBe(true);
    expect(exists(s, near.id) || exists(s, tank.id)).toBe(false);
  });

  it("sells a damaged defender during an attack on the base for its reduced value", () => {
    const s = emptyGame();
    const defender = idle(s, "soldier", 12, 37);
    const raider = idle(s, "tank", 14, 37, 1);
    expect(
      submitCommand(s, {
        type: "attack",
        playerId: 1,
        tick: s.tick,
        entityIds: [raider.id],
        targetId: defender.id,
      }),
    ).toEqual({ ok: true });
    for (let i = 0; i < 200 && defender.health === defender.maxHealth; i++)
      step(s);
    expect(defender.health).toBeLessThan(defender.maxHealth);
    expect(defender.health).toBeGreaterThan(0);
    const refund = sellRefund(defender);
    expect(refund).toBe(expectedRefund("soldier", defender.health));
    expect(refund).toBeLessThan(45);
    const credits = s.players[0].credits;
    expect(sell(s, [defender.id])).toEqual({ ok: true });
    step(s);
    expect(s.players[0].credits).toBe(credits + refund);
    expect(exists(s, defender.id)).toBe(false);
    // The attacker loses its target and stops instead of chasing a ghost.
    expect(raider.order).toEqual({ type: "idle" });
  });
});

describe("sell summary reason (UI explanation)", () => {
  // When nothing is sellable, the reason comes from the first candidate in
  // selection order: an own, living entity that is not the headquarters and
  // not a construction site. Only without candidates does the first reason
  // overall apply.
  it("prefers a far unit's reason over the headquarters ahead of it", () => {
    const s = emptyGame();
    const far = idle(s, "soldier", 19, 37);
    const summary = sellSummary(s, 0, [BLUE_HQ, far.id]);
    expect(summary.ids).toEqual([]);
    expect(summary.refund).toBe(0);
    expect(summary.reason).toBe(
      "Units can only be sold within your headquarters perimeter or a controlled objective zone.",
    );
    // Order among candidates still decides; the HQ is skipped either way.
    expect(sellSummary(s, 0, [far.id, BLUE_HQ]).reason).toBe(
      "Units can only be sold within your headquarters perimeter or a controlled objective zone.",
    );
  });

  it("prefers a repairing building's reason over a construction site ahead of it", () => {
    const s = emptyGame();
    const site = idle(s, "turret", 13, 34);
    site.construction = 100;
    const repairing = idle(s, "turret", 12, 40);
    repairing.health = 100;
    repairing.repair = { remaining: 50, amount: 200 };
    const summary = sellSummary(s, 0, [site.id, repairing.id]);
    expect(summary.ids).toEqual([]);
    expect(summary.reason).toBe("Repair in progress.");
  });

  it("prefers a candidate over enemy, dead and unknown ids ahead of it", () => {
    const s = emptyGame();
    const enemy = idle(s, "soldier", 59, 10, 1);
    const dead = idle(s, "soldier", 13, 40);
    dead.health = 0;
    const far = idle(s, "soldier", 19, 37);
    expect(
      sellSummary(s, 0, [999, enemy.id, dead.id, BLUE_HQ, far.id]).reason,
    ).toBe(
      "Units can only be sold within your headquarters perimeter or a controlled objective zone.",
    );
  });

  it("falls back to the first reason when there is no candidate", () => {
    const s = emptyGame();
    const enemy = idle(s, "soldier", 59, 10, 1);
    const site = idle(s, "turret", 13, 34);
    site.construction = 100;
    expect(sellSummary(s, 0, [BLUE_HQ]).reason).toBe(
      "The headquarters cannot be sold.",
    );
    expect(sellSummary(s, 0, [enemy.id]).reason).toBe(
      "Select your own units or buildings.",
    );
    expect(sellSummary(s, 0, [enemy.id, BLUE_HQ]).reason).toBe(
      "Select your own units or buildings.",
    );
    expect(sellSummary(s, 0, [BLUE_HQ, enemy.id]).reason).toBe(
      "The headquarters cannot be sold.",
    );
    expect(sellSummary(s, 0, [site.id, BLUE_HQ]).reason).toBe(
      "Use Cancel construction while it is being built.",
    );
  });

  it("applies the same priority to the red player", () => {
    const s = emptyGame();
    const far = idle(s, "soldier", 55, 9, 1);
    expect(sellSummary(s, 1, [RED_HQ, far.id]).reason).toBe(
      "Units can only be sold within your headquarters perimeter or a controlled objective zone.",
    );
    expect(sellSummary(s, 1, [RED_HQ]).reason).toBe(
      "The headquarters cannot be sold.",
    );
  });

  it("gives no reason once something is sellable, and admission is unchanged", () => {
    const s = emptyGame();
    const near = idle(s, "soldier", 12, 39);
    const far = idle(s, "soldier", 19, 37);
    const summary = sellSummary(s, 0, [BLUE_HQ, far.id, near.id]);
    expect(summary.ids).toEqual([near.id]);
    expect(summary.reason).toBeUndefined();
    // The submit path still reports the first ineligible id.
    expect(sell(s, [BLUE_HQ, far.id])).toEqual({
      ok: false,
      reason: "The headquarters cannot be sold.",
    });
  });
});

describe("sell admission (AC4, AC6)", () => {
  /** A battlefield with one entity of every ineligible sort. */
  function scenario() {
    const s = emptyGame();
    const own = idle(s, "soldier", 12, 39);
    const other = idle(s, "tank", 12, 35);
    const enemy = idle(s, "soldier", 59, 10, 1);
    const dead = idle(s, "soldier", 13, 40);
    dead.health = 0;
    const site = idle(s, "turret", 13, 34);
    site.construction = 100;
    const repairing = idle(s, "sniper-tower", 14, 40);
    repairing.health = 100;
    repairing.repair = { remaining: 50, amount: 200 };
    const far = idle(s, "soldier", 19, 37);
    return { s, own, other, enemy, dead, site, repairing, far };
  }

  it("rejects each ineligible id with its reason and changes nothing", () => {
    const { s, own, enemy, dead, site, repairing, far } = scenario();
    const notOwn = "Select your own units or buildings.";
    const cases: [unknown, string][] = [
      [999, notOwn],
      [enemy.id, notOwn],
      [dead.id, notOwn],
      [BLUE_HQ, "The headquarters cannot be sold."],
      [RED_HQ, notOwn],
      [site.id, "Use Cancel construction while it is being built."],
      [repairing.id, "Repair in progress."],
      [
        far.id,
        "Units can only be sold within your headquarters perimeter or a controlled objective zone.",
      ],
    ];
    const before = serialize(s);
    for (const [id, reason] of cases) {
      expect(sellCheck(s, 0, id as number), `check ${id}`).toEqual({
        ok: false,
        reason,
      });
      expect(sell(s, [id]), `submit ${id}`).toEqual({ ok: false, reason });
      // One bad id rejects the whole command, even next to a valid one.
      expect(sell(s, [own.id, id]), `mixed ${id}`).toEqual({
        ok: false,
        reason,
      });
    }
    expect(serialize(s)).toBe(before);
    expect(s.commands).toEqual([]);
    expect(sellCheck(s, 0, own.id)).toEqual({ ok: true });
  });

  it("reports the first ineligible id's reason", () => {
    const { s, own, far, site } = scenario();
    expect(sell(s, [own.id, far.id, BLUE_HQ, site.id])).toEqual({
      ok: false,
      reason:
        "Units can only be sold within your headquarters perimeter or a controlled objective zone.",
    });
    expect(sell(s, [own.id, BLUE_HQ, far.id])).toEqual({
      ok: false,
      reason: "The headquarters cannot be sold.",
    });
  });

  it("requires the seller's headquarters", () => {
    const { s, own } = scenario();
    s.entities = s.entities.filter((e) => e.id !== BLUE_HQ);
    expect(sellCheck(s, 0, own.id)).toEqual({
      ok: false,
      reason: "Your headquarters is required.",
    });
    expect(sell(s, [own.id])).toEqual({
      ok: false,
      reason: "Your headquarters is required.",
    });
    expect(s.commands).toEqual([]);
  });

  it("rejects empty, oversized, malformed and duplicated id lists and extra fields", () => {
    const { s, own, other } = scenario();
    const before = serialize(s);
    const ids = Array.from({ length: 201 }, (_, i) => i + 1);
    for (const entityIds of [
      [],
      ids,
      [own.id + 0.5],
      [String(own.id)],
      [Number.NaN],
      [Number.POSITIVE_INFINITY],
      [2 ** 53],
      [null],
      [own.id, own.id],
      [own.id, other.id, own.id],
      own.id,
      String(own.id),
      null,
      { 0: own.id, length: 1 },
    ])
      expect(sell(s, entityIds), JSON.stringify(entityIds)).toMatchObject({
        ok: false,
      });
    expect(
      submitCommand(s, { type: "sell", playerId: 0, tick: s.tick }).ok,
    ).toBe(false);
    expect(
      submitCommand(s, {
        type: "sell",
        playerId: 0,
        tick: s.tick,
        entityIds: [own.id],
        refund: 9999,
      }),
    ).toEqual({ ok: false, reason: "Unknown command or unexpected fields." });
    expect(
      submitCommand(s, {
        type: "sell",
        playerId: 2,
        tick: s.tick,
        entityIds: [own.id],
      }).ok,
    ).toBe(false);
    expect(serialize(s)).toBe(before);
    // Control: the same entities in a well-formed command are accepted.
    expect(sell(s, [own.id, other.id])).toEqual({ ok: true });
  });

  it("accepts a selection of exactly 200 distinct ids when all are sellable", () => {
    const s = emptyGame();
    const ids: number[] = [];
    for (let i = 0; i < 200; i++)
      ids.push(idle(s, "soldier", 11 + (i % 5), 34 + (i % 7)).id);
    expect(sell(s, ids)).toEqual({ ok: true });
  });
});

describe("sell execution (AC6)", () => {
  it("refunds once when the same entity is sold by two queued commands", () => {
    const s = emptyGame();
    const a = idle(s, "soldier", 12, 39);
    const b = idle(s, "tank", 12, 35);
    const credits = s.players[0].credits;
    expect(sell(s, [a.id])).toEqual({ ok: true });
    expect(sell(s, [a.id, b.id])).toEqual({ ok: true });
    expect(sell(s, [b.id], 0, s.tick + 1)).toEqual({ ok: true });
    advance(s, 3);
    expect(s.players[0].credits).toBe(credits + 45 + 150);
    expect(exists(s, a.id) || exists(s, b.id)).toBe(false);
    expect(s.entities.map((e) => e.id)).toEqual([BLUE_HQ, RED_HQ]);
    expect(s.commands).toEqual([]);
  });

  it("refunds once even if a restored snapshot carries a duplicated id list", () => {
    const s = emptyGame();
    const tank = idle(s, "tank", 12, 35);
    expect(sell(s, [tank.id])).toEqual({ ok: true });
    // Snapshots are trusted continuation input and skip admission checks.
    const snapshot = JSON.parse(serialize(s)) as GameState;
    snapshot.commands = [
      {
        type: "sell",
        playerId: 0,
        tick: s.tick,
        entityIds: [tank.id, tank.id],
      },
    ];
    const resumed = restore(JSON.stringify(snapshot));
    const credits = resumed.players[0].credits;
    step(resumed);
    expect(resumed.players[0].credits).toBe(credits + 150);
    expect(exists(resumed, tank.id)).toBe(false);
  });

  it("skips an entity whose ground was lost before the sale ran", () => {
    const s = emptyGame();
    const walker = idle(s, "soldier", 15, 37);
    const stay = idle(s, "soldier", 12, 39);
    expect(sellCheck(s, 0, walker.id)).toEqual({ ok: true });
    expect(
      submitCommand(s, {
        type: "move",
        playerId: 0,
        tick: s.tick,
        entityIds: [walker.id],
        destination: tileCenter(23, 37),
      }),
    ).toEqual({ ok: true });
    const runAt = s.tick + 120;
    expect(sell(s, [walker.id, stay.id], 0, runAt)).toEqual({ ok: true });
    const credits = s.players[0].credits;
    advance(s, runAt - s.tick);
    expect(Math.floor(walker.x / 1000) - 8).toBeGreaterThan(8);
    // Walking outside the HQ perimeter makes the unit ineligible before the sale runs.
    expect(sellCheck(s, 0, walker.id)).toEqual({
      ok: false,
      reason:
        "Units can only be sold within your headquarters perimeter or a controlled objective zone.",
    });
    step(s);
    expect(exists(s, walker.id)).toBe(true);
    expect(exists(s, stay.id)).toBe(false);
    expect(s.players[0].credits).toBe(credits + 45);
  });

  it("skips an entity that was killed before the sale ran", () => {
    const s = emptyGame();
    const victim = idle(s, "soldier", 12, 37);
    // Placed beyond the 4-tile #509 assist radius from victim so survivor stays
    // an uninvolved bystander for the full-health refund check.
    const survivor = idle(s, "tank", 8, 42);
    victim.health = 1;
    const raider = idle(s, "soldier", 14, 37, 1);
    const runAt = s.tick + 40;
    expect(sell(s, [victim.id, survivor.id], 0, runAt)).toEqual({
      ok: true,
    });
    const credits = s.players[0].credits;
    advance(s, runAt - s.tick);
    expect(exists(s, victim.id)).toBe(false);
    expect(s.players[0].lost).toBe(1);
    step(s);
    expect(s.players[0].credits).toBe(credits + 150);
    expect(exists(s, survivor.id)).toBe(false);
    expect(exists(s, raider.id)).toBe(true);
    // Only the combat death counts as a loss; the sale does not.
    expect(s.players[0].lost).toBe(1);
  });

  it("skips a building whose repair started earlier in the same tick", () => {
    const s = emptyGame();
    const turret = idle(s, "turret", 12, 40);
    turret.health = 200;
    const price = repairCost("turret", 200);
    const credits = s.players[0].credits;
    expect(
      submitCommand(s, {
        type: "repair",
        playerId: 0,
        tick: s.tick,
        buildingId: turret.id,
      }),
    ).toEqual({ ok: true });
    expect(sell(s, [turret.id])).toEqual({ ok: true });
    step(s);
    expect(exists(s, turret.id)).toBe(true);
    expect(turret.repair).not.toBeNull();
    expect(s.players[0].credits).toBe(credits - price);
    // While repairing it stays unsellable.
    expect(sell(s, [turret.id])).toEqual({
      ok: false,
      reason: "Repair in progress.",
    });
  });

  it("sells first when the sale was ordered before the repair in the same tick", () => {
    const s = emptyGame();
    const turret = idle(s, "turret", 12, 40);
    turret.health = 200;
    const refund = sellRefund(turret);
    const credits = s.players[0].credits;
    expect(sell(s, [turret.id])).toEqual({ ok: true });
    expect(
      submitCommand(s, {
        type: "repair",
        playerId: 0,
        tick: s.tick,
        buildingId: turret.id,
      }),
    ).toEqual({ ok: true });
    step(s);
    expect(exists(s, turret.id)).toBe(false);
    expect(s.players[0].credits).toBe(credits + refund);
  });

  it("re-checks every id: stale ones are skipped, valid ones are refunded", () => {
    const s = emptyGame();
    const keep = idle(s, "harvester", 11, 39);
    const gone = idle(s, "soldier", 12, 39);
    const site = idle(s, "turret", 13, 34);
    const credits = s.players[0].credits;
    expect(sell(s, [keep.id, gone.id, site.id])).toEqual({ ok: true });
    // Before the command runs: one dies, one gets repaired.
    gone.health = 0;
    site.health = 100;
    site.repair = { remaining: 10, amount: 10 };
    step(s);
    expect(s.players[0].credits).toBe(credits + 110);
    expect(exists(s, keep.id)).toBe(false);
    expect(exists(s, site.id)).toBe(true);
  });
});

describe("selling side effects (AC5)", () => {
  it("is not a loss, adds nothing to gathered, emits no destruction and no damage", () => {
    const s = emptyGame();
    const harvester = idle(s, "harvester", 11, 39);
    harvester.cargo = 60;
    const turret = idle(s, "turret", 12, 41);
    const summary = sellSummary(s, 0, [harvester.id, turret.id]);
    expect(summary).toMatchObject({
      ids: [harvester.id, turret.id],
      refund: 110 + 135,
      cargoLost: 60,
    });
    const { credits, gathered, lost, produced } = s.players[0];
    const hits: unknown[] = [];
    const observer: DamageObserver = { owner: 0, hit: (v) => hits.push(v) };
    expect(sell(s, summary.ids)).toEqual({ ok: true });
    step(s, observer);
    expect(s.players[0]).toMatchObject({
      credits: credits + 110 + 135,
      gathered,
      lost,
      produced,
    });
    expect(hits).toEqual([]);
    expect(s.events.filter((e) => e.type === "destroyed")).toEqual([]);
    expect(s.players[1].lost).toBe(0);
    expect(exists(s, harvester.id) || exists(s, turret.id)).toBe(false);
  });

  it("counts lost cargo only for sellable Harvesters", () => {
    const s = emptyGame();
    const near = idle(s, "harvester", 11, 39);
    near.cargo = 40;
    const far = idle(s, "harvester", 19, 37);
    far.cargo = 90;
    expect(sellSummary(s, 0, [near.id, far.id])).toMatchObject({
      ids: [near.id],
      refund: 110,
      cargoLost: 40,
    });
  });

  it("sends escorts of a sold Harvester back to idle", () => {
    const s = emptyGame();
    const harvester = idle(s, "harvester", 11, 39);
    const guards = [idle(s, "soldier", 12, 39), idle(s, "soldier", 12, 40)];
    expect(
      submitCommand(s, {
        type: "escort",
        playerId: 0,
        tick: s.tick,
        entityIds: guards.map((g) => g.id),
        targetId: harvester.id,
      }),
    ).toEqual({ ok: true });
    step(s);
    for (const guard of guards)
      expect(guard.order).toEqual({ type: "escort", targetId: harvester.id });
    expect(sell(s, [harvester.id])).toEqual({ ok: true });
    step(s);
    for (const guard of guards) expect(guard.order).toEqual({ type: "idle" });
  });

  it("keeps mines a sold Sentinel placed", () => {
    const s = emptyGame();
    const sentinel = idle(s, "soldier", 13, 39);
    expect(
      submitCommand(s, {
        type: "place-mine",
        playerId: 0,
        tick: s.tick,
        sentinelId: sentinel.id,
      }),
    ).toEqual({ ok: true });
    step(s);
    expect(s.mines).toEqual([{ owner: 0, tileX: 13, tileY: 39 }]);
    expect(sell(s, [sentinel.id])).toEqual({ ok: true });
    step(s);
    expect(exists(s, sentinel.id)).toBe(false);
    expect(s.mines).toEqual([{ owner: 0, tileX: 13, tileY: 39 }]);
  });
});

describe("repair then sell never profits (AC7)", () => {
  it("costs at least the value a repair adds, for every missing amount of every building", () => {
    const s = emptyGame();
    for (const kind of CONSTRUCTIBLE_KINDS) {
      const building = idle(s, kind, 12, 40);
      const full = sellRefund(building);
      for (let missing = 1; missing < building.maxHealth; missing++) {
        building.health = building.maxHealth - missing;
        const gain = full - sellRefund(building);
        if (gain > repairCost(kind, missing))
          throw new Error(`${kind} missing ${missing} gains ${gain}`);
      }
      s.entities = s.entities.filter((e) => e !== building);
    }
  });

  it("repairing and then selling ends with no more credits than selling at once", () => {
    const s = emptyGame();
    const turret = idle(s, "turret", 12, 40);
    turret.health = 157;
    const sellNow = restore(serialize(s));
    expect(sell(sellNow, [turret.id])).toEqual({ ok: true });
    step(sellNow);

    expect(
      submitCommand(s, {
        type: "repair",
        playerId: 0,
        tick: s.tick,
        buildingId: turret.id,
      }),
    ).toEqual({ ok: true });
    advance(s, REPAIR_TICKS + 1);
    expect(turret.repair).toBeNull();
    expect(turret.health).toBe(turret.maxHealth);
    expect(sell(s, [turret.id])).toEqual({ ok: true });
    step(s);
    expect(exists(s, turret.id)).toBe(false);
    expect(s.players[0].credits).toBeLessThanOrEqual(
      sellNow.players[0].credits,
    );
  });
});

describe("equal rules and determinism (AC8)", () => {
  it("applies the same rules to the red player around its own headquarters", () => {
    const s = emptyGame();
    const edge = idle(s, "soldier", 55, 10, 1); // hypot(8, 0) = 8
    const outside = idle(s, "soldier", 55, 9, 1); // hypot(8, 1) > 8
    const tank = idle(s, "tank", 60, 12, 1);
    tank.health = 225;
    const blue = idle(s, "soldier", 12, 39);
    expect(sellCheck(s, 1, edge.id)).toEqual({ ok: true });
    expect(sell(s, [outside.id], 1)).toEqual({
      ok: false,
      reason:
        "Units can only be sold within your headquarters perimeter or a controlled objective zone.",
    });
    expect(sell(s, [RED_HQ], 1)).toEqual({
      ok: false,
      reason: "The headquarters cannot be sold.",
    });
    expect(sell(s, [blue.id], 1)).toEqual({
      ok: false,
      reason: "Select your own units or buildings.",
    });
    expect(sell(s, [edge.id], 0)).toEqual({
      ok: false,
      reason: "Select your own units or buildings.",
    });
    const red = s.players[1].credits,
      blueCredits = s.players[0].credits;
    expect(sell(s, [edge.id, tank.id], 1)).toEqual({ ok: true });
    step(s);
    expect(s.players[1].credits).toBe(red + 45 + 75);
    expect(s.players[0].credits).toBe(blueCredits);
    expect(s.players[1].lost).toBe(0);
    expect(exists(s, outside.id) && exists(s, blue.id)).toBe(true);
  });

  it("continues identically after restoring a snapshot with a queued sale", () => {
    const s = createGame(77);
    expect(sell(s, [3, 4], 0, 30)).toEqual({ ok: true });
    advance(s, 10, [1]);
    const resumed = restore(serialize(s));
    expect(resumed.commands.some((c) => c.type === "sell")).toBe(true);
    advance(s, 600, [1]);
    advance(resumed, 600, [1]);
    expect(exists(s, 3) || exists(s, 4)).toBe(false);
    expect(hashState(resumed)).toBe(hashState(s));
  });
});
