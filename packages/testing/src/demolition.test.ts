import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  DEMOLITION_BLAST_RADIUS,
  DEMOLITION_COST,
  DEMOLITION_DAMAGE,
  DEMOLITION_DEFUSE_RADIUS,
  DEMOLITION_FUSE_TICKS,
  tileCenter,
} from "@bac/content";
import {
  createGame,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type GameState, type PlayerId } from "@bac/shared";
import { exploreAll } from "./explore";

// Demolition Charge (#608): a timed HQ charge the target can defuse by standing
// a ground unit in range when the fuse ends, otherwise it detonates for area damage.

const TANK_HP = DEFINITIONS.tank.health;

/** A match with only the two headquarters, everything explored, full wallets. */
function field(): GameState {
  const state = createGame(1);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  exploreAll(state);
  state.players[0].credits = 5000;
  state.players[1].credits = 5000;
  return state;
}

/** A tile near the map centre, away from either headquarters. */
function centreTile(state: GameState) {
  return {
    tileX: Math.floor(state.map.width / 2),
    tileY: Math.floor(state.map.height / 2),
  };
}

function launch(
  state: GameState,
  owner: PlayerId,
  tileX: number,
  tileY: number,
) {
  const hq = headquarters(state, owner)!;
  return submitCommand(state, {
    type: "launch-charge",
    playerId: owner,
    tick: state.tick,
    headquartersId: hq.id,
    tileX,
    tileY,
  });
}

/** Applies a queued launch and runs the fuse fully out. */
function runOutFuse(state: GameState) {
  for (let t = 0; t <= DEMOLITION_FUSE_TICKS + 2; t++) step(state);
}

