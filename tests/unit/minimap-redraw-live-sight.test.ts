/**
 * The scenarios of minimap-redraw.test.ts that differ with live sight
 * (#358), every game created with it on (`createLiveGame`); minimap-
 * redraw.test.ts keeps the permanent shroud's, unchanged. The ones live
 * sight does not change run there only.
 */
import { expect, it, vi } from "vitest";
import { observe, step } from "../../packages/simulation/src/index";
import { createLiveGame } from "../../packages/testing/src/explore";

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

it("skips unchanged paused minimap frames, and redraws on a tick, a change of sight or a restart", async () => {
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
  let state = createLiveGame();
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
  // Sight changed without a tick (a staged fixture) still redraws (#358),
  // and so does losing it again.
  state.visible[0][0] = 1;
  frame(1200);
  expect(frames.count).toBe(3);
  state.visible[0][0] = 0;
  frame(1300);
  expect(frames.count).toBe(4);
  // Exploration alone no longer changes what the minimap shows.
  state.explored[0][0] = 1;
  for (let now = 1316; now <= 1500; now += 16) frame(now);
  expect(frames.count).toBe(4);
  // A restart brings a new map and tick zero.
  state = createLiveGame();
  frame(1600);
  expect(frames.count).toBe(5);
  vi.unstubAllGlobals();
});
