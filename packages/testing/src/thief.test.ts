import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  THIEF_STEAL_CAP,
  thiefTake,
  tileCenter,
} from "@bac/content";
import type { BattleEvent, Entity, GameState, PlayerId } from "@bac/shared";
import {
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  validateCommand,
} from "@bac/simulation";
import { battlefield, buildingOn, farTile } from "./building-capture-helpers";
import {
  destinationOf,
  match,
  near,
  openPoint,
  produce,
  setRally,
} from "./category-rally-helpers";
import { OWNERS, capture, field, hqOf, other } from "./engineer-helpers";

// The Thief (#830): an unarmed, one-use infiltrator that walks into a
// completed enemy Refinery and takes 40% of that player's credits (rounded
// down, at most 400), moving them exactly to its own side.

const alive = (state: GameState, unit: Entity) =>
  state.entities.some((e) => e.id === unit.id);

const total = (state: GameState) =>
  state.players[0].credits + state.players[1].credits;

const thefts = (state: GameState) =>
  state.events.filter(
    (e): e is Extract<BattleEvent, { type: "credits-stolen" }> =>
      e.type === "credits-stolen",
  );

/**
 * Steps until `done` holds, at most `limit` ticks, and fails if the bound
 * was hit; returns the ticks used.
 */
function until(state: GameState, done: () => boolean, limit = 600): number {
  let ticks = 0;
  while (!done() && ticks < limit) {
    step(state);
    ticks++;
  }
  expect(done(), `condition not met within ${limit} ticks`).toBe(true);
  return ticks;
}

/**
 * Both headquarters, a completed Refinery of `owner`'s enemy on a far open
 * tile, and `count` idle Thieves of `owner` `distance` tiles west of it,
 * the map explored by both sides. Credits are set explicitly.
 */
function scene(
  owner: PlayerId,
  { count = 1, distance = 8, credits = 1000 } = {},
) {
  const state = battlefield();
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  const tile = farTile(state);
  const victim = other(owner);
  const refinery = buildingOn(state, "refinery", victim, tile);
  const thieves: Entity[] = [];
  for (let i = 0; i < count; i++) {
    const at = openPoint(
      state,
      tile.x - distance,
      tile.y + i,
      thieves.map((t) => ({ x: t.x, y: t.y + 3600 })),
    );
    const thief = spawnEntity(state, "thief", owner, at);
    thief.order = { type: "idle" };
    thieves.push(thief);
  }
  state.players[victim].credits = credits;
  state.players[owner].credits = 0;
  return { state, refinery, thieves, tile, victim };
}

const infiltrate = (
  state: GameState,
  owner: PlayerId,
  units: readonly Entity[],
  refinery: Entity,
) =>
  submitCommand(state, {
    type: "infiltrate",
    playerId: owner,
    tick: state.tick,
    entityIds: units.map((u) => u.id),
    refineryId: refinery.id,
  });

const accepted = (
  state: GameState,
  owner: PlayerId,
  units: readonly Entity[],
  refinery: Entity,
) =>
  validateCommand(state, {
    type: "infiltrate",
    playerId: owner,
    tick: state.tick,
    entityIds: units.map((u) => u.id),
    refineryId: refinery.id,
  }).ok;

/** Places `thief` just beside `refinery`, inside its reach. */
const beside = (thief: Entity, refinery: Entity, dy = 0) => {
  thief.x = refinery.x - DEFINITIONS.refinery.radius - 300;
  thief.y = refinery.y + dy;
};

describe("thiefTake (#830)", () => {
  it("takes 40% rounded down, capped at 400, and nothing from nothing", () => {
    expect(thiefTake(0)).toBe(0);
    expect(thiefTake(-50)).toBe(0);
    expect(thiefTake(1)).toBe(0);
    expect(thiefTake(3)).toBe(1);
    expect(thiefTake(999)).toBe(399);
    expect(thiefTake(1000)).toBe(400);
    expect(thiefTake(600)).toBe(240);
    expect(thiefTake(5000)).toBe(THIEF_STEAL_CAP);
    expect(THIEF_STEAL_CAP).toBe(400);
    for (let c = 0; c <= 3000; c += 7) {
      const take = thiefTake(c);
      expect(Number.isInteger(take)).toBe(true);
      expect(take).toBeLessThanOrEqual(c);
    }
  });
});

