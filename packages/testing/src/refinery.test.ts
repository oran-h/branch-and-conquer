import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  HARVEST_CAPACITY,
  REPAIR_TICKS,
  tileCenter,
} from "@bac/content";
import {
  createGame,
  hashState,
  headquarters,
  observe,
  restore,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type PlayerId, type Point } from "@bac/shared";
import { applyDamage } from "../../simulation/src/entities";
import { ownEverything } from "./territory-helpers";

function setup(owner: PlayerId = 0) {
  const state = createGame();
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
  state.explored[owner].fill(1);
  // These scenarios isolate drop-off/placement rules on legal territory.
  ownEverything(state, owner);
  const hq = headquarters(state, owner)!;
  const deposit = state.map.deposits[owner === 0 ? 2 : 3]!;
  const harvester = spawnEntity(
    state,
    "harvester",
    owner,
    deliveredAt(deposit),
  );
  harvester.order = { type: "harvest", depositId: deposit.id };
  return { state, hq, deposit, harvester };
}

function runToDelivery(
  state: ReturnType<typeof createGame>,
  harvesterId: number,
) {
  for (let i = 0; i < 1200; i++) {
    step(state);
    const delivered = state.events.find(
      (event) => event.type === "delivered" && event.entityId === harvesterId,
    );
    if (delivered) return { to: delivered.to, tick: state.tick };
  }
  throw new Error("Harvester never delivered");
}

function deliveredAt(point: Point) {
  return { x: point.x, y: point.y };
}

