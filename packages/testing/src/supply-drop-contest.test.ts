import { describe, expect, it } from "vitest";
import { SUPPLY_DROP, tileCenter } from "@bac/content";
import type {
  Entity,
  EntityKind,
  GameState,
  PlayerId,
  Point,
} from "@bac/shared";
import {
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
  supplyDropContest,
  supplyDropSite,
} from "@bac/simulation";

/**
 * `supplyDropContest(state)` (#239 follow-up): who is in the capture ring of
 * a landed crate, read with exactly the radius, alive and combat rules the
 * capture system uses. The client shows it as text and ring style, so the
 * state is readable without colour.
 */

const CAPTURE = SUPPLY_DROP.captureTicks;
const landTickOf = (k: number) =>
  SUPPLY_DROP.firstLandTick + k * SUPPLY_DROP.intervalTicks;

/** Only both headquarters remain, so nothing else captures or blocks. */
function battlefield(seed?: number): GameState {
  const state = createGame(seed);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

/** Drop `k` on its scheduled site, landed 20 ticks ago; returns its centre. */
function landed(state: GameState, k = 0): Point {
  const { tileX, tileY } = supplyDropSite(state.seed, k);
  state.tick = landTickOf(k) + 20;
  state.supplyDrop = {
    tileX,
    tileY,
    landTick: landTickOf(k),
    holder: null,
    progress: 0,
  };
  return tileCenter(tileX, tileY);
}

/** A piece that never fires or walks, so staged rings stay as staged. */
function passive(
  state: GameState,
  kind: EntityKind,
  owner: PlayerId,
  at: Point,
  dx = 0,
  dy = 0,
): Entity {
  const entity = spawnEntity(state, kind, owner, {
    x: at.x + dx,
    y: at.y + dy,
  });
  entity.nextAttack = Number.MAX_SAFE_INTEGER;
  entity.order = { type: "idle" };
  return entity;
}

describe("supplyDropContest", () => {
  it('is "none" with no crate and while a crate is only announced', () => {
    const state = battlefield();
    expect(state.supplyDrop).toBeNull();
    expect(supplyDropContest(state)).toBe("none");
    // Announced crate with units of both sides already on the site.
    const ANNOUNCE = SUPPLY_DROP.firstLandTick - SUPPLY_DROP.noticeTicks;
    while (state.tick <= ANNOUNCE) step(state);
    const drop = state.supplyDrop!;
    expect(drop).not.toBeNull();
    expect(state.tick).toBeLessThan(drop.landTick);
    const site = tileCenter(drop.tileX, drop.tileY);
    passive(state, "soldier", 0, site);
    expect(supplyDropContest(state)).toBe("none");
    passive(state, "soldier", 1, site, 400);
    expect(supplyDropContest(state)).toBe("none");
  });

  it('is "neutral" for a landed crate with nobody in the ring', () => {
    const state = battlefield();
    landed(state);
    expect(supplyDropContest(state)).toBe("neutral");
  });

  it.each([
    [2026, { tileX: 36, tileY: 23 }],
    [7, { tileX: 35, tileY: 24 }],
  ])(
    "reads the first crate of seed %i on its centre tile for both sides",
    (seed, centre) => {
      const state = battlefield(seed);
      // The first crate is announced on the centre tile of its seed's parity.
      while (!state.supplyDrop) step(state);
      expect({
        tileX: state.supplyDrop.tileX,
        tileY: state.supplyDrop.tileY,
      }).toEqual(centre);
      const site = landed(state, 0);
      expect(site).toEqual(tileCenter(centre.tileX, centre.tileY));
      expect(supplyDropContest(state)).toBe("neutral");
      const blue = passive(state, "soldier", 0, site, -600);
      expect(supplyDropContest(state)).toBe(0);
      passive(state, "soldier", 1, site, 600);
      expect(supplyDropContest(state)).toBe("contested");
      state.entities = state.entities.filter((e) => e.id !== blue.id);
      expect(supplyDropContest(state)).toBe(1);
    },
  );

  it('is "contested" when both sides have a combat unit in the ring', () => {
    const state = battlefield();
    const site = landed(state, 1);
    passive(state, "soldier", 0, site, -600);
    passive(state, "tank", 1, site, 600);
    expect(supplyDropContest(state)).toBe("contested");
  });

  it.each([0, 1] as const)(
    "is the side (%i) when only that side has a combat unit in the ring",
    (owner) => {
      const state = battlefield();
      const site = landed(state, 2);
      passive(state, "soldier", owner, site);
      expect(supplyDropContest(state)).toBe(owner);
      // Medic and Artillery count like any combat unit.
      passive(state, owner === 0 ? "medic" : "artillery", owner, site, 300);
      expect(supplyDropContest(state)).toBe(owner);
    },
  );

  it("ignores Harvesters and buildings", () => {
    const state = battlefield();
    const site = landed(state, 1);
    const { tileX, tileY } = state.supplyDrop!;
    passive(state, "harvester", 1, site);
    expect(supplyDropContest(state)).toBe("neutral");
    // An enemy Harvester does not contest a lone combat unit.
    passive(state, "soldier", 0, site, 300);
    expect(supplyDropContest(state)).toBe(0);
    // A building on a tile next to the site does not contest either.
    const neighbour = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].find(
      ([dx, dy]) =>
        state.map.terrain[(tileY + dy!) * state.map.width + tileX + dx!] ===
          0 &&
        !state.map.deposits.some(
          (d) =>
            Math.floor(d.x / 1000) === tileX + dx! &&
            Math.floor(d.y / 1000) === tileY + dy!,
        ),
    )!;
    passive(
      state,
      "turret",
      1,
      tileCenter(tileX + neighbour[0]!, tileY + neighbour[1]!),
    );
    expect(supplyDropContest(state)).toBe(0);
    // Without the Blue unit only a Harvester and a building are there.
    state.entities = state.entities.filter(
      (e) => !(e.owner === 0 && e.kind === "soldier"),
    );
    expect(supplyDropContest(state)).toBe("neutral");
  });

  it("ignores a destroyed unit", () => {
    const state = battlefield();
    const site = landed(state);
    passive(state, "soldier", 0, site);
    passive(state, "soldier", 1, site, 500).health = 0;
    expect(supplyDropContest(state)).toBe(0);
    const lone = battlefield();
    passive(lone, "soldier", 1, landed(lone)).health = 0;
    expect(supplyDropContest(lone)).toBe("neutral");
  });

  it("uses the capture radius from the tile centre", () => {
    const state = battlefield();
    const site = landed(state, 3);
    // 1414 from the centre: inside the 1500 radius.
    const unit = passive(state, "soldier", 0, site, 1000, 1000);
    expect(supplyDropContest(state)).toBe(0);
    // Exactly on the radius counts, as in the capture system.
    unit.x = site.x + SUPPLY_DROP.radius;
    unit.y = site.y;
    expect(supplyDropContest(state)).toBe(0);
    unit.x = site.x + SUPPLY_DROP.radius + 1;
    expect(supplyDropContest(state)).toBe("neutral");
    // 1556 from the centre: outside.
    unit.x = site.x + 1100;
    unit.y = site.y + 1100;
    expect(supplyDropContest(state)).toBe("neutral");
  });

  it("reads the state without changing it", () => {
    const state = battlefield();
    const site = landed(state);
    passive(state, "soldier", 0, site);
    passive(state, "soldier", 1, site, 700);
    const before = serialize(state);
    expect(supplyDropContest(state)).toBe("contested");
    expect(serialize(state)).toBe(before);
  });

  it("works on a restored snapshot like on the original", () => {
    const state = battlefield();
    const site = landed(state);
    passive(state, "soldier", 1, site);
    step(state);
    const restored = restore(serialize(state));
    expect(hashState(restored)).toBe(hashState(state));
    expect(supplyDropContest(restored)).toBe(1);
    expect(supplyDropContest(restored)).toBe(supplyDropContest(state));
  });

  /**
   * Walks a unit of each side across the ring one step at a time; before each
   * simulation step the contest predicts what the capture system does on it.
   */
  it.each([0, 1] as const)(
    "agrees with the capture system on every tick (moving unit of player %i)",
    (mover) => {
      const state = battlefield();
      const site = landed(state, 1);
      const standing = passive(state, "soldier", mover === 0 ? 1 : 0, site);
      const walker = passive(state, "soldier", mover, site, -2400, 200);
      const checked = { contested: 0, neutral: 0, side: 0 };
      for (let i = 0; i < 4 * 24; i++) {
        // The standing unit holds alone, then is contested by the walker,
        // then leaves the ring halfway; the walker holds alone and finally
        // walks out, so every state occurs.
        walker.x = site.x - 2400 + 50 * i;
        if (i === 48) standing.x = site.x + 5000;
        const contest = supplyDropContest(state);
        const before = state.supplyDrop!;
        const progress = before.progress;
        const holder = before.holder;
        step(state);
        const after = state.supplyDrop!;
        expect(after, `tick ${i}`).not.toBeNull();
        if (contest === "contested" || contest === "neutral") {
          expect(after.holder, `tick ${i} ${contest}`).toBeNull();
          expect(after.progress, `tick ${i} ${contest}`).toBe(0);
          checked[contest]++;
        } else {
          expect([0, 1], `tick ${i}`).toContain(contest);
          expect(after.holder, `tick ${i}`).toBe(contest);
          expect(after.progress, `tick ${i}`).toBe(
            holder === contest ? progress + 1 : 1,
          );
          checked.side++;
        }
        // After the step, the contest still names the recorded holder.
        const now = supplyDropContest(state);
        if (after.holder !== null) expect(now).toBe(after.holder);
        else expect(["neutral", "contested"]).toContain(now);
        expect(after.progress, `tick ${i}`).toBeLessThan(CAPTURE);
      }
      expect(checked.contested).toBeGreaterThan(0);
      expect(checked.neutral).toBeGreaterThan(0);
      expect(checked.side).toBeGreaterThan(0);
    },
  );

  it("names the side that is then paid when the hold completes", () => {
    for (const owner of [0, 1] as const) {
      const state = battlefield();
      passive(state, "soldier", owner, landed(state));
      for (let i = 0; i < CAPTURE - 1; i++) {
        expect(supplyDropContest(state)).toBe(owner);
        step(state);
      }
      expect(state.supplyDrop).toMatchObject({
        holder: owner,
        progress: CAPTURE - 1,
      });
      const credits = state.players[owner].credits;
      step(state);
      expect(state.supplyDrop).toBeNull();
      expect(state.players[owner].credits).toBe(credits + SUPPLY_DROP.reward);
      // The crate is gone, so nobody is contesting anything.
      expect(supplyDropContest(state)).toBe("none");
    }
  });
});