describe("training a Thief (#830)", () => {
  it.each(OWNERS)(
    "the headquarters trains one that walks to its rally with a move, never an automatic theft (owner %i)",
    (owner) => {
      const { state, infantry } = match(owner);
      // An enemy Refinery right at the rally point.
      const tileX = Math.floor(infantry.x / 1000),
        tileY = Math.floor(infantry.y / 1000);
      const refinery = buildingOn(state, "refinery", other(owner), {
        x: tileX + (owner === 0 ? 3 : -3),
        y: tileY,
      });
      expect(setRally(state, owner, infantry, "infantry")).toEqual({
        ok: true,
      });
      step(state);
      const enemyCredits = () => state.players[other(owner)].credits;
      const thief = produce(state, owner, "thief");
      expect(DEFINITIONS.thief.producer ?? "headquarters").toBe("headquarters");
      expect(thief.owner).toBe(owner);
      expect(thief.order.type).toBe("move");
      expect(near(destinationOf(thief), infantry)).toBe(true);
      until(state, () => thief.order.type === "idle", 600);
      for (let i = 0; i < 60; i++) step(state);
      expect(alive(state, thief)).toBe(true);
      expect(thief.order.type).toBe("idle");
      expect(thefts(state)).toHaveLength(0);
      expect(alive(state, refinery)).toBe(true);
      expect(enemyCredits()).toBeGreaterThanOrEqual(0);
    },
  );
});

describe("the infiltrate command (#830)", () => {
  it.each(OWNERS)(
    "accepts a visible completed enemy Refinery and sends only the Thieves in the selection (owner %i)",
    (owner) => {
      const { state, refinery, thieves } = scene(owner, { count: 2 });
      const sentinel = spawnEntity(state, "soldier", owner, {
        x: thieves[0]!.x,
        y: thieves[0]!.y - 1500,
      });
      sentinel.order = { type: "idle" };
      expect(accepted(state, owner, thieves, refinery)).toBe(true);
      expect(
        infiltrate(state, owner, [...thieves, sentinel], refinery),
      ).toEqual({ ok: true });
      step(state);
      for (const thief of thieves)
        expect(thief.order).toEqual({
          type: "infiltrate",
          refineryId: refinery.id,
        });
      expect(sentinel.order.type).toBe("idle");
    },
  );

  it.each(OWNERS)(
    "refuses its own Refinery, the headquarters, another building, a building site, fog and a selection without Thieves (owner %i)",
    (owner) => {
      const { state, refinery, thieves, tile } = scene(owner);
      const sentinel = spawnEntity(state, "soldier", owner, {
        x: thieves[0]!.x,
        y: thieves[0]!.y - 1500,
      });
      expect(accepted(state, owner, thieves, refinery)).toBe(true);
      // No Thieves in the selection.
      expect(accepted(state, owner, [sentinel], refinery)).toBe(false);
      expect(accepted(state, owner, [], refinery)).toBe(false);
      // Another player's Thieves.
      expect(accepted(state, other(owner), thieves, refinery)).toBe(false);
      // Its own Refinery.
      const own = buildingOn(state, "refinery", owner, {
        x: tile.x,
        y: tile.y + 4,
      });
      expect(accepted(state, owner, thieves, own)).toBe(false);
      // The enemy headquarters and a non-Refinery building.
      expect(accepted(state, owner, thieves, hqOf(state, other(owner)))).toBe(
        false,
      );
      const turret = buildingOn(state, "turret", other(owner), {
        x: tile.x,
        y: tile.y - 4,
      });
      expect(accepted(state, owner, thieves, turret)).toBe(false);
      // Under construction.
      refinery.construction = 10;
      expect(accepted(state, owner, thieves, refinery)).toBe(false);
      refinery.construction = 0;
      expect(accepted(state, owner, thieves, refinery)).toBe(true);
      // Not visible.
      state.explored[owner].fill(0);
      expect(accepted(state, owner, thieves, refinery)).toBe(false);
      // A refused command leaves the Thief alone.
      expect(infiltrate(state, owner, thieves, refinery).ok).toBe(false);
      step(state);
      expect(thieves[0]!.order.type).toBe("idle");
    },
  );
});

