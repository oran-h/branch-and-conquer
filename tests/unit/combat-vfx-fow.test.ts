import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tileCenter } from "../../packages/content/src";
import {
  TERRAIN_BRIDGE,
  TERRAIN_LAKE,
  TERRAIN_OPEN,
  type BattleEvent,
  type GameState,
} from "../../packages/shared/src";
import {
  createGame,
  HIDDEN_SOURCE,
  spawnEntity,
} from "../../packages/simulation/src";
import {
  DECAL_LIFETIME,
  DecalRenderer,
  MAX_DECALS,
  WATER_RIPPLE_LIFETIME,
} from "../../apps/web/src/rendering/DecalRenderer";
import { EffectsRenderer } from "../../apps/web/src/rendering/EffectsRenderer";
import {
  GUNBOAT_STERN_OFFSET_X,
  GUNBOAT_STERN_OFFSET_Y,
  MAX_WAKES,
  WAKE_LIFETIME,
  WakeRenderer,
  gunboatSternPoint,
} from "../../apps/web/src/rendering/wakes";
import type { PreviousPosition } from "../../apps/web/src/rendering/sentinel-stride";

vi.mock("../../apps/web/src/soundscape/event-sound", () => ({
  playObservedEventSound: vi.fn(),
}));
vi.mock("../../apps/web/src/game/session", () => ({
  view: { started: true, paused: false },
}));

type DrawCall = { method: string; args: number[] };

function makeGraphics() {
  const calls: DrawCall[] = [];
  const rec =
    (method: string) =>
    (...args: number[]) => {
      calls.push({ method, args });
      return graphics;
    };
  const graphics = {
    lineStyle: rec("lineStyle"),
    lineBetween: rec("lineBetween"),
    fillStyle: rec("fillStyle"),
    fillCircle: rec("fillCircle"),
    strokeCircle: rec("strokeCircle"),
    fillEllipse: rec("fillEllipse"),
    strokeEllipse: rec("strokeEllipse"),
    fillTriangle: rec("fillTriangle"),
    fillRect: rec("fillRect"),
  } as unknown as Parameters<EffectsRenderer["render"]>[1];
  return { graphics, calls };
}

beforeEach(() => {
  vi.stubGlobal("document", { hidden: false });
  vi.stubGlobal("window", {
    matchMedia: () => ({ matches: false }),
  });
});
afterEach(() => vi.unstubAllGlobals());

function exploredState(tick = 10): GameState {
  const state = createGame(2026);
  state.tick = tick;
  state.explored[0].fill(1);
  state.events = [];
  return state;
}

describe("Combat VFX & DecalRenderer Fog-of-War compliance", () => {
  it("never draws muzzle cones or tracer lines for HIDDEN_SOURCE shots", () => {
    const state = exploredState(20);
    const event: BattleEvent = {
      type: "shot",
      owner: 1,
      entityId: HIDDEN_SOURCE,
      from: { x: 15_500, y: 15_500 },
      to: { x: 15_500, y: 15_500 },
      tick: 20,
    };
    state.events = [event];

    const { graphics, calls } = makeGraphics();
    new EffectsRenderer().render(state, graphics);

    // No directional muzzle cone triangles for hidden origin
    expect(calls.some((c) => c.method === "fillTriangle")).toBe(false);
    // Impact sparks are drawn at `to`
    expect(calls.some((c) => c.method === "fillCircle")).toBe(true);
  });

  it("never creates an impact decal at the shooter when the target is redacted in FoW", () => {
    const state = exploredState(25);
    const tank = spawnEntity(state, "tank", 0, tileCenter(12, 12));
    // Target was in unexplored shroud, so observe() collapsed `to` onto `from`.
    state.events = [
      {
        type: "shot",
        owner: 0,
        entityId: tank.id,
        from: { x: tank.x, y: tank.y },
        to: { x: tank.x, y: tank.y },
        tick: 25,
      },
    ];

    const decals = new DecalRenderer();
    decals.update(state);
    expect(decals.active()).toHaveLength(0);

    // EffectsRenderer shows only a brief muzzle flash for age < 4 and draws nothing
    // for age >= 4 (never falling through to heavy/artillery/tracer branches).
    const fx = new EffectsRenderer();
    const age0 = makeGraphics();
    fx.render(state, age0.graphics);
    expect(age0.calls.length).toBeGreaterThan(0);
    expect(age0.calls.some((c) => c.method === "lineBetween")).toBe(false);

    const age5 = makeGraphics();
    fx.render({ ...state, tick: 30 }, age5.graphics);
    expect(age5.calls).toHaveLength(0);
  });

  it("skips decals on unexplored tiles even if an event references them", () => {
    const state = createGame(2026);
    state.tick = 30;
    state.explored[0].fill(0);
    state.events = [
      {
        type: "airstrike-impact",
        owner: 1,
        entityId: 99,
        from: { x: 20_500, y: 20_500 },
        to: { x: 20_500, y: 20_500 },
        tick: 30,
      },
    ];

    const decals = new DecalRenderer();
    decals.update(state);
    expect(decals.active()).toHaveLength(0);
  });
});

