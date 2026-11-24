import { describe, expect, it } from "vitest";
import type { Entity, GameState, PlayerId, UnitKind } from "@bac/shared";
import {
  DEFINITIONS,
  HARVEST_CAPACITY,
  cargoCapacity,
  isHarvester,
  validateDefinitions,
} from "@bac/content";
import {
  createGame,
  hashState,
  headquarters,
  passesThrough,
  restore,
  serialize,
  shotDamage,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { idleHarvesters } from "../../../apps/web/src/input/idle-harvesters";
import { advance } from "./index";
import { exploreAll } from "./explore";

const heavy = DEFINITIONS["heavy-harvester"];

/** Only the two headquarters, plus `kinds` beside `owner`'s headquarters. */
function field(owner: PlayerId, kinds: UnitKind[]) {
  const state = exploreAll(createGame());
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const hq = headquarters(state, owner)!;
  const side = owner === 0 ? 1 : -1;
  const workers = kinds.map((kind, i) =>
    spawnEntity(state, kind, owner, {
      x: hq.x + side * 2500,
      y: hq.y - side * (1500 - i * 700),
    }),
  );
  return { state, hq, workers };
}

function harvest(
  state: GameState,
  owner: PlayerId,
  workers: Entity[],
  depositId: number,
) {
  expect(
    submitCommand(state, {
      type: "harvest",
      entityIds: workers.map((w) => w.id),
      depositId,
      playerId: owner,
      tick: state.tick,
    }).ok,
  ).toBe(true);
}

/** Each owner's own home deposit (short route) and natural expansion (long). */
const HOME = { 0: 1, 1: 2 } as const;

describe("Harvester 3000 Pro Max (Heavy Harvester, #251)", () => {
  it("costs its price at the headquarters and joins after its build time", () => {
    const state = createGame();
    const order = {
      type: "produce",
      kind: "heavy-harvester",
      headquartersId: headquarters(state, 0)!.id,
      playerId: 0,
      tick: state.tick,
    } as const;
    state.players[0].credits = heavy.cost - 1;
    expect(submitCommand(state, order).ok).toBe(false);
    state.players[0].credits = heavy.cost;
    expect(submitCommand(state, order).ok).toBe(true);
    step(state);
    expect(state.players[0].credits).toBe(0);
    advance(state, heavy.buildTicks);
    expect(
      state.entities.filter((e) => e.kind === "heavy-harvester"),
    ).toHaveLength(1);
  });

  it("is a harvesting unit with three loads, heavy armor and less speed", () => {
    expect(isHarvester("heavy-harvester")).toBe(true);
    expect(isHarvester("harvester")).toBe(true);
    expect(isHarvester("tank")).toBe(false);
    expect(cargoCapacity("heavy-harvester")).toBe(3 * HARVEST_CAPACITY);
    expect(cargoCapacity("harvester")).toBe(HARVEST_CAPACITY);
    expect(heavy.armor).toBe("heavy");
    expect(heavy.speed).toBeLessThan(DEFINITIONS.harvester.speed);
    expect(heavy.cost).toBeGreaterThan(DEFINITIONS.harvester.cost);
  });

  it.each([0, 1] as const)(
    "fills at the Harvester's rate and delivers a full load of 300 in one trip, for owner %i",
    (owner) => {
      const { state, workers } = field(owner, ["harvester", "heavy-harvester"]);
      const [light, loaded] = workers as [Entity, Entity];
      harvest(state, owner, [light, loaded], HOME[owner]);
      const deliveries: Record<number, number[]> = {
        [light.id]: [],
        [loaded.id]: [],
      };
      let together = false;
      for (let t = 0; t < 2400; t++) {
        step(state);
        // Both standing at the field, they gain cargo at the same rate.
        if (light.cargo === 50 && loaded.cargo > 0 && loaded.cargo < 300)
          together = true;
        for (const e of state.events)
          if (e.type === "delivered" && e.tick === state.tick - 1)
            deliveries[e.entityId]?.push(e.amount ?? 0);
      }
      expect(together).toBe(true);
      expect(deliveries[light.id]!.length).toBeGreaterThan(0);
      expect(new Set(deliveries[light.id])).toEqual(new Set([100]));
      expect(deliveries[loaded.id]!.length).toBeGreaterThan(0);
      expect(new Set(deliveries[loaded.id])).toEqual(new Set([300]));
    },
  );

  it("halves rifle fire and takes extra from cannons, like a Tank", () => {
    const state = createGame();
    const target = spawnEntity(state, "heavy-harvester", 0, {
      x: 20000,
      y: 20000,
    });
    const rifle = spawnEntity(state, "soldier", 1, { x: 22000, y: 20000 });
    const cannon = spawnEntity(state, "tank", 1, { x: 22000, y: 21000 });
    const tank = spawnEntity(state, "tank", 0, { x: 24000, y: 20000 });
    expect(shotDamage(state, rifle, target)).toBe(
      shotDamage(state, rifle, tank),
    );
    expect(shotDamage(state, cannon, target)).toBe(
      shotDamage(state, cannon, tank),
    );
    expect(shotDamage(state, rifle, target)).toBeLessThan(
      DEFINITIONS.soldier.damage,
    );
  });

  it.each([0, 1] as const)(
    "shares the Harvester rules: return cargo, escort, idle list and unsticking, for owner %i",
    (owner) => {
      const { state, workers } = field(owner, ["heavy-harvester", "harvester"]);
      const [loaded, light] = workers as [Entity, Entity];
      const guard = spawnEntity(state, "soldier", owner, {
        x: loaded.x,
        y: loaded.y + 2000,
      });
      // New harvesting units start on a harvest order; stopped, both count
      // as idle Harvesters for the Idle Harvesters button.
      loaded.order = { type: "idle" };
      light.order = { type: "idle" };
      expect(idleHarvesters(state.entities).map((e) => e.id)).toEqual(
        owner === 0 ? [loaded.id, light.id] : [],
      );
      loaded.cargo = 120;
      expect(
        submitCommand(state, {
          type: "return-cargo",
          harvesterId: loaded.id,
          playerId: owner,
          tick: state.tick,
        }).ok,
      ).toBe(true);
      expect(
        submitCommand(state, {
          type: "escort",
          entityIds: [guard.id],
          targetId: loaded.id,
          playerId: owner,
          tick: state.tick,
        }).ok,
      ).toBe(true);
      expect(passesThrough(loaded, light)).toBe(true);
      expect(passesThrough(light, loaded)).toBe(true);
      expect(passesThrough(loaded, guard)).toBe(false);
    },
  );

  it("refuses cargo on a unit that does not harvest, and loads that are not whole", () => {
    expect(() =>
      validateDefinitions({
        ...DEFINITIONS,
        tank: { ...DEFINITIONS.tank, cargoCapacity: 100 },
      }),
    ).toThrow(/cargoCapacity/);
    expect(() =>
      validateDefinitions({
        ...DEFINITIONS,
        "heavy-harvester": { ...heavy, cargoCapacity: 305 },
      }),
    ).toThrow(/cargoCapacity/);
    expect(() => validateDefinitions(DEFINITIONS)).not.toThrow();
  });

  it("continues identically from a snapshot taken mid-trip", () => {
    const setup = () => {
      const { state, workers } = field(0, ["heavy-harvester"]);
      harvest(state, 0, workers, HOME[0]);
      return state;
    };
    const continuous = setup();
    for (let i = 0; i < 600; i++) step(continuous);
    const resumed = setup();
    for (let i = 0; i < 250; i++) step(resumed);
    const restored = restore(serialize(resumed));
    for (let i = 250; i < 600; i++) step(restored);
    expect(hashState(restored)).toBe(hashState(continuous));
  });
});
