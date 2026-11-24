import { describe, expect, it } from "vitest";
import {
  bloomSites,
  HIDDEN_SOURCE,
  observe,
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
  ticksUntilBloom,
} from "@bac/simulation";
import type { GameState } from "@bac/shared";
import {
  BLOOM_AMOUNT,
  bloomColumns,
  BLOOM_FIRST_TICK,
  BLOOM_INTERVAL_TICKS,
  BLOOM_SPACING_TILES,
  CRYSTAL_REGROW_AMOUNT,
  CRYSTAL_REGROW_TICKS,
  tileCenter,
} from "@bac/content";
import { advance } from "./index";

/** Headquarters only: no harvesting or fighting changes the fields. */
function quietGame(seed = 1): GameState {
  const state = createGame(seed);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

/** Steps until just after `tick` has been processed. */
function runThrough(state: GameState, tick: number): void {
  while (state.tick <= tick) step(state);
}

const blooms = (state: GameState) => state.map.deposits.filter((d) => d.bloom);
const tileOf = (p: { x: number; y: number }) => ({
  x: Math.floor(p.x / 1000),
  y: Math.floor(p.y / 1000),
});

describe("crystal regrowth", () => {
  it("regrows a partly mined field on each pulse, up to its capacity", () => {
    const state = quietGame();
    const field = state.map.deposits[0]!;
    field.amount = field.capacity - 70;
    runThrough(state, CRYSTAL_REGROW_TICKS);
    expect(field.amount).toBe(field.capacity - 70 + CRYSTAL_REGROW_AMOUNT);
    runThrough(state, 2 * CRYSTAL_REGROW_TICKS);
    expect(field.amount).toBe(field.capacity);
    runThrough(state, 3 * CRYSTAL_REGROW_TICKS);
    expect(field.amount).toBe(field.capacity);
  });

  it("does not regrow between pulses", () => {
    const state = quietGame();
    const field = state.map.deposits[0]!;
    field.amount = 100;
    runThrough(state, CRYSTAL_REGROW_TICKS - 1);
    expect(field.amount).toBe(100);
  });

  it("leaves a field mined down to nothing spent", () => {
    const state = quietGame();
    const field = state.map.deposits[0]!;
    field.amount = 0;
    runThrough(state, 5 * CRYSTAL_REGROW_TICKS);
    expect(field.amount).toBe(0);
  });

  it("lets a Harvester keep working a recovering field longer than its stock", () => {
    const run = (regrows: boolean) => {
      const state = createGame(1);
      state.entities = state.entities.filter(
        (e) => e.kind === "headquarters" || e.id === 2,
      );
      for (const d of state.map.deposits) d.amount = 0;
      const field = state.map.deposits[0]!;
      field.amount = 600;
      // Blooms never regrow, which makes the same field a fixed stock.
      if (!regrows) field.bloom = true;
      advance(state, 1600);
      return state.players[0].gathered;
    };
    expect(run(true)).toBeGreaterThan(run(false));
  });
});

describe("crystal blooms", () => {
  it("counts down to the first bloom and then every interval", () => {
    expect(ticksUntilBloom(0)).toBe(BLOOM_FIRST_TICK);
    expect(ticksUntilBloom(BLOOM_FIRST_TICK)).toBe(0);
    expect(ticksUntilBloom(BLOOM_FIRST_TICK + 1)).toBe(
      BLOOM_INTERVAL_TICKS - 1,
    );
    expect(ticksUntilBloom(BLOOM_FIRST_TICK + BLOOM_INTERVAL_TICKS)).toBe(0);
  });

  it("grows nothing before the first bloom tick", () => {
    const state = quietGame();
    runThrough(state, BLOOM_FIRST_TICK - 1);
    expect(blooms(state)).toEqual([]);
  });

  it.each([1, 2, 3, 7, 2026])(
    "grows a mirrored, fair pair of fields mid-map for seed %i",
    (seed) => {
      const state = quietGame(seed);
      runThrough(state, BLOOM_FIRST_TICK);
      const pair = blooms(state);
      expect(pair).toHaveLength(2);
      const [a, b] = pair.map(tileOf);
      const { width, height, terrain } = state.map;
      expect(b).toEqual({ x: width - 1 - a!.x, y: height - 1 - a!.y });
      for (const tile of [a!, b!]) {
        expect(tile.x).toBeGreaterThanOrEqual(bloomColumns(width).min);
        expect(tile.x).toBeLessThanOrEqual(bloomColumns(width).max);
        expect(terrain[tile.y * width + tile.x]).toBe(0);
      }
      for (const field of pair) {
        expect(field.amount).toBe(BLOOM_AMOUNT);
        expect(field.capacity).toBe(BLOOM_AMOUNT);
        for (const other of state.map.deposits.filter((d) => d !== field)) {
          const t = tileOf(other),
            f = tileOf(field);
          expect(
            Math.max(Math.abs(t.x - f.x), Math.abs(t.y - f.y)),
          ).toBeGreaterThanOrEqual(BLOOM_SPACING_TILES);
        }
      }
      expect(
        state.events.filter((e) => e.type === "crystal-bloom"),
      ).toHaveLength(2);
    },
  );

  it("is reproducible for a seed and varies across seeds", () => {
    const site = (seed: number) => {
      const state = quietGame(seed);
      runThrough(state, BLOOM_FIRST_TICK);
      return blooms(state).map(tileOf);
    };
    expect(site(5)).toEqual(site(5));
    const sites = new Set(
      [1, 2, 3, 4, 5, 6, 7, 8].map((s) => JSON.stringify(site(s))),
    );
    expect(sites.size).toBeGreaterThan(1);
  });

  it("keeps at most two pairs and replaces a spent pair at the next bloom", () => {
    const state = quietGame();
    runThrough(state, BLOOM_FIRST_TICK + BLOOM_INTERVAL_TICKS);
    expect(blooms(state)).toHaveLength(4);
    runThrough(state, BLOOM_FIRST_TICK + 2 * BLOOM_INTERVAL_TICKS);
    expect(blooms(state)).toHaveLength(4);
    const spent = blooms(state).slice(0, 2);
    for (const field of spent) field.amount = 0;
    step(state);
    expect(blooms(state)).toHaveLength(2);
    expect(state.map.deposits).not.toContain(spent[0]);
    runThrough(state, BLOOM_FIRST_TICK + 3 * BLOOM_INTERVAL_TICKS);
    expect(blooms(state)).toHaveLength(4);
  });

  it("gives a bloom that replaces a spent pair ids never used before", () => {
    const state = quietGame();
    runThrough(state, BLOOM_FIRST_TICK);
    const first = blooms(state);
    const used = new Set(state.map.deposits.map((d) => d.id));
    // Retire the whole pair, so the highest deposit ids leave the map.
    for (const field of first) field.amount = 0;
    step(state);
    expect(blooms(state)).toEqual([]);
    runThrough(state, BLOOM_FIRST_TICK + BLOOM_INTERVAL_TICKS);
    const next = blooms(state);
    expect(next).toHaveLength(2);
    for (const field of next) {
      expect(used.has(field.id)).toBe(false);
      expect(field.id).toBeLessThan(state.nextId);
    }
    expect(new Set(state.map.deposits.map((d) => d.id)).size).toBe(
      state.map.deposits.length,
    );
  });

  it("continues issuing the same fresh ids after a restore", () => {
    const state = quietGame();
    runThrough(state, BLOOM_FIRST_TICK);
    for (const field of blooms(state)) field.amount = 0;
    step(state);
    const copy = restore(serialize(state));
    runThrough(state, BLOOM_FIRST_TICK + BLOOM_INTERVAL_TICKS);
    runThrough(copy, BLOOM_FIRST_TICK + BLOOM_INTERVAL_TICKS);
    expect(blooms(copy).map((d) => d.id)).toEqual(
      blooms(state).map((d) => d.id),
    );
    expect(hashState(copy)).toBe(hashState(state));
  });

  it("adds no pair at a due tick while three bloom fields still hold crystals", () => {
    const state = quietGame();
    runThrough(state, BLOOM_FIRST_TICK + BLOOM_INTERVAL_TICKS);
    expect(blooms(state)).toHaveLength(4);
    // One member of one pair runs dry: three live fields remain.
    blooms(state)[0]!.amount = 0;
    step(state);
    expect(blooms(state)).toHaveLength(3);
    runThrough(state, BLOOM_FIRST_TICK + 2 * BLOOM_INTERVAL_TICKS);
    expect(blooms(state)).toHaveLength(3);
  });

  it("still adds the next pair when only two bloom fields hold crystals", () => {
    const state = quietGame();
    runThrough(state, BLOOM_FIRST_TICK + BLOOM_INTERVAL_TICKS);
    // One member of each pair runs dry: two live fields remain.
    const [a, , c] = blooms(state);
    a!.amount = 0;
    c!.amount = 0;
    step(state);
    expect(blooms(state)).toHaveLength(2);
    runThrough(state, BLOOM_FIRST_TICK + 2 * BLOOM_INTERVAL_TICKS);
    expect(blooms(state)).toHaveLength(4);
  });

  it("does not regrow a bloom", () => {
    const state = quietGame();
    runThrough(state, BLOOM_FIRST_TICK);
    const field = blooms(state)[0]!;
    field.amount = 1000;
    advance(state, 3 * CRYSTAL_REGROW_TICKS);
    expect(field.amount).toBe(1000);
  });

  it("never grows on a building's footprint", () => {
    const state = quietGame();
    const site = bloomSites(state)[0]!;
    const before = bloomSites(state).length;
    spawnEntity(state, "turret", 0, tileCenter(site.tileX, site.tileY));
    const after = bloomSites(state);
    expect(after.length).toBeLessThan(before);
    expect(after).not.toContainEqual(site);
  });

  it("sends a Harvester whose bloom is spent on to another field", () => {
    const state = quietGame();
    runThrough(state, BLOOM_FIRST_TICK);
    const field = blooms(state)[0]!;
    const harvester = spawnEntity(state, "harvester", 0, {
      x: field.x - 600,
      y: field.y,
    });
    harvester.order = { type: "harvest", depositId: field.id };
    field.amount = 0;
    advance(state, 40);
    expect(harvester.order).toMatchObject({ type: "harvest" });
    expect(
      harvester.order.type === "harvest" && harvester.order.depositId,
    ).not.toBe(field.id);
  });
});

describe("living crystal snapshots", () => {
  it("continues identically through the next bloom after restore", () => {
    // Harvesters at work, no opponent strategy: the match lasts past 3:00.
    const state = createGame(3);
    advance(state, BLOOM_FIRST_TICK - 200);
    const copy = restore(serialize(state));
    advance(state, 400);
    advance(copy, 400);
    expect(blooms(copy)).toHaveLength(2);
    expect(hashState(copy)).toBe(hashState(state));
  });

  it("restores fields saved before capacity existed at their current amount", () => {
    const state = quietGame();
    state.map.deposits[0]!.amount = 1234;
    const old = JSON.parse(serialize(state)) as GameState;
    for (const d of old.map.deposits) delete (d as Partial<typeof d>).capacity;
    const restored = restore(JSON.stringify(old));
    expect(restored.map.deposits[0]!.capacity).toBe(1234);
  });

  it.each([
    ["more crystals than capacity", { amount: 9001 }],
    ["a negative amount", { amount: -1 }],
    ["a fractional capacity", { capacity: 10.5 }],
    ["a malformed bloom flag", { bloom: false }],
    ["a bloom id the match has not issued yet", { bloom: true, id: 1e9 }],
  ])("rejects a field with %s", (_, patch) => {
    const snapshot = JSON.parse(serialize(quietGame())) as GameState;
    Object.assign(snapshot.map.deposits[0]!, patch);
    expect(() => restore(JSON.stringify(snapshot))).toThrow(
      "Invalid crystal field",
    );
  });
});

describe("crystal blooms under fog of war", () => {
  it.each([0, 1] as const)(
    "announces a bloom to player %i without revealing an unscouted field",
    (player) => {
      // Nobody has explored mid-map: fog starts around each base only.
      const state = quietGame();
      runThrough(state, BLOOM_FIRST_TICK);
      const pair = blooms(state);
      expect(pair).toHaveLength(2);
      const view = observe(state, player);
      for (const field of pair)
        expect(view.map.deposits.some((d) => d.id === field.id)).toBe(false);
      const announced = view.events.filter((e) => e.type === "crystal-bloom");
      expect(announced).toHaveLength(2);
      for (const event of announced) {
        expect(event.entityId).toBe(HIDDEN_SOURCE);
        expect(pair.some((f) => f.x === event.to.x && f.y === event.to.y)).toBe(
          false,
        );
      }
    },
  );

  it("shows the field and its exact position once the ground is explored", () => {
    const state = quietGame();
    runThrough(state, BLOOM_FIRST_TICK);
    state.explored = [
      state.map.terrain.map(() => 1),
      state.map.terrain.map(() => 1),
    ];
    const field = blooms(state)[0]!;
    const view = observe(state, 0);
    expect(view.map.deposits.some((d) => d.id === field.id)).toBe(true);
    expect(view.events).toContainEqual(
      expect.objectContaining({ type: "crystal-bloom", entityId: field.id }),
    );
  });
});