describe("Refinery expansion", () => {
  it("blocks Refinery placement beside an enemy-controlled objective deposit and allows selling own Refinery", () => {
    const { state } = setup();
    const island = state.objectives!.find((o) => o.id === "central-island")!;
    island.owner = 0;
    island.progress = 2000;
    expect(siteCheck(state, 0, "refinery", 31, 24).ok).toBe(true);
    island.owner = 1;
    expect(siteCheck(state, 0, "refinery", 31, 24)).toEqual({
      ok: false,
      reason:
        "Build within your headquarters perimeter or a controlled objective zone.",
    });
    const refinery = spawnEntity(state, "refinery", 0, tileCenter(31, 24));
    const sell = {
      type: "sell",
      playerId: 0,
      entityIds: [refinery.id],
      tick: state.tick,
    } as const;
    expect(submitCommand(state, sell).ok).toBe(true);
    expect(refinery.owner).toBe(0);
  });

  it("delivers carried cargo to a Refinery without loading from an enemy-controlled objective deposit", () => {
    const { state, deposit, harvester } = setup();
    const refinery = spawnEntity(state, "refinery", 0, tileCenter(31, 24));
    state.map.deposits = [deposit];
    const island = state.objectives!.find((o) => o.id === "central-island")!;
    island.owner = 1;
    island.progress = 2000;
    harvester.cargo = HARVEST_CAPACITY;
    const crystals = deposit.amount;
    expect(runToDelivery(state, harvester.id).to).toEqual(
      deliveredAt(refinery),
    );
    for (let i = 0; i < 20; i++) step(state);
    expect(island.owner).toBe(1);
    expect(deposit.amount).toBe(crystals);
    expect(harvester.cargo).toBe(0);
    expect(state.players[0].gathered).toBe(HARVEST_CAPACITY);
  });

  it.each([
    { owner: 0, x: 31, y: 24 },
    { owner: 1, x: 40, y: 23 },
  ] as const)(
    "builds by mid-map crystals and shortens the delivery trip for player $owner",
    ({ owner, x, y }) => {
      const { state, hq, harvester } = setup(owner);
      const island = state.objectives!.find((o) => o.id === "central-island")!;
      island.owner = owner;
      island.progress = 2000;
      const credits = state.players[owner].credits;
      const command = {
        type: "build",
        buildingKind: "refinery",
        playerId: owner,
        tick: state.tick,
        tileX: x,
        tileY: y,
      } as const;
      expect(siteCheck(state, owner, "turret", x, y).ok).toBe(true);
      expect(submitCommand(state, command)).toEqual({ ok: true });
      step(state);
      const refinery = state.entities.find(
        (entity) => entity.kind === "refinery",
      )!;
      expect(refinery.construction).toBeGreaterThan(0);
      expect(state.players[owner].credits).toBe(
        credits - DEFINITIONS.refinery.cost,
      );
      const harvestOrder = harvester.order;
      harvester.order = { type: "idle" };
      for (let i = 0; i < DEFINITIONS.refinery.buildTicks; i++) step(state);
      expect(refinery.construction).toBe(0);
      harvester.order = harvestOrder;
      harvester.cargo = HARVEST_CAPACITY;
      const baseline = restore(serialize(state));
      baseline.entities = baseline.entities.filter(
        (entity) => entity.id !== refinery.id,
      );
      const delivery = runToDelivery(state, harvester.id);
      const toHQ = runToDelivery(baseline, harvester.id);
      expect(delivery.to).toEqual(deliveredAt(refinery));
      expect(toHQ.to).toEqual(deliveredAt(hq));
      expect(delivery.tick).toBeLessThan(toHQ.tick);
    },
  );

  it("uses only living friendly depots with completed construction and reachable approaches", () => {
    const { state, hq, harvester } = setup();
    spawnEntity(state, "refinery", 0, tileCenter(35, 24));
    spawnEntity(state, "refinery", 1, tileCenter(32, 23));
    const unfinished = spawnEntity(state, "refinery", 0, tileCenter(31, 24));
    unfinished.construction = 1000;
    for (let y = 22; y <= 26; y++)
      for (let x = 33; x <= 37; x++)
        if (x === 33 || x === 37 || y === 22 || y === 26)
          state.map.terrain[y * state.map.width + x] = 1;
    harvester.cargo = HARVEST_CAPACITY;
    expect(runToDelivery(state, harvester.id).to).toEqual(deliveredAt(hq));
  });

  it("reroutes after destruction with exact cargo accounting and snapshot continuation", () => {
    const { state, hq, harvester } = setup();
    const refinery = spawnEntity(state, "refinery", 0, tileCenter(35, 24));
    const credits = state.players[0].credits;
    harvester.cargo = HARVEST_CAPACITY;
    step(state);
    expect(harvester.order).toMatchObject({
      delivery: { buildingId: refinery.id },
    });
    applyDamage(refinery, refinery.health);
    step(state);
    expect(harvester.order).toMatchObject({ delivery: { buildingId: hq.id } });
    expect(harvester.cargo).toBe(HARVEST_CAPACITY);
    const resumed = restore(serialize(state));
    const delivery = runToDelivery(state, harvester.id);
    expect(delivery.to).toEqual(deliveredAt(hq));
    expect(runToDelivery(resumed, harvester.id)).toEqual(delivery);
    expect(hashState(resumed)).toBe(hashState(state));
    expect(state.players[0].gathered).toBe(HARVEST_CAPACITY);
    expect(state.players[0].credits).toBe(credits + HARVEST_CAPACITY);
    for (let i = 0; i < 20; i++) step(state);
    expect(state.players[0].credits).toBe(credits + HARVEST_CAPACITY);
  });

  it("keeps an existing outpost active after depletion and supports repair and sale at the outpost", () => {
    const { state, hq, deposit, harvester } = setup();
    expect(siteCheck(state, 0, "refinery", 32, 24)).toEqual({
      ok: false,
      reason: "Crystals are in the way.",
    });
    expect(siteCheck(state, 0, "refinery", 32, 27)).toEqual({ ok: true });
    expect(siteCheck(state, 0, "refinery", 32, 28).ok).toBe(false);
    deposit.amount = 0;
    expect(siteCheck(state, 0, "refinery", 32, 27).ok).toBe(false);
    const refinery = spawnEntity(state, "refinery", 0, tileCenter(32, 27));
    applyDamage(refinery, 80);
    expect(
      submitCommand(state, {
        type: "repair",
        playerId: 0,
        buildingId: refinery.id,
        tick: state.tick,
      }),
    ).toEqual({ ok: true });

    // The last partial load can unload while repairs are underway.
    for (const field of state.map.deposits) field.amount = 0;
    harvester.cargo = 40;
    expect(runToDelivery(state, harvester.id).to).toEqual(
      deliveredAt(refinery),
    );
    for (let i = 0; i < REPAIR_TICKS; i++) step(state);
    expect(refinery.health).toBe(DEFINITIONS.refinery.health);

    harvester.x = deposit.x;
    harvester.y = deposit.y;
    harvester.cargo = 40;
    step(state);
    expect(harvester.order).toMatchObject({
      delivery: { buildingId: refinery.id },
    });
    expect(
      submitCommand(state, {
        type: "sell",
        playerId: 0,
        entityIds: [refinery.id],
        tick: state.tick,
      }),
    ).toEqual({ ok: true });
    const credits = state.players[0].credits;
    step(state);
    expect(state.entities.includes(refinery)).toBe(false);
    expect(state.players[0].credits).toBe(
      credits + DEFINITIONS.refinery.cost / 2,
    );
    expect(harvester.cargo).toBe(40);
    expect(runToDelivery(state, harvester.id).to).toEqual(deliveredAt(hq));
  });
});

