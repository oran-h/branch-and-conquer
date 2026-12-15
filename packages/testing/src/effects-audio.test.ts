import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGame, headquarters, step, submitCommand } from "@bac/simulation";
import { PRESENTATION } from "../../../apps/web/src/art/presentation";
import { sound } from "../../../apps/web/src/audio";
import { playFiringSound } from "../../../apps/web/src/soundscape/weapon-player";
import { view } from "../../../apps/web/src/game/session";
import { EffectsRenderer } from "../../../apps/web/src/rendering/EffectsRenderer";
import { WORLD_TO_SCREEN as scale } from "../../../apps/web/src/rendering/metrics";
import { TEAM_SHOT } from "../../../apps/web/src/rendering/team-shot";

vi.mock("../../../apps/web/src/audio", () => ({ sound: vi.fn() }));
vi.mock("../../../apps/web/src/soundscape/weapon-player", () => ({
  playFiringSound: vi.fn(),
}));
vi.mock("../../../apps/web/src/soundscape/world-combat", () => ({
  playDestructionSound: vi.fn(),
  playImpactSound: vi.fn(),
  playStormSound: vi.fn(),
}));
vi.mock("../../../apps/web/src/game/session", () => ({
  view: { started: true, paused: false, state: { outcome: "playing" } },
}));

function createMockGraphics() {
  return {
    lineStyle: vi.fn<(...args: number[]) => void>(),
    lineBetween: vi.fn<(...args: number[]) => void>(),
    fillStyle: vi.fn<(...args: number[]) => void>(),
    fillCircle: vi.fn<(...args: number[]) => void>(),
    fillTriangle: vi.fn<(...args: number[]) => void>(),
    strokeCircle: vi.fn<(...args: number[]) => void>(),
  };
}

// Production and delivery events have no drawing operations.
const graphics = {} as Parameters<EffectsRenderer["render"]>[1];

function produceSentinels() {
  const state = createGame();
  for (const playerId of [0, 1] as const) {
    const hq = headquarters(state, playerId)!;
    expect(
      submitCommand(state, {
        type: "produce",
        kind: "soldier",
        playerId,
        headquartersId: hq.id,
        tick: state.tick,
      }).ok,
    ).toBe(true);
  }
  while (!state.players[0].produced && state.tick < 1000) step(state);
  expect(state.players[1].produced).toBe(1);
  return state;
}