describe("Demolition Charge (#608)", () => {
  it("detonates after the fuse, hitting units within the blast radius but not beyond", () => {
    const state = field();
    const { tileX, tileY } = centreTile(state);
    const c = tileCenter(tileX, tileY);
    // Enemy tanks: one inside the blast but outside defuse range, one clear.
    const hit = spawnEntity(state, "tank", 1, { x: c.x + 1.8 * TILE, y: c.y });
    const clear = spawnEntity(state, "tank", 1, { x: c.x + 3 * TILE, y: c.y });

    const before = state.players[0].credits;
    expect(launch(state, 0, tileX, tileY)).toEqual({ ok: true });
    step(state); // applies the launch
    expect(state.charges).toHaveLength(1);
    expect(state.players[0].credits).toBe(before - DEMOLITION_COST);

    runOutFuse(state);
    expect(state.charges).toHaveLength(0);
    expect(hit.health).toBe(TANK_HP - DEMOLITION_DAMAGE);
    expect(clear.health).toBe(TANK_HP);
    // Sanity on the geometry the test relies on.
    expect(1.8 * TILE).toBeGreaterThan(DEMOLITION_DEFUSE_RADIUS);
    expect(1.8 * TILE).toBeLessThanOrEqual(DEMOLITION_BLAST_RADIUS);
    expect(3 * TILE).toBeGreaterThan(DEMOLITION_BLAST_RADIUS);
  });

  it("fizzles with no damage when an enemy ground unit is in defuse range at the fuse end", () => {
    const state = field();
    const { tileX, tileY } = centreTile(state);
    const c = tileCenter(tileX, tileY);
    const defuser = spawnEntity(state, "soldier", 1, { x: c.x, y: c.y }); // on the tile
    const bystander = spawnEntity(state, "tank", 1, {
      x: c.x + 1 * TILE,
      y: c.y,
    });

    expect(launch(state, 0, tileX, tileY)).toEqual({ ok: true });
    runOutFuse(state);
    expect(state.charges).toHaveLength(0);
    expect(defuser.health).toBe(DEFINITIONS.soldier.health);
    expect(bystander.health).toBe(TANK_HP); // never detonated
    expect(1 * TILE).toBeLessThanOrEqual(DEMOLITION_DEFUSE_RADIUS);
  });

  it("is not defused by the launcher's own unit, so it still detonates", () => {
    const state = field();
    const { tileX, tileY } = centreTile(state);
    const c = tileCenter(tileX, tileY);
    // Owner 0's own tank sits on the tile: being friendly, it does not defuse.
    const own = spawnEntity(state, "tank", 0, { x: c.x, y: c.y });

    expect(launch(state, 0, tileX, tileY)).toEqual({ ok: true });
    runOutFuse(state);
    expect(state.charges).toHaveLength(0);
    expect(own.health).toBe(TANK_HP - DEMOLITION_DAMAGE); // friendly fire
  });

  it("never damages a headquarters, only the units around it", () => {
    const state = field();
    const redHq = headquarters(state, 1)!;
    const tile = {
      tileX: Math.floor(redHq.x / TILE),
      tileY: Math.floor(redHq.y / TILE),
    };
    const c = tileCenter(tile.tileX, tile.tileY);
    const guard = spawnEntity(state, "tank", 1, {
      x: c.x + 1.8 * TILE,
      y: c.y,
    });
    const fullHp = redHq.health;

    expect(launch(state, 0, tile.tileX, tile.tileY)).toEqual({ ok: true });
    runOutFuse(state);
    expect(redHq.health).toBe(fullHp); // headquarters is exempt
    expect(guard.health).toBe(TANK_HP - DEMOLITION_DAMAGE);
  });

  it("allows only one charge in flight, needs the credits, and needs an explored tile", () => {
    const state = field();
    const { tileX, tileY } = centreTile(state);
    expect(launch(state, 0, tileX, tileY)).toEqual({ ok: true });
    // A second one while the first is still queued is refused.
    expect(launch(state, 0, tileX, tileY).ok).toBe(false);

    const poor = field();
    poor.players[0].credits = DEMOLITION_COST - 1;
    const centre = centreTile(poor);
    expect(launch(poor, 0, centre.tileX, centre.tileY).ok).toBe(false);

    // Fresh game with nothing explored: the target tile is hidden.
    const dark = createGame(1);
    const far = { tileX: dark.map.width - 2, tileY: dark.map.height - 2 };
    dark.players[0].credits = 5000;
    const res = launch(dark, 0, far.tileX, far.tileY);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toMatch(/explored/i);
  });

  it("stays deterministic across serialize/restore mid-fuse", () => {
    const state = field();
    const { tileX, tileY } = centreTile(state);
    const c = tileCenter(tileX, tileY);
    spawnEntity(state, "tank", 1, { x: c.x + 1.8 * TILE, y: c.y });
    launch(state, 0, tileX, tileY);
    for (let t = 0; t < 30; t++) step(state); // mid-fuse
    expect(state.charges).toHaveLength(1);

    const snapshot = serialize(state);
    const twin = restore(snapshot);
    expect(serialize(twin)).toBe(snapshot); // round-trip identity

    runOutFuse(state);
    runOutFuse(twin);
    const dmgOf = (s: GameState) =>
      s.entities.find((e) => e.kind === "tank")!.health;
    expect(dmgOf(twin)).toBe(dmgOf(state));
    expect(dmgOf(state)).toBe(TANK_HP - DEMOLITION_DAMAGE);
  });

  it("rejects a restored charge the simulation could not have produced", () => {
    const seed = field();
    for (let t = 0; t < 150; t++) step(seed);
    const base = JSON.parse(serialize(seed));
    const T: number = base.tick;
    const withCharge = (charges: unknown) => {
      const snap = structuredClone(base);
      snap.charges = charges;
      return JSON.stringify(snap);
    };
    // Fuse already run out (age reaches the fuse length).
    expect(() =>
      restore(
        withCharge([
          {
            owner: 0,
            tileX: 1,
            tileY: 1,
            startTick: T - DEMOLITION_FUSE_TICKS,
          },
        ]),
      ),
    ).toThrow();
    // Two charges for the same owner.
    expect(() =>
      restore(
        withCharge([
          { owner: 0, tileX: 1, tileY: 1, startTick: T - 1 },
          { owner: 0, tileX: 2, tileY: 2, startTick: T - 1 },
        ]),
      ),
    ).toThrow();
    // Off-map tile.
    expect(() =>
      restore(
        withCharge([{ owner: 1, tileX: -1, tileY: 1, startTick: T - 1 }]),
      ),
    ).toThrow();
    // A legitimate single charge still loads.
    expect(() =>
      restore(withCharge([{ owner: 1, tileX: 1, tileY: 1, startTick: T - 1 }])),
    ).not.toThrow();
  });
});
