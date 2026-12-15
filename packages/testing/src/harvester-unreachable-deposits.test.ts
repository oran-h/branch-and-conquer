import { describe, expect, it } from "vitest";
import {
  HARVEST_AMOUNT,
  HARVEST_TICKS,
  crystalCreditValue,
  tileCenter,
} from "@bac/content";
import {
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import type { GameState, PlayerId } from "@bac/shared";

function advance(state: GameState, ticks: number) {
  for (let tick = 0; tick < ticks; tick++) step(state);
}

/** Neutral open ground isolates static reachability from the authored maps. */
function openFieldScenario(owner: PlayerId) {
  const state = createGame(42);
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
  state.map.terrain.fill(0);
  state.map.elevation!.fill(0);
  state.map.deposits = [];
  const harvester = spawnEntity(state, "harvester", owner, tileCenter(28, 10));
  return { state, harvester };
}

function collectLastLocalCrystals(
  owner: PlayerId,
  otherLocalAmount = 0,
  fieldId = owner === 0 ? 1 : 2,
) {
  const state = createGame(42, "tidal-reach", "naval");
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
  const field = state.map.deposits.find((deposit) => deposit.id === fieldId)!;
  // Model depleted local supply without changing the island terrain.
  for (const deposit of state.map.deposits)
    if (deposit.x === field.x)
      deposit.amount = deposit.id === field.id ? 40 : otherLocalAmount;
  const harvester = spawnEntity(state, "harvester", owner, {
    x: field.x + (owner === 0 ? 1000 : -1000),
    y: field.y,
  });
  expect(
    submitCommand(state, {
      type: "harvest",
      playerId: owner,
      tick: state.tick,
      entityIds: [harvester.id],
      depositId: field.id,
    }),
  ).toEqual({ ok: true });
  advance(state, Math.ceil(40 / HARVEST_AMOUNT) * HARVEST_TICKS);
  expect(field.amount).toBe(0);
  expect(harvester.cargo).toBe(40);
  return { state, harvester, field };
}

describe("partial cargo when remaining deposits are unreachable (#729)", () => {
  it.each([0, 1] as const)(
    "retains partial cargo without a reachable drop-off and delivers once the route reopens for player %i",
    (owner) => {
      const { state, harvester } = collectLastLocalCrystals(owner);
      const credits = state.players[owner].credits;
      const cx = Math.floor(harvester.x / 1000);
      const cy = Math.floor(harvester.y / 1000);
      const ring: { index: number; terrain: number }[] = [];
      for (let y = cy - 1; y <= cy + 1; y++)
        for (let x = cx - 1; x <= cx + 1; x++)
          if (x !== cx || y !== cy) {
            const index = y * state.map.width + x;
            ring.push({ index, terrain: state.map.terrain[index]! });
            state.map.terrain[index] = 1;
          }
      advance(state, 40);
      expect(harvester.cargo).toBe(40);
      expect(harvester.cargoValue).toBe(40);
      expect(state.players[owner].credits).toBe(credits);
      expect(state.players[owner].gathered).toBe(0);
      // Restore the original approaches, without issuing a replacement order.
      for (const tile of ring) state.map.terrain[tile.index] = tile.terrain;
      for (let tick = 0; tick < 1200 && harvester.cargo > 0; tick++)
        step(state);
      expect(harvester.cargo).toBe(0);
      expect(state.players[owner].credits).toBe(credits + 40);
      expect(state.players[owner].gathered).toBe(40);
      advance(state, 40);
      expect(state.players[owner].credits).toBe(credits + 40);
    },
  );

  it.each([0, 1] as const)(
    "retries a disconnected field after a passage opens for player %i",
    (owner) => {
      const { state, harvester } = openFieldScenario(owner);
      const field = { id: 1, ...tileCenter(32, 10), amount: 1000 };
      state.map.deposits = [field];
      for (let y = 9; y <= 11; y++)
        for (let x = 31; x <= 33; x++)
          if (x !== 32 || y !== 10)
            state.map.terrain[y * state.map.width + x] = 1;
      advance(state, 40);
      expect(harvester.cargo).toBe(0);
      expect(field.amount).toBe(1000);
      state.map.terrain[10 * state.map.width + 31] = 0;
      for (let tick = 0; tick < 200 && harvester.cargo === 0; tick++)
        step(state);
      expect(harvester.cargo).toBeGreaterThan(0);
      expect(field.amount).toBeLessThan(1000);
    },
  );

  for (const kind of ["harvester", "heavy-harvester"] as const)
    it.each([0, 1] as const)(
      `returns the rich partial load at its credit value automatically and manually with a ${kind} for player %i`,
      (owner) => {
        // Heavy Harvesters belong to Skirmish, not the Naval roster.
        const state = createGame(42);
        state.entities = state.entities.filter(
          (unit) => unit.kind === "headquarters",
        );
        state.map.terrain.fill(0);
        state.map.elevation!.fill(0);
        const hq = state.entities.find((unit) => unit.owner === owner)!;
        const side = owner === 0 ? 1 : -1;
        const field = {
          id: 1,
          x: hq.x + side * 4000,
          y: hq.y,
          amount: 40,
          tier: "rich" as const,
        };
        const remote = { id: 2, ...tileCenter(32, 10), amount: 1000 };
        state.map.deposits = [field, remote];
        for (let y = 9; y <= 11; y++)
          for (let x = 31; x <= 33; x++)
            if (x !== 32 || y !== 10)
              state.map.terrain[y * state.map.width + x] = 1;
        const harvester = spawnEntity(state, kind, owner, {
          x: field.x - side * 1000,
          y: field.y,
        });
        expect(
          submitCommand(state, {
            type: "harvest",
            playerId: owner,
            tick: state.tick,
            entityIds: [harvester.id],
            depositId: field.id,
          }),
        ).toEqual({ ok: true });
        advance(state, Math.ceil(40 / HARVEST_AMOUNT) * HARVEST_TICKS);
        expect(field.amount).toBe(0);
        expect(harvester.cargo).toBe(40);
        const value = crystalCreditValue(40, "rich");
        expect(value).toBeGreaterThan(40);
        expect(harvester.cargoValue).toBe(value);
        const credits = state.players[owner].credits;
        const manual = structuredClone(state);
        expect(
          submitCommand(manual, {
            type: "return-cargo",
            playerId: owner,
            tick: manual.tick,
            harvesterId: harvester.id,
          }),
        ).toEqual({ ok: true });
        for (const scenario of [state, manual]) {
          const worker = scenario.entities.find(
            (unit) => unit.id === harvester.id,
          )!;
          for (let tick = 0; tick < 1200 && worker.cargo > 0; tick++)
            step(scenario);
          expect(worker.cargo).toBe(0);
          expect(worker.cargoValue).toBe(0);
          expect(scenario.players[owner].gathered).toBe(value);
          expect(scenario.players[owner].credits).toBe(credits + value);
        }
      },
    );

  it.each([0, 1] as const)(
    "skips a nearer disconnected field in favour of a reachable one for player %i",
    (owner) => {
      const { state, harvester } = openFieldScenario(owner);
      const near = { id: 1, ...tileCenter(32, 10), amount: 1000 };
      const far = { id: 2, ...tileCenter(28, 18), amount: 1000 };
      state.map.deposits = [near, far];
      // A closed ring blocks every approach to the nearer field, while the
      // farther field remains reachable through open ground.
      for (let y = 9; y <= 11; y++)
        for (let x = 31; x <= 33; x++)
          if (x !== 32 || y !== 10)
            state.map.terrain[y * state.map.width + x] = 1;
      step(state);
      expect(harvester.order.type).toBe("harvest");
      if (harvester.order.type !== "harvest")
        throw new Error("Expected harvest order");
      expect(harvester.order.depositId).toBe(far.id);
      for (let tick = 0; tick < 600 && harvester.cargo === 0; tick++)
        step(state);
      expect(harvester.cargo).toBeGreaterThan(0);
      expect(far.amount).toBeLessThan(1000);
      expect(near.amount).toBe(1000);
    },
  );

  it.each([0, 1] as const)(
    "keeps player %i's harvest target through temporary traffic and resumes afterward",
    (owner) => {
      const { state, harvester } = openFieldScenario(owner);
      const field = { id: 1, ...tileCenter(28, 18), amount: 1000 };
      state.map.deposits = [field];
      // A partial load makes an accidental fallback to delivery observable.
      harvester.cargo = 40;
      harvester.cargoValue = 40;
      harvester.order = { type: "harvest", depositId: field.id };
      const enemy = owner === 0 ? 1 : 0;
      const blockers = [-500, 0, 500].map((dx) => {
        const unit = spawnEntity(state, "harvester", enemy, {
          x: harvester.x + dx,
          y: harvester.y + 1000,
        });
        unit.order = { type: "idle" };
        return unit;
      });
      let encounteredTraffic = false;
      for (let tick = 0; tick < 30; tick++) {
        step(state);
        encounteredTraffic ||= harvester.movement!.blockedTicks > 0;
        expect(harvester.order.type).toBe("harvest");
        if (harvester.order.type !== "harvest")
          throw new Error("Expected harvest order");
        expect(harvester.order.depositId).toBe(field.id);
        expect(harvester.order.delivery).toBeUndefined();
      }
      expect(encounteredTraffic).toBe(true);
      expect(harvester.cargo).toBe(40);
      // Move the blocking vehicles aside, leaving the same terrain and target.
      for (const [index, blocker] of blockers.entries())
        expect(
          submitCommand(state, {
            type: "move",
            playerId: enemy,
            tick: state.tick,
            entityIds: [blocker.id],
            destination: tileCenter(38 + index, 10),
          }),
        ).toEqual({ ok: true });
      for (let tick = 0; tick < 600 && harvester.cargo === 40; tick++)
        step(state);
      expect(harvester.cargo).toBeGreaterThan(40);
      expect(field.amount).toBeLessThan(1000);
    },
  );

  it.each([0, 1] as const)(
    "returns player %i's last local crystals even when the other island has resources",
    (owner) => {
      const { state, harvester } = collectLastLocalCrystals(owner);
      const credits = state.players[owner].credits;

      // Controls: delivery is possible, and the existing automatic partial-load
      // return already works when there are no deposits left anywhere.
      const manualReturn = restore(serialize(state));
      const allFieldsEmpty = restore(serialize(state));
      for (const deposit of allFieldsEmpty.map.deposits) deposit.amount = 0;
      expect(
        submitCommand(manualReturn, {
          type: "return-cargo",
          playerId: owner,
          tick: manualReturn.tick,
          harvesterId: harvester.id,
        }),
      ).toEqual({ ok: true });
      for (const control of [manualReturn, allFieldsEmpty]) {
        advance(control, 2400);
        expect(control.players[owner].gathered).toBe(40);
        expect(control.players[owner].credits).toBe(credits + 40);
        expect(
          control.entities.find((entity) => entity.id === harvester.id)!.cargo,
        ).toBe(0);
      }

      // Unreachable deposits across the water must not prevent this delivery.
      advance(state, 2400);
      expect(state.players[owner].gathered).toBe(40);
      expect(state.players[owner].credits).toBe(credits + 40);
      expect(harvester.cargo).toBe(0);
    },
  );

  it.each([0, 1] as const)(
    "continues collecting at another reachable field before delivering for player %i",
    (owner) => {
      const { state, harvester, field } = collectLastLocalCrystals(owner, 9000);
      const next = state.map.deposits.find(
        (deposit) => deposit.x === field.x && deposit.id !== field.id,
      )!;
      step(state);
      expect(harvester.order.type).toBe("harvest");
      if (harvester.order.type !== "harvest")
        throw new Error("Expected harvest order");
      expect(harvester.order.depositId).toBe(next.id);
      expect(harvester.order.delivery).toBeUndefined();
      expect(harvester.cargo).toBe(40);
      expect(state.players[owner].gathered).toBe(0);
      for (
        let tick = 0;
        tick < 2000 && state.players[owner].gathered === 0;
        tick++
      )
        step(state);
      expect(state.players[owner].gathered).toBe(100);
      expect(next.amount).toBeLessThan(9000);
    },
  );

  it.each([0, 1] as const)(
    "finishes a partial-load return identically after saving mid-route for player %i",
    (owner) => {
      const { state, harvester } = collectLastLocalCrystals(
        owner,
        0,
        owner === 0 ? 3 : 4,
      );
      step(state);
      expect(harvester.order.type).toBe("harvest");
      if (harvester.order.type !== "harvest")
        throw new Error("Expected harvest order");
      expect(harvester.order.delivery).toBeDefined();
      expect(harvester.cargo).toBe(40);
      expect(state.players[owner].gathered).toBe(0);
      const resumed = restore(serialize(state));
      expect(resumed).toEqual(state);
      for (let tick = 0; tick < 600; tick++) {
        step(state);
        step(resumed);
        expect(hashState(resumed)).toBe(hashState(state));
      }
      expect(resumed).toEqual(state);
      expect(harvester.cargo).toBe(0);
      expect(state.players[owner].gathered).toBe(40);
    },
  );
});