describe.each([
  { owner: 0, enemy: 1, x: 31, y: 24 },
  { owner: 1, enemy: 0, x: 40, y: 23 },
] as const)(
  "Refinery placement under shroud for player $owner",
  ({ owner, enemy, x, y }) => {
    const command = {
      type: "build",
      buildingKind: "refinery",
      playerId: owner,
      tick: 0,
      tileX: x,
      tileY: y,
    } as const;
    const preview = (state: ReturnType<typeof createGame>) =>
      siteCheck(state, owner, "refinery", x, y);

    it("queues and executes the same build with or without a hidden enemy mine", () => {
      const { state: clean } = setup(owner);
      const { state: mined } = setup(owner);
      const mine = { owner: enemy, tileX: x, tileY: y };
      mined.mines.push(mine);
      const credits = clean.players[owner].credits;
      for (const state of [clean, mined]) {
        expect(observe(state, owner).mines).toEqual([]);
        expect(preview(state)).toEqual({ ok: true });
        expect(preview(observe(state, owner))).toEqual({ ok: true });
        expect(submitCommand(state, command)).toEqual({ ok: true });
        expect(state.players[owner].credits).toBe(credits);
      }
      const restored = restore(serialize(mined));
      expect(restored.mines).toContainEqual(mine);
      for (const state of [clean, mined, restored]) {
        step(state);
        expect(state.players[owner].credits).toBe(
          credits - DEFINITIONS.refinery.cost,
        );
        expect(state.entities).toContainEqual(
          expect.objectContaining({
            kind: "refinery",
            owner,
            ...tileCenter(x, y),
          }),
        );
        expect(state.mines).toEqual([]);
        expect(hashState(state)).toBe(hashState(clean));
      }
    });

    it.each(["soldier", "turret"] as const)(
      "refuses unexplored ground alike with and without a hidden %s",
      (kind) => {
        const { state: clear } = setup(owner);
        const { state: occupied } = setup(owner);
        const blocker = spawnEntity(occupied, kind, enemy, tileCenter(x, y));
        for (const state of [clear, occupied]) {
          state.explored[owner][y * state.map.width + x] = 0;
          expect(
            observe(state, owner).entities.some((e) => e.id === blocker.id),
          ).toBe(false);
          const expected = {
            ok: false,
            reason: "Explore the ground around that site first.",
          };
          expect(preview(state)).toEqual(expected);
          expect(preview(observe(state, owner))).toEqual(expected);
          expect(submitCommand(state, command)).toEqual(expected);
          expect(state.commands).toEqual([]);
          state.explored[owner][y * state.map.width + x] = 1;
        }
        expect(preview(clear)).toEqual({ ok: true });
        expect(
          observe(occupied, owner).entities.some((e) => e.id === blocker.id),
        ).toBe(true);
        expect(preview(occupied).ok).toBe(false);
        expect(submitCommand(occupied, command).ok).toBe(false);
      },
    );

    it("requires a detour through explored ground around the footprint", () => {
      const { state } = setup(owner);
      state.map.terrain.fill(1);
      delete state.map.elevation;
      // The site's crystal field is solid (#288) and stood on one of the
      // tiles opened below: one tile down, it stays near the site but out of
      // the detour, which is what this scenario is about.
      for (const deposit of state.map.deposits)
        if (Math.floor(deposit.y / TILE) === y) deposit.y += TILE;
      const open = (dx: number, dy: number) => {
        state.map.terrain[(y + dy) * state.map.width + x + dx] = 0;
      };
      for (let dx = -1; dx <= 1; dx++) open(dx, 0);
      // Keep the shifted deposit tile ownable so deposit authorization reaches the corridor.
      for (const deposit of state.map.deposits)
        state.map.terrain[
          Math.floor(deposit.y / TILE) * state.map.width +
            Math.floor(deposit.x / TILE)
        ] = 0;
      expect(preview(state)).toEqual({
        ok: false,
        reason: "Leave a walkable route around the site on explored ground.",
      });
      for (let dx = -1; dx <= 1; dx++) open(dx, -1);
      expect(preview(state)).toEqual({ ok: true });
    });

    it("rechecks occupancy at execution without charging or clearing mines on refusal", () => {
      const { state } = setup(owner);
      const mine = { owner: enemy, tileX: x, tileY: y };
      state.mines.push(mine);
      const credits = state.players[owner].credits;
      expect(submitCommand(state, command)).toEqual({ ok: true });
      spawnEntity(state, "turret", enemy, tileCenter(x, y));
      step(state);
      expect(state.players[owner].credits).toBe(credits);
      expect(state.players[owner].nextBuildTick).toBe(0);
      expect(state.mines).toEqual([mine]);
      expect(state.entities.some((entity) => entity.kind === "refinery")).toBe(
        false,
      );
    });
  },
);
