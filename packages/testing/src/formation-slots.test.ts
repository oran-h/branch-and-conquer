import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import {
  createGame,
  distance,
  hashState,
  restore,
  serialize,
  spawnEntity,
  submitCommand,
  walkable,
} from "@bac/simulation";
import {
  TILE,
  type Entity,
  type GameState,
  type PlayerId,
  type Point,
  type UnitKind,
} from "@bac/shared";
import { advance } from "./index";

// Regression scenarios for #304: formation slots used to be handed out in
// selection order, so a unit on one side of a group could get a slot on the
// other side, and the units' paths crossed on the way.

/** Middle of the open area the scenarios use. */
const MIDDLE = 17;

/**
 * A match with only the two headquarters, made open, level ground on tiles
 * 4 to 30, so the scenarios pin slot assignment and not one map's art.
 */
function emptyMatch(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const { map } = state;
  for (let y = 4; y <= 30; y++)
    for (let x = 4; x <= 30; x++) {
      map.terrain[y * map.width + x] = 0;
      if (map.elevation) map.elevation[y * map.width + x] = 0;
    }
  for (const hq of state.entities) hq.health = hq.maxHealth = 1_000_000;
  return state;
}

/** A 3×3 block of units two tiles apart around `center`, row by row. */
function block(
  state: GameState,
  center: { x: number; y: number },
  owner: PlayerId = 0,
  kinds: UnitKind[] = ["soldier"],
): Entity[] {
  const units: Entity[] = [];
  for (let row = -1; row <= 1; row++)
    for (let column = -1; column <= 1; column++) {
      const kind = kinds[units.length % kinds.length]!;
      const unit = spawnEntity(
        state,
        kind,
        owner,
        tileCenter(center.x + 2 * column, center.y + 2 * row),
      );
      unit.order = { type: "idle" };
      units.push(unit);
    }
  return units;
}

function order(
  state: GameState,
  units: Entity[],
  destination: Point,
  owner: PlayerId = 0,
  type: "move" | "attack-move" = "move",
) {
  expect(
    submitCommand(state, {
      type,
      playerId: owner,
      tick: state.tick,
      destination,
      entityIds: units.map((u) => u.id),
    }).ok,
  ).toBe(true);
  advance(state, 1);
}

const destinationOf = (unit: Entity): Point => {
  const { order } = unit;
  if (order.type !== "move" && order.type !== "attack-move")
    throw new Error(`unit ${unit.id} has no move order (${order.type})`);
  return order.destination;
};

/** Deterministic shuffles of a 9-unit selection, as the browser may send. */
const PERMUTATIONS: Record<string, (ids: number[]) => number[]> = {
  forward: (ids) => ids,
  reversed: (ids) => [...ids].reverse(),
  interleaved: (ids) => [4, 0, 8, 2, 6, 1, 7, 3, 5].map((i) => ids[i]!),
  columns: (ids) => [0, 3, 6, 1, 4, 7, 2, 5, 8].map((i) => ids[i]!),
};

/** Each unit's slot after one move order sent with the given id order. */
function slotsFor(
  permute: (ids: number[]) => number[],
  owner: PlayerId = 0,
  type: "move" | "attack-move" = "move",
): Point[] {
  const state = emptyMatch();
  const units = block(state, { x: MIDDLE, y: MIDDLE }, owner);
  const byId = new Map(units.map((u) => [u.id, u]));
  const selection = permute(units.map((u) => u.id)).map((id) => byId.get(id)!);
  order(state, selection, tileCenter(MIDDLE + 10, MIDDLE), owner, type);
  return units.map(destinationOf);
}

