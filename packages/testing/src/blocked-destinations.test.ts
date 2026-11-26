import { describe, expect, it } from "vitest";
import { DEFINITIONS, UNIT_KINDS, domainOf, tileCenter } from "@bac/content";
import {
  createGame,
  headquarters,
  layerOf,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type Entity, type PlayerId } from "@bac/shared";
import { advance } from "./index";

const tile = ({ x, y }: Entity) => [Math.floor(x / TILE), Math.floor(y / TILE)];

/**
 * Ground combat units settle on free edge tiles around a structure. A flyer
 * hovers over or beside it with its formation spread instead, so it is left
 * out here and covered in aircraft.test.ts.
 */
// Ships sail on water and never meet a building on land.
const GROUND_COMBAT_KINDS = UNIT_KINDS.filter(
  (kind) =>
    DEFINITIONS[kind].behavior === "combat" &&
    layerOf(kind) === "ground" &&
    domainOf(kind) === "ground",
);

function scenario(owner: PlayerId = 0) {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const x = owner === 0 ? 13 : 58;
  const y = owner === 0 ? 37 : 10;
  const destination = tileCenter(x, y);
  state.players[owner].credits = 1000;
  const order = (unit: Entity, type: "move" | "attack-move" = "move") => {
    expect(
      submitCommand(state, {
        type,
        playerId: owner,
        tick: state.tick,
        destination,
        entityIds: [unit.id],
      }).ok,
    ).toBe(true);
  };
  const build = () =>
    expect(
      submitCommand(state, {
        type: "build",
        playerId: owner,
        tick: state.tick,
        buildingKind: "turret",
        tileX: x,
        tileY: y,
      }).ok,
    ).toBe(true);
  return { state, owner, x, y, order, build };
}

function expectAdjacent(unit: Entity, x: number, y: number) {
  const [tx, ty] = tile(unit);
  expect(Math.abs(tx! - x) + Math.abs(ty! - y)).toBe(1);
  expect(unit.order.type).toBe("idle");
}

describe("destinations blocked by construction", () => {
  it.each([0, 1] as const)(
    "redirects player %i's move to a free tile sharing an edge and settles there",
    (owner) => {
      const { state, x, y, order, build } = scenario(owner);
      const sentinel = spawnEntity(
        state,
        "soldier",
        owner,
        tileCenter(x, y - 4),
      );
      spawnEntity(state, "soldier", owner, tileCenter(x, y - 1));
      order(sentinel);
      advance(state, 10);
      build();
      step(state);
      expect(sentinel.order.type).toBe("move");
      expect(
        state.entities.find((e) => e.kind === "turret")?.construction,
      ).toBeGreaterThan(0);
      advance(state, 150);
      expectAdjacent(sentinel, x, y);
      expect(tile(sentinel)).not.toEqual([x, y - 1]);
      const settled = tile(sentinel);
      advance(state, 60);
      expect(tile(sentinel)).toEqual(settled);
    },
  );

  it("assigns distinct reachable tiles to units with move and attack-move orders and survives a restore", () => {
    const { state, x, y, order, build } = scenario();
    const first = spawnEntity(state, "soldier", 0, tileCenter(x, y - 4));
    const second = spawnEntity(state, "soldier", 0, tileCenter(x - 3, y + 3));
    order(first);
    order(second, "attack-move");
    step(state);
    build();
    const restored = restore(serialize(state));
    step(state);
    expect(first.order.type).toBe("move");
    expect(second.order.type).toBe("attack-move");
    advance(state, 179);
    advance(restored, 180);
    expectAdjacent(first, x, y);
    expectAdjacent(second, x, y);
    expect(tile(first)).not.toEqual(tile(second));
    expect(serialize(restored)).toEqual(serialize(state));
  });

  it("ends the blocked order when no edge tile is free, without changing unrelated orders", () => {
    const { state, x, y, order, build } = scenario();
    const sentinel = spawnEntity(state, "soldier", 0, tileCenter(x, y - 4));
    for (const [dx, dy] of [
      [0, -1],
      [-1, 0],
      [1, 0],
      [0, 1],
    ] as const)
      spawnEntity(state, "soldier", 0, tileCenter(x + dx, y + dy));
    const unrelated = spawnEntity(
      state,
      "soldier",
      0,
      tileCenter(x + 3, y - 4),
    );
    order(sentinel);
    const destination = tileCenter(x + 3, y + 3);
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: state.tick,
        entityIds: [unrelated.id],
        destination,
      }).ok,
    ).toBe(true);
    step(state);
    build();
    step(state);
    expect(sentinel.order.type).toBe("idle");
    expect(unrelated.order).toEqual({ type: "move", destination });
  });
  it.each(GROUND_COMBAT_KINDS)(
    "settles three %s units on distinct adjacent tiles when ordered toward an existing Turret",
    (kind) => {
      const { state, x, y, build } = scenario();
      const units = [x - 1, x, x + 1].map((column) =>
        spawnEntity(state, kind, 0, tileCenter(column, y - 4)),
      );
      build();
      step(state);
      const order = {
        type: "move",
        playerId: 0,
        tick: state.tick,
        destination: tileCenter(x, y),
        entityIds: units.map((unit) => unit.id),
      };
      for (let repeat = 0; repeat < 2; repeat++) {
        expect(submitCommand(state, { ...order, tick: state.tick }).ok).toBe(
          true,
        );
        advance(state, 180);
        for (const unit of units) expectAdjacent(unit, x, y);
        expect(new Set(units.map((unit) => tile(unit).join(","))).size).toBe(3);
        const positions = units.map(({ x, y }) => [x, y]);
        advance(state, 60);
        expect(units.map(({ x, y }) => [x, y])).toEqual(positions);
      }
    },
  );
  it("settles eight mixed units along a friendly building edge", () => {
    const state = createGame();
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const base = headquarters(state, 0)!;
    // Keep this mixed-army fixture at its original size. The per-kind cases
    // above cover every recruit; growing this army with the catalogue turns
    // each new unit into a different crowd-size test. Larger crowds belong
    // to crowded-destinations.test.ts and the open #228 follow-up.
    const kinds = [
      "soldier",
      "artillery",
      "tank",
      "shielded-sentinel",
      "medic",
      "rpg-soldier",
      "grenadier",
      "flak-truck",
    ] as const;
    const units = kinds.map((kind, index) =>
      spawnEntity(state, kind, 0, tileCenter(6 + index, 33)),
    );
    const destination = { x: base.x, y: base.y };
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: state.tick,
        destination,
        entityIds: units.map((unit) => unit.id),
      }).ok,
    ).toBe(true);
    advance(state, 240);
    expect(new Set(units.map((unit) => tile(unit).join(","))).size).toBe(
      units.length,
    );
    for (const unit of units) {
      const dx = Math.abs(Math.floor((unit.x - base.x + TILE / 2) / TILE));
      const dy = Math.abs(Math.floor((unit.y - base.y + TILE / 2) / TILE));
      expect(Math.max(dx, dy)).toBe(2);
      expect(Math.min(dx, dy)).toBeLessThanOrEqual(1);
      expect(unit.order.type).toBe("idle");
    }
  });
});