describe("match event audio and combat firing effects", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    vi.stubGlobal("document", { hidden: false });
    vi.mocked(sound).mockClear();
    vi.mocked(playFiringSound).mockClear();
    view.paused = false;
    delete PRESENTATION.turret.tracer;
  });
  afterEach(() => {
    delete PRESENTATION.turret.tracer;
    vi.unstubAllGlobals();
  });

  it("plays simultaneous completions once even when several ticks precede the frame", () => {
    const effects = new EffectsRenderer();
    const state = produceSentinels();
    step(state);
    step(state);
    effects.render(state, graphics);
    effects.render(state, graphics);
    step(state);
    effects.render(state, graphics);
    expect(vi.mocked(sound).mock.calls).toEqual([["produced"], ["produced"]]);
  });

  it("discards paused cues and plays fresh events after restarting", () => {
    const effects = new EffectsRenderer();
    const state = produceSentinels();
    view.paused = true;
    effects.render(state, graphics);
    view.paused = false;
    effects.render(state, graphics);
    expect(sound).not.toHaveBeenCalled();

    effects.reset();
    effects.render(produceSentinels(), graphics);
    expect(vi.mocked(sound).mock.calls).toEqual([["produced"], ["produced"]]);
  });

  it("renders travelling shot projectiles, reachable impact rings at age 10, and stops at age 20", () => {
    const effects = new EffectsRenderer();
    const state = createGame();
    state.tick = 10;
    state.events = [
      {
        type: "shot",
        tick: 10,
        owner: 0,
        entityId: 1,
        from: { x: 10_000, y: 20_000 },
        to: { x: 18_000, y: 20_000 },
      },
    ];

    const g0 = createMockGraphics();
    effects.render(
      state,
      g0 as unknown as Parameters<EffectsRenderer["render"]>[1],
    );
    // At age 0: backing line + beam line, projectile head + muzzle flash, no impact ring yet.
    expect(g0.lineBetween).toHaveBeenCalledTimes(2);
    expect(g0.fillCircle).toHaveBeenCalledTimes(2);
    expect(g0.strokeCircle).not.toHaveBeenCalled();

    // Advance to age 4 (mid-flight, after muzzle flash expires): head has moved toward target.
    state.tick = 14;
    const g4 = createMockGraphics();
    effects.render(
      state,
      g4 as unknown as Parameters<EffectsRenderer["render"]>[1],
    );
    expect(g4.lineBetween).toHaveBeenCalledTimes(2);
    expect(g4.fillCircle).toHaveBeenCalledTimes(1);
    const headX0 = g0.fillCircle.mock.calls[0]?.[0] ?? 0;
    const headX4 = g4.fillCircle.mock.calls[0]?.[0] ?? 0;
    expect(headX4).toBeGreaterThan(headX0);
    expect(g4.strokeCircle).not.toHaveBeenCalled();

    // Advance to age 10 (inside SHOT_LIFETIME <= age < SHOT_LIFETIME + IMPACT_LIFETIME):
    // draws impact ring and 4 radial spark particles.
    state.tick = 20;
    const g10 = createMockGraphics();
    effects.render(
      state,
      g10 as unknown as Parameters<EffectsRenderer["render"]>[1],
    );
    expect(g10.fillCircle).not.toHaveBeenCalled();
    expect(g10.strokeCircle).toHaveBeenCalledTimes(1);
    expect(g10.strokeCircle).toHaveBeenCalledWith(
      18_000 * scale,
      20_000 * scale,
      4 + 2 * 1.8,
    );
    expect(g10.lineBetween).toHaveBeenCalledTimes(4);

    // Advance to age 20 (impact end boundary): draws nothing.
    state.tick = 30;
    const g20 = createMockGraphics();
    effects.render(
      state,
      g20 as unknown as Parameters<EffectsRenderer["render"]>[1],
    );
    expect(g20.lineBetween).not.toHaveBeenCalled();
    expect(g20.fillCircle).not.toHaveBeenCalled();
    expect(g20.strokeCircle).not.toHaveBeenCalled();
  });

  it("keeps shot and destroyed geometry completely static across event ages under reduced motion", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    const effects = new EffectsRenderer();
    const state = createGame();
    const from = { x: 12_000, y: 16_000 };
    const to = { x: 20_000, y: 24_000 };

    const shotLines: number[][] = [];
    const shotCircles: number[][] = [];
    const shotAlphas: number[] = [];
    for (const age of [0, 3, 6]) {
      state.tick = 10 + age;
      state.events = [
        {
          type: "shot",
          tick: 10,
          owner: 0,
          entityId: 1,
          from,
          to,
        },
      ];
      const g = createMockGraphics();
      effects.render(
        state,
        g as unknown as Parameters<EffectsRenderer["render"]>[1],
      );
      expect(g.lineBetween).toHaveBeenCalledTimes(1);
      expect(g.fillCircle).toHaveBeenCalledTimes(1);
      expect(g.strokeCircle).not.toHaveBeenCalled();
      shotLines.push(g.lineBetween.mock.calls[0] ?? []);
      shotCircles.push(g.fillCircle.mock.calls[0] ?? []);
      shotAlphas.push(g.lineStyle.mock.calls[0]?.[2] ?? 0);
    }

    // Geometry stays identical across ages; only opacity fades.
    expect(shotLines[1]).toEqual(shotLines[0]);
    expect(shotLines[2]).toEqual(shotLines[0]);
    expect(shotCircles[1]).toEqual(shotCircles[0]);
    expect(shotCircles[2]).toEqual(shotCircles[0]);
    expect(shotAlphas[0]!).toBeGreaterThan(shotAlphas[1]!);
    expect(shotAlphas[1]!).toBeGreaterThan(shotAlphas[2]!);

    // At age 10 under reduced motion, expanding impact rings and particles are omitted.
    state.tick = 20;
    const gImpact = createMockGraphics();
    effects.render(
      state,
      gImpact as unknown as Parameters<EffectsRenderer["render"]>[1],
    );
    expect(gImpact.strokeCircle).not.toHaveBeenCalled();
    expect(gImpact.lineBetween).not.toHaveBeenCalled();

    // Destroyed events also keep static layered circle radii across ages under reduced motion.
    const destroyedCircles: number[][][] = [];
    const destroyedAlphas: number[] = [];
    for (const age of [0, 8, 16]) {
      state.tick = 30 + age;
      state.events = [
        {
          type: "destroyed",
          tick: 30,
          owner: 1,
          entityId: 2,
          from,
          to,
        },
      ];
      const g = createMockGraphics();
      effects.render(
        state,
        g as unknown as Parameters<EffectsRenderer["render"]>[1],
      );
      expect(g.fillCircle).toHaveBeenCalledTimes(2);
      destroyedCircles.push(g.fillCircle.mock.calls);
      destroyedAlphas.push(g.fillStyle.mock.calls[0]?.[1] ?? 0);
    }
    expect(destroyedCircles[1]).toEqual(destroyedCircles[0]);
    expect(destroyedCircles[2]).toEqual(destroyedCircles[0]);
    expect(destroyedAlphas[0]!).toBeGreaterThan(destroyedAlphas[1]!);
    expect(destroyedAlphas[1]!).toBeGreaterThan(destroyedAlphas[2]!);
  });

  it("keeps heavy geometry and the shooter's sound when destroyed on the shot tick", () => {
    PRESENTATION.turret.tracer = "heavy";
    const effects = new EffectsRenderer();
    const state = createGame();
    const baseHq = headquarters(state, 0)!;
    state.entities.push({
      ...baseHq,
      id: 99,
      kind: "turret",
      x: 15_000,
      y: 15_000,
    });

    // Renderer observes shooter 99 before it is destroyed.
    effects.render(
      state,
      createMockGraphics() as unknown as Parameters<
        EffectsRenderer["render"]
      >[1],
    );
    vi.mocked(sound).mockClear();

    // Shooter 99 fires and is destroyed on the same tick (removed from state.entities).
    state.entities = state.entities.filter((e) => e.id !== 99);
    state.tick += 1;
    state.events = [
      {
        type: "shot",
        tick: state.tick,
        owner: 0,
        entityId: 99,
        from: { x: 15_000, y: 15_000 },
        to: { x: 21_000, y: 15_000 },
      },
    ];

    const gHeavy = createMockGraphics();
    effects.render(
      state,
      gHeavy as unknown as Parameters<EffectsRenderer["render"]>[1],
    );
    expect(sound).not.toHaveBeenCalled();
    expect(playFiringSound).toHaveBeenCalledWith("turret", expect.any(Object));
    // The heavy trail carries the shooter's side colour (#493) with a bright core and impact flash.
    expect(gHeavy.lineStyle).toHaveBeenCalledWith(4, TEAM_SHOT[0], 0.6);
    expect(gHeavy.lineStyle).toHaveBeenCalledWith(1.8, 0xfffbe8, 1);
    expect(
      gHeavy.fillCircle.mock.calls.some(
        ([cx, cy]) => cx === 21_000 * scale && cy === 15_000 * scale,
      ),
    ).toBe(true);
  });
});