describe("DecalRenderer lifecycle, deduplication, and terrain surfaces", () => {
  it("records multiple distinct hits on the same tick and coordinates once without duplicating across frames", () => {
    const state = exploredState(40);
    const p = tileCenter(14, 14);
    state.map.terrain[14 * state.map.width + 14] = TERRAIN_OPEN;
    state.events = [
      {
        type: "airstrike-impact",
        owner: 0,
        entityId: 5,
        from: p,
        to: p,
        tick: 40,
      },
      {
        type: "airstrike-impact",
        owner: 0,
        entityId: 5,
        from: p,
        to: p,
        tick: 40,
      },
    ];

    const decals = new DecalRenderer();
    // Multiple interpolated frames at tick 40 must not duplicate the two events
    decals.update(state);
    decals.update(state);
    decals.update(state);

    expect(decals.active()).toHaveLength(2);
    expect(decals.active()[0]!.seed).not.toBe(decals.active()[1]!.seed);
  });

  it("enforces MAX_DECALS cap, DECAL_LIFETIME expiry, and clean reset on save jump", () => {
    const state = exploredState(10);
    const decals = new DecalRenderer();

    for (let i = 0; i < MAX_DECALS + 25; i++) {
      state.tick = 10 + i;
      const p = tileCenter(10 + (i % 10), 10);
      state.map.terrain[10 * state.map.width + (10 + (i % 10))] = TERRAIN_OPEN;
      state.events = [
        {
          type: "airstrike-impact",
          owner: 0,
          entityId: 1,
          from: p,
          to: p,
          tick: state.tick,
        },
      ];
      decals.update(state);
    }
    expect(decals.active().length).toBe(MAX_DECALS);

    // Advance past DECAL_LIFETIME without jumping > 40 ticks at once
    for (
      let t = state.tick + 1;
      t <= state.tick + DECAL_LIFETIME + 2;
      t += 20
    ) {
      decals.update({ ...state, tick: t, events: [] });
    }
    expect(decals.active()).toHaveLength(0);

    // Save-load jump forward (> 40 ticks) must clear and not replay stale events
    const p = tileCenter(12, 12);
    state.map.terrain[12 * state.map.width + 12] = TERRAIN_OPEN;
    decals.update({
      ...state,
      tick: 900,
      events: [
        {
          type: "airstrike-impact",
          owner: 0,
          entityId: 1,
          from: p,
          to: p,
          tick: 895,
        },
      ],
    });
    expect(decals.active()).toHaveLength(0);
  });

  it("distinguishes open water (water-ripple) from bridge decks (bridge crater)", () => {
    const state = exploredState(50);
    const waterTile = { tx: 16, ty: 16 };
    const bridgeTile = { tx: 17, ty: 16 };
    state.map.terrain[waterTile.ty * state.map.width + waterTile.tx] =
      TERRAIN_LAKE;
    state.map.terrain[bridgeTile.ty * state.map.width + bridgeTile.tx] =
      TERRAIN_BRIDGE;

    const wp = tileCenter(waterTile.tx, waterTile.ty);
    const bp = tileCenter(bridgeTile.tx, bridgeTile.ty);
    state.events = [
      {
        type: "airstrike-impact",
        owner: 0,
        entityId: 1,
        from: wp,
        to: wp,
        tick: 50,
      },
      {
        type: "airstrike-impact",
        owner: 0,
        entityId: 2,
        from: bp,
        to: bp,
        tick: 50,
      },
    ];

    const decals = new DecalRenderer();
    decals.update(state);
    expect(decals.active()).toHaveLength(2);
    expect(decals.active()[0]!.kind).toBe("water-ripple");
    expect(decals.active()[0]!.surface).toBe("water");
    expect(decals.active()[0]!.lifetime).toBe(WATER_RIPPLE_LIFETIME);
    expect(decals.active()[1]!.kind).toBe("crater");
    expect(decals.active()[1]!.surface).toBe("bridge");
    expect(decals.active()[1]!.lifetime).toBe(DECAL_LIFETIME);
  });
});

