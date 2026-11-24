import { describe, expect, it } from "vitest";
import { SkirmishOpponent } from "@bac/computer-ai";
import { tileCenter } from "@bac/content";
import {
  createGame,
  findPath,
  findPathToNearest,
  headquarters,
  nearestWalkable,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import {
  TERRAIN_LAKE,
  TILE,
  type BattlefieldId,
  type GameState,
  type Point,
} from "@bac/shared";
import { productionExits } from "../../simulation/src/systems/production-exits";
import { productionExitTiles } from "../../simulation/src/systems/spawn-perimeter";

/**
 * #343: the battlefields are half-turn symmetric, so a position and its
 * half-turn mirror must play out the same way for either side.
 */
const MAPS: BattlefieldId[] = ["verdant-divide", "copper-spring"];

const mirror = (state: GameState, point: Point): Point => ({
  x: state.map.width * TILE - point.x,
  y: state.map.height * TILE - point.y,
});
const mirrorTile = (state: GameState, t: { tileX: number; tileY: number }) => ({
  tileX: state.map.width - 1 - t.tileX,
  tileY: state.map.height - 1 - t.tileY,
});

/** Open, level ground everywhere, keeping only the headquarters. */
function flatGround(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.map.terrain.fill(0);
  state.map.elevation!.fill(0);
  return state;
}

/** Each side's units in list order, red's mirrored onto blue's half. */
function sides(state: GameState) {
  const describe = (owner: 0 | 1) =>
    state.entities
      .filter((e) => e.owner === owner)
      .map((e) => {
        const at = owner === 0 ? e : mirror(state, e);
        const order = e.order as { type: string; destination?: Point };
        const to =
          order.destination &&
          (owner === 0 ? order.destination : mirror(state, order.destination));
        return {
          kind: e.kind,
          x: at.x,
          y: at.y,
          health: e.health,
          order: order.type,
          to,
        };
      });
  return { blue: describe(0), red: describe(1) };
}

describe("mirrored starts play out mirrored (#343)", () => {
  it.each(MAPS)("lists each side's starting units as twins on %s", (map) => {
    const { blue, red } = sides(createGame(2026, map));
    expect(red).toEqual(blue);
  });

  it.each(MAPS)(
    "tries mirrored production exits in the same order on %s",
    (map) => {
      const state = createGame(2026, map);
      const blueHq = headquarters(state, 0)!;
      const redHq = headquarters(state, 1)!;
      expect([...productionExitTiles(redHq)]).toEqual(
        [...productionExitTiles(blueHq)].map((t) => mirrorTile(state, t)),
      );
      expect(productionExits(redHq)).toEqual(
        productionExits(blueHq).map((p) => mirror(state, p)),
      );
    },
  );

  it.each(MAPS)(
    "sends the computer's scouts to mirrored ground on %s",
    (map) => {
      const state = createGame(2026, map);
      const ai = new SkirmishOpponent();
      const scout = (playerId: 0 | 1) =>
        ai.commands(state, playerId).find((c) => c.type === "attack-move") as {
          destination: Point;
        };
      expect(mirror(state, scout(1).destination)).toEqual(scout(0).destination);
    },
  );

  it("sidesteps a blocking unit to the mirrored side", () => {
    const state = createGame();
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const { width, height } = state.map;
    state.map.terrain.fill(0);
    state.map.elevation!.fill(0);
    // A walker heading east with a unit in its way, and red's mirror image.
    const setup = (owner: 0 | 1) => {
      const place = (p: Point) => (owner === 0 ? p : mirror(state, p));
      const walker = spawnEntity(
        state,
        "soldier",
        owner,
        place(tileCenter(30, 20)),
      );
      spawnEntity(state, "soldier", owner, place({ x: 31_100, y: 20_500 }));
      expect(
        submitCommand(state, {
          type: "move",
          playerId: owner,
          tick: state.tick,
          entityIds: [walker.id],
          destination: place(tileCenter(36, 20)),
        }).ok,
      ).toBe(true);
      return walker;
    };
    const blue = setup(0);
    // One more blue unit, far away, so the twin walkers' ids differ in
    // parity, as they often do in a match. Each walker is still the same
    // place among its own side's units.
    spawnEntity(state, "soldier", 0, tileCenter(4, 4));
    const red = setup(1);
    expect((red.id - blue.id) % 2).toBe(1);
    expect((width % 2) + (height % 2)).toBe(0);
    let sidestepped = false;
    for (let i = 0; i < 40; i++) {
      step(state);
      expect(mirror(state, red)).toEqual({ x: blue.x, y: blue.y });
      if (blue.y !== 20_500) sidestepped = true;
    }
    expect(sidestepped, "the walker had to step aside").toBe(true);
  });

  it.each(MAPS)(
    "keeps a computer-vs-computer match an exact mirror through its opening on %s",
    (map) => {
      const state = createGame(2026, map);
      const ai = [new SkirmishOpponent(), new SkirmishOpponent()];
      for (let tick = 0; tick < 300; tick++) {
        for (const playerId of [0, 1] as const)
          for (const command of ai[playerId]!.commands(state, playerId))
            submitCommand(state, command);
        step(state);
        const { blue, red } = sides(state);
        expect(red, `tick ${tick}`).toEqual(blue);
        expect(state.players[1].credits).toBe(state.players[0].credits);
      }
    },
  );

  it("finds mirrored paths when several are equally short", () => {
    const state = flatGround();
    // Many equally short paths lead 5 tiles across and 3 down; each side's
    // unit must pick the twin of the other's.
    const blue = spawnEntity(state, "soldier", 0, tileCenter(20, 20));
    const red = spawnEntity(state, "soldier", 1, mirror(state, blue));
    const to = tileCenter(25, 23);
    expect(findPath(state, red, mirror(state, to))).toEqual(
      findPath(state, blue, to).map((p) => mirror(state, p)),
    );
    // Two goals at the same cost: the twin goal wins on each side.
    const { width } = state.map;
    const index = (p: Point) =>
      Math.floor(p.y / TILE) * width + Math.floor(p.x / TILE);
    const goals = [tileCenter(26, 20), tileCenter(20, 26)];
    expect(
      findPathToNearest(
        state,
        red,
        goals.map((g) => index(mirror(state, g))),
      ),
    ).toEqual(
      findPathToNearest(state, blue, goals.map(index)).map((p) =>
        mirror(state, p),
      ),
    );
  });

  it("picks the mirrored standable tile around a blocked point", () => {
    const state = flatGround();
    const { width, height } = state.map;
    // A 3×3 pond and its mirror: the four tiles 2 away are equally near.
    for (let y = 19; y <= 21; y++)
      for (let x = 19; x <= 21; x++) {
        state.map.terrain[y * width + x] = TERRAIN_LAKE;
        state.map.terrain[(height - 1 - y) * width + (width - 1 - x)] =
          TERRAIN_LAKE;
      }
    const point = tileCenter(20, 20);
    const blue = nearestWalkable(state, point, "ground", false)!;
    const red = nearestWalkable(state, mirror(state, point), "ground", true)!;
    expect(red).toEqual(mirror(state, blue));
    // A move order into the pond resolves to the same twin tiles.
    const walker = (owner: 0 | 1, at: Point, to: Point) => {
      const unit = spawnEntity(state, "soldier", owner, at);
      expect(
        submitCommand(state, {
          type: "move",
          playerId: owner,
          tick: state.tick,
          destination: to,
          entityIds: [unit.id],
        }).ok,
      ).toBe(true);
      return unit;
    };
    const blueWalker = walker(0, tileCenter(15, 25), point);
    const redWalker = walker(
      1,
      mirror(state, tileCenter(15, 25)),
      mirror(state, point),
    );
    step(state);
    const to = (u: typeof blueWalker) =>
      (u.order as { destination: Point }).destination;
    expect(to(blueWalker)).toEqual(blue);
    expect(to(redWalker)).toEqual(mirror(state, blue));
  });

  it.each(MAPS)(
    "gives twin units mirrored tiles beside the enemy headquarters on %s",
    (map) => {
      const state = createGame(2026, map);
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      const target = (owner: 0 | 1) =>
        headquarters(state, owner === 0 ? 1 : 0)!;
      const blueUnits = [0, 1, 2, 3, 4, 5].map((i) =>
        spawnEntity(
          state,
          "soldier",
          0,
          tileCenter(
            Math.floor(headquarters(state, 0)!.x / TILE) + 3 + (i % 3),
            Math.floor(headquarters(state, 0)!.y / TILE) - 1 + (i >> 1),
          ),
        ),
      );
      const redUnits = blueUnits.map((u) =>
        spawnEntity(state, "soldier", 1, mirror(state, u)),
      );
      for (const [owner, units] of [
        [0, blueUnits],
        [1, redUnits],
      ] as const)
        expect(
          submitCommand(state, {
            type: "attack-move",
            playerId: owner,
            tick: state.tick,
            destination: { x: target(owner).x, y: target(owner).y },
            entityIds: units.map((u) => u.id),
          }).ok,
        ).toBe(true);
      step(state);
      const destination = (u: (typeof blueUnits)[number]) =>
        (u.order as { destination: Point }).destination;
      expect(redUnits.map((u) => mirror(state, destination(u)))).toEqual(
        blueUnits.map(destination),
      );
    },
  );

  it.each(MAPS)(
    "stays an exact mirror until the armies meet when no crate drops on %s",
    (map) => {
      const state = createGame(2026, map);
      const ai = [new SkirmishOpponent(), new SkirmishOpponent()];
      // A crate's landing tile cannot be symmetric, so it is left out here.
      for (let tick = 0; tick < 1500; tick++) {
        state.supplyDrop = null;
        for (const playerId of [0, 1] as const)
          for (const command of ai[playerId]!.commands(state, playerId))
            submitCommand(state, command);
        step(state);
        const { blue, red } = sides(state);
        expect(red, `tick ${tick}`).toEqual(blue);
      }
    },
    30_000,
  );
});
