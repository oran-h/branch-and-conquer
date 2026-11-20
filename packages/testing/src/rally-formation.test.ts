import { expect, it } from "vitest";
import { TILE, type PlayerId, type GameState } from "@bac/shared";
import { tileCenter } from "@bac/content";
import {
  createGame,
  distance,
  headquarters,
  restore,
  serialize,
  step,
  submitCommand,
} from "@bac/simulation";
import { advance } from "./index";

function queueSentinel(state: GameState, owner: PlayerId) {
  expect(
    submitCommand(state, {
      type: "produce",
      tick: state.tick,
      playerId: owner,
      kind: "soldier",
      headquartersId: headquarters(state, owner)!.id,
    }).ok,
  ).toBe(true);
}

it.each([0, 1] as const)(
  "settles nine recruits from HQ %s in three clear ranks and keeps them still",
  (owner) => {
    const state = createGame();
    const initialIds = new Set(state.entities.map((e) => e.id));
    const anchor = tileCenter(owner === 0 ? 13 : 58, owner === 0 ? 39 : 8);
    headquarters(state, owner)!.rally = anchor;
    state.players[owner].credits = 2000;
    for (let i = 0; i < 9; i++) {
      queueSentinel(state, owner);
      advance(state, 100);
    }
    advance(state, 400);
    const recruits = state.entities.filter((e) => !initialIds.has(e.id));
    expect(recruits).toHaveLength(9);
    const slots = new Set(
      recruits.map(
        (e) => Math.floor(e.x / TILE) + "," + Math.floor(e.y / TILE),
      ),
    );
    for (let rank = 0; rank < 3; rank++)
      for (const offset of [-1, 0, 1]) {
        const x = Math.floor(anchor.x / TILE) + (owner === 0 ? rank : -rank);
        expect(
          slots.has(x + "," + (Math.floor(anchor.y / TILE) + offset)),
        ).toBe(true);
      }
    const positions = recruits.map((e) => [e.x, e.y]);
    for (const unit of recruits) {
      expect(unit.order.type).toBe("idle");
      for (const other of recruits)
        if (unit.id !== other.id)
          expect(distance(unit, other)).toBeGreaterThan(650);
    }
    advance(state, 100);
    expect(recruits.map((e) => [e.x, e.y])).toEqual(positions);
  },
);

it("reserves in-flight destinations, skips a blocked slot at a new edge flag, and resumes the same formation after loading", () => {
  const state = createGame();
  state.players[0].credits = 2000;
  const initialIds = new Set(state.entities.map((e) => e.id));
  const target = tileCenter(30, 0);
  expect(
    submitCommand(state, {
      type: "set-rally",
      tick: 0,
      playerId: 0,
      headquartersId: 1,
      destination: target,
    }).ok,
  ).toBe(true);
  state.map.terrain[31] = 1;
  for (let i = 0; i < 3; i++) queueSentinel(state, 0);
  advance(state, 200);
  const recruits = state.entities.filter((e) => !initialIds.has(e.id));
  expect(recruits).toHaveLength(2);
  expect(recruits.map((e) => e.order)).toEqual([
    { type: "attack-move", destination: target },
    { type: "attack-move", destination: tileCenter(32, 0) },
  ]);
  const resumed = restore(serialize(state));
  advance(state, 1000);
  advance(resumed, 1000);
  expect(serialize(state)).toBe(serialize(resumed));
  expect(
    state.entities
      .filter((e) => !initialIds.has(e.id))
      .every((e) => e.order.type === "idle"),
  ).toBe(true);
  const first = recruits[0]!;
  const destination = tileCenter(33, 4);
  expect(
    submitCommand(state, {
      type: "move",
      tick: state.tick,
      playerId: 0,
      entityIds: [first.id],
      destination,
    }).ok,
  ).toBe(true);
  step(state);
  advance(state, 200);
  expect(distance(first, destination)).toBeLessThan(160);
});
