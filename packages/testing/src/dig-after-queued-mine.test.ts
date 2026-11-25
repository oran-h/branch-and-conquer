import { describe, expect, it } from "vitest";
import { MINE_COST, TRENCH_COST, tileCenter } from "@bac/content";
import {
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import type { GameState, PlayerId } from "@bac/shared";

// #581: a dig-trench command was accepted after the same owner's place-mine
// was already queued on the Sentinel's tile. On execution the mine was placed
// and the dig was silently dropped. The dig is now refused when it is
// submitted, like the mine is already refused after a queued dig.

// Each side's Sentinel tile on Verdant Divide near its base (seed 2026).
const SITES = { 0: [12, 36], 1: [59, 11] } as const;

type Tile = readonly [number, number];

function fixture(owner: PlayerId) {
  const state = createGame(2026, "verdant-divide");
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.players[owner].credits = 1000;
  const [x, y] = SITES[owner];
  const sentinel = spawnEntity(state, "soldier", owner, tileCenter(x, y));
  return { state, sentinel, tile: SITES[owner] as Tile };
}

const mine = (state: GameState, owner: PlayerId, sentinelId: number) =>
  submitCommand(state, {
    type: "place-mine",
    playerId: owner,
    tick: state.tick,
    sentinelId,
  });

const dig = (
  state: GameState,
  owner: PlayerId,
  sentinelId: number,
  [tileX, tileY]: Tile,
) =>
  submitCommand(state, {
    type: "dig-trench",
    playerId: owner,
    tick: state.tick,
    sentinelId,
    tileX,
    tileY,
  });

const mines = (state: GameState, owner: PlayerId) =>
  state.mines.filter((m) => m.owner === owner);
const trenches = (state: GameState, owner: PlayerId) =>
  state.trenches.filter((t) => t.owner === owner);

describe("dig-trench after a queued own mine (#581)", () => {
  it.each([0, 1] as const)(
    "refuses player %i's dig on the tile of its queued mine and charges only the mine",
    (owner) => {
      const { state, sentinel, tile } = fixture(owner);
      const before = state.players[owner].credits;
      expect(mine(state, owner, sentinel.id)).toEqual({ ok: true });
      expect(dig(state, owner, sentinel.id, tile)).toEqual({
        ok: false,
        reason: "A mine is queued on this tile.",
      });
      step(state);
      expect(mines(state, owner)).toHaveLength(1);
      expect(trenches(state, owner)).toHaveLength(0);
      expect(before - state.players[owner].credits).toBe(MINE_COST);
    },
  );

  it.each([0, 1] as const)(
    "still refuses player %i's mine after a queued dig on the same tile",
    (owner) => {
      const { state, sentinel, tile } = fixture(owner);
      const before = state.players[owner].credits;
      expect(dig(state, owner, sentinel.id, tile)).toEqual({ ok: true });
      expect(mine(state, owner, sentinel.id)).toEqual({
        ok: false,
        reason: "A trench is queued on this tile.",
      });
      step(state);
      expect(mines(state, owner)).toHaveLength(0);
      expect(trenches(state, owner)).toHaveLength(1);
      expect(before - state.players[owner].credits).toBe(TRENCH_COST);
    },
  );

  it.each([0, 1] as const)(
    "accepts player %i's mine and a dig on another tile in the same tick",
    (owner) => {
      const { state, sentinel, tile } = fixture(owner);
      const before = state.players[owner].credits;
      const other: Tile = [tile[0] + (owner === 0 ? 2 : -2), tile[1]];
      expect(mine(state, owner, sentinel.id)).toEqual({ ok: true });
      expect(dig(state, owner, sentinel.id, other)).toEqual({ ok: true });
      step(state);
      expect(mines(state, owner)).toHaveLength(1);
      expect(trenches(state, owner)).toHaveLength(1);
      expect(before - state.players[owner].credits).toBe(
        MINE_COST + TRENCH_COST,
      );
    },
  );

  it("does not let a queued mine of the other player block a dig", () => {
    // Only the owner's own pending commands may be consulted: the opponent's
    // queued mine must not be detectable through a refused dig.
    const { state, sentinel, tile } = fixture(0);
    const enemy = spawnEntity(
      state,
      "soldier",
      1,
      tileCenter(SITES[1][0], SITES[1][1]),
    );
    state.players[1].credits = 1000;
    expect(mine(state, 1, enemy.id)).toEqual({ ok: true });
    expect(dig(state, 0, sentinel.id, tile)).toEqual({ ok: true });
  });
});

// Replays and snapshots: the dig used to be accepted and then dropped without
// any effect, so refusing it up front must leave the match exactly as if it had
// never been sent. (On main before this change the dropped dig also gave the
// same state hash as the mine alone, for both owners.)
describe("refusing the dig changes nothing else (#581)", () => {
  const TICKS = 300;

  it.each([0, 1] as const)(
    "gives player %i the same state as the mine alone",
    (owner) => {
      const withDig = fixture(owner);
      expect(mine(withDig.state, owner, withDig.sentinel.id).ok).toBe(true);
      expect(
        dig(withDig.state, owner, withDig.sentinel.id, withDig.tile).ok,
      ).toBe(false);
      const mineOnly = fixture(owner);
      expect(mine(mineOnly.state, owner, mineOnly.sentinel.id).ok).toBe(true);
      for (let tick = 0; tick < TICKS; tick++) {
        step(withDig.state);
        step(mineOnly.state);
      }
      expect(hashState(withDig.state)).toBe(hashState(mineOnly.state));
    },
  );

  it.each([0, 1] as const)(
    "lets a snapshot taken after the refused dig of player %i continue identically",
    (owner) => {
      const { state, sentinel, tile } = fixture(owner);
      expect(mine(state, owner, sentinel.id).ok).toBe(true);
      expect(dig(state, owner, sentinel.id, tile).ok).toBe(false);
      const resumed = restore(serialize(state));
      for (let tick = 0; tick < TICKS; tick++) {
        step(state);
        step(resumed);
      }
      expect(hashState(resumed)).toBe(hashState(state));
    },
  );
});
