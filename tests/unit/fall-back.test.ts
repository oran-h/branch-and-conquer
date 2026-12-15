import { describe, expect, it } from "vitest";
import {
  BASE_BLAST_CHARGE_TICKS,
  DEFINITIONS,
  tileCenter,
} from "../../packages/content/src/index";
import {
  ELEVATION_HIGH_GROUND,
  TERRAIN_RAMP,
  TILE,
  type PlayerId,
} from "../../packages/shared/src/index";
import {
  createGame,
  distance,
  headquarters,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
  walkable,
} from "../../packages/simulation/src/index";
import { planFallBack } from "../../apps/web/src/input/fall-back-plan";

function field(owner: PlayerId) {
  const state = createGame(42);
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
  state.map.terrain.fill(0);
  state.map.elevation?.fill(0);
  state.map.deposits = [];
  state.map.vantagePoints = [];
  state.garrisons = [];
  state.explored.forEach((tiles) => tiles.fill(1));
  const home = headquarters(state, owner)!;
  const enemy = headquarters(state, owner === 0 ? 1 : 0)!;
  const direction = owner === 0 ? 1 : -1;
  Object.assign(home, tileCenter(owner === 0 ? 10 : 61, 22));
  Object.assign(enemy, tileCenter(owner === 0 ? 46 : 25, 22));
  return { state, home, enemy, direction };
}

describe.each([0, 1] as const)("Fall back for owner %i", (owner) => {
  it("makes legal single-unit orders up to eight tiles toward home", () => {
    const { state, home, direction } = field(owner);
    const start = { x: home.x + direction * 16 * TILE, y: home.y };
    const tank = spawnEntity(state, "tank", owner, start);
    const infantry = spawnEntity(state, "soldier", owner, {
      x: start.x,
      y: start.y + TILE,
    });
    const other = owner === 0 ? 1 : 0;
    const ineligible = [
      spawnEntity(state, "aircraft", owner, {
        x: start.x,
        y: start.y - 2 * TILE,
      }),
      spawnEntity(state, "harvester", owner, { x: start.x, y: start.y - TILE }),
      spawnEntity(state, "soldier", other, {
        x: start.x,
        y: start.y + 8 * TILE,
      }),
      home,
    ];
    for (const unit of [tank, infantry]) unit.order = { type: "hold-position" };

    const selection = [tank, infantry, ...ineligible];
    const orders = planFallBack(state, owner, selection);
    expect(orders).toEqual(
      planFallBack(state, owner, [...selection].reverse()),
    );
    expect(orders.map((o) => o.entityIds)).toEqual([[tank.id], [infantry.id]]);
    for (const [i, unit] of [tank, infantry].entries()) {
      const order = orders[i]!;
      expect(distance(unit, order.destination)).toBeLessThanOrEqual(8 * TILE);
      expect(distance(order.destination, home)).toBeLessThan(
        distance(unit, home),
      );
      expect(
        submitCommand(state, { ...order, playerId: owner, tick: state.tick }),
      ).toEqual({ ok: true });
    }
    expect(orders[0]!.destination).toEqual({
      x: start.x - direction * 8 * TILE,
      y: start.y,
    });
    step(state);
    expect(tank.order).toMatchObject({
      type: "move",
      destination: orders[0]!.destination,
    });
    expect(infantry.order).toMatchObject({
      type: "move",
      destination: orders[1]!.destination,
    });
  });

  it("reserves reachable spots outside the HQ and clear of a nearby unit", () => {
    const { state, home, direction } = field(owner);
    const infantry = [0, 1].map((i) =>
      spawnEntity(state, "soldier", owner, {
        x: home.x + direction * 4 * TILE,
        y: home.y + i * TILE,
      }),
    );
    const blocker = spawnEntity(state, "soldier", owner, {
      x: home.x + direction * 2 * TILE,
      y: home.y + 250,
    });
    const orders = planFallBack(state, owner, infantry);
    expect(orders).toHaveLength(2);
    const [a, b] = orders;
    const spacing = 2 * DEFINITIONS.soldier.radius;
    expect(distance(a!.destination, b!.destination)).toBeGreaterThanOrEqual(
      spacing,
    );
    for (const order of orders) {
      const { tileX, tileY } = tileOf(order.destination);
      expect(walkable(state, tileX, tileY, infantry[0])).toBe(true);
      expect(distance(order.destination, blocker)).toBeGreaterThanOrEqual(
        spacing,
      );
      expect(distance(order.destination, home)).toBeLessThan(4 * TILE);
    }
  });
});