describe("formation slots follow the group's layout (#304)", () => {
  it.each(Object.keys(PERMUTATIONS))(
    "gives every unit the same slot whatever the selection order (%s)",
    (name) => {
      expect(slotsFor(PERMUTATIONS[name]!)).toEqual(
        slotsFor(PERMUTATIONS.forward!),
      );
    },
  );

  it.each([0, 1] as const)(
    "does the same for player %i and for attack-move",
    (owner) => {
      for (const type of ["move", "attack-move"] as const)
        expect(slotsFor(PERMUTATIONS.reversed!, owner, type)).toEqual(
          slotsFor(PERMUTATIONS.forward!, owner, type),
        );
    },
  );

  it("keeps the layout of a group whose rows are not straight", () => {
    const state = emptyMatch();
    const units = block(state, { x: MIDDLE, y: MIDDLE });
    // Each row slopes: its west unit stands lowest, its east unit highest,
    // so sorting by y alone would put every row in the wrong x order.
    for (const [i, unit] of units.entries()) unit.y += [300, 0, -300][i % 3]!;
    order(state, [...units].reverse(), tileCenter(MIDDLE + 10, MIDDLE));
    const columns = units.map((u) => destinationOf(u).x);
    for (let row = 0; row < 3; row++) {
      const [west, middle, east] = columns.slice(3 * row, 3 * row + 3);
      expect(west).toBeLessThan(middle!);
      expect(middle).toBeLessThan(east!);
    }
  });

  it.each([
    ["east", 10, 0],
    ["west", -10, 0],
    ["south", 0, 10],
    ["north", 0, -10],
  ] as const)(
    "keeps each unit's place in the group when moving %s",
    (_, dx, dy) => {
      const state = emptyMatch();
      const units = block(state, { x: MIDDLE, y: MIDDLE });
      const start = units.map((u) => ({ x: u.x, y: u.y }));
      order(state, [...units].reverse(), tileCenter(MIDDLE + dx, MIDDLE + dy));
      const slots = units.map(destinationOf);
      // A unit further west (north) in the block gets a slot further west
      // (north) than every unit east (south) of it: the grid keeps the layout.
      for (const [a, from] of start.entries())
        for (const [b, other] of start.entries()) {
          if (from.x < other.x) expect(slots[a]!.x).toBeLessThan(slots[b]!.x);
          if (from.y < other.y) expect(slots[a]!.y).toBeLessThan(slots[b]!.y);
        }
    },
  );

  /**
   * How far each unit of a 3x3 block falls behind the same unit walking
   * alone to the same slot, `ticks` after one move order 14 tiles east. The
   * selection is reversed, which crossed the most paths on main.
   */
  function lagBehindSolo(kinds: UnitKind[], ticks: number): number[] {
    const state = emptyMatch();
    const units = block(state, { x: 10, y: MIDDLE }, 0, kinds);
    const start = units.map((u) => ({ x: u.x, y: u.y }));
    order(state, [...units].reverse(), tileCenter(24, MIDDLE));
    const slots = units.map(destinationOf);
    advance(state, ticks);
    return units.map((unit, i) => {
      const solo = emptyMatch();
      const copy = spawnEntity(solo, unit.kind, 0, start[i]!);
      copy.order = { type: "move", destination: slots[i]! };
      advance(solo, ticks + 1);
      return distance(unit, slots[i]!) - distance(copy, slots[i]!);
    });
  }

  it.each([160, 240])(
    "moves a group as fast as its units move alone (%i ticks)",
    (ticks) => {
      for (const lag of lagBehindSolo(["soldier"], ticks))
        expect(lag).toBeLessThan(TILE / 4);
    },
  );

  it("keeps Tanks in a mixed group at their solo pace", () => {
    const lag = lagBehindSolo(["soldier", "tank"], 160);
    // Odd places in the block are Tanks. A Sentinel that starts behind a
    // slower Tank in its own row still waits for it; that is not a slot
    // crossing and stays out of this scenario.
    for (const [i, behind] of lag.entries())
      if (i % 2 === 1) expect(behind).toBeLessThan(TILE / 4);
  });

  it("still moves a slot that lands on rock to a nearby open tile", () => {
    const state = emptyMatch();
    const { map } = state;
    const destination = { x: MIDDLE + 10, y: MIDDLE };
    // A rock tile under the north-west slot of the 3×3 grid.
    map.terrain[(destination.y - 1) * map.width + destination.x - 1] = 1;
    expect(walkable(state, destination.x - 1, destination.y - 1)).toBe(false);
    const units = block(state, { x: MIDDLE, y: MIDDLE });
    order(
      state,
      [...units].reverse(),
      tileCenter(destination.x, destination.y),
    );
    const slots = units.map(destinationOf);
    const tiles = new Set(
      slots.map((s) => `${Math.floor(s.x / TILE)},${Math.floor(s.y / TILE)}`),
    );
    expect(tiles.has(`${destination.x - 1},${destination.y - 1}`)).toBe(false);
    for (const slot of slots)
      expect(
        distance(slot, tileCenter(destination.x, destination.y)),
      ).toBeLessThan(3 * TILE);
  });

  it("is deterministic, including after a restore mid-move", () => {
    const start = () => {
      const state = emptyMatch();
      const units = block(state, { x: MIDDLE, y: MIDDLE }, 0, [
        "soldier",
        "tank",
      ]);
      order(state, [...units].reverse(), tileCenter(MIDDLE - 10, MIDDLE));
      return state;
    };
    const first = start();
    const second = start();
    advance(first, 40);
    const restored = restore(serialize(first));
    advance(first, 200);
    advance(second, 240);
    advance(restored, 200);
    expect(hashState(second)).toBe(hashState(first));
    expect(hashState(restored)).toBe(hashState(first));
  });
});
