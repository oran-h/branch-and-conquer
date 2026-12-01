import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AIRSTRIKE_COST, tileCenter } from "@bac/content";
import type { BattleEvent, GameState } from "@bac/shared";
import {
  HIDDEN_SOURCE,
  createGame,
  headquarters,
  observe,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { EffectsRenderer } from "../../../apps/web/src/rendering/EffectsRenderer";
import { strikePlaneY } from "../../../apps/web/src/rendering/airstrikes";
import { muzzle } from "../../../apps/web/src/rendering/buildings";
import { WORLD_TO_SCREEN as scale } from "../../../apps/web/src/rendering/metrics";
import { playFiringSound } from "../../../apps/web/src/soundscape/weapon-player";

vi.mock("../../../apps/web/src/audio", () => ({ sound: vi.fn() }));
vi.mock("../../../apps/web/src/soundscape/weapon-player", () => ({
  playFiringSound: vi.fn(),
}));
vi.mock("../../../apps/web/src/game/session", () => ({
  view: { started: true, paused: false },
}));

type Call = { method: string; args: number[] };

/** Records the drawing calls the renderer makes. */
function recorder() {
  const calls: Call[] = [];
  const record =
    (method: string) =>
    (...args: number[]) => {
      calls.push({ method, args });
      return graphics;
    };
  const graphics = {
    lineStyle: record("lineStyle"),
    lineBetween: record("lineBetween"),
    fillStyle: record("fillStyle"),
    fillCircle: record("fillCircle"),
    strokeCircle: record("strokeCircle"),
    fillTriangle: record("fillTriangle"),
  } as unknown as Parameters<EffectsRenderer["render"]>[1];
  return { graphics, calls };
}

let reducedMotion = false;
beforeEach(() => {
  reducedMotion = false;
  vi.clearAllMocks();
  vi.stubGlobal("document", { hidden: false });
  vi.stubGlobal("window", {
    matchMedia: () => ({ matches: reducedMotion }),
  });
});
afterEach(() => vi.unstubAllGlobals());

/**
 * A red Iron Dome that has just shot down a blue airstrike's plane, as the
 * simulation reports it, plus the event itself and the dome.
 */
function shotDown() {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const dome = spawnEntity(state, "iron-dome", 1, tileCenter(17, 8));
  state.players[0].credits = AIRSTRIKE_COST;
  expect(
    submitCommand(state, {
      type: "airstrike",
      tick: state.tick,
      playerId: 0,
      headquartersId: headquarters(state, 0)!.id,
      tileX: 20,
      tileY: 10,
    }).ok,
  ).toBe(true);
  let event: BattleEvent | undefined;
  for (let i = 0; i < 400 && !event; i++) {
    step(state);
    event = state.events.find((e) => e.type === "airstrike-intercepted");
  }
  expect(event).toBeDefined();
  return { state, dome, event: event! };
}

/** The state the blue player sees after exploring only the given points. */
function seenBy(state: GameState, ...points: { x: number; y: number }[]) {
  const explored = state.explored[0];
  explored.fill(0);
  for (const p of points)
    explored[
      Math.floor(p.y / 1000) * state.map.width + Math.floor(p.x / 1000)
    ] = 1;
  return observe(state, 0);
}

const render = (state: GameState) => {
  const { graphics, calls } = recorder();
  new EffectsRenderer().render(state, graphics);
  return calls;
};

describe("Iron Dome interception effect", () => {
  it("draws a trail from the dome's tubes to the plane and a fireball on it", () => {
    const { state, dome, event } = shotDown();
    const calls = render(state);
    expect(playFiringSound).toHaveBeenCalledExactlyOnceWith(
      "iron-dome",
      expect.any(Object),
    );
    const planeX = event.to.x * scale,
      planeY = strikePlaneY(event.to.y * scale);
    const trail = calls.find((c) => c.method === "lineBetween")!.args;
    const mouth = muzzle("iron-dome", dome.x * scale, dome.y * scale, 0)!;
    expect(trail).toEqual([mouth.x, mouth.y, planeX, planeY]);
    const fireballs = calls.filter(
      (c) => c.method === "fillCircle" && c.args[0] === planeX,
    );
    expect(fireballs.length).toBeGreaterThanOrEqual(2);
    expect(fireballs.every((c) => c.args[1] === planeY)).toBe(true);
    // Wreckage falls in the full-motion version.
    expect(calls.some((c) => c.method === "fillTriangle")).toBe(true);
  });

  it("keeps the same fireball without wreckage when motion is reduced", () => {
    reducedMotion = true;
    const calls = render(shotDown().state);
    expect(calls.some((c) => c.method === "fillCircle")).toBe(true);
    expect(calls.some((c) => c.method === "fillTriangle")).toBe(false);
    expect(calls.some((c) => c.method === "strokeCircle")).toBe(false);
  });

  it("draws nothing once the effect has ended", () => {
    const { state } = shotDown();
    expect(render({ ...state, tick: state.tick + 40 })).toEqual([]);
  });

  describe("under the fog of war", () => {
    it("shows the whole effect when both the dome and the plane are explored", () => {
      const { state, dome, event } = shotDown();
      const calls = render(seenBy(state, dome, event.to));
      expect(calls.some((c) => c.method === "lineBetween")).toBe(true);
      expect(calls.some((c) => c.method === "fillTriangle")).toBe(true);
    });

    it("shows only the fireball, without a trail from a hidden dome", () => {
      const { state, event } = shotDown();
      const seen = seenBy(state, event.to);
      const redacted = seen.events.find(
        (e) => e.type === "airstrike-intercepted",
      )!;
      // The dome loses its id and both ends sit on the plane.
      expect(redacted.entityId).toBe(HIDDEN_SOURCE);
      expect(redacted.from).toEqual(redacted.to);
      const calls = render(seen);
      expect(playFiringSound).toHaveBeenCalledExactlyOnceWith(
        undefined,
        expect.any(Object),
      );
      expect(calls.some((c) => c.method === "lineBetween")).toBe(false);
      const planeX = event.to.x * scale,
        planeY = strikePlaneY(event.to.y * scale);
      expect(
        calls.some(
          (c) =>
            c.method === "fillCircle" &&
            c.args[0] === planeX &&
            c.args[1] === planeY,
        ),
      ).toBe(true);
    });

    it("shows only the launch, not a fireball over the dome, when the plane is hidden", () => {
      const { state, dome } = shotDown();
      const seen = seenBy(state, dome);
      const redacted = seen.events.find(
        (e) => e.type === "airstrike-intercepted",
      )!;
      // Both ends collapse onto the dome, which keeps its id.
      expect(redacted.entityId).toBe(dome.id);
      expect(redacted.to).toEqual(redacted.from);
      const calls = render(seen);
      const mouth = muzzle("iron-dome", dome.x * scale, dome.y * scale, 0)!;
      const circles = calls.filter((c) => c.method === "fillCircle");
      expect(circles).toHaveLength(1);
      expect(circles[0]!.args.slice(0, 2)).toEqual([mouth.x, mouth.y]);
      // A small flash at the tubes, not a plane-sized explosion.
      expect(circles[0]!.args[2]).toBeLessThanOrEqual(9);
      expect(calls.some((c) => c.method === "fillTriangle")).toBe(false);
      expect(calls.some((c) => c.method === "strokeCircle")).toBe(false);
      expect(calls.some((c) => c.method === "lineBetween")).toBe(false);
    });

    it("shows nothing when neither the dome nor the plane is explored", () => {
      const { state } = shotDown();
      const seen = seenBy(state);
      expect(seen.events.some((e) => e.type === "airstrike-intercepted")).toBe(
        false,
      );
      expect(render(seen)).toEqual([]);
    });
  });
});
