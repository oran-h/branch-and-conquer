import { expect, it, vi } from "vitest";
import { createGame, observe, step } from "../../packages/simulation/src/index";

vi.mock("../../apps/web/src/audio", () => ({ sound: vi.fn() }));
vi.mock("../../apps/web/src/game/session", () => ({
  view: { started: true, paused: false },
}));

/** A 2D context stand-in that accepts any drawing call and counts frames. */
function fakeContext() {
  const frames = { count: 0 };
  const context = new Proxy({} as Record<string | symbol, unknown>, {
    get: (target, key) => {
      if (key in target) return target[key];
      return key === "drawImage" ? () => frames.count++ : () => undefined;
    },
    set: (target, key, value) => {
      target[key] = value;
      return true;
    },
  });
  return { context, frames };
}

function canvas(context: unknown) {
  return {
    width: 0,
    height: 0,
    getContext: () => context,
    addEventListener: () => undefined,
    style: { setProperty: () => undefined },
  };
}

it("skips unchanged paused minimap frames, and redraws on a tick, new exploration or a restart", async () => {
  vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
  vi.stubGlobal("document", {
    getElementById: () => ({ textContent: "", dataset: {} }),
    createElement: () => canvas(fakeContext().context),
  });
  const { Minimap } = await import("../../apps/web/src/ui/Minimap");
  const { context, frames } = fakeContext();
  const minimap = new Minimap(
    canvas(context) as unknown as HTMLCanvasElement,
    () => undefined,
  );
  let state = createGame();
  // Each frame observes the state anew, as the browser does. Changes other
  // than camera moves redraw at most every 100 ms.
  const frame = (now: number) => minimap.render(observe(state, 0), now);
  frame(0);
  expect(frames.count).toBe(1);
  // Paused: the same tick for a whole second of frames is drawn once.
  for (let now = 16; now <= 1000; now += 16) frame(now);
  expect(frames.count).toBe(1);
  step(state);
  frame(1100);
  expect(frames.count).toBe(2);
  // Exploration changed without a tick (a staged fixture) still redraws.
  state.explored[0][0] = 1;
  frame(1200);
  expect(frames.count).toBe(3);
  // A restart brings a new map and tick zero.
  state = createGame();
  frame(1300);
  expect(frames.count).toBe(4);
  vi.unstubAllGlobals();
});