describe("a Thief stealing credits (#830)", () => {
  it.each(
    OWNERS.flatMap((owner) =>
      [1000, 999, 5000, 3].map((credits) => [owner, credits] as const),
    ),
  )(
    "walks to the Refinery and moves exactly thiefTake of the victim's credits (owner %i, %i credits)",
    (owner, credits) => {
      const { state, refinery, thieves, victim } = scene(owner, { credits });
      const thief = thieves[0]!;
      const start = { x: thief.x, y: thief.y };
      const amount = thiefTake(credits);
      expect(infiltrate(state, owner, thieves, refinery)).toEqual({ ok: true });
      let before = total(state);
      let walked = 0;
      const ticks = until(state, () => {
        if (!alive(state, thief)) return true;
        walked = Math.max(
          walked,
          Math.hypot(thief.x - start.x, thief.y - start.y),
        );
        before = total(state);
        return false;
      });
      // It walked there rather than stealing from afar.
      expect(ticks).toBeGreaterThan(10);
      expect(walked).toBeGreaterThan(4000);
      expect(state.players[victim].credits).toBe(credits - amount);
      expect(state.players[owner].credits).toBe(amount);
      expect(total(state)).toBe(before);
      expect(total(state)).toBe(credits);
      expect(state.players[victim].credits).toBeGreaterThanOrEqual(0);
      expect(alive(state, refinery)).toBe(true);
      expect(refinery.owner).toBe(victim);
      const events = thefts(state);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: "credits-stolen",
        amount,
        owner,
        entityId: thief.id,
      });
      expect(
        Math.hypot(events[0]!.to.x - refinery.x, events[0]!.to.y - refinery.y),
      ).toBe(0);
    },
  );

  it.each(OWNERS)(
    "waits beside a Refinery whose owner has no credits, keeping its order, and steals once they have some (owner %i)",
    (owner) => {
      const { state, refinery, thieves, victim } = scene(owner, {
        credits: 0,
      });
      const thief = thieves[0]!;
      infiltrate(state, owner, thieves, refinery);
      const reach = DEFINITIONS.refinery.radius + 1000;
      until(
        state,
        () => Math.hypot(thief.x - refinery.x, thief.y - refinery.y) <= reach,
      );
      for (let i = 0; i < 100; i++) step(state);
      expect(alive(state, thief)).toBe(true);
      expect(thief.order).toEqual({
        type: "infiltrate",
        refineryId: refinery.id,
      });
      expect(state.players[0].credits).toBe(0);
      expect(state.players[1].credits).toBe(0);
      expect(thefts(state)).toHaveLength(0);
      state.players[victim].credits = 750;
      step(state);
      expect(alive(state, thief)).toBe(false);
      expect(state.players[victim].credits).toBe(750 - 300);
      expect(state.players[owner].credits).toBe(300);
    },
  );

  it.each(OWNERS)(
    "two Thieves arriving on one tick steal one after the other, the second from what is left (owner %i)",
    (owner) => {
      const run = () => {
        const { state, refinery, thieves, victim } = scene(owner, {
          count: 2,
          credits: 1000,
        });
        beside(thieves[0]!, refinery, -300);
        beside(thieves[1]!, refinery, 300);
        infiltrate(state, owner, thieves, refinery);
        // The command applies and both, already beside it, act this tick.
        step(state);
        return { state, thieves, victim };
      };
      const { state, thieves, victim } = run();
      expect(thieves.every((t) => !alive(state, t))).toBe(true);
      const events = thefts(state);
      expect(events.map((e) => e.amount)).toEqual([400, 240]);
      expect(events.map((e) => e.entityId)).toEqual(thieves.map((t) => t.id));
      expect(new Set(events.map((e) => e.tick)).size).toBe(1);
      expect(state.players[victim].credits).toBe(360);
      expect(state.players[owner].credits).toBe(640);
      expect(total(state)).toBe(1000);
      // Deterministic: the same set-up gives the same state.
      expect(hashState(run().state)).toBe(hashState(state));
    },
  );
});

