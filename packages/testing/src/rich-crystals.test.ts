import { describe, expect, it } from "vitest";
import {
  BATTLEFIELDS,
  DEPOSIT_YIELD_PERCENT,
  HARVEST_AMOUNT,
  HARVEST_TICKS,
  crystalCreditValue,
  depositTierOf,
  tileCenter,
} from "@bac/content";
import {
  TILE,
  type BattlefieldId,
  type Entity,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import {
  carriedCreditValue,
  createGame,
  hashState,
  headquarters,
  observe,
  restore,
  sellRefund,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
  walkable,
} from "@bac/simulation";
import { exploreAll } from "./explore";

const FIELDS = (Object.keys(BATTLEFIELDS) as BattlefieldId[]).filter(
  (field) => field !== "tidal-reach",
);

function advance(state: GameState, ticks: number): void {
  for (let i = 0; i < ticks; i++) step(state);
}

function emptyMatch(
  field: BattlefieldId = "verdant-divide",
  explore = true,
): GameState {
  const base = createGame(2026, field, "skirmish", "normal");
  const state = explore ? exploreAll(base) : base;
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

function pairForOwner(state: GameState, owner: PlayerId) {
  const standard = state.map.deposits.find(
    (d) => d.id === (owner === 0 ? 1 : 2),
  )!;
  const rich = state.map.deposits.find((d) => d.id === (owner === 0 ? 3 : 4))!;
  return { standard, rich };
}

function spawnHarvesterAt(
  state: GameState,
  owner: PlayerId,
  x: number,
  y: number,
  kind: "harvester" | "heavy-harvester" = "harvester",
): Entity {
  const h = spawnEntity(state, kind, owner, { x, y });
  h.order = { type: "idle" };
  return h;
}

describe("Rich distant crystal fields (#300)", () => {
  it.each(FIELDS)(
    "defines explicit symmetric rich and standard deposit pairs on %s",
    (field) => {
      const state = createGame(2026, field, "skirmish", "normal");
      const { width, height, deposits } = state.map;
      const rich = deposits.filter((d) => depositTierOf(d) === "rich");
      const standard = deposits.filter((d) => depositTierOf(d) === "standard");
      expect(rich.length).toBeGreaterThanOrEqual(2);
      expect(standard.length).toBeGreaterThanOrEqual(2);
      // Home deposits (id 1 & 2) remain standard.
      expect(depositTierOf(deposits.find((d) => d.id === 1)!)).toBe("standard");
      expect(depositTierOf(deposits.find((d) => d.id === 2)!)).toBe("standard");
      // Every deposit pair (0,1), (2,3), ... is mirrored with matching tier and amount.
      for (let i = 0; i < deposits.length; i += 2) {
        const a = deposits[i]!;
        const b = deposits[i + 1]!;
        const at = tileOf(a);
        const bt = tileOf(b);
        expect(bt.tileX).toBe(width - 1 - at.tileX);
        expect(bt.tileY).toBe(height - 1 - at.tileY);
        expect(depositTierOf(a)).toBe(depositTierOf(b));
        expect(a.amount).toBe(b.amount);
      }
    },
  );

  it("computes exact integer credit values for standard and rich crystals", () => {
    expect(DEPOSIT_YIELD_PERCENT).toEqual({ standard: 100, rich: 150 });
    expect(crystalCreditValue(0, "rich")).toBe(0);
    expect(crystalCreditValue(10, "standard")).toBe(10);
    expect(crystalCreditValue(10, "rich")).toBe(15);
    expect(crystalCreditValue(100, "rich")).toBe(150);
    expect(crystalCreditValue(300, "rich")).toBe(450);
  });

  it.each([0, 1] as const)(
    "pays 150 credits for a full rich Harvester load and 450 for a Heavy Harvester load (owner %i)",
    (owner: PlayerId) => {
      const state = emptyMatch("alpine-spring");
      const { rich } = pairForOwner(state, owner);
      const startCredits = state.players[owner].credits;

      const harv = spawnHarvesterAt(state, owner, rich.x, rich.y);
      expect(
        submitCommand(state, {
          type: "harvest",
          playerId: owner,
          tick: state.tick,
          entityIds: [harv.id],
          depositId: rich.id,
        }),
      ).toEqual({ ok: true });

      // Mine full 100-crystal load (10 pickups * HARVEST_TICKS).
      advance(state, (100 / HARVEST_AMOUNT) * HARVEST_TICKS);
      expect(harv.cargo).toBe(100);
      expect(carriedCreditValue(harv)).toBe(150);

      // Wait until delivered to HQ.
      let delivered = false;
      for (let t = 0; t < 400 && !delivered; t++) {
        step(state);
        if (state.players[owner].credits > startCredits) delivered = true;
      }
      expect(delivered).toBe(true);
      expect(state.players[owner].credits - startCredits).toBe(150);
      expect(state.players[owner].gathered).toBe(150);
      expect(harv.cargo).toBe(0);
      expect(carriedCreditValue(harv)).toBe(0);
      const deliveredEvent = state.events.find(
        (e) => e.type === "delivered" && e.entityId === harv.id,
      );
      expect(
        deliveredEvent?.type === "delivered"
          ? deliveredEvent.amount
          : undefined,
      ).toBe(150);

      // Heavy Harvester (300 capacity) delivers 450 credits.
      const hvyState = emptyMatch("alpine-spring");
      const hvyRich = pairForOwner(hvyState, owner).rich;
      const hvyStart = hvyState.players[owner].credits;
      const heavy = spawnHarvesterAt(
        hvyState,
        owner,
        hvyRich.x,
        hvyRich.y,
        "heavy-harvester",
      );
      expect(
        submitCommand(hvyState, {
          type: "harvest",
          playerId: owner,
          tick: hvyState.tick,
          entityIds: [heavy.id],
          depositId: hvyRich.id,
        }),
      ).toEqual({ ok: true });
      advance(hvyState, (300 / HARVEST_AMOUNT) * HARVEST_TICKS);
      expect(heavy.cargo).toBe(300);
      expect(carriedCreditValue(heavy)).toBe(450);

      // Place a finished Refinery right beside the rich deposit to verify Refinery delivery too.
      const dt = tileOf(hvyRich);
      let refPlaced = false;
      for (let dy = -3; dy <= 3 && !refPlaced; dy++) {
        for (let dx = -3; dx <= 3 && !refPlaced; dx++) {
          if (Math.hypot(dx, dy) < 2 || Math.hypot(dx, dy) > 3.5) continue;
          const tx = dt.tileX + dx;
          const ty = dt.tileY + dy;
          if (walkable(hvyState, tx, ty)) {
            const ref = spawnEntity(
              hvyState,
              "refinery",
              owner,
              tileCenter(tx, ty),
            );
            ref.construction = 0;
            refPlaced = true;
          }
        }
      }
      expect(refPlaced).toBe(true);
      let hvyDelivered = false;
      for (let t = 0; t < 200 && !hvyDelivered; t++) {
        step(hvyState);
        if (hvyState.players[owner].credits > hvyStart) hvyDelivered = true;
      }
      expect(hvyDelivered).toBe(true);
      expect(hvyState.players[owner].credits - hvyStart).toBe(450);
    },
  );

  it.each([0, 1] as const)(
    "preserves mined value on mixed loads without repricing when switching fields mid-load (owner %i)",
    (owner: PlayerId) => {
      // Case A: 50 rich (75 cr) then 50 standard (50 cr) -> 125 cr.
      const stateA = emptyMatch("alpine-spring");
      const { standard: stdA, rich: richA } = pairForOwner(stateA, owner);
      const startA = stateA.players[owner].credits;
      const hA = spawnHarvesterAt(stateA, owner, richA.x, richA.y);
      submitCommand(stateA, {
        type: "harvest",
        playerId: owner,
        tick: stateA.tick,
        entityIds: [hA.id],
        depositId: richA.id,
      });
      advance(stateA, 5 * HARVEST_TICKS);
      expect(hA.cargo).toBe(50);
      expect(carriedCreditValue(hA)).toBe(75);

      // Switch mid-load to standard deposit.
      hA.x = stdA.x;
      hA.y = stdA.y;
      submitCommand(stateA, {
        type: "harvest",
        playerId: owner,
        tick: stateA.tick,
        entityIds: [hA.id],
        depositId: stdA.id,
      });
      advance(stateA, 5 * HARVEST_TICKS);
      expect(hA.cargo).toBe(100);
      expect(carriedCreditValue(hA)).toBe(125);
      for (
        let t = 0;
        t < 300 && stateA.players[owner].credits === startA;
        t++
      ) {
        step(stateA);
      }
      expect(stateA.players[owner].credits - startA).toBe(125);

      // Case B: 50 standard (50 cr) then 50 rich (75 cr) -> 125 cr.
      const stateB = emptyMatch("alpine-spring");
      const { standard: stdB, rich: richB } = pairForOwner(stateB, owner);
      const startB = stateB.players[owner].credits;
      const hB = spawnHarvesterAt(stateB, owner, stdB.x, stdB.y);
      submitCommand(stateB, {
        type: "harvest",
        playerId: owner,
        tick: stateB.tick,
        entityIds: [hB.id],
        depositId: stdB.id,
      });
      advance(stateB, 5 * HARVEST_TICKS);
      expect(hB.cargo).toBe(50);
      expect(carriedCreditValue(hB)).toBe(50);

      hB.x = richB.x;
      hB.y = richB.y;
      submitCommand(stateB, {
        type: "harvest",
        playerId: owner,
        tick: stateB.tick,
        entityIds: [hB.id],
        depositId: richB.id,
      });
      advance(stateB, 5 * HARVEST_TICKS);
      expect(hB.cargo).toBe(100);
      expect(carriedCreditValue(hB)).toBe(125);
      for (
        let t = 0;
        t < 400 && stateB.players[owner].credits === startB;
        t++
      ) {
        step(stateB);
      }
      expect(stateB.players[owner].credits - startB).toBe(125);
    },
  );

  it.each([0, 1] as const)(
    "handles rich deposit depletion and partial final loads cleanly (owner %i)",
    (owner: PlayerId) => {
      const state = emptyMatch("alpine-spring");
      const { rich } = pairForOwner(state, owner);
      // Deplete all other deposits so the Harvester delivers its partial final load.
      for (const d of state.map.deposits) {
        d.amount = d.id === rich.id ? 30 : 0;
      }
      const startCredits = state.players[owner].credits;
      const harv = spawnHarvesterAt(state, owner, rich.x, rich.y);
      submitCommand(state, {
        type: "harvest",
        playerId: owner,
        tick: state.tick,
        entityIds: [harv.id],
        depositId: rich.id,
      });
      advance(state, 3 * HARVEST_TICKS);
      expect(rich.amount).toBe(0);
      expect(harv.cargo).toBe(30);
      expect(carriedCreditValue(harv)).toBe(45);

      for (
        let t = 0;
        t < 400 && state.players[owner].credits === startCredits;
        t++
      ) {
        step(state);
      }
      expect(state.players[owner].credits - startCredits).toBe(45);
      expect(harv.cargo).toBe(0);
      expect(carriedCreditValue(harv)).toBe(0);
    },
  );

  it.each([0, 1] as const)(
    "loses carried rich value on Harvester death or sale (owner %i)",
    (owner: PlayerId) => {
      // Death: carried rich value is never credited.
      const deathState = emptyMatch("alpine-spring");
      const { rich } = pairForOwner(deathState, owner);
      const startDeath = deathState.players[owner].credits;
      const doomed = spawnHarvesterAt(deathState, owner, rich.x, rich.y);
      submitCommand(deathState, {
        type: "harvest",
        playerId: owner,
        tick: deathState.tick,
        entityIds: [doomed.id],
        depositId: rich.id,
      });
      advance(deathState, 5 * HARVEST_TICKS);
      expect(carriedCreditValue(doomed)).toBe(75);
      doomed.health = 0;
      step(deathState);
      expect(deathState.entities.some((e) => e.id === doomed.id)).toBe(false);
      expect(deathState.players[owner].credits).toBe(startDeath);

      // Sale near HQ: owner gets only sellRefund, not the carried rich credits.
      const sellState = emptyMatch("alpine-spring");
      const hq = headquarters(sellState, owner)!;
      const startSell = sellState.players[owner].credits;
      const sold = spawnHarvesterAt(sellState, owner, hq.rally.x, hq.rally.y);
      sold.cargo = 60;
      sold.cargoValue = 90;
      const expectedRefund = sellRefund(sold);
      expect(
        submitCommand(sellState, {
          type: "sell",
          playerId: owner,
          tick: sellState.tick,
          entityIds: [sold.id],
        }),
      ).toEqual({ ok: true });
      step(sellState);
      expect(sellState.players[owner].credits - startSell).toBe(expectedRefund);
    },
  );

  it.each([0, 1] as const)(
    "preserves mid-load rich cargo across snapshot restore and handles legacy/corrupt snapshots (owner %i)",
    (owner: PlayerId) => {
      const setup = () => {
        const s = emptyMatch("alpine-spring");
        const { rich } = pairForOwner(s, owner);
        const h = spawnHarvesterAt(s, owner, rich.x, rich.y);
        submitCommand(s, {
          type: "harvest",
          playerId: owner,
          tick: s.tick,
          entityIds: [h.id],
          depositId: rich.id,
        });
        return s;
      };

      const continuous = setup();
      advance(continuous, 400);

      const split = setup();
      advance(split, 5 * HARVEST_TICKS); // mid-load: 50 rich crystals (75 cr)
      const restored = restore(serialize(split));
      advance(restored, 400 - 5 * HARVEST_TICKS);

      expect(hashState(restored)).toBe(hashState(continuous));
      expect(restored.players[owner].credits).toBe(
        continuous.players[owner].credits,
      );

      // Legacy snapshot omitting `deposit.tier` and `entity.cargoValue` restores cleanly.
      const legacy = JSON.parse(serialize(split)) as GameState;
      for (const d of legacy.map.deposits) delete d.tier;
      for (const e of legacy.entities) delete e.cargoValue;
      const restoredLegacy = restore(JSON.stringify(legacy));
      for (const d of restoredLegacy.map.deposits) {
        expect(depositTierOf(d)).toBe("standard");
      }
      const legacyHarv = restoredLegacy.entities.find(
        (e) => e.kind === "harvester",
      )!;
      expect(carriedCreditValue(legacyHarv)).toBe(legacyHarv.cargo);

      // Corrupt deposit tier and out-of-bounds cargoValue are rejected.
      const badTier = JSON.parse(serialize(split));
      badTier.map.deposits[2].tier = "diamond";
      expect(() => restore(JSON.stringify(badTier))).toThrow(
        "Invalid deposit tier in snapshot",
      );

      const badCargoValue = JSON.parse(serialize(split));
      const h = badCargoValue.entities.find(
        (e: Entity) => e.kind === "harvester",
      );
      h.cargoValue = h.cargo * 3;
      expect(() => restore(JSON.stringify(badCargoValue))).toThrow(
        "Unsupported or invalid snapshot",
      );
    },
  );

  it.each([0, 1] as const)(
    "hides unexplored rich deposits behind Fog of War until explored (owner %i)",
    (owner: PlayerId) => {
      const state = emptyMatch("verdant-divide", false);
      const { rich } = pairForOwner(state, owner);
      const before = observe(state, owner);
      expect(before.map.deposits.some((d) => d.id === rich.id)).toBe(false);

      // Move a scout right beside the rich deposit to explore it.
      spawnEntity(state, "soldier", owner, { x: rich.x - TILE, y: rich.y });
      step(state);
      const after = observe(state, owner);
      const seenRich = after.map.deposits.find((d) => d.id === rich.id);
      expect(seenRich).toBeDefined();
      expect(seenRich?.tier).toBe("rich");
    },
  );

  it.each([0, 1] as const)(
    "preserves rich and mixed credit value when a destroyed Harvester drops a salvage pile (owner %i)",
    (owner: PlayerId) => {
      const state = emptyMatch("alpine-spring");
      const hq = headquarters(state, owner)!;
      const startCredits = state.players[owner].credits;

      // Destroy a Harvester carrying a mixed load (50 standard + 50 rich = 125 cr) near HQ.
      const doomed = spawnHarvesterAt(state, owner, hq.rally.x, hq.rally.y);
      doomed.cargo = 100;
      doomed.cargoValue = 125;
      doomed.health = 0;
      step(state);

      const pile = state.map.deposits.find((d) => d.salvage);
      expect(pile).toBeDefined();
      expect(pile?.amount).toBe(100);
      expect(pile?.creditValue).toBe(125);

      // Corrupt salvage creditValue is rejected on restore.
      const bad = JSON.parse(serialize(state));
      const badPile = bad.map.deposits.find(
        (d: { salvage?: boolean }) => d.salvage,
      );
      badPile.creditValue = 999;
      expect(() => restore(JSON.stringify(bad))).toThrow(
        "Invalid salvage credit value in snapshot",
      );

      // A second Harvester collects the entire salvage pile and delivers exact 125 credits.
      const collector = spawnHarvesterAt(state, owner, pile!.x, pile!.y);
      expect(
        submitCommand(state, {
          type: "harvest",
          playerId: owner,
          tick: state.tick,
          entityIds: [collector.id],
          depositId: pile!.id,
        }),
      ).toEqual({ ok: true });

      advance(state, (100 / HARVEST_AMOUNT) * HARVEST_TICKS);
      expect(collector.cargo).toBe(100);
      expect(carriedCreditValue(collector)).toBe(125);

      for (
        let t = 0;
        t < 200 && state.players[owner].credits === startCredits;
        t++
      ) {
        step(state);
      }
      expect(state.players[owner].credits - startCredits).toBe(125);
    },
  );

  it.each([0, 1] as const)(
    "keeps two 1-crystal rich leftover pickups within the save/restore value invariant and continues identically (owner %i)",
    (owner: PlayerId) => {
      const seedState = emptyMatch("alpine-spring");
      const richDeposits = seedState.map.deposits.filter(
        (d) => depositTierOf(d) === "rich",
      );
      expect(richDeposits.length).toBeGreaterThanOrEqual(2);
      const [firstRich, secondRich] = richDeposits;
      for (const d of seedState.map.deposits) {
        d.amount = d.id === firstRich!.id || d.id === secondRich!.id ? 1 : 0;
      }
      const seededHarv = spawnHarvesterAt(
        seedState,
        owner,
        firstRich!.x,
        firstRich!.y,
      );
      // Start from an explicitly accepted snapshot.
      const accepted = restore(serialize(seedState));
      const harv = accepted.entities.find((e) => e.id === seededHarv.id)!;

      // Pickup 1: 1-crystal rich leftover.
      expect(
        submitCommand(accepted, {
          type: "harvest",
          playerId: owner,
          tick: accepted.tick,
          entityIds: [harv.id],
          depositId: firstRich!.id,
        }),
      ).toEqual({ ok: true });
      advance(accepted, HARVEST_TICKS);
      expect(harv.cargo).toBe(1);
      expect(carriedCreditValue(harv)).toBe(1);

      // Pickup 2: reposition to the second 1-crystal rich leftover.
      harv.x = secondRich!.x;
      harv.y = secondRich!.y;
      expect(
        submitCommand(accepted, {
          type: "harvest",
          playerId: owner,
          tick: accepted.tick,
          entityIds: [harv.id],
          depositId: secondRich!.id,
        }),
      ).toEqual({ ok: true });
      advance(accepted, HARVEST_TICKS);
      expect(harv.cargo).toBe(2);
      expect(carriedCreditValue(harv)).toBe(2);
      expect(carriedCreditValue(harv)).toBeLessThanOrEqual(
        crystalCreditValue(harv.cargo, "rich"),
      );

      // Serialize/restore must accept the produced state and continue identically to the live match.
      const restored = restore(serialize(accepted));
      advance(accepted, 250);
      advance(restored, 250);
      expect(hashState(restored)).toBe(hashState(accepted));
      expect(restored.players[owner].credits).toBe(
        accepted.players[owner].credits,
      );
    },
  );

  it.each([0, 1] as const)(
    "conserves value and preserves snapshot bounds on odd partial salvage pickups (owner %i)",
    (owner: PlayerId) => {
      const state = emptyMatch("alpine-spring");
      const hq = headquarters(state, owner)!;

      // Drop a 2-crystal rich salvage pile (creditValue = 3).
      const doomed = spawnHarvesterAt(state, owner, hq.rally.x, hq.rally.y);
      doomed.cargo = 2;
      doomed.cargoValue = 3;
      doomed.health = 0;
      step(state);

      const pile = state.map.deposits.find((d) => d.salvage)!;
      expect(pile.amount).toBe(2);
      expect(pile.creditValue).toBe(3);

      // A Harvester at 99/100 cargo (cargoValue = 148) picks up 1 crystal from the 2-crystal pile.
      const collector = spawnHarvesterAt(state, owner, pile.x, pile.y);
      collector.cargo = 99;
      collector.cargoValue = 148;
      expect(
        submitCommand(state, {
          type: "harvest",
          playerId: owner,
          tick: state.tick,
          entityIds: [collector.id],
          depositId: pile.id,
        }),
      ).toEqual({ ok: true });
      advance(state, HARVEST_TICKS);

      expect(collector.cargo).toBe(100);
      expect(carriedCreditValue(collector)).toBe(150);
      expect(pile.amount).toBe(1);
      expect(pile.creditValue).toBe(1);
      // Total credits conserved (148 + 3 = 150 + 1) and snapshot restores cleanly.
      expect(() => restore(serialize(state))).not.toThrow();
    },
  );
});
