import { describe, expect, it } from "vitest";
import { SUPPLY_DROP, tileCenter } from "@bac/content";
import type { Entity, GameState, PlayerId, Point } from "@bac/shared";
import {
  createGame,
  hashState,
  isExplored,
  observe,
  restore,
  serialize,
  spawnEntity,
  step,
  supplyDropContest,
  supplyDropPhase,
  supplyDropSite,
} from "@bac/simulation";

/**
 * Supply drops under fog of war (#239 with #103). The crate is a public
 * objective: its existence, tile, landing tick, phase and countdown are known
 * to both players. Who holds it, and for how long, is revealed to a player
 * only once that player has explored the crate's tile; otherwise
 * `observe(state, player).supplyDrop` reports `holder: null, progress: 0`.
 * The authoritative state never changes, and an ended match hides nothing.
 */

const other = (owner: PlayerId): PlayerId => (owner === 0 ? 1 : 0);
const landTickOf = (k: number) =>
  SUPPLY_DROP.firstLandTick + k * SUPPLY_DROP.intervalTicks;

/** Only both headquarters remain, so nothing explores the centre. */
function battlefield(seed?: number): GameState {
  const state = createGame(seed);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

/**
 * Drop `k` on its scheduled site, announced with 200 ticks to go or landed
 * 20 ticks ago; returns the site centre.
 */
function setDrop(
  state: GameState,
  phase: "announced" | "landed",
  k = 0,
): Point {
  const { tileX, tileY } = supplyDropSite(state.seed, k);
  state.tick = phase === "landed" ? landTickOf(k) + 20 : landTickOf(k) - 200;
  state.supplyDrop = {
    tileX,
    tileY,
    landTick: landTickOf(k),
    holder: null,
    progress: 0,
  };
  return tileCenter(tileX, tileY);
}

/** A Sentinel that never fires or walks, so a staged ring stays as staged. */
function passive(state: GameState, owner: PlayerId, at: Point, dx = 0): Entity {
  const entity = spawnEntity(state, "soldier", owner, {
    x: at.x + dx,
    y: at.y,
  });
  entity.nextAttack = Number.MAX_SAFE_INTEGER;
  entity.order = { type: "idle" };
  return entity;
}

function explore(state: GameState, player: PlayerId, x: number, y: number) {
  state.explored[player][y * state.map.width + x] = 1;
}

/**
 * Seed 7's first crate, landed, with `owner` holding it for `ticks`
 * consecutive ticks through real steps. The other side has nothing near the
 * centre, so it has not explored the crate's tile.
 */
function held(owner: PlayerId, ticks = 30) {
  const state = battlefield(7);
  const site = setDrop(state, "landed");
  state.tick = landTickOf(0);
  passive(state, owner, site);
  for (let i = 0; i < ticks; i++) step(state);
  const drop = state.supplyDrop!;
  expect(drop).toMatchObject({ holder: owner, progress: ticks });
  expect(isExplored(state, owner, drop.tileX, drop.tileY)).toBe(true);
  expect(isExplored(state, other(owner), drop.tileX, drop.tileY)).toBe(false);
  return { state, site, drop };
}

describe("supply drops under fog of war", () => {
  it.each([0, 1] as const)(
    "player %i always sees the crate's tile, landing tick, phase and countdown",
    (player) => {
      for (const seed of [2026, 7])
        for (const k of [0, 1, 2])
          for (const phase of ["announced", "landed"] as const) {
            const state = battlefield(seed);
            setDrop(state, phase, k);
            const drop = state.supplyDrop!;
            // Nobody has been near the site: it is unexplored for both.
            expect(isExplored(state, player, drop.tileX, drop.tileY)).toBe(
              false,
            );
            const seen = observe(state, player);
            expect(seen.supplyDrop).toEqual({
              tileX: drop.tileX,
              tileY: drop.tileY,
              landTick: drop.landTick,
              holder: null,
              progress: 0,
            });
            expect(supplyDropPhase(seen)).toEqual(supplyDropPhase(state));
            expect(supplyDropContest(seen)).toBe(
              phase === "landed" ? "neutral" : "none",
            );
          }
    },
  );

  it("observes no crate when there is none", () => {
    const state = battlefield();
    expect(observe(state, 0).supplyDrop).toBeNull();
    expect(observe(state, 1).supplyDrop).toBeNull();
  });

  it.each([0, 1] as const)(
    "hides player %i's hold from the other side until it explores the crate's tile",
    (owner) => {
      const { state, drop } = held(owner);
      const truth = { ...drop };
      const rival = other(owner);

      // The holder sees its own hold; the rival only the public objective.
      expect(observe(state, owner).supplyDrop).toEqual(truth);
      expect(observe(state, rival).supplyDrop).toEqual({
        ...truth,
        holder: null,
        progress: 0,
      });
      expect(supplyDropContest(observe(state, owner))).toBe(owner);
      expect(supplyDropContest(observe(state, rival))).toBe("neutral");

      // Once the rival has explored the crate's tile, the hold is revealed.
      explore(state, rival, drop.tileX, drop.tileY);
      expect(observe(state, rival).supplyDrop).toEqual(truth);
      expect(supplyDropContest(observe(state, rival))).toBe(owner);
    },
  );

  it("never changes the authoritative crate or state", () => {
    const { state, drop } = held(1, 40);
    const truth = { ...drop };
    const hash = hashState(state);
    const snapshot = serialize(state);
    for (const player of [0, 1] as const) {
      const seen = observe(state, player);
      // The observation does not share a mutable record it has changed.
      if (seen.supplyDrop !== state.supplyDrop)
        expect(state.supplyDrop).toEqual(truth);
    }
    expect(state.supplyDrop).toBe(drop);
    expect(state.supplyDrop).toEqual(truth);
    expect(hashState(state)).toBe(hash);
    expect(serialize(state)).toBe(snapshot);

    // The capture continues on the true record: Red is paid on schedule.
    const credits = state.players[1].credits;
    for (let i = 40; i < SUPPLY_DROP.captureTicks; i++) {
      observe(state, 0);
      step(state);
    }
    expect(state.supplyDrop).toBeNull();
    expect(state.players[1].credits).toBe(credits + SUPPLY_DROP.reward);
  });

  it('reads "neutral" from Blue\'s observation while only hidden Red units hold, then "red" and "contested" once seen', () => {
    const { state, site, drop } = held(1);
    // Two hidden Red units in the ring; Blue has not explored the tile.
    passive(state, 1, site, 600);
    expect(supplyDropContest(state)).toBe(1);
    expect(supplyDropContest(observe(state, 0))).toBe("neutral");

    // Blue explores the site (as a unit that once walked there would).
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        explore(state, 0, drop.tileX + dx, drop.tileY + dy);
    expect(supplyDropContest(observe(state, 0))).toBe(1);
    expect(observe(state, 0).supplyDrop).toMatchObject({
      holder: 1,
      progress: drop.progress,
    });

    // A Blue unit steps into the ring: both sides see the contest.
    passive(state, 0, site, -600);
    step(state);
    expect(state.supplyDrop).toMatchObject({ holder: null, progress: 0 });
    expect(supplyDropContest(observe(state, 0))).toBe("contested");
    expect(supplyDropContest(observe(state, 1))).toBe("contested");
  });

  it("a real Blue unit that walks to the site reveals Red's hold", () => {
    const { state, site, drop } = held(1, 10);
    // A Blue Sentinel five tiles away: its sight covers the crate's tile
    // after the next step, but it stands outside the capture ring.
    passive(state, 0, site, -4 * 1000);
    expect(observe(state, 0).supplyDrop).toMatchObject({ holder: null });
    step(state);
    expect(isExplored(state, 0, drop.tileX, drop.tileY)).toBe(true);
    expect(state.supplyDrop).toMatchObject({ holder: 1, progress: 11 });
    expect(observe(state, 0).supplyDrop).toMatchObject({
      holder: 1,
      progress: 11,
    });
    expect(supplyDropContest(observe(state, 0))).toBe(1);
  });

  it("reveals the true holder once the match has ended", () => {
    const { state, drop } = held(1, 25);
    state.outcome = "red";
    expect(observe(state, 0).supplyDrop).toEqual({ ...drop });
    expect(supplyDropContest(observe(state, 0))).toBe(1);
  });

  it("observes a restored snapshot the same way and continues identically", () => {
    const { state } = held(1, 20);
    const restored = restore(serialize(state));
    expect(restored.supplyDrop).toEqual(state.supplyDrop);
    for (const player of [0, 1] as const)
      expect(observe(restored, player).supplyDrop).toEqual(
        observe(state, player).supplyDrop,
      );
    for (let i = 0; i < 30; i++) {
      step(state);
      step(restored);
    }
    expect(hashState(restored)).toBe(hashState(state));
  });
});
