import { expect, it } from "vitest";
import {
  createGame,
  headquarters,
  submitCommand,
  step,
  restore,
  serialize,
  hashState,
  spawnEntity,
} from "@bac/simulation";
import type { GameState, PlayerId } from "@bac/shared";

function advance(state: GameState, count: number) {
  for (let i = 0; i < count; i++) step(state);
}
function purchase(state: GameState, owner: PlayerId) {
  return submitCommand(state, {
    type: "research",
    playerId: owner,
    tick: state.tick,
    headquartersId: headquarters(state, owner)!.id,
    upgrade: "fortification",
  });
}
it.each([0, 1] as const)(
  "fortifies owner %i once at completion, preserving missing health and restore",
  (owner) => {
    const state = createGame();
    const hq = headquarters(state, owner)!;
    hq.health = 1000;
    expect(purchase(state, owner).ok).toBe(true);
    expect(purchase(state, owner).ok).toBe(false);
    advance(state, 600);
    expect(hq.maxHealth).toBe(2400);
    expect(hq.health).toBe(1000);
    const before = restore(serialize(state));
    step(state);
    step(before);
    expect(hq.maxHealth).toBe(3000);
    expect(hq.health).toBe(1600);
    expect(hashState(before)).toBe(hashState(state));
    const after = restore(serialize(state));
    advance(state, 20);
    advance(after, 20);
    expect(hashState(after)).toBe(hashState(state));
    expect(hq.health).toBe(1600);
    expect(purchase(state, owner).ok).toBe(false);
  },
);
it("healthy headquarters becomes full and other structures keep their health", () => {
  const state = createGame();
  const enemy = headquarters(state, 1)!;
  expect(purchase(state, 0).ok).toBe(true);
  advance(state, 601);
  expect(headquarters(state, 0)).toMatchObject({
    health: 3000,
    maxHealth: 3000,
  });
  expect(enemy).toMatchObject({ health: 2400, maxHealth: 2400 });
});
it("never revives a destroyed headquarters on its completion tick", () => {
  const state = createGame();
  purchase(state, 0);
  advance(state, 600);
  headquarters(state, 0)!.health = 0;
  step(state);
  expect(headquarters(state, 0)).toBeUndefined();
  expect(state.outcome).toBe("red");
});
it("rejects unauthorized and unaffordable purchases without mutation", () => {
  const state = createGame();
  const before = serialize(state);
  expect(
    submitCommand(state, {
      type: "research",
      playerId: 1,
      tick: 0,
      headquartersId: headquarters(state, 0)!.id,
      upgrade: "fortification",
    }).ok,
  ).toBe(false);
  expect(serialize(state)).toBe(before);
  state.players[0].credits = 299;
  expect(purchase(state, 0).ok).toBe(false);
  expect(state.players[0].credits).toBe(299);
});
it("reserves pending credits across research kinds", () => {
  const state = createGame();
  expect(purchase(state, 0).ok).toBe(true);
  expect(
    submitCommand(state, {
      type: "research",
      playerId: 0,
      tick: 0,
      headquartersId: headquarters(state, 0)!.id,
      upgrade: "production-efficiency",
    }).ok,
  ).toBe(false);
  step(state);
  expect(state.players[0].credits).toBe(60);
});
it("preserves legacy saves and rejects missing or premature applied state", () => {
  const state = createGame();
  expect(hashState(restore(serialize(state)))).toBe(hashState(state));
  purchase(state, 0);
  advance(state, 601);
  const raw = JSON.parse(serialize(state)) as GameState;
  delete headquarters(raw, 0)!.fortificationApplied;
  expect(() => restore(serialize(raw))).toThrow("Fortification");
  const bad = createGame();
  headquarters(bad, 0)!.fortificationApplied = true;
  expect(() => restore(serialize(bad))).toThrow("Fortification");
});

it("applies before same-tick siege damage", () => {
  const state = createGame();
  const hq = headquarters(state, 0)!;
  hq.health = 100;
  purchase(state, 0);
  advance(state, 600);
  const tank = spawnEntity(state, "tank", 1, { x: hq.x + 3000, y: hq.y });
  tank.order = { type: "attack", targetId: hq.id };
  state.explored[1].fill(1);
  step(state);
  expect(hq.maxHealth).toBe(3000);
  expect(hq.health).toBeGreaterThan(0);
  expect(hq.health).toBeLessThan(700);
});
