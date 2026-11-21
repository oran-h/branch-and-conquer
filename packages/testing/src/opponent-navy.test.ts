import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  MAX_SHIPS_PER_PORT,
  PORT_RADIUS_TILES,
  tileCenter,
} from "@bac/content";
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

const GROUND = ["soldier", "tank", "medic", "shielded-sentinel", "artillery"];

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

  it("keeps its ground army, and never keeps more than a few ships", () => {
    const state = createGame(1);
    play(state, 9000);
    const ground = state.entities.filter(
      (e) => e.owner === 1 && GROUND.includes(e.kind),
    );
    const ships = state.entities.filter(
      (e) => e.owner === 1 && e.kind === "gunboat",
    );
    expect(ground.length).toBeGreaterThanOrEqual(15);
    expect(ships.length).toBeGreaterThanOrEqual(2);
    expect(ships.length).toBeLessThanOrEqual(MAX_SHIPS_PER_PORT);
    expect(
      state.entities.filter((e) => e.owner === 1 && e.kind === "port"),
    ).toHaveLength(1);
  }, 60_000);

  it("does not build a port or ships for the player: only its own", () => {
    const state = createGame(1);
    play(state, 4000);
    expect(
      state.entities.some(
        (e) => e.owner === 0 && (e.kind === "port" || e.kind === "gunboat"),
      ),
    ).toBe(false);
  }, 60_000);

  it("also builds one on Copper Spring, where the spring is next to its base", () => {
    const state = createGame(1, "copper-spring");
    play(state, 6000);
    expect(state.entities.some((e) => e.owner === 1 && e.kind === "port")).toBe(
      true,
    );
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
      DEFINITIONS.gunboat.range + DEFINITIONS.harvester.radius,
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

  it("finds and shoots a unit on the river bank over a match, with its ships", () => {
    const state = createGame(1);
    const hq = headquarters(state, 0)!;
    hq.health = hq.maxHealth = 1e9;
    // A Tank of the player's that stays on the bank of the river's middle.
    const tank = spawnEntity(state, "tank", 0, tileCenter(25, 30));
    tank.nextAttack = Number.MAX_SAFE_INTEGER;
    // The opponent's fighters also pass the river on their way to contest
    // supply crates and may shoot the Tank first; it must outlive them so the
    // test measures the ships.
    tank.health = tank.maxHealth = 1e9;
    const ai = new SkirmishOpponent();
    let hitByShip = false;
    for (
      let t = 0;
      t < 9000 && state.outcome === "playing" && !hitByShip;
      t++
    ) {
      for (const c of ai.commands(state, 1)) submitCommand(state, c);
      step(state);
      hitByShip = state.events.some(
        (e) =>
          e.type === "shot" &&
          e.hit?.shooterKind === "gunboat" &&
          e.hit.targetId === tank.id,
      );
    }
    expect(hitByShip, "a Gunboat shot the Tank").toBe(true);
  }, 60_000);
});
