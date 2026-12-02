import { describe, expect, it } from "vitest";
import { DEFINITIONS, POPULATION_LIMIT, tileCenter } from "@bac/content";
import type { GameCommand, GameState, PlayerId } from "@bac/shared";
import {
  createGame,
  headquarters,
  hashState,
  observe,
  restore,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { productionPrice } from "@bac/simulation";
import { applyCommand } from "../../simulation/src/commands/apply-command";
import { canUnload } from "../../simulation/src/systems/passengers";
import { exploreAll } from "./explore";

function ticks(state: GameState, count: number) {
  for (let i = 0; i < count && state.outcome === "playing"; i++) step(state);
}
function scenario(owner: PlayerId = 0) {
  const state = exploreAll(createGame(653, undefined, "naval"));
  state.players[owner].credits = 5000;
  const mirrored = owner === 1;
  const tile = (x: number, y: number) =>
    tileCenter(mirrored ? 71 - x : x, mirrored ? 47 - y : y);
  const boat = spawnEntity(state, "gunboat", owner, tile(19, 24));
  const soldier = state.entities.find(
    (e) => e.owner === owner && e.kind === "soldier",
  )!;
  return { state, boat, soldier, tile, owner };
}

describe("Naval landing parties", () => {
  it.each([0, 1] as const)(
    "continues player %i's active coastal boarding route after a save",
    (owner) => {
      const { state, boat, soldier, tile } = scenario(owner);
      Object.assign(soldier, tile(10, 24));
      expect(
        submitCommand(state, {
          type: "board",
          playerId: owner,
          tick: state.tick,
          entityIds: [soldier.id],
          transportId: boat.id,
        }).ok,
      ).toBe(true);
      ticks(state, 12);
      expect(soldier.order.type).toBe("board-transport");
      expect(soldier.movement!.path.length).toBeGreaterThan(0);
      const continued = restore(serialize(state));
      // Long enough to board: the straight route (#288) meets a unit of the
      // starting army on the way and replans around it, boarding at about
      // tick 184 rather than within 160.
      ticks(state, 240);
      ticks(continued, 240);
      expect(hashState(continued)).toBe(hashState(state));
      expect(boat.passengers?.map((unit) => unit.id)).toContain(soldier.id);
    },
  );

  it("keeps four seats/population stable and counts a sunk offshore crew exactly once", () => {
    const { state, boat } = scenario();
    const crew = state.entities.filter(
      (e) => e.owner === 0 && e.kind === "soldier",
    );
    crew.push(spawnEntity(state, "soldier", 0, tileCenter(17, 27)));
    const fifth = spawnEntity(state, "soldier", 0, tileCenter(18, 28));
    expect(
      submitCommand(state, {
        type: "board",
        playerId: 0,
        tick: 0,
        entityIds: crew.map((e) => e.id),
        transportId: boat.id,
      }).ok,
    ).toBe(true);
    ticks(state, 240);
    expect(boat.passengers).toHaveLength(4);
    const fieldUnits = () =>
      state.entities.filter(
        (e) => e.owner === 0 && DEFINITIONS[e.kind].category === "unit",
      ).length;
    for (let n = fieldUnits() + 4; n < POPULATION_LIMIT; n++)
      spawnEntity(state, "soldier", 0, tileCenter(6, 17));
    expect(fieldUnits()).toBeLessThan(POPULATION_LIMIT);
    expect(
      submitCommand(state, {
        type: "produce",
        playerId: 0,
        tick: state.tick,
        headquartersId: headquarters(state, 0)!.id,
        kind: "soldier",
      }).ok,
    ).toBe(false);
    const before = serialize(state);
    expect(
      submitCommand(state, {
        type: "board",
        playerId: 0,
        tick: state.tick,
        entityIds: [fifth.id],
        transportId: boat.id,
      }).ok,
    ).toBe(false);
    expect(serialize(state)).toBe(before);
    expect(
      restore(serialize(state)).entities.find((e) => e.id === boat.id)
        ?.passengers,
    ).toHaveLength(4);
    boat.x = 25_500;
    boat.y = 24_500;
    const lost = state.players[0].lost;
    boat.health = 0;
    ticks(state, 1);
    expect(state.players[0].lost).toBe(lost + 5);
    expect(
      submitCommand(state, {
        type: "produce",
        playerId: 0,
        tick: state.tick,
        headquartersId: headquarters(state, 0)!.id,
        kind: "soldier",
      }).ok,
    ).toBe(true);
    ticks(state, 20);
    expect(state.players[0].lost).toBe(lost + 5);
    expect(state.entities.some((e) => crew.some((p) => p.id === e.id))).toBe(
      false,
    );
  });

  it("does not unload across a solid coastal barrier to nearby land", () => {
    const { state, boat, soldier } = scenario();
    expect(
      submitCommand(state, {
        type: "board",
        playerId: 0,
        tick: 0,
        entityIds: [soldier.id],
        transportId: boat.id,
      }).ok,
    ).toBe(true);
    ticks(state, 160);
    boat.x = 31_500;
    boat.y = 24_500;
    for (const y of [23, 24, 25])
      state.map.terrain[y * state.map.width + 32] = 1;
    expect(canUnload(state, boat)).toBe(false);
    const before = serialize(state);
    expect(
      submitCommand(state, {
        type: "unload",
        playerId: 0,
        tick: state.tick,
        entityIds: [boat.id],
      }).ok,
    ).toBe(false);
    expect(serialize(state)).toBe(before);
  });

  it("shares Harvester price reservations across HQ and Port queues and continues a paid island job", () => {
    const { state } = scenario();
    const port = spawnEntity(state, "port", 0, tileCenter(18, 20));
    const hq = headquarters(state, 0)!;
    const first = productionPrice(state, 0, "harvester");
    const second = productionPrice(state, 0, "harvester", 1);
    state.players[0].credits = first + second - 1;
    const produce = {
      type: "produce",
      playerId: 0,
      tick: state.tick,
      kind: "harvester",
      headquartersId: hq.id,
    } as const;
    expect(submitCommand(state, produce).ok).toBe(true);
    const reserved = serialize(state);
    expect(
      submitCommand(state, { ...produce, headquartersId: port.id }).ok,
    ).toBe(false);
    expect(serialize(state)).toBe(reserved);
    state.commands = [];
    state.players[0].credits = 5000;
    expect(
      submitCommand(state, { ...produce, headquartersId: port.id }).ok,
    ).toBe(true);
    ticks(state, 1);
    expect(port.queue[0]?.kind).toBe("harvester");
    const copy = restore(serialize(state));
    ticks(state, 250);
    ticks(copy, 250);
    expect(hashState(copy)).toBe(hashState(state));
    const ordinary = createGame();
    const regularPort = spawnEntity(ordinary, "port", 0, tileCenter(30, 20));
    expect(
      submitCommand(ordinary, { ...produce, headquartersId: regularPort.id })
        .ok,
    ).toBe(false);
    const foreign = spawnEntity(state, "port", 1, tileCenter(53, 27));
    expect(
      submitCommand(state, {
        ...produce,
        tick: state.tick,
        headquartersId: foreign.id,
      }).ok,
    ).toBe(false);
  });
  it.each([0, 1] as const)(
    "takes player %i from a home beach to island income and continues a laden save",
    (owner) => {
      const { state, boat, soldier, tile } = scenario(owner);
      expect(
        submitCommand(state, {
          type: "board",
          playerId: owner,
          tick: state.tick,
          entityIds: [soldier.id],
          transportId: boat.id,
        }),
      ).toEqual({ ok: true });
      ticks(state, 160);
      expect(boat.passengers?.map((e) => e.id)).toContain(soldier.id);
      expect(state.entities.some((e) => e.id === soldier.id)).toBe(false);
      const continued = restore(serialize(state));
      const sail = {
        type: "move",
        playerId: owner,
        tick: state.tick,
        entityIds: [boat.id],
        destination: tile(31, 24),
      } as const;
      expect(submitCommand(state, sail).ok).toBe(true);
      expect(submitCommand(continued, sail).ok).toBe(true);
      ticks(state, 230);
      ticks(continued, 230);
      expect(hashState(continued)).toBe(hashState(state));
      expect(canUnload(state, boat)).toBe(true);
      expect(
        submitCommand(state, {
          type: "unload",
          playerId: owner,
          tick: state.tick,
          entityIds: [boat.id],
        }).ok,
      ).toBe(true);
      ticks(state, 1);
      expect(boat.passengers).toBeUndefined();
      expect(state.entities.find((e) => e.id === soldier.id)).toBe(soldier);
      expect(
        submitCommand(state, {
          type: "move",
          playerId: owner,
          tick: state.tick,
          entityIds: [soldier.id],
          destination: tile(34, 24),
        }).ok,
      ).toBe(true);
      ticks(state, 110);
      const site =
        owner === 0 ? { tileX: 32, tileY: 24 } : { tileX: 39, tileY: 23 };
      expect(siteCheck(state, owner, "port", site.tileX, site.tileY)).toEqual({
        ok: true,
      });
      expect(
        submitCommand(state, {
          type: "build",
          playerId: owner,
          tick: state.tick,
          buildingKind: "port",
          ...site,
        }).ok,
      ).toBe(true);
      ticks(state, DEFINITIONS.port.buildTicks + 1);
      const port = state.entities.find(
        (e) => e.owner === owner && e.kind === "port",
      )!;
      expect(port.construction).toBe(0);
      expect(
        submitCommand(state, {
          type: "produce",
          playerId: owner,
          tick: state.tick,
          headquartersId: port.id,
          kind: "harvester",
        }).ok,
      ).toBe(true);
      ticks(state, DEFINITIONS.harvester.buildTicks + 1);
      const worker = state.entities
        .filter((e) => e.owner === owner && e.kind === "harvester")
        .at(-1)!;
      expect(worker.x).toBeGreaterThan(30_000);
      expect(worker.x).toBeLessThan(41_000);
      const deposit = state.map.deposits.find(
        (d) => d.id === (owner === 0 ? 5 : 6),
      )!;
      const before = state.players[owner].gathered;
      expect(
        submitCommand(state, {
          type: "harvest",
          playerId: owner,
          tick: state.tick,
          entityIds: [worker.id],
          depositId: deposit.id,
        }).ok,
      ).toBe(true);
      const saved = restore(serialize(state));
      let islandIncome = 0;
      for (let i = 0; i < 600; i++) {
        ticks(state, 1);
        for (const event of state.events)
          if (
            event.tick === state.tick - 1 &&
            event.type === "delivered" &&
            event.entityId === worker.id &&
            event.receiverKind === "port"
          )
            islandIncome += event.amount ?? 0;
      }
      ticks(saved, 600);
      expect(hashState(saved)).toBe(hashState(state));
      expect(state.players[owner].gathered).toBeGreaterThan(before);
      expect(islandIncome).toBeGreaterThan(0);
    },
  );

  it("refuses enemy boarding, offshore unloading, and mode-forged passengers without mutating state", () => {
    const { state, boat, soldier } = scenario();
    const otherBoat = spawnEntity(state, "gunboat", 1, tileCenter(52, 24));
    const before = serialize(state);
    const board = {
      type: "board",
      playerId: 0,
      tick: state.tick,
      entityIds: [soldier.id],
      transportId: otherBoat.id,
    } satisfies GameCommand;
    expect(submitCommand(state, board).ok).toBe(false);
    applyCommand(state, board);
    expect(serialize(state)).toBe(before);
    expect(submitCommand(state, { ...board, transportId: boat.id }).ok).toBe(
      true,
    );
    ticks(state, 160);
    boat.x = 25_500;
    boat.y = 24_500;
    const laden = serialize(state);
    const unload = {
      type: "unload",
      playerId: 0,
      tick: state.tick,
      entityIds: [boat.id],
    } satisfies GameCommand;
    expect(submitCommand(state, unload).ok).toBe(false);
    applyCommand(state, unload);
    expect(serialize(state)).toBe(laden);
    const skirmish = createGame();
    const fake = spawnEntity(skirmish, "gunboat", 0, tileCenter(30, 20));
    fake.passengers = boat.passengers;
    skirmish.entities = skirmish.entities.filter(
      (e) => !fake.passengers?.some((p) => p.id === e.id),
    );
    expect(() => restore(serialize(skirmish))).toThrow();
    const redView = observe(state, 1).entities.find((e) => e.id === boat.id);
    expect(redView).toBeDefined();
    expect(redView?.passengers).toBeUndefined();
  });
});
