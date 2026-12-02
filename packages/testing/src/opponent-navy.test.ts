import { describe, expect, it } from "vitest";
import { DEFINITIONS, PORT_RADIUS_TILES, tileCenter } from "@bac/content";
import {
  createGame,
  headquarters,
  navigable,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { SkirmishOpponent, firingPosition, shipOrders } from "@bac/computer-ai";
import { TILE, type Entity, type GameState } from "@bac/shared";

/**
 * The opponent (player 1) alone against a player who does nothing and whose
 * headquarters cannot fall, so the match keeps going and only the opponent's
 * own decisions are measured.
 */
function play(state: GameState, ticks: number): void {
  const hq = headquarters(state, 0)!;
  hq.health = hq.maxHealth = 1e9;
  const ai = new SkirmishOpponent();
  for (let t = 0; t < ticks && state.outcome === "playing"; t++) {
    for (const c of ai.commands(state, 1)) submitCommand(state, c);
    step(state);
  }
}

const terrainAt = (state: GameState, e: Entity) =>
  state.map.terrain[
    Math.floor(e.y / TILE) * state.map.width + Math.floor(e.x / TILE)
  ];

describe("the computer opponent's navy", () => {
  it("builds a port on a river bank, then trains Gunboats, with the player's commands and rules", () => {
    const state = createGame(1);
    play(state, 3300);
    const port = state.entities.find(
      (e) => e.owner === 1 && e.kind === "port",
    )!;
    expect(port, "a port").toBeTruthy();
    expect(port.construction, "finished").toBe(0);
    const hq = headquarters(state, 1)!;
    expect(Math.hypot(port.x - hq.x, port.y - hq.y) / TILE).toBeLessThanOrEqual(
      PORT_RADIUS_TILES + 0.5,
    );
    // On a bank: open ground touching water.
    const tx = Math.floor(port.x / TILE),
      ty = Math.floor(port.y / TILE);
    const { width, terrain } = state.map;
    expect(terrain[ty * width + tx]).toBe(0);
    expect(
      [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => terrain[(ty + dy!) * width + tx + dx!] === 2),
    ).toBe(true);
    const ships = state.entities.filter(
      (e) => e.owner === 1 && e.kind === "gunboat",
    );
    expect(ships.length).toBeGreaterThanOrEqual(1);
    for (const ship of ships) expect([2, 3]).toContain(terrainAt(state, ship));
  }, 60_000);
});

describe("where the opponent's ships go", () => {
  /** Everything explored, the opponent's port built by hand with two ships in its canal. */
  function fleet() {
    const state = createGame(1);
    state.explored = [
      state.map.terrain.map(() => 1),
      state.map.terrain.map(() => 1),
    ];
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const ships = [
      spawnEntity(state, "gunboat", 1, tileCenter(60, 31)),
      spawnEntity(state, "gunboat", 1, tileCenter(61, 31)),
    ];
    return { state, ships };
  }

  it("sends them to water from which they can hit something it has seen, not to the bank nearest the base", () => {
    const { state, ships } = fleet();
    // A Harvester on the bank of the main river, in reach of the water beside it.
    const prey = spawnEntity(state, "harvester", 0, tileCenter(25, 30));
    const position = firingPosition(state, 1, ships);
    expect(position, "a position").toBeTruthy();
    expect(
      navigable(
        state,
        Math.floor(position!.point.x / TILE),
        Math.floor(position!.point.y / TILE),
      ),
    ).toBe(true);
    expect(
      Math.hypot(position!.point.x - prey.x, position!.point.y - prey.y),
    ).toBeLessThanOrEqual(
      DEFINITIONS.gunboat.weapon!.range + DEFINITIONS.harvester.radius,
    );
    const orders = shipOrders(state, 1, ships, headquarters(state, 0)!);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      type: "attack-move",
      entityIds: ships.map((s) => s.id),
    });
  });

  it("values a Heavy Harvester on the bank as much as a Harvester", () => {
    const score = (kind: "harvester" | "heavy-harvester") => {
      const { state, ships } = fleet();
      spawnEntity(state, kind, 0, tileCenter(25, 30));
      return firingPosition(state, 1, ships)?.score;
    };
    expect(score("heavy-harvester")).toBe(score("harvester"));
  });

  it("patrols the river when nothing it has seen is in reach of the water, instead of sitting on a bank", () => {
    const { state, ships } = fleet();
    // Only the headquarters of the player remains: 20 tiles from the water.
    const enemy = headquarters(state, 0)!;
    expect(firingPosition(state, 1, ships)).toBeUndefined();
    const orders = shipOrders(state, 1, ships, enemy);
    expect(orders).toHaveLength(1);
    const order = orders[0]!;
    expect(order.type).toBe("patrol");
    if (order.type !== "patrol") return;
    expect(
      navigable(
        state,
        Math.floor(order.destination.x / TILE),
        Math.floor(order.destination.y / TILE),
      ),
    ).toBe(true);
    // Ships already patrolling are left alone.
    for (const ship of ships)
      ship.order = {
        type: "patrol",
        origin: { x: ship.x, y: ship.y },
        destination: order.destination,
        returning: false,
      };
    expect(shipOrders(state, 1, ships, enemy)).toEqual([]);
  });

  it("does not repeat an order the ships already follow", () => {
    const { state, ships } = fleet();
    spawnEntity(state, "harvester", 0, tileCenter(25, 30));
    const first = shipOrders(state, 1, ships, headquarters(state, 0)!)[0]!;
    if (first.type !== "attack-move")
      throw new Error("expected an attack-move");
    for (const ship of ships)
      ship.order = { type: "attack-move", destination: first.destination };
    expect(shipOrders(state, 1, ships, headquarters(state, 0)!)).toEqual([]);
  });
});