describe("a Thief's target checked again on arrival (#830)", () => {
  it.each(OWNERS)(
    "gives up and stays when the Refinery is destroyed on the way (owner %i)",
    (owner) => {
      const { state, refinery, thieves, victim } = scene(owner);
      const thief = thieves[0]!;
      infiltrate(state, owner, thieves, refinery);
      for (let i = 0; i < 10; i++) step(state);
      expect(thief.order.type).toBe("infiltrate");
      state.entities = state.entities.filter((e) => e !== refinery);
      step(state);
      expect(thief.order.type).toBe("idle");
      for (let i = 0; i < 200; i++) step(state);
      expect(alive(state, thief)).toBe(true);
      expect(state.players[victim].credits).toBe(1000);
      expect(state.players[owner].credits).toBe(0);
      expect(thefts(state)).toHaveLength(0);
    },
  );

  it.each(OWNERS)(
    "gives up and stays when its own side captures the Refinery first (owner %i)",
    (owner) => {
      const { state, refinery, thieves, victim, tile } = scene(owner, {
        distance: 10,
      });
      const thief = thieves[0]!;
      const engineer = spawnEntity(
        state,
        "engineer",
        owner,
        tileCenter(tile.x - 3, tile.y),
      );
      engineer.order = { type: "idle" };
      refinery.health = Math.floor(refinery.maxHealth / 2) - 1;
      expect(infiltrate(state, owner, thieves, refinery)).toEqual({ ok: true });
      expect(capture(state, owner, [engineer], refinery)).toEqual({ ok: true });
      until(state, () => refinery.owner === owner);
      // The real capture path, before the Thief got there.
      expect(alive(state, engineer)).toBe(false);
      step(state);
      expect(thief.order.type).toBe("idle");
      for (let i = 0; i < 200; i++) step(state);
      expect(alive(state, thief)).toBe(true);
      expect(state.players[victim].credits).toBe(1000);
      expect(state.players[owner].credits).toBe(0);
      expect(thefts(state)).toHaveLength(0);
    },
  );

  it.each(OWNERS)(
    "gives up when the Refinery is no longer complete (owner %i)",
    (owner) => {
      const { state, refinery, thieves, victim } = scene(owner);
      const thief = thieves[0]!;
      infiltrate(state, owner, thieves, refinery);
      step(state);
      refinery.construction = 10;
      step(state);
      expect(thief.order.type).toBe("idle");
      expect(alive(state, thief)).toBe(true);
      expect(state.players[victim].credits).toBe(1000);
    },
  );

  it.each(OWNERS)(
    "steals nothing when it is killed on the way (owner %i)",
    (owner) => {
      const { state, refinery, thieves, victim, tile } = scene(owner, {
        distance: 12,
      });
      const thief = thieves[0]!;
      // Enemy riflemen guarding the Refinery.
      for (const dy of [-1, 1]) {
        const guard = spawnEntity(
          state,
          "soldier",
          victim,
          tileCenter(tile.x - 3, tile.y + dy),
        );
        guard.order = { type: "idle" };
      }
      infiltrate(state, owner, thieves, refinery);
      until(state, () => !alive(state, thief));
      for (let i = 0; i < 60; i++) step(state);
      expect(thefts(state)).toHaveLength(0);
      expect(state.players[victim].credits).toBe(1000);
      expect(state.players[owner].credits).toBe(0);
    },
  );
});

describe("a Thief in a saved match (#830)", () => {
  it.each(OWNERS)(
    "continues identically from a snapshot taken mid-approach (owner %i)",
    (owner) => {
      const { state, refinery, thieves, victim } = scene(owner, {
        credits: 999,
      });
      const thief = thieves[0]!;
      infiltrate(state, owner, thieves, refinery);
      for (let i = 0; i < 15; i++) step(state);
      expect(alive(state, thief)).toBe(true);
      expect(thief.order.type).toBe("infiltrate");
      const resumed = restore(serialize(state));
      expect(hashState(resumed)).toBe(hashState(state));
      const gone = (s: GameState) => !s.entities.some((e) => e.id === thief.id);
      for (let i = 0; i < 600 && !(gone(state) && gone(resumed)); i++) {
        step(state);
        step(resumed);
        expect(gone(resumed)).toBe(gone(state));
      }
      expect(gone(state) && gone(resumed)).toBe(true);
      for (let i = 0; i < 30; i++) {
        step(state);
        step(resumed);
      }
      expect(hashState(resumed)).toBe(hashState(state));
      for (const s of [state, resumed]) {
        expect(s.players[victim].credits).toBe(999 - 399);
        expect(s.players[owner].credits).toBe(399);
        expect(thefts(s).map((e) => e.amount)).toEqual([399]);
      }
    },
  );
});

describe("the Engineer's capture beside the Thief (#830)", () => {
  it.each(OWNERS)(
    "still captures a weakened enemy building (owner %i)",
    (owner) => {
      const { state, turret, engineers } = field(owner);
      turret.health = Math.floor(turret.maxHealth / 2) - 1;
      expect(capture(state, owner, engineers, turret)).toEqual({ ok: true });
      until(state, () => turret.owner === owner, 400);
      expect(alive(state, engineers[0]!)).toBe(false);
      expect(thefts(state)).toHaveLength(0);
    },
  );

  it.each(OWNERS)(
    "an Engineer cannot be sent to infiltrate, nor a Thief to capture (owner %i)",
    (owner) => {
      const { state, turret, engineers } = field(owner);
      const refinery = buildingOn(state, "refinery", other(owner), {
        x: Math.floor(turret.x / 1000),
        y: Math.floor(turret.y / 1000) + 4,
      });
      expect(accepted(state, owner, engineers, refinery)).toBe(false);
      const thief = spawnEntity(state, "thief", owner, {
        x: engineers[0]!.x,
        y: engineers[0]!.y + 1500,
      });
      expect(
        validateCommand(state, {
          type: "capture",
          playerId: owner,
          tick: state.tick,
          entityIds: [thief.id],
          buildingId: refinery.id,
        }).ok,
      ).toBe(false);
    },
  );
});
