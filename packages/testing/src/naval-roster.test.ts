import { describe, expect, it } from "vitest";
import { DEFINITIONS, availableInMode, tileCenter } from "@bac/content";
import { NavalOpponent } from "@bac/computer-ai";
import { type GameCommand, type GameState } from "@bac/shared";
import {
  canStand,
  createGame,
  hashState,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { shipOrders } from "../../computer-ai/src/navy";

function advance(state: GameState, ticks: number) {
  for (let i = 0; i < ticks; i++) step(state);
}

function shipyard() {
  const state = createGame(635, undefined, "naval");
  state.players[0].credits = 3000;
  const port = spawnEntity(state, "port", 0, tileCenter(18, 20));
  port.rally = tileCenter(24, 24);
  return { state, port };
}

describe("Naval fleet additions", () => {
  it.each(["jet-ski", "warship"] as const)(
    "trains %s only at an owned, finished Naval Port; moves on water and continues a queued save",
    (kind) => {
      const { state, port } = shipyard();
      const enemyPort = spawnEntity(state, "port", 1, tileCenter(53, 27));
      const command = {
        type: "produce",
        playerId: 0,
        tick: state.tick,
        headquartersId: port.id,
        kind,
      } as const;
      const unchanged = serialize(state);
      for (const headquartersId of [
        enemyPort.id,
        headquarters(state, 0)!.id,
        headquarters(state, 1)!.id,
      ]) {
        expect(submitCommand(state, { ...command, headquartersId }).ok).toBe(
          false,
        );
        expect(serialize(state)).toBe(unchanged);
      }
      port.construction = 1;
      expect(submitCommand(state, command).ok).toBe(false);
      port.construction = 0;
      const credits = state.players[0].credits;
      expect(submitCommand(state, command)).toEqual({ ok: true });
      advance(state, 1);
      expect(state.players[0].credits).toBe(credits - DEFINITIONS[kind].cost);
      expect(port.queue[0]!.kind).toBe(kind);
      const continued = restore(serialize(state));
      advance(state, DEFINITIONS[kind].buildTicks + 60);
      advance(continued, DEFINITIONS[kind].buildTicks + 60);
      expect(hashState(continued)).toBe(hashState(state));
      const ship = state.entities.find((e) => e.kind === kind)!;
      expect(ship).toBeDefined();
      expect(
        canStand(
          state,
          "water",
          Math.floor(ship.x / 1000),
          Math.floor(ship.y / 1000),
        ),
      ).toBe(true);
      const initial = { x: ship.x, y: ship.y };
      expect(
        submitCommand(state, {
          type: "move",
          playerId: 0,
          tick: state.tick,
          entityIds: [ship.id],
          destination: tileCenter(30, 24),
        }).ok,
      ).toBe(true);
      advance(state, 80);
      expect(ship.x).toBeGreaterThan(initial.x);
      expect(
        canStand(
          state,
          "water",
          Math.floor(ship.x / 1000),
          Math.floor(ship.y / 1000),
        ),
      ).toBe(true);
      expect(availableInMode(kind, "naval")).toBe(true);
      expect(availableInMode(kind)).toBe(false);
      expect(availableInMode(kind, "survival")).toBe(false);
      expect(availableInMode(kind, "skirmish")).toBe(false);
    },
  );

  it.each(["jet-ski", "warship"] as const)(
    "continues %s active route and firing cooldown capabilities after a save",
    (kind) => {
      const { state } = shipyard();
      const ship = spawnEntity(state, kind, 0, tileCenter(24, 24));
      expect(
        submitCommand(state, {
          type: "move",
          playerId: 0,
          tick: state.tick,
          entityIds: [ship.id],
          destination: tileCenter(30, 24),
        }).ok,
      ).toBe(true);
      advance(state, 1);
      expect(ship.movement!.path.length).toBeGreaterThan(0);
      const moving = restore(serialize(state));
      advance(state, 80);
      advance(moving, 80);
      expect(hashState(moving)).toBe(hashState(state));

      const { state: combat } = shipyard();
      const attacker = spawnEntity(combat, kind, 0, tileCenter(20, 24));
      const target = spawnEntity(combat, "port", 1, tileCenter(18, 24));
      combat.explored[0].fill(1);
      expect(
        submitCommand(combat, {
          type: "attack",
          playerId: 0,
          tick: combat.tick,
          entityIds: [attacker.id],
          targetId: target.id,
        }).ok,
      ).toBe(true);
      advance(combat, 3);
      expect(target.health).toBeLessThan(target.maxHealth);
      expect(attacker.weapon!.nextAttack).toBeGreaterThan(combat.tick);
      const firing = restore(serialize(combat));
      advance(combat, DEFINITIONS[kind].weapon!.cooldown + 2);
      advance(firing, DEFINITIONS[kind].weapon!.cooldown + 2);
      expect(hashState(firing)).toBe(hashState(combat));
    },
  );

  it.each(["jet-ski", "warship"] as const)(
    "lets %s fight a shore Sentinel, and refuses aircraft without changing state",
    (kind) => {
      const { state } = shipyard();
      const ship = spawnEntity(state, kind, 0, tileCenter(20, 24));
      const shore = spawnEntity(state, "soldier", 1, tileCenter(18, 24));
      const flyer = spawnEntity(state, "aircraft", 1, tileCenter(21, 24));
      // Expose the opponent for legal explicit targeting, without changing combat rules.
      state.explored[0].fill(1);
      const attack = {
        type: "attack",
        playerId: 0,
        tick: state.tick,
        entityIds: [ship.id],
        targetId: flyer.id,
      } as const;
      const before = serialize(state);
      expect(submitCommand(state, attack).ok).toBe(false);
      expect(serialize(state)).toBe(before);
      flyer.health = 0;
      expect(submitCommand(state, { ...attack, targetId: shore.id }).ok).toBe(
        true,
      );
      advance(state, 3);
      expect(shore.health).toBeLessThan(shore.maxHealth);
    },
  );

  it("keeps short-range raiders closer to a shore target than the heavy ship", () => {
    const { state } = shipyard();
    state.entities = state.entities.filter((e) => e.owner === 0);
    const target = spawnEntity(state, "soldier", 1, tileCenter(50, 24));
    const light = spawnEntity(state, "jet-ski", 0, tileCenter(24, 24));
    const heavy = spawnEntity(state, "warship", 0, tileCenter(25, 24));
    const orders = shipOrders(state, 0, [light, heavy], target);
    const destinations = orders.filter(
      (c): c is GameCommand & { type: "attack-move" } =>
        c.type === "attack-move",
    );
    expect(destinations).toHaveLength(2);
    const lightOrder = destinations.find((c) =>
      c.entityIds.includes(light.id),
    )!;
    const heavyOrder = destinations.find((c) =>
      c.entityIds.includes(heavy.id),
    )!;
    expect(
      Math.hypot(
        lightOrder.destination.x - target.x,
        lightOrder.destination.y - target.y,
      ),
    ).toBeLessThan(
      Math.hypot(
        heavyOrder.destination.x - target.x,
        heavyOrder.destination.y - target.y,
      ),
    );
  });

  it.each(["normal", "hard"] as const)(
    "recruits a legal mixed fleet on %s and saves income for its Warship",
    (difficulty) => {
      const { state, port } = shipyard();
      state.difficulty = difficulty;
      const hq = headquarters(state, 0)!;
      for (let i = 0; i < 2; i++)
        spawnEntity(state, "harvester", 0, tileCenter(10 + i, 20));
      const ai = new NavalOpponent();
      const fleet = [];
      for (const expected of [
        "jet-ski",
        "gunboat",
        "gunboat",
        "warship",
      ] as const) {
        const purchase = ai
          .commands(state, 0)
          .find((c) => c.type === "produce" && c.headquartersId === port.id);
        expect(purchase).toMatchObject({ kind: expected });
        expect(submitCommand(state, purchase!)).toEqual({ ok: true });
        // Finish the purchase normally, then move the clock to a decision boundary.
        advance(state, DEFINITIONS[expected].buildTicks + 1);
        advance(state, (20 - (state.tick % 20)) % 20);
        fleet.push(state.entities.find((e) => e.kind === expected)!);
        expect(hq.health).toBeGreaterThan(0);
      }
      expect(fleet.map((e) => e.kind)).toContain("warship");
      // Losing the heavy hull should trigger saving, rather than another cheap purchase.
      state.entities = state.entities.filter((e) => e.kind !== "warship");
      state.players[0].credits = DEFINITIONS.gunboat.cost;
      expect(
        ai
          .commands(state, 0)
          .some((c) => c.type === "produce" && c.headquartersId === port.id),
      ).toBe(false);
      const continued = restore(serialize(state));
      expect(ai.commands(continued, 0)).toEqual(ai.commands(state, 0));
      expect(DEFINITIONS.warship.cost).toBeGreaterThan(
        DEFINITIONS.gunboat.cost,
      );
      expect(DEFINITIONS.warship.cost).toBeGreaterThan(
        DEFINITIONS["jet-ski"].cost,
      );
    },
  );
});