it("preserves an order when a cliff blocks every destination and finds the ramp when open", () => {
  const { state } = field(0);
  const unit = spawnEntity(state, "soldier", 0, tileCenter(25, 22));
  unit.order = { type: "hold-position" };
  for (let y = 0; y < state.map.height; y++)
    for (let x = 0; x < 22; x++)
      state.map.elevation![y * state.map.width + x] = ELEVATION_HIGH_GROUND;
  expect(planFallBack(state, 0, [unit])).toEqual([]);
  expect(unit.order).toEqual({ type: "hold-position" });

  state.map.terrain[22 * state.map.width + 22] = TERRAIN_RAMP;
  const [order] = planFallBack(state, 0, [unit]);
  expect(order?.destination).toEqual(tileCenter(17, 22));
  expect(submitCommand(state, { ...order!, playerId: 0, tick: 0 }).ok).toBe(
    true,
  );
  for (let tick = 0; tick < 200; tick++) step(state);
  expect(distance(unit, order!.destination)).toBeLessThan(250);
});

it.each([0, 1] as const)(
  "spreads a besieging group farther from a charging blast for owner %i",
  (owner) => {
    function retreat(individual: boolean) {
      const { state, enemy, direction } = field(owner);
      enemy.health = enemy.maxHealth = 100_000;
      const units = Array.from({ length: 18 }, (_, i) => {
        const angle = (i * Math.PI) / 9 + (owner === 0 ? 0 : Math.PI);
        const radius = [3200, 4000, 4800][i % 3]!;
        const unit = spawnEntity(
          state,
          i % 6 === 5 ? "tank" : "soldier",
          owner,
          {
            x: enemy.x + Math.round(radius * Math.cos(angle)),
            y: enemy.y + Math.round(radius * Math.sin(angle)),
          },
        );
        unit.order = { type: "attack", targetId: enemy.id };
        return unit;
      });
      expect(
        submitCommand(state, {
          type: "base-blast",
          playerId: enemy.owner,
          tick: 0,
          headquartersId: enemy.id,
        }).ok,
      ).toBe(true);
      for (let i = 0; i < 10; i++) step(state);
      const orders = individual
        ? planFallBack(state, owner, units)
        : [
            {
              type: "move" as const,
              entityIds: units.map((u) => u.id),
              destination: { x: enemy.x - direction * 8 * TILE, y: enemy.y },
            },
          ];
      if (individual) expect(orders).toHaveLength(units.length);
      for (const order of orders)
        expect(
          submitCommand(state, { ...order, playerId: owner, tick: state.tick })
            .ok,
        ).toBe(true);
      while (state.tick <= BASE_BLAST_CHARGE_TICKS) step(state);
      expect(state.events.some((event) => event.type === "base-blast")).toBe(
        true,
      );
      return {
        meanDistance:
          units.reduce((sum, unit) => sum + distance(unit, enemy), 0) /
          units.length,
        losses: units.filter((unit) => !state.entities.includes(unit)).length,
      };
    }
    const shared = retreat(false);
    const individual = retreat(true);
    expect(individual.meanDistance).toBeGreaterThan(
      shared.meanDistance + TILE / 2,
    );
    expect(individual.losses).toBeLessThanOrEqual(shared.losses);
  },
);