describe("WakeRenderer FoW/Live-Sight safety and surface differentiation", () => {
  it("emits dust for moving land vehicles, water wakes for gunboats, and stops immediately when hidden or destroyed", () => {
    const state = exploredState(1);
    state.entities = [];
    const tank = spawnEntity(state, "tank", 1, tileCenter(12, 12));
    const gunboat = spawnEntity(state, "gunboat", 0, tileCenter(14, 12));
    state.map.terrain[12 * state.map.width + 12] = TERRAIN_OPEN;
    state.map.terrain[12 * state.map.width + 14] = TERRAIN_LAKE;

    const wakes = new WakeRenderer();
    const prev = new Map<number, PreviousPosition>();

    // Tick 1: first observation — must NOT emit wakes yet (prevents FoW reveal pop)
    wakes.update(state, prev, false);
    expect(wakes.active()).toHaveLength(0);

    // Advance 6 ticks while both units move
    for (let t = 2; t <= 7; t++) {
      prev.set(tank.id, { x: tank.x, y: tank.y });
      prev.set(gunboat.id, { x: gunboat.x, y: gunboat.y });
      tank.x += 60;
      gunboat.x += 60;
      state.tick = t;
      wakes.update(state, prev, false);
    }
    expect(wakes.active().some((w) => w.kind === "dust")).toBe(true);
    expect(wakes.active().some((w) => w.kind === "water")).toBe(true);
    expect(wakes.active().length).toBeLessThanOrEqual(MAX_WAKES);

    // Enemy tank leaves Live Sight / FoW (removed from observed entities)
    const countBefore = wakes.active().filter((w) => w.kind === "dust").length;
    state.entities = [gunboat];
    for (let t = 8; t <= 12; t++) {
      state.tick = t;
      wakes.update(state, prev, false);
    }
    // No new dust wakes were created after tank disappeared
    expect(
      wakes.active().filter((w) => w.kind === "dust").length,
    ).toBeLessThanOrEqual(countBefore);

    // All wakes expire after WAKE_LIFETIME
    state.tick = 12 + WAKE_LIFETIME + 2;
    wakes.update({ ...state, entities: [] }, prev, false);
    expect(wakes.active()).toHaveLength(0);
  });

  it("places Gunboat stern wakes behind the 144px PBR hull and suppresses them under reduced motion", () => {
    const east = gunboatSternPoint(10_000, 10_000, 0);
    expect(10_000 - east.x).toBeCloseTo(GUNBOAT_STERN_OFFSET_X, 5);
    expect(east.y).toBeCloseTo(10_000, 5);

    const south = gunboatSternPoint(10_000, 10_000, Math.PI / 2);
    expect(south.x).toBeCloseTo(10_000, 5);
    expect(10_000 - south.y).toBeCloseTo(GUNBOAT_STERN_OFFSET_Y, 5);

    const state = exploredState(1);
    state.entities = [];
    const gunboat = spawnEntity(state, "gunboat", 0, tileCenter(14, 12));
    state.map.terrain[12 * state.map.width + 14] = TERRAIN_LAKE;
    const wakes = new WakeRenderer();
    const prev = new Map<number, PreviousPosition>();

    wakes.update(state, prev, false);
    for (let t = 2; t <= 7; t++) {
      prev.set(gunboat.id, { x: gunboat.x, y: gunboat.y });
      gunboat.x += 60;
      state.tick = t;
      wakes.update(state, prev, false);
    }
    const fresh = wakes.active().find((w) => w.kind === "water")!;
    expect(fresh).toBeDefined();
    // Fresh wake apex must be clear behind the moving Gunboat's stern transom
    expect(gunboat.x - fresh.x).toBeGreaterThanOrEqual(GUNBOAT_STERN_OFFSET_X);

    const normal = makeGraphics();
    wakes.render(state, prev, normal.graphics, false);
    expect(normal.calls.some((c) => c.method === "lineBetween")).toBe(true);

    const reduced = makeGraphics();
    wakes.render(state, prev, reduced.graphics, true);
    expect(reduced.calls).toHaveLength(0);
  });
});
