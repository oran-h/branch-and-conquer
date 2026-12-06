import { expect } from "vitest";
import { DEFINITIONS, tileCenter } from "@bac/content";
import {
  createGame,
  headquarters,
  step,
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
import { exploreAll } from "./explore";

// Shared scenarios for the per-category rally point tests (#544).

export const hqOf = (state: GameState, owner: PlayerId) =>
  headquarters(state, owner)!;

export const setRally = (
  state: GameState,
  owner: PlayerId,
  destination: unknown,
  category?: unknown,
  headquartersId: unknown = hqOf(state, owner).id,
) =>
  submitCommand(state, {
    type: "set-rally",
    playerId: owner,
    tick: state.tick,
    headquartersId,
    destination,
    ...(category === undefined ? {} : { category }),
  });

export const clearRally = (
  state: GameState,
  owner: PlayerId,
  category: unknown,
  headquartersId: unknown = hqOf(state, owner).id,
) =>
  submitCommand(state, {
    type: "clear-rally",
    playerId: owner,
    tick: state.tick,
    headquartersId,
    category,
  });

/** The nearest walkable tile centre to `tileX, tileY`, scanning outward. */
export function openPoint(
  state: GameState,
  tileX: number,
  tileY: number,
  avoid: Point[] = [],
): Point {
  for (let r = 0; r < 10; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const x = tileX + dx,
          y = tileY + dy;
        const point = tileCenter(x, y);
        if (
          x >= 0 &&
          y >= 0 &&
          x < state.map.width &&
          y < state.map.height &&
          walkable(state, x, y) &&
          avoid.every((p) => Math.hypot(p.x - point.x, p.y - point.y) > 4000)
        )
          return point;
      }
  throw new Error("no open tile");
}

/** An explored match where `owner` can afford anything and has three open points. */
export function match(owner: PlayerId) {
  const state = exploreAll(createGame());
  state.players[owner].credits = 100_000;
  const hq = hqOf(state, owner);
  const sign = owner === 0 ? 1 : -1;
  const tileX = Math.floor(hq.x / TILE),
    tileY = Math.floor(hq.y / TILE);
  const infantry = openPoint(state, tileX + sign * 6, tileY - sign * 4, [
    hq.rally,
  ]);
  const vehicles = openPoint(state, tileX + sign * 6, tileY + sign * 3, [
    hq.rally,
    infantry,
  ]);
  return { state, hq, infantry, vehicles };
}

/** Produces one `kind` at the owner's headquarters and returns the new unit. */
export function produce(
  state: GameState,
  owner: PlayerId,
  kind: UnitKind,
): Entity {
  expect(
    submitCommand(state, {
      type: "produce",
      playerId: owner,
      tick: state.tick,
      headquartersId: hqOf(state, owner).id,
      kind,
    }),
  ).toEqual({ ok: true });
  const before = new Set(state.entities.map((e) => e.id));
  for (let i = 0; i < DEFINITIONS[kind].buildTicks + 40; i++) {
    step(state);
    const unit = state.entities.find(
      (e) => !before.has(e.id) && e.kind === kind,
    );
    if (unit) return unit;
  }
  throw new Error(`${kind} was not produced`);
}

export const destinationOf = (unit: Entity): Point => {
  const order = unit.order as { destination?: Point };
  expect(order.destination, `${unit.kind} order`).toBeDefined();
  return order.destination!;
};

export const near = (a: Point, b: Point) =>
  Math.hypot(a.x - b.x, a.y - b.y) < 2.5 * TILE;
